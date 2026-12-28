/** What the page scan and the token reader both know about one API. */
export type ApiGroup = {
  /** Scheme, host and port. */
  origin: string;
  rule: "Web" | "Management" | "Reports" | "Candidate";
  version: string;
  /** Start of the request path, up to the first word that names a service. IDs read "{id}". */
  path: string;
};

/** Equal for the same API in the scan and in the token reader. */
export const apiKey = ({ origin, rule, version, path }: ApiGroup) =>
  `${origin}|${rule}|${version}|${path}`;

/** Host and path, such as example.com/orders. The scheme appears only to tell twins apart. */
export function apiAddress(api: ApiGroup, all: readonly ApiGroup[] = []) {
  const host = (origin: string) => new URL(origin).host;
  const twin = all.some(
    (other) =>
      other.path === api.path &&
      other.origin !== api.origin &&
      host(other.origin) === host(api.origin),
  );
  return (twin ? api.origin : host(api.origin)) + api.path;
}

/** Known services keep a short name. Any other API is called by its address. */
export function apiLabel<T extends ApiGroup & { ordinal: number }>(api: T, all: readonly T[]) {
  const { rule, version, ordinal } = api;
  if (rule === "Candidate") return apiAddress(api, all);
  const twin = all.some(
    (other) => other !== api && other.rule === rule && other.version === version,
  );
  return [rule, "API", version, twin ? `#${ordinal}` : ""].filter(Boolean).join(" ");
}
