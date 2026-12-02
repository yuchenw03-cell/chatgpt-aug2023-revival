async (page) => {
  const checks = [];
  const check = (cond, name) => {
    if (!cond) throw new Error("Assertion failed: " + name);
    checks.push(name);
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();
  await page.getByRole("heading", { name: "ChatGPT PLUS" }).waitFor();

  // 1. August 2023 dark home: GPT-4 Code Interpreter default + 2x2 prompt cards
  check(
    await page.getByRole("button", { name: "GPT-4" }).getAttribute("aria-pressed") === "true",
    "defaults to GPT-4 on new chat"
  );
  check(
    (await page.locator(".prompt-example-card").count()) === 4,
    "renders 2x2 August 2023 prompt examples"
  );
  await page.screenshot({ path: "output/playwright/aug2023-home-dark.png" });

  // 2. GPT-4 Model Menu
  await page.getByRole("button", { name: "GPT-4" }).click();
  await page.getByRole("menuitem", { name: /Code Interpreter/ }).waitFor();
  check((await page.locator(".menu-note").count()) === 0, "no extraneous menu-note in dropdown");
  await page.screenshot({ path: "output/playwright/aug2023-model-menu.png" });
  await page.getByRole("menuitem", { name: /Code Interpreter/ }).click();

  // 3. Light theme check (visible model-switch track)
  await page.getByRole("button", { name: /Revival User/ }).click();
  await page.getByRole("menuitem", { name: "Settings & Beta" }).click();
  await page.getByRole("combobox", { name: "Theme" }).selectOption("light");
  await page.getByRole("button", { name: "Close dialog" }).click();
  const trackBg = await page.locator(".model-switch").evaluate((el) => getComputedStyle(el).backgroundColor);
  check(trackBg === "rgb(236, 236, 241)", "light theme model-switch track is #ececf1 (" + trackBg + ")");
  await page.screenshot({ path: "output/playwright/aug2023-home-light.png" });

  // Switch back to dark
  await page.getByRole("button", { name: /Revival User/ }).click();
  await page.getByRole("menuitem", { name: "Settings & Beta" }).click();
  await page.getByRole("combobox", { name: "Theme" }).selectOption("dark");
  await page.getByRole("button", { name: "Close dialog" }).click();

  // 4. Custom Instructions modal
  await page.getByRole("button", { name: /Revival User/ }).click();
  await page.getByRole("menuitem", { name: "Custom instructions" }).click();
  await page.getByRole("heading", { name: "Custom instructions" }).waitFor();
  await page.screenshot({ path: "output/playwright/aug2023-custom-instructions.png" });
  await page.getByRole("button", { name: "Cancel" }).click();

  // 5. Keyboard Shortcuts modal via ? help button
  await page.getByRole("button", { name: "Help and shortcuts" }).click();
  await page.getByRole("menuitem", { name: "Keyboard shortcuts" }).click();
  await page.getByRole("heading", { name: "Keyboard shortcuts" }).waitFor();
  await page.screenshot({ path: "output/playwright/aug2023-shortcuts.png" });
  await page.getByRole("button", { name: "Close dialog" }).click();

  // 6. Code Interpreter upload + work panel + RESULT + feedback
  await page.locator('input[type="file"]').setInputFiles("tests/fixtures/input.csv");
  await page.locator(".attachments .file-card").waitFor();
  check(
    (await page.locator(".attachments .file-card-name").textContent())?.includes("input.csv"),
    "uploaded file card rendered in composer"
  );
  await page.getByRole("textbox", { name: "Send a message" }).fill("Analyze input.csv with Python");
  await page.getByRole("button", { name: "Send message" }).click();
  await page.getByText("Finished working").waitFor({ timeout: 15000 });
  check(
    await page.locator(".conversation-label").textContent().then((t) => t?.includes("Model: Code Interpreter")),
    "sticky conversation header shows Model: Code Interpreter"
  );
  await page.screenshot({ path: "output/playwright/aug2023-code-collapsed.png" });

  // Expand Show work & check RESULT header + Thumbs Up
  await page.locator(".work-pill").first().click();
  await page.locator(".work-result-label").waitFor();
  check(
    (await page.locator(".work-result-label").textContent()) === "RESULT",
    "expanded work panel displays RESULT header"
  );
  await page.getByRole("button", { name: "Good response" }).click();
  await page.screenshot({ path: "output/playwright/aug2023-code-expanded.png" });

  // 7. Regenerate -> verify < 2 / 2 > branch switcher + Today sidebar group
  await page.getByRole("button", { name: "Regenerate" }).click();
  await page.locator(".branch-nav").waitFor({ timeout: 15000 });
  check(
    (await page.locator(".branch-nav").textContent())?.includes("2 / 2"),
    "regenerate creates sibling branch 2 / 2"
  );
  await page.getByRole("button", { name: "Previous version" }).click();
  await page.locator(".branch-nav", { hasText: "1 / 2" }).waitFor({ timeout: 5000 });
  check(
    (await page.locator(".branch-nav").textContent())?.includes("1 / 2"),
    "branch navigation switches back to 1 / 2"
  );
  check(
    await page.locator(".history-label", { hasText: "Today" }).isVisible(),
    "sidebar groups chats under Today"
  );
  await page.screenshot({ path: "output/playwright/aug2023-branch-sidebar.png" });

  // 8. Mobile 390x844 check
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(150);
  check(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    "mobile viewport has no horizontal overflow"
  );
  await page.screenshot({ path: "output/playwright/aug2023-mobile-dark.png" });

  return { ok: true, checks };
}
