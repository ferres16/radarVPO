/**
 * Datos del titular del servicio (LSSI).
 *
 * Durante la beta no publicamos NIF/domicilio ni un nombre personal por defecto.
 * Cuando terminen las pruebas: define NEXT_PUBLIC_LEGAL_* reales y
 * NEXT_PUBLIC_LEGAL_BETA=false (o déjalo sin beta si NIF+domicilio están completos).
 *
 *   NEXT_PUBLIC_LEGAL_BETA      true | false (auto si se omite: beta mientras falte NIF/domicilio)
 *   NEXT_PUBLIC_LEGAL_NAME      Nombre o razón social (solo se muestra si no estamos en beta omitiendo identidad)
 *   NEXT_PUBLIC_LEGAL_TAX_ID    NIF/CIF (nunca “pendingToAdd” en UI)
 *   NEXT_PUBLIC_LEGAL_ADDRESS   Domicilio
 *   NEXT_PUBLIC_SUPPORT_EMAIL   Correo de soporte
 */

export const PRODUCT_PUBLIC_NAME = "Radar VPO";
export const DEFAULT_SUPPORT_EMAIL = "radarvpo@gmail.com";

/** Tokens que no deben mostrarse nunca como NIF público. */
const PLACEHOLDER_TAX_IDS = new Set([
  "pendingtoadd",
  "pending",
  "pendiente",
  "n/a",
  "na",
  "tbd",
  "-",
  "xxx",
]);

function read(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function readFlag(value: string | undefined): boolean | null {
  const trimmed = value?.trim().toLowerCase();
  if (!trimmed) return null;
  if (["1", "true", "yes", "on"].includes(trimmed)) return true;
  if (["0", "false", "no", "off"].includes(trimmed)) return false;
  return null;
}

export const legalOwner = {
  /** Nombre real del prestador si está configurado; null si no (no inventamos persona). */
  name: read(process.env.NEXT_PUBLIC_LEGAL_NAME),
  taxId: read(process.env.NEXT_PUBLIC_LEGAL_TAX_ID),
  address: read(process.env.NEXT_PUBLIC_LEGAL_ADDRESS),
};

export const supportEmail =
  read(process.env.NEXT_PUBLIC_SUPPORT_EMAIL) ?? DEFAULT_SUPPORT_EMAIL;

export function isTaxIdPublished(taxId = legalOwner.taxId): boolean {
  if (!taxId) return false;
  return !PLACEHOLDER_TAX_IDS.has(taxId.toLowerCase());
}

export function isLegalIdentityComplete(): boolean {
  return Boolean(
    legalOwner.name && isTaxIdPublished() && legalOwner.address && supportEmail,
  );
}

/**
 * Beta: ocultar identidad personal incompleta en superficies públicas.
 * Explicit NEXT_PUBLIC_LEGAL_BETA wins; otherwise auto while NIF/domicilio faltan.
 */
export function isLegalBetaMode(): boolean {
  const flag = readFlag(process.env.NEXT_PUBLIC_LEGAL_BETA);
  if (flag !== null) return flag;
  return !isTaxIdPublished() || !legalOwner.address;
}

/** Nombre visible en legales: producto en beta; prestador cuando está publicado. */
export function publicLegalDisplayName(): string {
  if (isLegalBetaMode()) return PRODUCT_PUBLIC_NAME;
  return legalOwner.name?.trim() || PRODUCT_PUBLIC_NAME;
}

export const SUPPORT_SCOPE =
  "compras, acceso a cursos, facturación y problemas técnicos";
