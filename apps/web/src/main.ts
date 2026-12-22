import {
  PROTOCOL_VERSION,
  type IceCandidateData,
  type ServerMessage,
} from "@yourvoice/protocol";

import { parseRoomReference } from "./invite.js";
import { formatLastInterruption, SignalingObserver } from "./signaling-state.js";
import { buildSignalingUrl } from "./signaling-url.js";
import {
  analyzeConnectivity,
  networkStateLabel,
  observeIceCandidate,
  type CandidateObservation,
} from "@yourvoice/connectivity";

type Session = {
  roomId: string;
  peerId: string;
  sessionToken: string;
};

type Role = "host" | "guest";

type UiState = "idle" | "signaling" | "waiting" | "connecting" | "connected" | "reconnecting" | "closed" | "error";

const el = <T extends HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (node === null) throw new Error(`Missing #${id}`);
  return node as T;
};

const createButton = el<HTMLButtonElement>("create");
const joinButton = el<HTMLButtonElement>("join");
const roomInput = el<HTMLInputElement>("room");
const inviteOutput = el<HTMLInputElement>("invite");
const copyButton = el<HTMLButtonElement>("copy");
const muteButton = el<HTMLButtonElement>("mute");
const pttButton = el<HTMLButtonElement>("ptt");
const openMicButton = el<HTMLButtonElement>("open-mic");
const transmitText = el<HTMLElement>("transmit");
const closeButton = el<HTMLButtonElement>("close");
const statusText = el<HTMLElement>("status");
const securityText = el<HTMLElement>("security");
const pathText = el<HTMLElement>("path");
const networkText = el<HTMLElement>("network");
const advancedText = el<HTMLElement>("advanced");
const remoteAudio = el<HTMLAudioElement>("remote-audio");

let websocket: WebSocket | null = null;
const signalingObserver = new SignalingObserver();
let session: Session | null = null;
let role: Role | null = null;
let remotePeerId: string | null = null;
let pc: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let intentionalSocketClose = false;
let reconnectAttempt = 0;
let pendingResumeMessageId: string | null = null;
let reconnectTimer: number | null = null;
let heartbeatTimer: number | null = null;
let heartbeatNonce: string | null = null;
let heartbeatSentAt = 0;
let messageCounter = 0;
let muted = false;
let pttHeld = false;
let statsTimer: number | null = null;
let iceRestartInFlight = false;
let recoveryUnavailable = false;
const pendingIce: Array<RTCIceCandidateInit | null> = [];
const gatheredCandidates: CandidateObservation[] = [];
const SIGNALING_HEARTBEAT_INTERVAL_MS = 3_000;
const SIGNALING_HEARTBEAT_TIMEOUT_MS = 7_000;

function setState(state: UiState, detail?: string): void {
  statusText.textContent = detail ?? {
    idle: "Ready",
    signaling: "Connecting signaling",
    waiting: "Waiting for peer",
    connecting: "Connecting peer",
    connected: "Direct connection available",
    reconnecting: "Reconnecting",
    closed: "Closed",
    error: "Connection error",
  }[state];

  statusText.dataset.state = state;
}

function showRecoveryUnavailable(): void {
  if (pc?.connectionState === "failed" || pc?.iceConnectionState === "failed") {
    setState("error", "Media failed; automatic recovery unavailable. Close and start a new session.");
  } else if (pc?.connectionState === "connected") {
    setState("connected", "Media connected; automatic recovery unavailable");
  } else {
    setState("reconnecting", "Signaling membership expired; automatic recovery unavailable. Close and start a new session if media fails.");
  }
}

function wsUrl(): string {
  return buildSignalingUrl(location.href);
}

function signalingStateLabel(): string {
  return signalingObserver.phase;
}

