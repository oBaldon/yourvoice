import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";

import { parseStunUrls } from "./runtime-config.mjs";

const root = new URL("../dist/", import.meta.url).pathname;
const port = Number(process.env.WEB_PORT ?? "5173");
const host = process.env.WEB_HOST ?? "::";
const stunUrls = parseStunUrls(process.env.STUN_URLS);

const types = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".map", "application/json; charset=utf-8"],
]);

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://localhost");
  if (url.pathname === "/runtime-config.json") {
    const payload = JSON.stringify({ stunUrls });
    response.writeHead(200, {
      "content-type": "application/json; charset=utf-8",
      "content-length": Buffer.byteLength(payload),
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
    });
    response.end(payload);
    return;
  }

  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const normalized = normalize(requested).replace(/^(\.\.[/\\])+/, "");
  const path = join(root, normalized);

  if (!path.startsWith(root)) {
    response.writeHead(400).end();
    return;
  }

  try {
    const info = await stat(path);
    if (!info.isFile()) throw new Error("not-file");

    response.writeHead(200, {
      "content-type": types.get(extname(path)) ?? "application/octet-stream",
      "cache-control": extname(path) === ".html" ? "no-store" : "public, max-age=300",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "permissions-policy": "microphone=(self)",
      "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' ws://localhost:8080 ws://127.0.0.1:8080; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    });
    createReadStream(path).pipe(response);
  } catch {
    response.writeHead(404, {
      "content-type": "text/plain; charset=utf-8",
      "x-content-type-options": "nosniff",
    });
    response.end("Not found");
  }
});

server.listen(port, host, () => {
  console.log(JSON.stringify({ level: "info", event: "web.started", host, port }));
});
