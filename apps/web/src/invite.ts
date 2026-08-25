const ROOM_ID_PATTERN = /^[A-Za-z0-9_-]{20,64}$/;

export function parseRoomReference(value: string, baseUrl: string): string | null {
  const candidate = value.trim();
  if (candidate.length === 0) return null;
  if (ROOM_ID_PATTERN.test(candidate)) return candidate;

  try {
    const url = new URL(candidate, baseUrl);
    const roomIds = url.searchParams.getAll("room");
    if (roomIds.length !== 1) return null;

    const roomId = roomIds[0];
    return roomId !== undefined && ROOM_ID_PATTERN.test(roomId) ? roomId : null;
  } catch {
    return null;
  }
}
