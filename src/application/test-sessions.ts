import { type Accepted, EphemeralValues } from "../platform/browser/ephemeral-values";

export type Session = { id: string; services: string[]; source: "Manual" | "Demo" };
export type Assignment = Accepted | { error: "SELECT_SERVICE" | "ALREADY_ASSIGNED" };

export class TestSessions {
  #values = new EphemeralValues();
  #sessions = new Map<string, Session>();

  list(): Session[] {
    return Array.from(this.#sessions.values(), (item) => ({
      ...item,
      services: [...item.services],
    }));
  }

  create(raw: string, services: string[]): Assignment {
    const unique = [...new Set(services)];
    if (!unique.length) return { error: "SELECT_SERVICE" };
    if (this.list().some((item) => item.services.some((id) => unique.includes(id)))) {
      return { error: "ALREADY_ASSIGNED" };
    }
    const result = this.#values.put(raw);
    if ("error" in result) return result;
    this.#sessions.set(result.id, { id: result.id, services: unique, source: "Manual" });
    return result;
  }

  prune(allowedIds: string[]) {
    for (const [id, session] of this.#sessions) {
      session.services = session.services.filter((service) => allowedIds.includes(service));
      if (!session.services.length) {
        this.#values.drop(id);
        this.#sessions.delete(id);
      }
    }
  }

  clear() {
    this.#sessions.clear();
    this.#values.clear();
  }
}
