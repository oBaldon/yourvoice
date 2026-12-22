# ADR 0002 — Signaling membership expiry and media continuity

- **Identifier:** 0002
- **Status:** Accepted — policy explicitly approved by Douglas for Milestone 2A.3; implementation remains a candidate pending manual acceptance.

## Context

The [historical diagnostic](../VALIDATION_2A3_SESSION_EXPIRY.md) observed that a unilateral signaling timeout caused the remaining client to close an otherwise active P2P connection. A surviving media path and the ability to resume signaling are separate facts.

## Decision

A signaling membership timeout is not a voluntary media departure. Keep an existing P2P connection rather than closing or rebuilding it for `disconnect_timeout`. At the first timeout, seal the invite against all new joins, including if both memberships expire. Keep existing memberships eligible for resume within their own grace periods; never automatically join again after definitive resume rejection. An expired or sealed room remains unusable for new joins even after its TTL removes it. Resume reports whether the invite accepts joins so a previously disconnected participant can learn that the other membership expired. Protocol 0.4.0 prevents an older client or server from silently participating under the new policy.

Keep explicit leave and host room closure behavior. Clearly indicate when automatic recovery is unavailable; on definitive media failure offer the existing close and new-session flow. Do not treat a connection state alone as evidence of audio delivery.

## Alternatives considered

The previous behavior closed the other peer on timeout and allowed a new participant to take the freed slot. It is superseded because it conflicted with the approved continuity and isolation policy. No additional historical alternatives are asserted.

## Consequences

The server maintains a sealed flag in its ephemeral room state until room expiry or closure. After restart the old in-memory room is absent and its invite is rejected. While a peer is signaling-expired, an intentional close may not be delivered as a signaling event to that peer; media failure detection is not instantaneous. This decision adds no authentication, media E2EE, relay or universal connectivity guarantee. Automated synthetic media does not establish audible real-world quality.

## References and dependencies

- [Architecture](../ARCHITECTURE.md), [protocol](../PROTOCOL.md), [testing](../TESTING.md) and [Milestone 2A](../MILESTONE_2A.md).
- Douglas's approved Milestone 2A.3 policy in the task instructions.
