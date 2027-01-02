import path from "node:path";
import fs from "node:fs/promises";
import type { McpDefinition, ToolCheck, ToolEntry } from "../../shared/types.js";
import { locateExecutable } from "../executable-lookup.js";
import { mcpTable, record, type Setting, type ToolConfig } from "./config.js";
import { managedPackage } from "./npm.js";
import { digest, mcpDefinition, mcpOptions, serverName } from "./schema.js";

export async function checkDefinition(def: McpDefinition): Promise<ToolCheck[]> {
  const checks: ToolCheck[] = [];
  const executables = def.transport === "http" ? [] : def.transport === "npm" ? ["node", "npm"] : [def.command];
  for (const command of executables) {
    const relative = !path.isAbsolute(command) && /[/\\]/.test(command);
    const status = relative ? "unknown" : await locateExecutable(command) ? "ok" : "missing";
    checks.push({ label: `PATH · ${command}`, status });
  }
  if (def.transport === "stdio" && /^(?:node|python(?:3(?:\.\d+)?)?|bun|deno)(?:\.exe)?$/i.test(path.basename(def.command))) {
    const script = def.args[0] === "run" ? def.args[1] : def.args[0];
    if (script && !script.startsWith("-") && /\.(?:[cm]?[jt]s|py)$/i.test(script)) {
      const status = !path.isAbsolute(script) || script.startsWith("\\\\") ? "unknown" :
        await fs.stat(script).then(stat => stat.isFile() ? "ok" as const : "missing" as const, () => "missing" as const);
      checks.push({ label: `FILE · ${script}`, status });
    }
  }
  if (def.transport === "http") checks.push({ label: `HTTP · ${new URL(def.url).host}`, status: "unknown" });
  const variables = def.transport === "http" ? (def.bearerTokenEnvVar ? [def.bearerTokenEnvVar] : []) : def.envVars;
  for (const name of variables) {
    checks.push({ label: `ENV · ${name}`, status: process.env[name] ? "ok" : "missing" });
  }
  return checks;
}

export function serverValues(def: Exclude<McpDefinition, { transport: "npm" }>, enabled: boolean): Record<string, Setting | undefined> {
  return {
    command: def.transport === "stdio" ? def.command : undefined,
    args: def.transport === "stdio" && def.args.length ? def.args : undefined,
    env_vars: def.transport === "stdio" && def.envVars.length ? def.envVars : undefined,
    url: def.transport === "http" ? def.url : undefined,
    bearer_token_env_var: def.transport === "http" ? def.bearerTokenEnvVar : undefined,
    startup_timeout_sec: def.options?.startup_timeout_sec,
    tool_timeout_sec: def.options?.tool_timeout_sec,
    required: def.options?.required,
    enabled
  };
}

export function describeServer(def: McpDefinition): string {
  if (def.transport === "npm") return `npm · ${def.package}@${def.version}`;
  if (def.transport === "http") return `HTTP · ${new URL(def.url).host}`;
  return `STDIO · ${def.command}`;
}

export async function inspectServer(config: ToolConfig, name: string, home: string): Promise<ToolEntry> {
  const raw = record(config.servers[name]);
  const fields = Object.keys(raw).filter(key => key !== "enabled").sort();
  const http = Object.hasOwn(raw, "url");
  const allowed = http ? ["url", "bearer_token_env_var"] : ["command", "args", "env_vars"];
  const standard = !!mcpTable(config, name) && serverName.safeParse(name).success;
  const options = Object.fromEntries(fields.filter(key => Object.hasOwn(mcpOptions.shape, key)).map(key => [key, raw[key]]));
  const simple = standard && fields.every(key => allowed.includes(key) || Object.hasOwn(options, key));
  const pkg = simple && !http ? await managedPackage(home, raw.command, raw.args, raw.env_vars ?? []) : null;
  const settings = pkg ?? (http ?
    { transport: "http", url: raw.url, bearerTokenEnvVar: raw.bearer_token_env_var } :
    { transport: "stdio", command: raw.command, args: raw.args ?? [], envVars: raw.env_vars ?? [] });
  const candidate = mcpDefinition.safeParse(Object.keys(options).length ? { ...record(settings), options } : settings);
  // Never serialize unrecognized arguments, inline env, headers or OAuth material to the renderer.
  const definition = simple && candidate.success ? candidate.data : undefined;
  const checks = definition ? await checkDefinition(definition) : [{ label: "MCP", status: "unknown" as const }];
  if (definition?.transport === "npm" && Array.isArray(raw.args)) {
    const exists = await fs.stat(raw.args[0]).then(stat => stat.isFile(), () => false);
    checks.push({ label: definition.package, status: exists ? "ok" : "missing" });
  }
  return {
    key: "mcp:" + name, kind: "mcp", name, description: definition ? describeServer(definition) : (http ? "HTTP" : "STDIO"),
    enabled: raw.enabled !== false, version: definition?.transport === "npm" ? definition.version : undefined,
    definition, fields, checks, toggleBlocked: !standard,
    blockedReason: !standard ? "Unsupported MCP table. Read only." :
      !definition ? "Protected or advanced fields. Only the local switch is available." : undefined,
    digest: digest(JSON.stringify(definition ?? fields.map(field => [field, raw[field]])))
  };
}
