import { shortenAlertTitle } from "@/lib/alert-title";
import {
  CATALUNYA_MUNICIPALITIES,
  cleanMunicipalityRaw,
  resolveMunicipalityLabel,
} from "@/lib/municipalities";

const SMALL_WORDS = new Set([
  "i",
  "de",
  "del",
  "dels",
  "la",
  "les",
  "el",
  "els",
  "l",
  "d",
  "en",
  "al",
]);

const REJECTED =
  /^(catalunya|cataluña|termini|dies|días|anunci|plazo|detalls|procediment|adjudicacio|adjudicación|vigor|venda|venta|lloguer|alquiler|hpo|vpo|slu|sl|sa)$/i;

function stripDiacritics(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function normalizeKey(value: string) {
  return stripDiacritics(cleanMunicipalityRaw(value))
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function titleCaseMunicipality(value: string): string {
  const cleaned = cleanMunicipalityRaw(value);
  if (!cleaned) return "";
  return cleaned
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && SMALL_WORDS.has(lower.replace(/'/g, ""))) return lower;
      if (/^d'/i.test(word)) {
        return `d'${word.slice(2, 3).toUpperCase()}${word.slice(3).toLowerCase()}`;
      }
      if (/^l'/i.test(word)) {
        return `l'${word.slice(2, 3).toUpperCase()}${word.slice(3).toLowerCase()}`;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(" ");
}

/**
 * Extrae municipio del título de alerta aunque la BBDD no lo tenga bien guardado.
 * Formato típico: "… promoguts per EMPRESA a MUNICIPI"
 */
export function extractMunicipalityFromAlertTitle(
  title: string,
): string | null {
  const text = shortenAlertTitle(title);

  const place = "([A-ZÀ-ÜÁÉÍÓÚÑ][A-ZÀ-ÜÁÉÍÓÚÑa-zà-üáéíóúñ'\\s-]{1,80})";
  const located = "(?:situats?|ubicats?|situados?|ubicados?)";
  const streetNum = "\\d{1,4}(?:\\s*[\\-/]\\s*\\d{1,4})?(?:\\s*(?:bis|BIS))?";

  const patterns = [
    // "… situats/ubicats al carrer X, 44-48 de Barcelona" (coma opcional antes de de)
    new RegExp(
      `\\b${located}\\s+.+?,\\s*${streetNum}\\s*,?\\s*de\\s+${place}$`,
      "i",
    ),
    // "… situats al carrer X, 10-14, de Montgat"
    new RegExp(`\\b${located}\\s+.+?,\\s*de\\s+${place}$`, "i"),
    new RegExp(`,\\s*${streetNum}\\s*,?\\s*de\\s+${place}$`, "i"),
    new RegExp(`,\\s*de\\s+${place}$`, "i"),
    // No usar `\bde\s+…$` suelto (rompe “de venda … a MUNICIPI”).
    new RegExp(`\\bpromoguts?\\s+per\\s+.+\\s+a\\s+${place}$`, "i"),
    new RegExp(`\\bpromovidos?\\s+por\\s+.+\\s+en\\s+${place}$`, "i"),
    new RegExp(`\\ba\\s+${place}$`, "i"),
    new RegExp(`\\ben\\s+${place}$`, "i"),
  ];

  const catalogSuffix = (() => {
    const haystack = normalizeKey(text);
    let best: (typeof CATALUNYA_MUNICIPALITIES)[number] | null = null;
    for (const item of CATALUNYA_MUNICIPALITIES) {
      const nameKey = normalizeKey(item.name);
      if (nameKey.length < 4) continue;
      if (haystack === nameKey || haystack.endsWith(` ${nameKey}`)) {
        if (!best || nameKey.length > normalizeKey(best.name).length) {
          best = item;
        }
      }
    }
    return best;
  })();

  for (const pattern of patterns) {
    const match = text.match(pattern);
    const raw = match?.[1]?.trim().replace(/[.,;:]+$/, "");
    if (!raw || REJECTED.test(raw)) continue;

    if (catalogSuffix) {
      const capKey = normalizeKey(raw);
      const nameKey = normalizeKey(catalogSuffix.name);
      if (
        capKey === nameKey ||
        nameKey.endsWith(` ${capKey}`) ||
        nameKey.endsWith(capKey)
      ) {
        return catalogSuffix.name;
      }
    }

    const fromCatalog = resolveMunicipalityLabel(raw);
    if (fromCatalog && !REJECTED.test(fromCatalog)) {
      // resolveMunicipalityLabel puede devolver el raw limpio si no está en catálogo.
      const known = CATALUNYA_MUNICIPALITIES.find(
        (item) => normalizeKey(item.name) === normalizeKey(fromCatalog),
      );
      if (known) return known.name;
    }

    const titled = titleCaseMunicipality(raw);
    if (titled && !REJECTED.test(titled)) return titled;
  }

  if (catalogSuffix) return catalogSuffix.name;
  return null;
}

/** Etiqueta visible: prioriza municipio del título (más fiable que un match erróneo en BBDD). */
export function resolveAlertMunicipality(alert: {
  title: string;
  municipality?: string | null;
  municipalityId?: string | null;
}): string | null {
  const fromTitle = extractMunicipalityFromAlertTitle(alert.title);
  if (fromTitle) {
    const titleKnown = CATALUNYA_MUNICIPALITIES.find(
      (item) => normalizeKey(item.name) === normalizeKey(fromTitle),
    );
    // Título con municipio de catálogo gana a un valor BBDD (p. ej. Barcelona del promotor).
    if (titleKnown) return titleKnown.name;
  }

  const fromFields = resolveMunicipalityLabel(
    alert.municipality,
    alert.municipalityId,
  ).trim();
  if (fromFields && !REJECTED.test(fromFields)) {
    const known = CATALUNYA_MUNICIPALITIES.find(
      (item) =>
        item.id === alert.municipalityId ||
        normalizeKey(item.name) === normalizeKey(fromFields),
    );
    if (known) return known.name;
    // Si viene en MAYÚSCULAS desde BBDD, normalizar tipografía.
    if (fromFields === fromFields.toUpperCase()) {
      return titleCaseMunicipality(fromFields);
    }
    return fromFields;
  }
  return fromTitle;
}
