export const sources = ["Facebook", "Instagram", "WhatsApp", "Google", "Meta", "Other", "Direct / unknown"] as const;

export function trafficSource(search: string, referrer: string, host: string) {
  const params = new URLSearchParams(search);
  const tag = params.get("utm_source")?.toLowerCase();
  let domain = "";
  try { domain = new URL(referrer).hostname.toLowerCase(); } catch {}
  if (tag === "ig" || tag === "instagram") return "Instagram";
  if (tag === "fb" || tag === "facebook") return "Facebook";
  if (tag === "wa" || tag === "whatsapp") return "WhatsApp";
  if (tag === "google") return "Google";
  if (/(^|\.)instagram\.com$/.test(domain)) return "Instagram";
  if (/(^|\.)facebook\.com$/.test(domain)) return "Facebook";
  if (/(^|\.)(whatsapp\.com|wa\.me)$/.test(domain)) return "WhatsApp";
  if (params.has("fbclid") || tag === "meta") return "Meta";
  if (/(^|\.)google\.(com|co\.in)$/.test(domain)) return "Google";
  return tag || (domain && domain !== host) ? "Other" : "Direct / unknown";
}

export function trafficPage(path: string) {
  if (path === "/") return "Home";
  if (path === "/checkout") return "Checkout";
  const id = /^\/products\/(?:[a-z0-9-]+-)?([1-9]\d{0,7})$/.exec(path)?.[1];
  return id ? "Product " + id : null;
}
