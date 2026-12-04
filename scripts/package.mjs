// Builds a clean, shareable source package from the working tree.
//
//   node scripts/package.mjs            -> release/<name>-<date>.tar.gz (+ .zip when `zip` exists)
//
// Included: every tracked or untracked-but-not-ignored file, minus runtime data,
// research archives and generated evidence. Excluded: node_modules/, dist/, data/,
// .env, output/, archives/, .baseline/, .claude/, .playwright-cli/, release/ and
// downloaded reference images. The script refuses to package anything that looks
// like a secret.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

const root = path.resolve(new URL("../", import.meta.url).pathname);
const name = "chatgpt-aug2023-revival";
const now = new Date();
const stamp = [
  now.getFullYear(),
  String(now.getMonth() + 1).padStart(2, "0"),
  String(now.getDate()).padStart(2, "0"),
].join("-"); // local date
const releaseDir = path.join(root, "release");

const exclude = [
  /^node_modules\//,
  /^dist\//,
  /^data\//,
  /^output\//,
  /^archives\//,
  /^release\//,
  /^\.baseline/,
  /^\.claude\//,
  /^\.playwright-cli\//,
  /^\.env$/,
  /^\.env\.(?!example$)/,
  /^references\/.*\.(png|jpe?g|tar\.gz)$/,
  /(^|\/)\.DS_Store$/,
  /^ALL_PROMPTS_SUMMARY\.md$/, // local analysis notes, not part of the app
];
const files = execFileSync(
  "git",
  ["ls-files", "--cached", "--others", "--exclude-standard", "-z"],
  { cwd: root, encoding: "utf8" }
)
  .split("\0")
  .filter(Boolean)
  .filter((f) => existsSync(path.join(root, f)))
  .filter((f) => !exclude.some((re) => re.test(f)))
  .sort();

// Refuse obvious secrets (API keys, filled-in key variables, private keys).
// Fixture values use the "sk-test-" prefix and are allowed.
const secret =
  /\bsk-(?!test-)[A-Za-z0-9_-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|^\s*(OPENAI_API_KEY|DEEPSEEK_SEARCH_API_KEY|DEEPSEEK_API_KEY|ACCESS_TOKEN)=[A-Za-z0-9_.+/=-]{16,}\s*$/m;
for (const f of files) {
  if (/\.(png|jpe?g|gif|webp|ico|woff2?|zip|gz)$/i.test(f)) continue;
  if (secret.test(readFileSync(path.join(root, f), "utf8")))
    throw new Error(`Refusing to package: possible secret in ${f}`);
}

// Every release carries its license and acknowledgements.
for (const required of ["LICENSE", "NOTICE", "ACKNOWLEDGEMENTS.md", "THIRD_PARTY_NOTICES.md"])
  if (!files.includes(required))
    throw new Error(`Refusing to package: ${required} is missing`);

const stage = mkdtempSync(path.join(tmpdir(), "revival-package-"));
const top = path.join(stage, name);
for (const f of files) {
  mkdirSync(path.dirname(path.join(top, f)), { recursive: true });
  cpSync(path.join(root, f), path.join(top, f));
}
writeFileSync(
  path.join(top, "PACKAGE-MANIFEST.txt"),
  `${name} source package\nCreated: ${new Date().toISOString()}\nLicense: MIT (LICENSE); scope and exclusions in NOTICE; acknowledgements in ACKNOWLEDGEMENTS.md\nFiles: ${
    files.length
  }\n\n${files.join("\n")}\n`
);

mkdirSync(releaseDir, { recursive: true });
const tarball = path.join(releaseDir, `${name}-${stamp}.tar.gz`);
execFileSync("tar", ["-czf", tarball, "-C", stage, name], {
  env: { ...process.env, COPYFILE_DISABLE: "1" },
});
const outputs = [tarball];
try {
  const zip = path.join(releaseDir, `${name}-${stamp}.zip`);
  rmSync(zip, { force: true });
  execFileSync("zip", ["-qr", zip, name], { cwd: stage });
  outputs.push(zip);
} catch {
  console.log("zip not available; only the .tar.gz was created.");
}
rmSync(stage, { recursive: true, force: true });

const sha = async (file) => {
  const h = createHash("sha256");
  for await (const chunk of createReadStream(file)) h.update(chunk);
  return h.digest("hex");
};
const lines = [];
for (const out of outputs) lines.push(`${await sha(out)}  ${path.basename(out)}`);
writeFileSync(path.join(releaseDir, "SHA256SUMS.txt"), lines.join("\n") + "\n");
console.log(
  `Packaged ${files.length} files\n${lines.join("\n")}\n-> ${releaseDir}`
);
