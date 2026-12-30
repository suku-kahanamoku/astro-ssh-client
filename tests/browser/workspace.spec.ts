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
  await expect(page.locator(".agent-progress summary")).toContainText("1/3");
  await page.locator(".agent-progress summary").click();
  await expect(page.locator(".agent-progress ol")).toContainText(
    "Úprava komponent",
  );
  await expect(log).toContainText("Hotový výsledek");
  await expect(log).not.toContainText("Pracuji");
  console.log("Detail requests for 60 deltas", reads);
  expect(reads).toBeLessThanOrEqual(5);
});

test("Hlas čte jen nové odpovědi a rozhovor nechává chat i prompt beze změny", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    Object.assign(window, { spoken });
    Object.defineProperty(window, "speechSynthesis", {
      value: Object.assign(new EventTarget(), {
        getVoices: () => [
          { lang: "cs-CZ", name: "Test", localService: true, voiceURI: "test" },
        ],
        speak: (u: SpeechSynthesisUtterance) => {
          spoken.push(u.text);
          setTimeout(() => u.dispatchEvent(new Event("end")), 30);
        },
        cancel: () => {},
      }),
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class extends EventTarget {
        constructor(public text: string) {
          super();
        }
        set onend(f: EventListener) {
          this.addEventListener("end", f);
        }
      },
    });
    let calls = 0;
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const audio = new AudioContext(),
          tone = audio.createOscillator(),
          dest = audio.createMediaStreamDestination();
        tone.connect(dest);
        if (!calls++) {
          tone.start(audio.currentTime + 0.3);
          tone.stop(audio.currentTime + 1.5);
        }
        return dest.stream;
      },
    });
  });
  let bytes = 0,
    context = "",
    prompts = 0;
  page.on("request", (r) => {
    if (/\/(prompt|queue)$/.test(new URL(r.url()).pathname)) prompts++;
  });
  await page.route("**/api/workspace/listen", (route) => {
    bytes = Buffer.from(route.request().postDataJSON().pcm, "base64").length;
    return route.fulfill({ json: { text: "Hlasový dotaz" } });
  });
  await page.route("**/api/workspace/discuss", (route) => {
    context = route.request().postDataJSON().context;
    return route.fulfill({ json: { answer: "Samostatná odpověď." } });
  });
  await page.goto("/ai");
  await page.getByRole("link", { name: "Testovací chat" }).click();
  const last = page.locator('[data-message-id="turn79"]');
  await expect(last).toBeVisible();
  const spoken = () =>
    page.evaluate(() => (window as Window & { spoken?: string[] }).spoken);
  expect(await spoken()).toEqual([]);
  await last.getByRole("button", { name: "Přehrát", exact: true }).click();
  await expect.poll(spoken).toEqual(["Dokončeno 79"]);
  await page.getByRole("button", { name: "Možnosti relace" }).click();
  await page.getByRole("button", { name: "Hlas", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByText("Spustit rozhovor"),
  ).toHaveCount(0);
  await page.getByRole("dialog").getByText("Zavřít").click();
  await page.locator("#prompt").fill("Rozepsaný návrh");
  await page.getByRole("button", { name: "Spustit rozhovor" }).click();
  await expect
    .poll(spoken, { timeout: 10000 })
    .toEqual(["Dokončeno 79", "Samostatná odpověď."]);
  expect(bytes).toBeGreaterThan(6400);
  expect(context).toContain("Dokončeno 79");
  expect(context).not.toContain("Rozepsaný návrh");
  await expect(page.getByText("Poslouchám…", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ukončit rozhovor" }).click();
  await expect(page.locator("#prompt")).toHaveValue("Rozepsaný návrh");
  await expect(page.locator("#chat-log")).not.toContainText("Hlasový dotaz");
  await expect(page.locator("#chat-log")).not.toContainText(
    "Samostatná odpověď.",
  );
  expect(prompts).toBe(0);
  await page.reload();
  await expect(last).toBeVisible();
  expect(await spoken()).toEqual([]);
  const original = page.locator('[data-message-id="turn78"]');
  await original.getByRole("button", { name: "Přehrát stručně" }).click();
  await expect
    .poll(spoken)
    .toEqual([
      "Fotky jsem opravil, ale nasazení nevyšlo. Mám to zkusit znovu?",
    ]);
  await expect(original).toContainText("Všechny testy proběhly úspěšně");
  await page.route("**/api/workspace/listen", (route) =>
    route.fulfill({ json: { text: "Implementuj to." } }),
  );
  await page.route("**/api/workspace/discuss", (route) =>
    route.fulfill({ json: { answer: { prompt: "Přidej lupu do záhlaví." } } }),
  );
  await page.locator("#prompt").fill("Soukromý koncept");
  const task = page.waitForRequest((r) =>
    new URL(r.url()).pathname.endsWith("/prompt"),
  );
  await page.getByRole("button", { name: "Spustit rozhovor" }).click();
  expect((await task).postDataJSON().prompt).toBe("Přidej lupu do záhlaví.");
  await expect(
    page.getByRole("button", { name: "Spustit rozhovor" }),
  ).toBeVisible();
  await expect(page.locator("#prompt")).toHaveValue("Soukromý koncept");
  expect(prompts).toBe(1);
});

test("Jirka vytvoří a přehraje český zvuk lokálně", async ({ page }) => {
  const config = await page.request.get("/api/workspace/speech");
  expect(config.ok()).toBeTruthy();
  test.skip(!(await config.json()).enabled, "Chybí volitelný český model");
  await page.goto("/ai");
  await page.getByRole("link", { name: "Testovací chat" }).click();
  await page.getByRole("button", { name: "Možnosti relace" }).click();
  await page.getByRole("button", { name: "Hlas", exact: true }).click();
  await page.getByLabel("Český hlas").selectOption("ai");
  await page.getByRole("button", { name: "Zavřít", exact: true }).click();
  const last = page.locator('[data-message-id="turn79"]');
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      this.addEventListener(
        "ended",
        () => (document.body.dataset.speechPlayed = "yes"),
        { once: true },
      );
      return play.call(this);
    };
  });
  const response = page.waitForResponse(
    (r) => r.url().endsWith("/speech") && r.request().method() === "POST",
  );
  await last.getByRole("button", { name: "Přehrát", exact: true }).click();
  const result = await response;
  expect(result.status()).toBe(200);
  expect((await result.json()).audio).toMatch(/^data:audio\/wav;base64,UklGR/);
  await expect(page.locator("body")).toHaveAttribute(
    "data-speech-played",
    "yes",
  );
  await expect(
    last.getByRole("button", { name: "Přehrát", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("Poslední odpověď se přehraje i při blokaci audio elementu", async ({
  page,
}) => {
  test.skip(
    !(await (await page.request.get("/api/workspace/speech")).json()).enabled,
    "Chybí model",
  );
  await page.goto("/ai");
  await page.getByRole("link", { name: "Testovací chat" }).click();
  await page.evaluate(() => {
    HTMLMediaElement.prototype.play = () => Promise.reject(Error("blocked"));
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function () {
      this.addEventListener(
        "ended",
        () => (document.body.dataset.decoded = "yes"),
      );
      start.call(this);
    };
  });
  const response = page.waitForRequest(
    (r) => r.url().endsWith("/speech") && r.method() === "POST",
  );
  await page.getByRole("button", { name: "Možnosti relace" }).click();
  await page.getByRole("button", { name: "Přehrát poslední odpověď" }).click();
  expect((await response).postDataJSON().input).toMatch(
    /^(Hotový výsledek|Dokončeno 79)$/,
  );
  await expect(page.locator("body")).toHaveAttribute("data-decoded", "yes");
});

test("Detail relace ponechá zprávám prostor i na malém telefonu", async ({
  page,
}) => {
  await page.goto("/ai");
  await page.getByRole("link", { name: "Testovací chat" }).click();
  const log = page.locator("#chat-log");
  await expect(log).toContainText("Dokončeno 79");
  await expect(page.locator(".session-credits")).toHaveText("78 %");
  await expect(log.getByRole("button", { name: "Citovat" })).toHaveCount(0);
  await expect(
    log.getByRole("button", { name: "Použít znovu" }).first(),
  ).toBeAttached();
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 844],
    [1280, 720],
    [740, 360],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator(".workspace-header")).toBeHidden();
    const offset = await page
      .locator(".effort-setting svg")
      .evaluate((icon) => {
        const center = (el: Element) => {
          const rect = el.getBoundingClientRect();
          return rect.top + rect.height / 2;
        };
        return Math.abs(center(icon) - center(icon.parentElement!));
      });
    expect(offset).toBeLessThan(1);
    await expect(
      page.getByRole("link", { name: "Všechny AI relace" }),
    ).toBeInViewport();
    await expect(page.locator("#send-prompt")).toBeInViewport({ ratio: 1 });
    expect(await log.evaluate((el) => el.clientHeight)).toBeGreaterThan(
      height * (height < 400 ? 0.48 : 0.63),
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 360, height: 640 });
  const trigger = page.getByRole("button", { name: "Možnosti relace" });
  await trigger.click();
  const sheet = page.getByRole("dialog", { name: "Testovací chat" });
  await expect(sheet).toContainText("Žlutý projekt");
  await expect(sheet).toContainText("Zbývá 78 % z týdenního limitu účtu");
  await expect(sheet.getByText("Přehrát poslední odpověď")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await trigger.click();
  await sheet.getByRole("button", { name: "Nástroje" }).click();
  await expect(sheet).toBeHidden();
  await expect(page.locator("#developer-tools")).toBeVisible();
});

test("Motiv OLED, ikony a vložení textu na telefonu", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto("/ai");
  await page.getByRole("link", { name: "Testovací chat" }).click();
  await expect(page.locator(".session-title")).toHaveText("Testovací chat");
  await page.locator("#session-options").click();
  await page.getByRole("button", { name: "OLED" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-oled", "");
  await expect(page.locator("html")).toHaveCSS(
    "background-color",
    "rgb(0, 0, 0)",
  );
  await page.locator("#session-options").click();
  await page.getByRole("button", { name: "Tmavý" }).click();
  await expect(page.locator("html")).not.toHaveAttribute("data-oled", "");
  await page.getByRole("button", { name: "Světlý" }).click();
  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-mode",
    "light",
  );
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Diktovat česky", exact: true })
    .click({ trial: true });
  const choice = page.waitForEvent("filechooser");
  await page
    .getByRole("button", { name: "Vložit obsah textového souboru" })
    .click();
  await (
    await choice
  ).setFiles({
    name: "ukazka.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Ahoj světe"),
  });
  await expect(page.locator("#prompt")).toHaveValue("ukazka.txt\nAhoj světe");
  await expect(
    page.getByRole("button", { name: "Odeslat", exact: true }),
  ).toBeEnabled();
});

