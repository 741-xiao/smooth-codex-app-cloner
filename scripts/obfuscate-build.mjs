import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import JavaScriptObfuscator from "javascript-obfuscator";

const projectRoot = process.cwd();

const baseOptions = {
  compact: true,
  simplify: true,
  sourceMap: false,
  renameGlobals: false,
  identifierNamesGenerator: "hexadecimal",
  stringArray: true,
  stringArrayEncoding: ["base64"],
  stringArrayThreshold: 1,
  rotateStringArray: true,
  splitStrings: true,
  splitStringsChunkLength: 8,
  controlFlowFlattening: true,
  controlFlowFlatteningThreshold: 0.55,
  deadCodeInjection: false,
  selfDefending: true,
  numbersToExpressions: true,
  transformObjectKeys: false,
  unicodeEscapeSequence: false
};

const targetDirectories = [
  {
    directory: path.join(projectRoot, "dist-electron"),
    target: "node"
  },
  {
    directory: path.join(projectRoot, "dist", "assets"),
    target: "browser"
  }
];

async function collectJavaScriptFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true }).catch(() => []);
  const files = [];

  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...await collectJavaScriptFiles(entryPath));
      continue;
    }
    if (entry.isFile() && (entry.name.endsWith(".js") || entry.name.endsWith(".cjs"))) {
      files.push(entryPath);
    }
  }

  return files;
}

async function obfuscateFile(filePath, target) {
  const source = await readFile(filePath, "utf8");
  const extension = path.extname(filePath);
  const obfuscated = JavaScriptObfuscator.obfuscate(source, {
    ...baseOptions,
    target,
    sourceType: extension === ".cjs" ? "script" : "module"
  }).getObfuscatedCode();

  await writeFile(filePath, `${obfuscated}\n`, "utf8");
  return { filePath, before: Buffer.byteLength(source), after: Buffer.byteLength(obfuscated) };
}

const files = [];
for (const target of targetDirectories) {
  const directoryStats = await stat(target.directory).catch(() => null);
  if (!directoryStats?.isDirectory()) {
    continue;
  }
  const targetFiles = await collectJavaScriptFiles(target.directory);
  for (const filePath of targetFiles) {
    files.push(await obfuscateFile(filePath, target.target));
  }
}

const totalBefore = files.reduce((sum, file) => sum + file.before, 0);
const totalAfter = files.reduce((sum, file) => sum + file.after, 0);
console.log(`Obfuscated ${files.length} JavaScript files (${totalBefore} -> ${totalAfter} bytes).`);
