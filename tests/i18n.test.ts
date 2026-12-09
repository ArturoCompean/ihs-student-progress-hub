import { describe, expect, it } from "vitest";
import es from "../messages/es.json";
import en from "../messages/en.json";

const keys = (o: Record<string, unknown>, p = ""): string[] =>
  Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`]));

describe("translations", () => {
  it("Spanish and English have exactly the same keys", () => {
    expect(keys(es).sort()).toEqual(keys(en).sort());
  });
  it("no empty strings", () => {
    for (const [name, m] of [["es", es], ["en", en]] as const) {
      const empty = keys(m).filter((k) => k.split(".").reduce<unknown>((o, s) => (o as Record<string, unknown>)[s], m) === "");
      expect(empty, name).toEqual([]);
    }
  });
});
