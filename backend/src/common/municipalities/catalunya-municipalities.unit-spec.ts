import {
  cleanMunicipalityRaw,
  defaultProvinceForMunicipality,
  extractMunicipalityFromAlertTitle,
  inferMunicipalityFromText,
  looksLikeStreetOrNoise,
  normalizeMunicipality,
  titleCaseMunicipality,
} from './catalunya-municipalities';

describe('municipality normalization', () => {
  it('maps Montgat and “a Montgat” to the same canonical municipality', () => {
    expect(normalizeMunicipality('Montgat').canonicalId).toBe('montgat');
    expect(normalizeMunicipality('a Montgat').canonicalId).toBe('montgat');
    expect(normalizeMunicipality('a Montgat').canonicalName).toBe('Montgat');
  });

  it('keeps the original raw text for contrast', () => {
    const result = normalizeMunicipality('a Montgat');
    expect(result.raw).toBe('a Montgat');
  });

  it('rejects streets as municipalities', () => {
    expect(looksLikeStreetOrNoise('Carrer de Sant Pere de Ribes')).toBe(true);
    expect(normalizeMunicipality('Carrer de Sant Pere').needsReview).toBe(true);
    expect(normalizeMunicipality('Carrer de Sant Pere').canonicalId).toBeNull();
  });

  it('strips residual numbers and prepositions', () => {
    expect(cleanMunicipalityRaw('a Montgat 12')).toBe('Montgat');
  });

  it('infers Montgat from announcement phrasing', () => {
    const inferred = inferMunicipalityFromText(
      'Promoció d’habitatges al municipi de Montgat. Bases publicades.',
    );
    expect(inferred.canonicalName).toBe('Montgat');
    expect(inferred.needsReview).toBe(false);
  });

  it('prefers situats … de Montgat over Habitatge Metròpolis Barcelona', () => {
    const title =
      "Anunci Inici Procediment d’Adjudicació d’habitatges d'HPO en règim de lloguer promoguts per Habitatge Metròpolis Barcelona, S.A., situats al carrer Joanot Martorell, 10-14, de Montgat";
    expect(extractMunicipalityFromAlertTitle(title).canonicalName).toBe(
      'Montgat',
    );
    expect(inferMunicipalityFromText(title).canonicalName).toBe('Montgat');
    expect(inferMunicipalityFromText(title).canonicalId).toBe('montgat');
  });

  it('does not treat street surname Martorell as the municipality', () => {
    const title =
      'Habitatges situats al carrer Joanot Martorell, 10-14, de Montgat';
    expect(inferMunicipalityFromText(title).canonicalName).toBe('Montgat');
  });

  it('finds Arenys de Mar at end of phrasing', () => {
    expect(
      inferMunicipalityFromText('Habitatges a Arenys de Mar').canonicalName,
    ).toBe('Arenys de Mar');
  });

  it('extracts municipalities from official ALERTA titles including ALL CAPS', () => {
    expect(
      extractMunicipalityFromAlertTitle(
        "ALERTA: Propera adjudicació d'habitatge d'HPO de venda promoguts per LANDCOMPANY 2020, SLU a Vilafranca del Penedès",
      ).canonicalName,
    ).toBe('Vilafranca del Penedès');
    expect(
      extractMunicipalityFromAlertTitle(
        "ALERTA: Propera adjudicació d'habitatge d'HPO de venda promoguts per WHITE AND YOU SL a VILALLONGA DEL CAMP",
      ).canonicalName,
    ).toBe('Vilallonga del Camp');
    expect(
      extractMunicipalityFromAlertTitle(
        "ALERTA: Propera adjudicació d'habitatge d'HPO de venda promoguts per TURISSA HABITATGES, SL a TOSSA DE MAR",
      ).canonicalName,
    ).toBe('Tossa de Mar');
  });

  it('title-cases ALL CAPS municipality names', () => {
    expect(titleCaseMunicipality('TOSSA DE MAR')).toBe('Tossa de Mar');
  });

  it('extracts Barcelona from situats … 44-48 de Barcelona (no comma before de)', () => {
    const title =
      "Anunci Inici Procediment d'Adjudicació de 56 habitatges d'HPO en règim de lloguer situats al carrer Cal Cisó, 44-48 de Barcelona";
    expect(extractMunicipalityFromAlertTitle(title).canonicalName).toBe(
      'Barcelona',
    );
    expect(inferMunicipalityFromText(title).canonicalId).toBe('barcelona');
    expect(defaultProvinceForMunicipality('barcelona')).toBe('Barcelona');
  });

  it('extracts Montornès del Vallès from ubicats … 16-24 de MUNICIPI', () => {
    const title =
      "Anunci Inici Procediment d'Adjudicació d'habitatges d'HPO en règim de lloguer ubicats al carrer Vallromanes, 16-24 de Montornès del Vallès";
    expect(extractMunicipalityFromAlertTitle(title).canonicalName).toBe(
      'Montornès del Vallès',
    );
    expect(inferMunicipalityFromText(title).canonicalId).toBe(
      'montornes-del-valles',
    );
    expect(defaultProvinceForMunicipality('montornes-del-valles')).toBe(
      'Barcelona',
    );
  });

  it('still prefers situats …, de Montgat over Metròpolis Barcelona', () => {
    const title =
      "Anunci Inici Procediment d’Adjudicació d’habitatges d'HPO en règim de lloguer promoguts per Habitatge Metròpolis Barcelona, S.A., situats al carrer Joanot Martorell, 10-14, de Montgat";
    expect(extractMunicipalityFromAlertTitle(title).canonicalName).toBe(
      'Montgat',
    );
    expect(inferMunicipalityFromText(title).canonicalName).toBe('Montgat');
  });

  it('keeps compound names like Tossa de Mar / Sant Pere de Ribes intact', () => {
    expect(
      extractMunicipalityFromAlertTitle('Habitatges situats a Tossa de Mar')
        .canonicalName,
    ).toBe('Tossa de Mar');
    expect(
      extractMunicipalityFromAlertTitle(
        'Habitatges ubicats a Sant Pere de Ribes',
      ).canonicalName,
    ).toBe('Sant Pere de Ribes');
    expect(
      inferMunicipalityFromText('Habitatges situats prop de Tossa de Mar')
        .canonicalName,
    ).toBe('Tossa de Mar');
  });

  it('does not take a trailing footer town from title+body as the municipality', () => {
    const blob = [
      'Anunci situats al carrer Cal Cisó, 44-48 de Barcelona',
      'Detalls del document.',
      'Oficina en Girona. Contacte.',
    ].join('\n');
    expect(inferMunicipalityFromText(blob).canonicalName).toBe('Barcelona');
  });
});
