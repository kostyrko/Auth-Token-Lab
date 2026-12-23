import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { breakToken, curlCommand } from "../../src/domain/curl";

const origin = "https://qa.example.test";
/** Let a real shell read the command, with curl replaced by a function that prints its input. */
const run = (command: string) =>
  execFileSync(
    "bash",
    ["-c", `curl() { for part in "$@"; do printf '%s\\n' "$part"; done; }\n${command}`],
    { encoding: "utf8", env: { TOKEN: "FROM_SHELL" } },
  )
    .trim()
    .split("\n");

describe("cURL command", () => {
  it("keeps the method and words of a path and hides IDs and the token in the template", () => {
    const path = "/api/v2/reports/8841/user/anna@example.test/4f0c2a1e-77aa-4b7b-9d55-0c1f2e3d4a5b";
    const command = curlCommand(origin, { method: "POST", path });
    expect(command).not.toMatch(/8841|anna|4f0c/);
    expect(run(command)).toEqual([
      "--globoff",
      "--request",
      "POST",
      `${origin}/api/v2/reports/{id}/user/{id}/{id}`,
      "--header",
      "Authorization: Bearer FROM_SHELL",
    ]);
  });

  it("repeats the exact request with a token, and a hostile path stays plain text", () => {
    const path = "/api/web/7/';touch$IFS$9pwned;'/$(id)/`id`";
    const command = curlCommand(origin, { method: "GET", path }, "TEST_'$TOKEN");
    expect(run(command)).toEqual([
      "--globoff",
      "--request",
      "GET",
      origin + path,
      "--header",
      "Authorization: Bearer TEST_'$TOKEN",
    ]);
    expect(run(curlCommand(origin, { method: "GET; id", path: "/" }))[2]).toBe("GET");
  });
});

it("breaks a token without touching its claims", () => {
  for (const token of ["aa.bb.Acc", "aa.bb.ccc", "aa.bb."]) {
    const broken = breakToken(token);
    expect(broken).not.toBe(token);
    expect(broken.split(".").slice(0, 2)).toEqual(["aa", "bb"]);
  }
  expect(breakToken("TEST_OPAQUE")).toHaveLength(11);
  expect(breakToken("TEST_OPAQUE")).not.toBe("TEST_OPAQUE");
});
