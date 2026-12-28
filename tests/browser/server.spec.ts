import { expect, test } from "@playwright/test";

test("Server navigation, resource tables, login audit and mobile layout", async ({
  page,
  baseURL,
}) => {
  for (const path of ["server", "server/logins"]) {
    const response = await page.request.get("/api/workspace/" + path);
    expect(response.status()).toBe(401);
  }
  for (const password of ["incorrect", "fixture-password"]) {
    const result = await page.request.post("/api/login", {
      headers: { Origin: baseURL! },
      data: { method: "password", username: "workspace", password },
    });
    expect(result.status()).toBe(password === "incorrect" ? 401 : 200);
  }
  await page.goto("/projects");
  await page.locator('.workspace-nav a[href="/projects"] + a').click();
  await expect(page).toHaveURL("/server");
  const usage = page.getByRole("table", { name: "Vytížení serveru" });
  await expect(usage).toContainText("MB");
  await expect(usage).toContainText("%");
  await page.getByRole("button", { name: "RAM", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "RAM", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const logins = page.getByRole("table", { name: "Historie přihlášení" });
  await expect(logins).toContainText("workspace");
  await expect(
    logins.locator("tbody tr").first().locator("td").nth(3),
  ).toHaveText("2");
  await page.getByLabel("Filtrovat přihlášení").selectOption("ssh");
  await expect(page.getByText("Žádné odpovídající záznamy.")).toBeVisible();
  await page.getByLabel("Filtrovat přihlášení").selectOption("web");
  await expect(logins).toBeVisible();
  await page.setViewportSize({ width: 360, height: 740 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.getByLabel("Otevřít navigaci").click();
  await expect(
    page.getByRole("dialog").getByRole("link", { name: "Server" }),
  ).toHaveAttribute("aria-current", "page");
});
