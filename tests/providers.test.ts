import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toPublicProvider } from "@server/providers/store";
import { parseModelResource } from "@server/providers/models";
import { providerConfigSchema } from "@server/providers/types";
import { ChatStore } from "@server/storage/chats";
import { DataPaths } from "@server/paths";
import { ApiError } from "@shared/errors";

const USER = "0b7e7f1a-6f43-4c1c-9a54-1c0e4a2b3f11";

describe("provider DTOs", () => {
  it("INV-04 / INV-25: never exposes a configured key, only whether one exists", () => {
    const provider = providerConfigSchema.parse({
      id: "local",
      name: "Local",
      kind: "openai-compatible",
      baseUrl: "http://127.0.0.1:8080/v1",
      apiKey: "sk-super-secret",
    });
    const publicProvider = toPublicProvider(provider);
    expect(publicProvider.hasKey).toBe(true);
    expect(JSON.stringify(publicProvider)).not.toContain("sk-super-secret");
    expect("apiKey" in publicProvider).toBe(false);

    const cleared = toPublicProvider({ ...provider, apiKey: null });
    expect(cleared.hasKey).toBe(false);
  });

  it("INV-18: only accepts a provider/model resource pair", () => {
    expect(parseModelResource("local/qwen3-8b")).toEqual({
      providerId: "local",
      modelId: "qwen3-8b",
    });
    expect(parseModelResource("local/meta-llama/Llama-3")).toEqual({
      providerId: "local",
      modelId: "meta-llama/Llama-3",
    });
    for (const bad of ["no-slash", "/leading", "trailing/"]) {
      expect(() => parseModelResource(bad)).toThrow(ApiError);
    }
  });
});

describe("derived index", () => {
  let dir: string;
  let paths: DataPaths;
  let chats: ChatStore;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "chatui-index-"));
    paths = new DataPaths(dir);
    chats = new ChatStore(paths);
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
  });

  it("INV-11: rebuilding from canonical files loses nothing", async () => {
    await chats.create(USER, {
      title: "Kept",
      temporary: false,
      projectId: null,
      modelId: null,
    });
    const first = await chats.rebuildIndex(USER);
    expect(first).toBe(1);
    const indexed = JSON.parse(await readFile(paths.indexPath(USER), "utf8")) as {
      chats: { title: string }[];
    };
    expect(indexed.chats[0]?.title).toBe("Kept");

    await rm(paths.indexPath(USER), { force: true });
    expect(await chats.rebuildIndex(USER)).toBe(1);
  });

  it("keeps temporary conversations out of the listing and sweeps them", async () => {
    await chats.create(USER, {
      title: "Permanent",
      temporary: false,
      projectId: null,
      modelId: null,
    });
    const temporary = await chats.create(USER, {
      title: "Temporary",
      temporary: true,
      projectId: null,
      modelId: null,
    });

    const listed = await chats.list(USER);
    expect(listed.map((chat) => chat.title)).toEqual(["Permanent"]);

    expect(await chats.sweepTemporary(USER)).toBe(1);
    expect(await chats.sweepTemporary(USER)).toBe(0);
    await expect(chats.load(USER, temporary.id)).rejects.toBeInstanceOf(ApiError);
    expect(await chats.list(USER)).toHaveLength(1);
  });
});
