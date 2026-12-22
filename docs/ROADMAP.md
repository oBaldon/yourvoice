# YourVoice Roadmap

This roadmap indexes the repository's documented plans and evidence. Implementation, recorded validation and milestone acceptance are distinct. Historical results apply to the revisions and conditions recorded in their sources, not automatically to later revisions.

## Current milestone: 2A — Connectivity Engine

[Milestone 2A](MILESTONE_2A.md) describes local connectivity classification and diagnostics, explicit STUN configuration, and signaling recovery. The repository documents these implementations, with the following submilestones:

- **2A.1 — dual-stack and reconnect diagnostics:** implementation and regression scenarios are documented in [Milestone 2A](MILESTONE_2A.md) and [testing](TESTING.md).
- **Hotfix 2 — signaling liveness and observability:** application heartbeat and separate signaling/media diagnostics are documented in [Milestone 2A](MILESTONE_2A.md). It is called “Hotfix 2” there; no additional milestone identifier is assigned here.
- **2A.3 — persistent reconnect and expired-session handling:** implementation is documented in [Milestone 2A](MILESTONE_2A.md). Full acceptance remains unconfirmed; see below.

### Recorded evidence and outstanding acceptance

[Validation dated 2026-11-16](VALIDATION_2026-11-16.md) records historical automated checks, HTTPS/WSS transport checks and user-reported same-PC audio continuity and signaling recovery during interruptions. It also records server-side expired-membership regression coverage. These do not establish browser-side expired-session acceptance or all real-network scenarios.

Outstanding work includes:

- Review the [deterministic session-expiry diagnostic](VALIDATION_2A3_SESSION_EXPIRY.md): synthetic-media tests reproduced remote peer closure after unilateral expiry and confirmed continued packets after bilateral expiry. Decide the intended policy and complete real-audio acceptance; avoid silently creating a fresh membership.
- Repeat the intermittent-echo scenario with isolated audio devices/headphones; its cause remains undetermined.
- Validate two-PC microphone/audio over the optional [local HTTPS setup](LOCAL_HTTPS.md).
- Expand real-network connectivity coverage and validate project-operated or explicitly trusted STUN as described in [connectivity](CONNECTIVITY.md) and [testing](TESTING.md). Cross-network success is not established by local results.

The HTTPS profile is a local development capability, not a production deployment. The recorded validation reports trusted HTTPS asset fetches and WSS ping/pong; it does not establish two-PC audio acceptance.

## Earlier milestones

- [1A — Ephemeral Rendezvous](MILESTONE_1A.md): documented as implemented in its snapshot, with historical automated evidence and explicit exclusions. This does not imply later features were validated at that point.
- [1B — WebRTC P2P Voice Spike](MILESTONE_1B.md): documented as an implementation candidate, with automated and manual acceptance criteria. The validation record includes user feedback and later interruption results, but does not establish that every 1B criterion was individually verified.

## Later architectural steps

[Architecture](ARCHITECTURE.md#next-architecture-steps) records the following sequence, without assigning new milestones or declaring them complete:

1. Extract remaining RTC state-machine logic into `packages/rtc`.
2. Deploy/test project-operated STUN and expand network-lab coverage.
3. Harden reconnect and ICE restart.
4. Add application-layer media E2EE using WebRTC Encoded Transforms.
5. Add authenticated key agreement, epochs and rekey.
6. Only later evaluate SFU and Relay.

These are documented next architecture steps, not proof of implementation or approval to start a new milestone. Application-layer media E2EE, authenticated invite proof and identity, production STUN, SFU and TURN/Relay remain listed as not implemented in the [README](../README.md). The precise execution order and dependencies of the E2EE transform and authenticated keying remain an open design question: no secure E2EE claim follows from implementing a transform alone.
