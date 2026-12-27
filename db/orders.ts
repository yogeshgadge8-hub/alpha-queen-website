import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { database, ensureSchema } from "@/db/mysql";
import { listProducts } from "@/db/catalog-state";

export type OrderItem = { id: string; name: string; qty: number; price: number; regularPrice?: number };
export type OrderInput = {
  source: "website" | "shopify" | "instagram" | "whatsapp" | "direct";
  customerName: string;
  customerEmail?: string;
  mobile: string;
  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  pincode: string;
  city: string;
  state: string;
  items: OrderItem[];
  shipping?: number;
  delhivery?: string;
  codAdvance?: number;
  codCaptured?: boolean;
  paymentStatus?: "pending" | "paid";
  note?: string;
};

export type OrderRecord = OrderInput & {
  id: string;
  status: string;
  subtotal: number;
  total: number;
  createdAt: string;
};

type OrderRow = RowDataPacket & {
  id: string; source: OrderRecord["source"]; status: string; customer_name: string; mobile: string;
  address_line1: string; address_line2: string; landmark: string; pincode: string; city: string; state: string;
  items_json: string; subtotal: number; shipping: number; total: number; payment_status: string; note: string; created_at: Date;
};

const clean = (value: unknown) => String(value ?? "").trim();

export async function validateOrder(value: unknown): Promise<OrderInput> {
  const body = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const source = clean(body.source).toLowerCase();
  if (source === "direct") {
    const qty = Number(body.quantity);
    const price = Number(body.price);
    const method = clean(body.method);
    if (!Number.isInteger(qty) || qty < 1 || qty > 25 || !Number.isInteger(price) || price < 1 || price > 1000000) throw new Error("Enter a valid quantity and whole-rupee selling price.");
    if (!["Cash", "UPI", "Razorpay"].includes(method) || (method !== "Razorpay" && body.handedOver !== true)) throw new Error("Confirm payment received and goods handed over.");
    const product = (await listProducts(false)).find((p) => String(p.id) === clean(body.productId));
    if (!product) throw new Error("Select an active catalog product.");
    const customerName = clean(body.customerName);
    const mobile = clean(body.mobile);
    const pincode = clean(body.pincode);
    const city = clean(body.city);
    const addressLine1 = clean(body.addressLine1);
    if (!customerName || customerName.length > 160 || (mobile && !/^\d{10}$/.test(mobile)) ||
        !addressLine1 || addressLine1.length > 255 || !city || city.length > 120 || !/^\d{6}$/.test(pincode)) throw new Error("Enter the customer's name and billing address; mobile is optional.");
    return { source, customerName, mobile, pincode, city, addressLine1, state: "Maharashtra",
      items: [{ id: String(product.id), name: product.name, qty, price, regularPrice: product.price }],
      shipping: 0, paymentStatus: method === "Razorpay" ? "pending" : "paid", note: `Payment: ${method}. Hand delivery.${body.transactionValueConfirmed === true ? " Transaction value confirmed." : ""}` };
  }
  if (!("website instagram whatsapp".split(" ")).includes(source)) throw new Error("Select a valid order source");
  const mobile = clean(body.mobile).replace(/\D/g, "").slice(-10);
  const customerEmail = source === "website" ? clean(body.customerEmail) : "";
  if (customerEmail && (customerEmail.length > 254 || !/^[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(customerEmail))) {
    throw new Error("Enter a valid email address or leave it blank");
  }
  if (mobile.length !== 10) throw new Error("Enter a valid 10-digit mobile number");
  const pincode = clean(body.pincode).replace(/\D/g, "");
  if (pincode.length !== 6) throw new Error("Enter a valid 6-digit PIN code");
  let items = Array.isArray(body.items) ? body.items.map((item) => {
    const record = (item && typeof item === "object" ? item : {}) as Record<string, unknown>;
    return { id: clean(record.id), name: clean(record.name), qty: Math.max(1, Math.min(25, Math.floor(Number(record.qty) || 1))), price: Math.max(0, Math.round(Number(record.price) || 0)) };
  }).filter((item) => item.name) : [];

  if (source === "website") {
    const products = await listProducts(false);
    items = items.map((item) => {
      const product = products.find((candidate) => String(candidate.id) === item.id);
      if (!product) throw new Error("One or more products are not available for checkout");
      return { id: String(product.id), name: product.name, qty: item.qty, price: product.price };
    });
  }
  if (!items.length) throw new Error("Add at least one product");
  if (source === "website") items = combinedItems(items);
  for (const field of ["customerName", "addressLine1", "city", "state"] as const) {
    if (!clean(body[field])) throw new Error("Complete all required customer and address fields");
  }
  return {
    source: source as OrderInput["source"], customerName: clean(body.customerName), customerEmail, mobile,
    addressLine1: clean(body.addressLine1), addressLine2: clean(body.addressLine2), landmark: clean(body.landmark),
    pincode, city: clean(body.city), state: clean(body.state), items,
    shipping: 0,
    paymentStatus: source === "website" ? "pending" : clean(body.paymentStatus) === "paid" ? "paid" : "pending",
    note: source !== "website" && clean(body.paymentStatus) === "cod" ? `[COD] ${clean(body.note)}` : clean(body.note),
  };
}

function combinedItems(items: OrderItem[]) {
  const counts = new Map<string, OrderItem>();
  for (const item of items) {
    const previous = counts.get(item.id);
    counts.set(item.id, { ...item, qty: item.qty + (previous?.qty ?? 0) });
  }
  return [...counts.values()].sort((a, b) => Number(a.id) - Number(b.id));
}

export async function createOrder(input: OrderInput, createGatewayOrder?: (id: string, total: number) => Promise<string>, checkoutId?: string, browserHash?: string, placedAt?: Date): Promise<OrderRecord> {
  await ensureSchema();
  if (input.source === "website" || createGatewayOrder) {
    for (const item of input.items) {
      const [inventoryRows] = await database().query<(RowDataPacket & { stock: number })[]>("SELECT stock FROM inventory WHERE product_id = ? LIMIT 1", [Number(item.id)]);
      const stock = Number(inventoryRows[0]?.stock ?? 0);
      if (stock < item.qty) throw new Error(`${item.name} has only ${stock} unit(s) in stock`);
    }
  }
  const uniqueSuffix = crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
  const id = checkoutId ?? `AQ-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${uniqueSuffix}`;
  const subtotal = input.items.reduce((sum, item) => sum + item.price * item.qty, 0);
  const shipping = input.shipping ?? 0;
  const total = subtotal + shipping;
  const createdAt = placedAt ?? new Date();
  const initialStatus = input.paymentStatus !== "paid" ? "new" : input.source === "direct" ? "delivered" : "confirmed";
  const gatewayOrderId = await createGatewayOrder?.(id, total);
  const connection = await database().getConnection();
  try {
    await connection.beginTransaction();
    if (input.source === "shopify" && (!/^AQ-SHP-\d+$/.test(id) || input.paymentStatus !== "paid" || createGatewayOrder)) throw Error("Invalid Shopify import");
    if ((input.source === "direct" || input.source === "shopify") && input.paymentStatus === "paid") {
      for (const item of combinedItems(input.items)) {
        const [result] = await connection.execute<ResultSetHeader>(
          "UPDATE inventory SET stock = stock - ?, updated_at = ? WHERE product_id = ? AND stock >= ?",
          [item.qty, createdAt, Number(item.id), item.qty],
        );
        if (!result.affectedRows) throw new Error(`Insufficient stock for ${item.name}.`);
      }
    }
    await connection.execute(`INSERT INTO orders
    (id, source, status, customer_name, mobile, address_line1, address_line2, landmark, pincode, city, state, items_json, subtotal, shipping, total, payment_status, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, input.source, initialStatus, input.customerName, input.mobile, input.addressLine1, input.addressLine2 ?? "", input.landmark ?? "", input.pincode, input.city, input.state, JSON.stringify(input.items), subtotal, shipping, total, input.paymentStatus ?? "pending", input.note ?? "", createdAt]);
    if (input.codAdvance) {
      if (!gatewayOrderId || input.codAdvance !== 150 || total <= input.codAdvance) throw Error("Invalid COD deposit");
      await connection.execute("INSERT INTO cod_deposits (order_id, advance_rupees) VALUES (?, ?)", [id, input.codAdvance]);
    }
    if (gatewayOrderId) await connection.execute("INSERT INTO razorpay_orders (order_id, gateway_order_id) VALUES (?, ?)", [id, gatewayOrderId]);
    if (gatewayOrderId && browserHash) await connection.execute(
      "INSERT INTO order_view_access (order_id, browser_hash) VALUES (?, ?)", [id, browserHash],
    );
    if ((gatewayOrderId || input.source === "shopify") && input.customerEmail) await connection.execute(
      "INSERT INTO order_confirmation_mail (order_id, recipient, updated_at) VALUES (?, ?, ?)",
      [id, input.customerEmail, createdAt],
    );
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return { ...input, id, status: initialStatus, subtotal, shipping, total, createdAt: createdAt.toISOString() };
}

export async function listOrders(day?: string): Promise<OrderRecord[]> {
  await ensureSchema();
  const [rows] = await database().query<(OrderRow & { customer_email: string | null; speed_post_awb: string | null })[]>(
    day
      ? "SELECT o.*, d.order_id AS booking, d.awb AS delhivery_awb, c.advance_rupees, c.captured_at, m.recipient AS customer_email, s.awb AS speed_post_awb FROM orders o LEFT JOIN delhivery_bookings d ON d.order_id=o.id LEFT JOIN cod_deposits c ON c.order_id=o.id LEFT JOIN order_confirmation_mail m ON m.order_id = o.id LEFT JOIN order_speed_post s ON s.order_id = o.id WHERE o.created_at >= DATE_SUB(?, INTERVAL 1 DAY) AND o.created_at < DATE_ADD(?, INTERVAL 2 DAY) ORDER BY o.created_at DESC, o.id DESC"
      : "SELECT o.*, d.order_id AS booking, d.awb AS delhivery_awb, c.advance_rupees, c.captured_at, m.recipient AS customer_email, s.awb AS speed_post_awb FROM orders o LEFT JOIN delhivery_bookings d ON d.order_id=o.id LEFT JOIN cod_deposits c ON c.order_id=o.id LEFT JOIN order_confirmation_mail m ON m.order_id = o.id LEFT JOIN order_speed_post s ON s.order_id = o.id ORDER BY o.created_at DESC LIMIT 500",
    day ? [day, day] : [],
  );
  return rows.map((row) => ({
    id: row.id, source: row.source, status: row.status, customerName: row.customer_name, mobile: row.mobile,
    delhivery: row.booking ? row.delhivery_awb || "pending" : undefined,
    codAdvance: Number(row.advance_rupees) || undefined, codCaptured: !!row.captured_at,
    customerEmail: row.customer_email ?? undefined,
    speedPostAwb: row.speed_post_awb ?? undefined,
    addressLine1: row.address_line1, addressLine2: row.address_line2, landmark: row.landmark, pincode: row.pincode,
    city: row.city, state: row.state, items: JSON.parse(row.items_json) as OrderItem[], subtotal: Number(row.subtotal),
    shipping: Number(row.shipping), total: Number(row.total), paymentStatus: row.payment_status === "paid" ? "paid" : "pending",
    note: row.note, createdAt: new Date(row.created_at).toISOString(),
  }));
}


export async function advanceWorkerOrder(id: string, from: string, to: string) {
  if (!["confirmed:packed","packed:shipped","shipped:delivered"].includes(`${from}:${to}`)) throw new Error("Invalid dispatch step.");
  await ensureSchema();
  const [result] = await database().execute<ResultSetHeader>(`UPDATE orders SET status=?
    WHERE id=? AND source<>'direct' AND NOT EXISTS (SELECT 1 FROM delhivery_bookings d WHERE d.order_id=orders.id AND d.awb IS NULL) AND
    ((status=? AND (payment_status='paid' OR note LIKE '[COD] %')) OR (?='packed' AND status='new' AND note LIKE '[COD] %'))`,[to,id,from,to]);
  if (!result.affectedRows) throw new Error("This order is not ready for that dispatch step.");
}

export async function updateOrderStatus(id: string, status: string) {
  if (!("new confirmed packed shipped delivered cancelled".split(" ")).includes(status)) throw new Error("Invalid order status");
  await ensureSchema();
  const [cod] = await database().execute<RowDataPacket[]>("SELECT order_id FROM cod_deposits WHERE order_id=?", [id]);
  if (cod.length) {
    const from: Record<string,string[]> = {packed:["confirmed"], shipped:["packed"], delivered:["shipped"], cancelled:["new","confirmed","packed"]};
    const allowed = from[status];
    if (!Array.isArray(allowed)) throw Error("Invalid COD transition");
    const [result] = await database().execute<ResultSetHeader>(
      `UPDATE orders o JOIN cod_deposits c ON o.id=c.order_id SET o.status=? WHERE o.id=? AND o.status IN (${allowed.map(()=>"?").join(",")}) AND (c.captured_at IS NOT NULL OR ?='cancelled') AND NOT EXISTS (SELECT 1 FROM delhivery_bookings d WHERE d.order_id=o.id AND (d.awb IS NULL OR ?='cancelled'))`,
      [status,id,...allowed,status,status]);
    if (!result.affectedRows) throw Error("Check COD advance and current dispatch status");
    return;
  }
  const [direct] = await database().query<OrderRow[]>("SELECT id FROM orders WHERE id = ? AND source = 'direct'", [id]);
  if (direct.length) throw new Error("A completed direct sale cannot be changed through dispatch status.");
  if (["confirmed", "packed", "shipped", "delivered"].includes(status)) {
    const [rows] = await database().query<(RowDataPacket & { payment_status: string })[]>("SELECT payment_status FROM orders WHERE id = ? LIMIT 1", [id]);
    if (!rows[0]) throw new Error("Order not found");
    if (rows[0].payment_status !== "paid") throw new Error("Confirm payment before moving this order forward");
  }
  const [updated] = await database().execute<ResultSetHeader>(`UPDATE orders SET status=? WHERE id=? AND NOT EXISTS (
    SELECT 1 FROM delhivery_bookings d WHERE d.order_id=orders.id AND (d.awb IS NULL OR ? NOT IN ('shipped','delivered'))) `,[status,id,status]);
  if(!updated.affectedRows) throw Error("Check courier booking before changing status");
}

export async function findRazorpayOrder(gatewayOrderId: string) {
  await ensureSchema();
  const [rows] = await database().execute<(RowDataPacket & { order_id: string })[]>(
    "SELECT order_id FROM razorpay_orders WHERE gateway_order_id = ?", [gatewayOrderId],
  );
  return rows[0]?.order_id;
}

export async function storedCheckout(id: string) {
  await ensureSchema();
  const [rows] = await database().execute<(RowDataPacket & {
    advance_rupees: number | null; captured_at: Date | null; gateway_order_id: string; total: number; payment_status: string; status: string;
  })[]>(`SELECT advance_rupees, captured_at, gateway_order_id, total, payment_status, status
    FROM orders JOIN razorpay_orders ON razorpay_orders.order_id = orders.id LEFT JOIN cod_deposits c ON c.order_id=orders.id WHERE orders.id = ?`, [id]);
  return rows[0];
}

export async function confirmOrderPayment(id: string, payment?: { id: string; order_id: string; amount: number; currency: string; status: string }) {
  if (!id.startsWith("AQ-")) throw new Error("Invalid order id");
  await ensureSchema();
  const connection = await database().getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.query<OrderRow[]>("SELECT * FROM orders WHERE id = ? FOR UPDATE", [id]);
    const order = rows[0];
    if (!order) throw new Error("Order not found");
    const [gatewayRows] = await connection.execute<(RowDataPacket & { gateway_order_id: string; payment_id: string | null })[]>(
      "SELECT gateway_order_id, payment_id FROM razorpay_orders WHERE order_id = ?", [id],
    );
    const gateway = gatewayRows[0];
    const [deposits] = await connection.execute<RowDataPacket[]>("SELECT * FROM cod_deposits WHERE order_id=? FOR UPDATE", [id]);
    const deposit = deposits[0];
    if (payment) {
      if (!gateway || gateway.gateway_order_id !== payment.order_id ||
        payment.currency !== "INR" || payment.amount !== Number(deposit?.advance_rupees ?? order.total) * 100 || payment.status !== "captured" ||
        (gateway.payment_id && gateway.payment_id !== payment.id)) throw new Error("Payment does not match this order");
    } else if (gateway) {
      throw new Error("This order requires Razorpay payment verification");
    }
    if (deposit?.captured_at || order.payment_status === "paid") { await connection.commit(); return { needsStockReview: order.status === "new" || order.status === "cancelled" }; }
    let needsStockReview = order.status === "cancelled";
    if (order.source !== "direct" && (order.source === "website" || gateway)) {
      const items = combinedItems(JSON.parse(order.items_json) as OrderItem[]);
      for (const item of items) {
        const productId = Number(item.id);
        const [inventoryRows] = await connection.query<(RowDataPacket & { stock: number })[]>("SELECT stock FROM inventory WHERE product_id = ? FOR UPDATE", [productId]);
        const stock = Number(inventoryRows[0]?.stock ?? 0);
        if (stock < item.qty) {
          if (!payment) throw new Error(`${item.name} has only ${stock} unit(s) in stock`);
          needsStockReview = true;
        }
      }
      for (const item of needsStockReview ? [] : items) {
        await connection.execute("UPDATE inventory SET stock = stock - ?, updated_at = ? WHERE product_id = ?", [item.qty, new Date(), Number(item.id)]);
      }
    }
    if (payment) await connection.execute("UPDATE razorpay_orders SET payment_id = ? WHERE order_id = ?", [payment.id, id]);
    if (deposit) {
      await connection.execute("UPDATE cod_deposits SET captured_at=NOW() WHERE order_id=?", [id]);
      await connection.execute("UPDATE orders SET status=?, note=? WHERE id=?",
        [needsStockReview ? order.status : "confirmed", needsStockReview ? "COD advance received; hold for review" : "COD advance received", id]);
      await connection.commit();
      return { needsStockReview };
    }
    const note = needsStockReview ? "Razorpay payment captured; check stock or cancellation before fulfilment. Stock was not deducted." : "";
    await connection.execute("UPDATE orders SET payment_status = 'paid', status = ?, note = CONCAT_WS(' ', NULLIF(note, ''), NULLIF(?, '')) WHERE id = ?",
      [needsStockReview ? order.status : "confirmed", note, id]);
    await connection.commit();
    return { needsStockReview };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally { connection.release(); }
}

export async function recordCodCollection(id: string) {
  await ensureSchema();
  const [result] = await database().execute<ResultSetHeader>(
    `UPDATE orders o JOIN cod_deposits c ON o.id=c.order_id SET o.payment_status='paid', c.collected_at=NOW(), o.note='COD collected'
     WHERE o.id=? AND o.status='delivered' AND o.payment_status='pending' AND c.captured_at IS NOT NULL AND c.collected_at IS NULL`, [id]);
  if (!result.affectedRows) throw Error("Only delivered COD orders with a verified advance can be settled");
}

export async function cancelDirectSale(id: string) {
  await ensureSchema();
  const db = database();
  await db.query(`CREATE TABLE IF NOT EXISTS gst_invoices (
    order_id VARCHAR(40) PRIMARY KEY, invoice_number VARCHAR(16) NOT NULL UNIQUE,
    snapshot LONGTEXT NOT NULL
  ) ENGINE=InnoDB`);
  const c = await db.getConnection();
  try {
    await c.beginTransaction();
    const [orders] = await c.query<OrderRow[]>("SELECT * FROM orders WHERE id = ? FOR UPDATE", [id]);
    const order = orders[0];
    if (!order || order.source !== "direct") throw new Error("Direct sale not found.");
    if (order.status === "cancelled") { await c.commit(); return; }
    if (order.status !== "delivered" || order.payment_status !== "paid") throw new Error("This direct sale cannot be cancelled.");
    const [gateway] = await c.query<RowDataPacket[]>("SELECT 1 FROM razorpay_orders WHERE order_id = ?", [id]);
    if (gateway.length) throw new Error("This sale has a Razorpay payment. Use the payment refund process instead.");
    const [invoices] = await c.query<(RowDataPacket & { invoice_number: string })[]>("SELECT invoice_number FROM gst_invoices WHERE order_id = ?", [id]);
    // One merchant-authorized demo correction; other issued invoices remain protected.
    const invoice = invoices[0];
    if (invoice && (id !== "AQ-261213-25419DFB5D32" || Number(order.total) !== 880)) {
      throw new Error("A GST invoice has already been issued. Do not cancel this sale here.");
    }
    for (const item of combinedItems(JSON.parse(order.items_json) as OrderItem[])) {
      if (!/^\d+$/.test(item.id) || !Number.isSafeInteger(item.qty) || item.qty <= 0) throw new Error("Invalid stock entry. No changes made.");
      const [result] = await c.execute<ResultSetHeader>(
        "UPDATE inventory SET stock = stock + ?, updated_at = ? WHERE product_id = ?",
        [item.qty, new Date(), Number(item.id)],
      );
      if (result.affectedRows !== 1) throw new Error("Could not restore stock. No changes made.");
    }
    const auditNote = invoice
      ? `Cancelled as demo entry; stock restored. Invoice ${invoice.invoice_number} marked cancelled in Order Desk; original retained. ${new Date().toISOString()}`
      : "Cancelled as mistaken entry; stock restored.";
    await c.execute("UPDATE orders SET status = 'cancelled', note = CONCAT_WS(' ', NULLIF(note, ''), ?) WHERE id = ?", [auditNote, id]);
    await c.commit();
  } catch (error) {
    await c.rollback();
    throw error;
  } finally {
    c.release();
  }
}

export async function completeDirectHandover(id: string) {
  await ensureSchema();
  const c = await database().getConnection();
  try {
    await c.beginTransaction();
    const [rows] = await c.query<OrderRow[]>("SELECT * FROM orders WHERE id = ? FOR UPDATE", [id]);
    const order = rows[0];
    if (!order || order.source !== "direct" || order.payment_status !== "paid") throw new Error("A paid direct sale is required.");
    if (order.status === "delivered") { await c.commit(); return; }
    if (order.status !== "confirmed") throw new Error("This order cannot be handed over.");
    for (const item of combinedItems(JSON.parse(order.items_json) as OrderItem[])) {
      const [result] = await c.execute<ResultSetHeader>("UPDATE inventory SET stock = stock - ?, updated_at = ? WHERE product_id = ? AND stock >= ?", [item.qty, new Date(), Number(item.id), item.qty]);
      if (!result.affectedRows) throw new Error(`Insufficient stock for ${item.name}.`);
    }
    await c.execute("UPDATE orders SET status = 'delivered' WHERE id = ?", [id]);
    await c.commit();
  } catch (error) { await c.rollback(); throw error; }
  finally { c.release(); }
}

export async function deleteOrder(id: string) {
  if (!id.startsWith("AQ-")) throw new Error("Invalid order id");
  await ensureSchema();
  const [result] = await database().execute<import("mysql2/promise").ResultSetHeader>(
    "DELETE FROM orders WHERE id = ? AND source NOT IN ('direct','shopify') AND NOT EXISTS (SELECT 1 FROM razorpay_orders WHERE order_id = ?)", [id, id],
  );
  if (!result.affectedRows) throw new Error("Order not found or protected from dummy deletion.");
}
