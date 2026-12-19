"use client";

import Script from "next/script";
import { useState } from "react";

type ClientPayment = { amount: number; key: string; gatewayOrderId: string; test: boolean; whatsapp: boolean };
type Checkout = new (options: {
  key: string; amount: number; currency: "INR"; order_id: string; name: string; description: string;
  handler: (response: Record<string, string>) => void; modal: { ondismiss: () => void };
}) => { open: () => void };

export function PayDirect({ payment }: { payment: ClientPayment }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const pay = () => {
    const Razorpay = (window as Window & { Razorpay?: Checkout }).Razorpay;
    if (!Razorpay || busy) return;
    setBusy(true);
    setMessage("");
    try {
      new Razorpay({
        key: payment.key, amount: payment.amount, currency: "INR", order_id: payment.gatewayOrderId,
        name: "Alpha Queen", description: payment.whatsapp ? "WhatsApp Order" : "Direct Sale / Hand Delivery",
        modal: { ondismiss: () => setBusy(false) },
        handler: async (details) => {
          setMessage("Verifying payment…");
          try {
            const response = await fetch("/api/payments/razorpay", {
              method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(details),
            });
            const result = await response.json();
            setMessage(response.ok && !result.pending ? "Payment received. Do not pay again."
              : "Payment confirmation is pending. Contact Alpha Queen before paying again.");
          } catch { setMessage("Could not verify payment yet. Contact Alpha Queen before paying again."); }
        },
      }).open();
    } catch { setBusy(false); setMessage("Could not open checkout. Please try again."); }
  };
  return <>
    <Script src="https://checkout.razorpay.com/v1/checkout.js" onReady={() => setReady(true)} onError={() => setMessage("Checkout is unavailable.")} />
    {payment.test && <p>Test mode. No real payment will be taken.</p>}
    <button className="primary" disabled={!ready || busy} onClick={pay}>Pay securely with Razorpay</button>
    <p role="status">{message}</p>
  </>;
}
