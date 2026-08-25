export const PROTOCOL_VERSION = "0.1.0" as const;

export type ProtocolVersion = typeof PROTOCOL_VERSION;

export interface VersionInfo {
  readonly service: "rendezvous";
  readonly protocolVersion: ProtocolVersion;
  readonly buildVersion: string;
}
