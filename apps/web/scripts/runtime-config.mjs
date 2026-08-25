const MAX_STUN_URLS = 4;
const MAX_STUN_URL_LENGTH = 512;

export function parseStunUrls(value) {
  if (value === undefined || value.trim() === "") return [];

  const urls = value
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);

  if (urls.length > MAX_STUN_URLS) {
    throw new Error(`STUN_URLS supports at most ${MAX_STUN_URLS} entries`);
  }

  for (const url of urls) {
    if (url.length > MAX_STUN_URL_LENGTH) throw new Error("STUN URL is too long");
    if (!url.startsWith("stun:")) throw new Error("Only stun: URLs are allowed in STUN_URLS");
    if (url.includes("@")) throw new Error("STUN URLs must not contain credentials");
    if (/[\s"'<>]/.test(url)) throw new Error("Invalid STUN URL");
  }

  return [...new Set(urls)];
}
