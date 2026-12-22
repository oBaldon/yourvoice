# Milestone 2A.3 — Media independence acceptance

Status: implementation candidate. Douglas's manual tests have not been performed as part of this change. Keep [the prior experiment](VALIDATION_2A3_SESSION_EXPIRY.md) as historical evidence; its timeout/slot-reuse outcomes are superseded by [ADR 0002](adr/0002-signaling-expiry-media.md).

## Automated verification

```sh
npm run typecheck
npm test
npm run build
node tests/diagnostics/session-expiry-browser.mjs
```

The diagnostic launches isolated loopback services and Chrome, with synthetic microphone audio and a 3-second grace period. Separate TCP proxies interrupt only each client's signaling. The harness observes server-side removals, peer state, message types, invite rejection and inbound synthetic audio packet counters. It exercises in-grace recovery, unilateral host and guest expiry, bilateral and staggered expiry, voluntary guest and host closure, and a simulated media-failure event followed by close and new room creation. It also injects a simulated room TTL event after unilateral expiry. The failure and TTL injections verify UI/event handling, not actual network failure or a real TTL passage. It uses no existing Compose services or firewall rules and does not print SDP, ICE candidate bodies or session tokens. Set `CHROME_BIN` if the browser is not `google-chrome`.

### Local candidate run

At baseline `c2854c396ee5b282846d04df4da7c9bc27626b30` with the candidate changes applied, Node.js 24.24.0 and Chrome 159.0.8154.112: typecheck, build and all 48 workspace tests passed. The browser harness passed all eight scenarios, including bidirectional packet progress after unilateral, bilateral and staggered expiry, rejected old-invite probes, voluntary guest and host closure, and simulated failure/TTL events. Its assertions check no extra automatic joins, no duplicate open signaling sockets or connected peer connections at the sampled points, and no peer reconstruction in the recovery scenarios. They do not establish audible audio or absence of every race. The interactive harness was started and exited without running a human audio scenario.

## Manual real-audio procedure for Douglas

Use a graphical desktop, Node.js 22 or later, installed dependencies and Chrome/Chromium. Use separate microphones and headphones where possible to avoid acoustic feedback. Two same-machine browser tabs test actual audible speech locally; they do not replace a two-PC or cross-network test. Do not share the invitation, session tokens, room IDs, SDP or full ICE candidates in reports.

1. From the repository root run `npm run build` and `node tests/diagnostics/session-expiry-browser.mjs --manual`. Set `CHROME_BIN` if required. The harness launches its own Chrome profile, web service, signaling proxies and rendezvous process, with a 15-second grace period. Keep the terminal running. No firewall rules or changes to the existing Compose stack are needed.
2. In the first test tab create a room; in the second join using the invite. Grant microphone permissions and confirm audible speech in both directions. Use `status` in the harness terminal to view redacted client states, message types, received packet counts and `serverRemoved` flags. Record browser version, device setup, baseline audio and peer/socket counts.
3. **Within grace:** enter `guest off`, then `guest on` before expiry. Confirm `room.resumed`, `serverRemoved.guest: false`, continued speech in both directions and no duplicate connected peer or new `room.join`. If removal already occurred, repeat with a fresh harness/room.
4. **Guest expiry:** in a fresh room enter `guest off`. Keep speaking and use `status` until `serverRemoved.guest: true` and the host has received `peer.left` with `disconnect_timeout`. Confirm speech continues both ways, the host indicates automatic recovery is unavailable, and `probe` reports `Old invite rejected`. Enter `guest on`, then confirm `resume_rejected`, no new `room.join`, the recovery-unavailable message and continued speech in both directions. A connected state alone is insufficient.
5. **Host expiry:** restart with a fresh room and repeat step 4 using `host off`/`host on`; wait for `serverRemoved.host: true` and the guest's timeout event before restoring signaling. Confirm the old invite is rejected using `probe` and record both directions of speech and resume result.
6. **Both expire:** restart with a fresh room, enter `host off` and `guest off`, and use `status` until both `serverRemoved` values are true. Use `probe`, restore both signaling paths with `host on` and `guest on`, and verify both resume rejections, no automatic join, recovery-unavailable messages and continued audible speech in both directions. Neither client need receive `peer.left` while both are disconnected.
7. **Voluntary closure:** in fresh rooms, first use the guest's **Close** button and confirm the host receives `peer.left: leave`; then separately use the host's **Close** button and confirm the guest receives `room.closed`. Confirm media ends. Once signaling membership has expired, the other client may learn of a local close only through media failure, not a signaling event.
8. **Definitive media failure:** after a confirmed expiry, enter `host fail` or `guest fail` to inject a simulated browser `failed` event. Confirm the message says recovery is unavailable and directs the user to close and start a new session. Use **Close**, then create or join a new session deliberately. This checks the UI path only; a real network-induced ICE failure remains a separate manual test. The command simulates the state; it does not disconnect the underlying network.
9. Record whether speech continued in each direction, server removal flags, event types/reasons, resume and invite-probe outcomes, UI messages, and peer/socket counts. Do not infer expiry from block duration alone. Then enter `quit`; the harness terminates its own browser and services and removes its temporary browser profile. No cleanup of the existing Compose stack or firewall is required.

`probe` attempts an actual join and should be used only after `serverRemoved` confirms an expiry. It reports whether the old invite was rejected without printing the invite. Constructed `RTCPeerConnection` objects can include retained diagnostic references; report connected peers and audible duplication separately. The existing initial duplicate-construction observation is outside this change unless it directly blocks acceptance.

## Limits

This candidate does not introduce TURN, SFU, new authentication or application E2EE. Synthetic RTP counters do not prove intelligible speech. The sealed flag and room membership live in process memory; server restart removes rooms and invalidates their old invites. Manual acceptance and broader real-network coverage remain pending.
