export class SlidingWindowRateLimiter {
  readonly #limit: number;
  readonly #windowMs: number;
  readonly #timestamps: number[] = [];
  readonly #now: () => number;

  constructor(
    limit: number,
    windowMs: number,
    now: () => number = Date.now,
  ) {
    this.#limit = limit;
    this.#windowMs = windowMs;
    this.#now = now;
  }

  allow(): boolean {
    const now = this.#now();
    const cutoff = now - this.#windowMs;

    while (
      this.#timestamps.length > 0 &&
      (this.#timestamps[0] ?? Number.POSITIVE_INFINITY) <= cutoff
    ) {
      this.#timestamps.shift();
    }

    if (this.#timestamps.length >= this.#limit) {
      return false;
    }

    this.#timestamps.push(now);
    return true;
  }
}
