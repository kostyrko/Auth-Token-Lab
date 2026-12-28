export type View =
  | "Tokens"
  | "Site"
  | "Checks"
  | "Inspect"
  | "Storage"
  | "Simulator"
  | "History"
  | "Export"
  | "Compare"
  | "Inject"
  | "Generate tests"
  | "Settings";
export type Service = {
  id: string;
  name: string;
  count: number;
  source: "Detected" | "Manual" | "Demo";
  confidence?: string;
  /** Most recent request in milliseconds since the epoch. Detected APIs only. */
  last?: number;
  /** The tester chose this name. */
  renamed?: boolean;
  /** Matches a captured API to a detected one. Detected APIs only. */
  key?: string;
  /** Host and start of the path, without IDs. Shown in this view only, never exported. */
  address?: string;
};
/** The API the tester is working on. Kept across views. Never exported. */
export type SelectedApi = { name: string; id?: string; key?: string };
export type Dates = { iat?: number; nbf?: number; exp?: number };
export type SimulationSeed = Dates & { targets: number[]; tokenId?: string; example?: boolean };
export type Summary = Dates & {
  id: string;
  kind: string;
  services: string[];
  status: string;
  ttl?: number;
};
export type Meta = {
  epoch: string;
  services: Service[];
  summaries: Summary[];
  cookiePresent: boolean;
  cookieExpiry?: number;
};
export type DemoChange = { tokenId?: string; exp?: number; kind?: string; cookiePresent?: boolean };
export interface UI {
  demo: boolean;
  switchMode?: () => void;
  services: Service[];
  selected: string | null;
  epoch: string;
  revision: number;
  alertLead: number;
  finalLead?: number;
  api?: SelectedApi | null;
  selectApi?: (api: SelectedApi | null) => void;
  expectedTtl: number | null;
  notify: (message: string) => void;
  go: (view: View) => void;
  refresh: () => void;
  changed: () => void;
  simulate: (seed: SimulationSeed) => void;
  checkContext: () => Promise<boolean>;
  assignmentBlock?: () => string;
  meta: () => Meta;
  applyDemo: (change: DemoChange) => void;
  audit: (code: string, source?: string, attempt?: number) => boolean;
  room: (n: number) => boolean;
  copy: (text: string) => Promise<void>;
}
export type Panel = {
  historyImpact?: () => string[];
  render: (root: HTMLElement, ui: UI) => void;
  leave?: () => void;
  clear: () => void;
  tick?: () => void;
};
/** The API chosen in another view, matched by its detected group rather than its label. */
export function preferredApi(ui: UI, services: Service[]) {
  const wanted = ui.api;
  if (!wanted) return;
  return services.find(
    (service) => service.id === wanted.id || (!!wanted.key && service.key === wanted.key),
  );
}
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
export function btn(label: string, action: () => void, cls = "") {
  const node = el("button", label, cls);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}
