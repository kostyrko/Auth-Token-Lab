import { isTime } from "./time";
import { readClaims } from "./token-summary";

export type ClaimGroup = "Time" | "Access" | "Token" | "Personal" | "Custom";
export const claimGroups: ClaimGroup[] = ["Time", "Access", "Token", "Personal", "Custom"];

type Entry = readonly [group: ClaimGroup, title: string, meaning: string];

// Registered JWT claims plus the names common identity providers add.
const guide: Record<string, Entry> = {
  exp: ["Time", "Expires at", "The token must not be accepted at or after this time."],
  nbf: ["Time", "Usable from", "The token must not be accepted before this time."],
  iat: ["Time", "Issued at", "When the token was created."],
  auth_time: ["Time", "Signed in at", "When the person last entered their credentials."],
  aud: [
    "Access",
    "Intended for",
    "The API that should accept this token. Others should refuse it.",
  ],
  scope: ["Access", "Scopes", "What the app may do for the person, such as reports.read."],
  scp: ["Access", "Scopes", "What the app may do. Some providers use scp instead of scope."],
  roles: ["Access", "Roles", "Roles granted to the person or the app."],
  role: ["Access", "Role", "A role granted to the person or the app."],
  groups: ["Access", "Groups", "Groups that can decide what the person may open."],
  permissions: ["Access", "Permissions", "Individual actions the token declares."],
  realm_access: ["Access", "Realm roles", "Roles that apply across the whole sign-in realm."],
  resource_access: ["Access", "Roles per service", "Roles listed separately for each service."],
  iss: ["Token", "Issued by", "The sign-in service that created the token."],
  azp: ["Token", "Requested by", "The app that asked for this token."],
  client_id: ["Token", "Client app", "The app that uses this token."],
  appid: ["Token", "Client app", "The app that uses this token."],
  jti: ["Token", "Token ID", "A unique ID. A new token should have a new one."],
  sid: ["Token", "Session ID", "The sign-in session. Tokens from one session can share it."],
  nonce: ["Token", "Nonce", "Links the token to one sign-in request."],
  typ: ["Token", "Token type", "What kind of token this is."],
  acr: ["Token", "Sign-in strength", "How strongly the person proved who they are."],
  amr: ["Token", "Sign-in methods", "How the person signed in, such as password or one-time code."],
  tid: ["Token", "Tenant", "The organization the token belongs to."],
  sub: ["Personal", "Subject", "Who the token is about. Usually an account ID."],
  oid: ["Personal", "User object ID", "The person’s ID in the directory."],
  name: ["Personal", "Name", "The person’s name."],
  given_name: ["Personal", "First name", "The person’s first name."],
  family_name: ["Personal", "Last name", "The person’s last name."],
  email: ["Personal", "Email", "The person’s email address."],
  email_verified: ["Personal", "Email confirmed", "Whether the address was confirmed."],
  preferred_username: ["Personal", "Username", "The name the person signs in with."],
  upn: ["Personal", "Username", "The name the person signs in with."],
  unique_name: ["Personal", "Username", "The name the person signs in with."],
  phone_number: ["Personal", "Phone", "The person’s phone number."],
};

export type TimeState = "ok" | "expired" | "future" | "invalid";
export type ClaimRow = {
  name: string;
  group: ClaimGroup;
  title: string;
  meaning: string;
  /** Seconds since the epoch when a time claim is usable. */
  seconds?: number;
  state?: TimeState;
  /** A safe summary. Null means the value stays hidden in this list. */
  value: string | null;
};

const times = ["exp", "nbf", "iat", "auth_time"];
const maxRows = 100;

function summary(value: unknown) {
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value === null) return "null";
  if (Array.isArray(value)) return value.length === 1 ? "1 item" : `${value.length} items`;
  return null;
}

/** Names, meanings and safe summaries. Text and numbers stay hidden, as they can be personal. */
export function listClaims(raw: string, now: number): ClaimRow[] | null {
  const jwt = readClaims(raw);
  if (!jwt) return null;
  return Object.keys(jwt.payload)
    .slice(0, maxRows)
    .map((name) => {
      const value = jwt.payload[name];
      const known = Object.hasOwn(guide, name) ? guide[name] : undefined;
      const [group, title, meaning] = known ?? [
        "Custom",
        "Custom claim",
        "Added by your sign-in service. Ask your team what it controls.",
      ];
      const row: ClaimRow = { name: label(name), group, title, meaning, value: null };
      if (!times.includes(name)) {
        row.value = group === "Personal" ? null : summary(value);
        return row;
      }
      if (!isTime(value)) {
        row.state = "invalid";
        row.value = timeProblem(value);
        return row;
      }
      row.seconds = value;
      row.state =
        name === "exp" && value <= now
          ? "expired"
          : name === "nbf" && value > now
            ? "future"
            : "ok";
      return row;
    });
}

// Claim names come from the token. Drop control and direction characters before display.
function label(name: string) {
  const text = name.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, "�");
  return text.length > 80 ? `${text.slice(0, 80)}…` : text || "(empty name)";
}

function timeProblem(value: unknown) {
  if (typeof value === "string") return "Text instead of a number. JWT times are plain numbers.";
  if (typeof value !== "number") return "Not a number. JWT times are plain numbers.";
  if (value >= 1e12 && value < 1e15) return "Looks like milliseconds. JWT times are in seconds.";
  return "Outside the supported range. JWT times are seconds since 1970.";
}

export type TimeIssue = { field: string; level: "problem" | "note"; text: string };

/** Problems with the time fields, in the order a tester should look at them. */
export function timeIssues(raw: string): TimeIssue[] {
  const claims = readClaims(raw)?.payload;
  if (!claims) return [];
  const issues: TimeIssue[] = [];
  for (const field of ["exp", "nbf", "iat"]) {
    if (!Object.hasOwn(claims, field)) continue;
    if (!isTime(claims[field]))
      issues.push({ field, level: "problem", text: timeProblem(claims[field]) });
  }
  const { exp, nbf, iat } = claims;
  if (isTime(exp) && isTime(nbf) && nbf >= exp)
    issues.push({ field: "nbf", level: "problem", text: "Starts at or after the expiry time." });
  if (isTime(exp) && isTime(iat) && iat > exp)
    issues.push({ field: "iat", level: "problem", text: "Issued after the expiry time." });
  if (!Object.hasOwn(claims, "exp"))
    issues.push({
      field: "exp",
      level: "problem",
      text: "Missing. Nothing in the token says when it stops working. Ask your team if that is intended.",
    });
  if (!Object.hasOwn(claims, "iat"))
    issues.push({
      field: "iat",
      level: "note",
      text: "Missing. The total lifetime can’t be calculated.",
    });
  return issues;
}
