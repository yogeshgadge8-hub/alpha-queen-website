import { createHash } from "node:crypto";
import { addressOrder, rememberPrompt } from "@/lib/wa-address-order";
import type { ResultSetHeader } from "mysql2/promise";
import { database, ensureSchema } from "@/db/mysql";
import { publicCatalogSnapshot } from "@/db/catalog-state";
import { razorpayConfig, validSignature } from "@/lib/razorpay";
import { issueCart, parseCart, parseCatalogOrder, type SocialChannel } from "@/lib/whatsapp-cart";
import { interpretShoppingMessage } from "@/lib/whatsapp-ai";
import { productPath, type Product } from "@/lib/catalog";

function config(source: SocialChannel) {
  const prefix = source === "instagram" ? "INSTAGRAM" : "WHATSAPP";
  const verifyToken = process.env[`${prefix}_VERIFY_TOKEN`];
  const appSecret = process.env[`${prefix}_APP_SECRET`];
  const token = process.env[`${prefix}_ACCESS_TOKEN`];
  const version = process.env[`${prefix}_GRAPH_VERSION`];
  const accountId = source === "instagram" ? process.env.INSTAGRAM_ACCOUNT_ID : process.env.WHATSAPP_PHONE_NUMBER_ID;
  const instagramLogin = process.env.INSTAGRAM_LOGIN_MODE ?? "unified";
  const { WHATSAPP_CHECKOUT_SECRET: cartSecret, WHATSAPP_STORE_URL: storeUrl } = process.env;
  if (!verifyToken || !appSecret || !accountId || !/^\d+$/.test(accountId) || !token || !cartSecret ||
      cartSecret.length < 32 || cartSecret === appSecret || !version || !/^v\d+\.0$/.test(version) || !storeUrl) return null;
  if (source === "instagram" && instagramLogin !== "unified" && instagramLogin !== "instagram") return null;
  try {
    const origin = new URL(storeUrl);
    if (origin.protocol !== "https:" || origin.username || origin.password) return null;
    const host = source === "instagram" && instagramLogin === "instagram" ? "graph.instagram.com" : "graph.facebook.com";
    return { source, verifyToken, appSecret, accountId, token, cartSecret, version, host, origin: origin.origin };
  } catch { return null; }
}

export function verifySocialWebhook(request: Request, source: SocialChannel) {
  const settings = config(source);
  const params = new URL(request.url).searchParams;
  const challenge = params.get("hub.challenge");
  if (!settings || params.get("hub.mode") !== "subscribe" ||
      params.get("hub.verify_token") !== settings.verifyToken || !challenge) return new Response(null, { status: 403 });
  return new Response(challenge);
}

type Message = { id: string; from: string; timestamp: string; type: string; text?: { body?: string }; order?: unknown; comment?: { id: string; mediaId: string };
  context?: {id?:string; referred_product?: {catalog_id?: string; product_retailer_id?: string}}; interactive?: {nfm_reply?: { name?:string; response_json?:unknown }} };
type Settings = NonNullable<ReturnType<typeof config>>;

const instagramProductNames: Record<number, string[]> = {
  2: ["vitamin c face wash", "face wash"],
  3: ["hair oil", "herbal hair oil", "herbal premium hair oil"],
  7: ["moisturizing lotion", "moisturizer", "moisturiser", "almond and honey moisturizing lotion"],
  8: ["skin up face serum", "skin up serum"],
  9: ["de pigment face serum", "depigment serum", "de pigment serum"],
  10: ["multani mitti soap", "soap", "soap combo"],
  11: ["fermented rice water shampoo", "rice water shampoo", "shampoo"],
  12: ["sunscreen", "spf 50 sunscreen", "spf 50 super matte sunscreen"],
  13: ["de pigment combo", "depigment combo", "de pigment skincare combo"],
  14: ["skin up combo", "skin up skincare combo"],
  15: ["hair care combo", "hair oil shampoo duo", "hair oil shampoo combo"],
  16: ["hair bath value combo", "hair bath combo", "shampoo hair oil 3 soaps"],
};

function normalizeShoppingName(text: string) {
  return text.toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/^alpha queen /, "");
}

