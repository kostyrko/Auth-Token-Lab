import { expect } from "@playwright/test";
import { test } from "./session";

test("session is in window at second 59", async ({ sessionPage }) => {
  expect(await sessionPage.observeAt(59)).toBe("IN_WINDOW");
});
