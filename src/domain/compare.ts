type SessionData = {
  epoch: string;
  services: { id: string; source: string }[];
  summaries: {
    id: string;
    kind: string;
    services: string[];
    exp?: number;
    ttl?: number;
    status: string;
  }[];
  cookiePresent: boolean;
  cookieExpiry?: number;
};

// Copy only approved metadata. Labels and IDs from the page never determine rotation.
export function snapshot(data: SessionData, demo: boolean, event: number, timeMs: number) {
  return {
    epoch: data.epoch,
    demo,
    event,
    timeMs,
    services: data.services.map(({ id, source }) => {
      const token = data.summaries.find((item) => item.services.includes(id));
      return {
        id,
        source,
        assignment: token?.id ?? null,
        kind: token?.kind ?? null,
        expiry: token?.exp ?? null,
        ttl: token?.ttl ?? null,
        status: token?.status ?? null,
      };
    }),
    cookie: demo
      ? {
          present: data.cookiePresent,
          expiry: data.cookiePresent ? (data.cookieExpiry ?? null) : null,
        }
      : null,
  };
}

export type Snapshot = ReturnType<typeof snapshot>;

const fields = ["assignment", "source", "kind", "expiry", "ttl", "status"] as const;

export function compare(before: Snapshot, after: Snapshot) {
  if (before.demo !== after.demo || before.epoch !== after.epoch || before.event >= after.event)
    return null;
  const ids = new Set([...before.services, ...after.services].map((item) => item.id));
  const services = Array.from(ids, (id) => {
    const from = before.services.find((item) => item.id === id);
    const to = after.services.find((item) => item.id === id);
    return {
      id,
      from,
      to,
      changed: fields.filter((key) => from?.[key] !== to?.[key]),
    };
  });
  const cookieChanged =
    before.cookie?.present !== after.cookie?.present ||
    before.cookie?.expiry !== after.cookie?.expiry;
  return { services, cookieChanged };
}

export type Policy = "None" | "Shared B" | "Independent";
export const examples = {
  "B / B": { web: "B", management: "B", webMinutes: 30 },
  "B / A": { web: "B", management: "A", webMinutes: 30 },
  "B / missing": { web: "B", management: null, webMinutes: 30 },
  "B / C": { web: "B", management: "C", webMinutes: 30 },
  "B / C · Web TTL 45 min": { web: "B", management: "C", webMinutes: 45 },
} as const;

// Evaluate controlled observations only. Local edits and HTTP codes are separate evidence.
export function evaluateRefresh(policy: Policy, sample: keyof typeof examples, settled: boolean) {
  const { web, management, webMinutes } = examples[sample];
  function assessment(actual: string | null, expected: string) {
    if (policy === "None") return "UNASSESSED";
    if (!settled || actual === null) return "INCONCLUSIVE";
    return actual === expected ? "PASS" : "FAIL";
  }
  const webStatus = assessment(web, "B");
  const managementStatus = assessment(management, policy === "Shared B" ? "B" : "C");
  const ttl = (minutes: number, observed: string | null) => {
    if (policy === "None") return "UNASSESSED";
    if (!settled || observed === null) return "INCONCLUSIVE";
    return minutes === 30 ? "MATCH" : "MISMATCH";
  };
  return {
    assignment: webStatus === "PASS" ? managementStatus : webStatus,
    web: webStatus,
    management: managementStatus,
    webTtl: ttl(webMinutes, web),
    managementTtl: ttl(30, management),
    http: "NOT_OBSERVED",
  };
}
