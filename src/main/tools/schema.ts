import { z } from "zod";
import { createHash } from "node:crypto";
import path from "node:path";

export const digest = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const component = z.string().max(128).regex(/^[\p{L}\p{N}_-][\p{L}\p{N}_. -]*$/u)
  .refine(name => !/[. ]$|^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(name));
export const serverName = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/)
  .refine(name => !["__proto__", "constructor", "prototype"].includes(name));
const profileId = z.string().regex(/^[a-z0-9_-]{1,160}$/i);
const envName = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,127}$/);
const envVars = z.array(envName).max(64);
const sensitive = /(?:api[_-]?key|token|cookie|password|secret|authorization|bearer|private[_-]?key|sk-[\w-]{10,}|gh[pousr]_|[a-z\d_-]{40,})/i;
const safeText = z.string().min(1).max(2048).refine(value =>
  !sensitive.test(value) && !/[\u0000-\u001f\u007f]|:\/\/.*[@?#]|^\\\\/.test(value));
const args = z.array(safeText).max(80);
const command = safeText.refine(value => path.isAbsolute(value) || /^[\w.+-]+$/.test(value));
const url = safeText.refine(value => {
  try {
    const u = new URL(value);
    return !u.username && !u.password && !u.search && !u.hash &&
      (u.protocol === "https:" || (u.protocol === "http:" && ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname)));
  } catch { return false; }
});

export const npmPackage = z.strictObject({
  package: z.string().max(214).regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/),
  version: z.string().max(80).regex(/^\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/)
});

const timeout = z.number().positive().max(86400).optional();
export const mcpOptions = z.strictObject({
  startup_timeout_sec: timeout, tool_timeout_sec: timeout, required: z.boolean().optional()
});
const options = mcpOptions.optional();
export const mcpDefinition = z.discriminatedUnion("transport", [
  z.strictObject({ transport: z.literal("stdio"), command, args, envVars, options }),
  z.strictObject({ transport: z.literal("http"), url, bearerTokenEnvVar: envName.optional(), options }),
  npmPackage.extend({ transport: z.literal("npm"), args, envVars, options })
]);

export const sourceSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("profile"), profileId }),
  z.strictObject({ kind: z.literal("default") }),
  z.strictObject({ kind: z.literal("shared") })
]);
const key = z.string().max(150).regex(/^(?:skill|mcp):.+$/);
export const requestSchema = z.strictObject({
  profileId,
  change: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("skill"), directory: z.string().max(4096).refine(path.isAbsolute), replaceKey: key.optional() }),
    z.strictObject({ kind: z.literal("mcp"), name: serverName, definition: mcpDefinition, replace: z.boolean() }),
    z.strictObject({ kind: z.literal("toggle"), key, enabled: z.boolean() }),
    z.strictObject({ kind: z.literal("sync"), source: sourceSchema, keys: z.array(key).min(1).max(100) })
  ])
});

export function toolStorage(home: string): string {
  return path.join(path.dirname(home), ".smooth-tools");
}
