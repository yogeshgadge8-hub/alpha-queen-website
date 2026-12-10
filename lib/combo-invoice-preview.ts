/** Estimate-only allocation for a combo preview. Does not determine sale tax classification. */
export function allocateComboPreview(paidPaise: number, standalonePaise: readonly number[]) {
  if (!Number.isSafeInteger(paidPaise) || paidPaise < 0 || !standalonePaise.length ||
      standalonePaise.some(n => !Number.isSafeInteger(n) || n <= 0)) {
    throw new Error("Invalid combo amounts.");
  }
  const weights = standalonePaise.map(BigInt);
  const total = weights.reduce((sum, n) => sum + n, BigInt(0));
  const rows = weights.map((weight, i) => {
    const share = BigInt(paidPaise) * weight;
    return { i, base: Number(share / total), remainder: share % total };
  });
  const left = paidPaise - rows.reduce((sum, row) => sum + row.base, 0);
  const priority = [...rows].sort((a, b) => a.remainder === b.remainder
    ? a.i - b.i : a.remainder > b.remainder ? -1 : 1);
  for (const row of priority.slice(0, left)) row.base++;
  return rows.map(row => row.base);
}
