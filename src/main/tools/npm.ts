import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import spawn from "cross-spawn";
import { defaultExecutablePathEnv, locateExecutable } from "../executable-lookup.js";
import { assertPlainPath, inside, readOptionalText } from "../managed-paths.js";
import type { McpDefinition } from "../../shared/types.js";
import { record } from "./config.js";
import { npmPackage, toolStorage } from "./schema.js";

type NpmDefinition = Extract<McpDefinition, { transport: "npm" }>;
type LocalDefinition = Extract<McpDefinition, { transport: "stdio" }>;

/** Resolve only entries created inside this profile. Do not copy a bin path across profiles. */
export async function managedPackage(home: string, command: unknown, args: unknown, envVars: unknown): Promise<unknown> {
  if (command !== "node" || !Array.isArray(args) || typeof args[0] !== "string" || !path.isAbsolute(args[0])) return null;
  const packages = path.join(toolStorage(home), "packages");
  if (!inside(packages, args[0])) return null;
  const id = path.relative(packages, args[0]).split(path.sep)[0];
  if (!/^[\da-f-]{36}$/.test(id)) return null;
  const root = path.join(packages, id);
  try {
    await assertPlainPath(toolStorage(home), args[0]);
    const metadata = record(JSON.parse(await readOptionalText(path.join(root, "entry.json"), 4096) ?? "null"));
    if (typeof metadata.bin !== "string" || path.relative(path.join(root, metadata.bin), args[0])) return null;
    return { transport: "npm", package: metadata.package, version: metadata.version, args: args.slice(1), envVars };
  } catch { return null; }
}

async function runInstall(root: string, cache: string, spec: string): Promise<void> {
  const executable = await locateExecutable("npm");
  if (!executable || !await locateExecutable("node")) throw new Error("Node.js and npm must be on PATH.");
  const env: NodeJS.ProcessEnv = { PATH: defaultExecutablePathEnv(), HOME: root, USERPROFILE: root };
  for (const key of ["SystemRoot", "ComSpec", "TEMP", "TMP", "TMPDIR", "PATHEXT", "LANG", "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  const status = await new Promise<number | null>((resolve, reject) => {
    const child = spawn(executable, [
      "install", "--prefix", root, "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund",
      "--no-bin-links", "--fetch-retries=1", "--fetch-timeout=30000", "--loglevel=silent", "--logs-max=0",
      "--registry=https://registry.npmjs.org/", "--prefer-offline", "--cache", cache, spec
    ], { cwd: root, env, stdio: "ignore", windowsHide: true });
    child.once("error", () => reject(new Error("Could not start npm.")));
    child.once("close", resolve);
  });
  if (status !== 0) throw new Error("npm installation failed. Check the exact version and registry connection.");
}

export async function installPackage(home: string, definition: NpmDefinition): Promise<LocalDefinition> {
  const spec = npmPackage.safeParse({ package: definition.package, version: definition.version });
  if (!spec.success) throw new Error("Invalid npm package or version.");
  const parent = path.join(toolStorage(home), "packages");
  const cache = path.join(toolStorage(home), "npm-cache");
  await assertPlainPath(path.dirname(home), parent);
  await assertPlainPath(path.dirname(home), cache);
  await fs.mkdir(parent, { recursive: true, mode: 0o700 });
  // A new directory for every version keeps an older checkpoint executable.
  const root = path.join(parent, randomUUID());
  await fs.mkdir(root, { mode: 0o700 });
  try {
    await fs.writeFile(path.join(root, "package.json"), '{"private":true}', { flag: "wx", mode: 0o600 });
    await runInstall(root, cache, `${definition.package}@${definition.version}`);
    const base = path.join(root, "node_modules", definition.package);
    await assertPlainPath(root, base);
    const manifest = record(JSON.parse(await readOptionalText(path.join(base, "package.json")) ?? "null"));
    const bins = record(manifest.bin);
    const bin = typeof manifest.bin === "string" ? manifest.bin :
      bins[path.basename(definition.package)] ?? (Object.keys(bins).length === 1 ? Object.values(bins)[0] : null);
    if (manifest.name !== definition.package || manifest.version !== definition.version || typeof bin !== "string") {
      throw new Error("The package needs one unambiguous Node.js bin entry.");
    }
    const entry = path.resolve(base, bin);
    await assertPlainPath(base, entry);
    if (!(await fs.stat(entry)).isFile()) throw new Error("Missing npm entry point.");
    if (!/\.[cm]?js$/i.test(entry)) {
      const handle = await fs.open(entry, "r");
      try {
        const { buffer } = await handle.read(Buffer.alloc(256), 0, 256, 0);
        if (!/^#![^\r\n]*\bnode\b/.test(buffer.toString())) throw new Error("Only Node.js npm entry points are supported.");
      } finally { await handle.close(); }
    }
    await fs.writeFile(path.join(root, "entry.json"), JSON.stringify({ ...spec.data, bin: path.relative(root, entry) }), {
      flag: "wx", mode: 0o600
    });
    return { transport: "stdio", command: "node", args: [entry, ...definition.args], envVars: definition.envVars, options: definition.options };
  } catch (error) {
    // Only this freshly allocated staging directory is disposable.
    await fs.rm(root, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}
