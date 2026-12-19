import { describe, expect, it } from "vitest";
import { sniffMediaType } from "@server/storage/attachments";
import { ApiError } from "@shared/errors";

const bytes = (...values: number[]): Uint8Array => new Uint8Array(values);

describe("upload sniffing", () => {
  it("INV-27: detects a PNG by its signature, not the declared type", () => {
    expect(
      sniffMediaType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "text/plain", "x.txt"),
    ).toEqual({ kind: "image", mediaType: "image/png" });
  });

  it("INV-27: detects GIF and WebP", () => {
    expect(sniffMediaType(new TextEncoder().encode("GIF89a...."), "text/plain", "a.gif").kind).toBe(
      "image",
    );
    const webp = new Uint8Array(12);
    webp.set(new TextEncoder().encode("RIFF"), 0);
    webp.set(new TextEncoder().encode("WEBP"), 8);
    expect(sniffMediaType(webp, "text/plain", "a.webp").mediaType).toBe("image/webp");
  });

  it("INV-27: refuses SVG however it is declared", () => {
    expect(() => sniffMediaType(bytes(0x3c), "image/svg+xml", "logo.png")).toThrow(ApiError);
    expect(() => sniffMediaType(bytes(0x3c), "text/plain", "logo.svg")).toThrow(ApiError);
    expect(() =>
      sniffMediaType(new TextEncoder().encode("<svg xmlns='...'>"), "image/png", "x.png"),
    ).toThrow(ApiError);
  });

  it("INV-27: refuses HTML however it is declared", () => {
    expect(() => sniffMediaType(bytes(0x3c), "text/html", "page.txt")).toThrow(ApiError);
    expect(() => sniffMediaType(bytes(0x3c), "text/plain", "page.html")).toThrow(ApiError);
    expect(() =>
      sniffMediaType(new TextEncoder().encode("<!doctype html><p>"), "application/json", "a.json"),
    ).toThrow(ApiError);
  });

  it("accepts text-like files and audio", () => {
    expect(
      sniffMediaType(new TextEncoder().encode("# notes"), "text/markdown", "notes.md"),
    ).toEqual({
      kind: "text",
      mediaType: "text/markdown",
    });
    const mp3 = new Uint8Array(4);
    mp3.set(new TextEncoder().encode("ID3"), 0);
    expect(sniffMediaType(mp3, "application/octet-stream", "voice.mp3").kind).toBe("audio");
  });

  it("downgrades an unknown text subtype to plain text", () => {
    expect(
      sniffMediaType(new TextEncoder().encode("hello"), "text/x-weird", "a.txt").mediaType,
    ).toBe("text/plain");
  });

  it("refuses a binary it cannot place", () => {
    expect(() =>
      sniffMediaType(bytes(0x00, 0x01, 0x02), "application/octet-stream", "blob.bin"),
    ).toThrow(ApiError);
  });
});
