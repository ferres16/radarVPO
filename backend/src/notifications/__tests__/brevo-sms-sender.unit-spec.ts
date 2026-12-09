import {
  DEFAULT_BREVO_SMS_SENDER,
  looksLikePhoneSmsSender,
  resolveBrevoSmsSender,
} from '../brevo-sms-sender';

describe('resolveBrevoSmsSender', () => {
  it('defaults to RadarVPOPro', () => {
    expect(resolveBrevoSmsSender(undefined)).toBe(DEFAULT_BREVO_SMS_SENDER);
    expect(resolveBrevoSmsSender('')).toBe('RadarVPOPro');
  });

  it('keeps a short alphanumeric brand sender', () => {
    expect(resolveBrevoSmsSender('RadarVPOPro')).toBe('RadarVPOPro');
    expect(resolveBrevoSmsSender('RadarVPO')).toBe('RadarVPO');
  });

  it('rejects E.164 / Spanish mobile numbers so SMS is not “from” the phone', () => {
    expect(looksLikePhoneSmsSender('+34 683 785 677')).toBe(true);
    expect(resolveBrevoSmsSender('+34 683 785 677')).toBe('RadarVPOPro');
    expect(resolveBrevoSmsSender('34683785677')).toBe('RadarVPOPro');
    expect(resolveBrevoSmsSender('683785677')).toBe('RadarVPOPro');
  });

  it('compacts long branded names to 11 chars', () => {
    // "RadarVPO PRO" → sin espacio = RadarVPOPRO (11). Preferir BREVO_SMS_SENDER=RadarVPOPro.
    expect(resolveBrevoSmsSender('RadarVPO PRO')).toBe('RadarVPOPRO');
  });
});
