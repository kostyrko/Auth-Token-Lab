// This function and its types must be self-contained for chrome.scripting.
export type Reading = {
  epoch: string;
  partial: boolean;
  groups: {
    id: string;
    rule: "Web" | "Management" | "Reports" | "Candidate";
    version: "v1" | "v2" | "";
    ordinal: number;
    count: number;
  }[];
};

export type RequestKey = { session: string; opened: number; attempt: number; stop?: boolean };

export function readResources(key: RequestKey): Reading | null {
  const local = globalThis as typeof globalThis & {
    __atlIndex?: {
      session: string;
      opened: number;
      attempt: number;
      epoch: string;
      expires: number;
      ids: Map<string, string>;
      timer: number;
    };
  };
  const now = Date.now();
  const random = () =>
    Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
      x.toString(16).padStart(8, "0"),
    ).join("");
  const old = local.__atlIndex;
  if (
    old &&
    (old.opened > key.opened ||
      (old.opened === key.opened && old.session !== key.session) ||
      (old.session === key.session && old.attempt >= key.attempt))
  )
    return null;
  if (old) window.clearTimeout(old.timer);
  const buffer = key.stop
    ? []
    : (performance.getEntriesByType("resource") as PerformanceResourceTiming[]);
  type Group = Reading["groups"][number];
  const grouped = new Map<string, Group & { last: number }>();
  for (const resource of buffer.slice(-500)) {
    if (!["fetch", "xmlhttprequest"].includes(resource.initiatorType)) continue;
    let url: URL;
    try {
      url = new URL(resource.name);
    } catch {
      continue;
    }
    if (
      !["http:", "https:"].includes(url.protocol) ||
      /\.(?:png|webp|gif|jpe?g|avif|ico|svg|css|m?js|woff2?|ttf|otf|eot|map)$/i.test(url.pathname)
    )
      continue;
    const match = /^\/api\/(?:(v1|v2)\/)?(web|management|reports)(?:\/|$)/.exec(url.pathname);
    const rule =
      match?.[2] === "web"
        ? "Web"
        : match?.[2] === "management"
          ? "Management"
          : match?.[2] === "reports"
            ? "Reports"
            : "Candidate";
    const version = match?.[1] === "v1" ? "v1" : match?.[1] === "v2" ? "v2" : "";
    const identity = `${url.origin}|${rule}|${version}`;
    const group = grouped.get(identity) ?? { id: "", rule, version, ordinal: 0, count: 0, last: 0 };
    group.count++;
    group.last = Math.max(resource.startTime, group.last);
    grouped.set(identity, group);
  }
  const reuse =
    old &&
    !key.stop &&
    old.session === key.session &&
    old.expires > now &&
    old.ids.size + Array.from(grouped.keys()).filter((id) => !old.ids.has(id)).length <= 500;
  const ids = reuse ? old.ids : new Map<string, string>();
  const epoch = reuse ? old.epoch : random();
  for (const [identity, group] of grouped) {
    if (!ids.has(identity)) ids.set(identity, random());
    group.id = ids.get(identity) ?? "";
    group.ordinal = Array.from(ids.keys()).indexOf(identity) + 1;
  }
  const timer = window.setTimeout(() => {
    if (local.__atlIndex?.epoch === epoch) delete local.__atlIndex;
  }, 300000);
  local.__atlIndex = { ...key, epoch, ids, expires: now + 300000, timer };
  if (key.stop) return null;
  const groups = Array.from(grouped.values());
  if (groups.length > 20) groups.sort((a, b) => b.last - a.last);
  return {
    epoch,
    partial: buffer.length > 500 || grouped.size > 20,
    groups: groups
      .slice(0, 20)
      .map(({ id, rule, version, ordinal, count }) => ({ id, rule, version, ordinal, count })),
  };
}
