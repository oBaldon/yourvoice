# ADR 0001 — Direct-first 1:1 media and separate signaling

- **Identifier:** 0001
- **Status:** Accepted — documented product and architecture invariants, reaffirmed in the development-environment task.

## Context

YourVoice targets a minimal, ephemeral voice experience and a minimal central infrastructure. The documented 2A topology uses rendezvous for signaling and a direct WebRTC media path between two browsers.

## Decision

Prefer direct WebRTC P2P for 1:1 when viable, with IPv6 as a first-class option and ICE/STUN for path discovery and NAT traversal. Keep signaling and media as separate failure domains: signaling loss alone must not intentionally terminate a healthy media path. TURN/Relay are possible future fallbacks; evaluate SFU when relevant to approved scope.

## Alternatives considered

The available sources do not establish a historical comparison of alternatives. TURN/Relay and SFU are documented future considerations, not current 2A implementations.

## Rationale and consequences

This decision preserves the documented direct-first product direction and minimal central infrastructure. Direct connectivity is not universal; STUN does not solve every NAT or CGNAT scenario. The current milestone limits rooms to two peers. These constraints do not establish successful connectivity on all networks.

## References and dependencies

- [Architecture](../ARCHITECTURE.md), [connectivity](../CONNECTIVITY.md) and [Milestone 2A](../MILESTONE_2A.md).
- Development-environment task instructions explicitly reaffirming these invariants.
