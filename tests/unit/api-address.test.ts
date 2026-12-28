import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { apiAddress, apiLabel } from "../../src/domain/api-address";
import { readResources } from "../../src/platform/chrome/read";

const addresses: [address: string, shown: string][] = [
  ["/orders", "/orders"],
  ["/orders/8841/items?email=QUERY#part", "/orders"],
  ["/api/v2/Sales-Orders/7", "/api/v2/sales-orders"],
  ["/gateway/billing/invoices", "/gateway/billing"],
  ["/api/v3", "/api/v3"],
  ["/api/8841", "/api"],
  ["/4411/reports/9", "/{id}/reports"],
  ["/4411", "/{id}"],
  ["/anna@example.test/files", "/{id}/files"],
  ["/anna%40example.test/files", "/{id}/files"],
  ["/4f0c2a1e-77aa-4b7b-9d55-0c1f2e3d4a5b", "/{id}"],
  [`/${"q".repeat(25)}/files`, "/{id}/files"],
  ["/oauth2/token", "/oauth2"],
  ["/graphql", "/graphql"],
  ["/1/2/3/4/5/6/name", "/{id}"],
  ["/", ""],
];

afterEach(() => {
  Reflect.deleteProperty(globalThis, "__atlIndex");
  vi.unstubAllGlobals();
});

// The page scan and the worker can't share code. This keeps their two copies in step.
it.each(addresses)("shows %s as %s in the scan and in the token reader", (address, shown) => {
  const url = `https://qa.example.test${address}`;
  vi.stubGlobal("window", { setTimeout: () => 1, clearTimeout: () => {} });
  vi.stubGlobal("performance", {
    getEntriesByType: () => [{ name: url, startTime: 1, initiatorType: "fetch" }],
    timeOrigin: 1000,
    now: () => 2,
  });
  const scanned = readResources({ session: "a", opened: 1, attempt: 1 })?.groups[0];
  const source = readFileSync("public/capture.js", "utf8");
  const start = source.indexOf("function addressPath");
  const end = source.indexOf("function findApi");
  const assets = /const assetPath =\s*(.*?);/s.exec(source)?.[1];
  const read = runInNewContext(
    `const assetPath = ${assets};\n${source.slice(start, end)}\nidentify`,
    { URL },
  );
  expect(scanned).toMatchObject({ rule: "Candidate", path: shown });
  expect(read(url)).toMatchObject({ rule: "Candidate", path: shown });
});

it("names known services, shows other addresses and tells twins apart", () => {
  const api = (origin: string, rule: "Web" | "Candidate", path: string, ordinal: number) => ({
    origin,
    rule,
    version: "",
    path,
    ordinal,
  });
  const orders = api("https://a.test:8443", "Candidate", "/orders", 1);
  const plain = api("http://a.test:8443", "Candidate", "/orders", 2);
  const web = api("https://a.test:8443", "Web", "/api/web", 3);
  const other = api("https://b.test", "Web", "/api/web", 4);
  expect(apiLabel(orders, [orders, web])).toBe("a.test:8443/orders");
  expect(apiLabel(orders, [orders, plain])).toBe("https://a.test:8443/orders");
  expect(apiLabel(plain, [orders, plain])).toBe("http://a.test:8443/orders");
  expect(apiLabel(web, [orders, web])).toBe("Web API");
  expect(apiLabel(web, [web, other])).toBe("Web API #3");
  expect(apiAddress(other, [web, other])).toBe("b.test/api/web");
});
