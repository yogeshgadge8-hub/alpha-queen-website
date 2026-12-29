export const newYearCode = "2027";

export function comboSaving(id: number | string, price: number) {
  return price === 1499 && (String(id) === "13" || String(id) === "14") ? 100 : 0;
}

// Only call after resolving canonical product prices on the server.
export function applyNewYear(items: {id:string; price:number; qty:number; regularPrice?:number}[], code: unknown) {
  if (code === undefined || code === "") return;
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
