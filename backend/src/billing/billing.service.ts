import * as https from 'node:https';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  BillingOpsAction,
  BillingOpsCaseStatus,
  BillingOpsCaseType,
  CourseStatus,
  LessonStatus,
  Prisma,
  PurchaseStatus,
  SubscriptionStatus,
  UserPlan,
} from '@prisma/client';
import type Stripe from 'stripe';
import {
  recommendBillingOpsAction,
  summarizeBillingOpsCase,
} from './billing-ops';
import {
  GUIDE_VPO_PUBLIC_DESCRIPTION,
  isGuideVpoSlug,
  publicCourseProductName,
} from '../common/guide-vpo';
import { isInternalCatalogCourse } from '../common/public-courses';
import { resolvePublicSiteUrl } from '../common/public-site-url';
import { CommerceService } from '../commerce/commerce.service';
import { PromoRulesService } from '../commerce/promo-rules.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCheckoutDto } from './dto/create-checkout.dto';
import {
  buildBillingSummary,
  escapeHtmlText,
  formatMadridDate,
} from '../notifications/message-vars';
import {
  amountToCents,
  centsToAmount,
  DEFAULT_PRO_PRICE_CENTS,
  extractSubscriptionPeriod,
  formatEuroAmount,
  isMissingStripeCustomerError,
  isOneOffPurchasableAccessType,
  isStripeTaxNotEnabledError,
  operatorStripeCheckoutMessage,
  publicStripeCheckoutMessage,
  mapStripeSubscriptionStatus,
  MIN_PUBLISHED_LESSONS_TO_SELL,
  parseCheckoutMetadata,
  PRO_PLAN_KEY,
  shouldKeepProPlan,
  stripeKeyMode,
} from './stripe-fulfillment';
import {
  CONTENT_SUPPLY_START_CRITERION,
  CONTRACT_TERMS_TEXT,
  CONTRACT_TERMS_VERSION,
  immediateConsentForProduct,
} from './contract-consent';

function getSubscriptionPeriodEnd(subscription: {
  current_period_end?: number;
  items?: { data?: Array<{ current_period_end?: number }> };
}): number | undefined {
  return (
    subscription.current_period_end ??
    subscription.items?.data?.[0]?.current_period_end
  );
}

const ACTIVE_SUBSCRIPTION_STATUSES: SubscriptionStatus[] = [
  SubscriptionStatus.active,
  SubscriptionStatus.trialing,
];

/** Un claim 'processing' más antiguo se considera abandonado (proceso caído). */
export const WEBHOOK_CLAIM_STALE_MS = 10 * 60 * 1000;

export function isStaleWebhookClaim(
  createdAt: Date,
  now = new Date(),
): boolean {
  return now.getTime() - createdAt.getTime() > WEBHOOK_CLAIM_STALE_MS;
}