function stopHeartbeat(): void {
  if (heartbeatTimer !== null) {
    window.clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  heartbeatNonce = null;
  heartbeatSentAt = 0;
}

function startHeartbeat(socket: WebSocket): void {
  stopHeartbeat();

  const tick = (): void => {
    if (websocket !== socket || socket.readyState !== WebSocket.OPEN) return;

    const now = Date.now();

    if (
      heartbeatNonce !== null &&
      now - heartbeatSentAt >= SIGNALING_HEARTBEAT_TIMEOUT_MS
    ) {
      signalingObserver.markInterrupted(now);
      stopHeartbeat();
      websocket = null;
      socket.close(4000, "heartbeat_timeout");
      scheduleSignalReconnect();
      return;
    }

    if (heartbeatNonce !== null) return;

    const nonce = nextMessageId("hb");
    heartbeatNonce = nonce;
    heartbeatSentAt = now;

    socket.send(JSON.stringify({
      protocolVersion: PROTOCOL_VERSION,
      messageId: nextMessageId("web"),
      type: "signal.ping",
      payload: { nonce },
    }));
  };

  heartbeatTimer = window.setInterval(tick, SIGNALING_HEARTBEAT_INTERVAL_MS);
  tick();
}

function acceptHeartbeat(nonce: string): void {
  if (heartbeatNonce !== nonce) return;
  heartbeatNonce = null;
  heartbeatSentAt = 0;
}

function nextMessageId(prefix: string): string {
  messageCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${messageCounter.toString(36)}`;
}

function send(type: string, payload: Record<string, unknown>): string {
  if (websocket?.readyState !== WebSocket.OPEN) {
    throw new Error("Signaling socket is not open");
  }

  const messageId = nextMessageId("web");
  websocket.send(JSON.stringify({
    protocolVersion: PROTOCOL_VERSION,
    messageId,
    type,
    payload,
  }));
  return messageId;
}

function parseServerMessage(raw: string): ServerMessage | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (
    record.protocolVersion !== PROTOCOL_VERSION ||
    typeof record.messageId !== "string" ||
    typeof record.type !== "string" ||
    typeof record.payload !== "object" ||
    record.payload === null ||
    Array.isArray(record.payload)
  ) return null;

  return value as ServerMessage;
}

async function connectSocket(): Promise<void> {
  if (
    websocket?.readyState === WebSocket.OPEN ||
    websocket?.readyState === WebSocket.CONNECTING
  ) {
    return;
  }

  signalingObserver.markConnecting(session !== null);
  setState(session === null ? "signaling" : "reconnecting");

  const socket = new WebSocket(wsUrl());
  websocket = socket;

  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      if (websocket === socket) websocket = null;
      socket.close(4001, "connect_timeout");
      reject(new Error("Signaling timeout"));
    }, 5_000);

    socket.addEventListener("open", () => {
      window.clearTimeout(timeout);
      if (websocket !== socket) {
        socket.close(1000, "stale_socket");
        return;
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (session === null) {
        reconnectAttempt = 0;
        signalingObserver.markConnected();
      }
      resolve();
    }, { once: true });

    socket.addEventListener("error", () => {
      window.clearTimeout(timeout);
      reject(new Error("Signaling failed"));
    }, { once: true });
  });

  socket.addEventListener("message", (event) => {
    if (websocket !== socket || typeof event.data !== "string") return;
    const message = parseServerMessage(event.data);
    if (message === null) {
      setState("error", "Invalid signaling response");
      return;
    }
    void handleServerMessage(message);
  });

  socket.addEventListener("close", () => {
    if (websocket !== socket) return;
    stopHeartbeat();
    websocket = null;

    if (intentionalSocketClose || session === null) {
      signalingObserver.reset();
      return;
    }

    signalingObserver.markInterrupted();
    scheduleSignalReconnect();
  });

  startHeartbeat(socket);

  if (session !== null) {
    pendingResumeMessageId = send("room.resume", {
      roomId: session.roomId,
      peerId: session.peerId,
      sessionToken: session.sessionToken,
    });
  }
}

function reconnectDelayMs(attempt: number): number {
  const base = [250, 500, 1_000, 2_000, 3_000, 5_000][Math.min(attempt, 5)] ?? 5_000;
  const jitter = 0.8 + Math.random() * 0.4;
  return Math.max(100, Math.round(base * jitter));
}

function scheduleSignalReconnect(): void {
  if (session === null || intentionalSocketClose) return;
  if (signalingObserver.phase === "session_expired") return;
  if (reconnectTimer !== null) return;

  signalingObserver.markInterrupted();
  if (reconnectAttempt >= 6) {
    signalingObserver.markUnavailable();
    setState(
      "reconnecting",
      pc?.connectionState === "connected"
        ? "Signaling unavailable; retrying while voice continues"
        : "Signaling unavailable; retrying",
    );
  } else {
    setState(
      "reconnecting",
      pc?.connectionState === "connected"
        ? "Signaling reconnecting; voice continues"
        : "Signaling reconnecting",
    );
  }

  const delay = reconnectDelayMs(reconnectAttempt);
  reconnectAttempt += 1;

  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    void connectSocket().catch(() => {
      if (websocket?.readyState === WebSocket.CONNECTING) {
        websocket.close(4002, "reconnect_failed");
        websocket = null;
      }
      scheduleSignalReconnect();
    });
  }, delay);
}

async function ensureMicrophone(): Promise<MediaStream> {
  if (localStream !== null) return localStream;

  localStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
    video: false,
  });

  applyTransmitState();
  return localStream;
}

function applyTransmitState(): void {
  const enabled = !muted && (!pttButton.dataset.enabled || pttHeld);
  for (const track of localStream?.getAudioTracks() ?? []) {
    track.enabled = enabled;
  }
  muteButton.textContent = muted ? "Unmute" : "Mute";
  muteButton.setAttribute("aria-pressed", String(muted));
  const pttEnabled = pttButton.dataset.enabled === "true";
  pttButton.setAttribute("aria-pressed", String(pttEnabled));
  pttButton.dataset.state = pttEnabled ? (pttHeld && !muted ? "talking" : "waiting") : "off";
  pttButton.textContent = !pttEnabled ? "PTT off · Hold to talk"
    : muted ? "PTT on · Mic muted"
    : pttHeld ? "PTT on · Mic open" : "PTT on · Hold to talk";
  openMicButton.hidden = !pttEnabled;
  const hasMicrophone = localStream?.getAudioTracks().some((track) => track.readyState === "live") ?? false;
  transmitText.dataset.state = !hasMicrophone ? "inactive" : enabled ? "open" : "silent";
  transmitText.textContent = !hasMicrophone ? "Microphone inactive"
    : muted ? "Microphone muted"
    : pttEnabled ? (pttHeld ? "Microphone open · PTT held" : "Microphone silent · Hold PTT to speak")
    : "Microphone open · Open mic mode";
}

type RuntimeConfig = {
  readonly stunUrls: readonly string[];
};

let runtimeConfigPromise: Promise<RuntimeConfig> | null = null;

async function loadRuntimeConfig(): Promise<RuntimeConfig> {
  runtimeConfigPromise ??= fetch("/runtime-config.json", {
    cache: "no-store",
    credentials: "same-origin",
  }).then(async (response) => {
    if (!response.ok) throw new Error("Unable to load runtime connectivity config");
    const value: unknown = await response.json();
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("Invalid runtime connectivity config");
    }
    const stunUrls = (value as Record<string, unknown>).stunUrls;
    if (!Array.isArray(stunUrls) || !stunUrls.every((url) => typeof url === "string" && url.startsWith("stun:"))) {
      throw new Error("Invalid STUN configuration");
    }
    return { stunUrls };
  });
  return runtimeConfigPromise;
}

async function rtcConfig(): Promise<RTCConfiguration> {
  const runtime = await loadRuntimeConfig();
  return {
    iceServers: runtime.stunUrls.length === 0 ? [] : [{ urls: [...runtime.stunUrls] }],
    bundlePolicy: "max-bundle",
  };
}

async function ensurePeerConnection(): Promise<RTCPeerConnection> {
  if (pc !== null) return pc;
  const stream = await ensureMicrophone();
  const connection = new RTCPeerConnection(await rtcConfig());
  pc = connection;

  for (const track of stream.getAudioTracks()) {
    connection.addTrack(track, stream);
  }

  connection.addEventListener("track", (event) => {
    const [streamFromPeer] = event.streams;
    if (streamFromPeer !== undefined) {
      remoteAudio.srcObject = streamFromPeer;
      void remoteAudio.play().catch(() => {
        // Browsers may require a user gesture; create/join already supplies one.
      });
    }
  });

  connection.addEventListener("icecandidate", (event) => {
    if (event.candidate !== null) {
      gatheredCandidates.push(observeIceCandidate(event.candidate));
    }

    if (session === null || remotePeerId === null) return;

    const candidate: IceCandidateData | null = event.candidate === null
      ? null
      : {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
          usernameFragment: event.candidate.usernameFragment,
        };

    send("ice.candidate", {
      roomId: session.roomId,
      targetPeerId: remotePeerId,
      candidate,
    });
  });

  connection.addEventListener("connectionstatechange", () => {
    switch (connection.connectionState) {
      case "connected":
        iceRestartInFlight = false;
        setState("connected", recoveryUnavailable ? "Media connected; automatic recovery unavailable" : undefined);
        securityText.textContent = "WebRTC transport connected • Application E2EE not yet implemented";
        startStats();
        break;
      case "connecting":
      case "new":
        setState("connecting", recoveryUnavailable ? "Media connecting; automatic recovery unavailable" : undefined);
        break;
      case "failed":
        if (recoveryUnavailable) {
          setState("error", "Media failed; automatic recovery unavailable. Close and start a new session.");
        } else if (websocket?.readyState !== WebSocket.OPEN) {
          setState("reconnecting", "Media failed; signaling unavailable. Waiting for signaling, or close and start a new session.");
        } else {
          setState("reconnecting", "Media path failed; restarting ICE");
          requestIceRestart();
        }
        break;
      case "closed":
        setState("closed");
        break;
      case "disconnected":
        setState("reconnecting", recoveryUnavailable ? "Media disconnected; automatic recovery unavailable. Close and start a new session if it fails." : "Media path temporarily disconnected");
        break;
    }
  });

  connection.addEventListener("iceconnectionstatechange", () => {
    if (connection.iceConnectionState === "failed") {
      requestIceRestart();
    }
  });

  return connection;
}

function requestIceRestart(): void {
  if (
    role !== "host" ||
    recoveryUnavailable ||
    pc === null ||
    iceRestartInFlight ||
    websocket?.readyState !== WebSocket.OPEN
  ) {
    return;
  }

  iceRestartInFlight = true;
  pc.restartIce();
  void createAndSendOffer().catch(() => {
    iceRestartInFlight = false;
    setState("reconnecting", "ICE restart waiting for signaling");
  });
}

async function createAndSendOffer(): Promise<void> {
  if (session === null || remotePeerId === null) return;
  const connection = await ensurePeerConnection();

  const offer = await connection.createOffer();
  await connection.setLocalDescription(offer);

  if (connection.localDescription?.sdp === undefined) return;

  send("rtc.offer", {
    roomId: session.roomId,
    targetPeerId: remotePeerId,
    sdp: connection.localDescription.sdp,
  });
}

async function handleOffer(fromPeerId: string, sdp: string): Promise<void> {
  if (session === null) return;
  remotePeerId = fromPeerId;
  const connection = await ensurePeerConnection();

  await connection.setRemoteDescription({ type: "offer", sdp });
  await flushPendingIce(connection);

  const answer = await connection.createAnswer();
  await connection.setLocalDescription(answer);

  if (connection.localDescription?.sdp === undefined) return;

  send("rtc.answer", {
    roomId: session.roomId,
    targetPeerId: fromPeerId,
    sdp: connection.localDescription.sdp,
  });
}

async function handleAnswer(fromPeerId: string, sdp: string): Promise<void> {
  if (pc === null || remotePeerId !== fromPeerId) return;
  await pc.setRemoteDescription({ type: "answer", sdp });
  await flushPendingIce(pc);
}

async function handleIce(candidate: IceCandidateData | null): Promise<void> {
  const init: RTCIceCandidateInit | null = candidate === null
    ? null
    : {
        candidate: candidate.candidate,
        ...(candidate.sdpMid === undefined ? {} : { sdpMid: candidate.sdpMid }),
        ...(candidate.sdpMLineIndex === undefined ? {} : { sdpMLineIndex: candidate.sdpMLineIndex }),
        ...(candidate.usernameFragment === undefined ? {} : { usernameFragment: candidate.usernameFragment }),
      };

  if (pc === null || pc.remoteDescription === null) {
    pendingIce.push(init);
    return;
  }

  await pc.addIceCandidate(init);
}

async function flushPendingIce(connection: RTCPeerConnection): Promise<void> {
  while (pendingIce.length > 0) {
    await connection.addIceCandidate(pendingIce.shift() ?? null);
  }
}

async function handleServerMessage(message: ServerMessage): Promise<void> {
  switch (message.type) {
    case "room.created":
      session = message.payload;
      role = "host";
      roomInput.value = session.roomId;
      updateInvite(session.roomId);
      setState("waiting");
      return;

    case "room.joined":
      session = message.payload;
      role = "guest";
      remotePeerId = message.payload.peers.find((peer) => peer.peerId !== session?.peerId && peer.connected)?.peerId ?? null;
      updateInvite(session.roomId);
      setState(remotePeerId === null ? "waiting" : "connecting");
      await ensurePeerConnection();
      return;

    case "room.resumed":
      pendingResumeMessageId = null;
      reconnectAttempt = 0;
      signalingObserver.markConnected();
      if (!message.payload.acceptingJoins) recoveryUnavailable = true;
      session = message.payload;
      remotePeerId = message.payload.peers.find((peer) => peer.peerId !== session?.peerId && peer.connected)?.peerId ?? remotePeerId;
      if (recoveryUnavailable) showRecoveryUnavailable();
      else setState(pc?.connectionState === "connected" ? "connected" : "connecting");
      if (pc?.iceConnectionState === "failed") requestIceRestart();
      return;

    case "peer.joined":
      if (session === null || message.payload.roomId !== session.roomId) return;
      if (message.payload.peer.peerId === session.peerId) return;
      remotePeerId = message.payload.peer.peerId;
      if (role === "host") await createAndSendOffer();
      return;

    case "peer.left":
      if (message.payload.peerId === remotePeerId) {
        if (message.payload.reason === "disconnect_timeout") {
          recoveryUnavailable = true;
          showRecoveryUnavailable();
          return;
        }
        remotePeerId = null;
        closePeerConnection();
        setState("waiting", "Peer left");
      }
      return;

    case "rtc.offer":
      await handleOffer(message.payload.fromPeerId, message.payload.sdp);
      return;

    case "rtc.answer":
      await handleAnswer(message.payload.fromPeerId, message.payload.sdp);
      return;

    case "ice.candidate":
      if (message.payload.fromPeerId !== remotePeerId && remotePeerId !== null) return;
      remotePeerId ??= message.payload.fromPeerId;
      await handleIce(message.payload.candidate);
      return;

    case "room.closed":
      if (message.payload.reason === "expired" && recoveryUnavailable) {
        showRecoveryUnavailable();
        return;
      }
      resetRoom("Room closed");
      return;

    case "signal.pong":
      acceptHeartbeat(message.payload.nonce);
      return;

    case "error":
      if (
        pendingResumeMessageId !== null &&
        message.payload.requestMessageId === pendingResumeMessageId &&
        (message.payload.code === "resume_rejected" ||
          message.payload.code === "room_not_found" ||
          message.payload.code === "peer_not_found")
      ) {
        pendingResumeMessageId = null;
        signalingObserver.markSessionExpired();
        recoveryUnavailable = true;
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        showRecoveryUnavailable();
        return;
      }
      setState("error", `${message.payload.code}: ${message.payload.message}`);
      return;

    case "ack":
      return;
  }
}

function updateInvite(roomId: string): void {
  const url = new URL(location.href);
  url.search = "";
  url.searchParams.set("room", roomId);
  inviteOutput.value = url.toString();
}

function closePeerConnection(): void {
  if (statsTimer !== null) {
    window.clearInterval(statsTimer);
    statsTimer = null;
  }
  pc?.close();
  pc = null;
  pendingIce.length = 0;
  remoteAudio.srcObject = null;
  pathText.textContent = "No selected path";
  networkText.textContent = "Checking direct connection";
  advancedText.textContent = "";
  gatheredCandidates.length = 0;
}

function resetRoom(reason: string): void {
  stopHeartbeat();
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  signalingObserver.reset();
  reconnectAttempt = 0;
  pendingResumeMessageId = null;
  recoveryUnavailable = false;
  closePeerConnection();
  for (const track of localStream?.getTracks() ?? []) track.stop();
  localStream = null;
  pttHeld = false;
  applyTransmitState();
  session = null;
  remotePeerId = null;
  role = null;
  setState("closed", reason);
}

async function startRoom(asRole: Role): Promise<void> {
  intentionalSocketClose = false;
  createButton.disabled = true;
  joinButton.disabled = true;

  try {
    await ensureMicrophone();
    await connectSocket();

    if (asRole === "host") {
      send("room.create", {});
    } else {
      const roomId = parseRoomReference(roomInput.value, location.href);
      if (roomId === null) {
        throw new Error("Enter a valid Room ID or invite link");
      }
      roomInput.value = roomId;
      send("room.join", { roomId });
    }
  } catch (error) {
    setState("error", error instanceof Error ? error.message : "Unable to start");
    createButton.disabled = false;
    joinButton.disabled = false;
  }
}

async function closeRoom(): Promise<void> {
  if (session !== null && websocket?.readyState === WebSocket.OPEN) {
    send(role === "host" ? "room.close" : "peer.leave", { roomId: session.roomId });
  }

  intentionalSocketClose = true;
  stopHeartbeat();
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  websocket?.close();
  websocket = null;
  resetRoom("Closed");
  createButton.disabled = false;
  joinButton.disabled = false;
}

function startStats(): void {
  if (statsTimer !== null) return;
  void updateStats();
  statsTimer = window.setInterval(() => void updateStats(), 2_000);
}

async function updateStats(): Promise<void> {
  if (pc === null) return;
  const report = await pc.getStats();
  const snapshot = analyzeConnectivity(report, pc.connectionState, gatheredCandidates);

  pathText.textContent = snapshot.pathLabel;
  networkText.textContent = networkStateLabel(snapshot.state);

  const gathered = snapshot.gathered.length === 0
    ? "none observed"
    : snapshot.gathered
        .map((candidate) => `${candidate.family}/${candidate.type}/${candidate.protocol}`)
        .join(", ");

  const signaling = signalingObserver.snapshot();

  advancedText.textContent = [
    `Signaling: ${signalingStateLabel()}`,
    `Signaling reconnects: ${signaling.reconnects}`,
    `Last signaling interruption: ${formatLastInterruption(signaling.lastInterruptionAt)}`,
    `ICE: ${pc.iceConnectionState}`,
    `Media: ${pc.connectionState}`,
    `Network: ${networkStateLabel(snapshot.state)}`,
    `Selected path: ${snapshot.pathLabel}`,
    `RTT: ${snapshot.rttMs === undefined ? "unavailable" : `${snapshot.rttMs} ms`}`,
    `Jitter: ${snapshot.jitterMs === undefined ? "unavailable" : `${snapshot.jitterMs} ms`}`,
    `Packet loss: ${snapshot.packetLossPercent === undefined ? "unavailable" : `${snapshot.packetLossPercent}%`}`,
    `Local family: ${snapshot.localFamily}`,
    `Remote family: ${snapshot.remoteFamily}`,
    `Gathered: ${gathered}`,
    `Likely CGNAT signal: ${snapshot.likelyCgnat ? "yes (heuristic)" : "not observed"}`,
  ].join("\n");
}

createButton.addEventListener("click", () => void startRoom("host"));
joinButton.addEventListener("click", () => void startRoom("guest"));

copyButton.addEventListener("click", async () => {
  if (inviteOutput.value.length === 0) return;
  await navigator.clipboard.writeText(inviteOutput.value);
  copyButton.textContent = "Copied";
  window.setTimeout(() => { copyButton.textContent = "Copy"; }, 1_000);
});

muteButton.addEventListener("click", () => {
  muted = !muted;
  applyTransmitState();
});

pttButton.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  pttButton.setPointerCapture(event.pointerId);
  pttButton.dataset.enabled = "true";
  pttHeld = true;
  applyTransmitState();
});
pttButton.addEventListener("pointerup", () => {
  pttHeld = false;
  applyTransmitState();
});
pttButton.addEventListener("pointercancel", () => {
  pttHeld = false;
  applyTransmitState();
});
pttButton.addEventListener("lostpointercapture", () => {
  pttHeld = false;
  applyTransmitState();
});
pttButton.addEventListener("keydown", (event) => {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  pttButton.dataset.enabled = "true";
  pttHeld = true;
  applyTransmitState();
});
pttButton.addEventListener("keyup", (event) => {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  pttHeld = false;
  applyTransmitState();
});
function releasePtt(): void {
  pttHeld = false;
  applyTransmitState();
}
pttButton.addEventListener("blur", releasePtt);
window.addEventListener("blur", releasePtt);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releasePtt();
});
openMicButton.addEventListener("click", () => {
  delete pttButton.dataset.enabled;
  pttHeld = false;
  applyTransmitState();
});
pttButton.addEventListener("blur", releasePtt);
window.addEventListener("blur", releasePtt);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) releasePtt();
});
openMicButton.addEventListener("click", () => {
  delete pttButton.dataset.enabled;
  pttHeld = false;
  applyTransmitState();
});
pttButton.addEventListener("dblclick", () => {
  delete pttButton.dataset.enabled;
  pttHeld = false;
  applyTransmitState();
});

closeButton.addEventListener("click", () => void closeRoom());

const initialRoom = parseRoomReference(location.href, location.href);
if (initialRoom !== null) roomInput.value = initialRoom;

securityText.textContent = "Application E2EE not yet implemented";
networkText.textContent = "Checking direct connection";
setState("idle");
applyTransmitState();
