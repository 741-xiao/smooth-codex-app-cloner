import { createHash } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import { extractFile, listPackage } from "@electron/asar";
import { dump, load } from "js-yaml";

const projectDir = process.cwd();
const distDir = path.resolve(projectDir, process.env.RELEASE_DIST_DIR || "dist-app");
const packageJson = JSON.parse(await fs.readFile(path.join(projectDir, "package.json"), "utf8"));
const version = packageJson.version;
const macArch = process.env.RELEASE_MAC_ARCH || "x64";
const winArch = process.env.RELEASE_WIN_ARCH || "x64";
const combineWindows = process.argv.includes("--combine-windows");
const releasePlatform = combineWindows ? "windows" : process.env.RELEASE_PLATFORM
  || (process.platform === "win32" ? "windows" : process.platform === "darwin" ? "mac" : "all");
const verifyMac = releasePlatform === "all" || releasePlatform === "mac";
const verifyWindows = releasePlatform === "all" || releasePlatform === "windows";

if (!verifyMac && !verifyWindows) {
  throw new Error(`Unsupported RELEASE_PLATFORM: ${releasePlatform}`);
}

const requiredArtifacts = [
  ...(verifyWindows
    ? [
        `smooth-Setup-${version}-${winArch}.exe`,
        `smooth-Portable-${version}-${winArch}.exe`,
        "latest.yml",
      ]
    : []),
  ...(verifyMac ? [`smooth-${version}-${macArch}-mac.zip`, "latest-mac.yml"] : []),
];

const forbiddenArchivePath = /(^|\/)(?:\.env(?:\.|$)|logs?(?:\/|$)|[^/]*\.log$|[^/]*\.(?:key|p8|p12|pem)$|(?:credentials?|secrets?)\.(?:json|ya?ml)$)/i;

async function assertFile(filePath) {
  const stat = await fs.stat(filePath);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`Release artifact is empty: ${filePath}`);
  }
  return stat;
}

async function findMacAsar() {
  const macDirName = macArch === "x64" ? "mac" : macArch === "universal" ? "mac-universal" : `mac-${macArch}`;
  const macDir = path.join(distDir, macDirName);
  const entries = await fs.readdir(macDir, { withFileTypes: true });
  const app = entries.find((entry) => entry.isDirectory() && entry.name.endsWith(".app"));
  if (!app) {
    throw new Error(`No macOS app found in ${macDir}`);
  }
  return path.join(macDir, app.name, "Contents", "Resources", "app.asar");
}

async function verifyAsar(archivePath, label) {
  await assertFile(archivePath);
  const files = listPackage(archivePath);
  const forbidden = files.filter((file) => forbiddenArchivePath.test(file));
  if (forbidden.length > 0) {
    throw new Error(`${label} contains forbidden files: ${forbidden.join(", ")}`);
  }

  const archivedPackage = JSON.parse(extractFile(archivePath, "package.json").toString("utf8"));
  if (archivedPackage.version !== version) {
    throw new Error(`${label} version ${archivedPackage.version} does not match ${version}`);
  }

  return files.length;
}

async function digest(filePath, algorithm = "sha256", encoding = "hex") {
  const hash = createHash(algorithm);
  const handle = await fs.open(filePath, "r");
  try {
    for await (const chunk of handle.createReadStream()) {
      hash.update(chunk);
    }
  } finally {
    await handle.close();
  }
  return hash.digest(encoding);
}

async function verifyWindowsFeed(dir, arch) {
  const name = `smooth-Setup-${version}-${arch}.exe`;
  const file = path.join(dir, name);
  const stat = await assertFile(file);
  const feed = load(await fs.readFile(path.join(dir, "latest.yml"), "utf8"));
  const entry = feed?.files?.find(item => item.url === name);
  if (feed?.version !== version || !entry || entry.size !== stat.size ||
      entry.sha512 !== await digest(file, "sha512", "base64") ||
      !feed.files.some(item => item.url === feed.path && item.sha512 === feed.sha512)) {
    throw new Error(`latest.yml does not match ${name}. Check version, file name, byte size and SHA-512.`);
  }
  return { url: name, sha512: entry.sha512, size: stat.size };
}

