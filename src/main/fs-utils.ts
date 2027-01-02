import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

export async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function ensureDir(targetPath: string): Promise<void> {
  await fs.mkdir(targetPath, { recursive: true });
}

export async function isWritableDirectory(targetPath: string): Promise<boolean> {
  let probe: string | null = null;
  try {
    await ensureDir(targetPath);
    probe = path.join(targetPath, `.write-test-${process.pid}-${randomUUID()}`);
    await fs.writeFile(probe, "ok", { mode: 0o600 });
    return true;
  } catch {
    return false;
  } finally {
    if (probe) {
      await fs.rm(probe, { force: true }).catch(() => undefined);
    }
  }
}

export async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await ensureDir(path.dirname(filePath));
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
}

/** Stage beside the destination so a failed write cannot truncate a working file. */
export async function atomicWrite(filePath: string, content: string | Buffer): Promise<void> {
  const temporary = path.join(path.dirname(filePath), `.smooth-${randomUUID()}.tmp`);
  const handle = await fs.open(temporary, "wx", 0o600);
  try {
    try {
      await handle.writeFile(content);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await fs.rename(temporary, filePath);
  } catch (error) {
    await fs.unlink(temporary).catch(() => undefined);
    throw error;
  }
}

const configWrites = new Map<string, Promise<void>>();

export async function withConfigLock<T>(profileId: string, write: () => Promise<T>): Promise<T> {
  const previous = configWrites.get(profileId) ?? Promise.resolve();
  const result = previous.then(write);
  const tail = result.then(() => undefined, () => undefined);
  configWrites.set(profileId, tail);
  try {
    return await result;
  } finally {
    if (configWrites.get(profileId) === tail) configWrites.delete(profileId);
  }
}
