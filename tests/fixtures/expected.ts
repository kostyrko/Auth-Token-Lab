// Handwritten from QA-02 and QA-03. Only tests should consume these expectations.
// A null group means the request must run but must not count towards an API.
export const expectedA = [
  {
    step: 1,
    origin: "O1",
    path: "/api/web/orders/17?test=URL_MARKER",
    initiator: "fetch",
    frame: "main",
    group: "Web",
  },
  {
    step: 2,
    origin: "O1",
    path: "/api/management/plans/42",
    initiator: "xmlhttprequest",
    frame: "main",
    group: "Management",
  },
  {
    step: 3,
    origin: "O1",
    path: "/api/web/orders/PATH_MARKER",
    initiator: "fetch",
    frame: "main",
    group: "Web",
  },
  {
    step: 4,
    origin: "O1",
    path: "/api/reports/daily",
    initiator: "fetch",
    frame: "main",
    group: "Reports",
  },
  { step: 5, origin: "O1", path: "/assets/logo.svg", initiator: "img", frame: "main", group: null },
  {
    step: 6,
    origin: "O1",
    path: "/api/web/orders/99",
    initiator: "fetch",
    frame: "main",
    group: "Web",
  },
] as const;

export const groupsA = {
  initial: { Web: 2, Management: 1, Reports: 1 },
  afterA6: { Web: 3, Management: 1, Reports: 1 },
  pilotY: { Web: 1, Management: 1, Reports: 2 },
} as const;

export const expectedB = [
  {
    step: 1,
    origin: "O1",
    path: "/api/web/users/1",
    initiator: "fetch",
    frame: "main",
    group: "G1",
  },
  {
    step: 2,
    origin: "O2",
    path: "/api/web/users/2",
    initiator: "fetch",
    frame: "main",
    group: "G2",
  },
  {
    step: 3,
    origin: "O1",
    path: "/api/management/accounts/17",
    initiator: "xmlhttprequest",
    frame: "main",
    group: "G3",
  },
  {
    step: 4,
    origin: "O1",
    path: "/api/v1/web/users/1",
    initiator: "fetch",
    frame: "main",
    group: "G4",
  },
  {
    step: 5,
    origin: "O1",
    path: "/api/v2/web/users/2",
    initiator: "fetch",
    frame: "main",
    group: "G5",
  },
  { step: 6, origin: "O1", path: "/api/webhook", initiator: "fetch", frame: "main", group: "G6" },
  {
    step: 7,
    origin: "O1",
    path: "/api/custom/48",
    initiator: "xmlhttprequest",
    frame: "main",
    group: "G6",
  },
  {
    step: 8,
    origin: "O1",
    path: "/api/web/users/3?debug=URL_MARKER",
    initiator: "fetch",
    frame: "main",
    group: "G1",
  },
  {
    step: 9,
    origin: "O1",
    path: "/assets/theme.css",
    initiator: "fetch",
    frame: "main",
    group: null,
  },
  {
    step: 10,
    origin: "O1",
    path: "/api/reports/iframe-only",
    initiator: "fetch",
    frame: "child",
    group: null,
  },
] as const;

export const groupsB = {
  G1: { label: "Web O1", count: 2 },
  G2: { label: "Web O2", count: 1 },
  G3: { label: "Management O1", count: 1 },
  G4: { label: "Web v1 O1", count: 1 },
  G5: { label: "Web v2 O1", count: 1 },
  G6: { label: "Candidate O1", count: 2 },
} as const;
