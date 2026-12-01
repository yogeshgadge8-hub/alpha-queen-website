import { receiveSocialWebhook, verifySocialWebhook } from "@/lib/social-orders";

export const dynamic = "force-dynamic";

export function GET(request: Request) {
  return verifySocialWebhook(request, "instagram");
}

export function POST(request: Request) {
  return receiveSocialWebhook(request, "instagram");
}
