-- Billing ops cases: admin-approved entitlement sync for Stripe refunds/disputes

CREATE TYPE "BillingOpsCaseType" AS ENUM ('refund', 'dispute_opened', 'dispute_closed');
CREATE TYPE "BillingOpsCaseStatus" AS ENUM ('pending', 'approved', 'rejected', 'applied');
CREATE TYPE "BillingOpsAction" AS ENUM ('revoke_course', 'restore_course', 'revoke_pro', 'restore_pro', 'none');

CREATE TABLE "billing_ops_cases" (
    "id" TEXT NOT NULL,
    "type" "BillingOpsCaseType" NOT NULL,
    "status" "BillingOpsCaseStatus" NOT NULL DEFAULT 'pending',
    "stripe_event_id" TEXT,
    "stripe_charge_id" TEXT,
    "stripe_payment_intent" TEXT,
    "stripe_dispute_id" TEXT,
    "user_id" TEXT,
    "purchase_id" TEXT,
    "course_id" TEXT,
    "recommended_action" "BillingOpsAction" NOT NULL,
    "applied_action" "BillingOpsAction",
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "decided_by_user_id" TEXT,
    "decided_at" TIMESTAMP(3),
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "billing_ops_cases_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_ops_cases_stripe_event_id_key" ON "billing_ops_cases"("stripe_event_id");
CREATE INDEX "billing_ops_cases_status_created_at_idx" ON "billing_ops_cases"("status", "created_at");
CREATE INDEX "billing_ops_cases_user_id_created_at_idx" ON "billing_ops_cases"("user_id", "created_at");
CREATE INDEX "billing_ops_cases_stripe_dispute_id_idx" ON "billing_ops_cases"("stripe_dispute_id");