function instagramProductMatch(question: string, products: Product[]) {
  const code = /^#?aq([1-9]\d{0,8})$/i.exec(question);
  if (code) return products.find(({ id }) => id === Number(code[1]));
  const name = normalizeShoppingName(question);
  if (!name) return undefined;
  const matches = products.filter((product) => [product.name, product.name.split(/[|–]/)[0],
    ...(instagramProductNames[product.id] ?? [])].some((alias) => normalizeShoppingName(alias) === name));
  return matches.length === 1 ? matches[0] : undefined;
}

async function instagramCommentReply(message: Message, settings: Settings) {
  if (!message.comment) return null;
  const url = new URL(`https://${settings.host}/${settings.version}/${message.comment.mediaId}`);
  url.searchParams.set("fields", "caption");
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${settings.token}` },
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  if (!response.ok) throw new Error("Unable to read Instagram caption");
  const { caption } = await response.json();
  if (typeof caption !== "string") return null;
  const markers = [...caption.matchAll(/(?:^|[\s])#AQ([1-9]\d{0,8}|SHOP)(?=$|[\s.,!?।])/gi)];
  if (markers.length !== 1) return null;
  const code = markers[0][1].toUpperCase();
  if (code === "SHOP") return `Hi! Here is the Alpha Queen store link you requested: ${settings.origin}/#shop`;
  const { products } = await publicCatalogSnapshot();
  const product = products.find(({ id }) => id === Number(code));
  if (!product) return null;
  return `Hi! Here is the Alpha Queen product link you requested:\n${new URL(productPath(product), settings.origin)}`;
}

function enquiryProduct(question: string, ref: NonNullable<Message["context"]>["referred_product"], catalogId: string | undefined, products: Product[], origin: string) {
  const links = question.match(/https?:\/\/[^\s]+/gi) ?? [];
  const linked = links.length === 1 ? products.find(p => origin + productPath(p) === links[0].replace(/[?.,!]+$/, "")) : undefined;
  if (links.length && !linked) return null;
  const cleaned = question.replace(/^(?:hi|hello|please|नमस्कार)[,\s]+/iu, "")
    .replace(/^(?:price of|details of|price|link for|माहिती द्या)\s+/iu, "")
    .replace(/\s+(?:price|details|link|rate|cost|किंमत|किती|भाव|माहिती|kiti|price kiti|किंमत किती|कीमत|कीमत क्या है|ka price)(?:\s+(?:please|pls|आहे|hai))?[?.!\s]*$/iu, "").trim();
  const named = instagramProductMatch(cleaned.replace(/facewash/i, "face wash").replace(/skinup/i, "skin up").replace(/depigment/i, "de pigment"), products) ?? instagramProductMatch(question, products);
  if (ref !== undefined) {
    if (!catalogId || ref?.catalog_id !== catalogId) return null;
    const selected = products.find(p => String(p.id) === ref.product_retailer_id);
    if (!selected || (linked && selected !== linked) || (named && selected !== named)) return null;
    return selected;
  }
  return linked ?? named;
}

