import nodemailer from "nodemailer";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { database } from "@/db/mysql";

const sender = process.env.SMTP_FROM || "care@alphaqueenofficial.com";

function smtpTransport(password: string) {
  const port = Number(process.env.SMTP_PORT || 465);
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.hostinger.com", port, secure: port === 465, requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER || sender, pass: password },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
}

export async function deliverPlacedOrderEmail(orderId: string) {
  const password = process.env.SMTP_PASSWORD;
  if (process.env.RAZORPAY_MODE !== "live" || process.env.ORDER_EMAIL_ENABLED !== "true" || !password) return;
  const db = database();
  await db.query(`CREATE TABLE IF NOT EXISTS order_placed_mail (
    order_id VARCHAR(40) PRIMARY KEY,
    status ENUM('sending','sent','failed') NOT NULL,
    updated_at DATETIME(3) NOT NULL
  ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
  const [claim] = await db.execute<ResultSetHeader>(`INSERT IGNORE INTO order_placed_mail (order_id, status, updated_at)
    SELECT o.id, 'sending', UTC_TIMESTAMP(3) FROM orders o JOIN order_confirmation_mail m ON m.order_id = o.id
    WHERE o.id = ? AND o.payment_status = 'pending' AND o.status <> 'cancelled'`, [orderId]);
  if (!claim.affectedRows) return;
  let status = "failed";
  try {
    const [rows] = await db.execute<(RowDataPacket & { recipient: string; total: number })[]>(`SELECT m.recipient, o.total
      FROM orders o JOIN order_confirmation_mail m ON m.order_id = o.id
      WHERE o.id = ? AND o.payment_status = 'pending' AND o.status <> 'cancelled'`, [orderId]);
    if (!rows[0]) return;
    const result = await smtpTransport(password).sendMail({
      from: { name: "Alpha Queen Cosmetics", address: sender },
      to: { name: "", address: rows[0].recipient },
      subject: `Alpha Queen – Order ${orderId} received`,
      messageId: `<placed.${orderId}@alphaqueenofficial.com>`,
      text: `We received order ${orderId} for ₹${Number(rows[0].total)}. Payment has not been confirmed at the time of this email. If you have already paid, do not pay again. We will notify you separately after payment verification.`,
    });
    if (!result.accepted.length) throw new Error("The mail server did not accept the message");
    status = "sent";
  } finally {
    await db.execute("UPDATE order_placed_mail SET status = ?, updated_at = UTC_TIMESTAMP(3) WHERE order_id = ?", [status, orderId]);
  }
}

export async function testOrderEmail() {
  const password = process.env.SMTP_PASSWORD;
  if (!password) throw new Error("Mailbox is not configured");
  const result = await smtpTransport(password).sendMail({
    from: { name: "Alpha Queen Cosmetics", address: sender },
    to: sender,
    subject: "Alpha Queen order email – setup test",
    text: "This is a setup test from the Alpha Queen website. No order was created and no payment was taken.",
  });
  if (!result.accepted.length) throw new Error("The mail server did not accept the message");
}

export async function deliverSpeedPostShippedEmail(orderId: string) {
  const password = process.env.SMTP_PASSWORD;
  if (process.env.RAZORPAY_MODE !== "live" || process.env.ORDER_EMAIL_ENABLED !== "true" || !password) return;
  const db = database();
  const [claim] = await db.execute<ResultSetHeader>(`INSERT IGNORE INTO order_speed_post_mail (order_id, status, updated_at)
    SELECT o.id, 'sending', UTC_TIMESTAMP(3) FROM orders o
    LEFT JOIN order_speed_post s ON s.order_id = o.id LEFT JOIN delhivery_bookings d ON d.order_id=o.id LEFT JOIN cod_deposits c ON c.order_id=o.id JOIN order_confirmation_mail m ON m.order_id = o.id
    WHERE o.id = ? AND o.source <> 'direct' AND o.status = 'shipped' AND (o.payment_status='paid' OR c.captured_at IS NOT NULL) AND (s.awb IS NOT NULL OR d.awb IS NOT NULL) AND m.recipient <> ''`, [orderId]);
  if (!claim.affectedRows) return;
  let status = "failed";
  try {
    const [rows] = await db.execute<(RowDataPacket & { recipient: string; delhivery: string | null; awb: string })[]>(`
      SELECT m.recipient, d.awb AS delhivery, s.awb FROM orders o LEFT JOIN order_speed_post s ON s.order_id = o.id LEFT JOIN delhivery_bookings d ON d.order_id=o.id LEFT JOIN cod_deposits c ON c.order_id=o.id
      JOIN order_confirmation_mail m ON m.order_id = o.id
      WHERE o.id = ? AND o.status = 'shipped' AND (o.payment_status='paid' OR c.captured_at IS NOT NULL) AND (s.awb IS NOT NULL OR d.awb IS NOT NULL)`, [orderId]);
    if (!rows[0]) return;
    const result = await smtpTransport(password).sendMail({
      from: { name: "Alpha Queen Cosmetics", address: sender },
      to: { name: "", address: rows[0].recipient },
      subject: `Alpha Queen – Order ${orderId} has shipped`,
      messageId: `<speedpost.${orderId}@alphaqueenofficial.com>`,
      text: rows[0].delhivery ? `Your Alpha Queen order ${orderId} has shipped with Delhivery. AWB: ${rows[0].delhivery} · Track: https://www.delhivery.com/track/package/${rows[0].delhivery}` : `Your Alpha Queen order ${orderId} has shipped with India Post Speed Post.\n\nArticle number (AWB): ${rows[0].awb}\nTrack your parcel: https://www.indiapost.gov.in/\nEnter the article number in Track and Trace.\n\nQuestions? Reply to this email.`,
    });
    if (!result.accepted.length) throw new Error("The mail server did not accept the shipment email");
    status = "sent";
  } finally {
    await db.execute("UPDATE order_speed_post_mail SET status = ?, updated_at = UTC_TIMESTAMP(3) WHERE order_id = ?", [status, orderId]);
  }
}

