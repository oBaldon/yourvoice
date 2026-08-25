export const PROTOCOL_VERSION = "0.2.0" as const;

export type ProtocolVersion = typeof PROTOCOL_VERSION;

export const CLIENT_MESSAGE_TYPES = [
  "room.create",
  "room.join",
  "room.resume",
  "peer.leave",
  "room.close",
] as const;

export type ClientMessageType = (typeof CLIENT_MESSAGE_TYPES)[number];

export const SERVER_MESSAGE_TYPES = [
  "room.created",
  "room.joined",
  "room.resumed",
  "peer.joined",
  "peer.left",
  "room.closed",
  "ack",
  "error",
] as const;

export type ServerMessageType = (typeof SERVER_MESSAGE_TYPES)[number];

export type ErrorCode =
  | "invalid_message"
  | "unsupported_protocol"
  | "payload_too_large"
  | "rate_limited"
  | "duplicate_message"
  | "invalid_state"
  | "room_not_found"
  | "room_full"
  | "capacity_exceeded"
  | "resume_rejected"
  | "forbidden"
  | "internal_error";

export interface VersionInfo {
  readonly service: "rendezvous";
  readonly protocolVersion: ProtocolVersion;
  readonly buildVersion: string;
}

interface EnvelopeBase<TType extends string, TPayload> {
  readonly protocolVersion: ProtocolVersion;
  readonly messageId: string;
  readonly type: TType;
  readonly payload: TPayload;
}

export interface RoomCreatePayload {
  readonly clientLabel?: string;
}

export interface RoomJoinPayload {
  readonly roomId: string;
  readonly clientLabel?: string;
}

export interface RoomResumePayload {
  readonly roomId: string;
  readonly peerId: string;
  readonly sessionToken: string;
}

export interface PeerLeavePayload {
  readonly roomId: string;
}

export interface RoomClosePayload {
  readonly roomId: string;
}

export type RoomCreateMessage = EnvelopeBase<"room.create", RoomCreatePayload>;
export type RoomJoinMessage = EnvelopeBase<"room.join", RoomJoinPayload>;
export type RoomResumeMessage = EnvelopeBase<"room.resume", RoomResumePayload>;
export type PeerLeaveMessage = EnvelopeBase<"peer.leave", PeerLeavePayload>;
export type RoomCloseMessage = EnvelopeBase<"room.close", RoomClosePayload>;

export type ClientMessage =
  | RoomCreateMessage
  | RoomJoinMessage
  | RoomResumeMessage
  | PeerLeaveMessage
  | RoomCloseMessage;

export interface PeerDescriptor {
  readonly peerId: string;
  readonly connected: boolean;
}

export interface SessionPayload {
  readonly roomId: string;
  readonly peerId: string;
  readonly sessionToken: string;
  readonly expiresAt: string;
}

export type RoomCreatedEvent = EnvelopeBase<"room.created", SessionPayload>;
export type RoomJoinedEvent = EnvelopeBase<
  "room.joined",
  SessionPayload & { readonly peers: readonly PeerDescriptor[] }
>;
export type RoomResumedEvent = EnvelopeBase<
  "room.resumed",
  SessionPayload & { readonly peers: readonly PeerDescriptor[] }
>;
export type PeerJoinedEvent = EnvelopeBase<
  "peer.joined",
  { readonly roomId: string; readonly peer: PeerDescriptor }
>;
export type PeerLeftEvent = EnvelopeBase<
  "peer.left",
  { readonly roomId: string; readonly peerId: string; readonly reason: "leave" | "disconnect_timeout" }
>;
export type RoomClosedEvent = EnvelopeBase<
  "room.closed",
  { readonly roomId: string; readonly reason: "host_closed" | "expired" }
>;
export type AckEvent = EnvelopeBase<
  "ack",
  { readonly requestMessageId: string }
>;
export type ErrorEvent = EnvelopeBase<
  "error",
  {
    readonly requestMessageId?: string;
    readonly code: ErrorCode;
    readonly message: string;
  }
>;

export type ServerMessage =
  | RoomCreatedEvent
  | RoomJoinedEvent
  | RoomResumedEvent
  | PeerJoinedEvent
  | PeerLeftEvent
  | RoomClosedEvent
  | AckEvent
  | ErrorEvent;

