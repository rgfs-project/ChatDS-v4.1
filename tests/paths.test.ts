import { describe, expect, it } from "vitest";
import { DataPaths, PathError } from "@server/paths";

const paths = new DataPaths("/tmp/chatui-paths-test");
const USER = "0b7e7f1a-6f43-4c1c-9a54-1c0e4a2b3f11";
const CHAT = "9d4470b2-1f4e-4c3b-8a11-7c2d5e6f8a22";

describe("path construction", () => {
  it("INV-12: builds chat paths from canonical ids only", () => {
    expect(paths.chatFile(USER, CHAT)).toBe(`/tmp/chatui-paths-test/${USER}/chats/${CHAT}.md`);
    expect(paths.attachmentBlob(USER, CHAT)).toContain(`${USER}/attachments/${CHAT}/blob`);
  });

  it("INV-12: refuses ids that are not canonical UUIDv4", () => {
    for (const candidate of [
      "../../etc/passwd",
      "0B7E7F1A-6F43-4C1C-9A54-1C0E4A2B3F11",
      "0b7e7f1a-6f43-1c1c-9a54-1c0e4a2b3f11",
      "0b7e7f1a-6f43-4c1c-9a54",
      "",
    ]) {
      expect(() => paths.chatFile(USER, candidate)).toThrow(PathError);
    }
  });

  it("INV-12: keeps every resolved path inside the data directory", () => {
    const resolved = paths.userDir(USER);
    expect(resolved.startsWith("/tmp/chatui-paths-test/")).toBe(true);
  });

  it("INV-28: only accepts safe artifact file names", () => {
    expect(paths.artifactFile(USER, CHAT, "report.md")).toContain("artifacts");
    for (const name of ["../secret", "a/b.txt", ".hidden", "-flag", "name with spaces"]) {
      expect(() => paths.artifactFile(USER, CHAT, name)).toThrow(PathError);
    }
  });

  it("only accepts a hashed session id", () => {
    expect(() => paths.sessionFile("not-a-hash")).toThrow(PathError);
    expect(paths.sessionFile("a".repeat(64))).toContain(`${"a".repeat(64)}.json`);
  });

  it("only accepts a YYYY-MM audit month", () => {
    expect(paths.auditFile("2026-12")).toContain("2026-12.jsonl");
    expect(() => paths.auditFile("../../x")).toThrow(PathError);
  });
});
