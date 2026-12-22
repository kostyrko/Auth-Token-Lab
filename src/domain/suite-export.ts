import { caseIds, catalog, layers, type Selected } from "./suite.ts";
import { playwrightDraft } from "./suite-template.ts";

export const formats = ["JSON", "Markdown", "AI prompt", "Playwright TypeScript"] as const;
export type Format = (typeof formats)[number];

function exact(value: unknown, keys: string[]): value is Record<string, unknown> {
  if (typeof value !== "object" || !value || Object.getPrototypeOf(value) !== Object.prototype)
    return false;
  return (
    Reflect.ownKeys(value).length === keys.length &&
    keys.every((key) => {
      const field = Object.getOwnPropertyDescriptor(value, key);
      return field?.enumerable === true && Object.hasOwn(field, "value");
    })
  );
}

function validCase(value: unknown): value is Selected {
  if (!exact(value, ["id", "layer", "expected", "source", "confirmed"])) return false;
  const { id, layer, expected, source, confirmed } = value;
  const key = caseIds.find((item) => item === id);
  if (
    !key ||
    typeof layer !== "string" ||
    !Object.hasOwn(layers, layer) ||
    typeof confirmed !== "boolean"
  )
    return false;
  if (expected === null) return source === "NONE" && !confirmed;
  if (typeof expected !== "string" || !catalog[key].options.includes(expected)) return false;
  return source === "USER" || (source === "FIXTURE" && expected === catalog[key].options[0]);
}

function project(input: unknown) {
  if (!exact(input, ["version", "revision", "cases"]) || input.version !== 1) return null;
  const { revision, cases } = input;
  if (!Number.isSafeInteger(revision) || typeof revision !== "number" || revision <= 0) return null;
  if (
    !Array.isArray(cases) ||
    Object.getPrototypeOf(cases) !== Array.prototype ||
    !cases.length ||
    cases.length > 16 ||
    Reflect.ownKeys(cases).length !== cases.length + 1
  )
    return null;
  const seen = new Set<string>();
  const rows = [];
  for (let index = 0; index < cases.length; index++) {
    const field = Object.getOwnPropertyDescriptor(cases, index);
    if (!field?.enumerable || !Object.hasOwn(field, "value")) return null;
    const item: unknown = field.value;
    if (!validCase(item) || seen.has(item.id)) return null;
    const { id, layer, expected, source, confirmed } = item;
    seen.add(id);
    rows.push({ id, layer, input: catalog[id].input, expected, source, confirmed });
  }
  return { version: 1, revision, cases: rows };
}

function review(data: NonNullable<ReturnType<typeof project>>, prompt: boolean) {
  const instructions = prompt
    ? [
        "Review project instructions, existing coverage, fixtures, clients and Page Objects.",
        "Reuse tests or propose the smallest change. Use only synthetic data.",
        "Keep browser mocks separate from server and E2E evidence. No test has run.",
        "Ask for missing requirements. Do not assert or run unconfirmed cases.",
      ]
    : ["# Auth Token Lab · Test plan", "Draft only. No tests have run."];
  const lines = data.cases.map((row, index) => {
    const item = catalog[row.id];
    const expected = row.confirmed
      ? `Expected ${row.expected} from ${row.source}.`
      : `Draft · ${row.expected ?? "No criterion"} · ${row.source}. Confirm first.`;
    return `${index + 1}. ${item.title} · ${row.layer}. ${item.action} ${expected} ${item.needs} ${layers[row.layer]}`;
  });
  return [...instructions, `Suite v1 · revision ${data.revision}`, "", ...lines].join("\n");
}

export function suiteArtifact(input: unknown, format: Format): string | null {
  const data = project(input);
  if (!data || !formats.includes(format)) return null;
  let text: string;
  switch (format) {
    case "JSON":
      text = JSON.stringify(data, null, 2);
      break;
    case "Markdown":
      text = review(data, false);
      break;
    case "AI prompt":
      text = review(data, true);
      break;
    case "Playwright TypeScript":
      text = playwrightDraft();
      break;
  }
  return new TextEncoder().encode(text).length <= 8192 ? text : null;
}
