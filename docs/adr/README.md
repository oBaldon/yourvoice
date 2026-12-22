# Architecture Decision Records

ADRs record consequential architectural decisions; they do not replace the canonical architecture, security or milestone documents. Record only decisions supported by available evidence or explicit direction. Do not invent historical rationale or label a proposal as accepted. Document unknown alternatives and rationale as unknown.

Use a unique, zero-padded identifier and descriptive filename, for example `0001-direct-first-media.md`. Each record contains:

- **Identifier and title**.
- **Status:** `Proposed`, `Accepted`, `Rejected`, or `Superseded`.
- **Context:** the problem and constraints, with sources.
- **Decision:** the decision or proposal, explicitly qualified by status.
- **Alternatives considered:** only when known.
- **Rationale and consequences:** supported reasons and expected effects; distinguish established facts from expectations.
- **References and dependencies:** source documents, evidence and related decisions.

When replacing a decision, identify its successor and mark the earlier record `Superseded`. Approval belongs to Douglas; a new proposal is not accepted solely because an agent wrote it.

## Records

- [0001 — Direct-first 1:1 media and separate signaling](0001-direct-first-media.md).
- [0002 — Signaling membership expiry and media continuity](0002-signaling-expiry-media.md).
