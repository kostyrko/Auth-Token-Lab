import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer, type Server, type ServerResponse } from "node:http";
import { transformWithOxc } from "vite";
import { type Entry, type Origins, scenarios, type Variant } from "./scenarios.ts";

// Inline the toolbar artwork so the fixture’s request counts stay unchanged.
const icon = readFileSync(new URL("../../public/icons/lab-32.png", import.meta.url), "base64");
const template = readFileSync(new URL("./page.html", import.meta.url), "utf8").replace(
  "{{labIcon}}",
  icon,
);
const source = readFileSync(new URL("./client.ts", import.meta.url), "utf8");
const variants = Object.keys(scenarios) as Variant[];

function send(response: ServerResponse, type: string, body: string) {
  response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` });
  response.end(body);
}

function respondToStep(response: ServerResponse, path: string) {
  switch (path) {
    case "/assets/logo.svg":
      return send(
        response,
        "image/svg+xml",
        '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><circle cx="6" cy="6" r="5"/></svg>',
      );
    case "/assets/theme.css":
      return send(response, "text/css", ":root { color-scheme: light dark; }");
    case "/api/web/start":
      response.writeHead(302, { Location: "/api/management/end" });
      return response.end();
    default:
      return send(response, "text/plain", "ok");
  }
}

export async function startFixtures(record: (entry: Entry) => void, delaySeconds = 15) {
  const { code } = await transformWithOxc(source, "client.ts");
  const servers: Server[] = [];
  const origins: Origins = { O1: "", O2: "", O3: "" };
  const routes = new Map<string, Entry[]>();
  const close = async () => {
    await Promise.all(servers.map((server) => server[Symbol.asyncDispose]()));
  };

  async function listen(id: keyof Origins) {
    const server = createServer((request, response) => {
      const path = request.url ?? "";
      response.setHeader("Cache-Control", "no-store");
      response.setHeader("X-Content-Type-Options", "nosniff");
      if (request.method !== "GET" || `http://${request.headers.host}` !== origins[id]) {
        response.writeHead(400).end();
        return;
      }

      if (id !== "O1") {
        if (request.headers.origin !== origins.O1) {
          response.writeHead(403).end();
          return;
        }
        response.setHeader("Access-Control-Allow-Origin", origins.O1);
      } else {
        const variant = variants.find((slug) => path === `/${slug}` || path === `/run/${slug}.js`);
        if (variant) {
          const { title, steps } = scenarios[variant];
          if (path === `/${variant}`) {
            response.setHeader(
              "Content-Security-Policy",
              `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ${origins.O2} ${origins.O3}; frame-src 'self'`,
            );
            const html = template
              .replaceAll("{{variant}}", variant)
              .replaceAll("{{title}}", title)
              .replaceAll("{{delay}}", String(delaySeconds))
              .replace(`href="/${variant}"`, `href="/${variant}" aria-current="page"`);
            return send(response, "text/html", html);
          }
          const args = [variant, steps, origins].map((value) => JSON.stringify(value)).join(",");
          return send(response, "text/javascript", `${code}\nrun(${args});`);
        }
        if (path === "/api/management/end") {
          record({ variant: "redirect", step: 2 });
          return send(response, "text/plain", "ok");
        }
      }

      const candidates = routes.get(id + path);
      // A and the two pilot pages deliberately share exact resource URLs.
      const entry =
        candidates?.length === 1
          ? candidates[0]
          : candidates?.find(
              ({ variant }) => request.headers.referer === `${origins.O1}/${variant}`,
            );
      if (!entry) {
        response.writeHead(404).end();
        return;
      }
      record(entry);
      return respondToStep(response, path);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    servers.push(server);
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing fixture port");
    origins[id] = `http://127.0.0.1:${address.port}`;
  }

  for (const variant of variants) {
    scenarios[variant].steps.forEach(({ origin, path }, index) => {
      const key = origin + path;
      const entries = routes.get(key) ?? [];
      entries.push({ variant, step: index + 1 });
      routes.set(key, entries);
    });
  }
  try {
    await listen("O1");
    await listen("O2");
    await listen("O3");
    return { origins, close };
  } catch (error) {
    await close();
    throw error;
  }
}
