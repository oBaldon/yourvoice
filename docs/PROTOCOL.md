# YourVoice Signaling Protocol v0.4.0

Status: **experimental / not frozen**

Version 0.4.0 introduces sealed-room resume state and requires coordinated client/server upgrades. Version 0.3.1 clients and servers are not compatible with this policy and must fail the protocol-version check; no mixed-version guarantee is claimed.

Transport: WebSocket `/ws`

Every client message contains:

```json
{
  "protocolVersion": "0.4.0",
  "messageId": "msg_example_001",
  "type": "room.create",
  "payload": {}
}
```

## Core rules

- `protocolVersion` and `messageId` are mandatory;
- unknown top-level/payload fields are rejected;
- duplicate `messageId` values on one socket are rejected;
- unsupported protocol versions fail explicitly;
- normal logs must not contain SDP, ICE candidate bodies, resume tokens or future invite secrets;
- room membership is required before RTC signaling;
- RTC messages are routed only to a specified connected peer in the same room.

## Room events

Client:

- `room.create`
- `room.join`
- `room.resume`
- `peer.leave`
- `room.close`

Server:

- `room.created`
- `room.joined`
- `room.resumed`
- `peer.joined`
- `peer.left`
- `room.closed`

After a membership disconnect timeout the room is sealed: `room.join` returns `room_not_found`, even when a slot is free. Existing members can resume within their own grace period. `room.resumed.payload.acceptingJoins` is a boolean indicating whether the invite remains usable; a sealed room does not reopen. After TTL or server restart the old room is absent and its invite remains unusable. This replaces the earlier timeout-slot reuse policy.

The current random room ID is rendezvous possession only. It is not the final cryptographic invite proof.


The browser invite URL is a UI/bootstrap representation only. Before sending `room.join`, the browser extracts the `room` query parameter and sends only the validated room ID. A full URL is intentionally rejected by the rendezvous schema.

## RTC negotiation

### `rtc.offer`

Client → rendezvous:

```json
{
  "roomId": "{{ROOM_ID}}",
  "targetPeerId": "{{PEER_ID}}",
  "sdp": "{{SDP}}"
}
```

Rendezvous → target:

```json
{
  "roomId": "{{ROOM_ID}}",
  "fromPeerId": "{{PEER_ID}}",
  "sdp": "{{SDP}}"
}
```

### `rtc.answer`

Same routing shape as `rtc.offer`.

### `ice.candidate`

Client → rendezvous:

```json
{
  "roomId": "{{ROOM_ID}}",
  "targetPeerId": "{{PEER_ID}}",
  "candidate": {
    "candidate": "{{ICE_CANDIDATE}}",
    "sdpMid": "0",
    "sdpMLineIndex": 0,
    "usernameFragment": "{{UFRAG}}"
  }
}
```

`candidate: null` represents end-of-candidates.

The server relays candidates but must not log candidate contents. ICE candidates may expose network metadata; E2EE does not hide that metadata.



## Signaling liveness

The browser uses an application-level heartbeat because the browser `WebSocket`
API does not expose RFC 6455 ping/pong frames directly.

Client → rendezvous:

```json
{
  "type": "signal.ping",
  "payload": {
    "nonce": "{{HEARTBEAT_NONCE}}"
  }
}
```

Rendezvous → client:

```json
{
  "type": "signal.pong",
  "payload": {
    "nonce": "{{HEARTBEAT_NONCE}}"
  }
}
```

Rules:

- heartbeat messages carry no room secret, media key, SDP or ICE body;
- a matching `signal.pong` only proves control-plane liveness;
- heartbeat timeout and `peer.left` with `disconnect_timeout` must not tear down an already healthy WebRTC media path; voluntary leave remains distinct;
- the client reconnects/resumes signaling independently from media;
- repeated reconnect attempts for the same interruption must not inflate the reconnect counter or create duplicate peers;
- clients may keep retrying transport connectivity after signaling becomes unavailable;
- successful TCP/WebSocket open is not equivalent to successful room resume;
- after `resume_rejected`, `room_not_found`, or `peer_not_found` for the pending resume, the client must treat the signaling membership as expired rather than silently issuing a fresh `room.join`.

## Limits

Default Milestone 1B limits:

- room TTL: 30 minutes;
- reconnect grace: 15 seconds;
- max rooms/process: 1,000;
- max peers/room: **2**;
- WebSocket payload: 16 KiB;
- signaling rate: 120 messages / 10 seconds / connection.

SDP is additionally capped by protocol validation. ICE candidate strings are capped independently.

## Error codes

- `invalid_message`
- `unsupported_protocol`
- `payload_too_large`
- `rate_limited`
- `duplicate_message`
- `invalid_state`
- `room_not_found`
- `room_full`
- `peer_not_found`
- `capacity_exceeded`
- `resume_rejected`
- `forbidden`
- `internal_error`

## Security boundary

SDP and ICE signaling are **not authenticated end-to-end** in this milestone. A malicious signaling server can interfere with negotiation. Future authenticated keying/fingerprint verification addresses identity/MITM for E2EE; transport negotiation itself must therefore not be treated as a trust anchor.
