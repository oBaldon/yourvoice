# YourVoice Signaling Protocol v0.2.0

Status: **experimental / not frozen**

Transport: WebSocket `/ws`

All client messages use a small versioned envelope:

```json
{
  "protocolVersion": "0.2.0",
  "messageId": "msg_example_001",
  "type": "room.create",
  "payload": {}
}
```

## Envelope rules

- `protocolVersion` is mandatory.
- `messageId` is mandatory and must contain 8–128 URL-safe characters.
- unknown top-level fields are rejected;
- unknown payload fields are rejected;
- a `messageId` cannot be reused on the same WebSocket connection;
- messages larger than the configured WebSocket payload limit are rejected at the transport layer;
- unsupported protocol versions fail explicitly; there is no silent downgrade.

## Client events

### `room.create`

Creates an ephemeral room and binds the WebSocket to the host peer.

Payload:

```json
{}
```

Optional field:

```json
{
  "clientLabel": "local-debug-label"
}
```

`clientLabel` is limited to 64 characters and is not persisted in the current implementation.

Response: `room.created`.

### `room.join`

Joins an existing room.

```json
{
  "roomId": "{{ROOM_ID}}"
}
```

Response: `room.joined`.

Other connected members receive `peer.joined`.

**Security note:** Milestone 1A uses the random room ID as rendezvous possession only. It does not yet implement the final fragment-secret invitation proof.

### `room.resume`

Rebinds a temporarily disconnected peer during the reconnect grace period.

```json
{
  "roomId": "{{ROOM_ID}}",
  "peerId": "{{PEER_ID}}",
  "sessionToken": "{{SESSION_TOKEN}}"
}
```

Response: `room.resumed`.

The session token is a short-lived control-plane resume credential, not E2EE key material.

### `peer.leave`

Gracefully removes the current connection's peer from its room.

```json
{
  "roomId": "{{ROOM_ID}}"
}
```

Response: `ack`.

Other members receive `peer.left`.

### `room.close`

Closes the room. Only the host peer can perform this action.

```json
{
  "roomId": "{{ROOM_ID}}"
}
```

All connected members receive `room.closed`, then their control sockets are closed.

## Server events

- `room.created`
- `room.joined`
- `room.resumed`
- `peer.joined`
- `peer.left`
- `room.closed`
- `ack`
- `error`

Server-generated messages also include `protocolVersion` and `messageId`.

## Stable error codes

Current codes:

- `invalid_message`
- `unsupported_protocol`
- `payload_too_large`
- `rate_limited`
- `duplicate_message`
- `invalid_state`
- `room_not_found`
- `room_full`
- `capacity_exceeded`
- `resume_rejected`
- `forbidden`
- `internal_error`

No error response should include secrets, raw credentials or internal stack traces.

## Limits

Defaults:

- room TTL: 30 minutes;
- reconnect grace: 15 seconds;
- maximum rooms/process: 1,000;
- maximum peers/room: 8;
- WebSocket payload: 16 KiB;
- rate limit: 30 messages / 10 seconds / connection.

These are operational defaults, not protocol constants.

## Next protocol milestone

Milestone 1B will add the minimum P2P negotiation events needed for:

- `rtc.offer`
- `rtc.answer`
- `ice.candidate`
- end-of-candidates

Those messages will remain control-plane only. Media will not traverse the rendezvous service.
