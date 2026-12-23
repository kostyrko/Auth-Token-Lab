export type View =
  | "Tokens"
  | "Site"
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
};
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
