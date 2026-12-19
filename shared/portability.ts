import { z } from "zod";

export const EXPORT_FORMAT = "chatui-export";
export const EXPORT_VERSION = 1;
export const MAX_IMPORT_BYTES = 8 * 1024 * 1024;
export const MAX_IMPORT_CHATS = 500;

export const importChatSchema = z.strictObject({
  id: z.string().min(1).max(64),
  markdown: z.string().min(1).max(2_000_000),
});

export const importBundleSchema = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  version: z.literal(EXPORT_VERSION),
  exportedAt: z.string(),
  username: z.string().max(200).optional(),
  chats: z.array(importChatSchema).max(MAX_IMPORT_CHATS),
  memories: z.array(z.string().min(1).max(2000)).max(500).default([]),
});

export type ImportBundle = z.infer<typeof importBundleSchema>;

export const conflictResolutionSchema = z.enum(["skip", "overwrite", "copy"]);
export type ConflictResolution = z.infer<typeof conflictResolutionSchema>;

export interface ImportPreviewItem {
  id: string;
  title: string;
  messageCount: number;
  updatedAt: string;
  conflict: boolean;
  existingTitle: string | null;
}

export interface ImportPreviewDto {
  items: ImportPreviewItem[];
  rejected: { id: string; reason: string }[];
  memories: number;
}

export interface ImportResultDto {
  imported: number;
  overwritten: number;
  skipped: number;
  rejected: number;
  memoriesAdded: number;
}
