import { alertActive } from "./time";

export function remainingText(remaining: number | null) {
  if (remaining === null) return "Expiry unknown";
  if (remaining <= 0) return "Expired";
  if (remaining < 1) return "<1 s left";
  // Keep the 5m 0s display in sync with the exact 300-second threshold.
  const whole = Math.ceil(remaining);
  const days = Math.floor(whole / 86_400);
  const hours = Math.floor((whole % 86_400) / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const seconds = whole % 60;
  const parts = [days && `${days}d`, hours && `${hours}h`, minutes && `${minutes}m`, `${seconds}s`];
  return `${parts.filter(Boolean).join(" ")} left`;
}

// An initial warning is visible, but only a real threshold crossing emits an event.
export class TokenAlerts {
  #previous = new Map<string, number>();

  update(id: string, remaining: number | null, lead: number) {
    const previous = this.#previous.get(id);
    if (remaining === null) this.#previous.delete(id);
    else this.#previous.set(id, remaining);
    const warning = alertActive(remaining, lead);
    return { warning, crossed: warning && previous !== undefined && previous > lead };
  }

  prune(current: string[]) {
    for (const id of this.#previous.keys()) {
      if (!current.includes(id)) this.#previous.delete(id);
    }
  }

  clear() {
    this.#previous.clear();
  }
}

/** An early and a final warning. Crossing both at once is reported once, as final. */
export class ExpiryAlerts {
  #early = new TokenAlerts();
  #final = new TokenAlerts();

  update(id: string, remaining: number | null, lead: number, finalLead = 0) {
    const early = this.#early.update(id, remaining, lead);
    const final = this.#final.update(id, remaining, finalLead);
    const crossed: "early" | "final" | null = final.crossed
      ? "final"
      : early.crossed && !final.warning
        ? "early"
        : null;
    return { warning: early.warning || final.warning, crossed };
  }

  prune(current: string[]) {
    this.#early.prune(current);
    this.#final.prune(current);
  }

  clear() {
    this.#early.clear();
    this.#final.clear();
  }
}
