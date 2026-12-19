import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  BACKUP_FORMAT,
  BackupError,
  createBackup,
  restoreBackup,
  verifyBackup,
} from "@server/maintenance/backup";

let root: string;
let dataDir: string;

async function seed(): Promise<void> {
  await mkdir(path.join(dataDir, "chat-user", "chats"), { recursive: true });
  await mkdir(path.join(dataDir, "_system"), { recursive: true });
  await writeFile(
    path.join(dataDir, "chat-user", "chats", "conversation.md"),
    "---\nformatVersion: 1\n---\n\n<!-- cc:user id=0b7e7f1a-6f43-4c1c-9a54-1c0e4a2b3f11 -->\nhello\n",
    "utf8",
  );
  await writeFile(
    path.join(dataDir, "_system", "providers.json"),
    '{"version":1,"providers":[]}\n',
    "utf8",
  );
}

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "chatui-backup-"));
  dataDir = path.join(root, "data");
  await seed();
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
});

describe("backup and restore", () => {
  it("writes a manifest with a checksum per file", async () => {
    const outDir = path.join(root, "backup");
    const { manifest } = await createBackup({ dataDir, outDir });
    expect(manifest.format).toBe(BACKUP_FORMAT);
    expect(manifest.entries.map((entry) => entry.path)).toEqual([
      "_system/providers.json",
      "chat-user/chats/conversation.md",
    ]);
    for (const entry of manifest.entries) {
      expect(entry.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(entry.size).toBeGreaterThan(0);
    }
    const verified = await verifyBackup({ backupDir: outDir });
    expect(verified.files).toBe(2);
  });

  it("refuses to back up an empty data directory", async () => {
    const empty = path.join(root, "empty");
    await mkdir(empty, { recursive: true });
    await expect(
      createBackup({ dataDir: empty, outDir: path.join(root, "b2") }),
    ).rejects.toBeInstanceOf(BackupError);
  });

  it("detects a tampered file", async () => {
    const outDir = path.join(root, "backup");
    await createBackup({ dataDir, outDir });
    await writeFile(
      path.join(outDir, "files", "_system", "providers.json"),
      '{"version":1}\n',
      "utf8",
    );
    await expect(verifyBackup({ backupDir: outDir })).rejects.toThrow(/mismatch/);
  });

  it("refuses an archive with a file the manifest does not list", async () => {
    const outDir = path.join(root, "backup");
    await createBackup({ dataDir, outDir });
    await writeFile(path.join(outDir, "files", "extra.txt"), "surprise", "utf8");
    await expect(verifyBackup({ backupDir: outDir })).rejects.toThrow(/not listed/);
  });

  it("refuses an archive with an unknown top-level entry", async () => {
    const outDir = path.join(root, "backup");
    await createBackup({ dataDir, outDir });
    await writeFile(path.join(outDir, "payload.sh"), "echo hi", "utf8");
    await expect(verifyBackup({ backupDir: outDir })).rejects.toThrow(/unknown entries/);
  });

  it("refuses an unknown manifest format", async () => {
    const outDir = path.join(root, "backup");
    await createBackup({ dataDir, outDir });
    await writeFile(
      path.join(outDir, "manifest.json"),
      JSON.stringify({ format: "something-else", createdAt: "x", entries: [] }),
      "utf8",
    );
    await expect(verifyBackup({ backupDir: outDir })).rejects.toThrow(/does not match/);
  });

  it("restores into an empty directory byte for byte", async () => {
    const outDir = path.join(root, "backup");
    await createBackup({ dataDir, outDir });
    const target = path.join(root, "restored");
    const result = await restoreBackup({ backupDir: outDir, dataDir: target });
    expect(result.restored).toBe(2);
    const original = await readFile(path.join(dataDir, "_system", "providers.json"), "utf8");
    const restored = await readFile(path.join(target, "_system", "providers.json"), "utf8");
    expect(restored).toBe(original);
  });

  it("refuses to overwrite a non-empty data directory without force", async () => {
    const outDir = path.join(root, "backup");
    await createBackup({ dataDir, outDir });
    await expect(restoreBackup({ backupDir: outDir, dataDir })).rejects.toThrow(/not empty/);
  });

  it("moves the existing data aside when forced", async () => {
    const outDir = path.join(root, "backup");
    await createBackup({ dataDir, outDir });
    await writeFile(path.join(dataDir, "_system", "newer.json"), "{}\n", "utf8");
    const result = await restoreBackup({
      backupDir: outDir,
      dataDir,
      force: true,
      now: new Date("2026-12-18T23:30:00.000Z"),
    });
    expect(result.displaced).toContain("pre-restore");
    const restored = await readFile(path.join(dataDir, "_system", "providers.json"), "utf8");
    expect(restored).toContain('"providers"');
    const displaced = await readFile(
      path.join(result.displaced ?? "", "_system", "newer.json"),
      "utf8",
    );
    expect(displaced).toBe("{}\n");
  });
});