test("Vymazání promptu odstraní koncept nové i otevřené relace", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/ai");
  let posts = 0;
  page.on("request", (r) => {
    if (r.method() === "POST" && r.url().includes("/api/workspace/sessions"))
      posts++;
  });
  for (const id of ["first-prompt", "prompt"]) {
    if (id === "prompt")
      await page.getByRole("link", { name: "Testovací chat" }).click();
    const field = page.locator("#" + id);
    const clear = page.getByRole("button", { name: "Vymazat prompt" });
    await expect(field).toBeEnabled();
    await expect(page.locator(".workspace-voice-field #" + id)).toBeAttached();
    await expect(clear).toBeHidden();
    await field.fill("První řádek\nDruhý řádek");
    await expect(clear).toBeVisible();
    await page.reload();
    await expect(field).toHaveValue("První řádek\nDruhý řádek");
    await clear.click();
    await expect(field).toHaveValue("");
    await expect(field).toBeFocused();
    await expect(clear).toBeHidden();
    await expect(
      page.locator(id === "prompt" ? "#send-prompt" : "#start-session"),
    ).toBeDisabled();
    await page.reload();
    await expect(page.locator(".workspace-voice-field #" + id)).toBeAttached();
    await expect(field).toHaveValue("");
  }
  expect(posts).toBe(0);
});

