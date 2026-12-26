"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { trafficPage, trafficSource } from "@/lib/store-traffic";

export function recordTraffic(cart = false) {
  try {
    const page = trafficPage(location.pathname);
    if (!page || navigator.doNotTrack === "1" || ("globalPrivacyControl" in navigator && navigator.globalPrivacyControl)
        || localStorage.getItem("aq_meta_landing_consent") === "no") return;
    const now = Date.now();
    const key = "aq_visit_v1";
    const previous = JSON.parse(localStorage.getItem(key) || "null");
    const fresh = !previous || now - previous.created >= 30 * 86400000;
    const id = fresh ? crypto.randomUUID() : previous.id;
    const source = fresh || now - previous.last >= 1800000 || (!cart && /[?&](utm_source|fbclid)=/.test(location.search))
      ? trafficSource(location.search, document.referrer, location.hostname) : previous.source;
    localStorage.setItem(key, JSON.stringify({ id, created: fresh ? now : previous.created, last: now, source }));
    void fetch("/api/store-traffic", {
      method: "POST", headers: {"Content-Type":"application/json"}, keepalive: true,
      referrerPolicy: "origin", body: JSON.stringify({ id, page, source, cart }),
    }).catch(() => {});
  } catch { /* Storage or tracking may be disabled. Never block checkout. */ }
}

export default function StoreTraffic() {
  const last = useRef("");
  const path = usePathname();
  useEffect(() => {
    if (last.current !== path) {
      last.current = path;
      recordTraffic();
    }
  }, [path]);
  return null;
}
