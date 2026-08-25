# YourVoice vNext Security Notes

## Central invariant

No YourVoice server component may possess enough material to decrypt E2EE room media.

Milestone 1A has no media plane or media keys yet, but this invariant already constrains the control-plane design.

## Current secrets

The rendezvous process generates a random session token for each peer.

Purpose:

- resume the same signaling membership after a short WebSocket interruption.

It is **not**:

- an invite fragment secret;
- a device identity key;
- an ephemeral key-agreement private key;
- a room/membership secret;
- a sender/media key.

Session tokens live only in process memory and must never be logged.

## Input validation

The signaling protocol rejects:

- invalid JSON;
- unsupported protocol versions;
- malformed message IDs;
- malformed room/peer/session identifiers;
- unknown event types;
- extra top-level fields;
- extra payload fields;
- oversized WebSocket frames;
- duplicate message IDs on one connection.

## Abuse controls

Current controls:

- maximum WebSocket frame size;
- per-connection sliding-window rate limit;
- room capacity limit;
- service-wide room capacity limit;
- host-only room close;
- reconnect token comparison using `timingSafeEqual`;
- random identifiers generated with `crypto.randomBytes`.

Further controls are still required before public exposure, including reverse-proxy limits, origin policy, deployment-level rate limiting and adversarial fuzz/load tests.

## Logging policy

Normal logs must not contain:

- session tokens;
- future invite secrets/proofs;
- media keys;
- SDP bodies;
- ICE candidate bodies;
- audio/media;
- request payload dumps.

Current logs contain service start/shutdown metadata only.

## WebSocket transport

Milestone 1A intentionally uses a narrowly scoped built-in WebSocket transport implementation supporting the subset required by YourVoice control messages:

- RFC 6455 upgrade;
- masked client frames;
- server text frames;
- ping/pong;
- close;
- no fragmented messages;
- text-only application messages;
- strict maximum payload.

This keeps the bootstrap dependency surface small, but it is security-sensitive networking code. Before a public beta, it must either:

1. receive dedicated fuzz/interoperability review; or
2. be replaced with a well-maintained WebSocket server dependency after supply-chain review.

This transport does **not** implement cryptography.

## Known milestone limitations

Milestone 1A is not production-ready because:

- room join authentication does not yet use the final fragment-secret proof;
- reconnect has not yet been integrated with E2EE epoch/membership semantics;
- reverse-proxy/origin policy is not finalized;
- no public-network abuse testing has been completed;
- no media E2EE exists yet.

These limitations must not be hidden behind a "secure" UI state.


## Milestone 1B media status

WebRTC DTLS-SRTP is transport protection. Milestone 1B does not yet provide the additional encoded-frame E2EE required by the YourVoice trust invariant against future SFU/server infrastructure.

The UI must therefore say that application E2EE is not yet implemented.

RTC signaling rules:

- SDP and ICE candidates are validated and size-limited before relay;
- signaling is routed only between connected peers in the same ephemeral room;
- SDP/candidate contents are not logged;
- raw selected IP addresses are not displayed in the default diagnostics;
- no default third-party STUN service is silently contacted;
- signaling is still an untrusted party in the threat model and can interfere with negotiation until authenticated keying is implemented.


## Milestone 2A connectivity configuration

`STUN_URLS` is public runtime configuration, not a secret.

The web server accepts only `stun:` URLs, rejects credentials and limits the number/length of entries. TURN credentials are not implemented in this milestone.

Connectivity diagnostics remain local. The default UI does not render raw selected IP addresses and the rendezvous service must not start logging full ICE candidates or selected address/port pairs.


## Signaling heartbeat

`signal.ping` / `signal.pong` contains only a random message-shaped nonce used
for liveness correlation. It carries no room secret, media key, identity
private key, SDP or ICE candidate. Heartbeat loss is a control-plane signal,
not evidence that media confidentiality or the media path failed.
