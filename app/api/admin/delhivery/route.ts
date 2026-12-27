import {currentAdmin} from "@/db/admin-auth";
import {database,ensureSchema} from "@/db/mysql";
import {surfaceRate,shipment,manifest,serviceable} from "@/lib/delhivery";
import type {RowDataPacket} from "mysql2/promise";

const fail=(error:string,status=409)=>Response.json({error},{status});
export async function GET(req:Request){
 if(!await currentAdmin())return fail("Owner login required",403);
 const pin=new URL(req.url).searchParams.get("pin")||"400001";
 if(!/^[1-9]\d{5}$/.test(pin))return fail("Enter a six-digit PIN");
 try{
   const q=new URL(req.url).searchParams;
   if(q.has("grams")){
     const amount=await surfaceRate(pin,Number(q.get("grams")),Number(q.get("balance")??0));
     return Response.json({amount},{headers:{"Cache-Control":"no-store"}});
   }
   const available=await serviceable(pin,false);
   return Response.json({available},{headers:{"Cache-Control":"no-store"}});
 }catch{return fail("Delhivery service check failed. Check API access.",503)}
}

export async function POST(req:Request){
 if(!await currentAdmin())return fail("Owner login required",403);
 if(!req.headers.get("content-type")?.startsWith("application/json") ||
   !["https://alphaqueenofficial.com","https://www.alphaqueenofficial.com"].includes(req.headers.get("origin")??""))
   return fail("Use the Alpha Queen Order Desk",403);
 const box=await req.json().catch(()=>null);
 if(!/^AQ-[A-Z0-9-]{1,37}$/.test(box?.id) || !process.env.DELHIVERY_API_TOKEN)return fail("Check booking configuration");
 await ensureSchema();
 const db=database();
 const cx=await db.getConnection();
 let payload:ReturnType<typeof shipment>;
 try{
   await cx.beginTransaction();
   const [rows]=await cx.execute<(RowDataPacket & Parameters<typeof shipment>[0])[]>(
     `SELECT o.*,c.advance_rupees,c.captured_at,s.awb AS postal,d.order_id AS booked
      FROM orders o LEFT JOIN cod_deposits c ON o.id=c.order_id
      LEFT JOIN order_speed_post s ON s.order_id=o.id LEFT JOIN delhivery_bookings d ON d.order_id=o.id
      WHERE o.id=? FOR UPDATE`,[box.id]);
   const o=rows[0];
   if(!o || o.postal || o.booked)throw Error();
   payload=shipment(o,box);
   if(payload.shipments[0].cod_amount!==box.balance) throw Error();
   await cx.execute("INSERT INTO delhivery_bookings(order_id,created_at) VALUES(?,UTC_TIMESTAMP())",[o.id]);
   await cx.commit();
 }catch{
   await cx.rollback();
   return fail("Check packed status, payment, existing AWB and parcel details.");
 }finally{cx.release()}
 const parcel=payload.shipments[0];
 if(!await serviceable(parcel.pin,parcel.payment_mode==="COD",parcel.cod_amount).catch(()=>false)){
   await db.execute("DELETE FROM delhivery_bookings WHERE order_id=? AND awb IS NULL",[box.id]);
   return fail("Could not verify PIN serviceability. No shipment sent.");
 }
 // Do not retry after a timeout: Delhivery may already have created the AWB.
 try{
   const awb=await manifest(payload);
   await db.execute("UPDATE delhivery_bookings SET awb=? WHERE order_id=?",[awb,box.id]);
   return Response.json({awb});
 }catch{return fail("Booking not confirmed. Check Delhivery One by order ID before retrying.",502)}
}
