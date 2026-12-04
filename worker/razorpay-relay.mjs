import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

export function createPaymentRelay(token, send = fetch) {
  if (!/^[a-f0-9]{64}$/.test(token ?? "")) throw new Error("Missing or invalid relay token");
  const expected = Buffer.from(token);
  return createServer(async (req, res) => {
    const fail = (status) => res.writeHead(status, { "cache-control": "no-store" }).end();
    const supplied = Buffer.from(String(req.headers["x-aq-relay-token"] ?? ""));
    if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return fail(401);

    const url = req.url ?? "";
    const create = req.method === "POST" && url === "/v1/orders";
    const lookup = req.method === "GET" && /^\/v1\/payments\/pay_[A-Za-z0-9]+$/.test(url);
    if (!create && !lookup) return fail(404);
    const authorization = req.headers.authorization;
    if (typeof authorization !== "string" || !/^Basic [A-Za-z0-9+/]+=*$/.test(authorization)) return fail(401);

    try {
      let body;
      if (create) {
        body = "";
        for await (const chunk of req) {
          body += chunk.toString("utf8");
          if (Buffer.byteLength(body) > 8192) return fail(413);
        }
        const parsed = JSON.parse(body);
        if (!Number.isSafeInteger(parsed.amount) || parsed.amount < 1 ||
            parsed.currency !== "INR" || typeof parsed.receipt !== "string" ||
            parsed.receipt.length < 1 || parsed.receipt.length > 40) return fail(400);
        body = JSON.stringify({ amount: parsed.amount, currency: "INR", receipt: parsed.receipt });
      }
      const upstream = await send(`https://api.razorpay.com${url}`, {
        method: req.method,
        headers: { authorization, "content-type": "application/json" },
        body,
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok) return fail(upstream.status);
      const data = await upstream.json();
      res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(create ? { id: data.id, amount: data.amount, currency: data.currency } :
        { id: data.id, order_id: data.order_id, amount: data.amount, currency: data.currency, status: data.status }));
    } catch (error) {
      if (!res.writableEnded) fail(error instanceof SyntaxError ? 400 : 502);
    }
  });
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href) {
  const server = createPaymentRelay(process.env.RAZORPAY_RELAY_TOKEN);
  server.requestTimeout = 15_000;
  server.headersTimeout = 8_000;
  server.listen(9917, "127.0.0.1");
}
