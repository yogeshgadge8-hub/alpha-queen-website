import { directPaymentDetails } from "@/lib/direct-payment";
import { PayDirect } from "./pay-direct";

export const dynamic = "force-dynamic";
export const metadata = { title: "Alpha Queen | Direct Sale Payment", robots: { index: false, follow: false }, referrer: "no-referrer" as const };

export default async function DirectPaymentPage({ params }: { params: Promise<{ id: string; token: string }> }) {
  const { id, token } = await params;
  const payment = await directPaymentDetails(id, token);
  return <main style={{ maxWidth: 520, margin: "3rem auto", padding: "1rem" }}>
    <h1>Alpha Queen · {payment?.whatsapp ? "WhatsApp Order" : "Direct Sale"}</h1>
    {!payment ? <p>This payment link is unavailable. Please contact Alpha Queen.</p> : <>
      <p>Order: {id}</p><p><strong>₹{(payment.amount / 100).toFixed(2)}</strong> · GST included</p>
      {payment.paid ? <p>Payment received. Do not pay again.</p> : payment.expired
        ? <p>This link has expired. Contact Alpha Queen before paying.</p>
        : <PayDirect payment={payment} />}
    </>}
  </main>;
}
