async (page) => {
  const checks = [];
  const check = (cond, name) => {
    if (!cond) throw new Error("Assertion failed: " + name);
    checks.push(name);
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.reload();

  // 1. 2023 Welcome splash screen
  await page.getByRole("heading", { name: "Welcome to ChatGPT" }).waitFor();
  await page.screenshot({ path: "output/playwright/aug2023-auth-welcome.png" });

  // 2. Sign up 2-step white Auth0 card
  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByRole("heading", { name: "Create your account" }).waitFor();
  await page.locator("#auth-email").fill("alex2023@revival.local");
  await page.getByRole("button", { name: "Continue", exact: true }).click();
  await page.locator("#auth-password").waitFor();
  await page.locator("#auth-name").fill("Alex Chen");
  await page.locator("#auth-password").fill("revival2023");
  await page.screenshot({ path: "output/playwright/aug2023-auth-signup.png" });
  await page.getByRole("button", { name: "Continue", exact: true }).click();

  // 3. Free Plan home (no PLUS badge, Upgrade to Plus NEW in sidebar, GPT-4 locked)
  await page.getByRole("button", { name: /Upgrade to Plus/ }).waitFor();
  check((await page.locator(".plus-badge").count()) === 0, "Free user homepage has no PLUS badge");
  check((await page.locator(".gpt4-lock-icon").count()) === 1, "GPT-4 button shows lock icon for Free user");
  await page.getByRole("button", { name: /GPT-4/ }).click();
  await page.getByRole("button", { name: "Upgrade to ChatGPT Plus" }).waitFor();
  await page.screenshot({ path: "output/playwright/aug2023-free-home.png" });

  // 4. Open 2-column "Your plan" modal ($0/mo vs $20/mo)
  await page.getByRole("button", { name: "Upgrade to ChatGPT Plus" }).click();
  await page.getByRole("heading", { name: "Your plan" }).waitFor();
  check(
    await page.getByText("USD $20/mo").isVisible(),
    "Your plan modal shows USD $20/mo for ChatGPT Plus"
  );
  await page.screenshot({ path: "output/playwright/aug2023-plan-modal.png" });

  // 5. Stripe-style simulated $20.00/mo Checkout
  await page.getByRole("button", { name: "Upgrade plan" }).click();
  await page.getByText("Subscribe to ChatGPT Plus").waitFor();
  check(
    await page.getByText("$20.00").first().isVisible(),
    "Simulated Stripe checkout shows $20.00"
  );
  await page.screenshot({ path: "output/playwright/aug2023-checkout.png" });

  // 6. Complete simulated subscription -> success receipt screen
  await page.getByRole("button", { name: "Subscribe" }).click();
  await page.getByRole("heading", { name: "Welcome to ChatGPT Plus!" }).waitFor({ timeout: 5000 });
  await page.screenshot({ path: "output/playwright/aug2023-checkout-success.png" });

  // 7. Enter app as Plus user -> PLUS badge unlocked, GPT-4 Code Interpreter ready
  await page.getByRole("button", { name: "Start using ChatGPT Plus" }).click();
  await page.locator(".plus-badge").waitFor();
  check((await page.locator(".gpt4-lock-icon").count()) === 0, "GPT-4 lock removed after Plus upgrade");
  check(
    (await page.locator(".account-button").textContent())?.includes("Alex Chen"),
    "sidebar displays logged-in user name Alex Chen"
  );
  await page.screenshot({ path: "output/playwright/aug2023-plus-unlocked.png" });

  // 8. Verify My plan shows simulated $20.00 invoice, then test Log out -> returns to Welcome
  await page.locator(".account-button").click();
  await page.getByRole("menuitem", { name: "My plan" }).click();
  await page.getByText("Simulated Billing History").waitFor();
  check(
    await page.locator(".invoice-row").first().textContent().then((t) => t?.includes("$20.00 USD")),
    "My plan displays $20.00 USD simulated receipt"
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.locator(".account-button").click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await page.getByRole("heading", { name: "Welcome to ChatGPT" }).waitFor();
  check(true, "Log out returns cleanly to 2023 Welcome screen");

  return { ok: true, checks };
}