async function writeChecksums(dir, names) {
  const lines = [];
  for (const name of names) {
    const file = path.join(dir, name);
    await assertFile(file);
    lines.push(`${await digest(file)}  ${name}`);
  }
  const output = path.join(dir, `SHA256SUMS-v${version}.txt`);
  await fs.writeFile(output, `${lines.join("\n")}\n`, "utf8");
  return output;
}

// GitHub Releases serves one latest.yml for both Windows architectures.
// Always assemble in a new directory so a previous release stays intact.
if (combineWindows) {
  const output = path.join(distDir, "combined");
  const files = [];
  const artifacts = [];
  for (const arch of ["x64", "arm64"]) {
    const dir = path.join(distDir, arch);
    const unpacked = arch === "x64" ? "win-unpacked" : "win-arm64-unpacked";
    await verifyAsar(path.join(dir, unpacked, "resources", "app.asar"), arch);
    const installer = await verifyWindowsFeed(dir, arch);
    files.push(installer);
    for (const name of [installer.url, installer.url + ".blockmap", `smooth-Portable-${version}-${arch}.exe`]) {
      await assertFile(path.join(dir, name));
      artifacts.push({ dir, name });
    }
  }
  await fs.mkdir(output);
  for (const { dir, name } of artifacts) {
    await fs.copyFile(path.join(dir, name), path.join(output, name), constants.COPYFILE_EXCL);
  }
  const feed = { version, files, path: files[0].url, sha512: files[0].sha512, releaseDate: new Date().toISOString() };
  await fs.writeFile(path.join(output, "latest.yml"), dump(feed, { lineWidth: -1 }), { flag: "wx" });
  for (const arch of ["x64", "arm64"]) await verifyWindowsFeed(output, arch);
  console.log("Verified x64 and ARM64 packages:", await writeChecksums(output, [...artifacts.map(a => a.name), "latest.yml"]));
  process.exit(0);
}

for (const artifact of requiredArtifacts) {
  await assertFile(path.join(distDir, artifact));
}

const metadataNames = [
  ...(verifyWindows ? ["latest.yml"] : []),
  ...(verifyMac ? ["latest-mac.yml"] : []),
];
for (const metadataName of metadataNames) {
  const metadata = await fs.readFile(path.join(distDir, metadataName), "utf8");
  if (!metadata.includes(`version: ${version}`)) {
    throw new Error(`${metadataName} does not declare version ${version}`);
  }
}

let macFileCount = null;
let winFileCount = null;
if (verifyMac) {
  const macAsar = await findMacAsar();
  macFileCount = await verifyAsar(macAsar, "macOS app.asar");
}
if (verifyWindows) {
  await verifyWindowsFeed(distDir, winArch);
  const winUnpackedDirectory = winArch === "x64" ? "win-unpacked" : `win-${winArch}-unpacked`;
  const winAsar = path.join(distDir, winUnpackedDirectory, "resources", "app.asar");
  winFileCount = await verifyAsar(winAsar, "Windows app.asar");
}

const checksumNames = [
  ...requiredArtifacts,
  ...(verifyWindows ? [`smooth-Setup-${version}-${winArch}.exe.blockmap`] : []),
  ...(verifyMac ? [`smooth-${version}-${macArch}-mac.zip.blockmap`] : []),
];
const checksumFile = await writeChecksums(distDir, checksumNames);

console.log(`Release candidate verification passed for v${version}.`);
if (macFileCount !== null) {
  console.log(`macOS asar files: ${macFileCount}`);
}
if (winFileCount !== null) {
  console.log(`Windows asar files: ${winFileCount}`);
}
console.log(`Checksums: ${checksumFile}`);
