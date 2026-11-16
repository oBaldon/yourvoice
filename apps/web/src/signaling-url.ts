export function buildSignalingUrl(pageUrl: string): string {
  const url = new URL(pageUrl);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  if (url.protocol === "ws:") url.port = "8080";
  url.pathname = "/ws";
  url.search = "";
  url.hash = "";
  return url.toString();
}
