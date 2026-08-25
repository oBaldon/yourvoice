import assert from "node:assert/strict";
import { test } from "node:test";

import {
  analyzeConnectivity,
  classifyAddressFamily,
  dedupeCandidateObservations,
  isLikelyCgnatAddress,
  networkStateLabel,
} from "../dist/index.js";

function stats(records) {
  const byId = new Map(records.map((record) => [record.id, record]));
  return {
    forEach(callback) {
      byId.forEach((value) => callback(value));
    },
    get(id) {
      return byId.get(id);
    },
  };
}

test("classifies IPv4, IPv6, masked and CGNAT signals without retaining addresses", () => {
  assert.equal(classifyAddressFamily("203.0.113.20"), "IPv4");
  assert.equal(classifyAddressFamily("2001:db8::1"), "IPv6");
  assert.equal(classifyAddressFamily("peer-123.local"), "masked");
  assert.equal(isLikelyCgnatAddress("100.64.0.1"), true);
  assert.equal(isLikelyCgnatAddress("100.127.255.254"), true);
  assert.equal(isLikelyCgnatAddress("100.128.0.1"), false);
});

test("reports a direct UDP selected path and audio quality metrics", () => {
  const report = stats([
    { id: "transport", type: "transport", selectedCandidatePairId: "pair" },
    {
      id: "pair",
      type: "candidate-pair",
      localCandidateId: "local",
      remoteCandidateId: "remote",
      currentRoundTripTime: 0.031,
    },
    { id: "local", type: "local-candidate", address: "192.168.1.10", candidateType: "host", protocol: "udp" },
    { id: "remote", type: "remote-candidate", address: "2001:db8::20", candidateType: "host", protocol: "udp" },
    { id: "audio", type: "inbound-rtp", kind: "audio", jitter: 0.0045, packetsLost: 2, packetsReceived: 198 },
  ]);

  const snapshot = analyzeConnectivity(report, "connected", []);

  assert.equal(snapshot.state, "direct");
  assert.equal(snapshot.pathLabel, "IPv4 UDP • host ↔ host");
  assert.equal(snapshot.rttMs, 31);
  assert.equal(snapshot.jitterMs, 4.5);
  assert.equal(snapshot.packetLossPercent, 1);
});

test("relay or TCP selected paths are surfaced as limited rather than direct", () => {
  const report = stats([
    { id: "transport", type: "transport", selectedCandidatePairId: "pair" },
    { id: "pair", type: "candidate-pair", localCandidateId: "local", remoteCandidateId: "remote" },
    { id: "local", type: "local-candidate", address: "203.0.113.5", candidateType: "relay", protocol: "udp" },
    { id: "remote", type: "remote-candidate", address: "198.51.100.5", candidateType: "host", protocol: "udp" },
  ]);
  assert.equal(analyzeConnectivity(report, "connected", []).state, "limited");
});

test("candidate observations are deduplicated and labels stay user-facing", () => {
  const candidate = {
    family: "IPv6",
    type: "host",
    protocol: "UDP",
    likelyCgnat: false,
  };
  assert.deepEqual(dedupeCandidateObservations([candidate, candidate]), [candidate]);
  assert.equal(networkStateLabel("direct"), "Direct connection available");
  assert.equal(networkStateLabel("limited"), "Limited network");
  assert.equal(networkStateLabel("unavailable"), "Direct connection unavailable");
});
