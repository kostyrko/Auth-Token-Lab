import { expect, test } from "@playwright/test";
import { clock } from "./clock";

test("session expires at second 60", async ({ page }) => {
  await page.setContent(clock);
  await page.getByLabel("Elapsed seconds").fill("60");
  await page.getByRole("button", { name: "Check session" }).click();
  await expect(page.getByRole("status")).toHaveText("EXPIRED");
});
