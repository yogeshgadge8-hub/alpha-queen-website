"use client";
import {useState} from "react";
export function PinCheck(){
 const [result,set]=useState("");
 return <details style={{padding:"10px 0"}}><summary>Delhivery · Check PIN &amp; API</summary>
 <p>For booking, mark a confirmed order Packed. Enter packed weight and dimensions on its card.</p>
 <form onSubmit={async e=>{e.preventDefault();const pin=new FormData(e.currentTarget).get("pin");set("Checking…");
 try{const r=await fetch("/api/admin/delhivery?pin="+pin);const data=await r.json();set(r.ok?(data.available?"Prepaid delivery available":"Prepaid not available at this PIN"):data.error)}catch{set("Check failed")}}}>
 <input name="pin" aria-label="Delivery PIN" defaultValue="400001" pattern="[1-9][0-9]{5}" required/> <button>Check PIN</button> <span role="status">{result}</span>
 </form></details>
}
export function Courier({id,balance,refresh}:{id:string;balance:number;refresh:()=>Promise<void>}){
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 return <details style={{padding:"12px 0"}}><summary>Book Delhivery · Surface</summary>
 <form onSubmit={async e=>{
   e.preventDefault();
   if(busy)return;
   const form=new FormData(e.currentTarget);
   const box=Object.fromEntries([...form.entries()].map(([k,v])=>[k,Number(v)]));
   if(!confirm("Book a chargeable Delhivery Surface shipment for "+id+" from ALPHA QUEEN B2C? "+(balance?"Collect ₹"+balance:"Prepaid")+". Pickup must be scheduled separately."))return;
   setBusy(true);
   try{
     const res=await fetch("/api/admin/delhivery",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,balance,...box})});
     const data=await res.json();
     setMessage(res.ok?"AWB "+data.awb:data.error);
   }catch{setMessage("Check Delhivery One before retrying.")}
   finally{setBusy(false);await refresh()}
 }}>
 <p>ALPHA QUEEN B2C · {balance?"COD ₹"+balance:"Prepaid"} · Carrier charges apply.</p>
 {["weight","length","width","height"].map(name=><label key={name} style={{display:"inline-grid",margin:5}}>{name} ({name==="weight"?"g":"cm"})
 <input style={{width:100,padding:8}} name={name} required type="number" min="1" step={name==="weight"?1:0.1} max={name==="weight"?30000:200}/></label>)}
 <button disabled={busy}>{busy?"Booking…":"Confirm booking"}</button>
 <p role="status">{message}</p>
 </form></details>
}
