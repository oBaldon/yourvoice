import assert from "node:assert/strict";
import test from "node:test";

import {
  formatLastInterruption,
  SignalingObserver,
} from "../dist/signaling-state.js";

test("signaling observer counts an interruption once across repeated reconnect attempts", () => {
  const observer = new SignalingObserver();

  observer.markConnecting(false);
  observer.markConnected();
  observer.markInterrupted(1_000);
  observer.markInterrupted(2_000);

  assert.deepEqual(observer.snapshot(), {
    phase: "reconnecting",
    reconnects: 1,
    lastInterruptionAt: 1_000,
  });

  observer.markConnected();
  observer.markInterrupted(4_000);

  assert.deepEqual(observer.snapshot(), {
    phase: "reconnecting",
    reconnects: 2,
    lastInterruptionAt: 4_000,
  });
});

test("signaling observer does not couple signaling recovery to media state", () => {
  const observer = new SignalingObserver();

  observer.markConnecting(true);
  assert.equal(observer.phase, "reconnecting");

  observer.markConnected();
  assert.equal(observer.phase, "connected");

  observer.markUnavailable();
  assert.equal(observer.phase, "unavailable");
});

test("last interruption formatter is stable for diagnostics", () => {
  assert.equal(formatLastInterruption(null, 10_000), "none");
  assert.equal(formatLastInterruption(9_500, 10_000), "just now");
  assert.equal(formatLastInterruption(5_000, 10_000), "5s ago");
});


test("signaling observer exposes an expired signaling session without changing media state", () => {
  const observer = new SignalingObserver();
  observer.markConnecting(true);
  observer.markSessionExpired();
  assert.equal(observer.phase, "session_expired");
});