async function reply(message: Message, settings: Settings) {
  if (settings.source === "whatsapp" && message.type === "interactive") {
    const form = message.interactive?.nfm_reply;
    if (!form || (form.name && form.name !== "address_message")) return null;
    return addressOrder(settings,message.from,message.context?.id,form.response_json);
  }
  const question = message.text?.body?.trim() ?? "";
  const isCatalogOrder = settings.source === "whatsapp" && message.type === "order";
  const catalogId = process.env.WHATSAPP_CATALOG_ID;
  const catalogIds = isCatalogOrder && catalogId ? parseCatalogOrder(message.order, catalogId) : null;
  if (isCatalogOrder && !catalogIds) {
    return `We couldn't open this WhatsApp cart. Send CATALOG or shop securely at ${settings.origin}/#shop`;
  }
  if (/^(help|support|मदत)$/iu.test(question)) {
    return "Alpha Queen support: care@alphaqueenofficial.com. If you have an order, include your order reference.";
  }
  const { products, catalog } = await publicCatalogSnapshot();
  const inventory = new Map(catalog.map((product) => [product.productId, product.stock]));
  const available = products.filter((product) => (inventory.get(product.id) ?? 0) > 0 && product.price > 0);
  if (settings.source === "whatsapp" && message.type === "text" && !parseCart(question)) {
    const item = enquiryProduct(question, message.context?.referred_product, catalogId, products, settings.origin);
    if (item === null || (!item && /^#?aq\d+$/i.test(question))) {
      return "कृपया प्रॉडक्टचे नाव किंवा #AQ कोड पाठवा. / Please send the product name or #AQ code.";
    }
    if (item) {
      const info = `Alpha Queen 🌿\n${item.name}\n${settings.origin}${productPath(item)}`;
      if (!available.includes(item)) return info + "\nसध्या उपलब्ध नाही / Out of stock";
      const price = info + "\nकिंमत / Price: ₹" + item.price;
      if (!razorpayConfig()) return price;
      const checkout = new URL("/checkout", settings.origin);
      checkout.searchParams.set("wa", issueCart([item.id], message.id, Number(message.timestamp), settings.cartSecret, "whatsapp"));
      return price + "\n\nपत्ता आणि पेमेंट / Checkout (24h):\n" + checkout.href;
    }
  }
  if (settings.source === "instagram" && /^#?aqshop$/i.test(question)) return `Shop Alpha Queen: ${settings.origin}/#shop`;
  const instagramProduct = isCatalogOrder ? undefined : instagramProductMatch(question, products);
  if (instagramProduct && settings.source === "instagram") {
    const productUrl = new URL(productPath(instagramProduct), settings.origin);
    const intro = `${instagramProduct.name}\nView product: ${productUrl}`;
    if (!available.some(({ id }) => id === instagramProduct.id)) return `${intro}\nCurrently out of stock.`;
    if (!razorpayConfig()) return `${intro}\nPrepaid checkout is currently unavailable.`;
    const checkout = new URL("/checkout", settings.origin);
    checkout.searchParams.set("wa", issueCart([instagramProduct.id], message.id, Number(message.timestamp), settings.cartSecret, settings.source));
    return `${intro}\n\nOrder for ₹${instagramProduct.price}: ${checkout}\nEnter your delivery address and pay securely with Razorpay. Checkout link valid for 24 hours; price and stock are checked at checkout.`;
  }
  if (settings.source === "instagram" && /^#?aq\d+$/i.test(question)) return "That product code is unavailable. Send CATALOG for the current product list.";
  const directIds = catalogIds ?? (instagramProduct ? [instagramProduct.id] : null) ?? parseCart(settings.source === "instagram"
    ? question.replace(/\bAQ(?=\d)/gi, "").replace(/#(?=\d)/g, "") : question);
  const ai = directIds || /^(hi|hello|hey|namaste|नमस्कार|catalog(?:ue)?|list)(?: \d+)?$/iu.test(question)
    ? null : await interpretShoppingMessage(question, available.map(({ id, name }) => ({ id, name })));
  if (ai?.reply) return ai.reply;
  const ids = directIds ?? ai?.ids;
  if (ids) {
    if (!razorpayConfig()) return "Prepaid checkout is currently unavailable. Please try again later.";
    const counts = new Map<number, number>();
    for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
    const lines: string[] = [];
    let subtotal = 0;
    for (const [id, quantity] of counts) {
      const product = available.find((entry) => entry.id === id);
      if (!product || (inventory.get(id) ?? 0) < quantity) {
        return "Some items or quantities are unavailable. Send CATALOG for the current product list.";
      }
      subtotal += product.price * quantity;
      lines.push(`${product.name} × ${quantity}`);
    }
    const url = new URL("/checkout", settings.origin);
    url.searchParams.set("wa", issueCart(ids, message.id, Number(message.timestamp), settings.cartSecret, settings.source));
    const cartLines = lines.join("\n");
    const summary = cartLines.length > 240 ? `${ids.length} units. Full cart details at checkout.` : cartLines;
    if (settings.source === "whatsapp") return {
      cart: url.searchParams.get("wa")!, total: subtotal, fallback:url.href,
      interactive: { type:"address_message",
        body:{text: "Alpha Queen · ₹" + subtotal + " · Free delivery\n" + lines.join("\n").slice(0,700) +
          "\n\nAdd your address here to place a pending order and receive your Razorpay link. Check the address before submitting."},
        action:{name:"address_message",parameters:{country:"IN"}} }
    };
    return `Your Alpha Queen cart\n${summary}\nShipping: FREE\nTotal: ₹${subtotal}\n\nAdd your delivery address and pay securely with Razorpay:\n${url}\n\nThis link is valid for 24 hours. Final price and availability are checked at checkout.`;
  }
  if (/^(?:buy|order|ऑर्डर)\b/iu.test(question)) return "Use product codes and quantities, for example BUY 3x2, 5. Send CATALOG to see product codes.";
  const pageMatch = /^(?:catalog|catalogue|list)\s+(\d{1,4})$/i.exec(question);
  const page = Math.max(1, Number(pageMatch?.[1] ?? 1));
  const pageSize = settings.source === "instagram" ? 5 : 10;
  const list = available.slice((page - 1) * pageSize, page * pageSize);
  if (!available.length) return `Thanks for messaging Alpha Queen. Our products are currently unavailable. See the store: ${settings.origin}/#shop`;
  if (!list.length) return "That catalogue page is unavailable. Send CATALOG to start from the first page.";
  const rows = list.map((item) => `${settings.source === "instagram" ? "AQ" : ""}${item.id}. ${item.name.slice(0, 85)} — ₹${item.price}`);
  const next = available.length > page * pageSize ? `\nMore products: send CATALOG ${page + 1}` : "";
  return `Alpha Queen · In stock\n${rows.join("\n")}\n\nTo order, send BUY followed by a product code, e.g. BUY ${list[0].id}x2.${next}\nFull catalogue: ${settings.origin}/#shop\nSend HELP for support.`;
}

async function deliver(message: Message, settings: Settings) {
  const recipientPattern = settings.source === "instagram" ? /^\d{1,30}$/ : /^91[0-9]{10}$/;
  if (!message.id || message.id.length > 512 || !recipientPattern.test(message.from)) return true;
  const age = Date.now() / 1000 - Number(message.timestamp);
  if (!Number.isFinite(age) || age < -300 || age >= 86400) return true;
  const hash = messageHash(message.id, settings.source);
  await ensureSchema();
  const db = database();
  await db.execute("INSERT IGNORE INTO whatsapp_deliveries (message_hash, lease_until) VALUES (?, UTC_TIMESTAMP(3))", [hash]);
  const [claim] = await db.execute<ResultSetHeader>(`UPDATE whatsapp_deliveries
    SET lease_until = UTC_TIMESTAMP(3) + INTERVAL 90 SECOND
    WHERE message_hash = ? AND sent_at IS NULL AND lease_until <= UTC_TIMESTAMP(3)`, [hash]);
  if (!claim.affectedRows) return false;
  try {
    const body = message.comment ? await instagramCommentReply(message, settings) : await reply(message, settings);
    if (!body) {
      await db.execute("UPDATE whatsapp_deliveries SET sent_at = UTC_TIMESTAMP(3) WHERE message_hash = ?", [hash]);
      return true;
    }
    const isInstagram = settings.source === "instagram";
    const prompt = typeof body === "object" ? body : null;
    const payload = prompt ? {messaging_product:"whatsapp",to:message.from,type:"interactive",interactive:prompt.interactive} : isInstagram
      ? { recipient: message.comment ? { comment_id: message.comment.id } : { id: message.from }, message: { text: body } }
      : { messaging_product: "whatsapp", to: message.from, type: "text", text: { body } };
    const send = (payload:unknown) => fetch(`https://${settings.host}/${settings.version}/${settings.accountId}/messages`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${settings.token}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    });
    let response = await send(payload);
    const fallback = prompt && response.status === 400;
    if (prompt && fallback) response = await send({messaging_product:"whatsapp",to:message.from,type:"text",
      text:{body:"WhatsApp address form unavailable. Add your address and pay on our website: " + prompt.fallback}});
    const result = response.ok ? await response.json() : null;
    if (!(isInstagram ? result?.message_id : result?.messages?.[0]?.id)) throw new Error("Social message delivery failed");
    if (prompt && !fallback) await rememberPrompt(settings,message.from,result.messages[0].id,prompt.cart,prompt.total);
    await db.execute("UPDATE whatsapp_deliveries SET sent_at = UTC_TIMESTAMP(3) WHERE message_hash = ?", [hash]);
    return true;
  } catch (error) {
    await db.execute("UPDATE whatsapp_deliveries SET lease_until = UTC_TIMESTAMP(3) WHERE message_hash = ?", [hash]);
    throw error;
  }
}

function messageHash(id: string, source: SocialChannel) {
  return createHash("sha256").update(source === "instagram" ? `instagram:${id}` : id).digest("hex");
}

type InstagramEvent = {
  sender?: { id?: string }; recipient?: { id?: string }; timestamp?: number;
  message?: { mid?: string; text?: string; is_echo?: boolean; is_self?: boolean; is_deleted?: boolean };
};

type InstagramComment = {
  id?: string; text?: string; parent_id?: string; self_ig_scoped_id?: string;
  from?: { id?: string }; media?: { id?: string; original_media_id?: string };
};
type InstagramEntry = { id?: string; time?: number; messaging?: InstagramEvent[]; changes?: { field?: string; value?: InstagramEvent & InstagramComment }[] };

function instagramMessages(entries: InstagramEntry[], accountId: string): Message[] {
  return entries.flatMap((entry) => {
    if (entry.id !== accountId) return [];
    const changes = (entry.changes ?? []).flatMap(({ field, value }) => field === "messages" && value ? [value] : []);
    const comments: Message[] = process.env.INSTAGRAM_COMMENT_LINKS_ENABLED === "true" && Number.isFinite(entry.time)
      ? (entry.changes ?? []).flatMap(({ field, value }) => {
        if (field !== "comments" || !value || value.parent_id ||
            typeof value.text !== "string" || !/^link$/i.test(value.text.trim())) return [];
        const id = value.id;
        const from = value.from?.id;
        const mediaId = value.media?.original_media_id ?? value.media?.id;
        if (!id || !from || !mediaId || ![id, from, mediaId].every((v) => /^\d{1,30}$/.test(v)) ||
            from === accountId || from === value.self_ig_scoped_id) return [];
        return [{ id: `comment:${id}`, from, timestamp: String(entry.time), type: "comment", comment: { id, mediaId } }];
      }) : [];
    return [...comments, ...[...(entry.messaging ?? []), ...changes].flatMap((event) => {
    const { sender, recipient, timestamp, message } = event;
    if (recipient?.id !== accountId || !sender?.id || sender.id === accountId ||
        !message?.mid || message.is_echo || message.is_self || message.is_deleted ||
        !message.text || typeof timestamp !== "number" || !Number.isFinite(timestamp)) return [];
      return [{ id: message.mid, from: sender.id, timestamp: String(Math.floor(timestamp / 1000)), type: "text", text: { body: message.text } }];
    })];
  });
}

export async function receiveSocialWebhook(request: Request, source: SocialChannel) {
  const settings = config(source);
  if (!settings) return new Response(null, { status: 503 });
  const raw = Buffer.from(await request.arrayBuffer());
  const signature = /^sha256=([a-f0-9]{64})$/i.exec(request.headers.get("x-hub-signature-256") ?? "");
  if (!validSignature(raw, signature?.[1], settings.appSecret)) return new Response(null, { status: 401 });
  try {
    const event = JSON.parse(raw.toString("utf8"));
    if (event.object !== (source === "instagram" ? "instagram" : "whatsapp_business_account")) return new Response(null, { status: 200 });
    const messages: Message[] = source === "instagram" ? instagramMessages(event.entry ?? [], settings.accountId)
      : (event.entry ?? []).flatMap((entry: { changes?: { field?: string; value?: { metadata?: { phone_number_id?: string }; messages?: Message[] } }[] }) =>
        (entry.changes ?? []).flatMap(({ field, value }) =>
          field === "messages" && value?.metadata?.phone_number_id === settings.accountId ? value.messages ?? [] : []));
    let pending = false;
    for (const message of messages) {
      if (!await deliver(message, settings)) {
        const [rows] = await database().execute("SELECT 1 FROM whatsapp_deliveries WHERE message_hash = ? AND sent_at IS NOT NULL", [messageHash(message.id, source)]);
        if (!(rows as unknown[]).length) pending = true;
      }
    }
    return new Response(null, { status: pending ? 503 : 200 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
