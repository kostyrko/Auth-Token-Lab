export const tokenLimit = 16 * 1024;
export type InputError =
  "EMPTY_TOKEN" | "TOKEN_TOO_LONG" | "INVALID_CHARACTERS" | "MULTIPLE_PREFIXES";
export type Accepted = { id: string } | { error: InputError };

function normalize(raw: string): { value: string } | { error: InputError } {
  if (raw.length > tokenLimit || new TextEncoder().encode(raw).length > tokenLimit) {
    return { error: "TOKEN_TOO_LONG" };
  }
  if (/[^ -~]/.test(raw)) return { error: "INVALID_CHARACTERS" };
  const trimmed = raw.trim();
  if (!trimmed || /^bearer$/i.test(trimmed)) return { error: "EMPTY_TOKEN" };
  const value = trimmed.replace(/^bearer +/i, "");
  if (/^bearer(?: |$)/i.test(value)) return { error: "MULTIPLE_PREFIXES" };
  if (value.includes(" ")) return { error: "INVALID_CHARACTERS" };
  return { value };
}

// Scoped to one popup. No raw value, fragment or digest is part of a public record.
export class EphemeralValues {
  #values = new Map<string, string>();
  #ordinal = 0;

  put(raw: string): Accepted {
    const item = normalize(raw);
    if ("error" in item) return item;
    const ordinal = ++this.#ordinal;
    const id = ordinal <= 26 ? String.fromCharCode(64 + ordinal) : `T${ordinal}`;
    this.#values.set(id, item.value);
    return { id };
  }

  drop(id: string) {
    this.#values.delete(id);
  }

  clear() {
    this.#values.clear();
  }
}
