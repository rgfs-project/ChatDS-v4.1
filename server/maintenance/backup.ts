import { createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { z } from "zod";

export const BACKUP_FORMAT = "chatui-backup-v1";

const entrySchema = z.strictObject({
  path: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  size: z.number().int().min(0),
});

export const manifestSchema = z.strictObject({
  format: z.literal(BACKUP_FORMAT),
  createdAt: z.string(),
  entries: z.array(entrySchema),
});

export type BackupEntry = z.infer<typeof entrySchema>;
export type BackupManifest = z.infer<typeof manifestSchema>;

export class BackupError extends Error {
  readonly kind: "invalid" | "io" | "verification";
  constructor(kind: "invalid" | "io" | "verification", message: string) {
    super(message);
    this.name = "BackupError";
    this.kind = kind;
  }
}

const ALLOWED_TOP_LEVEL = new Set(["manifest.json", "files"]);
const SKIPPED = /(^|\/)\.?[^/]+\.tmp$/;

async function walk(root: string, relative = ""): Promise<string[]> {
  const directory = path.join(root, relative);
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const found: string[] = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith(".") && entry.name.endsWith(".tmp")) continue;
    const child = relative.length === 0 ? entry.name : `${relative}/${entry.name}`;
    if (SKIPPED.test(child) && entry.isFile()) continue;
    if (entry.isDirectory()) found.push(...(await walk(root, child)));
    else if (entry.isFile()) found.push(child);
  }
  return found;
}

function safeRelative(relative: string): string {
  const normalised = path.posix.normalize(relative);
  if (
    normalised.startsWith("/") ||
    normalised.startsWith("..") ||
    normalised.includes("../") ||
    normalised.length === 0
  ) {
    throw new BackupError("invalid", `refusing suspicious archive path: ${relative}`);
  }
  return normalised;
}

async function digest(file: string): Promise<{ sha256: string; size: number }> {
  const buffer = await fs.readFile(file);
  return {
    sha256: createHash("sha256").update(buffer).digest("hex"),
    size: buffer.byteLength,
  };
}

export async function createBackup(input: {
  dataDir: string;
  outDir: string;
  now?: Date;
}): Promise<{ manifest: BackupManifest; outDir: string }> {
  const files = await walk(input.dataDir);
  if (files.length === 0) {
    throw new BackupError("invalid", "the data directory is empty; there is nothing to back up");
  }
  const outDir = path.resolve(input.outDir);
  await fs.mkdir(path.join(outDir, "files"), { recursive: true, mode: 0o700 });

  const entries: BackupEntry[] = [];
  for (const relative of files) {
    const source = path.join(input.dataDir, relative);
    const target = path.join(outDir, "files", safeRelative(relative));
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.copyFile(source, target);
    const { sha256, size } = await digest(target);
    entries.push({ path: safeRelative(relative), sha256, size });
  }

  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    createdAt: (input.now ?? new Date()).toISOString(),
    entries: entries.sort((a, b) => a.path.localeCompare(b.path)),
  };
  await fs.writeFile(path.join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, {
    mode: 0o600,
  });
  return { manifest, outDir };
}

export async function verifyBackup(input: {
  backupDir: string;
}): Promise<{ manifest: BackupManifest; files: number; bytes: number }> {
  const backupDir = path.resolve(input.backupDir);
  let raw: string;
  try {
    raw = await fs.readFile(path.join(backupDir, "manifest.json"), "utf8");
  } catch {
    throw new BackupError("invalid", "manifest.json is missing from that directory");
  }
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch {
    throw new BackupError("invalid", "manifest.json is not valid JSON");
  }
  const parsed = manifestSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new BackupError(
      "invalid",
      `manifest.json does not match ${BACKUP_FORMAT}: ${parsed.error.issues[0]?.message ?? "unknown"}`,
    );
  }
  const manifest = parsed.data;

  const topLevel = await fs.readdir(backupDir);
  const unknownTopLevel = topLevel.filter((entry) => !ALLOWED_TOP_LEVEL.has(entry));
  if (unknownTopLevel.length > 0) {
    throw new BackupError(
      "verification",
      `refusing unknown entries in the backup: ${unknownTopLevel.join(", ")}`,
    );
  }

  const present = new Set(await walk(path.join(backupDir, "files")));
  const expected = new Set(manifest.entries.map((entry) => entry.path));

  for (const entry of manifest.entries) {
    if (!present.has(entry.path)) {
      throw new BackupError(
        "verification",
        `file listed in the manifest is missing: ${entry.path}`,
      );
    }
    const actual = await digest(path.join(backupDir, "files", entry.path));
    if (actual.size !== entry.size) {
      throw new BackupError("verification", `size mismatch for ${entry.path}`);
    }
    if (actual.sha256 !== entry.sha256) {
      throw new BackupError("verification", `checksum mismatch for ${entry.path}`);
    }
  }
  for (const file of present) {
    if (!expected.has(file)) {
      throw new BackupError("verification", `file is not listed in the manifest: ${file}`);
    }
  }

  return {
    manifest,
    files: manifest.entries.length,
    bytes: manifest.entries.reduce((total, entry) => total + entry.size, 0),
  };
}

export async function restoreBackup(input: {
  backupDir: string;
  dataDir: string;
  force?: boolean;
  now?: Date;
}): Promise<{ restored: number; displaced: string | null }> {
  const { manifest } = await verifyBackup({ backupDir: input.backupDir });
  const dataDir = path.resolve(input.dataDir);
  const stamp = (input.now ?? new Date()).toISOString().replace(/[:.]/g, "-");
  const staging = `${dataDir}.restore-${stamp}`;

  const existing = await walk(dataDir);
  let displaced: string | null = null;
  if (existing.length > 0) {
    if (input.force !== true) {
      throw new BackupError(
        "invalid",
        `${dataDir} is not empty; pass --force to move it aside and restore`,
      );
    }
    displaced = `${dataDir}.pre-restore-${stamp}`;
  }

  const backupRoot = path.resolve(input.backupDir);
  await fs.mkdir(staging, { recursive: true, mode: 0o700 });
  for (const entry of manifest.entries) {
    const source = path.join(backupRoot, "files", entry.path);
    const target = path.join(staging, entry.path);
    await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await fs.copyFile(source, target);
    await fs.chmod(target, 0o600);
  }

  if (displaced) await fs.rename(dataDir, displaced);
  await fs.rename(staging, dataDir);

  return { restored: manifest.entries.length, displaced };
}
