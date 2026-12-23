import type { AccessClaims } from "./access-claims";
import { type ClaimRow, listClaims } from "./claim-guide";
import { isTime } from "./time";
import { describeAccess, readClaims } from "./token-summary";

export type ListChange = { label: string; added: string[]; removed: string[] };
export type TimeChange = {
  field: "iat" | "nbf" | "exp";
  before: number | null;
  after: number | null;
  /** After minus before, in seconds. */
  delta: number | null;
};
export type TokenDiff = {
  identical: boolean;
  lists: ListChange[];
  issuer: { before: string | null; after: string | null } | null;
  times: TimeChange[];
  /** Claims whose values differ but are not shown, by name only. */
  hidden: { name: string; change: "added" | "removed" | "changed" }[];
  /** Some list entries were left out because of their format or size. */
  partial: boolean;
};

function lists(access: AccessClaims) {
  const result = new Map<string, string[]>([
    ["Audience (aud)", access.audiences],
    ["Scopes", access.scopes],
    ["Roles", access.roles],
    ["Permissions", access.permissions],
    ["Realm roles", access.realmRoles],
  ]);
  for (const { name, roles } of access.resources) result.set(`${name} roles`, roles);
  return result;
}

// Which claims feed each visible list. A change is hidden only if no visible row explains it.
const sources: Record<string, string[]> = {
  aud: ["Audience (aud)"],
  scope: ["Scopes"],
  scp: ["Scopes"],
  roles: ["Roles"],
  permissions: ["Permissions"],
  realm_access: ["Realm roles"],
};

/** Compare two unverified JWTs. Returns null when either has no readable claims. */
export function diffTokens(before: string, after: string): TokenDiff | null {
  const from = readClaims(before)?.payload;
  const to = readClaims(after)?.payload;
  const accessFrom = describeAccess(before);
  const accessTo = describeAccess(after);
  if (!from || !to || !accessFrom || !accessTo) return null;

  const old = lists(accessFrom);
  const next = lists(accessTo);
  const changes: ListChange[] = [];
  for (const label of new Set([...old.keys(), ...next.keys()])) {
    const a = old.get(label) ?? [];
    const b = next.get(label) ?? [];
    const added = b.filter((item) => !a.includes(item));
    const removed = a.filter((item) => !b.includes(item));
    if (added.length || removed.length) changes.push({ label, added, removed });
  }
  const shown = new Set(changes.map((change) => change.label));
  const issuer =
    accessFrom.issuer === accessTo.issuer
      ? null
      : { before: accessFrom.issuer, after: accessTo.issuer };

  const times: TimeChange[] = [];
  for (const field of ["iat", "nbf", "exp"] as const) {
    const a = isTime(from[field]) ? from[field] : null;
    const b = isTime(to[field]) ? to[field] : null;
    if (a !== b)
      times.push({ field, before: a, after: b, delta: a === null || b === null ? null : b - a });
  }

  const labels = new Map<string, string>();
  const remember = (raw: string, claims: Record<string, unknown>) => {
    const rows: ClaimRow[] = listClaims(raw, 0) ?? [];
    Object.keys(claims).forEach((name, index) => {
      const row = rows[index];
      if (row) labels.set(name, row.name);
    });
  };
  remember(before, from);
  remember(after, to);
  const hidden: TokenDiff["hidden"] = [];
  let identical = true;
  for (const [name, label] of labels) {
    const a = Object.hasOwn(from, name) ? JSON.stringify(from[name]) : undefined;
    const b = Object.hasOwn(to, name) ? JSON.stringify(to[name]) : undefined;
    if (a === b) continue;
    identical = false;
    if (times.some((time) => time.field === name)) continue;
    if (name === "iss" && issuer) continue;
    if (sources[name]?.some((source) => shown.has(source))) continue;
    if (
      name === "resource_access" &&
      [...shown].some((key) => / roles$/.test(key) && key !== "Realm roles")
    )
      continue;
    hidden.push({
      name: label,
      change: a === undefined ? "added" : b === undefined ? "removed" : "changed",
    });
  }
  const partial = accessFrom.omitted || accessTo.omitted;
  return { identical, lists: changes, issuer, times, hidden, partial };
}
