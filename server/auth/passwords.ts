import { hash, verify } from "@node-rs/argon2";

const OPTIONS = {
  algorithm: 2,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(plain: string): Promise<string> {
  return hash(plain, OPTIONS);
}

export async function verifyPassword(digest: string, plain: string): Promise<boolean> {
  try {
    return await verify(digest, plain, OPTIONS);
  } catch {
    return false;
  }
}

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;

export function isAcceptablePassword(plain: string): boolean {
  return (
    plain.length >= PASSWORD_MIN_LENGTH &&
    plain.length <= PASSWORD_MAX_LENGTH &&
    !/[\r\n]/.test(plain)
  );
}
