import { describe, expect, it } from "vitest";
import { canRestore, matches, preview } from "../../src/domain/demo-plan";

function data() {
  return {
    epoch: "epoch",
    cookiePresent: true,
    cookieExpiry: 1200,
    summaries: [
      { id: "A", kind: "Demo", iat: 0, nbf: 0, exp: 1800, services: ["web", "management"] },
    ],
  };
}

describe("Synthetic preview", () => {
  it("plans a root-cookie removal without copying or mutating unrelated state", () => {
    const source = data();
    const plan = preview(source, "qa_session · /", "Expired", 3, 696);
    expect(plan?.before).toEqual({ cookiePresent: true });
    expect(plan?.after).toEqual({ cookiePresent: false });
    expect(plan?.services).toEqual(["web", "management"]);
    expect(source).toEqual(data());
    expect(Object.isFrozen(plan?.after)).toBe(true);
    expect(Object.isFrozen(plan?.services)).toBe(true);
  });

  it.each([
    ["Shorten expiry", 726, "Demo"],
    ["Expired", 695, "Demo"],
    ["Malformed", 1800, "Malformed"],
  ] as const)("projects %s only on a built-in sample", (change, exp, kind) => {
    const source = data();
    const plan = preview(source, "Session A", change, 3, 696);
    expect(plan?.after).toEqual({ tokenId: "A", exp, kind });
    expect(source).toEqual(data());
    expect(preview(source, "Session B", change, 3, 696)).toBeNull();
    for (const sample of source.summaries) sample.kind = "Manual";
    expect(preview(source, "Session A", change, 3, 696)).toBeNull();
  });
  it("rejects a stale epoch, revision, selection, time or affected service set", () => {
    const plan = preview(data(), "Session A", "Expired", 8, 696);
    if (!plan) throw new Error("Missing sample");
    expect(matches(plan, data(), 8, "Session A", "Expired", 755)).toBe(true);
    expect(matches(plan, data(), 8, "Session A", "Expired", 756)).toBe(false);
    expect(matches(plan, { ...data(), epoch: "other" }, 8, "Session A", "Expired", 700)).toBe(
      false,
    );
    expect(matches(plan, data(), 9, "Session A", "Expired", 700)).toBe(false);
    expect(matches(plan, data(), 8, "Session B", "Expired", 700)).toBe(false);
    expect(matches(plan, data(), 8, "Session A", "Malformed", 700)).toBe(false);
    const altered = data();
    altered.summaries[0]?.services.pop();
    expect(matches(plan, altered, 8, "Session A", "Expired", 700)).toBe(false);
  });
});

describe("Restore", () => {
  it("allows only R+1 in the original epoch with an unchanged post-image", () => {
    const source = data();
    const cookie = preview(source, "qa_session · /", "Expired", 3, 696);
    if (!cookie) throw new Error("Missing sample");
    expect(canRestore(cookie, source, 4)).toBe(false);
    source.cookiePresent = false;
    expect(canRestore(cookie, source, 3)).toBe(false);
    expect(canRestore(cookie, source, 4)).toBe(true);
    expect(canRestore(cookie, source, 5)).toBe(false);
    expect(canRestore(cookie, { ...source, epoch: "other" }, 4)).toBe(false);
  });
  it("detects edited token metadata or service membership", () => {
    const source = data();
    const plan = preview(source, "Session A", "Shorten expiry", 3, 696);
    const [sample] = source.summaries;
    if (!plan || !sample) throw new Error("Missing sample");
    sample.exp = 726;
    expect(canRestore(plan, source, 4)).toBe(true);
    sample.kind = "Malformed";
    expect(canRestore(plan, source, 4)).toBe(false);
    sample.kind = "Demo";
    sample.services.pop();
    expect(canRestore(plan, source, 4)).toBe(false);
  });
});
