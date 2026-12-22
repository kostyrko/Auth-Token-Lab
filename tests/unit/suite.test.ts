import { describe, expect, it } from "vitest";
import { caseIds, catalog, createSuite } from "../../src/domain/suite";

describe("Suite builder", () => {
  it("covers all sixteen documented cases with the independent 60-second baseline", () => {
    expect(caseIds.map((id) => catalog[id].title)).toEqual([
      "Before expiration",
      "At expiration",
      "After expiration",
      "Refresh succeeds",
      "Refresh fails",
      "Concurrent requests",
      "No expiration claim",
      "401 Unauthorized",
      "403 Forbidden",
      "Refresh timeout",
      "Before valid time",
      "At valid time",
      "Separate tokens",
      "Shared token",
      "Background tab",
      "Missing cookie",
    ]);
    expect(
      caseIds.flatMap((id) => {
        const row = catalog[id];
        return row.input ? [[row.input.atSec, row.input.expSec, row.options[0]]] : [];
      }),
    ).toEqual([
      [59, 60, "IN_WINDOW"],
      [60, 60, "EXPIRED"],
      [61, 60, "EXPIRED"],
      [59, null, "UNKNOWN"],
      [4, 60, "NOT_YET"],
      [5, 60, "IN_WINDOW"],
    ]);
  });
  it("retains order on edits, rejects unsupported criteria and invalidates confirmation", () => {
    const suite = createSuite();
    for (const id of ["shared", "atExpiry", "refreshOk", "shared"] as const) suite.select(id, true);
    suite.confirm("atExpiry");
    expect(suite.revision).toBe(4);
    suite.edit("atExpiry", "Client", "UNKNOWN", "FIXTURE");
    expect(suite.revision).toBe(4);
    suite.edit("atExpiry", "API", "UNKNOWN", "USER");
    expect(suite.revision).toBe(5);
    expect(suite.selected.map((row) => row.id)).toEqual(["shared", "atExpiry", "refreshOk"]);
    expect(suite.selected[1]).toEqual({
      id: "atExpiry",
      expected: "UNKNOWN",
      source: "USER",
      confirmed: false,
      layer: "API",
    });
    suite.edit("shared", "E2E", null, "NONE");
    suite.confirm("shared");
    expect(suite.selected[0]?.confirmed).toBe(false);
  });
});
