import { isTime } from "../domain/time";
import type { TokenFacts } from "../domain/token-summary";
import {
  type Accepted,
  type CopyFormat,
  EphemeralValues,
} from "../platform/browser/ephemeral-values";

export type Session = { id: string; services: string[]; source: "Manual" | "Demo" };
export type Assignment = Accepted | { error: "SELECT_SERVICE" | "UNKNOWN_SESSION" };

export class TestSessions {
  #values = new EphemeralValues();
  #sessions = new Map<string, Session>();
  #facts = new Map<string, TokenFacts>();
  #addedAt = new Map<string, number>();

  addedAt(id: string) {
    return this.#addedAt.get(id);
  }

  seedDemo(now: number) {
    if (this.#sessions.size) return;
    const issued = Math.max(0, Math.floor(now) - 696);
    this.createDemoSample(["web", "management"], issued);
    this.createDemoSample(["reports"], issued, 900);
  }

  get nextDemoSample() {
    const id = this.#values.nextId;
    return { id, value: `TEST_${id}` };
  }

  createDemoSample(services: string[], now: number, ttl = 1800): Assignment {
    const saved = this.create(this.nextDemoSample.value, services, "Demo");
    if ("error" in saved) return saved;
    const issued = Math.floor(now);
    this.#facts.set(saved.id, {
      kind: "Demo",
      parseStatus: "FIXTURE",
      dates: { iat: issued, nbf: issued, exp: issued + ttl },
    });
    return saved;
  }

  updateDemo(id: string, kind?: string, exp?: number) {
    if (this.#sessions.get(id)?.source !== "Demo") return;
    if (kind !== undefined && kind !== "Demo" && kind !== "Malformed") return;
    if (exp !== undefined && !isTime(exp)) return;
    const facts = this.describe(id);
    if (kind !== undefined) {
      facts.kind = kind;
      facts.parseStatus = kind === "Malformed" ? "BAD_PAYLOAD" : "FIXTURE";
    }
    if (exp !== undefined) facts.dates.exp = exp;
    this.#facts.set(id, facts);
  }

  describe(id: string): TokenFacts {
    const facts = this.#facts.get(id);
    if (!facts) throw new Error("Missing session");
    return { ...facts, dates: { ...facts.dates } };
  }

  revealForView(id: string) {
    if (!this.#sessions.has(id)) return;
    return this.#values.revealForView(id);
  }

  copyAs(id: string, format: CopyFormat, write: (text: string) => Promise<void>) {
    return this.#values.copyAs(id, format, write);
  }

  list(): Session[] {
    return Array.from(this.#sessions.values(), (item) => ({
      ...item,
      services: [...item.services],
    }));
  }

  create(raw: string, services: string[], source: Session["source"] = "Manual"): Assignment {
    if (!services.length) return { error: "SELECT_SERVICE" };
    const result = this.#values.put(raw);
    if ("error" in result) return result;
    this.#facts.set(result.id, this.#values.describe(result.id));
    this.#addedAt.set(result.id, Date.now());
    this.#sessions.set(result.id, { id: result.id, services: [], source });
    return this.assign(result.id, services);
  }

  // Moves only the selected IDs, after validating the complete new session.
  assign(id: string, services: string[]): Assignment {
    const target = this.#sessions.get(id);
    if (!target) return { error: "UNKNOWN_SESSION" };
    if (!services.length) return { error: "SELECT_SERVICE" };
    for (const session of this.#sessions.values()) {
      if (session.id !== id) this.detach(session.id, services);
    }
    target.services = [...new Set([...target.services, ...services])];
    return { id };
  }

  detach(id: string, services: string[]) {
    const session = this.#sessions.get(id);
    if (!session) return;
    session.services = session.services.filter((service) => !services.includes(service));
    if (!session.services.length) {
      this.#values.drop(id);
      this.#facts.delete(id);
      this.#addedAt.delete(id);
      this.#sessions.delete(id);
    }
  }

  prune(allowedIds: string[]) {
    for (const { id, services } of this.#sessions.values()) {
      this.detach(
        id,
        services.filter((service) => !allowedIds.includes(service)),
      );
    }
  }

  clear() {
    this.#sessions.clear();
    this.#facts.clear();
    this.#addedAt.clear();
    this.#values.clear();
  }
}
