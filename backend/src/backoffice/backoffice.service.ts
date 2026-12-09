import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  CourseAssetKind,
  CourseAccessRuleType,
  CourseFormat,
  FileAssetStatus,
  FileEntityType,
  Prisma,
  PromotionStatus,
  PurchaseStatus,
  SubscriptionStatus,
  UserPlan,
  UserRole,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { FileStorageService } from '../storage/file-storage.service';
import {
  ALLOWED_COURSE_ASSET_MIME_TYPES,
  getCourseAssetMaxSizeBytes,
  getCourseCoverMaxSizeBytes,
} from '../storage/upload-limits';
import { S3StorageService } from '../storage/s3-storage.service';
import {
  describeProNotifyKind,
  describeProNotifyTrigger,
  NotificationsService,
} from '../notifications/notifications.service';
import type { ProNotifyKind } from '../notifications/pro-notify.util';
import { BillingService } from '../billing/billing.service';
import { CommerceService } from '../commerce/commerce.service';
import type { CommerceSettings } from '../commerce/commerce.types';
import { MessageTemplatesService } from '../commerce/message-templates.service';
import { PromoRulesService } from '../commerce/promo-rules.service';
import { NewsCoverService } from '../news/news-cover.service';
import { NewsAutomationService } from '../jobs/news-automation.service';
import { UpdateCommerceSettingsDto } from './dto/update-commerce-settings.dto';
import { UpdateMessageTemplateDto } from './dto/update-message-template.dto';
import { UpdatePromoRuleDto } from './dto/update-promo-rule.dto';
import { CreateCourseAccessRuleDto } from './dto/create-course-access-rule.dto';
import { CreateCourseContentBlockDto } from './dto/create-course-content-block.dto';
import { inferCourseCommercialFields } from './course-commercial-fields';
import { CreateCourseDto } from './dto/create-course.dto';
import { CreateCourseLessonDto } from './dto/create-course-lesson.dto';
import { CreateCourseModuleDto } from './dto/create-course-module.dto';
import { CreateNewsItemDto } from './dto/create-news-item.dto';
import { CreatePromotionDto } from './dto/create-promotion.dto';
import {
  BackofficeListDto,
  BackofficeListFilesDto,
  BackofficeListPromotionsDto,
} from './dto/list-backoffice.dto';
import { SimulateProAlertsDto } from './dto/simulate-pro-alerts.dto';
import { UpdateBackofficeNewsItemDto } from './dto/update-backoffice-news-item.dto';
import { UpdateAccessDto } from './dto/update-access.dto';
import { UpdateCourseAccessRuleDto } from './dto/update-course-access-rule.dto';
import { UpdateCourseContentBlockDto } from './dto/update-course-content-block.dto';
import { UpdateCourseDto } from './dto/update-course.dto';
import { UpdateCourseLessonDto } from './dto/update-course-lesson.dto';
import { UpdateCourseModuleDto } from './dto/update-course-module.dto';
import { UpdatePromotionStatusDto } from './dto/update-promotion-status.dto';
import { UpdatePromotionDto } from './dto/update-promotion.dto';
import { UpdatePromotionDocumentDto } from './dto/update-promotion-document.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { UploadCourseBlockAssetDto } from './dto/upload-course-block-asset.dto';
import { UploadCourseAssetDto } from './dto/upload-course-asset.dto';
import { UploadDocumentDto } from './dto/upload-document.dto';
import { UpsertUnitDto } from './dto/upsert-unit.dto';
import { UsersService } from '../users/users.service';

type DeliveryLogRow = {
  id: string;
  channel: string;
  status: string;
  target: string;
  sourceRef: string | null;
  errorCode: string | null;
  errorDetail: unknown;
  subject?: string | null;
  content?: string | null;
  context?: unknown;
  createdAt: Date;
};

/** pro_alert:<kind>:<promotionId> → { kind, promotionId } */
export function parseDeliverySourceRef(sourceRef: string | null | undefined): {
  kind?: string;
  promotionId?: string;
} {
  if (!sourceRef?.startsWith('pro_alert:')) return {};
  const [, kind, promotionId] = sourceRef.split(':');
  return { kind: kind || undefined, promotionId: promotionId || undefined };
}

