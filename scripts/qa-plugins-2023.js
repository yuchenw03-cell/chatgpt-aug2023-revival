async (page) => {
  const checks = [];
  const check = (cond, name) => {
    if (!cond) throw new Error("Assertion failed: " + name);
    checks.push(name);
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.getByRole("heading", { name: "ChatGPT PLUS" }).waitFor();

  // Switch to GPT-4 -> Plugins Beta
  await page.getByRole("button", { name: "GPT-4" }).click();
  await page.getByRole("menuitem", { name: /Plugins/ }).click();

  // Open Plugins picker dropdown -> Plugin store
  await page.locator(".plugins-picker").click();
  await page.getByRole("menuitem", { name: "Plugin store" }).click();
  await page.getByRole("heading", { name: "Plugin store" }).waitFor();
  check((await page.locator(".plugin-card").count()) >= 6, "Popular tab shows rich Summer 2023 plugins");
  await page.screenshot({ path: "output/playwright/aug2023-plugin-store.png" });

  // Switch to All tab and verify all 10 plugins appear
  await page.locator(".store-tabs button", { hasText: /^All$/ }).click();
  check((await page.locator(".plugin-card").count()) === 10, "All tab shows all 10 plugins");

  // Install Internet Research -> automatically opens DeepSeek API Key modal!
  const irCard = page.locator(".plugin-card", { hasText: "Internet Research" });
  await irCard.getByRole("button", { name: "Install" }).click();
  await page.getByRole("heading", { name: /DeepSeek Search API/ }).waitFor();
  await page.locator('input[type="password"]').fill("sk-test-deepseek-ui-8888");
  await page.locator('input[type="url"]').fill("http://127.0.0.1:3185");
  await page.getByRole("button", { name: "Test connection" }).click();
  await page.locator(".search-test-status.ok").waitFor({ timeout: 8000 });
  await page.screenshot({ path: "output/playwright/aug2023-search-key-modal.png" });
  await page.getByRole("button", { name: "Save & Enable" }).click();
  await page.locator(".key-status-pill.ready").waitFor({ timeout: 5000 });
  check(
    (await page.locator(".key-status-pill.ready").textContent())?.includes("8888"),
    "masked DeepSeek API key status badge shown on Internet Research card"
  );

  // Also install Symbolic Math and ScholarAI to show stacked 3-plugin picker
  await page.locator(".plugin-card", { hasText: "Symbolic Math" }).getByRole("button", { name: "Install" }).click();
  await page.locator(".plugin-card", { hasText: "ScholarAI (arXiv)" }).getByRole("button", { name: "Install" }).click();
  await page.getByRole("button", { name: "Close dialog" }).click();

  // Open Plugins picker dropdown showing 3/3 enabled icons
  await page.locator(".plugins-picker").click();
  await page.locator(".plugins-dropdown").waitFor();
  check(
    (await page.locator(".plugins-dropdown-meta").textContent())?.includes("3/3"),
    "plugins picker displays Enabled (3/3)"
  );
  await page.screenshot({ path: "output/playwright/aug2023-plugins-picker.png" });
  // Close dropdown by clicking picker again
  await page.locator(".click-away").click();

  // Send a query using Internet Research plugin & expand WorkPanel to see DeepSeek Search result cards
  await page.getByRole("textbox", { name: "Send a message" }).fill("Search DeepSeek Search API 2026");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByText("Used Internet Research").waitFor({ timeout: 15000 });
  await page.locator(".work-pill").first().click();
  await page.locator(".search-result-item").first().waitFor({ timeout: 5000 });
  check(
    (await page.locator(".search-result-item").count()) === 2,
    "expanded Internet Research work panel displays clickable DeepSeek search source cards"
  );
  await page.screenshot({ path: "output/playwright/aug2023-internet-research-work.png" });

  return { ok: true, checks };
}
