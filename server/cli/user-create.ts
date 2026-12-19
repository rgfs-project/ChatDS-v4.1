import { createInterface } from "node:readline/promises";
import { getContext } from "@server/singleton";
import { hashPassword, isAcceptablePassword } from "@server/auth/passwords";
import { USERNAME_PATTERN, normaliseUsername, UsernameTakenError } from "@server/storage/users";
import { newId } from "@shared/ids";

function arg(name: string): string | null {
  const index = process.argv.indexOf(`--${name}`);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

async function readPassword(): Promise<string> {
  if (process.argv.includes("--password-stdin")) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8").trimEnd();
  }
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const value = await readline.question("Password (visible, min 10 characters): ");
    return value;
  } finally {
    readline.close();
  }
}

async function main(): Promise<void> {
  const rawUsername = arg("username");
  if (!rawUsername) {
    process.stderr.write(
      "usage: npm run user:create -- --username <name> [--admin] [--password-stdin]\n",
    );
    process.exit(1);
  }
  const username = normaliseUsername(rawUsername);
  if (!USERNAME_PATTERN.test(username)) {
    process.stderr.write("usernames use 3-32 characters: a-z, 0-9, dot, dash, underscore\n");
    process.exit(1);
  }
  const password = await readPassword();
  if (!isAcceptablePassword(password)) {
    process.stderr.write("passwords need at least 10 characters\n");
    process.exit(1);
  }

  const ctx = await getContext();
  const role = process.argv.includes("--admin") ? "admin" : "user";
  try {
    const record = await ctx.users.create({
      id: newId(),
      username,
      role,
      status: "active",
      passwordHash: await hashPassword(password),
    });
    process.stdout.write(`created ${record.role} "${record.username}" (${record.id})\n`);
  } catch (error) {
    if (error instanceof UsernameTakenError) {
      process.stderr.write(`username "${username}" is already taken\n`);
      process.exit(1);
    }
    throw error;
  }
  await ctx.shutdown();
  process.exit(0);
}

void main().catch((error: unknown) => {
  process.stderr.write(`failed: ${String(error)}\n`);
  process.exit(1);
});
