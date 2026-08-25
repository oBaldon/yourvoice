import {
  PROTOCOL_VERSION,
  type IceCandidateData,
  type ServerMessage,
} from "@yourvoice/protocol";

import { parseRoomReference } from "./invite.js";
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
const closeButton = el<HTMLButtonElement>("close");
const statusText = el<HTMLElement>("status");
const securityText = el<HTMLElement>("security");
const pathText = el<HTMLElement>("path");
const networkText = el<HTMLElement>("network");
const advancedText = el<HTMLElement>("advanced");
const remoteAudio = el<HTMLAudioElement>("remote-audio");

let websocket: WebSocket | null = null;
let session: Session | null = null;
let role: Role | null = null;
let remotePeerId: string | null = null;
let pc: RTCPeerConnection | null = null;
let localStream: MediaStream | null = null;
let intentionalSocketClose = false;
let reconnectAttempt = 0;
let messageCounter = 0;
let muted = false;
let pttHeld = false;
let statsTimer: number | null = null;
let iceRestartInFlight = false;
const pendingIce: Array<RTCIceCandidateInit | null> = [];
const gatheredCandidates: CandidateObservation[] = [];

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

function wsUrl(): string {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return `${scheme}//${location.hostname}:8080/ws`;
}

function nextMessageId(prefix: string): string {
  messageCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${messageCounter.toString(36)}`;
}

function send(type: string, payload: Record<string, unknown>): void {
  if (websocket?.readyState !== WebSocket.OPEN) {
    throw new Error("Signaling socket is not open");
  }

  websocket.send(JSON.stringify({
    protocolVersion: PROTOCOL_VERSION,
    messageId: nextMessageId("web"),
    type,
    payload,
  }));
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
  setState(session === null ? "signaling" : "reconnecting");
  const socket = new WebSocket(wsUrl());
  websocket = socket;

  await new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error("Signaling timeout")), 5_000);

    socket.addEventListener("open", () => {
      window.clearTimeout(timeout);
      reconnectAttempt = 0;
      resolve();
    }, { once: true });

    socket.addEventListener("error", () => {
      window.clearTimeout(timeout);
      reject(new Error("Signaling failed"));
    }, { once: true });
  });

  socket.addEventListener("message", (event) => {
    if (typeof event.data !== "string") return;
    const message = parseServerMessage(event.data);
    if (message === null) {
      setState("error", "Invalid signaling response");
      return;
    }
    void handleServerMessage(message);
  });

  socket.addEventListener("close", () => {
    if (intentionalSocketClose || session === null) return;
    scheduleSignalReconnect();
  });

  if (session !== null) {
    send("room.resume", {
      roomId: session.roomId,
      peerId: session.peerId,
      sessionToken: session.sessionToken,
    });
  }
}

function scheduleSignalReconnect(): void {
  if (reconnectAttempt >= 6 || session === null) {
    setState("error", "Signaling unavailable");
    return;
  }

  setState("reconnecting", "Signaling reconnecting");
  const delays = [250, 500, 1_000, 2_000, 3_000, 5_000];
  const delay = delays[reconnectAttempt] ?? 5_000;
  reconnectAttempt += 1;

  window.setTimeout(() => {
    void connectSocket().catch(() => scheduleSignalReconnect());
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
        setState("connected");
        securityText.textContent = "WebRTC transport connected • Application E2EE not yet implemented";
        startStats();
        break;
      case "connecting":
      case "new":
        setState("connecting");
        break;
      case "failed":
        setState("reconnecting", "Media path failed; restarting ICE");
        requestIceRestart();
        break;
      case "closed":
        setState("closed");
        break;
      case "disconnected":
        setState("reconnecting", "Media path temporarily disconnected");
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
      session = message.payload;
      remotePeerId = message.payload.peers.find((peer) => peer.peerId !== session?.peerId && peer.connected)?.peerId ?? remotePeerId;
      setState(pc?.connectionState === "connected" ? "connected" : "connecting");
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
      resetRoom("Room closed");
      return;

    case "error":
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
  closePeerConnection();
  for (const track of localStream?.getTracks() ?? []) track.stop();
  localStream = null;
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

  advancedText.textContent = [
    `ICE: ${pc.iceConnectionState}`,
    `Connection: ${pc.connectionState}`,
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

pttButton.addEventListener("pointerdown", () => {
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
