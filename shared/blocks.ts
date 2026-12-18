import { z } from "zod";

export const MAX_BLOCKS = 20;
const MAX_TEXT = 2000;
const MAX_SHORT = 200;

const shortText = z.string().min(1).max(MAX_SHORT);
const bodyText = z.string().min(1).max(MAX_TEXT);

export const cardBlock = z.strictObject({
  kind: z.literal("card"),
  title: shortText,
  body: bodyText,
  footer: z.string().max(MAX_SHORT).optional(),
});

export const stepsBlock = z.strictObject({
  kind: z.literal("steps"),
  items: z
    .array(
      z.strictObject({
        label: shortText,
        detail: z.string().max(MAX_TEXT).optional(),
        status: z.enum(["todo", "doing", "done"]).default("todo"),
      }),
    )
    .min(1)
    .max(12),
});

export const tabsBlock = z.strictObject({
  kind: z.literal("tabs"),
  tabs: z
    .array(z.strictObject({ label: shortText, content: bodyText }))
    .min(2)
    .max(8),
});

export const quizBlock = z.strictObject({
  kind: z.literal("quiz"),
  question: bodyText,
  options: z.array(shortText).min(2).max(6),
  answerIndex: z.number().int().min(0).max(5),
  explanation: z.string().max(MAX_TEXT).optional(),
});

export const chartBlock = z.strictObject({
  kind: z.literal("chart"),
  title: shortText,
  series: z
    .array(
      z.strictObject({
        label: shortText,
        value: z.number().finite(),
      }),
    )
    .min(1)
    .max(30),
  unit: z.string().max(16).optional(),
});

export const blockSchema = z.discriminatedUnion("kind", [
  cardBlock,
  stepsBlock,
  tabsBlock,
  quizBlock,
  chartBlock,
]);

export const blocksPayloadSchema = z.strictObject({
  blocks: z.array(blockSchema).min(1).max(MAX_BLOCKS),
});

export type Block = z.infer<typeof blockSchema>;
export type BlocksPayload = z.infer<typeof blocksPayloadSchema>;

export type BlocksResult = { ok: true; blocks: Block[] } | { ok: false; reason: string };

export function parseBlocks(source: string): BlocksResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(source);
  } catch {
    return { ok: false, reason: "this block is not valid JSON" };
  }
  const result = blocksPayloadSchema.safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue?.path.join(".") ?? "blocks";
    return {
      ok: false,
      reason: `${where}: ${issue?.message ?? "does not match the block schema"}`,
    };
  }
  for (const [index, block] of result.data.blocks.entries()) {
    if (block.kind === "quiz" && block.answerIndex >= block.options.length) {
      return {
        ok: false,
        reason: `blocks.${index}.answerIndex: there is no option at that position`,
      };
    }
  }
  return { ok: true, blocks: result.data.blocks };
}

export const PREVIEW_LANGUAGES = new Set(["html", "svg"]);

export function isPreviewLanguage(language: string): boolean {
  return PREVIEW_LANGUAGES.has(language.toLowerCase());
}

const PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:";

export function previewDocument(markup: string, language: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">`;
  if (language.toLowerCase() === "svg") {
    return `<!doctype html><html><head>${meta}<style>html,body{margin:0;display:grid;place-items:center;min-height:100vh;background:transparent}svg{max-width:100%;height:auto}</style></head><body>${markup}</body></html>`;
  }
  return `<!doctype html><html><head>${meta}<style>html,body{margin:0;padding:12px;font:14px/1.55 ui-sans-serif,system-ui,sans-serif;color:#0d0d0d;background:#fff}</style></head><body>${markup}</body></html>`;
}
