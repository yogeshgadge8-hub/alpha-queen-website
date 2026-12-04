# vinext-starter

A clean full-stack starter running on
[vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1 and
Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`

## Razorpay on Hostinger

Set `PAYMENT_GATEWAY_PROVIDER=razorpay`, `PAYMENT_GATEWAY_KEY_ID`,
`PAYMENT_GATEWAY_SECRET`, `RAZORPAY_MODE` and `RAZORPAY_WEBHOOK_SECRET` in
the server environment. Use `RAZORPAY_MODE=test` with test keys and a
separate test database because successful test payments update orders and stock.
For production, use `RAZORPAY_MODE=live` with activated live credentials.

For IP-allowlisted live keys, set `RAZORPAY_RELAY_ORIGIN` to a dedicated HTTPS
hostname on the approved VPS and `RAZORPAY_RELAY_TOKEN` to a randomly generated
32-byte lowercase hex token. Run `worker/razorpay-relay.mjs` with the same
token as a separate unprivileged service. Its listener is loopback-only;
publish it through a dedicated TLS virtual host, without logging request headers.
Do not place Razorpay credentials in the relay environment or source control.

Set Razorpay to automatic capture. In the corresponding Dashboard mode,
subscribe to `payment.captured` at
`https://alphaqueenofficial.com/api/payments/razorpay/webhook` for production
(use the staging domain for testing). Enter the same separate webhook secret
configured on the server. Restart/redeploy after setting environment variables.
Test a successful payment and a cancelled or failed payment before launch.

If stock changes before a payment is captured, the order desk records the captured
payment and adds a note for manual review. Check fulfilment and reconcile stock,
or resolve the payment in the Razorpay Dashboard, before dispatch.

## WhatsApp ordering

Connect the business number in Meta WhatsApp Cloud API. In Hostinger, set
the `WHATSAPP_*` server environment variables listed in `.env.example`.
Use the Graph API version configured for the Meta app and separate strong
random values for the verification token and checkout signing secret.
Subscribe to WhatsApp `messages` at
`https://alphaqueenofficial.com/api/whatsapp/webhook`, using the same verify
token as Hostinger, then verify the app is subscribed to the business account.

`CATALOG` lists in-stock products. `BUY 3x2, 5` creates a 24-hour website
checkout link for those product codes. The customer enters the delivery
details and approves the final amount on the website. Existing Razorpay
capture verification confirms the order in Order Desk under WhatsApp,
where it can be printed using the existing tools.

Set `WHATSAPP_AI_OPENAI_KEY` and `WHATSAPP_AI_MODEL` for optional natural
language shopping intent detection. It sends catalogue names, codes and
allowlisted shopping words only, and falls back to the catalogue on failure.
Enable this only on the approved API project. Verify the flow first using a
Meta test number, Razorpay test credentials and a separate database.

## Instagram DM ordering

Connect the `@alphaqueencosmetics` professional profile to the Meta app
using Unified Login and the `instagram_basic` and
`instagram_manage_messages` permissions. Set `INSTAGRAM_LOGIN_MODE=unified`
and use the business integration system user token from the authorized
portfolio. Both chat channels share the store URL, checkout
signing secret and optional AI model configured above.

Set the Instagram webhook callback to
`https://alphaqueenofficial.com/api/instagram/webhook`, subscribe to
`messages` and enable webhooks for the professional account. Confirm
Meta's required access for the production profile before testing with
customers. DM `CATALOG` to see products and `BUY <code>x<quantity>` to
open a prefilled website checkout. The same Razorpay capture workflow
records the sale as Instagram in Order Desk.

## Quick Start

```bash
npm install
npm run dev
npm run build
```

This starter does not use `wrangler.jsonc`.

## Included Shape

- edit site code under `app/`
- `.openai/hosting.json` declares optional Sites D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `db/schema.ts` starts intentionally empty
- `examples/d1/` contains an optional D1 example surface
- `drizzle.config.ts` supports local migration generation when needed

## Workspace Auth Headers

Signed-in visitors receive both `oai-authenticated-user-id` and `oai-authenticated-user-email`. Private Sites require every visitor to sign in; public Sites may also have anonymous visitors, for whom neither header is present.

The user ID is stable for the same user on the same Site and different across Sites. Email and name are intended for display or contact purposes.

SIWC-authenticated workspace sites may also receive
`oai-authenticated-user-full-name` when the user's SIWC profile has a non-empty
`name` claim. The full-name value is percent-encoded UTF-8 and is accompanied by
`oai-authenticated-user-full-name-encoding: percent-encoded-utf-8`.

Treat the full name as optional and fall back to email when it is absent:

```tsx
import { headers } from "next/headers";

export default async function Home() {
  const requestHeaders = await headers();
  const userId = requestHeaders.get("oai-authenticated-user-id");
  const email = requestHeaders.get("oai-authenticated-user-email");
  const encodedFullName = requestHeaders.get("oai-authenticated-user-full-name");
  const fullName =
    encodedFullName &&
    requestHeaders.get("oai-authenticated-user-full-name-encoding") ===
      "percent-encoded-utf-8"
      ? decodeURIComponent(encodedFullName)
      : null;

  const displayName = fullName ?? email;
  // ...
}
```

## Optional Dispatch-Owned ChatGPT Sign-In

Import the ready-to-use helpers from `app/chatgpt-auth.ts` when the site needs
optional or required ChatGPT sign-in:

- Use `getChatGPTUser()` for optional signed-in UI.
- Use `requireChatGPTUser(returnTo)` for server-rendered pages that should send
  anonymous visitors through Sign in with ChatGPT.
- Use `chatGPTSignInPath(returnTo)` and `chatGPTSignOutPath(returnTo)` for
  browser links or actions.
- Pass a same-origin relative `returnTo` path for the destination after sign-in
  or sign-out. The helper validates and safely encodes it.
- Mark protected pages with `export const dynamic = "force-dynamic"` because
  they depend on per-request identity headers.

Dispatch owns `/signin-with-chatgpt`, `/signout-with-chatgpt`, `/callback`, the
OAuth cookies, and identity header injection. Do not implement app routes for
those reserved paths. Routes that do not import and call the helper remain
anonymous-compatible.

SIWC establishes identity only; it does not prove workspace membership. Use the
Sites hosting platform's access policy controls for workspace-wide restrictions,
or enforce explicit server-side membership or allowlist checks.

Use SIWC for account pages, user-specific dashboards, saved records, and write
actions tied to the current ChatGPT user. Leave public content anonymous.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm test`: build the starter and verify its rendered loading skeleton
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
