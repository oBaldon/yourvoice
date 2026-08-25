import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { TextDecoder } from "node:util";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });

export interface TextWebSocketOptions {
  readonly maxPayloadBytes: number;
  readonly onText: (text: string) => void;
  readonly onClose: () => void;
}

export class TextWebSocket {
  readonly #socket: Duplex;
  readonly #maxPayloadBytes: number;
  readonly #onText: (text: string) => void;
  readonly #onClose: () => void;
  #buffer = Buffer.alloc(0);
  #closed = false;

  constructor(socket: Duplex, head: Buffer, options: TextWebSocketOptions) {
    this.#socket = socket;
    this.#maxPayloadBytes = options.maxPayloadBytes;
    this.#onText = options.onText;
    this.#onClose = options.onClose;

    socket.on("data", (chunk: Buffer) => this.#onData(chunk));
    socket.once("close", () => this.#handleClose());
    socket.once("error", () => this.#handleClose());

    if (head.length > 0) {
      this.#onData(head);
    }
  }

  sendJson(value: unknown): void {
    if (this.#closed) {
      return;
    }

    const payload = Buffer.from(JSON.stringify(value), "utf8");
    this.#socket.write(encodeServerFrame(0x1, payload));
  }

  close(code = 1000, reason = ""): void {
    if (this.#closed) {
      return;
    }

    const reasonBuffer = Buffer.from(reason, "utf8").subarray(0, 123);
    const payload = Buffer.allocUnsafe(2 + reasonBuffer.length);
    payload.writeUInt16BE(code, 0);
    reasonBuffer.copy(payload, 2);

    this.#closed = true;
    this.#socket.end(encodeServerFrame(0x8, payload));
    this.#onClose();
  }

  #onData(chunk: Buffer): void {
    if (this.#closed) {
      return;
    }

    this.#buffer = Buffer.concat([this.#buffer, chunk]);

    while (this.#buffer.length >= 2) {
      const first = this.#buffer[0] ?? 0;
      const second = this.#buffer[1] ?? 0;
      const fin = (first & 0x80) !== 0;
      const reservedBits = first & 0x70;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let payloadLength = second & 0x7f;
      let offset = 2;

      if (!fin || !masked || reservedBits !== 0) {
        this.close(1002, "protocol_error");
        return;
      }

      if (payloadLength === 126) {
        if (this.#buffer.length < 4) {
          return;
        }
        payloadLength = this.#buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLength === 127) {
        if (this.#buffer.length < 10) {
          return;
        }

        const high = this.#buffer.readUInt32BE(2);
        const low = this.#buffer.readUInt32BE(6);

        if (high !== 0) {
          this.close(1009, "payload_too_large");
          return;
        }

        payloadLength = low;
        offset = 10;
      }

      if (opcode >= 0x8 && payloadLength > 125) {
        this.close(1002, "protocol_error");
        return;
      }

      if (payloadLength > this.#maxPayloadBytes) {
        this.close(1009, "payload_too_large");
        return;
      }

      const frameLength = offset + 4 + payloadLength;

      if (this.#buffer.length < frameLength) {
        return;
      }

      const mask = this.#buffer.subarray(offset, offset + 4);
      offset += 4;

      const payload = Buffer.from(
        this.#buffer.subarray(offset, offset + payloadLength),
      );

      this.#buffer = this.#buffer.subarray(frameLength);

      for (let index = 0; index < payload.length; index += 1) {
        payload[index] = (payload[index] ?? 0) ^ (mask[index % 4] ?? 0);
      }

      if (opcode === 0x8) {
        this.close();
        return;
      }

      if (opcode === 0x9) {
        this.#socket.write(encodeServerFrame(0xA, payload));
        continue;
      }

      if (opcode === 0xA) {
        continue;
      }

      if (opcode !== 0x1) {
        this.close(1003, "text_only");
        return;
      }

      try {
        this.#onText(UTF8_DECODER.decode(payload));
      } catch {
        this.close(1007, "invalid_utf8");
        return;
      }
    }
  }

  #handleClose(): void {
    if (this.#closed) {
      return;
    }

    this.#closed = true;
    this.#onClose();
  }
}

export function acceptWebSocket(
  request: IncomingMessage,
  socket: Duplex,
  head: Buffer,
  options: TextWebSocketOptions,
): TextWebSocket | null {
  const connection = request.headers.connection?.toLowerCase() ?? "";
  const upgrade = request.headers.upgrade?.toLowerCase();
  const key = request.headers["sec-websocket-key"];
  const version = request.headers["sec-websocket-version"];

  const decodedKey = typeof key === "string"
    ? Buffer.from(key, "base64")
    : Buffer.alloc(0);

  if (
    request.method !== "GET" ||
    upgrade !== "websocket" ||
    !connection.split(",").map((value) => value.trim()).includes("upgrade") ||
    typeof key !== "string" ||
    decodedKey.length !== 16 ||
    version !== "13"
  ) {
    socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return null;
  }

  const accept = createHash("sha1")
    .update(key + WS_GUID)
    .digest("base64");

  socket.write(
    [
      "HTTP/1.1 101 Switching Protocols",
      "Upgrade: websocket",
      "Connection: Upgrade",
      `Sec-WebSocket-Accept: ${accept}`,
      "\r\n",
    ].join("\r\n"),
  );

  return new TextWebSocket(socket, head, options);
}

function encodeServerFrame(opcode: number, payload: Buffer): Buffer {
  const first = 0x80 | opcode;

  if (payload.length < 126) {
    return Buffer.concat([Buffer.from([first, payload.length]), payload]);
  }

  if (payload.length <= 0xffff) {
    const header = Buffer.allocUnsafe(4);
    header[0] = first;
    header[1] = 126;
    header.writeUInt16BE(payload.length, 2);
    return Buffer.concat([header, payload]);
  }

  const header = Buffer.allocUnsafe(10);
  header[0] = first;
  header[1] = 127;
  header.writeUInt32BE(0, 2);
  header.writeUInt32BE(payload.length, 6);
  return Buffer.concat([header, payload]);
}
