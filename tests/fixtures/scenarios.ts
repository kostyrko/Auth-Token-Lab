export type Origins = Record<"O1" | "O2" | "O3", string>;
export type Step = {
  path: string;
  origin: keyof Origins;
  via: "fetch" | "xhr" | "img" | "iframe";
};

function get(path: string, via: Step["via"] = "fetch", origin: keyof Origins = "O1"): Step {
  return { path, via, origin };
}

const initial = [
  get("/api/web/orders/17?test=URL_MARKER"),
  get("/api/management/plans/42", "xhr"),
  get("/api/web/orders/PATH_MARKER"),
  get("/api/reports/daily"),
  get("/assets/logo.svg", "img"),
];

const prefixes = [
  "web",
  "management",
  "reports",
  "v1/web",
  "v2/web",
  "v1/management",
  "v2/management",
];

function bufferStep(index: number) {
  const slot = index % 21;
  const origin = slot < 7 ? "O1" : slot < 14 ? "O2" : "O3";
  return get(`/api/${prefixes[slot % 7]}/probe/${index + 1}`, "fetch", origin);
}

export const scenarios = {
  a: {
    title: "Shared origin",
    steps: [...initial, get("/api/web/orders/99")],
  },
  b: {
    title: "Ports and route collisions",
    steps: [
      get("/api/web/users/1"),
      get("/api/web/users/2", "fetch", "O2"),
      get("/api/management/accounts/17", "xhr"),
      get("/api/v1/web/users/1"),
      get("/api/v2/web/users/2"),
      get("/api/webhook"),
      get("/api/custom/48", "xhr"),
      get("/api/web/users/3?debug=URL_MARKER"),
      get("/assets/theme.css"),
      get("/api/reports/iframe-only", "iframe"),
    ],
  },
  "pilot-x": { title: "Pilot X", steps: initial },
  "pilot-y": {
    title: "Pilot Y",
    steps: initial.map((step, index) => (index === 2 ? get("/api/reports/monthly") : step)),
  },
  redirect: { title: "Redirect", steps: [get("/api/web/start")] },
  empty: { title: "Empty document", steps: [] },
  cleared: { title: "Cleared buffer", steps: [get("/api/web/clear")] },
  limit: { title: "Buffer limit", steps: Array.from({ length: 520 }, (_, i) => bufferStep(i)) },
};

export type Variant = keyof typeof scenarios;
export type Entry = { variant: Variant; step: number };
