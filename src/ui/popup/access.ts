import { describeAccess } from "../../domain/token-summary";
import { el } from "./ui";

// Construct this view on demand only. Neither the session summary nor history stores claims.
export function accessView(raw: string) {
  const access = describeAccess(raw);
  const view = el("div", "", "access-claims stack");
  if (!access) {
    view.append(el("p", "Couldn’t read this JWT. Check the header and payload.", "warning"));
    return view;
  }
  view.append(
    el(
      "p",
      "Unverified JWT. These are declared permissions. The server may apply different rules.",
      "small warning",
    ),
  );
  const grants = el("dl", "", "claim-list");
  function labels(name: string, entries: string[]) {
    if (!entries.length) return;
    const values = el("dd", "", "claim-values");
    for (const entry of entries) values.append(el("code", entry, "claim-chip"));
    grants.append(el("dt", name), values);
  }
  labels("Permissions", access.permissions);
  labels("Scopes", access.scopes);
  labels("Roles", access.roles);
  labels("Realm roles", access.realmRoles);
  for (const item of access.resources) labels(`${item.name} roles`, item.roles);
  if (grants.childElementCount) view.append(grants);
  else
    view.append(
      el("p", "No supported permissions, roles or scopes to display. Access is unknown.", "small"),
    );
  const metadata = el("dl", "", "claim-list");
  for (const [name, value] of [
    ["Issuer", access.issuer],
    ["Audience", access.audiences.join(", ")],
    ["Type", access.typ],
    ["Algorithm", access.alg],
  ] as const) {
    if (value) metadata.append(el("dt", name), el("dd", value));
  }
  if (metadata.childElementCount) view.append(metadata);
  if (access.omitted)
    view.append(
      el("p", "Some entries were hidden because of their format or size.", "small muted"),
    );
  view.append(
    el(
      "p",
      "Only selected fields are shown. URLs are reduced to their origin. These details stay out of history and exports.",
      "small muted",
    ),
  );
  return view;
}
