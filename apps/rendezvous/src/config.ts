export interface AppConfig {
  readonly host: string;
  readonly port: number;
  readonly buildVersion: string;
}

function parsePort(value: string | undefined): number {
  if (value === undefined) {
    return 8080;
  }

  const port = Number(value);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535");
  }

  return port;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  return {
    host: env.HOST ?? "::",
    port: parsePort(env.PORT),
    buildVersion: env.BUILD_VERSION ?? "dev"
  };
}
