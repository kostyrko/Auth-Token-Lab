import { createGate, type Target } from "./gate";
import {
  type CheckRequest,
  isCheckRequest,
  isReading,
  type Reading,
  type RequestKey,
  readResources,
} from "./read";

async function execute(target: Target, key: RequestKey) {
  const frames = await chrome.scripting.executeScript({
    target: { tabId: target.tabId, documentIds: [target.documentId] },
    world: "ISOLATED",
    func: readResources,
    args: [key],
  });
  const frame = frames[0];
  if (frames.length !== 1 || frame?.frameId !== 0 || frame.documentId !== target.documentId)
    throw new Error("Missing frame");
  return frame.result;
}
export function createDiscovery(
  onLoss: () => void,
  source?: Target,
  withOrigins: () => boolean = () => false,
) {
  const gate = createGate(onLoss, undefined, source);
  const unwatch = gate.watch();
  const key = {
    session: crypto.randomUUID(),
    opened: performance.timeOrigin + performance.now(),
    workspace: !!source,
  };
  // Only accept evidence for groups and starts previously verified by the gate.
  let epoch = "";
  let visible = new Set<string>();
  const active = new Set<string>();
  async function read(check?: CheckRequest) {
    let request: CheckRequest | undefined;
    const outcome = await gate.read(async (target, attempt) => {
      if (check !== undefined) {
        if (!isCheckRequest(check)) throw new Error("Invalid observation");
        request = { id: check.id, action: check.action };
      }
      const input: RequestKey = { ...key, attempt };
      if (withOrigins()) input.origins = true;
      if (
        request &&
        visible.has(request.id) &&
        (request.action === "start" || active.has(request.id))
      )
        input.check = request;
      const result = await execute(target, input);
      if (!isReading(result, input.check, input.origins)) throw new Error("Invalid snapshot");
      if (request && !input.check) {
        const lost: Reading = {
          ...result,
          check: { state: "lost", count: 0, statuses: [], limited: true },
        };
        return lost;
      }
      if (request && result.check?.state !== "lost" && result.epoch !== epoch)
        throw new Error("Observation changed");
      return result;
    });
    if (!outcome) return;
    if (!outcome.ok) {
      active.clear();
      visible.clear();
      return outcome;
    }
    const reading = outcome.value;
    if (reading.epoch !== epoch) active.clear();
    epoch = reading.epoch;
    visible = new Set(reading.groups.map((group) => group.id));
    for (const id of active) if (!visible.has(id)) active.delete(id);
    if (request) {
      active.delete(request.id);
      if (reading.check?.state === "started") {
        const oldest = active.values().next().value;
        if (active.size >= 2 && oldest) active.delete(oldest);
        active.add(request.id);
      }
    }
    return outcome;
  }
  return {
    target: gate.target,
    verify: gate.verify,
    pause() {
      active.clear();
      gate.pause();
    },
    resume: gate.resume,
    read,
    dispose() {
      active.clear();
      visible.clear();
      unwatch();
      const last = gate.stop();
      if (last)
        void execute(last.target, { ...key, attempt: last.attempt, stop: true }).catch(() => {});
    },
  };
}
