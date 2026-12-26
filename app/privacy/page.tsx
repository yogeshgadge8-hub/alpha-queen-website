import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy | Alpha Queen Cosmetics",
  description: "How Alpha Queen Cosmetics uses personal information for website orders, WhatsApp shopping and customer support.",
};

export default function PrivacyPage() {
  return (
    <main style={{ maxWidth: 760, margin: "0 auto", padding: "40px 20px", lineHeight: 1.65 }}>
      <a href="/">← Back to Alpha Queen</a>
      <h1>Privacy Policy</h1>
      <p>This policy explains how Alpha Queen Cosmetics handles personal information when you visit alphaqueenofficial.com, place an order, or contact us, including through WhatsApp.</p>
      <h2>Information we use</h2>
      <ul>
        <li>Order and delivery details: your name, mobile number, email, delivery address, cart contents, order references and order status.</li>
        <li>Payment information: payment status, amount and transaction references used to verify and reconcile payments. Card, UPI and payment authentication details are entered with the payment provider, not with us over chat.</li>
        <li>Messages and support: your contact details, messages, and any attachments you choose to send. If you use WhatsApp to shop, your WhatsApp identifier and submitted cart can be used to respond and prepare checkout.</li>
        <li>Website information: browser storage may keep cart and site preferences. Technical logs and analytics, where enabled, help us operate and troubleshoot the site.</li>
      </ul>
      <h2>Why we use it</h2>
      <p>We use this information to prepare checkout, verify payments, process and deliver orders, send order updates, answer questions, handle refunds or disputes, protect the service and keep accounting records. If you sign up for launch updates, we use your email for those updates.</p>
      <h2>Who receives it</h2>
      <p>We share relevant information with service providers for their part in the transaction: Razorpay for payment processing, delivery partners for shipping and tracking, Meta/WhatsApp for messages sent through WhatsApp, and hosting or email providers for operating the store. We may also disclose records when required by law. These providers may have their own privacy notices.</p>
      <h2>Store traffic</h2>
      <p>We use a random browser identifier renewed after 30 days to estimate visitors, page views, referral channels, cart additions and checkout visits. Our traffic table stores daily counts for up to 90 days, without names, contact details, full URLs or IP addresses. Clearing site storage resets the identifier. Enable Do Not Track or Global Privacy Control to opt out. We also skip this measurement if you decline our ad measurement prompt.</p>
      <h2>Retention and your choices</h2>
      <p>We retain information as needed for orders, support and applicable record-keeping obligations. You can email us to request access, correction or deletion, raise a privacy concern, or withdraw consent where applicable. Some records may need to be kept for legal, accounting or dispute-resolution purposes. We may ask for enough information to verify your request.</p>
      <h2>Contact</h2>
      <p>For privacy questions or requests, email <a href="mailto:care@alphaqueenofficial.com">care@alphaqueenofficial.com</a>. Do not send payment PINs, passwords or one-time codes to us.</p>
    </main>
  );
}