test("Přejmenování ze souhrnu i detailu a návrat po smazání", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ai");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Přejmenovat relaci Testovací chat").click();
  const input = page.getByLabel("Název relace", { exact: true });
  await expect(input).toHaveValue("Testovací chat");
  await input.fill("   ");
  await expect(button("Uložit")).toBeDisabled();
  await input.fill("Plán projektu");
  await button("Uložit").click();
  await page.getByRole("link", { name: "Plán projektu" }).click();
  await expect(page.locator(".session-title")).toHaveText("Plán projektu");
  await button("Možnosti relace").click();
  await button("Přejmenovat relaci").click();
  await input.fill("Finální plán");
  await input.press("Enter");
  await expect(page.locator(".session-title")).toHaveText("Finální plán");
  await page.reload();
  await expect(page.locator(".session-title")).toHaveText("Finální plán");
  await button("Možnosti relace").click();
  await button("Smazat relaci").click();
  await button("Zrušit").click();
  await expect(page.locator(".session-title")).toHaveText("Finální plán");
  await button("Možnosti relace").click();
  await button("Smazat relaci").click();
  await button("Smazat").click();
  await expect(page).toHaveURL(/\/ai\/?$/);
  await expect(
    page.getByRole("link", { name: "Pokus 1", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Finální plán" })).toHaveCount(0);
});
