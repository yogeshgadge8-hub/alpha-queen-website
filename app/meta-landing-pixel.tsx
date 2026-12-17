"use client";

import { useEffect, useSyncExternalStore } from "react";
import styles from "./meta-landing-pixel.module.css";

const pixelId = "161050025329691";
const key = "aq_meta_landing_consent";
type Pixel = ((...args: unknown[]) => void) & {
  callMethod?: (...args: unknown[]) => void;
  queue?: unknown[][];
  loaded?: boolean;
  version?: string;
  push?: Pixel;
};

let initialized = false;
let viewed = false;
const purchases = new Set<string>();
let fallbackChoice = "";
const subscribe = (notify: () => void) => {
  window.addEventListener("aq-meta-choice", notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener("aq-meta-choice", notify);
    window.removeEventListener("storage", notify);
  };
};
const readChoice = () => {
  try { return localStorage.getItem(key) ?? fallbackChoice; } catch { return fallbackChoice; }
};
const setChoice = (choice: string) => {
  fallbackChoice = choice;
  try { localStorage.setItem(key, choice); } catch { /* Use this tab only. */ }
  window.dispatchEvent(new Event("aq-meta-choice"));
};

export function trackMeta(
  event: "PageView" | "AddToCart" | "InitiateCheckout" | "Purchase",
  data?: { value: number; currency: "INR" },
  paymentReference?: string,
) {
  if (readChoice() !== "yes") return;
  if (event === "PageView" && viewed) return;
  const productPage = /^\/products\/[a-z0-9-]+$/.test(location.pathname);
  const checkout = location.pathname === "/checkout";
  if (event === "PageView" && location.pathname !== "/products/hair-bath-value-combo-16") return;
  if (event === "AddToCart" && !productPage) return;
  if ((event === "InitiateCheckout" || event === "Purchase") && !checkout) return;
  if (data && (!Number.isFinite(data.value) || data.value <= 0)) return;
  // The Pixel includes the page URL. Do not load it on URLs containing other inputs.
  const safeKeys = new Set(["fbclid", "utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"]);
  if (checkout) { safeKeys.add("items"); safeKeys.add("from"); }
  if (location.hash || [...new URLSearchParams(location.search).keys()].some((name) => !safeKeys.has(name))) return;
  if (checkout) {
    const params = new URLSearchParams(location.search);
    if (!/^(?:\d+(?:,\d+)*)?$/.test(params.get("items") ?? "")) return;
    if (params.has("from") && params.get("from") !== "cart") return;
  }
  if (event === "Purchase") {
    if (!paymentReference || purchases.has(paymentReference)) return;
    try {
      const purchaseKey = "aq_meta_purchase:" + paymentReference;
      if (sessionStorage.getItem(purchaseKey)) return;
      sessionStorage.setItem(purchaseKey, "1");
    } catch { /* In-memory deduplication remains available. */ }
    purchases.add(paymentReference);
  }
  const w = window as Window & { fbq?: Pixel; _fbq?: Pixel };
  if (!w.fbq) {
    const fbq: Pixel = (...args) => {
      if (fbq.callMethod) fbq.callMethod(...args);
      else fbq.queue?.push(args);
    };
    fbq.push = fbq;
    fbq.loaded = true;
    fbq.version = "2.0";
    fbq.queue = [];
    w.fbq = w._fbq = fbq;
    const script = document.createElement("script");
    script.async = true;
    script.src = "https://connect.facebook.net/en_US/fbevents.js";
    document.head.appendChild(script);
  }
  if (!initialized) {
    initialized = true;
    w.fbq("set", "autoConfig", false, pixelId);
    w.fbq("init", pixelId);
  }
  if (event === "PageView") viewed = true;
  w.fbq("trackSingle", pixelId, event, data ?? {});
}

export default function MetaLandingPixel() {
  const choice = useSyncExternalStore<string | null>(subscribe, readChoice, () => null);
  useEffect(() => {
    const w = window as Window & { fbq?: Pixel };
    if (choice === "yes") {
      if (initialized) w.fbq?.("consent", "grant");
      trackMeta("PageView");
    } else if (initialized) w.fbq?.("consent", "revoke");
  }, [choice]);
  if (choice === null) return null;
  return choice ? <button type="button" className={styles.preferences} onClick={() => setChoice("")}>Ad privacy choices</button> :
    <aside className={styles.notice} aria-label="Ad measurement preferences">
      <p>Allow Meta to measure ad performance using this product visit, cart and checkout activity, order value and browser information? This is optional and does not affect shopping.</p>
      <button type="button" onClick={() => setChoice("no")}>No thanks</button>{" "}
      <button type="button" onClick={() => setChoice("yes")}>Allow ad measurement</button>
    </aside>;
}
