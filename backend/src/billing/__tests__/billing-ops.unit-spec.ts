import {
  recommendBillingOpsAction,
  summarizeBillingOpsCase,
} from '../billing-ops';

describe('recommendBillingOpsAction', () => {
  it('revokes course on refund when a purchase exists', () => {
    expect(
      recommendBillingOpsAction({
        type: 'refund',
        hasCoursePurchase: true,
        hasProEntitlement: false,
      }),
    ).toBe('revoke_course');
  });

  it('revokes PRO on refund when there is no course purchase', () => {
    expect(
      recommendBillingOpsAction({
        type: 'refund',
        hasCoursePurchase: false,
        hasProEntitlement: true,
      }),
    ).toBe('revoke_pro');
  });

  it('restores on dispute won and revokes on lost', () => {
    expect(
      recommendBillingOpsAction({
        type: 'dispute_closed',
        hasCoursePurchase: true,
        hasProEntitlement: false,
        disputeStatus: 'won',
      }),
    ).toBe('restore_course');
    expect(
      recommendBillingOpsAction({
        type: 'dispute_closed',
        hasCoursePurchase: false,
        hasProEntitlement: true,
        disputeStatus: 'lost',
      }),
    ).toBe('revoke_pro');
  });
});

describe('summarizeBillingOpsCase', () => {
  it('includes type and recommended action', () => {
    expect(
      summarizeBillingOpsCase({
        type: 'refund',
        action: 'revoke_course',
        email: 'a@b.c',
        productKey: 'course:guia',
      }),
    ).toMatch(/Reembolso.*revoke_course/);
  });
});
