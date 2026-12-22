import { describe, expect, it } from "vitest";
import { type AccessClaims, describeAccess, describeToken } from "../../src/domain/token-summary";

function part(input: unknown) {
  return Buffer.from(JSON.stringify(input)).toString("base64url");
}

function sample(payload: unknown, header: unknown = {}) {
  return `${part(header)}.${part(payload)}.TEST`;
}

const empty: AccessClaims = {
  alg: null,
  typ: null,
  issuer: null,
  audiences: [],
  scopes: [],
  roles: [],
  permissions: [],
  realmRoles: [],
  resources: [],
  omitted: false,
};

describe("explicit, unverified test-sample access view", () => {
  it("only projects declared access labels and origins, with stable order and no duplicates", () => {
    const raw = sample(
      {
        iat: 0,
        nbf: 5,
        exp: 60,
        iss: "https://identity.example.test:8443/tenant/path?token=TEST_MARKER#subject",
        aud: [
          "web-api",
          "https://api.example.test/v1",
          "web-api",
          "https://api.example.test/x?token=TEST_MARKER",
        ],
        scope: " openid   profile billing:read ",
        scp: "billing:read products.write",
        roles: ["reader", "support", "reader"],
        permissions: ["orders:read", "orders:write"],
        realm_access: { roles: ["qa", "qa"], extra: "TEST_MARKER" },
        resource_access: {
          "web-api": { roles: ["admin", "viewer"], account: "TEST_MARKER" },
          reports: { roles: ["read"] },
        },
        sub: "TEST_MARKER",
        name: "TEST_MARKER",
        email: "TEST_MARKER@example.test",
        account: { password: "TEST_MARKER" },
        custom: ["TEST_MARKER"],
      },
      { alg: "RS256", typ: "at+jwt", kid: "TEST_MARKER", jku: "https://TEST_MARKER.example.test" },
    );
    const view = describeAccess(raw);
    expect(view).toEqual({
      alg: "RS256",
      typ: "at+jwt",
      issuer: "https://identity.example.test:8443",
      audiences: ["web-api", "https://api.example.test"],
      scopes: ["openid", "profile", "billing:read", "products.write"],
      roles: ["reader", "support"],
      permissions: ["orders:read", "orders:write"],
      realmRoles: ["qa"],
      resources: [
        { name: "web-api", roles: ["admin", "viewer"] },
        { name: "reports", roles: ["read"] },
      ],
      omitted: false,
    });
    expect(JSON.stringify(view)).not.toContain("TEST_MARKER");
    expect(describeToken(raw)).toEqual({
      kind: "JWT",
      parseStatus: "UNVERIFIED",
      dates: { iat: 0, nbf: 5, exp: 60 },
    });
  });

  it("handles absent fields and scalar names without retaining a previous projection", () => {
    const raw = sample(
      { aud: "report-api", roles: "viewer", permissions: "reports:read", scope: "email" },
      { alg: "ES256", typ: "JWT" },
    );
    const first = describeAccess(raw);
    expect(first).toEqual({
      ...empty,
      alg: "ES256",
      typ: "JWT",
      audiences: ["report-api"],
      roles: ["viewer"],
      permissions: ["reports:read"],
      scopes: ["email"],
    });
    first?.roles.push("mutation");
    expect(describeAccess(raw)?.roles).toEqual(["viewer"]);
    expect(describeAccess(sample({ sub: "example" }))).toEqual(empty);
  });

  it("rejects malformed, oversized and unsupported inputs with no error payload", () => {
    for (const input of [
      "TEST_A",
      "a.b.c.d.e",
      "a.b.c",
      "a.e30.TEST",
      "_w.e30.TEST",
      "e30._w.TEST",
      "e30.e30.bad!",
      sample(null),
      sample([]),
      sample("text"),
      sample({}, []),
      sample({}, { enc: "unsupported" }),
      sample({}, { b64: false }),
      sample({}, { kid: "A".repeat(2048) }),
      sample({ extra: "A".repeat(12 * 1024) }),
      `e30.e30.${"A".repeat(16 * 1024)}`,
    ])
      expect(describeAccess(input)).toBeNull();
    // Reading a time-only claim does not depend on the optional access header.
    expect(describeToken("a.e30.TEST").kind).toBe("JWT");
  });

  it("omits wrong types and nested data without flattening or coercing them", () => {
    const raw = sample(
      {
        iss: 42,
        aud: [false, null, { name: "other" }],
        scope: ["read"],
        scp: { value: "write" },
        roles: [["nested"], false, { role: "admin" }],
        permissions: { admin: true },
        realm_access: [],
        resource_access: {
          other: null,
          web: { roles: [null, 1] },
          constructor: { roles: ["read"] },
        },
      },
      { alg: true, typ: "<img src=x>" },
    );
    expect(describeAccess(raw)).toEqual({ ...empty, omitted: true });
    const pollution = JSON.parse(
      '{"__proto__":{"roles":["admin"]},"resource_access":{"__proto__":{"roles":["admin"]}}}',
    );
    expect(describeAccess(sample(pollution))).toEqual({ ...empty, omitted: true });
    expect(describeAccess(sample({}))).toEqual(empty);
  });

  it("omits account identifiers, credentials, markup and untrusted resource names", () => {
    const values = [
      "owner@example.test",
      "QA User",
      "api_key:another",
      "secret-value",
      "ghp_example",
      "sk-live-key",
      "sub:alice",
      "user_123",
      "tenant:123456",
      "eyJabc.e30.test",
      "a".repeat(32),
      "read?token=secret",
      "role\nadmin",
      "<img src=x>",
    ];
    const raw = sample(
      {
        scope: "Bearer short",
        scp: "read\nwrite",
        roles: values,
        aud: values,
        permissions: [...values, "view"],
        realm_access: { roles: ["review", "token_marker"] },
        resource_access: {
          "admin@example.test": { roles: ["all"] },
          reports: { roles: ["read", "private-label"] },
        },
      },
      { alg: "not-an-algorithm", typ: "JWT?id=1" },
    );
    expect(describeAccess(raw)).toEqual({
      ...empty,
      permissions: ["view"],
      realmRoles: ["review"],
      resources: [{ name: "reports", roles: ["read"] }],
      omitted: true,
    });
  });

  it("never exposes issuer or audience credentials and rejects unsupported origins", () => {
    for (const url of [
      "https://alice:pass@example.test/private",
      "https://alice@example.test",
      "javascript:alert(1)",
      "https://%61lice.example.test/path",
      "https://example.test\\@other.test",
      "https://example.test:99999",
      "https://secret-name.example.test",
      "https:///missing-host",
    ]) {
      expect(describeAccess(sample({ iss: url, aud: url }))).toEqual({ ...empty, omitted: true });
    }
  });

  it("bounds each list, each identifier and the number of resource names", () => {
    const roles = Array.from({ length: 25 }, (_, i) => `role-${i}`);
    const access = Object.fromEntries(
      Array.from({ length: 10 }, (_, i) => [`resource-${i}`, { roles }]),
    );
    const view = describeAccess(
      sample({
        roles,
        scp: roles.join(" "),
        permissions: [`${"read-".repeat(13)}all`, "valid"],
        resource_access: access,
      }),
    );
    expect(view?.roles).toEqual(roles.slice(0, 16));
    expect(view?.scopes).toEqual(roles.slice(0, 16));
    expect(view?.permissions).toEqual(["valid"]);
    expect(view?.resources).toHaveLength(6);
    expect(view?.resources[5]).toEqual({ name: "resource-5", roles: roles.slice(0, 8) });
    expect(view?.omitted).toBe(true);
    expect(describeAccess(sample({ scope: "read ".repeat(210) }))).toEqual({
      ...empty,
      omitted: true,
    });
  });
});
