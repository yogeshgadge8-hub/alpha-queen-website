import nodemailer from "nodemailer";
import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { database } from "@/db/mysql";

const sender = "care@alphaqueenofficial.com";

function smtpTransport(password: string) {
  return nodemailer.createTransport({
    host: "smtp.hostinger.com", port: 465, secure: true,
    auth: { user: sender, pass: password },
    connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 8000,
  });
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
