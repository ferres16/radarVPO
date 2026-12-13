import { describe, expect, it } from "vitest";
import {
  extractMunicipalityFromAlertTitle,
  resolveAlertMunicipality,
  titleCaseMunicipality,
} from "./alert-municipality";

describe("alert municipality extraction", () => {
  it("extracts Vilafranca from a Landcompany alert title", () => {
    const title =
      "ALERTA: Propera adjudicació d'habitatge d'HPO de venda promoguts per LANDCOMPANY 2020, SLU a Vilafranca del Penedès";
    expect(extractMunicipalityFromAlertTitle(title)).toBe(
      "Vilafranca del Penedès",
    );
  });

  it("extracts and title-cases ALL CAPS municipalities", () => {
    expect(
      extractMunicipalityFromAlertTitle(
        "ALERTA: Propera adjudicació d'habitatge d'HPO de venda promoguts per WHITE AND YOU SL a VILALLONGA DEL CAMP",
      ),
    ).toBe("Vilallonga del Camp");
    expect(
      extractMunicipalityFromAlertTitle(
        "ALERTA: Propera adjudicació d'habitatge d'HPO de venda promoguts per TURISSA HABITATGES, SL a TOSSA DE MAR",
      ),
    ).toBe("Tossa de Mar");
  });

  it("falls back to title when municipality field is missing", () => {
    expect(
      resolveAlertMunicipality({
        title:
          "ALERTA: Propera adjudicació d'habitatge d'HPO de venda promoguts per TURISSA HABITATGES, SL a TOSSA DE MAR",
        municipality: null,
      }),
    ).toBe("Tossa de Mar");
  });

  it("title-cases municipality words and keeps small connectors", () => {
    expect(titleCaseMunicipality("VILALLONGA DEL CAMP")).toBe(
      "Vilallonga del Camp",
    );
  });

  it("extracts Montgat from situats … de Montgat (not Metròpolis Barcelona)", () => {
    const title =
      "Anunci Inici Procediment d’Adjudicació d’habitatges d'HPO en règim de lloguer promoguts per Habitatge Metròpolis Barcelona, S.A., situats al carrer Joanot Martorell, 10-14, de Montgat";
    expect(extractMunicipalityFromAlertTitle(title)).toBe("Montgat");
    expect(resolveAlertMunicipality({ title, municipality: "Barcelona" })).toBe(
      "Montgat",
    );
  });

  it("extracts Barcelona from situats … 44-48 de Barcelona (no comma before de)", () => {
    const title =
      "Anunci Inici Procediment d'Adjudicació de 56 habitatges d'HPO en règim de lloguer situats al carrer Cal Cisó, 44-48 de Barcelona";
    expect(extractMunicipalityFromAlertTitle(title)).toBe("Barcelona");
  });

  it("extracts Montornès del Vallès from ubicats … 16-24 de MUNICIPI", () => {
    const title =
      "Anunci Inici Procediment d'Adjudicació d'habitatges d'HPO en règim de lloguer ubicats al carrer Vallromanes, 16-24 de Montornès del Vallès";
    expect(extractMunicipalityFromAlertTitle(title)).toBe(
      "Montornès del Vallès",
    );
  });

  it("keeps compound names like Tossa de Mar intact", () => {
    expect(
      extractMunicipalityFromAlertTitle("Habitatges situats a Tossa de Mar"),
    ).toBe("Tossa de Mar");
  });
});
