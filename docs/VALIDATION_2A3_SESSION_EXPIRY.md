# Milestone 2A.3 — Deterministic signaling membership expiry

> Historical evidence for revision `3bf733f`: the policy has since changed. The current harness and acceptance instructions are described in [SESSION_EXPIRY_ACCEPTANCE.md](SESSION_EXPIRY_ACCEPTANCE.md); running the current harness no longer reproduces the old expected outcomes below.

## Scope and baseline

Diagnostic of application revision `3bf733f72d95093b0abb73896d7358fc7e7259a7` with the accompanying test harness. No application behavior or membership policy was changed. The experiment used Chrome 159.0.8154.112, Node.js 24.24.0, two browser tabs with fake microphone devices, an isolated rendezvous process in the test harness, and separate local TCP signaling proxies. The test grace period was 3 seconds; normal configuration defaults to 15 seconds. Audio packet counters establish synthetic RTP reception, not audible speech quality.

## Static analysis

On a disconnected member's grace timeout, `scheduleDisconnectRemoval` removes the peer and sends `peer.left` with `reason: disconnect_timeout` to connected room members. The web client's `peer.left` handler checks the peer ID but does not distinguish the reason: it clears the remote peer and calls `closePeerConnection()`, which closes the RTCPeerConnection and detaches remote audio. A guest's explicit `peer.leave` also produces `peer.left`, with `reason: leave`. The host's explicit close instead sends `room.close`, leading to `room.closed` and room reset.

A rejected resume sets the local signaling phase to `session_expired` without explicitly closing the peer connection, and does not automatically issue a new `room.join`. This is only the local reaction: the remote peer may already have closed its connection after receiving `peer.left`. A `connected` WebRTC state or the message “voice may continue” is not proof that audio continues.

## Experiment and observations

The harness wraps the actual `RoomStore.removePeer` method solely to record whether it succeeded for each test membership; it calls the original method and stores identifiers only in memory. It also observes message types/reasons, browser peer states and inbound audio packet counts without printing tokens, SDP or ICE candidate bodies. Proxies reset signaling TCP connections and reject new signaling connections while blocked; they do not intentionally interrupt WebRTC media. Removal is confirmed by the server observer, not inferred from the duration of the block. The rendezvous remains running throughout all five scenarios.

| Scenario | Observed outcome |
| --- | --- |
| Guest signaling interruption below grace | Both clients received audio packets during the interruption; guest received `room.resumed`, and the connected peer connections remained connected. No `peer.left` was observed. |
| Guest signaling expires | Server removed guest; host received `peer.left: disconnect_timeout`, closed its active peer connection and displayed `Peer left`. Guest received `resume_rejected` and displayed `Signaling session expired; voice may continue`. Its local peer connection was still reported connected at the snapshot; continued two-way audio after the host closed was not established. |
| Host signaling expires | Server removed host; guest received `peer.left: disconnect_timeout`, closed its active peer connection and displayed `Peer left`. Host received `resume_rejected` and displayed the expiry message. Its local peer connection was still reported connected at the snapshot; continued two-way audio after the guest closed was not established. |
| Both signaling connections expire | Server observer confirmed both removals before signaling was restored. Both resume attempts received `resume_rejected`; neither client received `peer.left` while disconnected. Both active peer connections remained connected and inbound synthetic-audio packet counts increased on both sides after the rejections. |
| Guest voluntarily leaves | Host received `peer.left: leave` and closed its active peer connection; guest closed its own connection. |

Before the isolated expiry events, incoming audio packet counts increased on both clients during the signaling interruption. After expiry, no automatic new `room.join` was observed. These are observations in one local synthetic-media environment, not proof for all timing and network conditions.

### Duplicate peer-connection observation

In several scenarios, the diagnostic wrapper observed the guest construct two `RTCPeerConnection` objects before the signaling interruption: one remained `new`, while one became `connected`. In one host-expiry snapshot the wrapper retained `new` and `closed` objects after the active connection was closed. This establishes multiple constructions in the instrumented run, not duplicate playback or two connected calls. The retained `new` object is held by the diagnostic wrapper itself; the observation alone does not establish its production lifetime or a resource leak.

