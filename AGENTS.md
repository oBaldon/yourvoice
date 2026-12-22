# YourVoice — Agent Instructions

## Responsibility and authority

- **Douglas:** owns product vision, requirements, priorities and scope, and has final authority over project decisions.
- **ChatGPT:** acts as co-architect and reviewer, evaluating alternatives and evidence, preparing specifications and implementation instructions, and identifying risks and inconsistencies.
- **Codex:** inspects the repository, implements approved requirements and decisions, runs appropriate checks, maintains relevant documentation and reports evidence. Choose implementation details within approved scope and identify risks, inconsistencies and alternatives.

Discuss and obtain Douglas's approval before material architecture, security or scope changes. Commits and pushes are permitted when expressly authorized by the task instructions. Do not publish or perform destructive operations without explicit authorization.

## Sources and inspection

Inspect the working tree and relevant implementation before proposing or making changes. Preserve unrelated local work. The latest explicit decisions by Douglas take precedence over earlier decisions. Consult the applicable architecture and security documents, ADRs, roadmap, milestone specifications, source, tests and validation evidence:

- [Roadmap](docs/ROADMAP.md) and [ADRs](docs/adr/README.md).
- [Architecture](docs/ARCHITECTURE.md), [security](docs/SECURITY.md), [protocol](docs/PROTOCOL.md) and [connectivity](docs/CONNECTIVITY.md).
- [Testing](docs/TESTING.md), milestone documents and dated validation records.

Distinguish intended architecture, observed implementation and validated behavior. Do not assume a local checkout matches a remote branch, or that historical evidence validates the current revision. Report conflicts and missing sources; do not duplicate canonical documentation unnecessarily.

## Architectural invariants

Keep the product minimal, direct-first, IPv6-first-class, with WebRTC P2P preferred for 1:1 and ICE/STUN for path discovery and NAT traversal. Maintain minimal central infrastructure and separate signaling from the media plane: signaling failure alone must not intentionally terminate healthy media. Do not claim universal direct connectivity. TURN/Relay are possible future fallbacks; evaluate SFU only within approved scope. Preserve ephemeral sessions and minimize persistence.

## Security and privacy

No YourVoice server may possess enough material to decrypt application-layer E2EE media. DTLS-SRTP transport protection is not the additional application E2EE intended by the architecture. Never implement custom cryptographic primitives or silently downgrade a security policy. Consider malicious signaling, XSS, replay, nonce reuse, client compromise and supply-chain risk. Do not log audio, keys, invite secrets, complete SDP or ICE candidates by default.

Local `.env` files, configuration and secrets may be inspected, created or modified when necessary for the task. Never commit real secrets, expose their values in reports, logs or documentation, or transmit them to external services without authorization.

## Development and validation

Preserve existing technologies and conventions. Avoid unnecessary dependencies, abstractions, refactoring and out-of-milestone features. Keep changes proportional to the task and update relevant tests and documentation.

Use applicable repository and CI procedures and perform checks proportionate to impact. Report failures, unrun tests and environment limitations. Distinguish automated, manual and historical evidence. A build or smoke test does not establish real audio, security or network connectivity. Never weaken tests to obtain a passing result.

Delivery reports must cover the baseline, changes, decisions, tests, evidence, limitations and outstanding items. State what was verified and distinguish current results from historical records.

## Code Review Rules

Identify actionable violations of architectural invariants, security and privacy regressions, protocol incompatibilities, race conditions, duplicate peers/connections/state, reconnection regressions, missing relevant tests and discrepancies between code and documentation. Explain impact and cite evidence; distinguish confirmed defects from risks or hypotheses.
