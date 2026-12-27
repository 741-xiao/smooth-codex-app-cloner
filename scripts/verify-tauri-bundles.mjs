import fs from "node:fs/promises";
import crypto from "node:crypto";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = path.resolve("src-tauri", "target", "release", "bundle");
const artifacts = [
  path.join(root, "nsis", "Codex Manager Pro_0.1.9_x64-setup.exe"),
  path.join(root, "msi", "Codex Manager Pro_0.1.9_x64_en-US.msi")
];

for (const artifact of artifacts) {
  const stat = await fs.stat(artifact).catch(() => null);
  if (!stat?.isFile() || stat.size < 100_000) throw new Error(`Bundle is missing or unexpectedly small: ${artifact}`);
  const hash = crypto.createHash("sha256").update(await fs.readFile(artifact)).digest("hex");
  const escaped = artifact.replace(/'/g, "''");
  const { stdout } = await execFileAsync("pwsh.exe", ["-NoProfile", "-Command", `Import-Module Microsoft.PowerShell.Security; (Get-AuthenticodeSignature -LiteralPath '${escaped}').Status`]);
  const signature = stdout.trim();
  console.log(JSON.stringify({ path: artifact, bytes: stat.size, sha256: hash, signature }, null, 2));
  if (signature !== "NotSigned") throw new Error(`Expected an unsigned development artifact: ${artifact}`);
}

console.log("Tauri bundle verification passed.");
