import { z } from "zod";

export const preferenceSchema = z.strictObject({
  version: z.literal(1),
  theme: z.enum(["light", "dark", "system"]).default("system"),
  accent: z.enum(["ink", "blue", "violet", "teal", "amber"]).default("blue"),
  textSize: z.enum(["s", "m", "l"]).default("m"),
  reducedMotion: z.boolean().default(false),
  interactiveBlocks: z.enum(["auto", "always", "never"]).default("auto"),
});

export type Preferences = z.infer<typeof preferenceSchema>;

export const DEFAULT_PREFERENCES: Preferences = {
  version: 1,
  theme: "system",
  accent: "blue",
  textSize: "m",
  reducedMotion: false,
  interactiveBlocks: "auto",
};
