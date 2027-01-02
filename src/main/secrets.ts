import crypto from "node:crypto";
import fs from "node:fs/promises";
import { atomicWrite, ensureDir, pathExists, readJsonFile } from "./fs-utils.js";
import { getAppPaths } from "./paths.js";

interface PlainSecret {
  profileId: string;
  providerId: string;
  envKeyName: string;
  secretType: "api_key";
  value: string;
}

interface PlainSecretsFile {
  schemaVersion: 1;
  secrets: PlainSecret[];
}

interface EncryptedSecretsFile {
  schemaVersion: 1;
  algorithm: "aes-256-gcm";
  createdAt: string;
  payload: {
    iv: string;
    authTag: string;
    ciphertext: string;
  };
}

const EMPTY_SECRETS: PlainSecretsFile = {
  schemaVersion: 1,
  secrets: []
};

const initializingKeys = new Map<string, Promise<Buffer>>();

async function getMasterKey(create: boolean): Promise<Buffer> {
  const appPaths = getAppPaths();
  const pending = initializingKeys.get(appPaths.masterKeyFile);
  if (pending) return pending;
  const request = readOrCreateMasterKey(appPaths, create);
  initializingKeys.set(appPaths.masterKeyFile, request);
  try { return await request; }
  finally { initializingKeys.delete(appPaths.masterKeyFile); }
}

async function readOrCreateMasterKey(appPaths: ReturnType<typeof getAppPaths>, create: boolean): Promise<Buffer> {
  if (await pathExists(appPaths.masterKeyFile)) {
    const encoded = await fs.readFile(appPaths.masterKeyFile, "utf8");
    const key = Buffer.from(encoded.trim(), "base64");
    if (key.length !== 32) throw new Error("Invalid local key. Restore the original key before continuing.");
    return key;
  }
  if (!create || await pathExists(appPaths.secretsFile)) {
    throw new Error("Missing local key. Restore the original key before continuing.");
  }
  await ensureDir(appPaths.appDataDir);

  const key = crypto.randomBytes(32);
  try {
    await fs.writeFile(appPaths.masterKeyFile, `${key.toString("base64")}\n`, { mode: 0o600, flag: "wx" });
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "EEXIST")) throw error;
    return readOrCreateMasterKey(appPaths, false);
  }
  return key;
}

async function loadSecrets(): Promise<PlainSecretsFile> {
  const appPaths = getAppPaths();
  if (!(await pathExists(appPaths.secretsFile))) {
    return EMPTY_SECRETS;
  }

  const encrypted = await readJsonFile<EncryptedSecretsFile | null>(appPaths.secretsFile, null);
  if (!encrypted) {
    throw new Error("Cannot read the encrypted secret store. The original file was kept.");
  }

  return JSON.parse(await decryptLocal(encrypted)) as PlainSecretsFile;
}

export async function decryptLocal(encrypted: EncryptedSecretsFile, context?: string): Promise<string> {
  const key = await getMasterKey(false);
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(encrypted.payload.iv, "base64")
  );
  if (context) decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(encrypted.payload.authTag, "base64"));

  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(encrypted.payload.ciphertext, "base64")),
    decipher.final()
  ]).toString("utf8");

  return plaintext;
}

export async function encryptLocal(text: string, context?: string): Promise<EncryptedSecretsFile> {
  const key = await getMasterKey(true);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  if (context) cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([
    cipher.update(text, "utf8"),
    cipher.final()
  ]);
  const encrypted: EncryptedSecretsFile = {
    schemaVersion: 1,
    algorithm: "aes-256-gcm",
    createdAt: new Date().toISOString(),
    payload: {
      iv: iv.toString("base64"),
      authTag: cipher.getAuthTag().toString("base64"),
      ciphertext: ciphertext.toString("base64")
    }
  };

  return encrypted;
}

async function saveSecrets(secrets: PlainSecretsFile): Promise<void> {
  await atomicWrite(getAppPaths().secretsFile, JSON.stringify(await encryptLocal(JSON.stringify(secrets))));
}

export async function upsertApiKey(secret: PlainSecret): Promise<void> {
  const secrets = await loadSecrets();
  const nextSecrets = secrets.secrets.filter(
    (item) => !(item.profileId === secret.profileId && item.providerId === secret.providerId)
  );
  nextSecrets.push(secret);
  await saveSecrets({ schemaVersion: 1, secrets: nextSecrets });
}

export async function getApiKey(profileId: string, providerId: string): Promise<string | null> {
  const secrets = await loadSecrets();
  return secrets.secrets.find((item) => item.profileId === profileId && item.providerId === providerId)?.value ?? null;
}

export async function deleteProfileSecrets(profileId: string): Promise<void> {
  const secrets = await loadSecrets();
  await saveSecrets({
    schemaVersion: 1,
    secrets: secrets.secrets.filter((item) => item.profileId !== profileId)
  });
}
