export type AddressFamily = "IPv4" | "IPv6" | "masked" | "unknown";
export type CandidateKind = "host" | "srflx" | "prflx" | "relay" | "unknown";
export type NetworkState = "direct" | "limited" | "unavailable" | "checking";

export interface CandidateObservation {
  readonly family: AddressFamily;
  readonly type: CandidateKind;
  readonly protocol: string;
  readonly likelyCgnat: boolean;
}

export interface ConnectivitySnapshot {
  readonly state: NetworkState;
  readonly pathLabel: string;
  readonly localFamily: AddressFamily;
  readonly remoteFamily: AddressFamily;
  readonly localCandidateType: CandidateKind;
  readonly remoteCandidateType: CandidateKind;
  readonly protocol: string;
  readonly rttMs?: number;
  readonly jitterMs?: number;
  readonly packetLossPercent?: number;
  readonly likelyCgnat: boolean;
  readonly gathered: readonly CandidateObservation[];
}

type StatsRecord = Record<string, unknown> & { readonly type?: string; readonly id?: string };

export interface StatsLike {
  forEach(callback: (value: StatsRecord) => void): void;
  get(id: string): StatsRecord | undefined;
}

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

export function classifyAddressFamily(address: string | undefined): AddressFamily {
  if (address === undefined || address.length === 0) return "unknown";
  if (address.endsWith(".local")) return "masked";
  if (address.includes(":")) return "IPv6";
  if (IPV4_RE.test(address)) return "IPv4";
  return "masked";
}

export function isLikelyCgnatAddress(address: string | undefined): boolean {
  if (address === undefined || !IPV4_RE.test(address)) return false;
  const octets = address.split(".").map(Number);
  if (octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return false;
  return octets[0] === 100 && (octets[1] ?? 0) >= 64 && (octets[1] ?? 0) <= 127;
}

function candidateKind(value: unknown): CandidateKind {
  return value === "host" || value === "srflx" || value === "prflx" || value === "relay"
    ? value
    : "unknown";
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function observeIceCandidate(candidate: RTCIceCandidate): CandidateObservation {
  const address = typeof candidate.address === "string" ? candidate.address : undefined;
  return {
    family: classifyAddressFamily(address),
    type: candidateKind(candidate.type),
    protocol: typeof candidate.protocol === "string" ? candidate.protocol.toUpperCase() : "unknown",
    likelyCgnat: isLikelyCgnatAddress(address),
  };
}

export function dedupeCandidateObservations(
  observations: readonly CandidateObservation[],
): readonly CandidateObservation[] {
  const seen = new Set<string>();
  const output: CandidateObservation[] = [];
  for (const observation of observations) {
    const key = `${observation.family}|${observation.type}|${observation.protocol}|${observation.likelyCgnat}`;
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(observation);
  }
  return output;
}

export function analyzeConnectivity(
  report: StatsLike,
  connectionState: RTCPeerConnectionState,
  observations: readonly CandidateObservation[],
): ConnectivitySnapshot {
  let selectedPairId: string | undefined;
  let jitterSeconds: number | undefined;
  let packetsLost: number | undefined;
  let packetsReceived: number | undefined;

  report.forEach((stat) => {
    if (stat.type === "transport" && typeof stat.selectedCandidatePairId === "string") {
      selectedPairId = stat.selectedCandidatePairId;
    }
    if (stat.type === "inbound-rtp" && (stat.kind === "audio" || stat.mediaType === "audio")) {
      jitterSeconds ??= finiteNumber(stat.jitter);
      packetsLost ??= finiteNumber(stat.packetsLost);
      packetsReceived ??= finiteNumber(stat.packetsReceived);
    }
  });

  const gathered = dedupeCandidateObservations(observations);
  const base: ConnectivitySnapshot = {
    state: connectionState === "failed" || connectionState === "closed" ? "unavailable" : "checking",
    pathLabel: "No selected path",
    localFamily: "unknown",
    remoteFamily: "unknown",
    localCandidateType: "unknown",
    remoteCandidateType: "unknown",
    protocol: "unknown",
    ...(jitterSeconds === undefined ? {} : { jitterMs: Math.round(jitterSeconds * 1000 * 10) / 10 }),
    ...(
      packetsLost === undefined || packetsReceived === undefined || packetsLost + packetsReceived <= 0
        ? {}
        : {
            packetLossPercent:
              Math.round((Math.max(0, packetsLost) / (Math.max(0, packetsLost) + packetsReceived)) * 10_000) / 100,
          }
    ),
    likelyCgnat: gathered.some((candidate) => candidate.likelyCgnat),
    gathered,
  };

  if (selectedPairId === undefined) return base;

  const pair = report.get(selectedPairId);
  if (pair === undefined) return base;

  const localId = typeof pair.localCandidateId === "string" ? pair.localCandidateId : undefined;
  const remoteId = typeof pair.remoteCandidateId === "string" ? pair.remoteCandidateId : undefined;
  const local = localId === undefined ? undefined : report.get(localId);
  const remote = remoteId === undefined ? undefined : report.get(remoteId);

  const localAddress = typeof local?.address === "string" ? local.address : undefined;
  const remoteAddress = typeof remote?.address === "string" ? remote.address : undefined;
  const localFamily = classifyAddressFamily(localAddress);
  const remoteFamily = classifyAddressFamily(remoteAddress);
  const localType = candidateKind(local?.candidateType);
  const remoteType = candidateKind(remote?.candidateType);
  const protocol = typeof local?.protocol === "string" ? local.protocol.toUpperCase() : "unknown";
  const rttSeconds = finiteNumber(pair.currentRoundTripTime);
  const usesRelay = localType === "relay" || remoteType === "relay";
  const usesTcp = protocol === "TCP";
  const connected = connectionState === "connected";

  return {
    ...base,
    state:
      connectionState === "failed" || connectionState === "closed"
        ? "unavailable"
        : connected && !usesRelay && !usesTcp
          ? "direct"
          : connected
            ? "limited"
            : "checking",
    pathLabel: `${localFamily} ${protocol} • ${localType} ↔ ${remoteType}`,
    localFamily,
    remoteFamily,
    localCandidateType: localType,
    remoteCandidateType: remoteType,
    protocol,
    ...(rttSeconds === undefined ? {} : { rttMs: Math.round(rttSeconds * 1000) }),
    likelyCgnat:
      base.likelyCgnat || isLikelyCgnatAddress(localAddress) || isLikelyCgnatAddress(remoteAddress),
  };
}

export function networkStateLabel(state: NetworkState): string {
  switch (state) {
    case "direct":
      return "Direct connection available";
    case "limited":
      return "Limited network";
    case "unavailable":
      return "Direct connection unavailable";
    case "checking":
      return "Checking direct connection";
  }
}
