// Runs sandbox/selfcheck.py inside the sandbox image with the same limits as a
// real sandbox (network off, read-only root, tmpfs, memory cap).
// Usage: npm run smoke:sandbox [-- image]   (default: july2023-python:2)
import { spawnSync } from "node:child_process";

const image = process.argv[2] || process.env.SELFCHECK_IMAGE || "july2023-python:2";
const memory = process.env.SANDBOX_MEMORY_MB || "1024";
const context = process.env.DOCKER_CONTEXT ? ["--context", process.env.DOCKER_CONTEXT] : [];
const args = [
  ...context,
  "run", "--rm", "--network", "none", "--read-only", "--cap-drop", "ALL",
  "--security-opt", "no-new-privileges", "--user", "1000:1000",
  "--cpus", process.env.SANDBOX_CPUS || "1",
  "--memory", `${memory}m`, "--memory-swap", `${memory}m`, "--pids-limit", "64",
  "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m,uid=1000,gid=1000,mode=700",
  "--tmpfs", `/mnt/data:rw,noexec,nosuid,nodev,size=${process.env.SANDBOX_DATA_MB || "256"}m,uid=1000,gid=1000,mode=700`,
  image, "python", "/opt/revival/selfcheck.py",
];
console.log(`Self-check of ${image} (memory ${memory} MB, network off)…`);
const run = spawnSync("docker", args, { stdio: "inherit" });
process.exit(run.status ?? 1);
