import path from "node:path";
import express, { type RequestHandler } from "express";

export function createRequestHandler(): RequestHandler {
  let handler: ((req: unknown, res: unknown, next: unknown) => void) | null =
    null;
  const load = async () => {
    const mod = (await import(
      path.join(process.cwd(), "build/server/index.js")
    )) as { createRequestHandler: (build: unknown) => RequestHandler };
    return mod;
  };
  return async (req, res, next) => {
    if (!handler) {
      const mod = await load();
      const build = (await import(
        path.join(process.cwd(), "build/server/index.js")
      )) as unknown;
      handler = mod.createRequestHandler(build) as unknown as (
        req: unknown,
        res: unknown,
        next: unknown,
      ) => void;
    }
    void express;
    handler(req, res, next);
  };
}
