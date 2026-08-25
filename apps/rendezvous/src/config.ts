export interface AppConfig {
  readonly host: string;
  readonly port: number;
  readonly buildVersion: string;
  readonly roomTtlMs: number;
  readonly reconnectGraceMs: number;
  readonly maxRooms: number;
  readonly maxPeersPerRoom: number;
  readonly maxWsPayloadBytes: number;
  readonly rateLimitMessages: number;
  readonly rateLimitWindowMs: number;
}

function parseInteger(
  name: string,
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined) {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}`);
  }

  return parsed;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  return {
    host: env.HOST ?? "::",
    port: parseInteger("PORT", env.PORT, 8080, 1, 65535),
    buildVersion: env.BUILD_VERSION ?? "dev",
    roomTtlMs: parseInteger("ROOM_TTL_MS", env.ROOM_TTL_MS, 30 * 60_000, 60_000, 24 * 60 * 60_000),
    reconnectGraceMs: parseInteger("RECONNECT_GRACE_MS", env.RECONNECT_GRACE_MS, 15_000, 1_000, 5 * 60_000),
    maxRooms: parseInteger("MAX_ROOMS", env.MAX_ROOMS, 1_000, 1, 100_000),
    maxPeersPerRoom: parseInteger("MAX_PEERS_PER_ROOM", env.MAX_PEERS_PER_ROOM, 2, 2, 32),
    maxWsPayloadBytes: parseInteger("MAX_WS_PAYLOAD_BYTES", env.MAX_WS_PAYLOAD_BYTES, 16_384, 1_024, 1_048_576),
    rateLimitMessages: parseInteger("RATE_LIMIT_MESSAGES", env.RATE_LIMIT_MESSAGES, 120, 1, 10_000),
    rateLimitWindowMs: parseInteger("RATE_LIMIT_WINDOW_MS", env.RATE_LIMIT_WINDOW_MS, 10_000, 1_000, 60_000),
  };
}
