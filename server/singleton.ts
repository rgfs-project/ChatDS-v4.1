import type { AppConfig } from "@server/config";
import { loadConfig } from "@server/config";
import { AppContext } from "@server/context";

const CONTEXT_KEY = Symbol.for("chatui.appContext");

type Globals = typeof globalThis & {
  [CONTEXT_KEY]?: Promise<AppContext>;
};

export function getContext(config?: AppConfig): Promise<AppContext> {
  const globals = globalThis as Globals;
  if (!globals[CONTEXT_KEY]) {
    const resolved = config ?? loadConfig();
    globals[CONTEXT_KEY] = AppContext.create(resolved);
  }
  return globals[CONTEXT_KEY];
}

export async function getLoadedContext(): Promise<AppContext> {
  return getContext();
}
