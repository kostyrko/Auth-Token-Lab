import type { Origins, Step, Variant } from "./scenarios.ts";

function element<T extends HTMLElement = HTMLElement>(id: string) {
  const node = document.getElementById(id);
  if (!node) throw new Error("Missing fixture element");
  return node as T;
}

function requestXhr(url: string) {
  return new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", url);
    xhr.onload = () => (xhr.status === 200 && xhr.responseText === "ok" ? resolve() : reject());
    xhr.onerror = xhr.onabort = () => reject();
    xhr.send();
  });
}

async function execute(step: Step, origins: Origins) {
  const url = origins[step.origin] + step.path;
  if (step.via === "xhr") return requestXhr(url);
  if (step.via === "img") {
    const image = new Image();
    image.src = url;
    await image.decode();
    return;
  }

  let source = window;
  if (step.via === "iframe") {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "Fixture B child";
    document.body.append(frame);
    // Keep the frame alive so the test can inspect its own performance timeline.
    source = frame.contentWindow as typeof window;
  }
  const response = await source.fetch(url, { credentials: "omit" });
  if (!response.ok || !(await response.text())) throw new Error("Fixture request failed");
}

export async function run(variant: Variant, steps: Step[], origins: Origins) {
  const status = element("status");
  const count = element("count");
  const timings = element("timings");
  const log = element("steps");
  const arm = element<HTMLButtonElement>("arm");
  const name = variant.toUpperCase();
  let completed = 0;

  function report(state: string, label: string) {
    status.dataset.state = state;
    status.textContent = label;
    timings.textContent = String(performance.getEntriesByType("resource").length);
  }

  async function complete(step: Step) {
    await execute(step, origins);
    completed++;
    count.textContent = String(completed);
    if (variant === "limit") {
      const progress = log.firstElementChild ?? log.appendChild(document.createElement("li"));
      progress.textContent = `${completed} of ${steps.length} fetches completed`;
    } else {
      const row = document.createElement("li");
      row.textContent = `${name}${completed} · ${step.via}`;
      log.append(row);
    }
  }

  function fail() {
    report("failed", `Failed at step ${completed + 1}`);
  }

  // Keep the fixture bootstrap out of the measured resource list.
  performance.clearResourceTimings();
  if (variant === "limit") performance.setResourceTimingBufferSize(600);
  try {
    const lateStep = variant === "a" ? steps.pop() : undefined;
    for (const step of steps) await complete(step);
    if (variant === "cleared") performance.clearResourceTimings();
    report("ready", lateStep ? "Ready after A5" : "Ready");
    if (!lateStep) return;

    arm.disabled = false;
    const advance = () => window.dispatchEvent(new Event("atl:advance"));
    let timer: number | undefined;
    arm.addEventListener("click", () => {
      arm.disabled = true;
      report("scheduled", "A6 scheduled");
      timer = window.setTimeout(advance, Number(arm.dataset.delay) * 1000);
    });
    window.addEventListener("pagehide", () => {
      if (timer === undefined) return;
      window.clearTimeout(timer);
      timer = undefined;
      // The document may be restored from the back/forward cache.
      arm.disabled = false;
      report("ready", "Ready after A5");
    });
    window.addEventListener(
      "atl:advance",
      async () => {
        window.clearTimeout(timer);
        timer = undefined;
        arm.disabled = true;
        try {
          await complete(lateStep);
          report("advanced", "Ready after A6");
        } catch {
          fail();
        }
      },
      { once: true },
    );
  } catch {
    fail();
  }
}