@Injectable()
export class BillingService {
  private readonly logger = new Logger(BillingService.name);
  private stripeClient: Stripe | null | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
    private readonly commerce: CommerceService,
    private readonly promoRules: PromoRulesService,
  ) {}

  // ---------------------------------------------------------------------------
  // Stripe client / configuración
  // ---------------------------------------------------------------------------

  private stripeSecretKey(): string | null {
    const raw = this.config.get<string>('STRIPE_SECRET_KEY')?.trim();
    if (!raw) return null;
    return raw.replace(/^['"]|['"]$/g, '').trim() || null;
  }

  private async getStripe(): Promise<Stripe | null> {
    if (this.stripeClient !== undefined) {
      return this.stripeClient;
    }
    const secretKey = this.stripeSecretKey();
    if (!secretKey) {
      this.stripeClient = null;
      return null;
    }
    const StripeCtor = (await import('stripe')).default;
    // IPv4: en Railway el agente HTTPS por defecto (happy eyeballs / IPv6)
    // acaba en StripeConnectionError tras 2 reintentos, y la clave live
    // nunca aparece como “utilizada” en el Dashboard.
    this.stripeClient = new StripeCtor(secretKey, {
      timeout: 20_000,
      maxNetworkRetries: 2,
      telemetry: false,
      httpAgent: new https.Agent({ keepAlive: true, family: 4 }),
    });
    return this.stripeClient;
  }

  async getStripeStatus(): Promise<{
    configured: boolean;
    webhookConfigured: boolean;
    keyMode: ReturnType<typeof stripeKeyMode>;
    reachable: boolean;
    error: string | null;
    chargesEnabled: boolean | null;
    payoutsEnabled: boolean | null;
    detailsSubmitted: boolean | null;
    currentlyDue: string[];
    pastDue: string[];
    disabledReason: string | null;
  }> {
    const secretKey = this.stripeSecretKey();
    const webhookConfigured = Boolean(
      this.config.get<string>('STRIPE_WEBHOOK_SECRET')?.trim(),
    );
    const keyMode = stripeKeyMode(secretKey);

    if (!secretKey) {
      return {
        configured: false,
        webhookConfigured,
        keyMode,
        reachable: false,
        error: 'Falta STRIPE_SECRET_KEY en Railway.',
        chargesEnabled: null,
        payoutsEnabled: null,
        detailsSubmitted: null,
        currentlyDue: [],
        pastDue: [],
        disabledReason: null,
      };
    }

    try {
      const stripe = await this.getStripe();
      if (!stripe) {
        throw new Error('Stripe client missing');
      }
      const account = await stripe.accounts.retrieve();
      const requirements = account.requirements;
      return {
        configured: true,
        webhookConfigured,
        keyMode,
        reachable: true,
        error: null,
        chargesEnabled: Boolean(account.charges_enabled),
        payoutsEnabled: Boolean(account.payouts_enabled),
        detailsSubmitted: Boolean(account.details_submitted),
        currentlyDue: requirements?.currently_due ?? [],
        pastDue: requirements?.past_due ?? [],
        disabledReason: requirements?.disabled_reason ?? null,
      };
    } catch (error) {
      return {
        configured: true,
        webhookConfigured,
        keyMode,
        reachable: false,
        error: operatorStripeCheckoutMessage(error),
        chargesEnabled: null,
        payoutsEnabled: null,
        detailsSubmitted: null,
        currentlyDue: [],
        pastDue: [],
        disabledReason: null,
      };
    }
  }

  /**
   * El pago integrado solo se ofrece si Stripe puede confirmar los pagos por webhook.
   * Sin STRIPE_WEBHOOK_SECRET no se puede activar el acceso automáticamente, así que
   * la web no debe prometer "acceso inmediato".
   */
  isCheckoutConfigured(): boolean {
    return Boolean(
      this.stripeSecretKey() &&
      this.config.get<string>('STRIPE_WEBHOOK_SECRET')?.trim(),
    );
  }

  async getCheckoutStatus() {
    const commerce = await this.commerce.getSettings();
    const pack = await this.promoRules.getProPack3m();
    const stripeReady = this.isCheckoutConfigured();
    return {
      enabled: stripeReady,
      proEnabled: stripeReady && commerce.proEnabled,
      coursesEnabled: stripeReady && commerce.coursesEnabled,
      proPackEnabled:
        stripeReady && commerce.proEnabled && Boolean(pack?.enabled),
      maintenanceMessage: commerce.maintenanceMessage,
      proPackGuideSlug: pack?.guideSlug || commerce.proPackGuideSlug,
      allowPromotionCodes: commerce.allowPromotionCodes,
      proPriceCents: await this.getProPriceCents(commerce),
      proPackPriceCents:
        pack?.priceCents ?? (await this.getProPriceCents(commerce)) * 3,
      currency: 'eur',
    };
  }

  private async getProPriceCents(commerceSettings?: {
    proPriceCents?: number | null;
  }): Promise<number> {
    const fromAdmin = commerceSettings?.proPriceCents;
    if (Number.isInteger(fromAdmin) && (fromAdmin as number) > 0) {
      return fromAdmin as number;
    }
    if (!commerceSettings) {
      const commerce = await this.commerce.getSettings();
      if (
        Number.isInteger(commerce.proPriceCents) &&
        (commerce.proPriceCents as number) > 0
      ) {
        return commerce.proPriceCents as number;
      }
    }
    const raw = Number(this.config.get<string>('STRIPE_PRO_PRICE_CENTS'));
    return Number.isInteger(raw) && raw > 0 ? raw : DEFAULT_PRO_PRICE_CENTS;
  }

  private withoutAutomaticTax(
    params: Stripe.Checkout.SessionCreateParams,
  ): Stripe.Checkout.SessionCreateParams {
    const next: Stripe.Checkout.SessionCreateParams = { ...params };
    delete next.automatic_tax;
    delete next.tax_id_collection;
    if (next.billing_address_collection === 'required') {
      delete next.billing_address_collection;
    }
    next.line_items = (params.line_items || []).map((item) => {
      if (!item.price_data) return item;
      const priceData = { ...item.price_data };
      delete priceData.tax_behavior;
      return { ...item, price_data: priceData };
    });
    return next;
  }

  private async createStripeCheckoutSession(
    stripe: Stripe,
    params: Stripe.Checkout.SessionCreateParams,
    user: { email: string; stripeCustomerId: string | null },
  ): Promise<Stripe.Checkout.Session> {
    try {
      return await stripe.checkout.sessions.create({
        ...params,
        payment_method_types: params.payment_method_types ?? ['card'],
      });
    } catch (error) {
      if (user.stripeCustomerId && isMissingStripeCustomerError(error)) {
        this.logger.warn(
          `Stripe customer ${user.stripeCustomerId} missing; retrying checkout with email`,
        );
        const retry: Stripe.Checkout.SessionCreateParams = {
          ...params,
          customer_email: user.email,
        };
        delete retry.customer;
        if (params.mode === 'payment') {
          retry.customer_creation = 'always';
        }
        return this.createStripeCheckoutSession(stripe, retry, {
          email: user.email,
          stripeCustomerId: null,
        });
      }
      if (params.automatic_tax?.enabled && isStripeTaxNotEnabledError(error)) {
        this.logger.warn(
          'Stripe Tax is not configured; retrying checkout without automatic_tax',
        );
        return this.createStripeCheckoutSession(
          stripe,
          this.withoutAutomaticTax(params),
          user,
        );
      }
      const stripeError = error as {
        code?: string;
        type?: string;
        message?: string;
      };
      this.logger.error(
        `Stripe checkout failed code=${stripeError.code || 'n/a'} type=${stripeError.type || 'n/a'} message=${(stripeError.message || '').slice(0, 300)}`,
      );
      throw new ServiceUnavailableException(publicStripeCheckoutMessage(error));
    }
  }

  // ---------------------------------------------------------------------------
  // Checkout (pago único de curso o suscripción PRO)
  // ---------------------------------------------------------------------------

  async createCheckoutSession(
    userId: string,
    dto: CreateCheckoutDto,
  ): Promise<{ url: string }> {
    if (!this.isCheckoutConfigured()) {
      throw new ServiceUnavailableException(
        'El pago online no está disponible en este momento.',
      );
    }
    const commerce = await this.commerce.getSettings();
    if (
      (dto.product === 'pro' || dto.product === 'pro_pack_3m') &&
      !commerce.proEnabled
    ) {
      throw new ServiceUnavailableException(commerce.maintenanceMessage);
    }
    if (dto.product === 'course' && !commerce.coursesEnabled) {
      throw new ServiceUnavailableException(commerce.maintenanceMessage);
    }
    if (dto.product === 'pro_pack_3m') {
      const pack = await this.promoRules.getProPack3m();
      if (!pack?.enabled) {
        throw new ServiceUnavailableException(
          'El pack PRO de 3 meses no está disponible ahora mismo.',
        );
      }
    }
    if (!dto.acceptedTerms) {
      throw new BadRequestException(
        'Debes aceptar las condiciones de contratación para continuar.',
      );
    }
    if (!dto.acceptedImmediateAccess) {
      throw new BadRequestException(
        'Debes confirmar el acceso inmediato al contenido y servicios digitales para continuar.',
      );
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        plan: true,
        stripeCustomerId: true,
        subscriptions: {
          where: {
            planKey: PRO_PLAN_KEY,
            status: { in: ACTIVE_SUBSCRIPTION_STATUSES },
          },
          select: { id: true },
          take: 1,
        },
      },
    });
    if (!user) {
      throw new BadRequestException('Usuario no encontrado.');
    }

    const stripe = await this.getStripe();
    if (!stripe) {
      throw new ServiceUnavailableException(
        'El pago online no está disponible en este momento.',
      );
    }

    const siteUrl = resolvePublicSiteUrl();
    const customerParams: Pick<
      Stripe.Checkout.SessionCreateParams,
      'customer' | 'customer_email'
    > = user.stripeCustomerId
      ? { customer: user.stripeCustomerId }
      : { customer_email: user.email };

    if (dto.product === 'pro' || dto.product === 'pro_pack_3m') {
      if (user.plan === UserPlan.pro || user.subscriptions.length > 0) {
        throw new BadRequestException('Ya tienes Radar VPO PRO activo.');
      }

      const isPack = dto.product === 'pro_pack_3m';
      const pack = isPack ? await this.promoRules.getProPack3m() : null;
      const monthlyCents = await this.getProPriceCents(commerce);
      const unitAmount = isPack
        ? (pack?.priceCents ?? monthlyCents * 3)
        : monthlyCents;
      const priceLabel = formatEuroAmount(unitAmount);
      const guideSlug =
        pack?.guideSlug || commerce.proPackGuideSlug || 'vpo-inicial';
      const nowIso = new Date().toISOString();
      const immediate = immediateConsentForProduct(
        isPack ? 'pro_pack_3m' : 'pro',
      );
      const metadata = {
        userId: user.id,
        product: isPack ? 'pro_pack_3m' : 'pro',
        ...(isPack ? { guideSlug } : {}),
        termsAcceptedAt: nowIso,
        termsVersion: CONTRACT_TERMS_VERSION,
        immediateAccessAccepted: 'true',
        immediateConsentVersion: immediate.version,
      };
      const session = await this.createStripeCheckoutSession(
        stripe,
        {
          mode: 'subscription',
          client_reference_id: user.id,
          ...customerParams,
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: 'eur',
                unit_amount: unitAmount,
                ...(commerce.stripeAutomaticTax
                  ? { tax_behavior: 'inclusive' as const }
                  : {}),
                recurring: isPack
                  ? { interval: 'month', interval_count: 3 }
                  : { interval: 'month' },
                product_data: {
                  name: isPack
                    ? 'Radar VPO PRO (pack 3 meses + guía)'
                    : 'Radar VPO PRO (suscripción mensual)',
                  description: isPack
                    ? `Avisos PRO durante 3 meses e incluye la guía ${guideSlug}.`
                    : 'Avisos por email y SMS y Mi espacio sin límite mientras la suscripción esté activa.',
                },
              },
            },
          ],
          metadata,
          subscription_data: { metadata },
          locale: 'es',
          ...(commerce.allowPromotionCodes
            ? { allow_promotion_codes: true }
            : {}),
          ...(commerce.stripeAutomaticTax
            ? {
                automatic_tax: { enabled: true },
                billing_address_collection: 'required' as const,
                tax_id_collection: { enabled: true },
              }
            : {}),
          custom_text: {
            submit: {
              message: isPack
                ? `Pack de ${priceLabel} cada 3 meses. Incluye la guía inicial. Cancelas desde Mi cuenta.`
                : `Suscripción de ${priceLabel} al mes. Se renueva cada mes hasta que la canceles desde "Mi cuenta"; mantendrás el acceso hasta el final del periodo ya pagado.`,
            },
          },
          success_url: `${siteUrl}/gracias?session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${siteUrl}/pro?canceled=1#pagar`,
        },
        user,
      );

      if (!session.url) {
        throw new ServiceUnavailableException(
          'No se pudo iniciar el pago. Inténtalo de nuevo.',
        );
      }
      await this.createPendingPurchaseConsent({
        userId: user.id,
        stripeSessionId: session.id,
        productKey: isPack ? 'pro_pack_3m' : 'pro',
        courseId: null,
        immediateVersion: immediate.version,
        immediateText: immediate.text,
      });
      return { url: session.url };
    }

    // Curso de pago único
    if (!dto.courseSlug) {
      throw new BadRequestException('Falta indicar el curso.');
    }
    const course = await this.prisma.course.findUnique({
      where: { slug: dto.courseSlug },
      select: {
        id: true,
        slug: true,
        title: true,
        price: true,
        currency: true,
        status: true,
        pricingType: true,
        accessType: true,
        format: true,
        guidePdfAssetId: true,
        _count: {
          select: { lessons: { where: { status: LessonStatus.published } } },
        },
      },
    });
    if (
      !course ||
      course.status !== CourseStatus.published ||
      isInternalCatalogCourse(course)
    ) {
      throw new BadRequestException('Curso no disponible.');
    }
    const isGuide = course.format === 'guide_pdf';
    if (isGuide && !course.guidePdfAssetId) {
      throw new BadRequestException(
        'Esta guía todavía no tiene el PDF publicado y no se puede comprar.',
      );
    }
    if (!isGuide && course._count.lessons < MIN_PUBLISHED_LESSONS_TO_SELL) {
      throw new BadRequestException(
        'Este curso todavía está en preparación y no se puede comprar.',
      );
    }
    const unitAmount = course.price ? amountToCents(course.price) : null;
    if (
      !unitAmount ||
      course.pricingType !== 'premium' ||
      (course.currency && course.currency.toLowerCase() !== 'eur') ||
      !isOneOffPurchasableAccessType(course.accessType)
    ) {
      throw new BadRequestException('Este curso no está a la venta.');
    }

    const alreadyOwned = await this.prisma.userCourseAccess.findFirst({
      where: { userId: user.id, courseId: course.id, isActive: true },
      select: { id: true },
    });
    if (alreadyOwned) {
      throw new BadRequestException('Ya tienes acceso a este curso.');
    }

    const nowIso = new Date().toISOString();
    const immediate = immediateConsentForProduct('course');
    const metadata = {
      userId: user.id,
      product: 'course',
      courseId: course.id,
      courseSlug: course.slug,
      termsAcceptedAt: nowIso,
      termsVersion: CONTRACT_TERMS_VERSION,
      immediateAccessAccepted: 'true',
      immediateConsentVersion: immediate.version,
    };
    const session = await this.createStripeCheckoutSession(
      stripe,
      {
        mode: 'payment',
        client_reference_id: user.id,
        ...customerParams,
        ...(user.stripeCustomerId
          ? {}
          : { customer_creation: 'always' as const }),
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: 'eur',
              unit_amount: unitAmount,
              ...(commerce.stripeAutomaticTax
                ? { tax_behavior: 'inclusive' as const }
                : {}),
              product_data: {
                name: publicCourseProductName(course),
                ...(isGuideVpoSlug(course.slug)
                  ? {
                      images: [`${siteUrl}/covers/guia-vpo.png`],
                      description: GUIDE_VPO_PUBLIC_DESCRIPTION,
                    }
                  : {}),
              },
            },
          },
        ],
        metadata,
        payment_intent_data: {
          metadata,
          description: publicCourseProductName(course),
        },
        locale: 'es',
        ...(commerce.allowPromotionCodes
          ? { allow_promotion_codes: true }
          : {}),
        ...(commerce.stripeAutomaticTax
          ? {
              automatic_tax: { enabled: true },
              billing_address_collection: 'required' as const,
              tax_id_collection: { enabled: true },
            }
          : {}),
        custom_text: {
          submit: {
            message: `Pago único de ${formatEuroAmount(unitAmount)}. Sin renovaciones. Acceso inmediato al contenido tras confirmarse el pago.`,
          },
        },
        success_url: `${siteUrl}/gracias?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${siteUrl}/cursos/${course.slug}?canceled=1#pagar`,
      },
      user,
    );

    if (!session.url) {
      throw new ServiceUnavailableException(
        'No se pudo iniciar el pago. Inténtalo de nuevo.',
      );
    }
    await this.createPendingPurchaseConsent({
      userId: user.id,
      stripeSessionId: session.id,
      productKey: `course:${course.slug}`,
      courseId: course.id,
      immediateVersion: immediate.version,
      immediateText: immediate.text,
    });
    return { url: session.url };
  }

  // ---------------------------------------------------------------------------
  // Webhook de Stripe
  // ---------------------------------------------------------------------------

  async handleWebhook(
    rawBody: Buffer | undefined,
    signature: string | undefined,
  ) {
    const webhookSecret = this.config.get<string>('STRIPE_WEBHOOK_SECRET');
    const stripe = await this.getStripe();
    if (!stripe || !webhookSecret) {
      throw new ServiceUnavailableException('Webhook no configurado.');
    }
    if (!rawBody || !signature) {
      throw new BadRequestException('Firma de webhook ausente.');
    }

    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
    } catch {
      throw new BadRequestException('Firma de webhook no válida.');
    }

    // Claim atómico por evt_… (unique PK). Si ya está processed → duplicate.
    // Si falló antes, se puede reclamar para reintentar el fulfill.
    const existing = await this.prisma.stripeProcessedEvent.findUnique({
      where: { eventId: event.id },
      select: { status: true, createdAt: true },
    });
    if (existing?.status === 'processed') {
      return { received: true, duplicate: true };
    }
    if (existing?.status === 'processing') {
      if (!isStaleWebhookClaim(existing.createdAt)) {
        // Otro worker lo está tratando ahora.
        return { received: true, duplicate: true };
      }
      // El proceso que lo reclamó murió (deploy/reinicio): se libera para que
      // este reintento de Stripe lo complete. deleteMany condicional = atómico.
      const released = await this.prisma.stripeProcessedEvent.deleteMany({
        where: {
          eventId: event.id,
          status: 'processing',
          createdAt: existing.createdAt,
        },
      });
      if (released.count === 0) {
        return { received: true, duplicate: true };
      }
    }
    if (existing?.status === 'failed') {
      await this.prisma.stripeProcessedEvent.delete({
        where: { eventId: event.id },
      });
    }

    try {
      await this.prisma.stripeProcessedEvent.create({
        data: {
          eventId: event.id,
          type: event.type,
          status: 'processing',
        },
      });
    } catch {
      return { received: true, duplicate: true };
    }

    try {
      switch (event.type) {
        case 'checkout.session.completed':
        case 'checkout.session.async_payment_succeeded':
          await this.fulfillCheckoutSession(stripe, event.data.object);
          break;
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted':
          // Stripe no garantiza el orden: se sincroniza el estado actual, no
          // la instantánea del evento (un evento antiguo no revierte uno nuevo).
          await this.syncSubscription(
            await this.latestSubscriptionState(stripe, event.data.object),
          );
          break;
        case 'charge.refunded':
          await this.handleChargeRefunded(event.id, event.data.object);
          break;
        case 'charge.dispute.created':
          await this.handleDisputeOpened(event.id, event.data.object);
          break;
        case 'charge.dispute.closed':
          await this.handleDisputeClosed(event.id, event.data.object);
          break;
        default:
          break;
      }

      await this.prisma.stripeProcessedEvent.update({
        where: { eventId: event.id },
        data: {
          status: 'processed',
          processedAt: new Date(),
          errorMessage: null,
        },
      });
      try {
        await this.prisma.auditLog.create({
          data: {
            action: 'stripe.webhook.processed',
            entity: 'StripeEvent',
            entityId: event.id,
            metadata: { type: event.type },
          },
        });
      } catch (error) {
        // Índice único parcial en main (entity=StripeEvent): carrera benigna.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          return { received: true, duplicate: true };
        }
        throw error;
      }
      return { received: true };
    } catch (error) {
      const message =
        error instanceof Error ? error.message.slice(0, 500) : 'webhook_failed';
      await this.prisma.stripeProcessedEvent.update({
        where: { eventId: event.id },
        data: { status: 'failed', errorMessage: message },
      });
      throw error;
    }
  }

  private async fulfillCheckoutSession(
    stripe: Stripe,
    session: Stripe.Checkout.Session,
  ) {
    if (session.payment_status === 'unpaid') {
      // Pago diferido (p. ej. transferencia): se completará con async_payment_succeeded.
      return;
    }

    const meta = parseCheckoutMetadata(
      session.metadata,
      session.client_reference_id,
    );
    if (!meta) {
      this.logger.warn(`Checkout ${session.id} ignored: missing metadata`);
      return;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: meta.userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        stripeCustomerId: true,
        emailVerifiedAt: true,
      },
    });
    if (!user) {
      this.logger.warn(`Checkout ${session.id}: user ${meta.userId} not found`);
      return;
    }
    const emailVerified = Boolean(user.emailVerifiedAt);
    const siteUrl = resolvePublicSiteUrl();
    const displayName = user.fullName?.trim() || user.email;

    const customerId =
      typeof session.customer === 'string'
        ? session.customer
        : (session.customer?.id ?? null);
    if (customerId && !user.stripeCustomerId) {
      const taken = await this.prisma.user.findFirst({
        where: { stripeCustomerId: customerId, id: { not: user.id } },
        select: { id: true },
      });
      if (!taken) {
        await this.prisma.user.update({
          where: { id: user.id },
          data: { stripeCustomerId: customerId },
        });
      }
    }

    if (meta.product === 'course' && meta.courseId) {
      const paymentIntentId =
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : (session.payment_intent?.id ?? null);
      const providerRef = paymentIntentId ?? session.id;

      const existing = await this.prisma.purchase.findFirst({
        where: { provider: 'stripe', providerRef },
        select: { id: true },
      });
      if (!existing) {
        await this.prisma.purchase.create({
          data: {
            userId: user.id,
            courseId: meta.courseId,
            provider: 'stripe',
            providerRef,
            productKey: `course:${meta.courseSlug ?? meta.courseId}`,
            status: PurchaseStatus.paid,
            amount: centsToAmount(session.amount_total),
            currency: (session.currency ?? 'eur').toUpperCase(),
            purchasedAt: new Date(),
          },
        });
      }

      await this.prisma.userCourseAccess.upsert({
        where: {
          userId_courseId: { userId: user.id, courseId: meta.courseId },
        },
        update: {
          isActive: true,
          notes: `Stripe checkout ${session.id}`,
        },
        create: {
          userId: user.id,
          courseId: meta.courseId,
          isActive: true,
          activatedByAdmin: false,
          notes: `Stripe checkout ${session.id}`,
        },
      });
      const course = await this.prisma.course.findUnique({
        where: { id: meta.courseId },
        select: { title: true, slug: true },
      });
      const courseTitle = course?.title || 'tu compra';
      const courseUrl = `${siteUrl}/cursos/${course?.slug || meta.courseSlug || ''}`;
      const purchase = await this.prisma.purchase.findFirst({
        where: { provider: 'stripe', providerRef },
        select: { id: true },
      });
      const consent = await this.markConsentFulfilled({
        stripeSessionId: session.id,
        userId: user.id,
        purchaseId: purchase?.id ?? null,
        accessGranted: true,
      });
      const consentBlock = this.formatConsentEmailBlock(consent);
      const purchaseRef = purchase?.id ?? session.id;
      if (!course?.slug && !meta.courseSlug) {
        this.logger.warn(
          `purchase.course email skipped: missing course slug for ${session.id}`,
        );
        await this.markConfirmationEmail(session.id, 'skipped', 'missing_slug');
      } else {
        await this.sendPurchaseConfirmationOnce({
          stripeSessionId: session.id,
          templateKey: 'purchase.course',
          toEmail: user.email,
          toName: displayName,
          vars: {
            name: displayName,
            email: user.email,
            product: courseTitle,
            url: courseUrl,
            title: courseTitle,
            location: '',
            date: '',
            price: formatEuroAmount(session.amount_total ?? 0),
            phone: '',
            access_until:
              'Acceso mínimo 24 meses desde la compra (según condiciones).',
            billing_summary: buildBillingSummary({
              kind: 'course',
              amountCents: session.amount_total ?? 0,
            }),
            purchase_ref: purchaseRef,
            consent_summary: consentBlock,
            contract_version: consent?.termsVersion ?? CONTRACT_TERMS_VERSION,
          },
          requiredVars: ['product', 'url', 'price', 'consent_summary'],
          fallbackSubject: `Confirmación de compra: ${courseTitle}`,
          fallbackHtml: `<p>Hola,</p><p>Compra confirmada: ${escapeHtmlText(courseTitle)} (${formatEuroAmount(session.amount_total ?? 0)}). Ref. ${purchaseRef}.</p><p>${escapeHtmlText(consentBlock)}</p><p><a href="${courseUrl}">Acceder</a></p><p>Versión contractual: ${consent?.termsVersion ?? CONTRACT_TERMS_VERSION}</p>`,
        });
      }
      return;
    }

    if (meta.product === 'pro' || meta.product === 'pro_pack_3m') {
      const subscriptionId =
        typeof session.subscription === 'string'
          ? session.subscription
          : (session.subscription?.id ?? null);
      if (!subscriptionId) return;
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      await this.syncSubscription(subscription, user.id);

      let guideTitle = 'guía inicial';
      let guideUrl = `${siteUrl}/cursos`;
      if (meta.product === 'pro_pack_3m') {
        const guideSlug =
          meta.guideSlug ||
          (await this.promoRules.getProPack3m())?.guideSlug ||
          'vpo-inicial';
        const guide = await this.prisma.course.findUnique({
          where: { slug: guideSlug },
          select: { id: true, title: true, slug: true },
        });
        if (guide) {
          guideTitle = guide.title;
          guideUrl = `${siteUrl}/cursos/${guide.slug}`;
          await this.prisma.userCourseAccess.upsert({
            where: {
              userId_courseId: { userId: user.id, courseId: guide.id },
            },
            update: {
              isActive: true,
              notes: `Pack PRO 3 meses (${session.id})`,
            },
            create: {
              userId: user.id,
              courseId: guide.id,
              isActive: true,
              activatedByAdmin: false,
              notes: `Pack PRO 3 meses (${session.id})`,
            },
          });
        }
      }

      const period = extractSubscriptionPeriod(subscription);
      const accessUntil = formatMadridDate(period.end);
      const isPack = meta.product === 'pro_pack_3m';
      const renews = !subscription.cancel_at_period_end;
      const consent = await this.markConsentFulfilled({
        stripeSessionId: session.id,
        userId: user.id,
        purchaseId: null,
        accessGranted: true,
      });
      const consentBlock = this.formatConsentEmailBlock(consent);
      const productLabel = isPack
        ? `Radar VPO PRO (pack 3 meses)${guideTitle ? ` + ${guideTitle}` : ''}`
        : 'Radar VPO PRO (suscripción mensual)';

      // SMS de bienvenida PRO: solo tras email verificado + pago (una vez).
      if (emailVerified) {
        try {
          const smsSetup = await this.notifications.enableProSmsAlerts(
            user.id,
            {
              sourceRef: `pro_sms_configured:${session.id}`,
              sendConfirmation: true,
            },
          );
          if (!smsSetup.enabled) {
            this.logger.warn(
              `PRO SMS auto-enable skipped for ${user.id}: ${smsSetup.reason || 'unknown'}`,
            );
          } else if (!smsSetup.smsSent && smsSetup.reason) {
            this.logger.warn(
              `PRO SMS confirmation not sent for ${user.id}: ${smsSetup.reason}`,
            );
          }
        } catch (error) {
          this.logger.warn(
            `PRO SMS auto-enable failed for ${user.id}: ${
              error instanceof Error ? error.message : 'unknown'
            }`,
          );
        }
      } else {
        this.logger.log(
          `PRO SMS deferred for ${user.id}: email pending verification (checkout ${session.id})`,
        );
      }

      await this.sendPurchaseConfirmationOnce({
        stripeSessionId: session.id,
        templateKey: isPack ? 'purchase.pro_pack' : 'purchase.pro',
        toEmail: user.email,
        toName: displayName,
        vars: {
          name: displayName,
          email: user.email,
          product: productLabel,
          url: isPack ? guideUrl : `${siteUrl}/account`,
          title: 'Radar VPO PRO',
          location: '',
          date: accessUntil,
          price: formatEuroAmount(session.amount_total ?? 0),
          phone: '',
          access_until: accessUntil,
          billing_summary: buildBillingSummary({
            kind: isPack ? 'pro_pack_3m' : 'pro_monthly',
            amountCents: session.amount_total ?? 0,
            accessUntil,
            renews,
          }),
          purchase_ref: session.id,
          consent_summary: consentBlock,
          contract_version: consent?.termsVersion ?? CONTRACT_TERMS_VERSION,
          cancel_hint:
            'Puedes cancelar la renovación desde Mi cuenta; conservarás el acceso hasta el final del periodo ya pagado. El desistimiento y los reembolsos por incidencia se gestionan por separado escribiendo a soporte.',
        },
        requiredVars: ['url', 'billing_summary', 'consent_summary'],
        fallbackSubject: isPack
          ? 'Confirmación: pack PRO de tres meses'
          : 'Confirmación: Radar VPO PRO',
        fallbackHtml: `<p>Hola,</p><p>${escapeHtmlText(productLabel)} confirmado (${formatEuroAmount(session.amount_total ?? 0)}). Ref. ${session.id}.</p><p>Acceso hasta ${accessUntil || 'el final del periodo pagado'}.</p><p>${escapeHtmlText(consentBlock)}</p><p><a href="${siteUrl}/account">Mi cuenta</a></p><p>Versión contractual: ${consent?.termsVersion ?? CONTRACT_TERMS_VERSION}</p>`,
      });
    }
  }

  private async createPendingPurchaseConsent(input: {
    userId: string;
    stripeSessionId: string;
    productKey: string;
    courseId: string | null;
    immediateVersion: string;
    immediateText: string;
  }) {
    const now = new Date();
    await this.prisma.purchaseConsent.upsert({
      where: { stripeSessionId: input.stripeSessionId },
      create: {
        userId: input.userId,
        stripeSessionId: input.stripeSessionId,
        productKey: input.productKey,
        courseId: input.courseId,
        termsVersion: CONTRACT_TERMS_VERSION,
        termsTextSnapshot: CONTRACT_TERMS_TEXT,
        termsAcceptedAt: now,
        immediateConsentVersion: input.immediateVersion,
        immediateTextSnapshot: input.immediateText,
        immediateAcceptedAt: now,
        confirmationEmailStatus: 'pending',
      },
      update: {
        productKey: input.productKey,
        courseId: input.courseId,
        termsVersion: CONTRACT_TERMS_VERSION,
        termsTextSnapshot: CONTRACT_TERMS_TEXT,
        immediateConsentVersion: input.immediateVersion,
        immediateTextSnapshot: input.immediateText,
        immediateAcceptedAt: now,
      },
    });
    await this.prisma.auditLog.create({
      data: {
        userId: input.userId,
        action: 'billing.checkout.consent_recorded',
        entity: 'PurchaseConsent',
        entityId: input.stripeSessionId,
        metadata: {
          productKey: input.productKey,
          termsVersion: CONTRACT_TERMS_VERSION,
          immediateConsentVersion: input.immediateVersion,
        },
      },
    });
  }

  private async markConsentFulfilled(input: {
    stripeSessionId: string;
    userId: string;
    purchaseId: string | null;
    accessGranted: boolean;
  }) {
    const existing = await this.prisma.purchaseConsent.findUnique({
      where: { stripeSessionId: input.stripeSessionId },
    });
    if (!existing) {
      return this.prisma.purchaseConsent.create({
        data: {
          userId: input.userId,
          stripeSessionId: input.stripeSessionId,
          purchaseId: input.purchaseId,
          productKey: 'unknown',
          termsVersion: CONTRACT_TERMS_VERSION,
          termsTextSnapshot: CONTRACT_TERMS_TEXT,
          termsAcceptedAt: new Date(),
          accessGrantedAt: input.accessGranted ? new Date() : null,
          confirmationEmailStatus: 'pending',
        },
      });
    }
    return this.prisma.purchaseConsent.update({
      where: { id: existing.id },
      data: {
        purchaseId: input.purchaseId ?? existing.purchaseId,
        accessGrantedAt:
          input.accessGranted && !existing.accessGrantedAt
            ? new Date()
            : existing.accessGrantedAt,
      },
    });
  }

  private formatConsentEmailBlock(
    consent: {
      termsVersion: string;
      termsTextSnapshot: string;
      termsAcceptedAt: Date;
      immediateConsentVersion: string | null;
      immediateTextSnapshot: string | null;
      immediateAcceptedAt: Date | null;
    } | null,
  ) {
    if (!consent) {
      return 'Consentimiento: no consta snapshot en servidor para esta sesión (revisar logs).';
    }
    const termsAt = consent.termsAcceptedAt.toISOString();
    const lines = [
      `Condiciones aceptadas (${consent.termsVersion}) el ${termsAt}: «${consent.termsTextSnapshot}»`,
    ];
    if (consent.immediateTextSnapshot && consent.immediateAcceptedAt) {
      lines.push(
        `Suministro/inicio inmediato (${consent.immediateConsentVersion}) el ${consent.immediateAcceptedAt.toISOString()}: «${consent.immediateTextSnapshot}»`,
      );
    }
    return lines.join(' ');
  }

  private async markConfirmationEmail(
    stripeSessionId: string,
    status: 'sent' | 'failed' | 'skipped',
    error?: string,
  ) {
    await this.prisma.purchaseConsent.updateMany({
      where: { stripeSessionId },
      data: {
        confirmationEmailStatus: status,
        confirmationEmailSentAt: status === 'sent' ? new Date() : undefined,
        confirmationEmailError: error?.slice(0, 2000) ?? null,
      },
    });
  }

  private async sendPurchaseConfirmationOnce(input: {
    stripeSessionId: string;
    templateKey: string;
    toEmail: string;
    toName: string;
    vars: Record<string, string>;
    requiredVars: string[];
    fallbackSubject: string;
    fallbackHtml: string;
  }) {
    const consent = await this.prisma.purchaseConsent.findUnique({
      where: { stripeSessionId: input.stripeSessionId },
      select: { confirmationEmailStatus: true },
    });
    if (consent?.confirmationEmailStatus === 'sent') {
      return;
    }
    try {
      const ok = await this.notifications.sendTemplatedEmail({
        templateKey: input.templateKey,
        toEmail: input.toEmail,
        toName: input.toName,
        vars: input.vars,
        requiredVars: input.requiredVars,
        fallbackSubject: input.fallbackSubject,
        fallbackHtml: input.fallbackHtml,
      });
      await this.markConfirmationEmail(
        input.stripeSessionId,
        ok ? 'sent' : 'failed',
        ok ? undefined : 'send_returned_false',
      );
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'email_send_error';
      await this.markConfirmationEmail(
        input.stripeSessionId,
        'failed',
        message,
      );
    }
  }

  /**
   * Estado de una sesión de Checkout para la página /gracias.
   * No concede acceso: solo refleja Stripe + cumplimiento en BD.
   */
  async getCheckoutResult(userId: string, sessionId: string) {
    if (!sessionId?.startsWith('cs_')) {
      throw new BadRequestException('Sesión de pago no válida.');
    }
    const stripe = await this.getStripe();
    if (!stripe) {
      throw new ServiceUnavailableException('Pagos no disponibles.');
    }

    let session: Stripe.Checkout.Session;
    try {
      session = await stripe.checkout.sessions.retrieve(sessionId, {
        expand: ['subscription', 'payment_intent'],
      });
    } catch {
      throw new BadRequestException('No se encontró esa sesión de pago.');
    }

    const meta = parseCheckoutMetadata(
      session.metadata,
      session.client_reference_id,
    );
    if (!meta || meta.userId !== userId) {
      throw new BadRequestException('Esta sesión no pertenece a tu cuenta.');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        emailVerifiedAt: true,
        plan: true,
      },
    });

    const consent = await this.prisma.purchaseConsent.findUnique({
      where: { stripeSessionId: sessionId },
    });

    const paymentStatus = session.payment_status; // paid | unpaid | no_payment_required
    const sessionStatus = session.status; // open | complete | expired

    const product: 'pro' | 'pro_pack_3m' | 'course' =
      meta.product === 'pro_pack_3m'
        ? 'pro_pack_3m'
        : meta.product === 'course'
          ? 'course'
          : 'pro';
    let productTitle = 'Radar VPO PRO';
    let ctaHref = '/account';
    let ctaLabel = 'Ir a mi cuenta';
    let accessReady = false;

    if (product === 'course' && meta.courseId) {
      const course = await this.prisma.course.findUnique({
        where: { id: meta.courseId },
        select: { title: true, slug: true, format: true },
      });
      productTitle = course?.title || 'Tu compra';
      if (course?.slug) {
        ctaHref = `/cursos/${course.slug}`;
        ctaLabel =
          course.format === 'guide_pdf' ? 'Ir a mi guía' : 'Ir a mi curso';
      }
      const access = await this.prisma.userCourseAccess.findFirst({
        where: {
          userId,
          courseId: meta.courseId,
          isActive: true,
        },
        select: { id: true },
      });
      accessReady = Boolean(access);
    } else {
      productTitle =
        product === 'pro_pack_3m'
          ? 'Radar VPO PRO (pack 3 meses)'
          : 'Radar VPO PRO';
      ctaHref = '/account';
      ctaLabel = 'Ir a mi cuenta';
      accessReady =
        user?.plan === UserPlan.pro ||
        Boolean(
          await this.prisma.subscription.findFirst({
            where: {
              userId,
              planKey: PRO_PLAN_KEY,
              status: { in: ACTIVE_SUBSCRIPTION_STATUSES },
            },
            select: { id: true },
          }),
        );
    }

    const emailVerified = Boolean(user?.emailVerifiedAt);
    const entitlementsReady = accessReady;
    // Acceso usable solo con pago/vinculación + email verificado.
    const usableAccess = entitlementsReady && emailVerified;
    const paid =
      paymentStatus === 'paid' || paymentStatus === 'no_payment_required';
    const failed =
      sessionStatus === 'expired' ||
      (!paid && sessionStatus !== 'open' && paymentStatus === 'unpaid');
    const awaitingEmailVerification =
      paid && entitlementsReady && !emailVerified;
    const processing =
      paid && !entitlementsReady && sessionStatus === 'complete';
    const confirmed = paid && usableAccess;

    let uiStatus: 'confirmed' | 'processing' | 'pending' | 'failed' = 'pending';
    if (failed) uiStatus = 'failed';
    // Pago OK pero email pendiente: no seguir en "processing" (evita polling/429).
    else if (confirmed || awaitingEmailVerification) uiStatus = 'confirmed';
    else if (processing || (paid && !entitlementsReady))
      uiStatus = 'processing';
    else if (sessionStatus === 'open' || !paid) uiStatus = 'pending';

    return {
      sessionId,
      uiStatus,
      paymentStatus,
      sessionStatus,
      paid,
      accessReady: usableAccess,
      entitlementsReady,
      awaitingEmailVerification,
      product,
      productTitle,
      amountTotal: session.amount_total,
      currency: (session.currency || 'eur').toUpperCase(),
      ctaHref: awaitingEmailVerification ? '/verify-email' : ctaHref,
      ctaLabel: awaitingEmailVerification
        ? 'Verificar email para activar el acceso'
        : ctaLabel,
      emailVerified,
      email: user?.email ?? null,
      consent: consent
        ? {
            termsVersion: consent.termsVersion,
            immediateConsentVersion: consent.immediateConsentVersion,
            termsAcceptedAt: consent.termsAcceptedAt.toISOString(),
            immediateAcceptedAt:
              consent.immediateAcceptedAt?.toISOString() ?? null,
            confirmationEmailStatus: consent.confirmationEmailStatus,
            firstContentOpenedAt:
              consent.firstContentOpenedAt?.toISOString() ?? null,
            accessGrantedAt: consent.accessGrantedAt?.toISOString() ?? null,
          }
        : null,
      transactionId:
        typeof session.payment_intent === 'string'
          ? session.payment_intent
          : session.payment_intent &&
              typeof session.payment_intent === 'object' &&
              'id' in session.payment_intent
            ? String((session.payment_intent as { id: string }).id)
            : session.id,
      contentSupplyCriterion: CONTENT_SUPPLY_START_CRITERION,
    };
  }

  /** Registra apertura efectiva del contenido digital (no prueba lectura completa). */
  async recordContentSupplyStart(
    userId: string,
    input: { courseSlug: string; path?: string },
  ) {
    const course = await this.prisma.course.findUnique({
      where: { slug: input.courseSlug },
      select: { id: true, slug: true },
    });
    if (!course) {
      throw new BadRequestException('Curso no encontrado.');
    }
    const access = await this.prisma.userCourseAccess.findFirst({
      where: { userId, courseId: course.id, isActive: true },
      select: { id: true },
    });
    if (!access) {
      throw new BadRequestException(
        'No tienes acceso activo a este contenido.',
      );
    }

    const consent = await this.prisma.purchaseConsent.findFirst({
      where: {
        userId,
        OR: [{ courseId: course.id }, { productKey: `course:${course.slug}` }],
      },
      orderBy: { createdAt: 'desc' },
    });

    const now = new Date();
    if (consent) {
      await this.prisma.purchaseConsent.update({
        where: { id: consent.id },
        data: {
          firstContentOpenedAt: consent.firstContentOpenedAt ?? now,
          lastContentOpenedAt: now,
        },
      });
    }

    await this.prisma.contentSupplyEvent.create({
      data: {
        userId,
        courseId: course.id,
        consentId: consent?.id,
        productKey: `course:${course.slug}`,
        kind: 'open',
        path: input.path?.slice(0, 500) ?? `/cursos/${course.slug}`,
      },
    });

    return {
      ok: true as const,
      firstOpen: !consent?.firstContentOpenedAt,
      openedAt: now.toISOString(),
      criterion: CONTENT_SUPPLY_START_CRITERION,
    };
  }

  /**
   * Sincroniza una suscripción de Stripe con `subscriptions` y con el plan del usuario.
   * `fallbackUserId` se usa cuando todavía no hay fila previa ni cliente vinculado.
   */
  private async latestSubscriptionState(
    stripe: Stripe,
    snapshot: Stripe.Subscription,
  ): Promise<Stripe.Subscription> {
    try {
      return await stripe.subscriptions.retrieve(snapshot.id);
    } catch (error) {
      if ((error as { statusCode?: number }).statusCode === 404) {
        return snapshot;
      }
      throw error;
    }
  }

  private async syncSubscription(
    subscription: Stripe.Subscription,
    fallbackUserId?: string,
  ) {
    const status = mapStripeSubscriptionStatus(subscription.status);
    if (!status) return;

    const customerId =
      typeof subscription.customer === 'string'
        ? subscription.customer
        : subscription.customer?.id;

    const existing = await this.prisma.subscription.findFirst({
      where: { provider: 'stripe', providerRef: subscription.id },
      select: { id: true, userId: true },
    });

    let userId = existing?.userId ?? fallbackUserId ?? null;
    if (!userId && subscription.metadata?.userId) {
      userId = subscription.metadata.userId;
    }
    if (!userId && customerId) {
      const byCustomer = await this.prisma.user.findFirst({
        where: { stripeCustomerId: customerId },
        select: { id: true },
      });
      userId = byCustomer?.id ?? null;
    }
    if (!userId) {
      this.logger.warn(`Subscription ${subscription.id}: no matching user`);
      return;
    }

    const period = extractSubscriptionPeriod(subscription);
    const data = {
      status,
      planKey: PRO_PLAN_KEY,
      currentPeriodStart: period.start,
      currentPeriodEnd: period.end,
      cancelAt: period.cancelAt,
    };

    if (existing) {
      await this.prisma.subscription.update({
        where: { id: existing.id },
        data,
      });
    } else {
      await this.prisma.subscription.create({
        data: {
          userId,
          provider: 'stripe',
          providerRef: subscription.id,
          ...data,
        },
      });
    }

    const keepPro = shouldKeepProPlan(status);
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        plan: keepPro ? UserPlan.pro : UserPlan.free,
        ...(keepPro ? {} : { proCancellationRequestedAt: null }),
      },
    });
  }

  /**
   * Registra el hecho del reembolso y encola un caso para que un admin apruebe
   * la sincronización de entitlements (ya no se revoca el acceso automáticamente).
   */
  private async handleChargeRefunded(
    stripeEventId: string,
    charge: Stripe.Charge,
  ) {
    if (!charge.refunded) return; // parcial: solo cola si es reembolso total
    const ctx = await this.resolveChargeBillingContext(charge);
    if (ctx.purchase) {
      await this.prisma.purchase.update({
        where: { id: ctx.purchase.id },
        data: { status: PurchaseStatus.refunded },
      });
    }
    await this.enqueueBillingOpsCase({
      stripeEventId,
      type: BillingOpsCaseType.refund,
      stripeChargeId: charge.id,
      stripePaymentIntent: ctx.paymentIntentId,
      userId: ctx.userId,
      purchaseId: ctx.purchase?.id ?? null,
      courseId: ctx.purchase?.courseId ?? null,
      productKey:
        ctx.purchase?.productKey ?? (ctx.hasProEntitlement ? 'pro' : null),
      email: ctx.email,
      hasCoursePurchase: Boolean(ctx.purchase?.courseId),
      hasProEntitlement: ctx.hasProEntitlement,
      metadata: {
        amountRefunded: charge.amount_refunded,
        currency: charge.currency,
      },
    });
  }

  private async handleDisputeOpened(
    stripeEventId: string,
    dispute: Stripe.Dispute,
  ) {
    const chargeId =
      typeof dispute.charge === 'string'
        ? dispute.charge
        : (dispute.charge?.id ?? null);
    const ctx = await this.resolveDisputeBillingContext(dispute);
    await this.enqueueBillingOpsCase({
      stripeEventId,
      type: BillingOpsCaseType.dispute_opened,
      stripeChargeId: chargeId,
      stripePaymentIntent: ctx.paymentIntentId,
      stripeDisputeId: dispute.id,
      userId: ctx.userId,
      purchaseId: ctx.purchase?.id ?? null,
      courseId: ctx.purchase?.courseId ?? null,
      productKey:
        ctx.purchase?.productKey ?? (ctx.hasProEntitlement ? 'pro' : null),
      email: ctx.email,
      hasCoursePurchase: Boolean(ctx.purchase?.courseId),
      hasProEntitlement: ctx.hasProEntitlement,
      disputeStatus: dispute.status,
      metadata: {
        reason: dispute.reason,
        amount: dispute.amount,
        currency: dispute.currency,
      },
    });
  }

  private async handleDisputeClosed(
    stripeEventId: string,
    dispute: Stripe.Dispute,
  ) {
    const chargeId =
      typeof dispute.charge === 'string'
        ? dispute.charge
        : (dispute.charge?.id ?? null);
    const ctx = await this.resolveDisputeBillingContext(dispute);
    await this.enqueueBillingOpsCase({
      stripeEventId,
      type: BillingOpsCaseType.dispute_closed,
      stripeChargeId: chargeId,
      stripePaymentIntent: ctx.paymentIntentId,
      stripeDisputeId: dispute.id,
      userId: ctx.userId,
      purchaseId: ctx.purchase?.id ?? null,
      courseId: ctx.purchase?.courseId ?? null,
      productKey:
        ctx.purchase?.productKey ?? (ctx.hasProEntitlement ? 'pro' : null),
      email: ctx.email,
      hasCoursePurchase: Boolean(ctx.purchase?.courseId),
      hasProEntitlement: ctx.hasProEntitlement,
      disputeStatus: dispute.status,
      metadata: {
        reason: dispute.reason,
        status: dispute.status,
        amount: dispute.amount,
        currency: dispute.currency,
      },
    });
  }

  private async resolveChargeBillingContext(charge: Stripe.Charge) {
    const paymentIntentId =
      typeof charge.payment_intent === 'string'
        ? charge.payment_intent
        : (charge.payment_intent?.id ?? null);
    const customerId =
      typeof charge.customer === 'string'
        ? charge.customer
        : (charge.customer?.id ?? null);
    return this.resolveBillingContext({ paymentIntentId, customerId });
  }

  private async resolveDisputeBillingContext(dispute: Stripe.Dispute) {
    let paymentIntentId =
      typeof dispute.payment_intent === 'string'
        ? dispute.payment_intent
        : (dispute.payment_intent?.id ?? null);

    let customerId: string | null = null;
    const expandedCharge =
      typeof dispute.charge === 'object' && dispute.charge
        ? dispute.charge
        : null;
    const chargeId =
      typeof dispute.charge === 'string'
        ? dispute.charge
        : (expandedCharge?.id ?? null);

    if (expandedCharge) {
      customerId =
        typeof expandedCharge.customer === 'string'
          ? expandedCharge.customer
          : (expandedCharge.customer?.id ?? null);
      if (!paymentIntentId) {
        paymentIntentId =
          typeof expandedCharge.payment_intent === 'string'
            ? expandedCharge.payment_intent
            : (expandedCharge.payment_intent?.id ?? null);
      }
    } else if (chargeId) {
      // Stripe envía charge como id; hay que resolver customer/PI para PRO.
      const stripe = await this.getStripe();
      if (stripe) {
        try {
          const charge = await stripe.charges.retrieve(chargeId);
          customerId =
            typeof charge.customer === 'string'
              ? charge.customer
              : (charge.customer?.id ?? null);
          if (!paymentIntentId) {
            paymentIntentId =
              typeof charge.payment_intent === 'string'
                ? charge.payment_intent
                : (charge.payment_intent?.id ?? null);
          }
        } catch (error) {
          this.logger.warn(
            `Dispute charge lookup failed (${chargeId}): ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
    }

    return this.resolveBillingContext({ paymentIntentId, customerId });
  }

  private async resolveBillingContext(input: {
    paymentIntentId: string | null;
    customerId: string | null;
  }) {
    const purchase = input.paymentIntentId
      ? await this.prisma.purchase.findFirst({
          where: { provider: 'stripe', providerRef: input.paymentIntentId },
          select: {
            id: true,
            userId: true,
            courseId: true,
            productKey: true,
          },
        })
      : null;

    let userId = purchase?.userId ?? null;
    let email: string | null = null;
    let hasProEntitlement = false;

    if (!userId && input.customerId) {
      const user = await this.prisma.user.findFirst({
        where: { stripeCustomerId: input.customerId },
        select: {
          id: true,
          email: true,
          plan: true,
          subscriptions: {
            where: {
              planKey: PRO_PLAN_KEY,
              status: { in: ACTIVE_SUBSCRIPTION_STATUSES },
            },
            take: 1,
            select: { id: true },
          },
        },
      });
      if (user) {
        userId = user.id;
        email = user.email;
        hasProEntitlement =
          user.plan === UserPlan.pro || user.subscriptions.length > 0;
      }
    } else if (userId) {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          email: true,
          plan: true,
          subscriptions: {
            where: {
              planKey: PRO_PLAN_KEY,
              status: {
                in: [
                  ...ACTIVE_SUBSCRIPTION_STATUSES,
                  SubscriptionStatus.past_due,
                ],
              },
            },
            take: 1,
            select: { id: true },
          },
        },
      });
      email = user?.email ?? null;
      hasProEntitlement =
        user?.plan === UserPlan.pro || (user?.subscriptions.length ?? 0) > 0;
    }

    return {
      paymentIntentId: input.paymentIntentId,
      purchase,
      userId,
      email,
      hasProEntitlement,
    };
  }

  private async enqueueBillingOpsCase(input: {
    stripeEventId: string;
    type: BillingOpsCaseType;
    stripeChargeId: string | null;
    stripePaymentIntent: string | null;
    stripeDisputeId?: string | null;
    userId: string | null;
    purchaseId: string | null;
    courseId: string | null;
    productKey: string | null;
    email: string | null;
    hasCoursePurchase: boolean;
    hasProEntitlement: boolean;
    disputeStatus?: string | null;
    metadata?: Prisma.InputJsonValue;
  }) {
    const recommendedAction = recommendBillingOpsAction({
      type: input.type,
      hasCoursePurchase: input.hasCoursePurchase,
      hasProEntitlement: input.hasProEntitlement,
      disputeStatus: input.disputeStatus,
    });

    const summary = summarizeBillingOpsCase({
      type: input.type,
      action: recommendedAction,
      email: input.email,
      productKey: input.productKey,
      disputeStatus: input.disputeStatus,
    });

    try {
      await this.prisma.billingOpsCase.create({
        data: {
          type: input.type,
          status: BillingOpsCaseStatus.pending,
          stripeEventId: input.stripeEventId,
          stripeChargeId: input.stripeChargeId,
          stripePaymentIntent: input.stripePaymentIntent,
          stripeDisputeId: input.stripeDisputeId ?? null,
          userId: input.userId,
          purchaseId: input.purchaseId,
          courseId: input.courseId,
          recommendedAction,
          summary,
          metadata: input.metadata,
        },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return; // mismo evento Stripe → caso ya encolado
      }
      throw error;
    }
  }

  async listBillingOpsCases(status?: BillingOpsCaseStatus) {
    return this.prisma.billingOpsCase.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  /**
   * Aprueba el caso y aplica la acción recomendada (idempotente si ya applied).
   * Claim atómico pending→approved para evitar carrera con reject.
   */
  async approveBillingOpsCase(caseId: string, adminUserId: string) {
    const existing = await this.prisma.billingOpsCase.findUnique({
      where: { id: caseId },
    });
    if (!existing) throw new NotFoundException('Caso no encontrado');
    if (existing.status === BillingOpsCaseStatus.applied) {
      return existing;
    }
    if (existing.status === BillingOpsCaseStatus.rejected) {
      throw new BadRequestException('El caso ya fue rechazado.');
    }

    if (existing.status === BillingOpsCaseStatus.pending) {
      const claimed = await this.prisma.billingOpsCase.updateMany({
        where: { id: caseId, status: BillingOpsCaseStatus.pending },
        data: {
          status: BillingOpsCaseStatus.approved,
          decidedByUserId: adminUserId,
          decidedAt: new Date(),
        },
      });
      if (claimed.count === 0) {
        const cur = await this.prisma.billingOpsCase.findUnique({
          where: { id: caseId },
        });
        if (!cur) throw new NotFoundException('Caso no encontrado');
        if (cur.status === BillingOpsCaseStatus.applied) return cur;
        if (cur.status === BillingOpsCaseStatus.rejected) {
          throw new BadRequestException('El caso ya fue rechazado.');
        }
        throw new ConflictException(
          'El caso está siendo procesado por otro administrador.',
        );
      }
    } else if (existing.status !== BillingOpsCaseStatus.approved) {
      throw new ConflictException('Estado de caso no aprobable.');
    }

    await this.applyBillingOpsAction(existing.recommendedAction, {
      userId: existing.userId,
      courseId: existing.courseId,
      purchaseId: existing.purchaseId,
    });

    const updated = await this.prisma.billingOpsCase.update({
      where: { id: caseId },
      data: {
        status: BillingOpsCaseStatus.applied,
        appliedAction: existing.recommendedAction,
        decidedByUserId: adminUserId,
        decidedAt: existing.decidedAt ?? new Date(),
        appliedAt: new Date(),
      },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId,
        action: 'billing.ops.approved',
        entity: 'BillingOpsCase',
        entityId: caseId,
        metadata: {
          recommendedAction: existing.recommendedAction,
          stripeEventId: existing.stripeEventId,
          type: existing.type,
        },
      },
    });

    return updated;
  }

  async rejectBillingOpsCase(caseId: string, adminUserId: string) {
    const existing = await this.prisma.billingOpsCase.findUnique({
      where: { id: caseId },
    });
    if (!existing) throw new NotFoundException('Caso no encontrado');
    if (existing.status === BillingOpsCaseStatus.applied) {
      throw new BadRequestException(
        'El caso ya aplicó entitlements; no se puede rechazar.',
      );
    }
    if (existing.status === BillingOpsCaseStatus.rejected) {
      return existing;
    }
    if (existing.status === BillingOpsCaseStatus.approved) {
      throw new ConflictException(
        'El caso ya fue aprobado; no se puede rechazar.',
      );
    }

    const rejected = await this.prisma.billingOpsCase.updateMany({
      where: { id: caseId, status: BillingOpsCaseStatus.pending },
      data: {
        status: BillingOpsCaseStatus.rejected,
        decidedByUserId: adminUserId,
        decidedAt: new Date(),
      },
    });
    if (rejected.count === 0) {
      const cur = await this.prisma.billingOpsCase.findUnique({
        where: { id: caseId },
      });
      if (!cur) throw new NotFoundException('Caso no encontrado');
      if (cur.status === BillingOpsCaseStatus.rejected) return cur;
      if (cur.status === BillingOpsCaseStatus.applied) {
        throw new BadRequestException(
          'El caso ya aplicó entitlements; no se puede rechazar.',
        );
      }
      throw new ConflictException(
        'El caso está siendo procesado por otro administrador.',
      );
    }

    const updated = await this.prisma.billingOpsCase.findUniqueOrThrow({
      where: { id: caseId },
    });

    await this.prisma.auditLog.create({
      data: {
        userId: adminUserId,
        action: 'billing.ops.rejected',
        entity: 'BillingOpsCase',
        entityId: caseId,
        metadata: {
          recommendedAction: existing.recommendedAction,
          stripeEventId: existing.stripeEventId,
          type: existing.type,
        },
      },
    });

    return updated;
  }

  private async applyBillingOpsAction(
    action: BillingOpsAction,
    ctx: {
      userId: string | null;
      courseId: string | null;
      purchaseId: string | null;
    },
  ) {
    if (action === BillingOpsAction.none || !ctx.userId) return;

    if (
      action === BillingOpsAction.revoke_course ||
      action === BillingOpsAction.restore_course
    ) {
      if (!ctx.courseId) return;
      await this.prisma.userCourseAccess.updateMany({
        where: {
          userId: ctx.userId,
          courseId: ctx.courseId,
          activatedByAdmin: false,
        },
        data: { isActive: action === BillingOpsAction.restore_course },
      });
      if (action === BillingOpsAction.revoke_course && ctx.purchaseId) {
        await this.prisma.purchase.updateMany({
          where: { id: ctx.purchaseId },
          data: { status: PurchaseStatus.refunded },
        });
      }
      return;
    }

    if (action === BillingOpsAction.revoke_pro) {
      await this.prisma.user.update({
        where: { id: ctx.userId },
        data: {
          plan: UserPlan.free,
          proCancellationRequestedAt: null,
        },
      });
      await this.prisma.subscription.updateMany({
        where: {
          userId: ctx.userId,
          planKey: PRO_PLAN_KEY,
          status: {
            in: [
              SubscriptionStatus.active,
              SubscriptionStatus.trialing,
              SubscriptionStatus.past_due,
            ],
          },
        },
        data: { status: SubscriptionStatus.expired },
      });
      // Cancelación inmediata en Stripe para que syncSubscription no restaure PRO.
      await this.cancelStripeSubscriptionsImmediately(ctx.userId);
      // Pack 3m: revocar también la guía bundled (sin purchase de curso).
      await this.setPackGuideAccess(ctx.userId, false);
      return;
    }

    if (action === BillingOpsAction.restore_pro) {
      await this.prisma.user.update({
        where: { id: ctx.userId },
        data: { plan: UserPlan.pro },
      });
      const latest = await this.prisma.subscription.findFirst({
        where: { userId: ctx.userId, planKey: PRO_PLAN_KEY },
        orderBy: { createdAt: 'desc' },
      });
      if (latest) {
        await this.prisma.subscription.update({
          where: { id: latest.id },
          data: { status: SubscriptionStatus.active },
        });
      }
      await this.setPackGuideAccess(ctx.userId, true);
    }
  }

  /** Activa/desactiva la guía del pack PRO (acceso sin purchase de curso). */
  private async setPackGuideAccess(userId: string, isActive: boolean) {
    const pack = await this.promoRules.getProPack3m();
    const commerce = await this.commerce.getSettings();
    const guideSlug =
      pack?.guideSlug || commerce.proPackGuideSlug || 'vpo-inicial';
    const guide = await this.prisma.course.findUnique({
      where: { slug: guideSlug },
      select: { id: true },
    });
    if (!guide) return;

    if (isActive) {
      await this.prisma.userCourseAccess.upsert({
        where: {
          userId_courseId: { userId, courseId: guide.id },
        },
        create: {
          userId,
          courseId: guide.id,
          isActive: true,
          activatedByAdmin: false,
        },
        update: {
          isActive: true,
        },
      });
      return;
    }

    await this.prisma.userCourseAccess.updateMany({
      where: {
        userId,
        courseId: guide.id,
        activatedByAdmin: false,
      },
      data: { isActive: false },
    });
  }

  /** Cancela suscripciones Stripe de inmediato (refund/dispute revoke_pro). */
  private async cancelStripeSubscriptionsImmediately(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, stripeCustomerId: true },
    });
    if (!user) return;

    const stripe = await this.getStripe();
    if (!stripe) {
      this.logger.warn(
        `revoke_pro: Stripe no configurado; solo se actualizó estado local (${userId})`,
      );
      return;
    }

    let customerId = user.stripeCustomerId?.trim() || null;
    if (!customerId) {
      const matches = await stripe.customers.list({
        email: user.email,
        limit: 3,
      });
      customerId = matches.data[0]?.id ?? null;
      if (customerId) {
        await this.prisma.user.update({
          where: { id: userId },
          data: { stripeCustomerId: customerId },
        });
      }
    }
    if (!customerId) {
      this.logger.warn(
        `revoke_pro: sin customer Stripe para usuario ${userId}`,
      );
      return;
    }

    const subscriptions = await stripe.subscriptions.list({
      customer: customerId,
      status: 'all',
      limit: 20,
    });
    const cancelable = subscriptions.data.filter((subscription) =>
      ['active', 'trialing', 'past_due', 'unpaid'].includes(
        subscription.status,
      ),
    );

    for (const subscription of cancelable) {
      try {
        await stripe.subscriptions.cancel(subscription.id);
      } catch (error) {
        this.logger.warn(
          `revoke_pro: fallo cancelando ${subscription.id}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Gestión de la suscripción por el propio usuario
  // ---------------------------------------------------------------------------

  async createPortalSession(userId: string): Promise<{ url: string }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { stripeCustomerId: true },
    });

    if (!user?.stripeCustomerId) {
      throw new BadRequestException(
        'No hay una suscripción de Stripe vinculada a tu cuenta.',
      );
    }

    const stripe = await this.getStripe();
    if (!stripe) {
      throw new ServiceUnavailableException(
        'La gestión de suscripción no está disponible en este momento.',
      );
    }

    const returnUrl =
      this.config.get<string>('STRIPE_PORTAL_RETURN_URL') ||
      this.config.get<string>('FRONTEND_URL') ||
      'http://localhost:3000/account';

    const session = await stripe.billingPortal.sessions.create({
      customer: user.stripeCustomerId,
      return_url: `${returnUrl.replace(/\/$/, '')}/account`,
    });

    if (!session.url) {
      throw new ServiceUnavailableException(
        'No se pudo crear la sesión del portal de Stripe.',
      );
    }

    return { url: session.url };
  }

  /**
   * Cancelación en un clic. Si la suscripción vive en Stripe se programa para el final
   * del periodo ya pagado (el acceso se mantiene hasta entonces). Si no, se registra la
   * solicitud y la procesa el equipo (flujo heredado de altas manuales).
   */
  async requestCancellation(userId: string): Promise<{
    success: true;
    mode: 'stripe' | 'manual';
    accessUntil: string | null;
  }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        email: true,
        fullName: true,
        phone: true,
        plan: true,
        stripeCustomerId: true,
        proCancellationRequestedAt: true,
      },
    });

    if (!user) {
      throw new BadRequestException('Usuario no encontrado.');
    }

    if (user.plan !== 'pro') {
      throw new BadRequestException(
        'No tienes una suscripción VPO PRO activa.',
      );
    }

    if (user.proCancellationRequestedAt) {
      throw new BadRequestException(
        'Ya has solicitado la cancelación de tu suscripción.',
      );
    }

    const requestedAt = new Date();

    const scheduled = await this.scheduleStripeCancellation(
      userId,
      user.stripeCustomerId,
      true,
    );
    if (scheduled) {
      await this.prisma.user.update({
        where: { id: userId },
        data: { proCancellationRequestedAt: requestedAt },
      });
      const accessUntilLabel = scheduled.periodEnd
        ? new Date(scheduled.periodEnd).toLocaleDateString('es-ES', {
            timeZone: 'Europe/Madrid',
          })
        : null;
      void this.notifications
        .notifyUserOfProCancellation({
          email: user.email,
          fullName: user.fullName,
          accessUntil: accessUntilLabel,
          stage: 'confirmed',
        })
        .catch(() => undefined);
      return {
        success: true,
        mode: 'stripe',
        accessUntil: scheduled.periodEnd,
      };
    }

    await this.prisma.user.update({
      where: { id: userId },
      data: { proCancellationRequestedAt: requestedAt },
    });

    void this.notifications
      .notifyUserOfProCancellation({
        email: user.email,
        fullName: user.fullName,
        accessUntil: null,
        stage: 'request',
      })
      .catch(() => undefined);

    try {
      const result = await this.notifications.notifyAdminsOfProCancellation({
        userId,
        email: user.email,
        fullName: user.fullName,
        phone: user.phone,
        requestedAt,
      });
      if (!result.sent) {
        this.logger.warn(
          `Cancellation stored for ${user.email} but admin email was not sent`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Cancellation stored for ${user.email} but admin email failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    return { success: true, mode: 'manual', accessUntil: null };
  }

  async withdrawCancellation(userId: string): Promise<{ success: true }> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        plan: true,
        stripeCustomerId: true,
        proCancellationRequestedAt: true,
      },
    });

    if (!user) {
      throw new BadRequestException('Usuario no encontrado.');
    }

    if (user.plan !== 'pro' || !user.proCancellationRequestedAt) {
      throw new BadRequestException(
        'No hay ninguna solicitud de cancelación pendiente.',
      );
    }

    await this.scheduleStripeCancellation(userId, user.stripeCustomerId, false);

    await this.prisma.user.update({
      where: { id: userId },
      data: { proCancellationRequestedAt: null },
    });

    return { success: true };
  }

  /**
   * Programa (o revierte) `cancel_at_period_end` en las suscripciones vivas del cliente.
   * Devuelve `null` si no hay Stripe/cliente/suscripción que gestionar.
   */
  private async scheduleStripeCancellation(
    userId: string,
    stripeCustomerId: string | null,
    cancel: boolean,
  ): Promise<{ periodEnd: string | null } | null> {
    if (!stripeCustomerId) return null;
    const stripe = await this.getStripe();
    if (!stripe) return null;

    const subscriptions = await stripe.subscriptions.list({
      customer: stripeCustomerId,
      status: 'all',
      limit: 20,
    });
    const live = subscriptions.data.filter((subscription) =>
      ['active', 'trialing', 'past_due'].includes(subscription.status),
    );
    if (live.length === 0) return null;

    let latestEnd: Date | null = null;
    for (const subscription of live) {
      const updated =
        subscription.cancel_at_period_end === cancel
          ? subscription
          : await stripe.subscriptions.update(subscription.id, {
              cancel_at_period_end: cancel,
            });
      const period = extractSubscriptionPeriod(updated);
      if (period.end && (!latestEnd || period.end > latestEnd)) {
        latestEnd = period.end;
      }
      await this.prisma.subscription.updateMany({
        where: { provider: 'stripe', providerRef: updated.id, userId },
        data: { cancelAt: cancel ? period.end : null },
      });
    }

    return { periodEnd: latestEnd?.toISOString() ?? null };
  }

  /** Cancelación procesada por un administrador (flujo heredado). */
  async cancelStripeSubscriptionsForUser(input: {
    userId: string;
    email: string;
    stripeCustomerId: string | null;
  }): Promise<{
    attempted: boolean;
    canceled: number;
    customerId: string | null;
    periodEnd: string | null;
    skippedReason?: string;
  }> {
    const stripe = await this.getStripe();
    if (!stripe) {
      return {
        attempted: false,
        canceled: 0,
        customerId: input.stripeCustomerId,
        periodEnd: null,
        skippedReason: 'missing_stripe_key',
      };
    }

    let customerId = input.stripeCustomerId?.trim() || null;
    if (!customerId) {
      const matches = await stripe.customers.list({
        email: input.email,
        limit: 3,
      });
      customerId = matches.data[0]?.id ?? null;
      if (customerId) {
        await this.prisma.user.update({
          where: { id: input.userId },
          data: { stripeCustomerId: customerId },
        });
      }
    }

    if (!customerId) {
      return {
        attempted: false,
        canceled: 0,
        customerId: null,
        periodEnd: null,
        skippedReason: 'stripe_customer_not_found',
      };
    }

    const subscriptions = await stripe.subscriptions.list({
      customer: customerId,
      status: 'all',
      limit: 20,
    });

    const cancelable = subscriptions.data.filter((subscription) =>
      ['active', 'trialing', 'past_due', 'unpaid'].includes(
        subscription.status,
      ),
    );

    if (cancelable.length === 0) {
      return {
        attempted: true,
        canceled: 0,
        customerId,
        periodEnd: null,
        skippedReason: 'no_active_subscription',
      };
    }

    let latestPeriodEnd: string | null = null;
    for (const subscription of cancelable) {
      const updated = subscription.cancel_at_period_end
        ? subscription
        : await stripe.subscriptions.update(subscription.id, {
            cancel_at_period_end: true,
          });
      const periodEndUnix = getSubscriptionPeriodEnd(updated);
      const periodEnd = periodEndUnix
        ? new Date(periodEndUnix * 1000).toISOString()
        : null;
      if (periodEnd && (!latestPeriodEnd || periodEnd > latestPeriodEnd)) {
        latestPeriodEnd = periodEnd;
      }
    }

    await this.prisma.subscription.updateMany({
      where: {
        userId: input.userId,
        planKey: 'pro',
        status: {
          in: [SubscriptionStatus.active, SubscriptionStatus.trialing],
        },
      },
      data: {
        cancelAt: latestPeriodEnd ? new Date(latestPeriodEnd) : new Date(),
      },
    });

    return {
      attempted: true,
      canceled: cancelable.length,
      customerId,
      periodEnd: latestPeriodEnd,
    };
  }
}
