import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { Duplex } from "node:stream";

import {
  PROTOCOL_VERSION,
  nextServerMessageId,
  parseClientMessage,
  type ErrorCode,
  type PeerDescriptor,
  type ServerMessage,
  type VersionInfo,
} from "@yourvoice/protocol";

import type { AppConfig } from "./config.js";
import { SlidingWindowRateLimiter } from "./rate-limit.js";
import { RoomStore, type RoomRecord } from "./room-store.js";
import { acceptWebSocket, type TextWebSocket } from "./websocket.js";

export interface ServerOptions {
  readonly buildVersion: string;
  readonly roomTtlMs?: number;
  readonly reconnectGraceMs?: number;
  readonly maxRooms?: number;
  readonly maxPeersPerRoom?: number;
  readonly maxWsPayloadBytes?: number;
  readonly rateLimitMessages?: number;
  readonly rateLimitWindowMs?: number;
}

interface BoundPeer {
  readonly roomId: string;
  readonly peerId: string;
}

const DEFAULTS = {
  roomTtlMs: 30 * 60_000,
  reconnectGraceMs: 15_000,
  maxRooms: 1_000,
  maxPeersPerRoom: 2,
  maxWsPayloadBytes: 16_384,
  rateLimitMessages: 120,
  rateLimitWindowMs: 10_000,
} as const;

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
  buildVersion: string,
): void {
  const method = request.method ?? "GET";

  if (method !== "GET") {
    sendJson(response, 405, {
      error: "method_not_allowed",
    });
    return;
  }

  const url = new URL(request.url ?? "/", "http://localhost");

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
      buildVersion,
    };

    sendJson(response, 200, version);
    return;
  }

  sendJson(response, 404, {
    error: "not_found",
  });
}

function peerDescriptors(room: RoomRecord): readonly PeerDescriptor[] {
  return [...room.peers.values()].map((peer) => ({
    peerId: peer.peerId,
    connected: peer.connected,
  }));
}

function peerKey(roomId: string, peerId: string): string {
  return `${roomId}:${peerId}`;
}

