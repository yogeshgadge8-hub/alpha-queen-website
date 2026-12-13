import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export function orderPaymentLabel(payment: string, note: string) {
  return payment === "paid" ? "PAID" : note.startsWith("[COD] ") ? "COD" : "PENDING";
}

type DailyRow = {time:string; id:string; source:string; units:number; total:number; payment:string; status:string};
export async function dailyOrdersPdf(day: string, rows: DailyRow[]) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Alpha Queen - Orders ${day}`);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(.14,.18,.16), border = rgb(.84,.82,.78);
  const labels = ["Time (IST)","Order ID","Channel","Units","Total (INR)","Payment","Order status"];
  const x = [32,119,334,454,517,632,721];
  const perPage = 22;
  for (let offset=0; offset<Math.max(1,rows.length); offset+=perPage) {
    const page = pdf.addPage([842,595]);
    const draw = (v:string,left:number,y:number,size=10,strong=false) => page.drawText(v,{x:left,y,size,font:strong?bold:normal,color:ink});
    draw("ALPHA QUEEN / DAILY ORDERS",32,553,19,true);
    draw(`${day}  |  ${rows.length} orders  |  One row per order`,32,527,12);
    labels.forEach((v,i)=>draw(v,x[i],493,10,true));
    rows.slice(offset,offset+perPage).forEach((r,i)=>{
      const y=470-i*19;
      const cells=[r.time,r.id,r.source,String(r.units),r.total.toFixed(2),r.payment,r.status];
      cells.forEach((v,c)=>draw(v,x[c],y,10,c===5));
      page.drawLine({start:{x:32,y:y-6},end:{x:810,y:y-6},thickness:.5,color:border});
    });
    if (!rows.length) draw("No orders received on this date.",32,465);
    draw(`Page ${pdf.getPageCount()}`,32,27);
    draw("Operational order list - not a GST invoice or sales register.",125,27);
  }
  return pdf.save();
}
