// Supplier quotation 37 rates for internal estimates only, not tax invoice classification.
export const reportProductGst: Readonly<Record<number, number | undefined>> = {
  2: 18, // Vitamin C Face Wash
  3: 5,  // Herbal Hair Oil
  7: 18, // Moisturizing Lotion
  8: 18, // Skin Up Serum
  9: 18, // De Pigment Serum
  10: 5, // Multani Mitti Soap, same product in a multipack
  11: 5, // Fermented Rice Water Shampoo
  12: 18, // SPF 50 Sunscreen
};

export function estimatedOrderGst(
  total: number, fallbackRate: number, lines: { productId?: number; unitPrice?: number; quantity?: number }[],
) {
  const inclusiveGst = (amount: number, rate: number) => amount * rate / (100 + rate);
  const amounts = lines.map(({ unitPrice, quantity }) => Number(unitPrice) * Number(quantity));
  const listedTotal = amounts.reduce((sum, amount) => sum + amount, 0);
  if (amounts.some((amount) => !Number.isFinite(amount) || amount < 0) || listedTotal > total + 0.005) {
    return inclusiveGst(total, fallbackRate);
  }
  // The order total may include shipping or other charges not assigned to a SKU.
  return lines.reduce((sum, line, index) =>
    sum + inclusiveGst(amounts[index], reportProductGst[line.productId ?? -1] ?? fallbackRate),
  inclusiveGst(Math.max(0, total - listedTotal), fallbackRate));
}
