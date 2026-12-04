import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test(
  "real Docker kernel: files, variables, plots, errors, isolation, ownership, idle expiry and cancellation",
  {
    skip: process.env.RUN_DOCKER_TESTS !== "1",
    timeout: 120000,
  },
  async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "revival-docker-"));
    process.env.DATA_DIR = dir;
    process.env.EXECUTION_TIMEOUT_MS = "5000";
    const { ensureSandbox, sandboxRPC, removeSandbox, docker } = await import(
      "../server/docker-sandbox.ts"
    );
    const { newSession, save, randomUUID, db } = await import(
      "../server/store.ts"
    );
    const owner = newSession().id;
    const c = {
      id: randomUUID(),
      title: "Docker integration",
      model: "gpt4" as const,
      mode: "code" as const,
      plugins: [],
      messages: [],
      backend: "fixture",
      created: Date.now(),
      updated: Date.now(),
      codeExecutor: "docker" as const,
      containerId: undefined as string | undefined,
      containerLastUsed: undefined as number | undefined,
      containerExpired: false,
    };
    save(c, owner);
    const signal = AbortSignal.timeout(100000);
    const rpc = <T = any>(request: object) =>
      sandboxRPC<T>(c, owner, request, signal);
    const containers: string[] = [];
    try {
      containers.push(await ensureSandbox(c, owner, signal));
      const meta = JSON.parse(await docker(["inspect", c.containerId!]))[0];
      assert.equal(meta.HostConfig.NetworkMode, "none");
      assert.equal(meta.HostConfig.ReadonlyRootfs, true);
      assert.equal(meta.Config.User, "1000:1000");
      assert.deepEqual(meta.HostConfig.CapDrop, ["ALL"]);
      const { config } = await import("../server/config.ts");
      assert.equal(meta.HostConfig.Memory, config.sandboxMemoryMb * 1024 ** 2);
      assert.match(
        JSON.stringify(meta.HostConfig.Tmpfs),
        new RegExp(`size=${config.sandboxDataMb}m`)
      );
      assert.equal(meta.HostConfig.PidsLimit, 64);
      assert.equal(meta.HostConfig.Binds, null);
      assert.ok(
        !meta.Mounts.some(
          (m: any) => m.Type === "bind" || m.Destination.includes("docker.sock")
        )
      );
      assert.ok(
        !meta.Config.Env.some((s: string) => s.startsWith("OPENAI_API_KEY="))
      );
      await rpc({
        op: "put",
        path: "input.csv",
        data: Buffer.from("value\n2\n3\n5\n").toString("base64"),
      });
      const first = await rpc({
        op: "run",
        code: "import pandas as pd\nframe = pd.read_csv('/mnt/data/input.csv')\ntotal = int(frame.value.sum())\nprint('SUM', total)",
      });
      assert.equal(first.ok, true);
      assert.match(first.logs, /SUM 10/);
      const second = await rpc({
        op: "run",
        code: "print('STATE', total + 7)\nframe.to_csv('/mnt/data/result.csv', index=False)\nimport matplotlib.pyplot as plt\nplt.plot(frame.value)\nplt.show()",
      });
      assert.equal(second.ok, true);
      assert.match(second.logs, /STATE 17/);
      assert.ok(second.files.includes("result.csv"));
      const image = second.files.find((s: string) => s.endsWith(".png"));
      assert.ok(image);
      const png = Buffer.from(
        (await rpc({ op: "get", path: image })).data,
        "base64"
      );
      assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
      assert.match(
        Buffer.from(
          (await rpc({ op: "get", path: "result.csv" })).data,
          "base64"
        ).toString(),
        /2\n3\n5/
      );
      const failure = await rpc({ op: "run", code: "1 / 0" });
      assert.equal(failure.ok, false);
      assert.match(failure.logs, /ZeroDivisionError/);
      const isolation = await rpc({
        op: "run",
        code: "import os, socket\nprint('KEY', 'OPENAI_API_KEY' in os.environ)\nprint('SOCKET', os.path.exists('/var/run/docker.sock'))\nprint('HOST', any(os.path.exists(p) for p in ('/Users', '/home/' + os.environ.get('SUDO_USER', 'node'), '/root/.ssh')))\ns = socket.socket(); s.settimeout(1)\ntry:\n s.connect(('1.1.1.1',443)); print('NETWORK_OPEN')\nexcept OSError:\n print('NETWORK_BLOCKED')",
      });
      assert.match(isolation.logs, /KEY False/);
      assert.match(isolation.logs, /SOCKET False/);
      assert.match(isolation.logs, /HOST False/);
      assert.match(isolation.logs, /NETWORK_BLOCKED/);
      await assert.rejects(
        removeSandbox(c.containerId!, "another-owner", c.id),
        /ownership mismatch/
      );
      const other = {
        ...c,
        id: randomUUID(),
        containerId: undefined,
        messages: [],
      };
      save(other, owner);
      containers.push(await ensureSandbox(other, owner, signal));
      const separate = await sandboxRPC<any>(
        other,
        owner,
        {
          op: "run",
          code: "print('total' in globals())\nprint(__import__('os').path.exists('/mnt/data/input.csv'))",
        },
        signal
      );
      assert.equal(separate.logs.trim(), "False\nFalse");
      await removeSandbox(other.containerId!, owner, other.id);
      c.containerLastUsed = 1;
      await assert.rejects(ensureSandbox(c, owner, signal), /session expired/);
      assert.equal(c.containerExpired, true);
      c.containerId = undefined;
      c.containerExpired = false;
      containers.push(await ensureSandbox(c, owner, signal));
      const abort = new AbortController();
      const pending = sandboxRPC(
        c,
        owner,
        { op: "run", code: "import time\nwhile True: time.sleep(0.05)" },
        abort.signal
      );
      setTimeout(() => abort.abort(), 300);
      await assert.rejects(pending, /stopped/);
      assert.equal(c.containerExpired, true);
      assert.equal(
        (
          await docker(["ps", "--quiet", "--filter", `name=${c.containerId}`])
        ).trim(),
        ""
      );
      // Independent watchdog timeout also destroys the container, without relying on
      // Python signal handlers (model code can catch Python exceptions).
      c.containerId = undefined;
      c.containerExpired = false;
      containers.push(await ensureSandbox(c, owner, signal));
      await assert.rejects(
        sandboxRPC(
          c,
          owner,
          { op: "run", code: "import time\ntime.sleep(60)" },
          signal
        ),
        /timed out/
      );
      assert.equal(c.containerExpired, true);
      assert.equal(
        (
          await docker(["ps", "--quiet", "--filter", `name=${c.containerId}`])
        ).trim(),
        ""
      );
      await mkdir("output", { recursive: true });
      await writeFile(
        "output/docker-runtime-checks.json",
        JSON.stringify(
          {
            date: new Date().toISOString(),
            realPython: true,
            csvSum: 10,
            multiTurnValue: 17,
            pngSignatureVerified: true,
            downloadVerified: true,
            tracebackVerified: true,
            networkBlocked: true,
            hostMountsAbsent: true,
            credentialsAbsent: true,
            crossChatIsolation: true,
            ownerValidation: true,
            idleExpiry: true,
            cancelDestroysContainer: true,
            timeoutDestroysContainer: true,
          },
          null,
          2
        ) + "\n"
      );
    } finally {
      for (const id of containers) await removeSandbox(id).catch(() => {});
      // Containers created along other paths (timeouts, resets) carry this
      // test's owner label; remove them so they never hold a sandbox slot.
      const { hash } = await import("../server/store.ts");
      const leftovers = await docker([
        "ps",
        "--all",
        "--quiet",
        "--filter",
        `label=revival.owner=${hash(owner)}`,
      ]).catch(() => "");
      for (const id of leftovers.split("\n").filter(Boolean))
        await docker(["rm", "--force", id]).catch(() => {});
      db.close();
      await rm(dir, { recursive: true, force: true });
    }
  }
);
