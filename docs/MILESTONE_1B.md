# Milestone 1B — WebRTC P2P Voice Spike

Status: implementation candidate

## Goal

Prove the smallest useful YourVoice media path:

**browser A → WebRTC P2P audio → browser B**

The rendezvous service carries signaling only. It does not receive RTP/audio.

## Delivered

- minimal browser UI;
- microphone acquisition;
- WebRTC offer/answer;
- trickle ICE and end-of-candidates;
- 1:1 targeted signaling;
- mute;
- hold-to-talk;
- remote audio playback;
- local connection-state UI;
- selected candidate-pair diagnostics using `getStats()`;
- IPv4/IPv6 family and UDP/TCP display when exposed by browser stats;
- RTT display;
- signaling reconnect/resume;
- host-triggered ICE restart on failed path;
- Docker web service and rendezvous healthcheck;
- retry-based control-plane smoke test.

## Explicit non-goals

This milestone does **not** claim:

- application-layer E2EE;
- MITM resistance against malicious signaling;
- 100% direct connectivity;
- CGNAT traversal;
- TURN/Relay fallback;
- multiparty support;
- production HTTPS deployment.

No default third-party STUN server is configured. This is intentional: local/LAN P2P can be tested without silently introducing a third-party network dependency. STUN ownership/configuration is handled in the connectivity milestone.

## Acceptance gates

Automated:

```sh
npm ci
npm run typecheck
npm test
npm run build
docker compose up --build -d
npm run smoke
docker compose down
```

Manual, same PC:

1. Open two browser windows (prefer one normal and one private/incognito).
2. Open `http://localhost:5173` in both.
3. Browser A clicks **Create room** and allows microphone.
4. Copy the invite URL into browser B.
5. Browser B clicks **Join** and allows microphone.
6. Confirm both reach **Direct connection available**.
7. Confirm A→B and B→A audio.
8. Confirm **Mute** produces silence without closing RTC.
9. Hold **PTT** and verify audio is sent only while held; double-click PTT to return to open-mic behavior.
10. Expand **Advanced** and record the selected path family/protocol/candidate types.
11. Close guest; host must return to waiting after peer departure.
12. Repeat and close as host; room closes for both.

Reconnect:

1. Establish a call.
2. Temporarily interrupt only the signaling connection for less than the reconnect grace period; follow `docs/TESTING.md`. Keep the rendezvous process running: restarting it destroys in-memory rooms and cannot validate resume.
3. Existing P2P media should normally continue because media does not traverse rendezvous.
4. Restore rendezvous and confirm signaling resumes.
5. No duplicate remote audio stream should appear.

## LAN validation

Two-PC LAN testing is useful for candidate-path validation, but browser microphone capture requires a secure context. `localhost` qualifies; arbitrary `http://192.168.x.x:5173` normally does not.

Do not disable browser security as the normal product path. An optional local HTTPS/dev-certificate setup is now available; see [LOCAL_HTTPS.md](LOCAL_HTTPS.md). Two-PC microphone/audio acceptance remains pending in the recorded validation. Same-PC localhost remains the baseline audio acceptance path.

## Pass criteria

Milestone 1B passes when:

- automated gates are green;
- two browsers exchange bidirectional P2P audio;
- mute/PTT work;
- selected path is shown locally;
- signaling restart does not automatically kill an otherwise healthy media path;
- the UI never labels the call as application E2EE.


## Hotfix 1B.1 — browser module loading

The initial 1B browser build used TypeScript emission directly. That left the
workspace import `@yourvoice/protocol` in `dist/main.js`, which browsers cannot
resolve without a bundler or import map. The symptom is that the page renders,
but interactive controls such as **Create room** do not react because
`main.js` fails before event listeners are registered.

The build now rewrites the emitted workspace import to a same-origin
`./protocol.js` module and copies the compiled protocol module into the web
artifact.

Regression coverage verifies that:

- `dist/main.js` contains no bare `@yourvoice/protocol` import;
- `dist/main.js` imports `./protocol.js`;
- `dist/protocol.js` exists.

Manual troubleshooting:

1. open browser developer tools;
2. reload the page;
3. Console must have no `Failed to resolve module specifier` error;
4. Network must show `main.js` and `protocol.js` with HTTP 200;
5. **Create room** must trigger the microphone permission flow and then
   signaling connection.


## Hotfix 2 — invite parsing and development CSP

Observed in real-browser validation:

- a guest pasted the full invite URL into the join field;
- the browser forwarded that full URL as `roomId`;
- the rendezvous correctly rejected it as `invalid_message`.

Resolution:

- the browser now accepts either a raw room ID or the generated invite URL;
- invite parsing happens locally;
- only the validated room ID is sent to `room.join`;
- the rendezvous protocol validation remains strict;
- the invalid Chromium CSP token `ws://[::1]:8080` was removed from the development web server policy.

Evidence for the original failure was captured in browser HAR: the sent `room.join.payload.roomId` was the full `http://localhost:5173/?room=...` URL.
