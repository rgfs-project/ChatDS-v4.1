import path from "node:path";
import { loadConfig } from "@server/config";
import { BackupError, createBackup, restoreBackup, verifyBackup } from "@server/maintenance/backup";

function arg(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function usage(): never {
  process.stderr.write(
    [
      "usage:",
      "  npm run backup -- [backup] [--out <dir>] [--data-dir <dir>]",
      "  npm run backup -- verify --from <dir>",
      "  npm run backup -- restore --from <dir> [--data-dir <dir>] [--force]",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

async function main(): Promise<void> {
  const command =
    process.argv[2]?.startsWith("--") || !process.argv[2] ? "backup" : process.argv[2];
  const config = loadConfig();
  const dataDir = arg("data-dir") ?? config.dataDir;

  if (command === "backup") {
    const outDir = arg("out") ?? path.join(process.cwd(), "backups", `chatui-${timestamp()}`);
    const { manifest } = await createBackup({ dataDir, outDir });
    const bytes = manifest.entries.reduce((total, entry) => total + entry.size, 0);
    process.stdout.write(
      `backed up ${manifest.entries.length} files (${bytes} bytes) to ${outDir}\n`,
    );
    return;
  }

  if (command === "verify") {
    const from = arg("from");
    if (!from) usage();
    const result = await verifyBackup({ backupDir: from });
    process.stdout.write(
      `verified ${result.files} files (${result.bytes} bytes), created ${result.manifest.createdAt}\n`,
    );
    return;
  }

  if (command === "restore") {
    const from = arg("from");
    if (!from) usage();
    const result = await restoreBackup({
      backupDir: from,
      dataDir,
      force: flag("force"),
    });
    process.stdout.write(`restored ${result.restored} files into ${dataDir}\n`);
    if (result.displaced) {
      process.stdout.write(`previous data moved to ${result.displaced}\n`);
    }
    return;
  }

  usage();
}

void main().catch((error: unknown) => {
  if (error instanceof BackupError) {
    process.stderr.write(`${error.message}\n`);
    process.exit(error.kind === "verification" ? 2 : 1);
  }
  process.stderr.write(`backup failed: ${String(error)}\n`);
  process.exit(1);
});
