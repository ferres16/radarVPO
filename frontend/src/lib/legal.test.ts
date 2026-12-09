import { afterEach, describe, expect, it, vi } from "vitest";

describe("legal identity beta helpers", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("treats missing NIF/address as beta and hides personal defaults", async () => {
    vi.stubEnv("NEXT_PUBLIC_LEGAL_BETA", "");
    vi.stubEnv("NEXT_PUBLIC_LEGAL_NAME", "");
    vi.stubEnv("NEXT_PUBLIC_LEGAL_TAX_ID", "");
    vi.stubEnv("NEXT_PUBLIC_LEGAL_ADDRESS", "");
    const legal = await import("./legal");
    expect(legal.isLegalBetaMode()).toBe(true);
    expect(legal.isTaxIdPublished()).toBe(false);
    expect(legal.publicLegalDisplayName()).toBe("Radar VPO");
    expect(legal.legalOwner.name).toBeNull();
  });

  it("rejects pendingToAdd as a published tax id", async () => {
    vi.stubEnv("NEXT_PUBLIC_LEGAL_TAX_ID", "pendingToAdd");
    vi.stubEnv("NEXT_PUBLIC_LEGAL_ADDRESS", "");
    const legal = await import("./legal");
    expect(legal.isTaxIdPublished()).toBe(false);
    expect(legal.isLegalBetaMode()).toBe(true);
  });

  it("exits beta when NIF and address are real and flag is false", async () => {
    vi.stubEnv("NEXT_PUBLIC_LEGAL_BETA", "false");
    vi.stubEnv("NEXT_PUBLIC_LEGAL_NAME", "Acme SL");
    vi.stubEnv("NEXT_PUBLIC_LEGAL_TAX_ID", "B12345678");
    vi.stubEnv("NEXT_PUBLIC_LEGAL_ADDRESS", "Carrer Example 1, Barcelona");
    const legal = await import("./legal");
    expect(legal.isLegalBetaMode()).toBe(false);
    expect(legal.isTaxIdPublished()).toBe(true);
    expect(legal.publicLegalDisplayName()).toBe("Acme SL");
  });
});