A plausible race is that `room.joined` and `rtc.offer` each call `ensurePeerConnection()` before its first invocation finishes awaiting microphone/configuration; the null check precedes those awaits. Further investigation is needed before attributing the observation definitively or changing behavior.

## Reproduce the automated experiment

Requirements: Node.js 22 or later, installed project dependencies, Chrome/Chromium and a working local browser environment. The harness launches its own isolated services and browser profile, uses fake microphone input, chooses free loopback ports and does not use the existing Compose stack or firewall. Set `CHROME_BIN` to the browser executable if `google-chrome` is unavailable.

```sh
npm run build
node tests/diagnostics/session-expiry-browser.mjs
```

The program prints one redacted JSON object per scenario and exits nonzero on failed assertions or timeout. It terminates only its own browser and test services and removes its own temporary browser profile. It does not record actual audio. A failed assertion is not evidence that the requested product policy has been established; retain the failure details without publishing secrets.

## Manual procedure with real microphones

This procedure uses the same isolated harness but an interactive Chrome profile and real microphone input, with a 15-second grace period. It is a same-machine diagnostic; use separate microphones and headphones to reduce feedback. It does not replace a two-PC network test. Keep the terminal open: the test rendezvous runs inside the harness and must remain running through each scenario.

1. Run `npm run build`, then `node tests/diagnostics/session-expiry-browser.mjs --manual` in a graphical session. A new isolated Chrome window/profile opens two test tabs: first host, second guest. If needed set `CHROME_BIN` as above. Grant microphone permissions in both tabs.
2. In the first tab create a room. Copy its invite into the second tab and join. Do not paste invites into the terminal or a report. Confirm bidirectional audible speech, inspect Advanced in each tab and enter `status` in the terminal. The command reports sanitized protocol event types, packet counters, peer states and `serverRemoved` booleans. Capture only redacted results.
3. Enter `guest off`, wait less than 15 seconds, and enter `guest on`. Use `status` to confirm `room.resumed`, `serverRemoved.guest: false`, audio in both directions and peer/socket counts. If the server has already removed the guest, restart this scenario instead of calling it an in-grace resume.
4. In a fresh room, enter `guest off`. Continue checking speech and `status` until `serverRemoved.guest: true` and the host reports `peer.left` with `disconnect_timeout`. Only then enter `guest on`. Record both UI states, `resume_rejected`, audio in both directions and connection counts. Do not infer expiration from elapsed time alone.
5. Repeat with a fresh room and `host off`; wait for `serverRemoved.host: true` and the guest's `peer.left: disconnect_timeout`, then enter `host on`. Record the same observations.
6. In another fresh room, enter `host off` and `guest off`. Use `status` until both `serverRemoved` values are true, then enter `host on` and `guest on`. Confirm both resume results and check whether audio and packet counters continue in both directions. No connected peer can observe a `peer.left` while both signaling paths are blocked.
7. In a fresh room, use the guest's **Close** button as a control. Check for host `peer.left: leave` and both clients' media states. To investigate host voluntary close separately, use the host's **Close** button and observe `room.closed` on the guest.
8. After every scenario inspect the `sent` types and `openSockets`/`peerStates` for unexpected new `room.join` or duplicate active connections. The initial guest join is expected. Constructed-object counts can include diagnostic references; distinguish those from connected peers and audible duplicate playback.
9. Enter `quit` to stop the isolated harness and its browser. Record Chrome version, device setup, redacted outcomes and limitations. Never publish invite URLs, room identifiers, session tokens, SDP or complete ICE candidates.

For a fresh room between scenarios, close both tabs' current rooms if possible and relaunch the harness; an expired membership cannot be assumed to resume. Proxy controls affect only the WebSocket route created for the corresponding test tab. They do not require root or firewall changes.

## Open decisions and limitations

- Douglas and the architecture review must decide whether remote `disconnect_timeout` should close otherwise healthy media and how membership, eventual recovery and explicit user intent should interact. This diagnostic does not propose or implement that policy.
- The automated run uses synthetic microphone input on one machine; real audible speech, longer-term behavior and two-PC/network behavior remain unverified here.
- Initial `RTCPeerConnection` duplication needs a focused investigation and a separate approved fix if warranted. No causal link to previously reported echo has been established.
- Advanced diagnostics update periodically, so a snapshot can temporarily lag the status text. Neither UI label alone proves media delivery or server-side membership.