export async function deliverPaidOrderEmail(orderId: string) {
  if (process.env.RAZORPAY_MODE !== "live" || process.env.ORDER_EMAIL_ENABLED !== "true") return;
  const password = process.env.SMTP_PASSWORD;
  if (!password) return;
  const db = database();
  const [claim] = await db.execute<ResultSetHeader>(
    `UPDATE order_confirmation_mail mail JOIN orders o ON o.id = mail.order_id
       JOIN razorpay_orders r ON r.order_id = o.id
       SET mail.status = 'sending', mail.updated_at = UTC_TIMESTAMP(3)
       WHERE mail.order_id = ? AND mail.status = 'pending'
       AND o.payment_status = 'paid' AND r.payment_id IS NOT NULL`, [orderId],
  );
  if (!claim.affectedRows) return;
  let status = "failed";
  try {
    const [rows] = await db.execute<(RowDataPacket & {
      recipient: string; total: number; status: string; items_json: string;
    })[]>(`SELECT mail.recipient, o.total, o.status, o.items_json
            FROM order_confirmation_mail mail JOIN orders o ON o.id = mail.order_id
            WHERE mail.order_id = ?`, [orderId]);
    const order = rows[0];
    if (!order) return;
    const items = JSON.parse(order.items_json) as { name: string; qty: number }[];
    const underReview = order.status === "new" || order.status === "cancelled";
    const transport = smtpTransport(password);
    await transport.sendMail({
      from: { name: "Alpha Queen Cosmetics", address: sender },
      to: { name: "", address: order.recipient },
      subject: `Alpha Queen – Payment received for ${orderId}`,
      messageId: `<receipt.${orderId}@alphaqueenofficial.com>`,
      text: [
        `We received your payment of ₹${Number(order.total)} for order ${orderId}.`,
        underReview ? "We are reviewing fulfilment and will contact you with an update." : "Your order is confirmed.",
        "", ...items.map((item) => `${item.qty} × ${item.name}`), "",
        `Questions? Reply to this email or contact ${sender}.`,
      ].join("\n"),
    });
    status = "sent";
  } finally {
    await db.execute("UPDATE order_confirmation_mail SET status = ?, updated_at = UTC_TIMESTAMP(3) WHERE order_id = ?", [status, orderId]);
  }
}
