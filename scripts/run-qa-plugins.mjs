import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const PWCLI = path.join(
  process.env.HOME || "",
  ".agents/skills/playwright/scripts/playwright_cli.sh"
);

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: "inherit", ...opts });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(" ")} exited with ${code}`));
    });
  });
}

const dataDir = await mkdtemp(path.join(tmpdir(), "revival-plugins-qa-"));
const fixture = spawn(
  process.execPath,
  ["--import", "tsx", "tests/fixture-provider.ts"],
  { stdio: "pipe" }
);
const appServer = spawn(
  process.execPath,
  ["--import", "tsx", "server/index.ts"],
  {
    env: {
      ...process.env,
      NODE_ENV: "production",
      OPENAI_API_KEY: "TEST_FIXTURE_ONLY",
      OPENAI_BASE_URL: "http://127.0.0.1:3185/v1",
      PORT: "3196",
      HOST: "127.0.0.1",
      APP_ORIGIN: "http://127.0.0.1:3196",
      DATA_DIR: dataDir,
      ACCESS_TOKEN: "",
      CODE_EXECUTOR: "openai",
    },
    stdio: "pipe",
  }
);

try {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch("http://127.0.0.1:3196/api/bootstrap");
      if (r.ok) break;
    } catch {}
    await delay(150);
    if (i === 79) throw new Error("App server on 3196 did not start");
  }
  const session = "pluginsqa2023";
  await run(PWCLI, ["-s=" + session, "open", "http://127.0.0.1:3196"]);
  try {
    await run(PWCLI, [
      "-s=" + session,
      "run-code",
      "--filename",
      "scripts/qa-plugins-2023.js",
    ]);
  } finally {
    await run(PWCLI, ["-s=" + session, "close"]).catch(() => {});
  }
} finally {
  appServer.kill("SIGTERM");
  fixture.kill("SIGTERM");
  await delay(200);
  await rm(dataDir, { recursive: true, force: true });
}
