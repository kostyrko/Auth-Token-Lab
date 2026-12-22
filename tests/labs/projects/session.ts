import { test as base, type Page } from "@playwright/test";
import { clock } from "./clock";

class SessionPage {
  private readonly page: Page;
  constructor(page: Page) {
    this.page = page;
  }
  async observeAt(second: number) {
    await this.page.getByLabel("Elapsed seconds").fill(String(second));
    await this.page.getByRole("button", { name: "Check session" }).click();
    return this.page.getByRole("status").innerText();
  }
}

export const test = base.extend<{ sessionPage: SessionPage }>({
  sessionPage: async ({ page }, use) => {
    await page.setContent(clock);
    await use(new SessionPage(page));
  },
});
