import { describe, expect, it } from "vitest";
import { SessionHistory } from "../../src/domain/history";

describe("session history", () => {
  it("preserves steps, earlier verdicts and monotonic relative time across ties and retries", () => {
    let now = 100;
    const history = new SessionHistory(() => now);
    now = 350;
    history.audit("ASSIGNED", "Manual");
    history.audit("TIME_EVALUATED", "Simulation", 1);
    history.audit("IN_WINDOW", "Simulation", 1);
    history.audit("PASS", "Simulation", 1);
    now = 300;
    history.audit("TIME_EVALUATED", "Simulation", 2);
    history.audit("IN_WINDOW", "Simulation", 2);
    history.audit("FAIL", "Simulation", 2);
    now = 2100;
    history.audit("PREVIEWED", "Export", 2);
    history.audit("COPY_DENIED", "Export", 2);
    const groups = history.groups();
    expect(groups.map((group) => group.map((item) => item.code))).toEqual([
      ["TIME_EVALUATED", "IN_WINDOW", "FAIL", "PREVIEWED", "COPY_DENIED"],
      ["TIME_EVALUATED", "IN_WINDOW", "PASS"],
      ["ASSIGNED"],
    ]);
    expect(groups[0]?.map((item) => item.seq)).toEqual([5, 6, 7, 8, 9]);
    expect(groups[0]?.map((item) => item.relativeMs)).toEqual([250, 250, 250, 2000, 2000]);
    expect(
      history
        .groups("Export")
        .flat()
        .map((item) => item.seq),
    ).toEqual([8, 9]);
    expect(history.groups("Demo")).toHaveLength(0);
    expect(history.size).toBe(9);
    expect(Object.isFrozen(groups[0]?.[0])).toBe(true);
    groups[0]?.pop();
    expect(history.groups()[0]).toHaveLength(5);
  });

  it("rejects foreign codes, coercible objects and invalid source pairs without retaining them", () => {
    const history = new SessionHistory(() => 0);
    const fake = {
      code: "ASSIGNED",
      nested: { extra: "TEST_MARKER" },
      toString: () => {
        throw new Error("Do not coerce");
      },
    };
    for (const input of [
      "TEST_MARKER",
      fake,
      new Error("TEST_MARKER"),
      null,
      "toString",
      "__proto__",
    ]) {
      expect(history.audit(input as string, "Manual")).toBe(false);
      expect(history.audit("ASSIGNED", input as string)).toBe(false);
    }
    for (const invalid of [-1, 0, 1.5, 10001, Number.NaN, Number.POSITIVE_INFINITY, fake]) {
      expect(history.audit("PASS", "Simulation", invalid as number)).toBe(false);
    }
    expect(history.audit("Read", "Demo")).toBe(false);
    expect(Reflect.apply(history.audit, history, ["ASSIGNED", "Manual", undefined, fake])).toBe(
      false,
    );
    expect(history.audit("ASSIGNED", "APIs")).toBe(false);
    expect(history.audit("INVALID_TOKEN", "Manual")).toBe(true);
    expect(history.groups()).toEqual([
      [
        {
          seq: 1,
          attempt: 1,
          scope: "Local",
          source: "Manual",
          relativeMs: 0,
          code: "INVALID_TOKEN",
        },
      ],
    ]);
    expect(JSON.stringify(history)).toBe("{}");
  });

  it("checks capacity for complete attempts without evicting any earlier entries", () => {
    const history = new SessionHistory(() => 5);
    for (const count of [0, -1, 1.5, 201, Number.NaN]) expect(history.room(count)).toBe(false);
    expect(history.room(200)).toBe(true);
    for (let i = 0; i < 195; i++) expect(history.audit("COPY_OK", "Demo")).toBe(true);
    expect(history.room(6)).toBe(false);
    expect(history.room(5)).toBe(true);
    for (const step of ["HTTP_401", "REFRESH_200", "RETRY_200", "REFRESHED", "PASS"])
      expect(history.audit(step, "Simulation", 1)).toBe(true);
    expect(history.room(1)).toBe(false);
    expect(history.audit("COPY_OK", "Demo")).toBe(false);
    expect(history.groups().at(-1)?.[0]?.seq).toBe(1);
    expect(history.size).toBe(200);
    history.clear();
    expect(history.groups()).toEqual([]);
    expect(history.room(200)).toBe(true);
    expect(history.audit("Read", "APIs")).toBe(true);
    expect(history.groups()[0]?.[0]?.seq).toBe(1);
    expect(new SessionHistory(() => 10).size).toBe(0);
  });

  it("accepts only the predefined events of each operation source", () => {
    const history = new SessionHistory(() => 0);
    const sources = {
      APIs: [
        "Read",
        "Pause",
        "Resume",
        "Stop",
        "Rename",
        "Added",
        "Reassign required",
        "Unavailable",
        "Denied",
        "Timeout",
        "Read failed",
        "Context lost",
      ],
      Manual: [
        "ASSIGNED",
        "REMOVED",
        "INVALID_TOKEN",
        "REVEALED",
        "EXPIRING",
        "COPY_OK",
        "COPY_DENIED",
        "CANCELLED",
        "STALE_ASSIGNMENT",
        "SNAPSHOT",
      ],
      Demo: [
        "SNAPSHOT",
        "PREVIEWED",
        "INJECTED",
        "RESTORED",
        "RESTORE_CONFLICT",
        "STALE_PREVIEW",
        "CANCELLED",
        "COPY_OK",
        "COPY_DENIED",
        "EXPIRING",
        "REMOVED",
      ],
      Simulation: [
        "TIME_EVALUATED",
        "NOT_YET",
        "IN_WINDOW",
        "EXPIRED",
        "UNKNOWN",
        "HTTP_401",
        "HTTP_403",
        "INSUFFICIENT_SCOPE",
        "FORBIDDEN_UNKNOWN",
        "UNAUTHORIZED",
        "REFRESH_200",
        "RETRY_200",
        "REFRESHED",
        "REFRESH_TIMEOUT",
        "TIMEOUT",
        "REFRESH_401",
        "SIGN_IN_REQUIRED",
        "PASS",
        "FAIL",
        "UNASSESSED",
        "PREVIEWED",
        "CANCELLED",
        "COPIED",
        "COPY_DENIED",
      ],
      Export: [
        "BAD_SHAPE",
        "UNKNOWN_FIELD",
        "UNSUPPORTED_VERSION",
        "OUT_OF_RANGE",
        "INVALID_WINDOW",
        "INCONSISTENT_REPORT",
        "PREVIEWED",
        "COPIED",
        "CANCELLED",
        "COPY_DENIED",
        "STALE_PREVIEW",
      ],
    };
    for (const [source, codes] of Object.entries(sources)) {
      for (const code of codes) expect(history.audit(code, source)).toBe(true);
    }
  });
});
