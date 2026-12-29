import { publicCatalogSnapshot } from "@/db/catalog-state";
import { getHomepageCover } from "@/db/homepage-cover";
import { OfferTime } from "./offer-clock";
import Storefront from "./storefront";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [snapshot, cover] = await Promise.all([
    publicCatalogSnapshot().catch(() => null),
    getHomepageCover().catch(() => null),
  ]);
  return <OfferTime now={Date.now()}><Storefront initial={snapshot ? { ...snapshot, cover } : undefined} /></OfferTime>;
}
