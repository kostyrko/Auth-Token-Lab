export type CheckRequest = { action: "start" | "finish"; id: string };
export type CheckResult = {
  state: "started" | "finished" | "lost";
  count: number;
  statuses: number[];
  limited: boolean;
};

// Only this projection crosses the isolated-world boundary.
export type Reading = {
  epoch: string;
  partial: boolean;
  check?: CheckResult;
  groups: {
    id: string;
    rule: "Web" | "Management" | "Reports" | "Candidate";
    version: "v1" | "v2" | "";
    ordinal: number;
    count: number;
    /** Scheme, host and port. */
    origin: string;
    /** Start of the path, up to the first word that names a service. IDs read "{id}". */
    path: string;
    /** Start of the most recent request in milliseconds since the epoch. */
    last: number;
  }[];
};

export type RequestKey = {
  session: string;
  opened: number;
  attempt: number;
  stop?: boolean;
  workspace?: boolean;
  check?: CheckRequest;
};

type Marker = { start: number; entries: number; limited: boolean };
type ResourceIndex = {
  session: string;
  opened: number;
  attempt: number;
  epoch: string;
  expires: number;
  ids: Map<string, { id: string; ordinal: number }>;
  visible: Set<string>;
  markers: Map<string, Marker>;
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
    const request = key.check;
    if (
      request !== undefined &&
      ((request.action !== "start" && request.action !== "finish") ||
        typeof request.id !== "string" ||
        !/^[0-9a-f]{32}$/.test(request.id))
    )
      return null;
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
    // Both timestamps belong to this document's performance clock. Retain
    // neither the performance entries nor their URLs between reads.
    const instant = performance.now();
    const pending = request?.action === "finish" ? old?.markers.get(request.id) : undefined;
    const matches: PerformanceResourceTiming[] = [];
    const recent = buffer.slice(-500);
    // The same rules as addressPath in public/capture.js. Keep the first word that names a
    // service, with a prefix such as /api/v2. Never return a query, a number or an e-mail address.
    const addressPath = (pathname: string) => {
      const parts: string[] = [];
      for (const part of pathname.split("/").filter(Boolean).slice(0, 6)) {
        const prefix = /^(?:apis?|rest|gateway|services?|v\d{1,2}(?:\.\d{1,2})?)$/i.test(part);
        const plain =
          prefix || (part.length <= 24 && /^(?:oauth2|[a-z]+(?:[-_][a-z]+){0,3})$/i.test(part));
        parts.push(plain ? part.toLowerCase() : "{id}");
        if (plain && !prefix) break;
      }
      while (parts.length > 1 && parts.at(-1) === "{id}") parts.pop();
      return parts.map((part) => `/${part}`).join("");
    };
    type Group = Reading["groups"][number];
    const grouped = new Map<string, Group>();
    for (const resource of recent) {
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
      const path = addressPath(url.pathname);
      const identity = `${url.origin}|${rule}|${version}|${path}`;
      if (
        pending &&
        resource.startTime > pending.start &&
        resource.startTime <= instant &&
        old?.ids.get(identity)?.id === request?.id
      )
        matches.push(resource);
      const group = grouped.get(identity) ?? {
        id: "",
        rule,
        version,
        ordinal: 0,
        count: 0,
        origin: url.origin,
        path,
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
    const groups = Array.from(grouped.values());
    if (groups.length > 20) groups.sort((a, b) => b.last - a.last);
    const reading: Reading = {
      epoch,
      partial: buffer.length > 500 || grouped.size > 20,
      groups: groups.slice(0, 20).map(({ last, ...group }) => ({
        ...group,
        last: Math.round(performance.timeOrigin + last),
      })),
    };
    const visible = new Set(reading.groups.map((group) => group.id));
    const markers = new Map<string, Marker>();
    const owned = reuse && old.opened === key.opened && Number.isFinite(instant);
    if (owned) {
      for (const [id, marker] of old.markers) {
        const age = instant - marker.start;
        if (visible.has(id) && age >= 0 && age < 300000) markers.set(id, marker);
      }
    }

    if (request) {
      const { id, action } = request;
      reading.check = { state: "lost", count: 0, statuses: [], limited: true };
      if (owned && old.visible.has(id) && visible.has(id)) {
        if (action === "start") {
          markers.delete(id);
          const oldest = markers.keys().next().value;
          if (markers.size >= 2 && oldest) markers.delete(oldest);
          markers.set(id, { start: instant, entries: recent.length, limited: reading.partial });
          reading.check = { state: "started", count: 0, statuses: [], limited: reading.partial };
        } else if (action === "finish" && pending && markers.delete(id)) {
          // Read statuses only for the selected group on a valid, one-shot finish.
          const statuses = matches
            .sort((a, b) => a.startTime - b.startTime)
            .slice(0, 10)
            .map(({ responseStatus: status }) =>
              Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0,
            );
          const baseline = recent.filter((resource) => resource.startTime <= pending.start).length;
          reading.check = {
            state: "finished",
            count: matches.length,
            statuses,
            limited:
              pending.limited ||
              reading.partial ||
              baseline < pending.entries ||
              matches.length > 10 ||
              statuses.includes(0),
          };
        }
      }
    }
    const timer = window.setTimeout(() => {
      if (local[slot]?.timer === timer) delete local[slot];
    }, 300000);
    if (old) window.clearTimeout(old.timer);
    const { session, opened, attempt } = key;
    local[slot] = {
      session,
      opened,
      attempt,
      epoch,
      ids,
      visible,
      markers,
      expires: now + 300000,
      timer,
    };
    if (key.stop) return null;
    return reading;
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

// Accept only what addressPath can produce, even if the page context returns something else.
function plainPath(value: unknown, rule: unknown, version: unknown) {
  if (typeof value !== "string" || value.length > 160) return false;
  if (rule !== "Candidate")
    return value === `/api/${version ? `${version}/` : ""}${String(rule).toLowerCase()}`;
  return /^(?:\/(?:\{id\}|oauth2|v\d{1,2}(?:\.\d{1,2})?|[a-z]+(?:[-_][a-z]+){0,3})){0,6}$/.test(
    value,
  );
}

// Reject paths, parameters and credentials even if the page context returns them.
function plainOrigin(value: unknown) {
  if (typeof value !== "string" || value.length > 280) return false;
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) && url.origin === value;
  } catch {
    return false;
  }
}

export function isCheckRequest(value: unknown): value is CheckRequest {
  return (
    fields(value, ["id", "action"]) &&
    opaqueId(value.id) &&
    (value.action === "start" || value.action === "finish")
  );
}

function validCheck(value: unknown, request: CheckRequest, groupCount: number, partial: boolean) {
  if (!fields(value, ["state", "count", "limited", "statuses"])) return false;
  const { count, limited, statuses, state } = value;
  if (
    (count !== 0 && !bounded(count)) ||
    count > groupCount ||
    typeof limited !== "boolean" ||
    !Array.isArray(statuses) ||
    Object.getPrototypeOf(statuses) !== Array.prototype ||
    statuses.length !== Math.min(count, 10) ||
    Reflect.ownKeys(statuses).length !== statuses.length + 1
  )
    return false;
  if (state === "lost") return count === 0 && limited;
  if (!groupCount) return false;
  if (request.action === "start") return state === "started" && count === 0 && limited === partial;
  if (state !== "finished" || (!limited && (partial || count > 10))) return false;
  for (let i = 0; i < statuses.length; i++) {
    const slot = Object.getOwnPropertyDescriptor(statuses, i);
    if (!slot?.enumerable || !("value" in slot)) return false;
    const status: unknown = slot.value;
    if (status === 0 && limited) continue;
    if (typeof status !== "number" || !Number.isInteger(status) || status < 100 || status > 599)
      return false;
  }
  return true;
}

/** Validate the exact transport shape before displaying, binding or logging a result. */
export function isReading(value: unknown, request?: CheckRequest): value is Reading {
  try {
    const keys = ["epoch", "partial", "groups"];
    if (request !== undefined) {
      if (!isCheckRequest(request)) return false;
      keys.push("check");
    }
    if (!fields(value, keys)) return false;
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
    let groupCount = 0;
    for (let i = 0; i < groups.length; i++) {
      const slot = Object.getOwnPropertyDescriptor(groups, i);
      if (!slot?.enumerable || !("value" in slot)) return false;
      const group: unknown = slot.value;
      if (!fields(group, ["id", "rule", "version", "ordinal", "count", "last", "origin", "path"]))
        return false;
      const { id, rule, version, ordinal, count, origin, path, last } = group;
      if (typeof last !== "number" || !Number.isSafeInteger(last) || last < 0) return false;
      if (!plainOrigin(origin) || !plainPath(path, rule, version)) return false;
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
      if (request?.id === id) groupCount = count;
    }
    return total <= 500 && (!request || validCheck(value.check, request, groupCount, partial));
  } catch {
    return false;
  }
}
