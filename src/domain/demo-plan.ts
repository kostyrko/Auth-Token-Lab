type Sample = {
  id: string;
  kind: string;
  services: string[];
  exp?: number;
  iat?: number;
  nbf?: number;
};
type Inputs = { epoch: string; summaries: Sample[]; cookiePresent: boolean; cookieExpiry?: number };

export const targets = ["qa_session · /", "Session A", "Session B"] as const;
export type Target = (typeof targets)[number];
export const changes = ["Shorten expiry", "Expired", "Malformed"] as const;
export type Change = (typeof changes)[number];

function sampleFor(data: Inputs, id: string) {
  return data.summaries.find(
    (item) => item.id === id && (item.kind === "Demo" || item.kind === "Malformed"),
  );
}

export function preview(
  data: Inputs,
  target: Target,
  change: Change,
  revision: number,
  now: number,
) {
  const cookie = target === targets[0];
  const sample = sampleFor(data, target === targets[2] ? "B" : "A");
  const services = Object.freeze(sample?.services.slice() ?? []);
  const base = { epoch: data.epoch, revision, target, services, now };
  if (cookie) {
    if (!data.cookiePresent) return null;
    return Object.freeze({
      ...base,
      effect: "Remove qa_session",
      expiry: data.cookieExpiry,
      before: Object.freeze({ cookiePresent: true }),
      after: Object.freeze({ cookiePresent: false }),
    });
  }
  if (!sample || sample.exp === undefined || !services.length) return null;
  const before = Object.freeze({ tokenId: sample.id, kind: sample.kind, exp: sample.exp });
  const kind = change === "Malformed" ? "Malformed" : "Demo";
  let exp = before.exp;
  if (change === "Expired") exp = now - 1;
  if (change === "Shorten expiry") {
    exp = now + 30;
    if (exp >= before.exp) return null;
  }
  if (exp < (sample.iat ?? 0) || exp <= (sample.nbf ?? -1)) return null;
  if (exp === before.exp && kind === before.kind) return null;
  return Object.freeze({
    ...base,
    effect: change,
    before,
    after: Object.freeze({ tokenId: sample.id, kind, exp }),
  });
}

export type Plan = NonNullable<ReturnType<typeof preview>>;

export function matches(
  plan: Plan,
  data: Inputs,
  revision: number,
  target: Target,
  change: Change,
  now: number,
) {
  if (now < plan.now || now - plan.now >= 60) return false;
  const check = preview(data, target, change, revision, plan.now);
  return check !== null && JSON.stringify(check) === JSON.stringify(plan);
}

export function canRestore(plan: Plan, data: Inputs, revision: number) {
  if (plan.epoch !== data.epoch || revision !== plan.revision + 1) return false;
  const { after } = plan;
  if ("cookiePresent" in after) return data.cookiePresent === after.cookiePresent;
  const sample = sampleFor(data, after.tokenId);
  return (
    sample?.exp === after.exp &&
    sample.kind === after.kind &&
    sample.services.length === plan.services.length &&
    sample.services.every((id, index) => id === plan.services[index])
  );
}
