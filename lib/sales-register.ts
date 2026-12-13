import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export type RegisterRow = {
  section: string; number: string; date: string; order: string; source: string;
  taxable?: number; cgst?: number; sgst?: number; igst?: number; gross: number;
};

export const sections = ["Issued invoices", "Cancelled invoices", "Paid orders without GST invoice"];
const columns = ["Invoice no.", "Date (IST)", "Order ID", "Channel", "Taxable", "CGST", "SGST", "IGST", "Total"];
const money = (value?: number) => value === undefined ? "" : (value / 100).toFixed(2);
const cells = (r: RegisterRow) => [r.number, r.date, r.order, r.source, ...[r.taxable, r.cgst, r.sgst, r.igst, r.gross].map(money)];

export function registerCsv(rows: RegisterRow[]) {
  const quote = (s: string) => '"' + (/^[\s]*[=+\-@\t\r\n]/.test(s) ? "'" : "") + s.replaceAll('"', '""') + '"';
  return "\uFEFF" + [["Section", ...columns], ...rows.map(r => [r.section, ...cells(r)])]
    .map(values => values.map(quote).join(",")).join("\r\n") + "\r\n";
}

export async function registerPdf(month: string, rows: RegisterRow[]) {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  pdf.setTitle(`Alpha Queen Sales Register - ${month}`);
  const widths = [118,78,176,79,66,61,61,61,79];
  const border = rgb(.84,.82,.78), ink = rgb(.14,.18,.16);
  for (const section of sections) {
    const list = rows.filter(r => r.section === section);
    const sum = list.reduce((acc,r) => [r.taxable,r.cgst,r.sgst,r.igst,r.gross].map((v,i) => acc[i]+(v ?? 0)),[0,0,0,0,0]);
    for (let start = 0; start < Math.max(1,list.length); start += 19) {
      const page = pdf.addPage([842,595]);
      const draw = (s: string, x: number, y: number, size = 9, strong = false) => page.drawText(s, {x,y,size,font:strong ? bold : normal,color:ink});
      draw("ALPHA QUEEN  /  MONTHLY SALES REGISTER", 32, 550, 18, true);
      draw(`${month}  |  ${section}  |  INR`, 32, 527, 12, true);
      draw(section === sections[2] ? "By order date. No invoice issued; tax values intentionally blank." : "By invoice date. Amounts are from the original issued invoice.", 32, 508);
      function row(values: string[], y: number, strong = false) {
        let x = 32;
        values.forEach((value,i) => {
          const width = widths[i];
          const font = strong ? bold : normal;
          const size = Math.min(9, value ? 9 * (width - 12) / font.widthOfTextAtSize(value,9) : 9);
          draw(value, i >= 4 ? x + width - 6 - font.widthOfTextAtSize(value,size) : x + 6, y, size, strong);
          x += width;
        });
        page.drawLine({start:{x:32,y:y-7},end:{x:810,y:y-7},thickness:.5,color:border});
      }
      row(columns, 479, true);
      const items = list.slice(start,start+19);
      items.forEach((r,i) => row(cells(r).map(v => v || "-"),458 - i*20));
      if (!items.length) draw("No records in this section.",38,452);
      if (start + items.length >= list.length) {
        row(["Section total", "", "", "", ...sum.map((v,i) => section === sections[2] && i < 4 ? "-" : money(v))], Math.min(430,434-items.length*20), true);
      }
      draw(`Page ${pdf.getPageCount()}`,32,27);
      draw("Cancelled and uninvoiced orders are not included in issued-invoice totals.",105,27);
    }
  }
  return pdf.save();
}
