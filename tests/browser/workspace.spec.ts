import { expect, test } from "@playwright/test";
test.beforeEach(async ({ page, baseURL }) => {
  page.on("pageerror", (error) => console.error(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400)
      console.error(response.status(), response.url());
  });
  const response = await page.request.post("/api/login", {
    headers: { Origin: baseURL! },
    data: {
      method: "password",
      username: "workspace",
      password: "fixture-password",
    },
  });
  expect(response.status()).toBe(200);
});
test("Dashboard, pagination, search, project picker and mobile navigation", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".metric strong").nth(1)).toHaveText("105");
  await page.goto("/ai");
  await expect(page.locator("#session-list tbody tr")).toHaveCount(50);
  await page.getByRole("button", { name: "Další", exact: true }).click();
  await expect(page.locator("#session-list tbody tr").first()).toContainText(
    "Pokus 50",
  );
  await page.getByLabel("Hledat relace").fill("Testovaci");
  await expect(page.locator("#session-list tbody tr")).toHaveCount(1);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.getByLabel("Otevřít navigaci").click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: "Projekty" })
    .click();
  const rows = page.locator("#project-list tr[data-index]");
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeLessThan(81);
  await page.evaluate(() =>
    window.scrollTo({
      top: document.documentElement.scrollHeight,
      behavior: "instant",
    }),
  );
  await expect(rows.last()).toContainText("Žlutý projekt");
  await page.locator("#project-filter").fill("zlu");
  await page.getByRole("option", { name: "Žlutý projekt" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.locator(".project-change-count")).toContainText("1");
  const refreshed = page.waitForRequest((req) =>
    req.url().includes("/projects?refresh=1"),
  );
  const counts = page.waitForRequest((req) =>
    req.url().includes("/projects?changes=1"),
  );
  await page.getByRole("button", { name: "Obnovit", exact: true }).click();
  await refreshed;
  expect((await counts).url()).not.toContain("refresh=");
});
test("History, live deltas and final answer", async ({ page }) => {
  await page.goto("/ai");
  await page.getByRole("link", { name: "Testovací chat" }).click();
  const log = page.locator("#chat-log");
  await expect(log).toContainText("Dokončeno 79");
  await log.evaluate((el) => (el.scrollTop = 0));
  await expect(log.locator('[data-message-id="u60"]')).toBeVisible();
  await page.getByRole("button", { name: "Načíst starší zprávy" }).click();
  await expect
    .poll(() => log.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(300);
  await expect(log.locator('[data-message-id="u60"]')).toBeInViewport();
  expect(await log.locator("article").count()).toBeLessThan(40);
  await page.locator("#jump-latest").click();
  await expect(log.locator('[data-message-id="turn79"]')).toBeInViewport();
  await page.locator("#prompt").fill("Změř přenos");
  let reads = 0;
  page.on("request", (r) => {
    if (
      r.method() === "GET" &&
      r.url().includes("/sessions/") &&
      r.url().includes("limit=")
    )
      reads++;
  });
  await page.locator("#send-prompt").click();
  await expect(log).toContainText("Pracuji!!!");
  await expect(log).toContainText("Hotový výsledek");
  await expect(log).not.toContainText("Pracuji");
  console.log("Detail requests for 60 deltas", reads);
  expect(reads).toBeLessThanOrEqual(5);
});
