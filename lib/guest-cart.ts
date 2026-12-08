export const guestCartKey = "aq-store-cart";

export function parseGuestCart(value: string | null): number[] {
  try {
    const items: unknown = JSON.parse(value ?? "[]");
    return Array.isArray(items) ? items.filter((id): id is number => Number.isSafeInteger(id) && id > 0).slice(0, 100) : [];
  } catch {
    return [];
  }
}

export function readGuestCart(): number[] {
  try { return parseGuestCart(window.localStorage.getItem(guestCartKey)); }
  catch { return []; }
}
