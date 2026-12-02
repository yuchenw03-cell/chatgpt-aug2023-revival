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

const dataDir = await mkdtemp(path.join(tmpdir(), "revival-auth-qa-"));
const appServer = spawn(
  process.execPath,
  ["--import", "tsx", "server/index.ts"],
  {
    env: {
      ...process.env,
      NODE_ENV: "production",
      OPENAI_API_KEY: "",
      PORT: "3198",
      HOST: "127.0.0.1",
      APP_ORIGIN: "http://127.0.0.1:3198",
      DATA_DIR: dataDir,
      ACCESS_TOKEN: "",
    },
    stdio: "pipe",
  }
);

try {
  for (let i = 0; i < 80; i++) {
    try {
      const r = await fetch("http://127.0.0.1:3198/api/bootstrap");
      if (r.ok) break;
    } catch {}
    await delay(150);
    if (i === 79) throw new Error("App server on 3198 did not start");
  }
  const session = "authbillingqa";
  await run(PWCLI, ["-s=" + session, "open", "http://127.0.0.1:3198"]);
  try {
    await run(PWCLI, [
      "-s=" + session,
      "run-code",
      "--filename",
      "scripts/qa-auth-billing.js",
    ]);
  } finally {
    await run(PWCLI, ["-s=" + session, "close"]).catch(() => {});
  }
} finally {
  appServer.kill("SIGTERM");
  await delay(200);
  await rm(dataDir, { recursive: true, force: true });
}
