import { currentAdmin } from "@/db/admin-auth";
import { testOrderEmail } from "@/lib/order-mail";

let lastAttempt = 0;
const site = "https://alphaqueenofficial.com";

export async function POST(request: Request) {
  if (request.headers.get("origin") !== site) return new Response(null, { status: 403 });
  if (!(await currentAdmin())) return new Response(null, { status: 401 });
  const target = new URL("/admin/settings", site);
  if (Date.now() - lastAttempt < 60_000) {
    target.searchParams.set("emailTest", "wait");
  } else {
    lastAttempt = Date.now();
    try {
      await testOrderEmail();
      target.searchParams.set("emailTest", "accepted");
    } catch {
      target.searchParams.set("emailTest", "failed");
    }
  }
  return Response.redirect(target, 303);
}
