/** A short-lived, unverified display projection. Never attach it to the session, audit or export. */
export type AccessClaims = {
  alg: string | null;
  typ: string | null;
  issuer: string | null;
  audiences: string[];
  scopes: string[];
  roles: string[];
  permissions: string[];
  realmRoles: string[];
  resources: { name: string; roles: string[] }[];
  omitted: boolean;
};

const algorithms = /^(?:(?:HS|RS|ES|PS)(?:256|384|512)|ES256K|EdDSA|none)$/;
const types = /^(?:application\/)?(?:(?:at|dpop|id)\+)?jwt$/i;
const maxList = 16;
const maxResources = 6;
const maxPerResource = 8;

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function field(object: Record<string, unknown>, key: string) {
  return Object.hasOwn(object, key) ? object[key] : undefined;
}

// Only short identifiers. These checks reduce accidental disclosure in synthetic samples.
function sensitive(text: string) {
  return (
    /(?:^|[_.:-])(?:bearer|basic|secret|password|passwd|credential|token|jwt|api[._-]?key|user[._-]?id|account[._-]?id|username|subject|private)(?:[_.:-]|$)/i.test(
      text,
    ) ||
    /^(?:eyJ|gh[pousr]_|github_pat_|sk[_-]|xox[baprs]-|AKIA|ASIA|ya29\.|(?:sub|sid|name|uid|email)[_.:-]|(?:user|account)[_.:-]?\d)/i.test(
      text,
    ) ||
    /[a-z0-9]{24}|[0-9a-f]{12}|\d{6}/i.test(text)
  );
}

function identifier(value: string) {
  return value.length <= 64 &&
    /^[a-z][a-z0-9]*(?:[_.:-][a-z0-9]+)*$/i.test(value) &&
    value !== "prototype" &&
    !Object.hasOwn(Object.prototype, value) &&
    !sensitive(value)
    ? value
    : null;
}

// Extract only HTTP(S) origins. Never return paths, parameters, fragments or user information.
function origin(value: string) {
  if (value.length > 1024 || /[^!-~]|\\/.test(value)) return null;
  const authority = /^https?:\/\/([^/?#]+)/i.exec(value)?.[1];
  if (!authority || /[@%]/.test(authority)) return null;
  try {
    const url = new URL(value);
    if (url.username || url.password || url.origin.length > 128) return null;
    const host = url.hostname;
    if (host === "127.0.0.1" || host === "[::1]") return url.origin;
    if (
      !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/i.test(host) ||
      host.includes("xn--") ||
      sensitive(host)
    )
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

function audience(value: string) {
  return value.includes("/") ? origin(value) : identifier(value);
}

// Input comes only from the bounded JSON objects read in token-summary.ts.
export function projectAccess(
  header: Record<string, unknown>,
  claims: Record<string, unknown>,
): AccessClaims {
  let omitted = false;
  function one(value: unknown, project: (text: string) => string | null) {
    if (value === undefined) return null;
    const shown = typeof value === "string" ? project(value) : null;
    if (!shown) omitted = true;
    return shown;
  }
  function many(input: unknown, project = identifier, limit = maxList, output: string[] = []) {
    if (input === undefined) return output;
    const list = Array.isArray(input) ? input : [input];
    for (const entry of list) {
      if (output.length >= limit) {
        omitted = true;
        break;
      }
      const item = one(entry, project);
      if (item && !output.includes(item)) output.push(item);
    }
    return output;
  }

  const scopes: string[] = [];
  for (const key of ["scope", "scp"]) {
    const value = field(claims, key);
    if (value === undefined) continue;
    if (
      typeof value !== "string" ||
      value.length > 1024 ||
      /[^ -~]/.test(value) ||
      /(?:^| )(?:bearer|basic|secret|password|token) /i.test(value)
    ) {
      omitted = true;
      continue;
    }
    if (value.trim()) many(value.trim().split(/ +/), identifier, maxList, scopes);
  }

  const realm = field(claims, "realm_access");
  if (realm !== undefined && !record(realm)) omitted = true;
  const resources: AccessClaims["resources"] = [];
  const access = field(claims, "resource_access");
  if (record(access)) {
    const names = Object.keys(access);
    if (names.length > maxResources) omitted = true;
    for (const name of names.slice(0, maxResources)) {
      const entry = access[name];
      if (!identifier(name) || !record(entry)) {
        omitted = true;
        continue;
      }
      const roles = many(field(entry, "roles"), identifier, maxPerResource);
      if (roles.length) resources.push({ name, roles });
    }
  } else if (access !== undefined) omitted = true;

  return {
    alg: one(field(header, "alg"), (value) => (algorithms.test(value) ? value : null)),
    typ: one(field(header, "typ"), (value) => (types.test(value) ? value : null)),
    issuer: one(field(claims, "iss"), origin),
    audiences: many(field(claims, "aud"), audience),
    scopes,
    roles: many(field(claims, "roles")),
    permissions: many(field(claims, "permissions")),
    realmRoles: record(realm) ? many(field(realm, "roles")) : [],
    resources,
    omitted,
  };
}
