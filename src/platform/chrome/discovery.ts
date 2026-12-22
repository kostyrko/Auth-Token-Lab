import { createGate, type Target } from "./gate";
import { isReading, type RequestKey, readResources } from "./read";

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
export function createDiscovery(onLoss: () => void) {
  const gate = createGate(onLoss);
  const unwatch = gate.watch();
  const session = crypto.randomUUID();
  const opened = performance.timeOrigin + performance.now();
  return {
    verify: gate.verify,
    pause: gate.pause,
    resume: gate.resume,
    read: () =>
      gate.read(async (target, attempt) => {
        const result = await execute(target, { session, opened, attempt });
        if (!isReading(result)) throw new Error("Invalid snapshot");
        return result;
      }),
    dispose() {
      unwatch();
      const last = gate.stop();
      if (last)
        void execute(last.target, { session, opened, attempt: last.attempt, stop: true }).catch(
          () => {},
        );
    },
  };
}
