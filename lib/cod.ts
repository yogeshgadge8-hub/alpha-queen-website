export function checkoutQuote(subtotal: number, packs: number, cod: boolean) {
  if (!Number.isSafeInteger(subtotal) || subtotal < 0 || !Number.isSafeInteger(packs) || packs < 0)
    throw Error("Invalid cart");
  const fee = cod ? packs * 50 : 0;
  const total = subtotal + fee;
  if (!Number.isSafeInteger(total) || (cod && (!packs || total <= 150))) throw Error("COD unavailable");
  const advance = cod ? 150 : total;
  return { fee, total, advance, balance: total - advance };
}

export function codAvailable(pin: string, allowed = process.env.NEXT_PUBLIC_COD_PINCODES ?? "") {
  return /^[1-9]\d{5}$/.test(pin) && (allowed==="live" || allowed.split(",").some(p => p.trim() === pin));
}
