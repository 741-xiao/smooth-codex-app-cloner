import path from "node:path";
import { getStaticTOMLValue, parseTOML, ParseError, traverseNodes, type AST } from "toml-eslint-parser";

export type Fields = Record<string, unknown>;
export type Setting = string | string[] | boolean | number;
export function record(value: unknown): Fields {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Fields : {};
}

function parse(text: string) {
  try {
    const tree = parseTOML(text);
    traverseNodes(tree, {
      enterNode(node) {
        if (node.type === "TOMLKey" && node.keys.some(key =>
          ["__proto__", "prototype", "constructor"].includes(key.type === "TOMLBare" ? key.name : key.value)
        )) throw new Error("Reserved key.");
      },
      leaveNode() {}
    });
    return {
      tables: tree.body[0].body.filter((item): item is AST.TOMLTable => item.type === "TOMLTable"),
      root: record(getStaticTOMLValue(tree))
    };
  } catch (error) {
    // Parser messages can contain literal values from an unrelated section.
    const location = error instanceof ParseError ? ` (line ${error.lineNumber})` : "";
    throw new Error(`Invalid or unsupported config.toml${location}. No changes were written.`);
  }
}

export type ToolConfig = ReturnType<typeof readToolConfig>;

export function configuredProvider(content: string) {
  const { root } = parse(content.replace(/^\uFEFF/, ""));
  const id = typeof root.model_provider === "string" ? root.model_provider : "openai";
  const provider = record(record(root.model_providers)[id]);
  return { id, baseUrl: provider.base_url, envKey: provider.env_key };
}

export function readToolConfig(content: string) {
  const bom = content.startsWith("\uFEFF") ? "\uFEFF" : "";
  const text = content.slice(bom.length);
  const { tables, root } = parse(text);
  const servers = record(root.mcp_servers);
  const rules = record(root.skills).config;
  const skillRules = Array.isArray(rules) ? rules.map(record) : [];
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  return { text, bom, eol, servers, skillRules, tables };
}

export function mcpTable(config: ToolConfig, name: string) {
  return config.tables.find(({ resolvedKey: key }) =>
    key.length === 2 && key[0] === "mcp_servers" && key[1] === name
  );
}

function lastRule(config: ToolConfig, file: string, name: string): number {
  let index = -1;
  config.skillRules.forEach((rule, i) => {
    if (rule.name === name || (typeof rule.path === "string" && path.isAbsolute(rule.path) && !path.relative(file, rule.path))) {
      index = i;
    }
  });
  return index;
}

export function skillEnabled(config: ToolConfig, file: string, name: string): boolean {
  return config.skillRules[lastRule(config, file, name)]?.enabled !== false;
}

function encode(value: Setting): string {
  return JSON.stringify(value).replaceAll("\u007f", "\\u007f");
}

function append(config: ToolConfig, lines: string[]): string {
  const { text, bom, eol } = config;
  return bom + text + (text && !text.endsWith("\n") ? eol : "") + (text ? eol : "") + lines.join(eol) + eol;
}

/** Keep comments, unknown settings, unrelated tables, indentation and line endings. */
function patchTable(config: ToolConfig, table: AST.TOMLTable, values: Record<string, Setting | undefined>): string {
  const { text, bom, eol } = config;
  const edits: { start: number; end: number; value: string }[] = [];
  const additions: string[] = [];
  for (const [field, value] of Object.entries(values)) {
    const item = table.body.find(entry => {
      const [key] = entry.key.keys;
      return entry.key.keys.length === 1 && (key.type === "TOMLBare" ? key.name : key.value) === field;
    });
    if (item) {
      const [start, end] = value === undefined ? item.range : item.value.range;
      if (value === undefined || JSON.stringify(getStaticTOMLValue(item.value)) !== JSON.stringify(value)) {
        edits.push({ start, end, value: value === undefined ? "" : encode(value) });
      }
    } else if (value !== undefined) {
      additions.push(`${field} = ${encode(value)}`);
    }
  }
  if (additions.length) {
    const end = text.indexOf("\n", table.key.range[1]);
    const pos = end < 0 ? text.length : end + 1;
    edits.push({ start: pos, end: pos, value: (end < 0 ? eol : "") + additions.join(eol) + eol });
  }
  return bom + edits.sort((a, b) => b.start - a.start || b.end - a.end)
    .reduce((out, edit) => out.slice(0, edit.start) + edit.value + out.slice(edit.end), text);
}

export function setSkillEnabled(content: string, file: string, name: string, enabled: boolean): string {
  const config = readToolConfig(content);
  if (skillEnabled(config, file, name) === enabled) return content;
  const index = lastRule(config, file, name);
  const table = config.tables.find(({ resolvedKey: key }) =>
    key[0] === "skills" && key[1] === "config" && key[2] === index && key.length === 3);
  const result = table && config.skillRules[index].path && !config.skillRules[index].name
    ? patchTable(config, table, { enabled })
    : append(config, ["[[skills.config]]", `path = ${encode(file)}`, `enabled = ${enabled}`]);
  if (skillEnabled(readToolConfig(result), file, name) !== enabled) throw new Error("Could not apply Skill rule.");
  return result;
}

export function setServer(content: string, name: string, values: Record<string, Setting | undefined>): string {
  const config = readToolConfig(content);
  const table = mcpTable(config, name);
  if (Object.hasOwn(config.servers, name) && !table) throw new Error("Inline MCP tables are read-only.");
  const result = table ? patchTable(config, table, values) : append(config, [
    `[mcp_servers.${encode(name)}]`,
    ...Object.entries(values).flatMap(([key, value]) => value === undefined ? [] : [`${key} = ${encode(value)}`])
  ]);
  const updated = record(readToolConfig(result).servers[name]);
  for (const [key, value] of Object.entries(values)) {
    if (JSON.stringify(updated[key]) !== JSON.stringify(value)) throw new Error("Could not apply MCP configuration.");
  }
  return result;
}