@Injectable()
export class BackofficeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: S3StorageService,
    private readonly fileStorage: FileStorageService,
    private readonly notificationsService: NotificationsService,
    private readonly billingService: BillingService,
    private readonly commerce: CommerceService,
    private readonly messageTemplates: MessageTemplatesService,
    private readonly promoRules: PromoRulesService,
    private readonly newsCover: NewsCoverService,
    private readonly newsAutomation: NewsAutomationService,
    private readonly usersService: UsersService,
  ) {}

  getCommerceSettings(): Promise<CommerceSettings> {
    return this.commerce.getSettings();
  }

  getStripeStatus() {
    return this.billingService.getStripeStatus();
  }

  listBillingOpsCases(status?: string) {
    const allowed = ['pending', 'approved', 'rejected', 'applied'] as const;
    const normalized =
      status && allowed.includes(status as (typeof allowed)[number])
        ? (status as (typeof allowed)[number])
        : undefined;
    return this.billingService.listBillingOpsCases(normalized);
  }

  approveBillingOpsCase(caseId: string, adminUserId: string) {
    return this.billingService.approveBillingOpsCase(caseId, adminUserId);
  }

  rejectBillingOpsCase(caseId: string, adminUserId: string) {
    return this.billingService.rejectBillingOpsCase(caseId, adminUserId);
  }

  updateCommerceSettings(
    dto: UpdateCommerceSettingsDto,
  ): Promise<CommerceSettings> {
    return this.commerce.updateSettings(dto);
  }

  listMessageTemplates() {
    return this.messageTemplates.list();
  }

  resetMessageTemplate(key: string) {
    return this.messageTemplates.resetToDefault(key);
  }

  updateMessageTemplate(key: string, dto: UpdateMessageTemplateDto) {
    return this.messageTemplates.update(key, dto);
  }

  listPromoRules() {
    return this.promoRules.list();
  }

  updatePromoRule(key: string, dto: UpdatePromoRuleDto) {
    return this.promoRules.update(key, {
      name: dto.name,
      enabled: dto.enabled,
      config: dto.config as Record<string, unknown> | undefined,
    });
  }

  /** Genera las noticias del día (force=true ignora el candado diario) y rellena portadas. */
  async generateTodayNews(force = true) {
    const generation = await this.newsAutomation.generateDailyCatalunyaNews({
      force,
    });
    const covers = await this.newsCover.backfillMissingCovers(20);
    return { generation, covers };
  }

  async backfillNewsCovers(limit = 20) {
    return this.newsCover.backfillMissingCovers(limit);
  }

  async overview() {
    const activeProWhere: Prisma.UserWhereInput = {
      OR: [
        { plan: UserPlan.pro },
        {
          subscriptions: {
            some: {
              planKey: 'pro',
              status: {
                in: [SubscriptionStatus.active, SubscriptionStatus.trialing],
              },
            },
          },
        },
      ],
    };

    const paidCoursePurchaseWhere: Prisma.PurchaseWhereInput = {
      status: PurchaseStatus.paid,
      OR: [
        { courseId: { not: null } },
        { productKey: { startsWith: 'course:' } },
      ],
    };

    const [
      users,
      promotions,
      pendingReview,
      publishedUnreviewed,
      publishedReviewed,
      archived,
      news,
      jobsFailed,
      pendingCancellations,
      activeProUsers,
      courseSalesPaid,
      courseBuyersUnique,
      activeProPeople,
      recentCourseSales,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.promotion.count(),
      this.prisma.promotion.count({ where: { status: 'pending_review' } }),
      this.prisma.promotion.count({
        where: { status: 'published_unreviewed' },
      }),
      this.prisma.promotion.count({ where: { status: 'published_reviewed' } }),
      this.prisma.promotion.count({ where: { status: 'archived' } }),
      this.prisma.newsItem.count(),
      this.prisma.jobRun.count({ where: { status: 'failed' } }),
      this.prisma.user.count({
        where: { proCancellationRequestedAt: { not: null }, plan: 'pro' },
      }),
      this.prisma.user.count({ where: activeProWhere }),
      this.prisma.purchase.count({ where: paidCoursePurchaseWhere }),
      this.prisma.purchase
        .findMany({
          where: paidCoursePurchaseWhere,
          select: { userId: true },
          distinct: ['userId'],
        })
        .then((rows) => rows.length),
      this.prisma.user.findMany({
        where: activeProWhere,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          plan: true,
          createdAt: true,
          stripeCustomerId: true,
          proCancellationRequestedAt: true,
          subscriptions: {
            where: { planKey: 'pro' },
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              status: true,
              currentPeriodEnd: true,
              cancelAt: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.purchase.findMany({
        where: paidCoursePurchaseWhere,
        select: {
          id: true,
          productKey: true,
          amount: true,
          currency: true,
          purchasedAt: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              phone: true,
            },
          },
          course: {
            select: {
              id: true,
              title: true,
              slug: true,
            },
          },
        },
        orderBy: [{ purchasedAt: 'desc' }, { createdAt: 'desc' }],
        take: 50,
      }),
    ]);

    return {
      users,
      promotions,
      pendingReview,
      publishedUnreviewed,
      publishedReviewed,
      archived,
      news,
      jobsFailed,
      pendingCancellations,
      activeProUsers,
      courseSalesPaid,
      courseBuyersUnique,
      activeProPeople: activeProPeople.map((person) => {
        const subscription = person.subscriptions[0] ?? null;
        return {
          id: person.id,
          email: person.email,
          fullName: person.fullName,
          phone: person.phone,
          plan: person.plan,
          createdAt: person.createdAt.toISOString(),
          stripeCustomerId: person.stripeCustomerId,
          proCancellationRequestedAt:
            person.proCancellationRequestedAt?.toISOString() ?? null,
          subscriptionStatus: subscription?.status ?? null,
          currentPeriodEnd:
            subscription?.currentPeriodEnd?.toISOString() ?? null,
          cancelAt: subscription?.cancelAt?.toISOString() ?? null,
        };
      }),
      recentCourseSales: recentCourseSales.map((sale) => ({
        id: sale.id,
        productKey: sale.productKey,
        amount: sale.amount != null ? Number(sale.amount) : null,
        currency: sale.currency,
        purchasedAt: (sale.purchasedAt ?? sale.createdAt).toISOString(),
        user: sale.user,
        course: sale.course,
      })),
    };
  }

  async jobs(query: BackofficeListDto) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    return this.prisma.jobRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  async failures(query: BackofficeListDto) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    return this.prisma.deliveryFailure.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  async smsOps(query: {
    q?: string;
    channel?: 'all' | 'sms' | 'email';
    status?: 'all' | 'sent' | 'failed';
    limit?: number;
    offset?: number;
  }) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    const channel =
      query.channel && query.channel !== 'all' ? query.channel : undefined;
    const status =
      query.status && query.status !== 'all' ? query.status : undefined;
    const search = query.q?.trim();

    const logWhere = {
      ...(channel ? { channel } : { channel: { in: ['sms', 'email'] } }),
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { target: { contains: search, mode: 'insensitive' as const } },
              { sourceRef: { contains: search, mode: 'insensitive' as const } },
              { errorCode: { contains: search, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };

    const [
      logs,
      totalLogs,
      confirmationLogs,
      smsSent7d,
      smsFailed7d,
      emailSent7d,
      emailFailed7d,
      proWithSms,
      proWithPhone,
      proMissingSms,
      diagnostics,
      upcoming,
    ] = await Promise.all([
      this.prisma.deliveryLog.findMany({
        where: logWhere,
        orderBy: { createdAt: 'desc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.deliveryLog.count({ where: logWhere }),
      this.prisma.deliveryLog.findMany({
        where: {
          channel: 'sms',
          sourceRef: { startsWith: 'pro_sms_configured:' },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.deliveryLog.count({
        where: { channel: 'sms', status: 'sent', createdAt: { gte: since } },
      }),
      this.prisma.deliveryLog.count({
        where: {
          channel: 'sms',
          status: 'failed',
          createdAt: { gte: since },
        },
      }),
      this.prisma.deliveryLog.count({
        where: { channel: 'email', status: 'sent', createdAt: { gte: since } },
      }),
      this.prisma.deliveryLog.count({
        where: {
          channel: 'email',
          status: 'failed',
          createdAt: { gte: since },
        },
      }),
      this.prisma.user.count({
        where: {
          smsAlertsEnabled: true,
          OR: [
            { plan: 'pro' },
            {
              subscriptions: {
                some: {
                  planKey: 'pro',
                  status: { in: ['active', 'trialing'] },
                },
              },
            },
          ],
        },
      }),
      this.prisma.user.count({
        where: {
          phone: { not: '' },
          OR: [
            { plan: 'pro' },
            {
              subscriptions: {
                some: {
                  planKey: 'pro',
                  status: { in: ['active', 'trialing'] },
                },
              },
            },
          ],
        },
      }),
      this.prisma.user.count({
        where: {
          smsAlertsEnabled: false,
          phone: { not: '' },
          OR: [
            { plan: 'pro' },
            {
              subscriptions: {
                some: {
                  planKey: 'pro',
                  status: { in: ['active', 'trialing'] },
                },
              },
            },
          ],
        },
      }),
      this.notificationsService.getProAlertsDiagnostics(),
      this.notificationsService.listUpcomingProDeliveries(60),
    ]);

    const enrichedLogs = await this.enrichDeliveryLogs([
      ...logs,
      ...confirmationLogs,
    ]);
    const byId = new Map(enrichedLogs.map((row) => [row.id, row]));

    return {
      configured: diagnostics.configured,
      hasApiKey: diagnostics.hasApiKey,
      proAlertsEnabled: diagnostics.proAlertsEnabled,
      proUsers: diagnostics.proUsers,
      proUsersWithPhone: diagnostics.proUsersWithPhone,
      sent7d: smsSent7d,
      failed7d: smsFailed7d,
      smsSent7d,
      smsFailed7d,
      emailSent7d,
      emailFailed7d,
      proWithSms,
      proWithPhone,
      proMissingSms,
      totalLogs,
      filters: {
        channel: query.channel || 'all',
        status: query.status || 'all',
        q: search || '',
        limit,
        offset,
      },
      upcoming,
      recentFailures: diagnostics.recentFailures.map((row) => ({
        ...row,
        createdAt:
          row.createdAt instanceof Date
            ? row.createdAt.toISOString()
            : String(row.createdAt),
      })),
      confirmationLogs: confirmationLogs.map(
        (row) => byId.get(row.id) || this.toDeliveryLogDto(row),
      ),
      logs: logs.map((row) => byId.get(row.id) || this.toDeliveryLogDto(row)),
    };
  }

  private toDeliveryLogDto(
    row: DeliveryLogRow,
    promotionTitles: Map<string, string> = new Map(),
  ) {
    const context =
      row.context && typeof row.context === 'object'
        ? (row.context as Record<string, unknown>)
        : null;
    const parsed = parseDeliverySourceRef(row.sourceRef);
    const kind = (context?.kind as string | undefined) ?? parsed.kind;
    const promotionId =
      (context?.promotionId as string | undefined) ?? parsed.promotionId;
    const trigger = context?.trigger as string | undefined;
    const promotionTitle =
      (context?.promotionTitle as string | undefined) ??
      (promotionId ? promotionTitles.get(promotionId) : undefined) ??
      null;
    const whyParts = [
      kind ? describeProNotifyKind(kind) : '',
      trigger
        ? describeProNotifyTrigger(trigger)
        : kind
          ? 'Origen no registrado (envío anterior al registro de motivos).'
          : '',
    ].filter(Boolean);

    return {
      id: row.id,
      channel: row.channel,
      status: row.status,
      target: row.target,
      sourceRef: row.sourceRef,
      errorCode: row.errorCode,
      errorDetail: row.errorDetail,
      createdAt: row.createdAt.toISOString(),
      subject: row.subject ?? null,
      content: row.content ?? null,
      context,
      kind: kind ?? null,
      trigger: trigger ?? null,
      promotionId: promotionId ?? null,
      promotionTitle,
      why: whyParts.join(' ') || null,
      recipientName: null as string | null,
      recipientEmail: null as string | null,
      recipientUserId: null as string | null,
    };
  }

  private async enrichDeliveryLogs(rows: DeliveryLogRow[]) {
    const unique = new Map(rows.map((row) => [row.id, row]));
    const list = [...unique.values()];
    if (list.length === 0) return [];

    const promotionIds = [
      ...new Set(
        list
          .map((row) => parseDeliverySourceRef(row.sourceRef).promotionId)
          .filter((id): id is string => Boolean(id)),
      ),
    ];
    const promotionTitles = new Map(
      (promotionIds.length
        ? await this.prisma.promotion.findMany({
            where: { id: { in: promotionIds } },
            select: { id: true, title: true },
          })
        : []
      ).map((row) => [row.id, row.title] as const),
    );

    const targets = [...new Set(list.map((row) => row.target).filter(Boolean))];
    const emails = targets.filter((target) => target.includes('@'));
    const phones = targets.filter((target) => !target.includes('@'));

    const phoneVariants = [
      ...new Set(
        phones.flatMap((phone) => {
          const digits = phone.replace(/[^\d]/g, '');
          const local = digits.startsWith('34') ? digits.slice(2) : digits;
          return [
            phone,
            digits,
            `+${digits}`,
            local,
            `+34${local}`,
            `34${local}`,
          ].filter(Boolean);
        }),
      ),
    ];

    const users =
      targets.length === 0
        ? []
        : await this.prisma.user.findMany({
            where: {
              OR: [
                ...(emails.length ? [{ email: { in: emails } }] : []),
                ...(phoneVariants.length
                  ? [{ phone: { in: phoneVariants } }]
                  : []),
              ],
            },
            select: {
              id: true,
              email: true,
              phone: true,
              fullName: true,
            },
            take: 500,
          });

    const byEmail = new Map(
      users.map((user) => [user.email.toLowerCase(), user] as const),
    );
    const byPhone = new Map<string, (typeof users)[number]>();
    for (const user of users) {
      const normalized = user.phone?.replace(/[^\d+]/g, '') || '';
      if (normalized) byPhone.set(normalized, user);
      const digits = normalized.replace(/^\+/, '');
      if (digits) byPhone.set(digits, user);
      if (user.phone) byPhone.set(user.phone, user);
    }

    return list.map((row) => {
      const matched =
        row.channel === 'email'
          ? byEmail.get(row.target.toLowerCase())
          : byPhone.get(row.target) ||
            byPhone.get(row.target.replace(/^\+/, '')) ||
            byPhone.get(row.target.replace(/[^\d]/g, ''));

      return {
        ...this.toDeliveryLogDto(row, promotionTitles),
        recipientName: matched?.fullName?.trim() || null,
        recipientEmail:
          matched?.email || (row.channel === 'email' ? row.target : null),
        recipientUserId: matched?.id || null,
      };
    });
  }

  async syncProSmsAlerts(onlyUserId?: string) {
    return this.notificationsService.syncProSmsAlerts({
      onlyUserId,
      sendConfirmation: true,
    });
  }

  /** Un SMS de prueba al admin autenticado (comprueba remitente Brevo). */
  sendSmsSenderProbe(adminUserId: string) {
    return this.notificationsService.sendSmsSenderProbe(adminUserId);
  }

  async dispatchPendingProAlertNotifications(force = false) {
    return this.notificationsService.notifyProUsersForPendingAlerts(20, {
      force,
    });
  }

  async sendProNotification(promotionId: string, kind: ProNotifyKind) {
    return this.notificationsService.sendSingleProNotification(
      promotionId,
      kind,
    );
  }

  async previewProNotification(promotionId: string, kind: ProNotifyKind) {
    return this.notificationsService.previewProEvent(promotionId, kind);
  }

  async previewMessageTemplates() {
    return this.notificationsService.previewAllTemplates();
  }

  async simulateProAlertNotifications(
    dto: SimulateProAlertsDto,
    userId: string,
  ) {
    return this.notificationsService.simulateProNotificationsForPromotion(
      dto.promotionId,
      {
        kinds: dto.kinds,
        onlyUserId: dto.onlyMe === false ? undefined : userId,
      },
    );
  }

  async listFiles(query: BackofficeListFilesDto) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    const search = query.q?.trim();
    return this.prisma.fileAsset.findMany({
      where: {
        entityType: this.validFileEntityType(query.entityType),
        entityId: query.entityId || undefined,
        status: this.validFileStatus(query.status),
        isPublic:
          query.isPublic === undefined ? undefined : query.isPublic === 'true',
        mimeType: query.mimeType
          ? { contains: query.mimeType, mode: 'insensitive' }
          : undefined,
        OR: search
          ? [
              { originalName: { contains: search, mode: 'insensitive' } },
              { s3Key: { contains: search, mode: 'insensitive' } },
              { entityId: { contains: search, mode: 'insensitive' } },
            ]
          : undefined,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  listFilesForEntity(entityType: string, entityId: string) {
    const parsedType = this.validFileEntityType(entityType);
    if (!parsedType) {
      throw new BadRequestException('Invalid file entity type');
    }
    return this.fileStorage.listForEntity(parsedType, entityId);
  }

  retryFileDeletion(fileAssetId: string) {
    return this.fileStorage.retryFailedDeletion(fileAssetId);
  }

  async listUsers(query: BackofficeListDto) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    const search = query.q?.trim();
    const emailFilter =
      query.emailVerified === 'verified'
        ? { emailVerifiedAt: { not: null } }
        : query.emailVerified === 'pending'
          ? { emailVerifiedAt: null }
          : undefined;
    const marketingFilter =
      query.marketing === 'opted_in'
        ? { marketingOptInAt: { not: null } }
        : query.marketing === 'opted_out'
          ? { marketingOptOutAt: { not: null }, marketingOptInAt: null }
          : query.marketing === 'never'
            ? { marketingOptInAt: null, marketingOptOutAt: null }
            : undefined;

    const andFilters = [
      emailFilter,
      marketingFilter,
      search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' as const } },
              { fullName: { contains: search, mode: 'insensitive' as const } },
              { phone: { contains: search, mode: 'insensitive' as const } },
              {
                stripeCustomerId: {
                  contains: search,
                  mode: 'insensitive' as const,
                },
              },
            ],
          }
        : undefined,
    ].filter((item): item is NonNullable<typeof item> => Boolean(item));

    const rows = await this.prisma.user.findMany({
      where: andFilters.length > 0 ? { AND: andFilters } : undefined,
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        plan: true,
        emailVerifiedAt: true,
        marketingOptInAt: true,
        marketingOptInVersion: true,
        marketingOptOutAt: true,
        createdAt: true,
        stripeCustomerId: true,
        proCancellationRequestedAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });

    const [
      verifiedCount,
      pendingCount,
      marketingOptInCount,
      marketingOptOutCount,
    ] = await Promise.all([
      this.prisma.user.count({ where: { emailVerifiedAt: { not: null } } }),
      this.prisma.user.count({ where: { emailVerifiedAt: null } }),
      this.prisma.user.count({ where: { marketingOptInAt: { not: null } } }),
      this.prisma.user.count({
        where: { marketingOptOutAt: { not: null }, marketingOptInAt: null },
      }),
    ]);

    return {
      items: rows.map((row) => ({
        ...row,
        emailVerifiedAt: row.emailVerifiedAt?.toISOString() ?? null,
        marketingOptInAt: row.marketingOptInAt?.toISOString() ?? null,
        marketingOptOutAt: row.marketingOptOutAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        proCancellationRequestedAt:
          row.proCancellationRequestedAt?.toISOString() ?? null,
      })),
      counts: {
        emailVerified: verifiedCount,
        emailPending: pendingCount,
        marketingOptIn: marketingOptInCount,
        marketingOptOut: marketingOptOutCount,
      },
    };
  }

  /** Leads de lista de espera mientras la venta está cerrada. */
  async listWaitlistLeads(query: BackofficeListDto) {
    const limit = Math.min(query.limit ?? 200, 500);
    const offset = query.offset ?? 0;
    const search = query.q?.trim();
    const rows = await this.prisma.waitlistLead.findMany({
      where: search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { product: { contains: search, mode: 'insensitive' } },
              { municipality: { contains: search, mode: 'insensitive' } },
              { sourcePath: { contains: search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
      select: {
        id: true,
        email: true,
        product: true,
        municipality: true,
        sourcePath: true,
        waitlistConsentAt: true,
        marketingConsentAt: true,
        userId: true,
        createdAt: true,
      },
    });
    return rows.map((row) => ({
      ...row,
      waitlistConsentAt: row.waitlistConsentAt.toISOString(),
      marketingConsentAt: row.marketingConsentAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listCancellationRequests() {
    return this.prisma.user.findMany({
      where: {
        proCancellationRequestedAt: { not: null },
        plan: UserPlan.pro,
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        plan: true,
        stripeCustomerId: true,
        proCancellationRequestedAt: true,
        createdAt: true,
      },
      orderBy: { proCancellationRequestedAt: 'asc' },
    });
  }

  async processCancellationRequest(userId: string) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        plan: true,
        stripeCustomerId: true,
        proCancellationRequestedAt: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (!existing.proCancellationRequestedAt) {
      throw new BadRequestException(
        'Este usuario no tiene una solicitud de baja pendiente.',
      );
    }

    let stripe;
    try {
      stripe = await this.billingService.cancelStripeSubscriptionsForUser({
        userId,
        email: existing.email,
        stripeCustomerId: existing.stripeCustomerId,
      });
    } catch (error) {
      throw new BadRequestException(
        `No se pudo cancelar en Stripe: ${
          error instanceof Error ? error.message : String(error)
        }. Revisa el Customer ID y vuelve a procesar.`,
      );
    }

    const periodEnd = stripe.periodEnd ? new Date(stripe.periodEnd) : null;
    const keepAccessUntilPeriodEnd = Boolean(
      stripe.canceled > 0 && periodEnd && periodEnd.getTime() > Date.now(),
    );

    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: {
          plan: keepAccessUntilPeriodEnd ? UserPlan.pro : UserPlan.free,
          proCancellationRequestedAt: keepAccessUntilPeriodEnd
            ? existing.proCancellationRequestedAt
            : null,
          stripeCustomerId: stripe.customerId ?? existing.stripeCustomerId,
        },
      }),
      this.prisma.subscription.updateMany({
        where: {
          userId,
          planKey: 'pro',
          status: {
            in: [SubscriptionStatus.active, SubscriptionStatus.trialing],
          },
        },
        data: keepAccessUntilPeriodEnd
          ? {
              cancelAt: periodEnd,
            }
          : {
              status: SubscriptionStatus.canceled,
              cancelAt: periodEnd ?? new Date(),
            },
      }),
    ]);

    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        plan: true,
        stripeCustomerId: true,
        proCancellationRequestedAt: true,
        createdAt: true,
      },
    });

    if (stripe.canceled > 0 || keepAccessUntilPeriodEnd) {
      const accessUntilLabel = periodEnd
        ? periodEnd.toLocaleDateString('es-ES', {
            timeZone: 'Europe/Madrid',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })
        : new Date().toLocaleDateString('es-ES', {
            timeZone: 'Europe/Madrid',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          });
      void this.notificationsService
        .notifyUserOfProCancellation({
          email: user.email,
          fullName: user.fullName,
          accessUntil: accessUntilLabel,
          stage: 'confirmed',
        })
        .catch(() => undefined);
    }

    return { user, stripe };
  }

  async updateUser(userId: string, dto: UpdateUserDto) {
    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, plan: true },
    });

    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (existing.role === UserRole.admin && dto.role === UserRole.user) {
      const admins = await this.prisma.user.count({
        where: { role: UserRole.admin },
      });
      if (admins <= 1) {
        throw new BadRequestException('Cannot demote the only admin user');
      }
    }

    const stripeCustomerId =
      dto.stripeCustomerId === undefined
        ? undefined
        : dto.stripeCustomerId?.trim() || null;

    if (stripeCustomerId) {
      const taken = await this.prisma.user.findFirst({
        where: {
          stripeCustomerId,
          id: { not: userId },
        },
        select: { email: true },
      });
      if (taken) {
        throw new BadRequestException(
          `Ese Stripe Customer ID ya está vinculado a ${taken.email}.`,
        );
      }
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        fullName: dto.fullName,
        role: dto.role,
        plan: dto.plan,
        ...(stripeCustomerId !== undefined ? { stripeCustomerId } : {}),
        ...(dto.plan === UserPlan.free
          ? { proCancellationRequestedAt: null }
          : {}),
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        plan: true,
        createdAt: true,
        stripeCustomerId: true,
        proCancellationRequestedAt: true,
      },
    });

    if (dto.plan === UserPlan.pro && existing.plan !== UserPlan.pro) {
      try {
        await this.notificationsService.enableProSmsAlerts(userId, {
          sourceRef: `pro_sms_configured:admin:${userId}`,
          sendConfirmation: true,
        });
      } catch (error) {
        // No bloquear el alta PRO en admin si Brevo falla.
        console.warn(
          `PRO SMS auto-enable after admin plan update failed for ${userId}: ${
            error instanceof Error ? error.message : 'unknown'
          }`,
        );
      }
    }

    return updated;
  }

  async deleteUser(userId: string, actorUserId: string) {
    if (userId === actorUserId) {
      throw new BadRequestException(
        'No puedes eliminar tu propia cuenta desde el panel.',
      );
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        role: true,
        email: true,
        stripeCustomerId: true,
      },
    });

    if (!existing) {
      throw new NotFoundException('User not found');
    }

    if (existing.role === UserRole.admin) {
      const admins = await this.prisma.user.count({
        where: { role: UserRole.admin },
      });
      if (admins <= 1) {
        throw new BadRequestException('Cannot delete the only admin user');
      }
    }

    // Con compras, suscripciones o consentimientos de checkout no se borra la
    // fila: el ON DELETE CASCADE eliminaría registros que hay que conservar.
    const [purchases, subscriptions, consents] = await Promise.all([
      this.prisma.purchase.count({ where: { userId } }),
      this.prisma.subscription.count({ where: { userId } }),
      this.prisma.purchaseConsent.count({ where: { userId } }),
    ]);
    if (purchases + subscriptions + consents > 0) {
      await this.usersService.anonymizeAccount(userId, {
        actorUserId,
        allowAdmin: true,
      });
      return {
        success: true as const,
        id: userId,
        email: existing.email,
        mode: 'anonymized' as const,
      };
    }

    // Cancela suscripciones Stripe si las hay; el borrado local sigue igual.
    try {
      await this.billingService.cancelStripeSubscriptionsForUser({
        userId: existing.id,
        email: existing.email,
        stripeCustomerId: existing.stripeCustomerId,
      });
    } catch {
      // El admin pide borrado completo local aunque Stripe falle.
    }

    await this.prisma.user.delete({ where: { id: userId } });
    return {
      success: true as const,
      id: userId,
      email: existing.email,
      mode: 'deleted' as const,
    };
  }

  async listNews(query: BackofficeListDto) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    return this.prisma.newsItem.findMany({
      orderBy: { publishedAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  async listCourses(query: BackofficeListDto) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    const courses = await this.prisma.course.findMany({
      orderBy: [{ order: 'asc' }, { createdAt: 'desc' }],
      take: limit,
      skip: offset,
      include: {
        modules: {
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          include: {
            lessons: {
              orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
              include: {
                blocks: {
                  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                  include: {
                    assets: {
                      orderBy: { createdAt: 'asc' },
                      include: { fileAsset: true },
                    },
                  },
                },
                assets: {
                  orderBy: { createdAt: 'asc' },
                  include: { fileAsset: true },
                },
                resources: {
                  orderBy: { createdAt: 'asc' },
                  include: { fileAsset: true },
                },
              },
            },
          },
        },
        assets: {
          orderBy: { createdAt: 'asc' },
          include: { fileAsset: true },
        },
        accessRules: { orderBy: { createdAt: 'asc' } },
      },
    });

    return Promise.all(
      courses.map((course) => this.withSignedCourseAssetsForBackoffice(course)),
    );
  }

  async createCourse(dto: CreateCourseDto) {
    const commercial = inferCourseCommercialFields({
      pricingType: dto.pricingType,
      accessType: dto.accessType,
      price: dto.price,
    });
    return this.prisma.course.create({
      data: {
        slug: dto.slug,
        title: dto.title,
        shortDescription: this.nullableText(dto.shortDescription),
        longDescription: this.nullableText(dto.longDescription),
        coverImage: this.nullableText(dto.coverImage),
        pricingType: commercial.pricingType,
        price: this.nullableDecimal(dto.price),
        salePrice: this.nullableDecimal(dto.salePrice),
        currency: this.nullableText(dto.currency),
        stripePaymentLink: this.nullableText(dto.stripePaymentLink),
        status: dto.status,
        accessType: commercial.accessType ?? dto.accessType,
        format: dto.format ?? CourseFormat.standard,
        order: dto.order ?? 0,
        seoTitle: this.nullableText(dto.seoTitle),
        seoDescription: this.nullableText(dto.seoDescription),
        seoMetadata: this.coerceJsonValue(dto.seoMetadata),
        publishedAt: dto.publishedAt
          ? new Date(dto.publishedAt)
          : dto.status === 'published'
            ? new Date()
            : undefined,
      },
    });
  }

  async updateCourse(courseId: string, dto: UpdateCourseDto) {
    const commercial = inferCourseCommercialFields({
      pricingType: dto.pricingType,
      accessType: dto.accessType,
      price: dto.price,
    });
    return this.prisma.course.update({
      where: { id: courseId },
      data: {
        slug: dto.slug,
        title: dto.title,
        shortDescription: this.nullableText(dto.shortDescription),
        longDescription: this.nullableText(dto.longDescription),
        coverImage: this.nullableText(dto.coverImage),
        pricingType: commercial.pricingType,
        accessType: commercial.accessType,
        price: this.nullableDecimal(dto.price),
        salePrice: this.nullableDecimal(dto.salePrice),
        currency: this.nullableText(dto.currency),
        stripePaymentLink: this.nullableText(dto.stripePaymentLink),
        status: dto.status,
        format: dto.format,
        order: dto.order,
        seoTitle: this.nullableText(dto.seoTitle),
        seoDescription: this.nullableText(dto.seoDescription),
        seoMetadata: this.coerceJsonValue(dto.seoMetadata),
        publishedAt: dto.publishedAt
          ? new Date(dto.publishedAt)
          : dto.status === 'published'
            ? new Date()
            : undefined,
      },
    });
  }

  async listAccessUsers(query: BackofficeListDto) {
    const limit = Math.min(query.limit ?? 100, 500);
    const offset = query.offset ?? 0;
    const search = query.q?.trim();
    return this.prisma.user.findMany({
      where: search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { fullName: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
            ],
          }
        : undefined,
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        plan: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    });
  }

  async getAccessUser(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        plan: true,
      },
    });
    if (!user) {
      throw new NotFoundException('User not found');
    }

    const [
      courses,
      services,
      courseAccesses,
      serviceAccesses,
      purchases,
      purchaseConsents,
      contentSupplyEvents,
      subscriptions,
    ] = await Promise.all([
      this.prisma.course.findMany({
        orderBy: [{ order: 'asc' }, { createdAt: 'desc' }],
      }),
      this.prisma.service.findMany({ orderBy: { createdAt: 'desc' } }),
      this.prisma.userCourseAccess.findMany({
        where: { userId },
        select: {
          courseId: true,
          isActive: true,
          activatedAt: true,
          activatedBy: true,
          activatedByAdmin: true,
          notes: true,
        },
      }),
      this.prisma.userServiceAccess.findMany({
        where: { userId },
        select: {
          serviceId: true,
          isActive: true,
          activatedAt: true,
          activatedBy: true,
          activatedByAdmin: true,
          notes: true,
        },
      }),
      this.prisma.purchase.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          productKey: true,
          status: true,
          amount: true,
          currency: true,
          purchasedAt: true,
          createdAt: true,
          courseId: true,
          providerRef: true,
        },
      }),
      this.prisma.purchaseConsent.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          purchaseId: true,
          stripeSessionId: true,
          productKey: true,
          courseId: true,
          termsVersion: true,
          termsAcceptedAt: true,
          immediateConsentVersion: true,
          immediateAcceptedAt: true,
          confirmationEmailStatus: true,
          confirmationEmailSentAt: true,
          firstContentOpenedAt: true,
          lastContentOpenedAt: true,
          accessGrantedAt: true,
          createdAt: true,
        },
      }),
      this.prisma.contentSupplyEvent.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          courseId: true,
          consentId: true,
          productKey: true,
          kind: true,
          path: true,
          createdAt: true,
        },
      }),
      this.prisma.subscription.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: {
          id: true,
          status: true,
          planKey: true,
          currentPeriodStart: true,
          currentPeriodEnd: true,
          cancelAt: true,
          providerRef: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      user,
      courses,
      services,
      courseAccesses,
      serviceAccesses,
      purchases: purchases.map((row) => ({
        ...row,
        amount: row.amount != null ? Number(row.amount) : null,
        purchasedAt: row.purchasedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      purchaseConsents: purchaseConsents.map((row) => ({
        ...row,
        termsAcceptedAt: row.termsAcceptedAt.toISOString(),
        immediateAcceptedAt: row.immediateAcceptedAt?.toISOString() ?? null,
        confirmationEmailSentAt:
          row.confirmationEmailSentAt?.toISOString() ?? null,
        firstContentOpenedAt: row.firstContentOpenedAt?.toISOString() ?? null,
        lastContentOpenedAt: row.lastContentOpenedAt?.toISOString() ?? null,
        accessGrantedAt: row.accessGrantedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      contentSupplyEvents: contentSupplyEvents.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
      })),
      subscriptions: subscriptions.map((row) => ({
        ...row,
        currentPeriodStart: row.currentPeriodStart?.toISOString() ?? null,
        currentPeriodEnd: row.currentPeriodEnd?.toISOString() ?? null,
        cancelAt: row.cancelAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
    };
  }

  async upsertCourseAccess(
    userId: string,
    courseId: string,
    dto: UpdateAccessDto,
    adminId?: string,
  ) {
    await this.ensureUserAndCourse(userId, courseId);
    const access = await this.prisma.userCourseAccess.upsert({
      where: { userId_courseId: { userId, courseId } },
      create: {
        userId,
        courseId,
        isActive: dto.isActive ?? true,
        activatedBy: adminId,
        activatedByAdmin: true,
        notes: dto.notes,
      },
      update: {
        isActive: dto.isActive,
        activatedBy: adminId,
        activatedByAdmin: true,
        notes: dto.notes,
        activatedAt: dto.isActive === true ? new Date() : undefined,
      },
    });
    await this.writeAuditLog(
      adminId,
      'access.course.updated',
      'UserCourseAccess',
      access.id,
      {
        userId,
        courseId,
        isActive: access.isActive,
      },
    );
    return access;
  }

  async upsertServiceAccess(
    userId: string,
    serviceId: string,
    dto: UpdateAccessDto,
    adminId?: string,
  ) {
    await this.ensureUserAndService(userId, serviceId);
    const access = await this.prisma.userServiceAccess.upsert({
      where: { userId_serviceId: { userId, serviceId } },
      create: {
        userId,
        serviceId,
        isActive: dto.isActive ?? true,
        activatedBy: adminId,
        activatedByAdmin: true,
        notes: dto.notes,
      },
      update: {
        isActive: dto.isActive,
        activatedBy: adminId,
        activatedByAdmin: true,
        notes: dto.notes,
        activatedAt: dto.isActive === true ? new Date() : undefined,
      },
    });
    await this.writeAuditLog(
      adminId,
      'access.service.updated',
      'UserServiceAccess',
      access.id,
      {
        userId,
        serviceId,
        isActive: access.isActive,
      },
    );
    return access;
  }

  async deleteCourse(courseId: string) {
    await this.ensureCourse(courseId);
    await this.deleteCourseAssets(courseId);
    await this.prisma.course.delete({ where: { id: courseId } });
    return { deleted: true };
  }

  async createCourseModule(courseId: string, dto: CreateCourseModuleDto) {
    await this.ensureCourse(courseId);

    return this.prisma.courseModule.create({
      data: {
        courseId,
        title: dto.title,
        description: dto.description,
        order: dto.order ?? 0,
        visibility: dto.visibility,
      },
    });
  }

  async reorderCourseModules(courseId: string, moduleIds: string[]) {
    const modules = await this.prisma.courseModule.findMany({
      where: { id: { in: moduleIds }, courseId },
      select: { id: true },
    });

    if (modules.length !== moduleIds.length) {
      throw new BadRequestException(
        'Some modules do not belong to this course',
      );
    }

    await this.prisma.$transaction(
      moduleIds.map((id, index) =>
        this.prisma.courseModule.update({
          where: { id },
          data: { order: index },
        }),
      ),
    );

    return this.prisma.courseModule.findMany({
      where: { courseId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async updateCourseModule(moduleId: string, dto: UpdateCourseModuleDto) {
    return this.prisma.courseModule.update({
      where: { id: moduleId },
      data: {
        title: dto.title,
        description: dto.description,
        order: dto.order,
        visibility: dto.visibility,
      },
    });
  }

  async deleteCourseModule(moduleId: string) {
    const module = await this.prisma.courseModule.findUnique({
      where: { id: moduleId },
      select: { id: true },
    });
    if (!module) {
      throw new NotFoundException('Module not found');
    }
    await this.deleteCourseAssetFiles({ moduleId });
    await this.deleteCourseResourceAssets({ moduleId });
    await this.prisma.courseModule.delete({ where: { id: moduleId } });
    return { deleted: true };
  }

  async createCourseLesson(moduleId: string, dto: CreateCourseLessonDto) {
    const module = await this.prisma.courseModule.findUnique({
      where: { id: moduleId },
      select: { id: true, courseId: true },
    });

    if (!module) {
      throw new NotFoundException('Module not found');
    }

    return this.prisma.courseLesson.create({
      data: {
        courseId: module.courseId,
        moduleId: module.id,
        title: dto.title,
        slug: dto.slug,
        summary: this.nullableText(dto.summary),
        contentJson: this.coerceJsonValue(dto.contentJson),
        order: dto.order ?? 0,
        durationMinutes: dto.durationMinutes,
        status: dto.status,
        type: dto.type,
      },
    });
  }

  async reorderCourseLessons(moduleId: string, lessonIds: string[]) {
    const lessons = await this.prisma.courseLesson.findMany({
      where: { id: { in: lessonIds }, moduleId },
      select: { id: true },
    });

    if (lessons.length !== lessonIds.length) {
      throw new BadRequestException(
        'Some lessons do not belong to this module',
      );
    }

    await this.prisma.$transaction(
      lessonIds.map((id, index) =>
        this.prisma.courseLesson.update({
          where: { id },
          data: { order: index },
        }),
      ),
    );

    return this.prisma.courseLesson.findMany({
      where: { moduleId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
    });
  }

  async updateCourseLesson(lessonId: string, dto: UpdateCourseLessonDto) {
    return this.prisma.courseLesson.update({
      where: { id: lessonId },
      data: {
        title: dto.title,
        slug: dto.slug,
        summary: this.nullableText(dto.summary),
        contentJson: this.coerceJsonValue(dto.contentJson),
        order: dto.order,
        durationMinutes: dto.durationMinutes,
        status: dto.status,
        type: dto.type,
      },
    });
  }

  async deleteCourseLesson(lessonId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { id: true },
    });
    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }
    await this.deleteCourseAssetFiles({ lessonId });
    await this.deleteCourseResourceAssets({ lessonId });
    await this.prisma.courseLesson.delete({ where: { id: lessonId } });
    return { deleted: true };
  }

  async createCourseContentBlock(
    lessonId: string,
    dto: CreateCourseContentBlockDto,
  ) {
    await this.ensureLesson(lessonId);
    return this.prisma.courseContentBlock.create({
      data: {
        lessonId,
        type: dto.type,
        content: this.coerceRequiredJsonValue(dto.content),
        order: dto.order ?? 0,
      },
      include: {
        assets: {
          orderBy: { createdAt: 'asc' },
          include: { fileAsset: true },
        },
      },
    });
  }

  async reorderCourseContentBlocks(lessonId: string, blockIds: string[]) {
    const blocks = await this.prisma.courseContentBlock.findMany({
      where: { id: { in: blockIds }, lessonId },
      select: { id: true },
    });

    if (blocks.length !== blockIds.length) {
      throw new BadRequestException('Some blocks do not belong to this lesson');
    }

    await this.prisma.$transaction(
      blockIds.map((id, index) =>
        this.prisma.courseContentBlock.update({
          where: { id },
          data: { order: index },
        }),
      ),
    );

    return this.prisma.courseContentBlock.findMany({
      where: { lessonId },
      orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
      include: {
        assets: {
          orderBy: { createdAt: 'asc' },
          include: { fileAsset: true },
        },
      },
    });
  }

  async updateCourseContentBlock(
    blockId: string,
    dto: UpdateCourseContentBlockDto,
  ) {
    return this.prisma.courseContentBlock.update({
      where: { id: blockId },
      data: {
        type: dto.type,
        content: this.coerceJsonValue(dto.content),
        order: dto.order,
      },
      include: {
        assets: {
          orderBy: { createdAt: 'asc' },
          include: { fileAsset: true },
        },
      },
    });
  }

  async deleteCourseContentBlock(blockId: string) {
    const block = await this.prisma.courseContentBlock.findUnique({
      where: { id: blockId },
      select: { id: true },
    });
    if (!block) {
      throw new NotFoundException('Content block not found');
    }

    await this.deleteCourseAssetFiles({ blockId });
    await this.prisma.courseContentBlock.delete({ where: { id: blockId } });
    return { deleted: true };
  }

  async deleteCourseAsset(assetId: string) {
    const asset = await this.prisma.courseAsset.findUnique({
      where: { id: assetId },
      select: { id: true, fileAssetId: true, s3Key: true },
    });
    if (!asset) {
      throw new NotFoundException('Course asset not found');
    }

    await this.deleteLinkedAsset(asset.fileAssetId, asset.s3Key);
    await this.prisma.courseAsset.delete({ where: { id: assetId } });
    return { deleted: true };
  }

  async deleteCourseResource(resourceId: string) {
    const resource = await this.prisma.courseResource.findUnique({
      where: { id: resourceId },
      select: { id: true, fileAssetId: true, storagePath: true },
    });

    if (!resource) {
      throw new NotFoundException('Course resource not found');
    }

    await this.deleteLinkedAsset(resource.fileAssetId, resource.storagePath);
    await this.prisma.courseResource.delete({ where: { id: resourceId } });
    return { deleted: true };
  }

  async uploadCourseResource(
    lessonId: string,
    dto: UploadCourseAssetDto,
    file: Express.Multer.File,
    uploadedByUserId?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { id: true, courseId: true, moduleId: true },
    });

    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }

    const asset = await this.fileStorage.uploadFile({
      entityType: 'lesson',
      entityId: lesson.id,
      folder: `courses/${lesson.courseId}/${lessonId}`,
      file,
      isPublic: dto.kind === 'image',
      uploadedByUserId,
      allowedMimeTypes: ALLOWED_COURSE_ASSET_MIME_TYPES,
      maxSizeBytes: getCourseAssetMaxSizeBytes(),
    });

    const created = await this.prisma.courseResource.create({
      data: {
        courseId: lesson.courseId,
        moduleId: lesson.moduleId,
        lessonId: lesson.id,
        fileAssetId: asset.id,
        kind: dto.kind,
        fileType: file.mimetype,
        originalName: file.originalname,
        storagePath: asset.s3Key,
        publicUrl: asset.url || '',
      },
    });

    if (created.fileAssetId) {
      try {
        const access = await this.fileStorage.getAccessibleUrl(
          created.fileAssetId,
          true,
          { preferSigned: true },
        );
        return { ...created, publicUrl: access.url || created.publicUrl };
      } catch {
        return created;
      }
    }

    return created;
  }

  async uploadCourseBlockAsset(
    blockId: string,
    dto: UploadCourseBlockAssetDto,
    file: Express.Multer.File,
    uploadedByUserId?: string,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const block = await this.prisma.courseContentBlock.findUnique({
      where: { id: blockId },
      select: {
        id: true,
        lesson: {
          select: {
            id: true,
            courseId: true,
            moduleId: true,
            course: {
              select: { pricingType: true, accessType: true },
            },
          },
        },
      },
    });

    if (!block) {
      throw new NotFoundException('Content block not found');
    }

    const isFreeCourse =
      block.lesson.course.pricingType === 'free' &&
      block.lesson.course.accessType === 'free';
    const isPublic =
      dto.isPublic === 'true' &&
      dto.kind === CourseAssetKind.image &&
      isFreeCourse;

    const asset = await this.fileStorage.uploadFile({
      entityType: 'lesson',
      entityId: block.lesson.id,
      folder: `courses/${block.lesson.courseId}/${block.lesson.id}/blocks/${block.id}`,
      file,
      isPublic,
      uploadedByUserId,
      allowedMimeTypes: ALLOWED_COURSE_ASSET_MIME_TYPES,
      maxSizeBytes: getCourseAssetMaxSizeBytes(),
    });

    const courseAsset = await this.prisma.courseAsset.create({
      data: {
        courseId: block.lesson.courseId,
        moduleId: block.lesson.moduleId,
        lessonId: block.lesson.id,
        blockId: block.id,
        fileAssetId: asset.id,
        kind: dto.kind,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        s3Key: asset.s3Key,
        url: asset.url,
        isPublic,
        altText: this.nullableText(dto.altText),
        caption: this.nullableText(dto.caption),
      },
      include: { fileAsset: true },
    });

    const signed = await this.fileStorage.getAccessibleUrl(asset.id, true, {
      preferSigned: true,
    });
    return { ...courseAsset, url: signed.url || courseAsset.url };
  }

  async uploadCourseCover(
    courseId: string,
    file: Express.Multer.File,
    uploadedByUserId?: string,
  ) {
    await this.ensureCourse(courseId);
    await this.deleteCourseAssetFiles({
      courseId,
      kind: CourseAssetKind.cover,
    });
    await this.fileStorage.deleteAssetsForEntity('course', courseId);

    const asset = await this.fileStorage.uploadFile({
      entityType: 'course',
      entityId: courseId,
      folder: `courses/${courseId}/cover`,
      file,
      isPublic: true,
      uploadedByUserId,
      allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp'],
      maxSizeBytes: getCourseCoverMaxSizeBytes(),
    });

    await this.prisma.courseAsset.create({
      data: {
        courseId,
        fileAssetId: asset.id,
        kind: CourseAssetKind.cover,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
        s3Key: asset.s3Key,
        url: asset.url,
        isPublic: true,
      },
    });

    const updated = await this.prisma.course.update({
      where: { id: courseId },
      data: { coverImage: asset.url },
      include: {
        modules: {
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          include: {
            lessons: {
              orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
              include: {
                blocks: {
                  orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
                  include: {
                    assets: {
                      orderBy: { createdAt: 'asc' },
                      include: { fileAsset: true },
                    },
                  },
                },
                assets: {
                  orderBy: { createdAt: 'asc' },
                  include: { fileAsset: true },
                },
                resources: {
                  orderBy: { createdAt: 'asc' },
                  include: { fileAsset: true },
                },
              },
            },
          },
        },
        assets: {
          orderBy: { createdAt: 'asc' },
          include: { fileAsset: true },
        },
      },
    });
    return this.withSignedCourseAssetsForBackoffice(updated);
  }

  async createCourseAccessRule(
    courseId: string,
    dto: CreateCourseAccessRuleDto,
  ) {
    await this.ensureCourse(courseId);
    this.validateCourseAccessRuleConfig(dto.ruleType, dto.configJson);
    return this.prisma.courseAccessRule.create({
      data: {
        courseId,
        ruleType: dto.ruleType,
        configJson: this.coerceRequiredJsonValue(dto.configJson),
      },
    });
  }

  async updateCourseAccessRule(ruleId: string, dto: UpdateCourseAccessRuleDto) {
    if (dto.ruleType && dto.configJson) {
      this.validateCourseAccessRuleConfig(dto.ruleType, dto.configJson);
    }
    return this.prisma.courseAccessRule.update({
      where: { id: ruleId },
      data: {
        ruleType: dto.ruleType,
        configJson: this.coerceJsonValue(dto.configJson),
      },
    });
  }

  async deleteCourseAccessRule(ruleId: string) {
    await this.prisma.courseAccessRule.delete({ where: { id: ruleId } });
    return { deleted: true };
  }

  async createNews(dto: CreateNewsItemDto) {
    const token = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const itemUrl =
      dto.itemUrl ?? `${dto.sourceUrl.replace(/\/$/, '')}#manual-${token}`;
    const slug = this.buildSlug(dto.title, token);

    const created = await this.prisma.newsItem.create({
      data: {
        slug,
        sourceName: dto.sourceName,
        sourceUrl: dto.sourceUrl,
        itemUrl,
        title: dto.title,
        rawText: dto.rawText,
        summary: dto.summary,
        body: dto.body,
        practicalImpact: dto.practicalImpact,
        topic: dto.topic,
        relevance: dto.relevance,
        category: 'general',
        // Creación manual en admin: publicada tras revisión humana implícita.
        editorialStatus: 'published',
        reviewedAt: new Date(),
        contentHash: `manual-${token}`,
        publishedAt: new Date(dto.publishedAt),
      },
    });

    await this.newsCover.attachGeneratedCover(created.id).catch(() => false);
    return this.prisma.newsItem.findUniqueOrThrow({
      where: { id: created.id },
    });
  }

  /** Sube el PDF de una guía (solo lectura en el producto; privado en S3). */
  async uploadCourseGuidePdf(
    courseId: string,
    file: Express.Multer.File,
    uploadedByUserId?: string,
  ) {
    const course = await this.ensureCourse(courseId);
    if (file.mimetype !== 'application/pdf') {
      throw new BadRequestException('La guía debe ser un PDF.');
    }

    if (course.guidePdfAssetId) {
      await this.fileStorage
        .deleteAsset(course.guidePdfAssetId)
        .catch(() => undefined);
    }

    const asset = await this.fileStorage.uploadFile({
      entityType: 'course',
      entityId: courseId,
      folder: `courses/${courseId}/guide`,
      file,
      isPublic: false,
      uploadedByUserId,
      allowedMimeTypes: ['application/pdf'],
      maxSizeBytes: getCourseAssetMaxSizeBytes(),
    });

    return this.prisma.course.update({
      where: { id: courseId },
      data: {
        format: CourseFormat.guide_pdf,
        guidePdfAssetId: asset.id,
      },
      include: {
        modules: {
          orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
          include: {
            lessons: {
              orderBy: [{ order: 'asc' }, { createdAt: 'asc' }],
            },
          },
        },
      },
    });
  }

  async updateNews(newsId: string, dto: UpdateBackofficeNewsItemDto) {
    const existing = await this.ensureNews(newsId);
    const nextSlug = dto.title
      ? this.buildSlug(dto.title, existing.slug || existing.id)
      : existing.slug;

    return this.prisma.newsItem.update({
      where: { id: newsId },
      data: {
        slug: nextSlug ?? undefined,
        title: dto.title,
        sourceName: dto.sourceName,
        sourceUrl: dto.sourceUrl,
        rawText: dto.rawText,
        summary: dto.summary,
        body: dto.body,
        practicalImpact: dto.practicalImpact,
        topic: dto.topic,
        relevance: dto.relevance,
        editorialStatus: dto.editorialStatus,
        correctionNote: dto.correctionNote,
        reviewedAt:
          dto.editorialStatus || dto.correctionNote
            ? new Date()
            : existing.reviewedAt,
        publishedAt: dto.publishedAt ? new Date(dto.publishedAt) : undefined,
      },
    });
  }

  async deleteNews(newsId: string) {
    await this.ensureNews(newsId);
    await this.fileStorage.deleteAssetsForEntity('news', newsId);
    await this.prisma.newsItem.delete({ where: { id: newsId } });
    return { deleted: true };
  }

  async listPromotions(query: BackofficeListPromotionsDto) {
    const search = query.q?.trim();
    const where: Prisma.PromotionWhereInput = {
      status: this.validStatus(query.status) ?? undefined,
      OR: search
        ? [
            { title: { contains: search, mode: 'insensitive' } },
            { municipality: { contains: search, mode: 'insensitive' } },
            { province: { contains: search, mode: 'insensitive' } },
            { promoter: { contains: search, mode: 'insensitive' } },
            { publicDescription: { contains: search, mode: 'insensitive' } },
          ]
        : undefined,
    };

    const limit = Math.min(query.limit ?? 200, 500);
    const offset = query.offset ?? 0;

    const promotions = await this.prisma.promotion.findMany({
      where,
      orderBy: [{ updatedAt: 'desc' }],
      include: {
        documents: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
        units: {
          orderBy: { rowOrder: 'asc' },
          take: 3,
        },
      },
      take: limit,
      skip: offset,
    });

    return Promise.all(
      promotions.map((promotion) =>
        this.withSignedPromotionDocuments(promotion),
      ),
    );
  }

  async createPromotion(dto: CreatePromotionDto) {
    const source = await this.getManualSource();
    const status = dto.status || 'pending_review';
    const promotion = await this.prisma.promotion.create({
      data: {
        sourceId: source.id,
        title: dto.title,
        sourceUrl:
          dto.sourceUrl ||
          process.env.FRONTEND_URL ||
          'https://radar-vpo.local/manual-promotion',
        location: this.nullableText(dto.location),
        municipality: this.nullableText(dto.municipality),
        province: this.nullableText(dto.province),
        promotionType: dto.promotionType || 'desconocido',
        status,
        ...(status === 'pending_review' ? { alertDetectedAt: new Date() } : {}),
        promoter: this.nullableText(dto.promoter),
        totalHomes: dto.totalHomes,
        publicDescription: this.nullableText(dto.publicDescription),
      },
      include: {
        documents: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
        units: { orderBy: { rowOrder: 'asc' } },
      },
    });

    if (status === 'pending_review') {
      void this.notificationsService
        .notifyProUsersForPromotion(promotion.id, {
          trigger: 'admin_create_promotion',
        })
        .catch(() => undefined);
    } else if (
      status === 'published_unreviewed' ||
      status === 'published_reviewed'
    ) {
      void this.notificationsService
        .notifyProUsersForPublication(promotion.id, {
          trigger: 'admin_create_promotion',
        })
        .catch(() => undefined);
    }

    return this.withSignedPromotionDocuments(promotion);
  }

  async getPromotion(promotionId: string) {
    const promotion = await this.prisma.promotion.findUnique({
      where: { id: promotionId },
      include: {
        documents: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
        units: { orderBy: { rowOrder: 'asc' } },
      },
    });

    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }

    return this.withSignedPromotionDocuments(promotion);
  }

  async previewPromotion(promotionId: string) {
    const promotion = await this.getPromotion(promotionId);
    return {
      id: promotion.id,
      title: promotion.title,
      status: promotion.status,
      promotionType: promotion.promotionType,
      municipality: promotion.municipality,
      province: promotion.province,
      promoter: promotion.promoter,
      totalHomes: promotion.totalHomes,
      publicDescription:
        promotion.publicDescription ||
        'Estamos analizando esta promocion y actualizando la informacion.',
      availableUnitsText: promotion.availableUnitsText,
      importantDates: promotion.importantDates,
      requirements: promotion.requirements,
      economicInfo: promotion.economicInfo,
      contactInfo: promotion.contactInfo,
      feesAndReservations: promotion.feesAndReservations,
      units: promotion.units,
      documents: promotion.documents,
    };
  }

  async updatePromotion(promotionId: string, dto: UpdatePromotionDto) {
    await this.ensurePromotion(promotionId);

    const data: Prisma.PromotionUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.location !== undefined) data.location = dto.location;
    if (dto.municipality !== undefined) data.municipality = dto.municipality;
    if (dto.province !== undefined) data.province = dto.province;
    if (dto.promotionType !== undefined) data.promotionType = dto.promotionType;
    if (dto.promoter !== undefined) data.promoter = dto.promoter;
    if (dto.totalHomes !== undefined) data.totalHomes = dto.totalHomes;
    if (dto.publicDescription !== undefined)
      data.publicDescription = dto.publicDescription;
    if (dto.availableUnitsText !== undefined)
      data.availableUnitsText = dto.availableUnitsText;
    if (dto.statusMessage !== undefined) data.statusMessage = dto.statusMessage;

    const importantDates = this.parseJsonField(dto.importantDatesJson);
    if (importantDates !== undefined) data.importantDates = importantDates;
    const requirements = this.parseJsonField(dto.requirementsJson);
    if (requirements !== undefined) data.requirements = requirements;
    const economicInfo = this.parseJsonField(dto.economicInfoJson);
    if (economicInfo !== undefined) data.economicInfo = economicInfo;
    const feesAndReservations = this.parseJsonField(
      dto.feesAndReservationsJson,
    );
    if (feesAndReservations !== undefined)
      data.feesAndReservations = feesAndReservations;
    const contactInfo = this.parseJsonField(dto.contactInfoJson);
    if (contactInfo !== undefined) data.contactInfo = contactInfo;

    return this.prisma.promotion.update({
      where: { id: promotionId },
      data,
      include: {
        documents: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }] },
        units: { orderBy: { rowOrder: 'asc' } },
      },
    });
  }

  /**
   * Soft-delete: archiva y marca eliminación manual para que el scraper
   * no vuelva a publicar la misma fuente en el siguiente chequeo.
   */
  async deletePromotion(promotionId: string) {
    const promotion = await this.ensurePromotion(promotionId);
    const documents = await this.prisma.promotionDocument.findMany({
      where: { promotionId },
      select: { fileAssetId: true, storagePath: true },
    });

    for (const document of documents) {
      await this.deleteLinkedAsset(document.fileAssetId, document.storagePath);
    }

    await this.prisma.promotionDocument.deleteMany({ where: { promotionId } });
    await this.prisma.promotion.update({
      where: { id: promotionId },
      data: {
        status: 'archived',
        manuallyRemovedAt: new Date(),
        statusMessage: `Eliminada manualmente. No se volverá a importar desde ${promotion.sourceUrl}.`,
      },
    });
    return { deleted: true, softDeleted: true };
  }

  async updatePromotionStatus(
    promotionId: string,
    dto: UpdatePromotionStatusDto,
  ) {
    const current = await this.prisma.promotion.findUnique({
      where: { id: promotionId },
      select: { status: true },
    });
    if (!current) {
      throw new NotFoundException('Promotion not found');
    }

    const promotion = await this.prisma.promotion.update({
      where: { id: promotionId },
      data: {
        status: dto.status,
        ...(dto.status === 'pending_review' &&
        current.status !== 'pending_review'
          ? { alertDetectedAt: new Date() }
          : {}),
      },
    });

    if (
      dto.status === 'pending_review' &&
      current.status !== 'pending_review'
    ) {
      void this.notificationsService
        .notifyProUsersForPromotion(promotionId, {
          trigger: 'admin_status_change',
        })
        .catch(() => undefined);
    }

    if (
      (dto.status === 'published_unreviewed' ||
        dto.status === 'published_reviewed') &&
      current.status !== 'published_unreviewed' &&
      current.status !== 'published_reviewed'
    ) {
      void this.notificationsService
        .notifyProUsersForPublication(promotionId, {
          trigger: 'admin_status_change',
        })
        .catch(() => undefined);
    }

    return promotion;
  }

  async createUnit(promotionId: string, dto: UpsertUnitDto) {
    await this.ensurePromotion(promotionId);

    const maxOrder = await this.prisma.promotionUnit.aggregate({
      where: { promotionId },
      _max: { rowOrder: true },
    });

    return this.prisma.promotionUnit.create({
      data: {
        ...this.mapUnitCreatePayload(promotionId, dto),
        rowOrder: dto.rowOrder ?? (maxOrder._max.rowOrder ?? -1) + 1,
      },
    });
  }

  async updateUnit(promotionId: string, unitId: string, dto: UpsertUnitDto) {
    await this.ensureUnit(promotionId, unitId);

    return this.prisma.promotionUnit.update({
      where: { id: unitId },
      data: this.mapUnitPayload(dto),
    });
  }

  async deleteUnit(promotionId: string, unitId: string) {
    await this.ensureUnit(promotionId, unitId);
    await this.prisma.promotionUnit.delete({ where: { id: unitId } });
    return { deleted: true };
  }

  async deleteAllUnits(promotionId: string) {
    await this.ensurePromotion(promotionId);
    const deleted = await this.prisma.promotionUnit.deleteMany({
      where: { promotionId },
    });
    return { deleted: true, count: deleted.count };
  }

  async duplicateUnit(promotionId: string, unitId: string) {
    const existing = await this.ensureUnit(promotionId, unitId);
    const maxOrder = await this.prisma.promotionUnit.aggregate({
      where: { promotionId },
      _max: { rowOrder: true },
    });

    return this.prisma.promotionUnit.create({
      data: {
        promotionId,
        rowOrder: (maxOrder._max.rowOrder ?? 0) + 1,
        unitLabel: existing.unitLabel,
        building: existing.building,
        stair: existing.stair,
        floor: existing.floor,
        door: existing.door,
        bedrooms: existing.bedrooms,
        bathrooms: existing.bathrooms,
        usefulAreaM2: existing.usefulAreaM2,
        builtAreaM2: existing.builtAreaM2,
        priceSale: existing.priceSale,
        monthlyRent: existing.monthlyRent,
        reservation: existing.reservation,
        notes: existing.notes,
        extraData:
          existing.extraData === null
            ? undefined
            : (existing.extraData as Prisma.InputJsonValue),
      },
    });
  }

  async reorderUnits(promotionId: string, unitIds: string[]) {
    await this.ensurePromotion(promotionId);

    const existing = await this.prisma.promotionUnit.findMany({
      where: { promotionId },
      select: { id: true },
    });
    const existingIds = new Set(existing.map((item) => item.id));

    if (unitIds.some((id) => !existingIds.has(id))) {
      throw new BadRequestException(
        'Some unit ids do not belong to this promotion',
      );
    }

    await this.prisma.$transaction(
      unitIds.map((unitId, index) =>
        this.prisma.promotionUnit.update({
          where: { id: unitId },
          data: { rowOrder: index },
        }),
      ),
    );

    return this.prisma.promotionUnit.findMany({
      where: { promotionId },
      orderBy: { rowOrder: 'asc' },
    });
  }

  async importUnitsFromPaste(promotionId: string, text: string) {
    await this.ensurePromotion(promotionId);

    const lines = text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (lines.length < 2) {
      throw new BadRequestException(
        'Paste must include header and at least one row',
      );
    }

    const detectDelimiter = (headerLine: string) => {
      if (headerLine.includes('\t')) return '\t';
      const commas = (headerLine.match(/,/g) || []).length;
      const semicolons = (headerLine.match(/;/g) || []).length;
      return semicolons > commas ? ';' : ',';
    };

    const delimiter = detectDelimiter(lines[0]);
    const normalizeHeader = (value: string) =>
      value
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]/g, '');
    const headers = lines[0]
      .split(delimiter)
      .map((value) => normalizeHeader(value));
    const rows = lines
      .slice(1)
      .map((line) => line.split(delimiter).map((value) => value.trim()));

    const knownHeaders = new Set([
      'unitlabel',
      'unidad',
      'label',
      'ord',
      'ordre',
      'building',
      'bloque',
      'edificio',
      'stair',
      'escalera',
      'esc',
      'floor',
      'planta',
      'pla',
      'door',
      'puerta',
      'por',
      'bedrooms',
      'habitaciones',
      'hab',
      'h',
      'bathrooms',
      'banos',
      'banys',
      'usefulaream2',
      'm2utiles',
      'suputilinterior',
      'builtaream2',
      'm2construidos',
      'supcompres',
      'supcomp',
      'supcompresa',
      'pricesale',
      'precioventa',
      'pvmaxim',
      'pvmax',
      'monthlyrent',
      'alquilermensual',
      'lloguermensual',
      'reservation',
      'reserva',
      'res',
      'notes',
      'observaciones',
      'altrespeces',
      'regus',
      'regimus',
      'regimenuso',
      'tip',
      'tipologia',
      'tipus',
      'em',
      'entradacomedor',
      'entrada',
      'comedor',
      '6sh8',
      'h6sh8',
      '8sh12',
      'h8sh12',
      'h12',
      'hgt12',
      'c',
      'cocina',
      'cuina',
      'ch',
      'emc',
      'otraspiezas',
      'ocupacionmaxima',
      'ocupmaxima',
      'ocupmax',
      'ocupaciomaxima',
    ]);

    if (!headers.some((header) => knownHeaders.has(header))) {
      throw new BadRequestException(
        'No se reconoció ninguna columna de la cabecera. Usa las mismas etiquetas de la tabla (Ord., Escalera, Planta, Sup. util interior, Sup. comp., Res, P.V. max., etc.) separadas por tabulador, coma o punto y coma.',
      );
    }

    const created = await this.prisma.$transaction(
      rows.map((cells, index) => {
        const get = (...names: string[]) => {
          for (const name of names) {
            const position = headers.indexOf(name);
            if (position >= 0) {
              return cells[position];
            }
          }
          return undefined;
        };

        const parseNumber = (value?: string) => {
          if (!value) return undefined;
          const normalized = value.replace(/\./g, '').replace(',', '.');
          const parsed = Number(normalized);
          return Number.isNaN(parsed) ? undefined : parsed;
        };

        const rawExtraData = {
          regUs: get('regus', 'regimus', 'regimenuso'),
          tip: get('tip', 'tipologia', 'tipus'),
          em: get('em', 'entradacomedor', 'entrada', 'comedor'),
          h6sh8: get('6sh8', 'h6sh8'),
          h8sh12: get('8sh12', 'h8sh12'),
          hgt12: get('h12', 'hgt12'),
          c: get('c', 'cocina', 'cuina'),
          ch: get('ch'),
          emc: get('emc'),
          otrasPiezas: get('otraspiezas', 'altrespeces'),
          ocupacionMaxima: get(
            'ocupacionmaxima',
            'ocupmaxima',
            'ocupmax',
            'ocupaciomaxima',
          ),
        };
        const cleanedExtraData = Object.fromEntries(
          Object.entries(rawExtraData).filter(
            ([, value]) => value !== undefined && value !== '',
          ),
        );

        return this.prisma.promotionUnit.create({
          data: {
            promotionId,
            rowOrder: index,
            unitLabel: get('unitlabel', 'unidad', 'label', 'ord', 'ordre'),
            building: get('building', 'bloque', 'edificio'),
            stair: get('stair', 'escalera', 'esc'),
            floor: get('floor', 'planta', 'pla'),
            door: get('door', 'puerta', 'por'),
            bedrooms: parseNumber(get('bedrooms', 'habitaciones', 'hab', 'h')),
            bathrooms: parseNumber(get('bathrooms', 'banos', 'banys')),
            usefulAreaM2: parseNumber(
              get('usefulaream2', 'm2utiles', 'suputilinterior'),
            ),
            builtAreaM2: parseNumber(
              get(
                'builtaream2',
                'm2construidos',
                'supcompres',
                'supcomp',
                'supcompresa',
              ),
            ),
            priceSale: parseNumber(
              get('pricesale', 'precioventa', 'pvmaxim', 'pvmax'),
            ),
            monthlyRent: parseNumber(
              get('monthlyrent', 'alquilermensual', 'lloguermensual'),
            ),
            reservation: parseNumber(get('reservation', 'reserva', 'res')),
            notes: get('notes', 'observaciones'),
            extraData:
              Object.keys(cleanedExtraData).length > 0
                ? (cleanedExtraData as Prisma.InputJsonValue)
                : undefined,
          },
        });
      }),
    );

    return { imported: created.length, rows: created };
  }

  async uploadDocument(
    promotionId: string,
    dto: UploadDocumentDto,
    file: Express.Multer.File,
    uploadedByUserId?: string,
  ) {
    await this.ensurePromotion(promotionId);

    if (!file?.buffer || !file.originalname) {
      throw new BadRequestException('File is required');
    }

    const asset = await this.fileStorage.uploadFile({
      entityType: 'promotion',
      entityId: promotionId,
      folder: `promotions/${promotionId}`,
      file,
      isPublic: true,
      uploadedByUserId,
      allowedMimeTypes: [
        'application/pdf',
        'application/msword',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'image/jpeg',
        'image/png',
        'image/webp',
        'video/mp4',
        'video/quicktime',
      ],
      maxSizeBytes: Number(
        process.env.PROMOTION_ASSET_MAX_SIZE_BYTES || 25 * 1024 * 1024,
      ),
    });

    return this.prisma.promotionDocument.create({
      data: {
        promotionId,
        fileAssetId: asset.id,
        documentKind: dto.documentKind,
        title: file.originalname,
        sortOrder: await this.nextPromotionDocumentOrder(promotionId),
        isPublic: true,
        fileType: file.mimetype || 'application/octet-stream',
        originalName: file.originalname,
        storagePath: asset.s3Key,
        publicUrl: asset.url || '',
        uploadedBy: uploadedByUserId || 'admin',
      },
    });
  }

  async updatePromotionDocument(
    promotionId: string,
    documentId: string,
    dto: UpdatePromotionDocumentDto,
  ) {
    const document = await this.prisma.promotionDocument.findFirst({
      where: { id: documentId, promotionId },
      select: { id: true, fileAssetId: true },
    });

    if (!document) {
      throw new NotFoundException('Promotion document not found');
    }

    const updated = await this.prisma.promotionDocument.update({
      where: { id: documentId },
      data: {
        title: this.nullableText(dto.title),
        description: this.nullableText(dto.description),
        altText: this.nullableText(dto.altText),
        sortOrder: dto.sortOrder,
        isFeatured: dto.isFeatured,
        isPublic: dto.isPublic,
        section: this.nullableText(dto.section),
        reviewStatus: dto.reviewStatus,
      },
    });

    if (document.fileAssetId && dto.isPublic !== undefined) {
      await this.prisma.fileAsset.update({
        where: { id: document.fileAssetId },
        data: { isPublic: dto.isPublic },
      });
    }

    return updated;
  }

  async deletePromotionDocument(promotionId: string, documentId: string) {
    const document = await this.prisma.promotionDocument.findFirst({
      where: { id: documentId, promotionId },
      select: { id: true, fileAssetId: true, storagePath: true },
    });

    if (!document) {
      throw new NotFoundException('Promotion document not found');
    }

    await this.deleteLinkedAsset(document.fileAssetId, document.storagePath);
    await this.prisma.promotionDocument.delete({ where: { id: documentId } });
    return { deleted: true };
  }

  private async deleteCourseAssets(courseId: string) {
    await this.deleteCourseAssetFiles({ courseId });
    await this.fileStorage.deleteAssetsForEntity('course', courseId);
    await this.deleteCourseResourceAssets({ courseId });
  }

  private async nextPromotionDocumentOrder(promotionId: string) {
    const maxOrder = await this.prisma.promotionDocument.aggregate({
      where: { promotionId },
      _max: { sortOrder: true },
    });
    return (maxOrder._max.sortOrder ?? -1) + 1;
  }

  private async withSignedPromotionDocuments<
    T extends {
      documents: Array<{ fileAssetId: string | null; publicUrl: string }>;
    },
  >(promotion: T): Promise<T> {
    const documents = await Promise.all(
      promotion.documents.map(async (document) => {
        if (!document.fileAssetId) {
          return document;
        }

        try {
          const access = await this.fileStorage.getAccessibleUrl(
            document.fileAssetId,
            true,
            { preferSigned: true },
          );
          return { ...document, publicUrl: access.url || document.publicUrl };
        } catch {
          return document;
        }
      }),
    );

    return { ...promotion, documents };
  }

  private async withSignedCourseAssetsForBackoffice<
    T extends {
      coverImage?: string | null;
      assets?: Array<{
        fileAssetId: string | null;
        url: string | null;
        kind?: CourseAssetKind;
      }>;
      modules?: Array<{
        lessons?: Array<{
          assets?: Array<{ fileAssetId: string | null; url: string | null }>;
          blocks?: Array<{
            assets?: Array<{ fileAssetId: string | null; url: string | null }>;
          }>;
          resources?: Array<{ fileAssetId: string | null; publicUrl: string }>;
        }>;
      }>;
    },
  >(course: T): Promise<T> {
    const signAsset = async <
      A extends { fileAssetId: string | null; url: string | null },
    >(
      asset: A,
    ): Promise<A> => {
      if (!asset.fileAssetId) return asset;
      try {
        const access = await this.fileStorage.getAccessibleUrl(
          asset.fileAssetId,
          true,
          { preferSigned: true },
        );
        return { ...asset, url: access.url || asset.url };
      } catch {
        return asset;
      }
    };

    const signResource = async <
      R extends { fileAssetId: string | null; publicUrl: string },
    >(
      resource: R,
    ): Promise<R> => {
      if (!resource.fileAssetId) return resource;
      try {
        const access = await this.fileStorage.getAccessibleUrl(
          resource.fileAssetId,
          true,
          { preferSigned: true },
        );
        return {
          ...resource,
          publicUrl: access.url || resource.publicUrl,
        };
      } catch {
        return resource;
      }
    };

    const modules = await Promise.all(
      (course.modules || []).map(async (module) => ({
        ...module,
        lessons: await Promise.all(
          (module.lessons || []).map(async (lesson) => ({
            ...lesson,
            assets: await Promise.all((lesson.assets || []).map(signAsset)),
            resources: await Promise.all(
              (lesson.resources || []).map(signResource),
            ),
            blocks: await Promise.all(
              (lesson.blocks || []).map(async (block) => ({
                ...block,
                assets: await Promise.all((block.assets || []).map(signAsset)),
              })),
            ),
          })),
        ),
      })),
    );
    const assets = await Promise.all((course.assets || []).map(signAsset));
    const cover = assets.find((asset) => asset.kind === CourseAssetKind.cover);

    return {
      ...course,
      coverImage: cover?.url || course.coverImage,
      assets,
      modules,
    };
  }

  private async deleteCourseResourceAssets(
    where: Prisma.CourseResourceWhereInput,
  ) {
    const resources = await this.prisma.courseResource.findMany({
      where,
      select: { fileAssetId: true, storagePath: true },
    });

    for (const resource of resources) {
      await this.deleteLinkedAsset(resource.fileAssetId, resource.storagePath);
    }
  }

  private async deleteCourseAssetFiles(where: Prisma.CourseAssetWhereInput) {
    const assets = await this.prisma.courseAsset.findMany({
      where,
      select: { fileAssetId: true, s3Key: true },
    });

    for (const asset of assets) {
      await this.deleteLinkedAsset(asset.fileAssetId, asset.s3Key);
    }
  }

  private async deleteLinkedAsset(
    fileAssetId?: string | null,
    storagePath?: string | null,
  ) {
    if (fileAssetId) {
      await this.fileStorage.deleteAsset(fileAssetId);
      return;
    }

    if (!storagePath || /^https?:\/\//i.test(storagePath)) {
      return;
    }

    await this.storage.delete(storagePath);
  }

  private async getManualSource() {
    const existing = await this.prisma.source.findFirst({
      where: { sourceType: 'manual', name: 'Backoffice manual' },
    });

    if (existing) {
      return existing;
    }

    return this.prisma.source.create({
      data: {
        name: 'Backoffice manual',
        sourceType: 'manual',
        baseUrl:
          process.env.FRONTEND_URL || 'https://radar-vpo.local/manual-source',
        active: true,
      },
    });
  }

  private parseJsonField(value?: string): Prisma.InputJsonValue | undefined {
    if (value === undefined) {
      return undefined;
    }

    if (!value.trim()) {
      return undefined;
    }

    try {
      return JSON.parse(value) as Prisma.InputJsonValue;
    } catch {
      throw new BadRequestException('Invalid JSON block in request body');
    }
  }

  private coerceJsonValue(
    value?: Record<string, unknown>,
  ): Prisma.InputJsonValue | undefined {
    return value ? (value as Prisma.InputJsonValue) : undefined;
  }

  private coerceRequiredJsonValue(
    value: Record<string, unknown>,
  ): Prisma.InputJsonValue {
    return value as Prisma.InputJsonValue;
  }

  private nullableText(value?: string | null) {
    if (value === undefined) {
      return undefined;
    }
    return value?.trim() ? value : null;
  }

  private nullableDecimal(value?: string | null) {
    if (value === undefined) {
      return undefined;
    }
    return value ? new Prisma.Decimal(value) : null;
  }

  private validateCourseAccessRuleConfig(
    ruleType: CourseAccessRuleType,
    config: Record<string, unknown>,
  ) {
    const hasString = (key: string) =>
      typeof config[key] === 'string' && Boolean(config[key]);
    const valid =
      (ruleType === 'plan' && hasString('plan')) ||
      (ruleType === 'entitlement' && hasString('key')) ||
      (ruleType === 'purchase' &&
        (hasString('productKey') || hasString('courseId'))) ||
      (ruleType === 'subscription' && hasString('planKey')) ||
      (ruleType === 'service' &&
        (hasString('serviceKey') || hasString('serviceId')));

    if (!valid) {
      throw new BadRequestException(
        `Invalid configJson for ${ruleType} access rule`,
      );
    }
  }

  private mapUnitPayload(dto: UpsertUnitDto): Prisma.PromotionUnitUpdateInput {
    return {
      rowOrder: dto.rowOrder,
      unitLabel: dto.unitLabel,
      building: dto.building,
      stair: dto.stair,
      floor: dto.floor,
      door: dto.door,
      bedrooms: dto.bedrooms,
      bathrooms: dto.bathrooms,
      usefulAreaM2: dto.usefulAreaM2,
      builtAreaM2: dto.builtAreaM2,
      priceSale: dto.priceSale,
      monthlyRent: dto.monthlyRent,
      reservation: dto.reservation,
      notes: dto.notes,
      extraData: dto.extraData as Prisma.InputJsonValue | undefined,
    };
  }

  private mapUnitCreatePayload(
    promotionId: string,
    dto: UpsertUnitDto,
  ): Prisma.PromotionUnitUncheckedCreateInput {
    return {
      promotionId,
      rowOrder: dto.rowOrder ?? 0,
      unitLabel: dto.unitLabel,
      building: dto.building,
      stair: dto.stair,
      floor: dto.floor,
      door: dto.door,
      bedrooms: dto.bedrooms,
      bathrooms: dto.bathrooms,
      usefulAreaM2: dto.usefulAreaM2,
      builtAreaM2: dto.builtAreaM2,
      priceSale: dto.priceSale,
      monthlyRent: dto.monthlyRent,
      reservation: dto.reservation,
      notes: dto.notes,
      extraData: dto.extraData as Prisma.InputJsonValue | undefined,
    };
  }

  private async ensurePromotion(promotionId: string) {
    const promotion = await this.prisma.promotion.findUnique({
      where: { id: promotionId },
      select: { id: true, sourceUrl: true },
    });

    if (!promotion) {
      throw new NotFoundException('Promotion not found');
    }

    return promotion;
  }

  private async ensureCourse(courseId: string) {
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { id: true, guidePdfAssetId: true, format: true },
    });

    if (!course) {
      throw new NotFoundException('Course not found');
    }

    return course;
  }

  private async ensureLesson(lessonId: string) {
    const lesson = await this.prisma.courseLesson.findUnique({
      where: { id: lessonId },
      select: { id: true },
    });

    if (!lesson) {
      throw new NotFoundException('Lesson not found');
    }

    return lesson;
  }

  private async ensureUserAndCourse(userId: string, courseId: string) {
    const [user, course] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      }),
      this.prisma.course.findUnique({
        where: { id: courseId },
        select: { id: true },
      }),
    ]);

    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!course) {
      throw new NotFoundException('Course not found');
    }
  }

  private async ensureUserAndService(userId: string, serviceId: string) {
    const [user, service] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { id: true },
      }),
      this.prisma.service.findUnique({
        where: { id: serviceId },
        select: { id: true },
      }),
    ]);

    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (!service) {
      throw new NotFoundException('Service not found');
    }
  }

  private async writeAuditLog(
    adminId: string | undefined,
    action: string,
    entity: string,
    entityId: string,
    metadata: Prisma.InputJsonValue,
  ) {
    await this.prisma.auditLog.create({
      data: {
        userId: adminId,
        action,
        entity,
        entityId,
        metadata,
      },
    });
  }

  private async ensureUnit(promotionId: string, unitId: string) {
    const unit = await this.prisma.promotionUnit.findFirst({
      where: { id: unitId, promotionId },
    });

    if (!unit) {
      throw new NotFoundException('Unit row not found');
    }

    return unit;
  }

  private buildSlug(title: string, suffix: string) {
    return `${title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80)}-${suffix.slice(0, 8)}`;
  }

  private async ensureNews(newsId: string) {
    const item = await this.prisma.newsItem.findUnique({
      where: { id: newsId },
      select: { id: true, slug: true, reviewedAt: true },
    });

    if (!item) {
      throw new NotFoundException('News item not found');
    }

    return item;
  }

  private validStatus(input?: string): PromotionStatus | null {
    if (!input) {
      return null;
    }

    const allowed: PromotionStatus[] = [
      'pending_review',
      'published_unreviewed',
      'published_reviewed',
      'archived',
    ];

    return allowed.includes(input as PromotionStatus)
      ? (input as PromotionStatus)
      : null;
  }

  private validFileEntityType(input?: string): FileEntityType | undefined {
    if (!input) {
      return undefined;
    }
    return Object.values(FileEntityType).includes(input as FileEntityType)
      ? (input as FileEntityType)
      : undefined;
  }

  private validFileStatus(input?: string): FileAssetStatus | undefined {
    if (!input) {
      return undefined;
    }
    return Object.values(FileAssetStatus).includes(input as FileAssetStatus)
      ? (input as FileAssetStatus)
      : undefined;
  }
}
