/**
 * Casos operativos de reembolso/disputa: recomendación y aplicación de
 * entitlements. Puros / testables sin Stripe ni Nest.
 */

export type BillingOpsCaseType = 'refund' | 'dispute_opened' | 'dispute_closed';

export type BillingOpsAction =
  'revoke_course' | 'restore_course' | 'revoke_pro' | 'restore_pro' | 'none';

export type BillingOpsRecommendInput = {
  type: BillingOpsCaseType;
  /** Compra de curso vinculada al payment_intent, si existe. */
  hasCoursePurchase: boolean;
  /** Usuario con plan/suscripción PRO asociado al cobro. */
  hasProEntitlement: boolean;
  /** Estado Stripe de la disputa al cerrar (won/lost/…). */
  disputeStatus?: string | null;
};

export function recommendBillingOpsAction(
  input: BillingOpsRecommendInput,
): BillingOpsAction {
  if (input.type === 'dispute_closed') {
    const status = (input.disputeStatus || '').toLowerCase();
    if (status === 'won' || status === 'warning_closed') {
      if (input.hasCoursePurchase) return 'restore_course';
      if (input.hasProEntitlement) return 'restore_pro';
      return 'none';
    }
    // lost / charge_refunded / etc. → retirar acceso
    if (input.hasCoursePurchase) return 'revoke_course';
    if (input.hasProEntitlement) return 'revoke_pro';
    return 'none';
  }

  // refund o disputa abierta: retirar mientras se revisa
  if (input.hasCoursePurchase) return 'revoke_course';
  if (input.hasProEntitlement) return 'revoke_pro';
  return 'none';
}

export function summarizeBillingOpsCase(input: {
  type: BillingOpsCaseType;
  action: BillingOpsAction;
  email?: string | null;
  productKey?: string | null;
  disputeStatus?: string | null;
}): string {
  const who = input.email || 'usuario desconocido';
  const product = input.productKey || 'sin producto';
  if (input.type === 'refund') {
    return `Reembolso Stripe · ${who} · ${product} · acción recomendada: ${input.action}`;
  }
  if (input.type === 'dispute_opened') {
    return `Disputa abierta · ${who} · ${product} · acción recomendada: ${input.action}`;
  }
  return `Disputa cerrada (${input.disputeStatus || 'n/d'}) · ${who} · ${product} · acción recomendada: ${input.action}`;
}
