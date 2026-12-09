/**
 * Remitente SMS Brevo: debe ser alfanumérico (3–11 chars).
 * Un móvil (+34…) hace que el SMS llegue “desde” ese número en el iPhone.
 */
export const DEFAULT_BREVO_SMS_SENDER = 'RadarVPOPro';

/** True si el valor parece un teléfono / MSISDN, no un nombre de marca. */
export function looksLikePhoneSmsSender(value: string): boolean {
  const compact = value.replace(/[\s\-().]/g, '');
  if (!compact) return false;
  // +34683785677, 34683785677, 683785677…
  if (/^\+?\d{8,15}$/.test(compact)) return true;
  // Tras limpiar letras: solo dígitos
  const digits = compact.replace(/\D/g, '');
  return (
    digits.length >= 8 &&
    digits.length / compact.replace(/^\+/, '').length >= 0.85
  );
}

/**
 * Normaliza BREVO_SMS_SENDER. Si viene vacío o es un teléfono, usa RadarVPOPro.
 * “RadarVPO PRO” → se compacta a 11 chars si hace falta.
 */
export function resolveBrevoSmsSender(raw?: string | null): string {
  const fallback = DEFAULT_BREVO_SMS_SENDER;
  const input = (raw ?? '').trim();
  if (!input || looksLikePhoneSmsSender(input)) {
    return fallback;
  }

  const cleaned = input.replace(/[^A-Za-z0-9 ]/g, '').trim();
  if (!cleaned || looksLikePhoneSmsSender(cleaned)) {
    return fallback;
  }
  if (cleaned.length <= 11) return cleaned;
  const compact = cleaned.replace(/\s+/g, '');
  return (compact || fallback).slice(0, 11);
}
