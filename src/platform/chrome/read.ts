// Only this projection crosses the isolated-world boundary.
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

export type RequestKey = {
  session: string;
  opened: number;
  attempt: number;
  stop?: boolean;
  workspace?: boolean;
};

type ResourceIndex = {
  session: string;
  opened: number;
  attempt: number;
  epoch: string;
  expires: number;
  ids: Map<string, { id: string; ordinal: number }>;
  timer: number;
};

/** Chrome serialises this function alone. Keep all runtime dependencies inside it. */
export function readResources(key: RequestKey): Reading | null {
  try {
    // The toolbar and any open workspaces share one isolated world. Each
    // workspace needs its own expiring index so refresh and Stop stay local.
    const slot = key.workspace ? (`__atlWorkspaceIndex_${key.session}` as const) : "__atlIndex";
    const local = globalThis as typeof globalThis & Partial<Record<typeof slot, ResourceIndex>>;
    const now = Date.now();
    const random = () =>
      Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) =>
        x.toString(16).padStart(8, "0"),
      ).join("");
    const old = local[slot];
    if (
      old &&
      (old.opened > key.opened ||
        (old.opened === key.opened && old.session !== key.session) ||
        (old.session === key.session && old.attempt >= key.attempt))
    )
      return null;
    // Stop retains only an empty index and the sequence guard against late calls.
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
        /\.(?:a?png|webp|gif|jpe?g|avif|ico|bmp|tiff?|svgz?|css|[cm]?js|wasm|woff2?|tt[fc]|ot[fc]|eot|map)$/i.test(
          url.pathname,
        )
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
      const group = grouped.get(identity) ?? {
        id: "",
        rule,
        version,
        ordinal: 0,
        count: 0,
        last: 0,
      };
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
    const ids = reuse ? new Map(old.ids) : new Map<string, { id: string; ordinal: number }>();
    const epoch = reuse ? old.epoch : random();
    for (const [identity, group] of grouped) {
      const ref = ids.get(identity) ?? { id: random(), ordinal: ids.size + 1 };
      ids.set(identity, ref);
      group.id = ref.id;
      group.ordinal = ref.ordinal;
    }
    const timer = window.setTimeout(() => {
      if (local[slot]?.timer === timer) delete local[slot];
    }, 300000);
    if (old) window.clearTimeout(old.timer);
    const { session, opened, attempt } = key;
    local[slot] = { session, opened, attempt, epoch, ids, expires: now + 300000, timer };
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
  } catch {
    // Exceptions can contain resource URLs. Return only an unavailable result.
    return null;
  }
}

function fields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  )
    return false;
  return (
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const slot = Object.getOwnPropertyDescriptor(value, key);
      return slot?.enumerable && "value" in slot;
    })
  );
}

function opaqueId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}

function bounded(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 500;
}

/** Validate the exact transport shape before displaying, binding or logging a result. */
export function isReading(value: unknown): value is Reading {
  try {
    if (!fields(value, ["epoch", "partial", "groups"])) return false;
    const { epoch, partial, groups } = value;
    if (!opaqueId(epoch) || typeof partial !== "boolean") return false;
    if (
      !Array.isArray(groups) ||
      Object.getPrototypeOf(groups) !== Array.prototype ||
      groups.length > 20 ||
      Reflect.ownKeys(groups).length !== groups.length + 1
    )
      return false;
    const ids = new Set([epoch]);
    const ordinals = new Set<number>();
    let total = 0;
    for (let i = 0; i < groups.length; i++) {
      const slot = Object.getOwnPropertyDescriptor(groups, i);
      if (!slot?.enumerable || !("value" in slot)) return false;
      const group: unknown = slot.value;
      if (!fields(group, ["id", "rule", "version", "ordinal", "count"])) return false;
      const { id, rule, version, ordinal, count } = group;
      if (
        !opaqueId(id) ||
        ids.has(id) ||
        !bounded(ordinal) ||
        ordinals.has(ordinal) ||
        !bounded(count)
      )
        return false;
      if (rule !== "Web" && rule !== "Management" && rule !== "Reports" && rule !== "Candidate")
        return false;
      if (version !== "" && (rule === "Candidate" || (version !== "v1" && version !== "v2")))
        return false;
      ids.add(id);
      ordinals.add(ordinal);
      total += count;
    }
    return total <= 500;
  } catch {
    return false;
  }
}
