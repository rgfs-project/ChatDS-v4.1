import { ApiError, jsonResponse } from "@shared/errors";
import { MAX_IMPORT_BYTES, conflictResolutionSchema } from "@shared/portability";
import type { AppContext } from "@server/context";
import type { ApiState, RouteDef } from "@server/api/router";
import { parseBody, readJsonBody } from "@server/api/router";
import {
  applyImport,
  buildExport,
  parseBundle,
  previewImport,
} from "@server/maintenance/portability";

function requireUser(state: ApiState) {
  if (!state.user) throw new ApiError("UNAUTHENTICATED", "Sign in to continue");
  return state.user;
}

async function readBundleFrom(state: ApiState) {
  const body = await readJsonBody(state.request, MAX_IMPORT_BYTES);
  const envelope = body as { bundle?: unknown; resolution?: unknown };
  if (envelope === null || typeof envelope !== "object" || !("bundle" in envelope)) {
    throw new ApiError("VALIDATION", 'Send the export file as the "bundle" field');
  }
  return { bundle: parseBundle(envelope.bundle), resolution: envelope.resolution };
}

export function createPortabilityRoutes(ctx: AppContext): RouteDef[] {
  return [
    {
      method: "GET",
      path: "/api/export",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const bundle = await buildExport(ctx, user.id);
        const stamp = new Date().toISOString().slice(0, 10);
        return new Response(JSON.stringify(bundle, null, 2), {
          headers: {
            "content-type": "application/json; charset=utf-8",
            "content-disposition": `attachment; filename="chatui-export-${stamp}.json"`,
            "cache-control": "no-store",
          },
        });
      },
    },
    {
      method: "POST",
      path: "/api/import/preview",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const { bundle } = await readBundleFrom(state);
        return jsonResponse({ preview: await previewImport(ctx, user.id, bundle) });
      },
    },
    {
      method: "POST",
      path: "/api/import",
      auth: "user",
      handler: async (state) => {
        const user = requireUser(state);
        const { bundle, resolution } = await readBundleFrom(state);
        const mode = parseBody(
          conflictResolutionSchema.optional().transform((value) => value ?? "skip"),
          resolution,
        );
        const result = await applyImport(ctx, user.id, bundle, mode);
        await ctx.audit
          .append({
            actorId: user.id,
            actorUsername: user.username,
            action: "data.import",
            target: user.id,
            detail: `imported ${result.imported}, overwritten ${result.overwritten}, skipped ${result.skipped}`,
          })
          .catch(() => undefined);
        return jsonResponse({ result });
      },
    },
  ];
}
