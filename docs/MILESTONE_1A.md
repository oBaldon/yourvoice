# Milestone 1A — Ephemeral Rendezvous

Status: implemented in this snapshot.

## Goal

Establish the smallest useful YourVoice control plane before introducing WebRTC media.

## Delivered

- protocol `0.2.0`;
- strict client-envelope validation;
- WebSocket `/ws`;
- ephemeral room creation/join;
- host role;
- peer join/leave events;
- fixed room TTL;
- in-memory-only room state;
- short reconnect grace;
- control-plane resume session token;
- duplicate message rejection;
- payload limit;
- per-connection rate limit;
- room/service capacity limits;
- host-only room close;
- IPv6-first service bind;
- updated architecture/protocol/security/testing documentation.

## Acceptance evidence

Automated validation in the implementation environment:

- TypeScript compile: passed;
- protocol tests: passed;
- room-store tests: passed;
- rate-limit tests: passed;
- HTTP tests: passed;
- WebSocket lifecycle tests: passed;
- total: 16 tests, 16 passed.

Docker remains based on the existing hardened rendezvous image:

- non-root runtime;
- read-only filesystem;
- dropped Linux capabilities;
- `no-new-privileges`;
- IPv4/IPv6 published port configuration.

## Explicitly not claimed

This milestone does **not** claim:

- media E2EE;
- authenticated invite bootstrap;
- identity verification;
- full reconnect semantics for E2EE membership;
- P2P media connectivity;
- NAT/CGNAT traversal success;
- 100% connectivity;
- production-grade public Internet abuse resistance.

## Next milestone

Milestone 1B:

1. browser client foundation;
2. minimal RTC signaling events;
3. two-browser P2P connection;
4. bidirectional microphone audio;
5. mute/PTT;
6. local ICE candidate and selected-pair diagnostics;
7. IPv4/IPv6 path reporting;
8. reconnect/ICE-restart prototype.

E2EE media will then be introduced as a separate gate. A room must never be labeled E2EE until the client-side media transform is actually active and verified.
