import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createRequestHandler } from "react-router";
import { loadConfig, ConfigError } from "@server/config";
import { AppContext } from "@server/context";
import { createApiDispatcher } from "@server/api";
import { clientIpOf, sendWebResponse, toWebRequest } from "@server/http/bridge";
import { newNonce, securityHeaders } from "@server/http/security";

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = process.env.APP_ROOT ?? path.resolve(here, "..");

async function main(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof ConfigError) {
      process.stderr.write(`${error.message}\n`);
      process.exit(1);
    }
    throw error;
  }

  const ctx = await AppContext.create(config);
  await ctx.generations.recoverAtStartup();
  const api = createApiDispatcher(ctx);

  const buildModule = (await import(
    path.join(projectRoot, "build", "server", "index.js")
  )) as unknown;
  const ssrHandler = createRequestHandler(
    buildModule as Parameters<typeof createRequestHandler>[0],
    config.nodeEnv === "production" ? "production" : "development",
  );

  const app = express();
  app.disable("x-powered-by");
  if (config.trustProxy) app.set("trust proxy", true);

  app.use((req, res, next) => {
    const nonce = newNonce();
    const headers = securityHeaders(nonce);
    for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
    res.setHeader("x-csp-nonce", nonce);
    req.headers["x-csp-nonce"] = nonce;
    next();
  });

  app.use(
    "/assets",
    express.static(path.join(projectRoot, "build", "client", "assets"), {
      immutable: true,
      maxAge: "1y",
      index: false,
      fallthrough: false,
    }),
  );
  app.use(
    express.static(path.join(projectRoot, "build", "client"), {
      index: false,
      maxAge: "1h",
      fallthrough: true,
    }),
  );

  app.all("/api/{*rest}", async (req, res) => {
    const webRequest = toWebRequest(req, clientIpOf(req));
    const response = await api.handle(webRequest, clientIpOf(req));
    await sendWebResponse(response, res);
    ctx.logger.debug({ path: req.url, status: response.status }, "api request");
  });

  app.use(async (req, res, next) => {
    if (req.method !== "GET" && req.method !== "HEAD") {
      next();
      return;
    }
    const webRequest = toWebRequest(req, clientIpOf(req));
    const response = await ssrHandler(webRequest);
    await sendWebResponse(response, res);
  });

  app.use((_req, res) => {
    res.status(404).send("Not found");
  });

  const server = app.listen(config.port, config.host, () => {
    ctx.logger.info(
      { port: config.port, host: config.host, dataDir: config.dataDir },
      "server listening",
    );
  });

  const shutdown = () => {
    ctx.logger.info("shutting down");
    server.close(() => {
      void ctx.shutdown().then(() => process.exit(0));
    });
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

void main().catch((error: unknown) => {
  process.stderr.write(`failed to start: ${String(error)}\n`);
  process.exit(1);
});
