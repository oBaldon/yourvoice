import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

import {
  PROTOCOL_VERSION,
  type VersionInfo,
} from "@yourvoice/protocol";

export interface ServerOptions {
  readonly buildVersion: string;
}

function sendJson(
  response: ServerResponse,
  statusCode: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);

  response.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(payload),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });

  response.end(payload);
}

function handleRequest(
  request: IncomingMessage,
  response: ServerResponse,
  options: ServerOptions,
): void {
  const method = request.method ?? "GET";

  if (method !== "GET") {
    sendJson(response, 405, {
      error: "method_not_allowed",
    });
    return;
  }

  const url = new URL(
    request.url ?? "/",
    "http://localhost",
  );

  if (url.pathname === "/health") {
    sendJson(response, 200, {
      status: "ok",
    });
    return;
  }

  if (url.pathname === "/version") {
    const version: VersionInfo = {
      service: "rendezvous",
      protocolVersion: PROTOCOL_VERSION,
      buildVersion: options.buildVersion,
    };

    sendJson(response, 200, version);
    return;
  }

  sendJson(response, 404, {
    error: "not_found",
  });
}

export function createRendezvousServer(
  options: ServerOptions,
) {
  return createServer((request, response) => {
    handleRequest(request, response, options);
  });
}