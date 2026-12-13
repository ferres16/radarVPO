/**
 * Catálogo canónico de municipios de Catalunya para normalización segura.
 * Solo equivalencias evidentes; lo ambiguo queda en revisión.
 */

export type CanonicalMunicipality = {
  id: string;
  name: string;
  aliases: string[];
};

/** Subconjunto operativo + aliases observados en scraping (preposiciones, sin acento). */
export const CATALUNYA_MUNICIPALITIES: CanonicalMunicipality[] = [
  { id: 'barcelona', name: 'Barcelona', aliases: ['bcn'] },
  {
    id: 'hospitalet-de-llobregat',
    name: "L'Hospitalet de Llobregat",
    aliases: ['hospitalet', "l'hospitalet", 'l hospitalet de llobregat'],
  },
  { id: 'badalona', name: 'Badalona', aliases: [] },
  { id: 'terrassa', name: 'Terrassa', aliases: ['tarrasa'] },
  { id: 'sabadell', name: 'Sabadell', aliases: [] },
  { id: 'lleida', name: 'Lleida', aliases: ['lerida'] },
  { id: 'tarragona', name: 'Tarragona', aliases: [] },
  { id: 'mataro', name: 'Mataró', aliases: ['mataro'] },
  {
    id: 'santa-coloma-de-gramenet',
    name: 'Santa Coloma de Gramenet',
    aliases: ['santa coloma'],
  },
  { id: 'reus', name: 'Reus', aliases: [] },
  { id: 'girona', name: 'Girona', aliases: ['gerona'] },
  {
    id: 'sant-cugat-del-valles',
    name: 'Sant Cugat del Vallès',
    aliases: ['sant cugat', 'sant cugat del valles'],
  },
  {
    id: 'cornella-de-llobregat',
    name: 'Cornellà de Llobregat',
    aliases: ['cornella', 'cornella de llobregat'],
  },
  {
    id: 'sant-boi-de-llobregat',
    name: 'Sant Boi de Llobregat',
    aliases: ['sant boi'],
  },
  { id: 'rubi', name: 'Rubí', aliases: ['rubi'] },
  { id: 'manresa', name: 'Manresa', aliases: [] },
  {
    id: 'vilanova-i-la-geltru',
    name: 'Vilanova i la Geltrú',
    aliases: ['vilanova', 'vilanova i la geltru'],
  },
  { id: 'viladecans', name: 'Viladecans', aliases: [] },
  { id: 'castelldefels', name: 'Castelldefels', aliases: [] },
  {
    id: 'el-prat-de-llobregat',
    name: 'El Prat de Llobregat',
    aliases: ['el prat', 'prat de llobregat'],
  },
  { id: 'granollers', name: 'Granollers', aliases: [] },
  {
    id: 'cerdanyola-del-valles',
    name: 'Cerdanyola del Vallès',
    aliases: ['cerdanyola', 'cerdanyola del valles'],
  },
  {
    id: 'mollet-del-valles',
    name: 'Mollet del Vallès',
    aliases: ['mollet', 'mollet del valles'],
  },
  {
    id: 'sant-feliu-de-llobregat',
    name: 'Sant Feliu de Llobregat',
    aliases: ['sant feliu'],
  },
  { id: 'igualada', name: 'Igualada', aliases: [] },
  { id: 'vic', name: 'Vic', aliases: [] },
  { id: 'blanes', name: 'Blanes', aliases: [] },
  {
    id: 'vilafranca-del-penedes',
    name: 'Vilafranca del Penedès',
    aliases: ['vilafranca', 'vilafranca del penedes'],
  },
  {
    id: 'vilallonga-del-camp',
    name: 'Vilallonga del Camp',
    aliases: ['vilallonga', 'vilallonga del camp'],
  },
  { id: 'figueres', name: 'Figueres', aliases: ['figueras'] },
  { id: 'lloret-de-mar', name: 'Lloret de Mar', aliases: ['lloret'] },
  { id: 'martorell', name: 'Martorell', aliases: [] },
  { id: 'sitges', name: 'Sitges', aliases: [] },
  { id: 'montgat', name: 'Montgat', aliases: ['a montgat'] },
  {
    id: 'montornes-del-valles',
    name: 'Montornès del Vallès',
    aliases: [
      'montornes del valles',
      'montornès del valles',
      'montornes',
      'montornès',
    ],
  },
  { id: 'arenys-de-mar', name: 'Arenys de Mar', aliases: ['arenys'] },
  {
    id: 'sant-pere-de-ribes',
    name: 'Sant Pere de Ribes',
    aliases: ['sant pere ribes'],
  },
  { id: 'calafell', name: 'Calafell', aliases: [] },
  { id: 'vendrell', name: 'El Vendrell', aliases: ['vendrell', 'el vendrell'] },
  { id: 'valls', name: 'Valls', aliases: [] },
  { id: 'montblanc', name: 'Montblanc', aliases: [] },
  { id: 'constanti', name: 'Constantí', aliases: ['constanti'] },
  { id: 'altafulla', name: 'Altafulla', aliases: [] },
  { id: 'roquetes', name: 'Roquetes', aliases: [] },
  { id: 'deltebre', name: 'Deltebre', aliases: [] },
  {
    id: 'sant-carles-de-la-rapita',
    name: 'Sant Carles de la Ràpita',
    aliases: ['la rapita', 'sant carles'],
  },
  { id: 'ampolla', name: "L'Ampolla", aliases: ['ampolla'] },
  {
    id: 'hospitalet-de-infant',
    name: "L'Hospitalet de l'Infant",
    aliases: ['hospitalet de infant'],
  },
  {
    id: 'sant-andreu-de-la-barca',
    name: 'Sant Andreu de la Barca',
    aliases: [],
  },
  {
    id: 'sant-vicenc-dels-horts',
    name: 'Sant Vicenç dels Horts',
    aliases: ['sant vicenc dels horts', 'sant vicenç dels horts'],
  },
  { id: 'esparreguera', name: 'Esparreguera', aliases: ['esparraguera'] },
  {
    id: 'olesa-de-montserrat',
    name: 'Olesa de Montserrat',
    aliases: ['olesa'],
  },
  {
    id: 'premia-de-mar',
    name: 'Premià de Mar',
    aliases: ['premia de mar', 'premia'],
  },
  { id: 'el-masnou', name: 'El Masnou', aliases: ['masnou'] },
  { id: 'pineda-de-mar', name: 'Pineda de Mar', aliases: ['pineda'] },
  { id: 'malgrat-de-mar', name: 'Malgrat de Mar', aliases: ['malgrat'] },
  { id: 'tossa-de-mar', name: 'Tossa de Mar', aliases: ['tossa'] },
  { id: 'palamos', name: 'Palamós', aliases: ['palamos'] },
  {
    id: 'sant-feliu-de-guixols',
    name: 'Sant Feliu de Guíxols',
    aliases: ['sant feliu de guixols'],
  },
  { id: 'olot', name: 'Olot', aliases: [] },
  { id: 'banyoles', name: 'Banyoles', aliases: [] },
  { id: 'ripoll', name: 'Ripoll', aliases: [] },
  { id: 'puigcerda', name: 'Puigcerdà', aliases: ['puigcerda'] },
  { id: 'tremp', name: 'Tremp', aliases: [] },
  {
    id: 'seu-durgell',
    name: "La Seu d'Urgell",
    aliases: ["la seu d'urgell", 'seu durgell', 'la seu'],
  },
  { id: 'balaguer', name: 'Balaguer', aliases: [] },
  { id: 'tarrega', name: 'Tàrrega', aliases: ['tarrega', 'tàrrega'] },
  { id: 'amposta', name: 'Amposta', aliases: [] },
  { id: 'tortosa', name: 'Tortosa', aliases: [] },
  { id: 'cambrils', name: 'Cambrils', aliases: [] },
  { id: 'salou', name: 'Salou', aliases: [] },
  { id: 'torredembarra', name: 'Torredembarra', aliases: [] },
  { id: 'cunit', name: 'Cunit', aliases: [] },
  { id: 'cubelles', name: 'Cubelles', aliases: [] },
  { id: 'garraf', name: 'Garraf', aliases: [] },
  { id: 'sant-pol-de-mar', name: 'Sant Pol de Mar', aliases: ['sant pol'] },
  { id: 'canet-de-mar', name: 'Canet de Mar', aliases: ['canet'] },
  { id: 'calella', name: 'Calella', aliases: [] },
  { id: 'sant-celoni', name: 'Sant Celoni', aliases: [] },
  { id: 'cardedeu', name: 'Cardedeu', aliases: [] },
  {
    id: 'la-roca-del-valles',
    name: 'La Roca del Vallès',
    aliases: ['la roca', 'roca del valles'],
  },
  { id: 'montcada-i-reixac', name: 'Montcada i Reixac', aliases: ['montcada'] },
  { id: 'ripolet', name: 'Ripollet', aliases: [] },
  {
    id: 'barbera-del-valles',
    name: 'Barberà del Vallès',
    aliases: ['barbera', 'barbera del valles'],
  },
  {
    id: 'sant-quirze-del-valles',
    name: 'Sant Quirze del Vallès',
    aliases: ['sant quirze'],
  },
  {
    id: 'castellar-del-valles',
    name: 'Castellar del Vallès',
    aliases: ['castellar'],
  },
  { id: 'sentmenat', name: 'Sentmenat', aliases: [] },
  {
    id: 'palau-solita-i-plegamans',
    name: 'Palau-solità i Plegamans',
    aliases: ['palau solita'],
  },
  {
    id: 'santa-perpetua-de-mogoda',
    name: 'Santa Perpètua de Mogoda',
    aliases: ['santa perpetua'],
  },
  { id: 'molins-de-rei', name: 'Molins de Rei', aliases: ['molins'] },
  {
    id: 'sant-joan-despi',
    name: 'Sant Joan Despí',
    aliases: ['sant joandespi', 'sant joan despi'],
  },
  {
    id: 'sant-just-desvern',
    name: 'Sant Just Desvern',
    aliases: ['sant just'],
  },
  {
    id: 'esplugues-de-llobregat',
    name: 'Esplugues de Llobregat',
    aliases: ['esplugues'],
  },
  {
    id: 'sant-adria-de-besos',
    name: 'Sant Adrià de Besòs',
    aliases: ['sant adria', 'sant adrià de besòs'],
  },
];

