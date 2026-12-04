import { currentAdmin } from "@/db/admin-auth";
import { publicCatalogSnapshot } from "@/db/catalog-state";
import { saveHomepageCover } from "@/db/homepage-cover";

export async function POST(request: Request) {
  if (!(await currentAdmin())) return new Response(null, { status: 401 });
  const origin = request.headers.get("origin");
  if (!origin || ![new URL(request.url).origin, "https://alphaqueenofficial.com"].includes(origin)) {
    return new Response(null, { status: 403 });
  }
  let result = "saved";
  try {
    const form = await request.formData();
    const cover = Array.from({ length: 4 }, (_, i) => {
      const value = form.get(`slide${i}`);
      if (typeof value !== "string" || !/^\d{0,12}$/.test(value)) throw new Error("Invalid slide");
      return value ? Number(value) : null;
    });
    const { catalog } = await publicCatalogSnapshot();
    const photos = new Set(catalog.flatMap((p) => p.media.filter((m) => m.type === "image").map((m) => m.id)));
    if (cover.some((id) => id !== null && !photos.has(id))) throw new Error("Unknown photo");
    if (!cover.some(Boolean)) throw new Error("Choose at least one photo");
    await saveHomepageCover(cover);
  } catch { result = "error"; }
  return new Response(null, { status: 303, headers: { Location: `/admin/homepage-cover?result=${result}` } });
}
