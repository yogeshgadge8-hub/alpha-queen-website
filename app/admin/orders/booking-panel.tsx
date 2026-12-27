"use client";
import {useRef,useState} from "react";
import {postRate} from "@/lib/post-rate";
import {PinCheck} from "./courier";
import "./booking-panel.css";

type Row={id:string;status:string;source:string;pincode:string;customerName:string;paymentStatus:string;codCaptured?:boolean;codAdvance?:number;total:number;speedPostAwb?:string;delhivery?:string};
export function blocked(o:Row){
 if(o.source==="direct")return "Hand delivery · No courier required";
 if(o.delhivery||o.speedPostAwb)return "Already booked";
 if(["shipped","cancelled","delivered"].includes(o.status))return "No booking · "+o.status;
 if(o.codAdvance?!o.codCaptured:o.paymentStatus!=="paid")return "Waiting for verified payment";
 if(o.status!=="packed")return "Pack the parcel and change Status to Packed first";
 return "";
}
export function BookingPanel({orders,refresh,selected,choose}:{orders:Row[];refresh:()=>Promise<void>;selected:string;choose:(id:string)=>void}){
 const list=orders.filter(o=>o.source!=="direct"&&!o.delhivery&&!o.speedPostAwb&&!["shipped","cancelled","delivered"].includes(o.status));
 const order=list.find(o=>o.id===selected);
 return <section className="aq-book no-print" id="courier-booking">
 <div className="aq-top"><h2>Courier Booking</h2><span>Pickup · 410504</span></div>
 <p>India Post Parcel vs Delhivery Surface · दर पाहण्यासाठी ऑर्डर आवश्यक नाही.</p>
 <label>Order · {list.filter(o=>!blocked(o)).length} ready to book
 <select value={selected} onChange={e=>choose(e.target.value)}>
 <option value="">Compare rates without an order</option>
 {selected&&!order&&<option value={selected}>Check order status — unavailable</option>}
 {list.map(o=><option key={o.id} value={o.id}>{o.id} · {o.customerName} · {o.status}</option>)}
 </select></label>
 <Compare key={selected+":"+order?.status+":"+order?.pincode+":"+order?.paymentStatus} order={order} refresh={refresh}/>
 <PinCheck/>
 </section>
}
function Compare({order,refresh}:{order?:Row;refresh:()=>Promise<void>}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [rate,setRate]=useState<number|null>(null),[post,setPost]=useState<number|null>(null);
 const [manual,setManual]=useState(false);
 const form=useRef<HTMLFormElement>(null);
 const balance=order?.codAdvance?order.total-order.codAdvance:0;
 const money=(n:number)=>"₹"+n.toFixed(2);
 const reason=order?blocked(order):"Select a paid or advance-verified Packed order to book.";
 function clear(){setRate(null);setMessage("");setPost(null)}
 async function run(book:boolean){
   const el=form.current;
   if(!el||busy||!el.reportValidity())return;
   const data=new FormData(el);
   const pin=String(data.get("pin"));
   const weight=Number(data.get("weight")),length=Number(data.get("length")),width=Number(data.get("width")),height=Number(data.get("height"));
   const dims=[length,width,height].filter(Boolean).length;
   if((dims>0&&dims<3)||(book&&dims!==3)){clear();setMessage("Enter all three packed dimensions in cm.");return}
   const grams=Math.max(weight,Math.ceil(length*width*height/5));
   const due=order?balance:Number(data.get("due"));
   if(book&&(!order||reason||!rate||!confirm("Book Delhivery Surface for "+order.id+" to "+pin+"? Estimate "+money(rate)+" · "+(due?"Collect "+money(due):"Prepaid")+". Actual charges may vary. Arrange pickup separately.")))return;
   setBusy(true);setMessage("");
   try{
     if(book){
       const r=await fetch("/api/admin/delhivery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:order!.id,balance,weight,length,width,height})});
       const result=await r.json();
       setMessage(r.ok?"Booked · AWB "+result.awb:result.error);
       return;
     }
     clear();
     const zone=Number(data.get("zone"));
     setPost(manual?Number(data.get("actual")):due?null:postRate(weight,zone));
     const r=await fetch("/api/admin/delhivery?pin="+pin+"&grams="+grams+"&balance="+due,{cache:"no-store"});
     const result=await r.json();
     if(!r.ok||!result.amount){setMessage(r.ok?"Delhivery unavailable for this PIN or payment mode.":"Rate unavailable. Check Delhivery One.");return}
     setRate(result.amount);
     setMessage("Delhivery chargeable weight: "+grams+" g"+(dims?"":" · Weight only. Add dimensions before booking."));
   }catch{setMessage(book?"Check Delhivery One before retrying.":"Rate check failed.")}
   finally{if(book)await refresh();setBusy(false)}
 }
 return <form ref={form} onChange={clear} onSubmit={e=>{e.preventDefault();void run(false)}}>
 <fieldset disabled={busy}>
 <label>Delivery PIN<input name="pin" required inputMode="numeric" pattern="[1-9][0-9]{5}" readOnly={!!order} defaultValue={order?.pincode}/></label>
 <label>Weight (g)<input name="weight" type="number" min="1" max="30000" required/></label>
 <label>COD due ₹ · 0 prepaid<input name="due" type="number" min="0" max="1000000" required readOnly={!!order} defaultValue={balance}/></label>
 {["length","width","height"].map(n=><label key={n}>{n} (cm)<input type="number" name={n} min="1" max="200" step="0.1" required={!!order&&!reason}/></label>)}
 <label>India Post tariff<select name="zone" onChange={e=>setManual(e.target.value==="manual")} required defaultValue="">
 <option value="">Select postal zone</option><option value="1">Local</option><option value="2">Within state</option><option value="3">Zone / Metro</option><option value="4">Other states</option><option value="manual">Enter actual quote</option></select></label>
 {manual&&<label>Post total incl. fees ₹<input name="actual" type="number" min="0.01" step="0.01" required/></label>}
 <button type="submit">{busy?"Please wait…":"Compare rates"}</button>
 </fieldset>
 <div className="aq-rates" aria-live="polite">
 <div>India Post · Retail<b>{post?money(post):"—"}</b></div>
 <div>Delhivery · Surface<b>{rate?money(rate):"—"}</b></div>
 {rate&&post?<div>{rate===post?"Same estimate":rate<post?"Delhivery lower by":"India Post lower by"}<b>{money(Math.abs(rate-post))}</b></div>:null}
 </div>
 <p>{message}</p>
 <p>Estimates only · <a href="https://www.indiapost.gov.in/mail%26Parcel/mailproducts/domesticservices/indiapostparcel" target="_blank" rel="noopener">Post tariff</a>: packed weight, assumed 18% GST. For bulky parcels or COD select Enter actual quote, including fees. India Post booking is separate.</p>
 <button type="button" disabled={busy||!!reason||!rate} onClick={()=>void run(true)}>Book Delhivery</button> {reason||(!rate?"Compare rates first.":"Pickup scheduled separately.")}
 </form>
}
