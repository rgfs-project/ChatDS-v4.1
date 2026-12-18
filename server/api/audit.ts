import type { AppContext } from "@server/context";
import type { AuditEntry } from "@server/storage/audit";

export async function recordAudit(
  ctx: AppContext,
  entry: Omit<AuditEntry, "at">,
): Promise<void> {
  try {
    await ctx.audit.append(entry);
  } catch (error) {
    ctx.logger.warn({ error: String(error) }, "failed to append audit entry");
  }
}
