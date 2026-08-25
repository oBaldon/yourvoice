export type SignalingPhase =
  | "disconnected"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "unavailable"
  | "session_expired";

export interface SignalingSnapshot {
  readonly phase: SignalingPhase;
  readonly reconnects: number;
  readonly lastInterruptionAt: number | null;
}

export class SignalingObserver {
  #phase: SignalingPhase = "disconnected";
  #reconnects = 0;
  #lastInterruptionAt: number | null = null;

  get phase(): SignalingPhase {
    return this.#phase;
  }

  markConnecting(hasSession: boolean): void {
    this.#phase = hasSession ? "reconnecting" : "connecting";
  }

  markConnected(): void {
    this.#phase = "connected";
  }

  markInterrupted(now: number = Date.now()): void {
    if (this.#phase === "connected") {
      this.#reconnects += 1;
      this.#lastInterruptionAt = now;
    }
    this.#phase = "reconnecting";
  }

  markUnavailable(): void {
    this.#phase = "unavailable";
  }

  markSessionExpired(): void {
    this.#phase = "session_expired";
  }

  reset(): void {
    this.#phase = "disconnected";
    this.#reconnects = 0;
    this.#lastInterruptionAt = null;
  }

  snapshot(): SignalingSnapshot {
    return {
      phase: this.#phase,
      reconnects: this.#reconnects,
      lastInterruptionAt: this.#lastInterruptionAt,
    };
  }
}

export function formatLastInterruption(
  lastInterruptionAt: number | null,
  now: number = Date.now(),
): string {
  if (lastInterruptionAt === null) return "none";
  const elapsedSeconds = Math.max(0, Math.floor((now - lastInterruptionAt) / 1_000));
  return elapsedSeconds < 1 ? "just now" : `${elapsedSeconds}s ago`;
}