const MESSAGE_ID_PATTERN = /^[A-Za-z0-9_-]{8,128}$/;
const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;
const PEER_ID_PATTERN = /^[A-Za-z0-9_-]{12,64}$/;
const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function validOptionalLabel(value: unknown): boolean {
  return value === undefined || (typeof value === "string" && value.length <= 64);
}

function baseEnvelope(value: Record<string, unknown>): boolean {
  return (
    value.protocolVersion === PROTOCOL_VERSION &&
    typeof value.messageId === "string" &&
    MESSAGE_ID_PATTERN.test(value.messageId) &&
    typeof value.type === "string" &&
    isRecord(value.payload) &&
    hasOnlyKeys(value, ["protocolVersion", "messageId", "type", "payload"])
  );
}

export type ParseClientMessageResult =
  | { readonly ok: true; readonly message: ClientMessage }
  | {
      readonly ok: false;
      readonly code: "invalid_message" | "unsupported_protocol";
      readonly message: string;
    };

export function parseClientMessage(value: unknown): ParseClientMessageResult {
  if (!isRecord(value)) {
    return { ok: false, code: "invalid_message", message: "Message must be a JSON object" };
  }

  if (value.protocolVersion !== PROTOCOL_VERSION) {
    return {
      ok: false,
      code: "unsupported_protocol",
      message: `Expected protocolVersion ${PROTOCOL_VERSION}`,
    };
  }

  if (!baseEnvelope(value)) {
    return { ok: false, code: "invalid_message", message: "Invalid message envelope" };
  }

  const payloadValue = value.payload;

  if (!isRecord(payloadValue)) {
    return { ok: false, code: "invalid_message", message: "Payload must be a JSON object" };
  }

  const payload = payloadValue;

  switch (value.type) {
    case "room.create": {
      if (
        !hasOnlyKeys(payload, ["clientLabel"]) ||
        !validOptionalLabel(payload.clientLabel)
      ) {
        return { ok: false, code: "invalid_message", message: "Invalid room.create payload" };
      }
      return { ok: true, message: value as unknown as RoomCreateMessage };
    }

    case "room.join": {
      if (
        !hasOnlyKeys(payload, ["roomId", "clientLabel"]) ||
        typeof payload.roomId !== "string" ||
        !ROOM_ID_PATTERN.test(payload.roomId) ||
        !validOptionalLabel(payload.clientLabel)
      ) {
        return { ok: false, code: "invalid_message", message: "Invalid room.join payload" };
      }
      return { ok: true, message: value as unknown as RoomJoinMessage };
    }

    case "room.resume": {
      if (
        !hasOnlyKeys(payload, ["roomId", "peerId", "sessionToken"]) ||
        typeof payload.roomId !== "string" ||
        !ROOM_ID_PATTERN.test(payload.roomId) ||
        typeof payload.peerId !== "string" ||
        !PEER_ID_PATTERN.test(payload.peerId) ||
        typeof payload.sessionToken !== "string" ||
        !SESSION_TOKEN_PATTERN.test(payload.sessionToken)
      ) {
        return { ok: false, code: "invalid_message", message: "Invalid room.resume payload" };
      }
      return { ok: true, message: value as unknown as RoomResumeMessage };
    }

    case "peer.leave":
    case "room.close": {
      if (
        !hasOnlyKeys(payload, ["roomId"]) ||
        typeof payload.roomId !== "string" ||
        !ROOM_ID_PATTERN.test(payload.roomId)
      ) {
        return { ok: false, code: "invalid_message", message: `Invalid ${value.type} payload` };
      }
      return { ok: true, message: value as unknown as PeerLeaveMessage | RoomCloseMessage };
    }

    default:
      return { ok: false, code: "invalid_message", message: "Unknown message type" };
  }
}

let serverMessageCounter = 0;

export function nextServerMessageId(): string {
  serverMessageCounter = (serverMessageCounter + 1) % Number.MAX_SAFE_INTEGER;
  return `srv_${Date.now().toString(36)}_${serverMessageCounter.toString(36)}`;
}
