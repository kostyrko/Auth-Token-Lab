export type Call = { method: string; path: string };

/** Single quotes keep a shell from reading anything inside. The path comes from the site. */
const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

// Words stay. Numbers, IDs, e-mail addresses and long parts may identify a person or record.
const plainPart = /^(?:[a-z]+(?:[-_][a-z]+){0,3}|v\d{1,2}(?:\.\d+)?)$/i;
const safePath = (path: string) =>
  path
    .split("/")
    .map((part) => (!part || (plainPart.test(part) && part.length <= 24) ? part : "{id}"))
    .join("/");

/**
 * Without a token, the command reads it from the TOKEN variable and hides IDs, so it can
 * go into a ticket. With a token, it repeats the exact path and must stay private.
 */
export function curlCommand(origin: string, call: Call, token?: string) {
  const path = token === undefined ? safePath(call.path) : call.path;
  const method = /^[A-Z]{1,16}$/.test(call.method) ? call.method : "GET";
  return [
    `curl --globoff --request ${method} ${quote(origin + path)}`,
    `--header ${token === undefined ? '"Authorization: Bearer $TOKEN"' : quote(`Authorization: Bearer ${token}`)}`,
  ].join(" \\\n  ");
}

/** Present, but no longer valid. A server that checks signatures must refuse it. */
export function breakToken(token: string) {
  const parts = token.split(".");
  const flip = (text: string) => (text.startsWith("A") ? "B" : "A") + text.slice(1);
  if (parts.length === 3) return [parts[0], parts[1], flip(parts[2] || "A".repeat(43))].join(".");
  const middle = Math.floor(token.length / 2);
  return token.slice(0, middle) + flip(token.slice(middle));
}