export function createRendezvousServer(
  options: ServerOptions,
): Server {
  const roomStore = new RoomStore({
    roomTtlMs: options.roomTtlMs ?? DEFAULTS.roomTtlMs,
    maxRooms: options.maxRooms ?? DEFAULTS.maxRooms,
    maxPeersPerRoom: options.maxPeersPerRoom ?? DEFAULTS.maxPeersPerRoom,
  });

  const reconnectGraceMs =
    options.reconnectGraceMs ?? DEFAULTS.reconnectGraceMs;
  const maxWsPayloadBytes =
    options.maxWsPayloadBytes ?? DEFAULTS.maxWsPayloadBytes;
  const rateLimitMessages =
    options.rateLimitMessages ?? DEFAULTS.rateLimitMessages;
  const rateLimitWindowMs =
    options.rateLimitWindowMs ?? DEFAULTS.rateLimitWindowMs;

  const sockets = new Map<string, TextWebSocket>();
  const disconnectTimers = new Map<string, NodeJS.Timeout>();

  const server = createServer((request, response) => {
    handleRequest(request, response, options.buildVersion);
  });

  function send(
    socket: TextWebSocket,
    message: ServerMessage,
  ): void {
    socket.sendJson(message);
  }

  function sendError(
    socket: TextWebSocket,
    code: ErrorCode,
    message: string,
    requestMessageId?: string,
  ): void {
    send(socket, {
      protocolVersion: PROTOCOL_VERSION,
      messageId: nextServerMessageId(),
      type: "error",
      payload: {
        ...(requestMessageId === undefined ? {} : { requestMessageId }),
        code,
        message,
      },
    });
  }

  function broadcastToRoom(
    roomId: string,
    message: ServerMessage,
    exceptPeerId?: string,
  ): void {
    const prefix = `${roomId}:`;

    for (const [key, socket] of sockets) {
      if (!key.startsWith(prefix)) {
        continue;
      }

      if (
        exceptPeerId !== undefined &&
        key === peerKey(roomId, exceptPeerId)
      ) {
        continue;
      }

      send(socket, message);
    }
  }

  function clearDisconnectTimer(roomId: string, peerId: string): void {
    const key = peerKey(roomId, peerId);
    const timer = disconnectTimers.get(key);

    if (timer !== undefined) {
      clearTimeout(timer);
      disconnectTimers.delete(key);
    }
  }

  function scheduleDisconnectRemoval(
    roomId: string,
    peerId: string,
  ): void {
    clearDisconnectTimer(roomId, peerId);

    const key = peerKey(roomId, peerId);
    const timer = setTimeout(() => {
      disconnectTimers.delete(key);

      const room = roomStore.getRoom(roomId);
      const peer = room?.peers.get(peerId);

      if (room === undefined || peer === undefined || peer.connected) {
        return;
      }

      // Seal the invite before freeing the slot; existing memberships can
      // still resume within their own grace periods.
      room.acceptingJoins = false;
      roomStore.removePeer(roomId, peerId);

      broadcastToRoom(roomId, {
        protocolVersion: PROTOCOL_VERSION,
        messageId: nextServerMessageId(),
        type: "peer.left",
        payload: {
          roomId,
          peerId,
          reason: "disconnect_timeout",
        },
      });
    }, reconnectGraceMs);

    timer.unref();
    disconnectTimers.set(key, timer);
  }

  server.on(
    "upgrade",
    (
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
    ) => {
      const url = new URL(request.url ?? "/", "http://localhost");

      if (url.pathname !== "/ws") {
        socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n");
        return;
      }

      let boundPeer: BoundPeer | null = null;
      const seenMessageIds = new Set<string>();
      const seenOrder: string[] = [];
      const rateLimiter = new SlidingWindowRateLimiter(
        rateLimitMessages,
        rateLimitWindowMs,
      );

      let websocket: TextWebSocket | null = null;

      const onClose = (): void => {
        if (boundPeer === null) {
          return;
        }

        const { roomId, peerId } = boundPeer;
        const key = peerKey(roomId, peerId);

        if (sockets.get(key) === websocket) {
          sockets.delete(key);
        }

        if (roomStore.markDisconnected(roomId, peerId)) {
          scheduleDisconnectRemoval(roomId, peerId);
        }
      };

      websocket = acceptWebSocket(request, socket, head, {
        maxPayloadBytes: maxWsPayloadBytes,
        onClose,
        onText(text) {
          if (websocket === null) {
            return;
          }

          if (!rateLimiter.allow()) {
            sendError(websocket, "rate_limited", "Message rate limit exceeded");
            websocket.close(1008, "rate_limited");
            return;
          }

          let raw: unknown;

          try {
            raw = JSON.parse(text);
          } catch {
            sendError(websocket, "invalid_message", "Message must be valid JSON");
            return;
          }

          const parsed = parseClientMessage(raw);

          if (!parsed.ok) {
            sendError(websocket, parsed.code, parsed.message);
            return;
          }

          const requestMessageId = parsed.message.messageId;

          if (seenMessageIds.has(requestMessageId)) {
            sendError(
              websocket,
              "duplicate_message",
              "messageId was already processed on this connection",
              requestMessageId,
            );
            return;
          }

          seenMessageIds.add(requestMessageId);
          seenOrder.push(requestMessageId);

          if (seenOrder.length > 256) {
            const oldest = seenOrder.shift();
            if (oldest !== undefined) {
              seenMessageIds.delete(oldest);
            }
          }

          switch (parsed.message.type) {
            case "signal.ping": {
              send(websocket, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "signal.pong",
                payload: {
                  nonce: parsed.message.payload.nonce,
                },
              });
              return;
            }

            case "room.create": {
              if (boundPeer !== null) {
                sendError(
                  websocket,
                  "invalid_state",
                  "Connection is already bound to a peer",
                  requestMessageId,
                );
                return;
              }

              const created = roomStore.createRoom();

              if (created === null) {
                sendError(
                  websocket,
                  "capacity_exceeded",
                  "Rendezvous room capacity reached",
                  requestMessageId,
                );
                return;
              }

              const { room, peer } = created;
              boundPeer = {
                roomId: room.roomId,
                peerId: peer.peerId,
              };
              sockets.set(peerKey(room.roomId, peer.peerId), websocket);

              send(websocket, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "room.created",
                payload: {
                  roomId: room.roomId,
                  peerId: peer.peerId,
                  sessionToken: peer.sessionToken,
                  expiresAt: new Date(room.expiresAt).toISOString(),
                },
              });
              return;
            }

            case "room.join": {
              if (boundPeer !== null) {
                sendError(
                  websocket,
                  "invalid_state",
                  "Connection is already bound to a peer",
                  requestMessageId,
                );
                return;
              }

              const joined = roomStore.joinRoom(parsed.message.payload.roomId);

              if (!joined.ok) {
                sendError(
                  websocket,
                  joined.reason,
                  joined.reason === "room_full"
                    ? roomStore.hasDisconnectedPeer(parsed.message.payload.roomId)
                      ? "Previous participant is reconnecting; retry in a few seconds"
                      : "Room participant limit reached"
                    : "Room does not exist or has expired",
                  requestMessageId,
                );
                return;
              }

              const { room, peer } = joined;
              boundPeer = {
                roomId: room.roomId,
                peerId: peer.peerId,
              };
              sockets.set(peerKey(room.roomId, peer.peerId), websocket);

              send(websocket, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "room.joined",
                payload: {
                  roomId: room.roomId,
                  peerId: peer.peerId,
                  sessionToken: peer.sessionToken,
                  expiresAt: new Date(room.expiresAt).toISOString(),
                  peers: peerDescriptors(room),
                },
              });

              broadcastToRoom(
                room.roomId,
                {
                  protocolVersion: PROTOCOL_VERSION,
                  messageId: nextServerMessageId(),
                  type: "peer.joined",
                  payload: {
                    roomId: room.roomId,
                    peer: {
                      peerId: peer.peerId,
                      connected: true,
                    },
                  },
                },
                peer.peerId,
              );
              return;
            }

            case "room.resume": {
              if (boundPeer !== null) {
                sendError(
                  websocket,
                  "invalid_state",
                  "Connection is already bound to a peer",
                  requestMessageId,
                );
                return;
              }

              const resumed = roomStore.resumePeer(
                parsed.message.payload.roomId,
                parsed.message.payload.peerId,
                parsed.message.payload.sessionToken,
              );

              if (!resumed.ok) {
                sendError(
                  websocket,
                  resumed.reason,
                  resumed.reason === "room_not_found"
                    ? "Room does not exist or has expired"
                    : "Resume credentials were rejected",
                  requestMessageId,
                );
                return;
              }

              const { room, peer } = resumed;
              const key = peerKey(room.roomId, peer.peerId);
              const previousSocket = sockets.get(key);

              if (previousSocket !== undefined && previousSocket !== websocket) {
                previousSocket.close(1008, "session_replaced");
                peer.connected = true;
                peer.disconnectedAt = null;
              }

              clearDisconnectTimer(room.roomId, peer.peerId);
              boundPeer = {
                roomId: room.roomId,
                peerId: peer.peerId,
              };
              sockets.set(key, websocket);

              send(websocket, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "room.resumed",
                payload: {
                  roomId: room.roomId,
                  peerId: peer.peerId,
                  sessionToken: peer.sessionToken,
                  expiresAt: new Date(room.expiresAt).toISOString(),
                  peers: peerDescriptors(room),
                  acceptingJoins: room.acceptingJoins,
                },
              });
              return;
            }

            case "rtc.offer":
            case "rtc.answer": {
              if (
                boundPeer === null ||
                boundPeer.roomId !== parsed.message.payload.roomId
              ) {
                sendError(
                  websocket,
                  "forbidden",
                  "Connection is not a member of this room",
                  requestMessageId,
                );
                return;
              }

              const room = roomStore.getRoom(boundPeer.roomId);
              const targetPeer = room?.peers.get(parsed.message.payload.targetPeerId);

              if (
                room === undefined ||
                targetPeer === undefined ||
                !targetPeer.connected ||
                parsed.message.payload.targetPeerId === boundPeer.peerId
              ) {
                sendError(
                  websocket,
                  "peer_not_found",
                  "Target peer is not connected to this room",
                  requestMessageId,
                );
                return;
              }

              const targetSocket = sockets.get(
                peerKey(room.roomId, parsed.message.payload.targetPeerId),
              );

              if (targetSocket === undefined) {
                sendError(
                  websocket,
                  "peer_not_found",
                  "Target peer is not connected to this room",
                  requestMessageId,
                );
                return;
              }

              send(targetSocket, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: parsed.message.type,
                payload: {
                  roomId: room.roomId,
                  fromPeerId: boundPeer.peerId,
                  sdp: parsed.message.payload.sdp,
                },
              });
              return;
            }

            case "ice.candidate": {
              if (
                boundPeer === null ||
                boundPeer.roomId !== parsed.message.payload.roomId
              ) {
                sendError(
                  websocket,
                  "forbidden",
                  "Connection is not a member of this room",
                  requestMessageId,
                );
                return;
              }

              const room = roomStore.getRoom(boundPeer.roomId);
              const targetPeer = room?.peers.get(parsed.message.payload.targetPeerId);

              if (
                room === undefined ||
                targetPeer === undefined ||
                !targetPeer.connected ||
                parsed.message.payload.targetPeerId === boundPeer.peerId
              ) {
                sendError(
                  websocket,
                  "peer_not_found",
                  "Target peer is not connected to this room",
                  requestMessageId,
                );
                return;
              }

              const targetSocket = sockets.get(
                peerKey(room.roomId, parsed.message.payload.targetPeerId),
              );

              if (targetSocket === undefined) {
                sendError(
                  websocket,
                  "peer_not_found",
                  "Target peer is not connected to this room",
                  requestMessageId,
                );
                return;
              }

              send(targetSocket, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "ice.candidate",
                payload: {
                  roomId: room.roomId,
                  fromPeerId: boundPeer.peerId,
                  candidate: parsed.message.payload.candidate,
                },
              });
              return;
            }

            case "peer.leave": {
              if (
                boundPeer === null ||
                boundPeer.roomId !== parsed.message.payload.roomId
              ) {
                sendError(
                  websocket,
                  "forbidden",
                  "Connection is not a member of this room",
                  requestMessageId,
                );
                return;
              }

              const leaving = boundPeer;
              clearDisconnectTimer(leaving.roomId, leaving.peerId);
              roomStore.removePeer(leaving.roomId, leaving.peerId);
              sockets.delete(peerKey(leaving.roomId, leaving.peerId));
              boundPeer = null;

              send(websocket, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "ack",
                payload: {
                  requestMessageId,
                },
              });

              broadcastToRoom(leaving.roomId, {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "peer.left",
                payload: {
                  roomId: leaving.roomId,
                  peerId: leaving.peerId,
                  reason: "leave",
                },
              });
              return;
            }

            case "room.close": {
              if (
                boundPeer === null ||
                boundPeer.roomId !== parsed.message.payload.roomId
              ) {
                sendError(
                  websocket,
                  "forbidden",
                  "Connection is not a member of this room",
                  requestMessageId,
                );
                return;
              }

              const room = roomStore.getRoom(boundPeer.roomId);

              if (
                room === undefined ||
                room.hostPeerId !== boundPeer.peerId
              ) {
                sendError(
                  websocket,
                  "forbidden",
                  "Only the room host may close the room",
                  requestMessageId,
                );
                return;
              }

              roomStore.closeRoom(room.roomId);

              const event: ServerMessage = {
                protocolVersion: PROTOCOL_VERSION,
                messageId: nextServerMessageId(),
                type: "room.closed",
                payload: {
                  roomId: room.roomId,
                  reason: "host_closed",
                },
              };

              broadcastToRoom(room.roomId, event);

              const prefix = `${room.roomId}:`;

              for (const [key, peerSocket] of [...sockets]) {
                if (!key.startsWith(prefix)) {
                  continue;
                }
                sockets.delete(key);
                peerSocket.close(1000, "room_closed");
              }

              return;
            }
          }
        },
      });
    },
  );

  const expirationTimer = setInterval(() => {
    const expiredRoomIds = roomStore.expireRooms();

    for (const roomId of expiredRoomIds) {
      const event: ServerMessage = {
        protocolVersion: PROTOCOL_VERSION,
        messageId: nextServerMessageId(),
        type: "room.closed",
        payload: {
          roomId,
          reason: "expired",
        },
      };

      broadcastToRoom(roomId, event);

      const prefix = `${roomId}:`;
      for (const [key, peerSocket] of [...sockets]) {
        if (key.startsWith(prefix)) {
          sockets.delete(key);
          peerSocket.close(1000, "room_expired");
        }
      }
    }
  }, Math.min(options.roomTtlMs ?? DEFAULTS.roomTtlMs, 30_000));

  expirationTimer.unref();

  server.once("close", () => {
    clearInterval(expirationTimer);
    for (const timer of disconnectTimers.values()) {
      clearTimeout(timer);
    }
    disconnectTimers.clear();

    for (const socket of sockets.values()) {
      socket.close(1001, "server_shutdown");
    }
    sockets.clear();
  });

  return server;
}

export function serverOptionsFromConfig(
  config: AppConfig,
): ServerOptions {
  return {
    buildVersion: config.buildVersion,
    roomTtlMs: config.roomTtlMs,
    reconnectGraceMs: config.reconnectGraceMs,
    maxRooms: config.maxRooms,
    maxPeersPerRoom: config.maxPeersPerRoom,
    maxWsPayloadBytes: config.maxWsPayloadBytes,
    rateLimitMessages: config.rateLimitMessages,
    rateLimitWindowMs: config.rateLimitWindowMs,
  };
}
