// Shukti Tax Invoice 192, pages 1–2: purchase HSN and GST reference.
// This map is for previews only, not the live sales invoice configuration.
export const quotationGst = {
  "2": { hsn: "33049190", rate: 18 },
  "3": { hsn: "33059011", rate: 5 },
  "7": { hsn: "33049930", rate: 18 },
  "8": { hsn: "33049910", rate: 18 },
  "9": { hsn: "33049910", rate: 18 },
  "10": { hsn: "34011110", rate: 5 },
  "11": { hsn: "33051090", rate: 5 },
  "12": { hsn: "33049930", rate: 18 },
} as const;

export type SaleTax = { hsn: string; rate: number };
export const comboMembers: Readonly<Record<string, readonly number[] | undefined>> = {
  "13": [9, 7, 12, 2], "14": [8, 7, 12, 2], "15": [3, 11],
  "16": [11, 3, 10], // SKU 10 already contains three 100 g soap bars.
};
export const enabledSaleTax = {
  "2": { hsn: "340130", rate: 18 },
  "3": quotationGst["3"],
  "7": quotationGst["7"],
  // Sales classifications confirmed by the merchant's CA.
  "8": { hsn: "33049910", rate: 18 },
  "9": { hsn: "33049910", rate: 18 },
  "10": quotationGst["10"],
  "11": quotationGst["11"],
  "12": { hsn: "33049930", rate: 18 },
} as const;
export function canIssueGstInvoice(order: {
  source?: string; paymentStatus?: string; status?: string; state: string; note?: string;
  shipping: number; items: readonly { id?: string }[];
}) {
  const eligibleSource = order.source === "website" || order.source === "shopify" || (order.source === "direct" &&
    order.status === "delivered" && /^Payment: (Cash|UPI|Razorpay)\. Hand delivery\. Transaction value confirmed\.$/.test(order.note ?? ""));
  return eligibleSource && order.paymentStatus === "paid" &&
    ["confirmed", "packed", "shipped", "delivered"].includes(order.status ?? "") &&
    order.state.trim().toLowerCase() === "maharashtra" && order.shipping === 0 &&
    order.items.length > 0 &&
    order.items.every(({ id }) => typeof id === "string" &&
      (Object.hasOwn(enabledSaleTax, id) || Object.hasOwn(comboMembers, id)));
}
type Line = { id: string; name: string; qty: number; price: number; previewComboGroup?: number };

/** Calculate from explicitly approved sale codes; all returned amounts are in paise. */
export function calculateGstInvoice(
  input: { items: Line[]; total: number; shipping: number; interstate: boolean },
  approvedSalesTax: Readonly<Record<string, SaleTax | undefined>>,
) {
  if (!input.items.length || input.shipping !== 0) {
    throw new Error("An itemized order and confirmed shipping tax treatment are required.");
  }
  const lines = input.items.map((item) => {
    const tax = approvedSalesTax[item.id];
    if (!tax || !/^\d{4}(?:\d{2}){0,2}$/.test(tax.hsn) ||
        !Number.isFinite(tax.rate) || tax.rate < 0 || tax.rate > 100) {
      throw new Error(`No approved sale tax classification for ${item.name}.`);
    }
    if (!Number.isSafeInteger(item.qty) || item.qty < 1 ||
        !Number.isFinite(item.price) || item.price < 0) throw new Error("Invalid invoice item.");
    const gross = Math.round(item.price * 100) * item.qty;
    if (!Number.isSafeInteger(gross)) throw new Error("Invalid line amount.");
    const totalTax = Math.round(gross * tax.rate / (100 + tax.rate));
    const cgst = input.interstate ? 0 : Math.floor(totalTax / 2);
    return { ...item, ...tax, gross, taxable: gross - totalTax, cgst,
      sgst: input.interstate ? 0 : totalTax - cgst, igst: input.interstate ? totalTax : 0 };
  });
  const combos = new Map<number, typeof lines>();
  for (const line of lines) {
    if (line.previewComboGroup === undefined) continue;
    const group = combos.get(line.previewComboGroup) ?? [];
    group.push(line);
    combos.set(line.previewComboGroup, group);
  }
  for (const group of combos.values()) {
    const rate = group[0].rate;
    if (group.some(line => line.rate !== rate)) throw new Error("Combo components have different rates; confirm the combo tax treatment.");
    let gross = 0, previousTax = 0;
    for (const line of group) {
      gross += line.gross;
      const cumulativeTax = Math.round(gross * rate / (100 + rate));
      const tax = cumulativeTax - previousTax;
      line.taxable = line.gross - tax;
      line.cgst = input.interstate ? 0 : Math.floor(cumulativeTax / 2) - Math.floor(previousTax / 2);
      line.sgst = input.interstate ? 0 : tax - line.cgst;
      line.igst = input.interstate ? tax : 0;
      previousTax = cumulativeTax;
    }
  }
  const totals = lines.reduce((s, line) => ({
    gross: s.gross + line.gross, taxable: s.taxable + line.taxable,
    cgst: s.cgst + line.cgst, sgst: s.sgst + line.sgst, igst: s.igst + line.igst,
  }), { gross: 0, taxable: 0, cgst: 0, sgst: 0, igst: 0 });
  if (totals.gross !== Math.round(input.total * 100)) {
    throw new Error("Invoice line totals do not match the amount paid.");
  }
  return { lines, totals };
}