export type MunicipalityNormalization = {
  raw: string;
  canonicalId: string | null;
  canonicalName: string | null;
  needsReview: boolean;
  reason?: string;
};

function stripDiacritics(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/** Limpia preposiciones, números sueltos y basura residual del scraper. */
export function cleanMunicipalityRaw(raw: string): string {
  return raw
    .replace(/\d+/g, ' ')
    .replace(/^(a|al|als|de|del|dels|d'|l'|el|la|les|los|en)\s+/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/^[-:;,.\s]+|[-:;,.\s]+$/g, '')
    .trim();
}

function normalizeKey(value: string) {
  return stripDiacritics(cleanMunicipalityRaw(value))
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const LOOKUP = (() => {
  const map = new Map<string, CanonicalMunicipality>();
  for (const item of CATALUNYA_MUNICIPALITIES) {
    map.set(normalizeKey(item.name), item);
    map.set(normalizeKey(item.id.replace(/-/g, ' ')), item);
    for (const alias of item.aliases) {
      map.set(normalizeKey(alias), item);
    }
  }
  return map;
})();

/** Detecta calles/direcciones o residuos que no deben clasificarse como municipio. */
export function looksLikeStreetOrNoise(value: string): boolean {
  const text = value.toLowerCase().trim();
  return (
    /\b(carrer|calle|avinguda|avda|plaza|plaça|passeig|camino|camí|número|num\.|c\/|s\/n)\b/.test(
      text,
    ) ||
    /^(vigor|termini|dies|días|anunci|plazo|detalls|procediment|adjudicacio|adjudicación)$/i.test(
      text,
    ) ||
    /\d{2,}/.test(text) ||
    text.length > 60 ||
    text.length < 2
  );
}

/**
 * Normaliza solo equivalencias seguras del catálogo.
 * Conserva el texto original en `raw` para contraste.
 */
export function normalizeMunicipality(
  rawInput: string | null | undefined,
): MunicipalityNormalization {
  const raw = (rawInput || '').trim();
  if (!raw) {
    return {
      raw: '',
      canonicalId: null,
      canonicalName: null,
      needsReview: true,
      reason: 'empty',
    };
  }

  if (looksLikeStreetOrNoise(raw)) {
    return {
      raw,
      canonicalId: null,
      canonicalName: null,
      needsReview: true,
      reason: 'street_or_noise',
    };
  }

  const cleaned = cleanMunicipalityRaw(raw);
  const key = normalizeKey(cleaned);
  const exact = LOOKUP.get(key);
  if (exact) {
    return {
      raw,
      canonicalId: exact.id,
      canonicalName: exact.name,
      needsReview: false,
    };
  }

  // Coincidencia por contención solo si el catálogo aparece como token completo.
  for (const item of CATALUNYA_MUNICIPALITIES) {
    const nameKey = normalizeKey(item.name);
    if (
      nameKey.length >= 4 &&
      (key === nameKey ||
        key.endsWith(` ${nameKey}`) ||
        key.startsWith(`${nameKey} `))
    ) {
      return {
        raw,
        canonicalId: item.id,
        canonicalName: item.name,
        needsReview: false,
      };
    }
    for (const alias of item.aliases) {
      const aliasKey = normalizeKey(alias);
      if (aliasKey.length >= 4 && key === aliasKey) {
        return {
          raw,
          canonicalId: item.id,
          canonicalName: item.name,
          needsReview: false,
        };
      }
    }
  }

  return {
    raw,
    canonicalId: null,
    canonicalName: cleaned || raw,
    needsReview: true,
    reason: 'unknown_municipality',
  };
}

const SMALL_WORDS = new Set([
  'i',
  'de',
  'del',
  'dels',
  'la',
  'les',
  'el',
  'els',
  'l',
  'd',
  'en',
  'al',
]);

/** Pasa VILALLONGA DEL CAMP → Vilallonga del Camp (si no está en catálogo). */
export function titleCaseMunicipality(value: string): string {
  const cleaned = cleanMunicipalityRaw(value);
  if (!cleaned) return '';
  return cleaned
    .split(/\s+/)
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (index > 0 && SMALL_WORDS.has(lower.replace(/'/g, ''))) {
        return lower;
      }
      if (/^d'/i.test(word)) {
        return `d'${word.slice(2, 3).toUpperCase()}${word.slice(3).toLowerCase()}`;
      }
      if (/^l'/i.test(word)) {
        return `l'${word.slice(2, 3).toUpperCase()}${word.slice(3).toLowerCase()}`;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function isRejectedMunicipalityToken(value: string) {
  return /^(catalunya|cataluña|termini|dies|días|anunci|plazo|detalls|procediment|adjudicacio|adjudicación|vigor|venda|venta|lloguer|alquiler|hpo|vpo|slu|sl|sa)$/i.test(
    value.trim(),
  );
}

function finalizeCandidate(rawValue: string): MunicipalityNormalization {
  const normalized = normalizeMunicipality(rawValue);
  if (normalized.canonicalId && normalized.canonicalName) {
    return normalized;
  }
  const display = titleCaseMunicipality(rawValue);
  if (
    !display ||
    looksLikeStreetOrNoise(display) ||
    isRejectedMunicipalityToken(display)
  ) {
    return {
      raw: rawValue,
      canonicalId: null,
      canonicalName: null,
      needsReview: true,
      reason: 'rejected_candidate',
    };
  }
  return {
    raw: rawValue,
    canonicalId: null,
    canonicalName: display,
    needsReview: true,
    reason: 'unknown_municipality',
  };
}

const PLACE_NAME = "[A-ZÀ-ÜÁÉÍÓÚÑ][A-ZÀ-ÜÁÉÍÓÚÑa-zà-üáéíóúñ'\\s-]{1,80}";
/** Números de portal / tramo típicos del Registre: 44-48, 10-14, 16/24… */
const STREET_NUM = '\\d{1,4}(?:\\s*[\\-/]\\s*\\d{1,4})?(?:\\s*(?:bis|BIS))?';

/**
 * Amplía un fragmento capturado (“Mar”) al nombre de catálogo más largo que
 * termina en ese fragmento (“Tossa de Mar”). No mira el final del documento
 * completo (evita footers/direcciones en title+body del scraper).
 */
function expandCapturedViaCatalog(
  captured: string,
): CanonicalMunicipality | null {
  const capKey = normalizeKey(captured);
  if (!capKey) return null;
  let best: CanonicalMunicipality | null = null;
  for (const item of CATALUNYA_MUNICIPALITIES) {
    const nameKey = normalizeKey(item.name);
    if (nameKey.length < 4) continue;
    if (nameKey === capKey || nameKey.endsWith(` ${capKey}`)) {
      if (!best || nameKey.length > normalizeKey(best.name).length) {
        best = item;
      }
    }
  }
  return best;
}

function resolveCapturedPlace(captured: string): MunicipalityNormalization {
  const expanded = expandCapturedViaCatalog(captured);
  if (expanded) {
    return {
      raw: captured,
      canonicalId: expanded.id,
      canonicalName: expanded.name,
      needsReview: false,
    };
  }
  return finalizeCandidate(captured);
}

/**
 * Extracción prioritaria para títulos de alerta del Registre:
 * "… promoguts per EMPRESA a MUNICIPI"
 * "… situats al carrer X, de MUNICIPI"
 * "… situats/ubicats al carrer X, 44-48 de MUNICIPI" (sin coma antes de de)
 */
export function extractMunicipalityFromAlertTitle(
  title: string,
): MunicipalityNormalization {
  const text = title
    .replace(/\s*En el termini de\s+\d+\s*dies\s+es\s+publicar[\s\S]*$/i, '')
    .replace(/\s*En el plazo de\s+\d+\s*d[ií]as\s+se\s+publicar[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  const located = '(?:situats?|ubicats?|situados?|ubicados?)';

  const patterns = [
    // "… situats/ubicats al carrer …, 44-48 de Barcelona" (coma opcional antes de de)
    new RegExp(
      `\\b${located}\\s+.+?,\\s*${STREET_NUM}\\s*,?\\s*de\\s+(${PLACE_NAME})$`,
      'i',
    ),
    // "… situats al carrer Joanot Martorell, 10-14, de Montgat"
    new RegExp(`\\b${located}\\s+.+?,\\s*de\\s+(${PLACE_NAME})$`, 'i'),
    // Fin de título: ", 16-24 de Montornès del Vallès"
    new RegExp(`,\\s*${STREET_NUM}\\s*,?\\s*de\\s+(${PLACE_NAME})$`, 'i'),
    new RegExp(`,\\s*de\\s+(${PLACE_NAME})$`, 'i'),
    // No usar `\bde\s+(PLACE)$` suelto: en “de venda … a MUNICIPI” PLACE se come todo.
    // “prop de Tossa de Mar” lo cubre matchCatalogSuffix al final.
    new RegExp(`\\bpromoguts?\\s+per\\s+.+\\s+a\\s+(${PLACE_NAME})$`, 'i'),
    new RegExp(`\\bpromovidos?\\s+por\\s+.+\\s+en\\s+(${PLACE_NAME})$`, 'i'),
    new RegExp(`\\ba\\s+(${PLACE_NAME})$`, 'i'),
    new RegExp(`\\ben\\s+(${PLACE_NAME})$`, 'i'),
    new RegExp(`al\\s+municipi\\s+d(?:e|')\\s+(${PLACE_NAME})`, 'i'),
    new RegExp(`al\\s+municipio\\s+de\\s+(${PLACE_NAME})`, 'i'),
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    const value = match?.[1]?.trim().replace(/[.,;:]+$/, '');
    if (!value || isRejectedMunicipalityToken(value)) continue;
    // Evita capturar restos de dirección ("Joanot Martorell, 10-14") como municipio.
    if (looksLikeStreetOrNoise(value) || /\d/.test(value)) continue;
    const finalized = resolveCapturedPlace(value);
    if (finalized.canonicalName) return finalized;
  }

  return {
    raw: '',
    canonicalId: null,
    canonicalName: null,
    needsReview: true,
    reason: 'not_found',
  };
}

/** Provincia por defecto cuando el municipio es canónico y la fila no trae province. */
export function defaultProvinceForMunicipality(
  municipalityId: string | null | undefined,
  municipalityName?: string | null,
): string | null {
  const id =
    municipalityId?.trim() ||
    normalizeMunicipality(municipalityName).canonicalId;
  if (!id) return null;

  // Subconjunto operativo: casi todos los del catálogo actual están en Barcelona.
  // Ampliar cuando entren municipios de Girona / Lleida / Tarragona fuera de esta lista.
  const tarragona = new Set([
    'reus',
    'tarragona',
    'cambrils',
    'salou',
    'torredembarra',
    'vendrell',
    'calafell',
    'cunit',
    'valls',
    'montblanc',
    'constanti',
    'altafulla',
    'roquetes',
    'deltebre',
    'sant-carles-de-la-rapita',
    'ampolla',
    'hospitalet-de-infant',
    'amposta',
    'tortosa',
    'vilallonga-del-camp',
  ]);
  const girona = new Set([
    'girona',
    'figueres',
    'lloret-de-mar',
    'blanes',
    'palamos',
    'sant-feliu-de-guixols',
    'olot',
    'banyoles',
    'ripoll',
    'puigcerda',
    'tossa-de-mar',
  ]);
  const lleida = new Set([
    'lleida',
    'tremp',
    'seu-durgell',
    'balaguer',
    'tarrega',
  ]);

  if (tarragona.has(id)) return 'Tarragona';
  if (girona.has(id)) return 'Girona';
  if (lleida.has(id)) return 'Lleida';
  return 'Barcelona';
}

type ScoredMunicipalityHit = {
  item: CanonicalMunicipality;
  index: number;
  score: number;
};

/**
 * Puntúa apariciones en catálogo: prioriza contexto de ubicación y penaliza
 * nombres dentro del promotor ("Habitatge Metròpolis Barcelona") o de calles
 * ("carrer Joanot Martorell").
 */
function scoreCatalogHits(text: string): ScoredMunicipalityHit[] {
  const original = text.replace(/\s+/g, ' ').trim();
  const haystack = normalizeKey(original);
  if (!haystack) return [];

  // Mapa de offsets aproximado haystack→original no hace falta; trabajamos en haystack.
  const promoterMatch = haystack.match(
    /\bpromoguts?\s+per\b|\bpromovidos?\s+por\b/,
  );
  const promoterStart = promoterMatch?.index ?? -1;
  const locationCue = haystack.search(
    /\b(?:situats?|ubicats?|situados?|ubicados?)\b|\bal\s+carrer\b|\bcalle\b|\bavinguda\b|\bmunicipi\b|\bmunicipio\b/,
  );

  const hits: ScoredMunicipalityHit[] = [];
  for (const item of CATALUNYA_MUNICIPALITIES) {
    const nameKey = normalizeKey(item.name);
    if (nameKey.length < 4) continue;
    const re = new RegExp(
      `(?:^|\\s)(${nameKey.replace(/\s+/g, '\\s+')})(?=\\s|$|\\.|,|;)`,
      'gi',
    );
    let match: RegExpExecArray | null;
    while ((match = re.exec(haystack))) {
      const index = match.index + (match[0].startsWith(' ') ? 1 : 0);
      const before = haystack.slice(Math.max(0, index - 48), index);
      let score = nameKey.length;

      if (/(?:^|\s)(?:de|del|dels|d'|en|a|al)\s+$/i.test(before)) {
        score += 50;
      }
      if (
        /\b(?:situats?|ubicats?|situados?|ubicados?)\b/i.test(before) ||
        (locationCue >= 0 && index >= locationCue)
      ) {
        score += 40;
      }
      // Cerca del final del texto (ubicación suele ir al final del anuncio).
      if (index >= Math.max(0, haystack.length - 80)) {
        score += 35;
      }
      // Dentro del bloque del promotor, antes de la ubicación → falso positivo típico.
      if (
        promoterStart >= 0 &&
        index > promoterStart &&
        (locationCue < 0 || index < locationCue)
      ) {
        score -= 120;
      }
      // "carrer … Martorell" no es el municipio Martorell.
      if (
        /\b(?:carrer|calle|avinguda|avda|passeig|placa|plaça|camino|cami)\b.{0,40}$/i.test(
          before,
        )
      ) {
        score -= 100;
      }

      hits.push({ item, index, score });
    }
  }

  return hits;
}

/** Extrae el mejor candidato municipal desde un bloque de texto (título + cuerpo). */
export function inferMunicipalityFromText(
  text: string,
): MunicipalityNormalization {
  // El scraper pasa `title\nbody`. Los patrones anclan a fin de string ($),
  // así que primero parseamos la primera línea (título) y solo después el blob.
  const firstLine = (text.split(/\n/)[0] || text).trim();
  const fromFirstLine = extractMunicipalityFromAlertTitle(firstLine);
  if (fromFirstLine.canonicalName) {
    return fromFirstLine;
  }

  const fromFull = extractMunicipalityFromAlertTitle(text);
  // La extracción estructurada gana al scoring (no sustituir un municipio
  // fuera de catálogo por otro nombre que aparezca en el texto).
  if (fromFull.canonicalName) {
    return fromFull;
  }

  const hits = scoreCatalogHits(text);
  hits.sort(
    (a, b) => b.score - a.score || b.item.name.length - a.item.name.length,
  );
  const best = hits[0];
  if (best && best.score > 0) {
    return {
      raw: best.item.name,
      canonicalId: best.item.id,
      canonicalName: best.item.name,
      needsReview: false,
    };
  }

  return {
    raw: '',
    canonicalId: null,
    canonicalName: null,
    needsReview: true,
    reason: 'not_found',
  };
}
