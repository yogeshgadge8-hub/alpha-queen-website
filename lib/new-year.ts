export const newYearCode = "2027";
export const newYearEnd = Date.parse("2027-01-11T00:00:00+05:30");

export function secondsLeft(now: number) {
  return Math.max(0, Math.ceil((newYearEnd - now) / 1000));
}

export function comboSaving(id: number | string, price: number) {
  return price === 1499 && (String(id) === "13" || String(id) === "14") ? 100 : 0;
}

// Only call after resolving canonical product prices on the server.
export function applyNewYear(items: {id:string; price:number; qty:number; regularPrice?:number}[], code: unknown, now = Date.now()) {
  if (code === undefined || code === "") return;
  if (!secondsLeft(now)) throw Error("New Year offer has ended. Refresh and review your total.");
  if (code !== newYearCode) throw Error("Invalid offer code");
  if (!items.some(item => comboSaving(item.id, item.price))) throw Error("Offer not available for this cart");
  for (const item of items) {
    const saving = comboSaving(item.id, item.price);
    if (saving) {
      item.regularPrice = item.price;
      item.price -= saving;
    }
  }
}
