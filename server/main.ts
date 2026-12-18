import express from "express";
import { createRequestHandler } from "./reactHandler.js";

const app = express();
app.all("/{*path}", createRequestHandler());

const port = Number(process.env.PORT ?? 3000);
app.listen(port, "127.0.0.1", () => {
  process.stdout.write(`listening on ${port}\n`);
});
