"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ParcelPrint } from "../orders/parcel-print";
import type { OrderRecord } from "@/db/orders";

const fields = [
  ["customerName","Customer name","text"],["mobile","Mobile","tel"],["addressLine1","Delivery address","text"],
  ["addressLine2","Area / street","text"],["city","City","text"],["state","State","text"],["pincode","PIN code","text"],
  ["product","Product / variant","text"],["qty","Quantity","number"],["price","Unit price (INR)","number"],
] as const;

export function WorkerDesk() {
  const [orders,setOrders] = useState<OrderRecord[]>([]);
  const [message,setMessage] = useState("");
  const [busy,setBusy] = useState(false);
  const [loaded,setLoaded] = useState(false);
  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/orders",{cache:"no-store"});
      if (!response.ok) throw new Error("Could not load orders. Check your login.");
      setOrders((await response.json()).orders);
      setLoaded(true);
    } catch (e) { setMessage((e as Error).message); }
  },[]);
  useEffect(()=>{void refresh(); const timer=window.setInterval(refresh,15000);return ()=>clearInterval(timer);},[refresh]);
  async function submit(method:"POST"|"PATCH", body:object) {
    setBusy(true);
    try {
      const response=await fetch("/api/orders",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      if (!response.ok) throw new Error((await response.json()).error ?? "Could not save.");
      setMessage("Saved."); await refresh(); return true;
    } catch(e) {setMessage((e as Error).message);return false;}
    finally {setBusy(false);}
  }
  async function add(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form=event.currentTarget;
    const data=Object.fromEntries(new FormData(form));
    if (await submit("POST",{...data,items:[{id:"social-order",name:data.product,qty:Number(data.qty),price:Number(data.price)}]})) form.reset();
  }
  const parcels = orders.filter(o=>o.source!=="direct" && o.paymentStatus==="paid" && ["confirmed","packed"].includes(o.status))
    .map(o=>({...o,addressLine2:o.addressLine2??"",landmark:o.landmark??"",shipping:o.shipping??0}));
  return <main className="orders-page">
    <header className="orders-header"><h1>Worker Order Desk</h1><button type="button" onClick={()=>void refresh()}>Refresh orders</button></header>
    <p role="status" style={{padding:"0 4vw"}}>{message}</p>
    <section className="orders-shell">
      <form className="social-order-form" onSubmit={add}>
        <h2>Add a manual order</h2><p>Save as pending or COD. Only the owner can confirm receipt of payment.</p>
        <div className="order-form-grid">
          <label>Channel<select name="source"><option value="whatsapp">WhatsApp</option><option value="instagram">Instagram</option></select></label>
          <label>Payment<select name="paymentStatus"><option value="pending">Pending</option><option value="cod">COD</option></select></label>
          {fields.map(([name,label,type])=><label key={name}>{label}<input name={name} type={type} required={name!=="addressLine2"}
            min={type==="number"?1:undefined} max={name==="qty"?25:undefined} defaultValue={name==="qty"?"1":name==="state"?"Maharashtra":undefined} /></label>)}
        </div><button className="primary" disabled={busy}>Save pending order</button>
      </form>
      <section className="orders-list" style={{padding:16}}>
        <ParcelPrint orders={parcels} />
        {!loaded && <p>Loading orders…</p>}
        {loaded && !orders.length && <p>No orders found.</p>}
        {orders.map(o=>{
          const cod=o.note?.startsWith("[COD] ");
          const next:{[key:string]:string}={confirmed:"packed",packed:"shipped",shipped:"delivered"};
          const step=cod && o.status==="new"?"packed":next[o.status];
          return <article className="order-card" key={o.id}>
            <h3>{o.id}</h3><p>{o.source} · {o.paymentStatus==="paid"?"PAID":cod?"COD":"PENDING"} · {o.status} · ₹{o.total}</p>
            <p><b>{o.customerName}</b> · {o.mobile}<br />{[o.addressLine1,o.addressLine2,o.landmark,o.city,o.state,o.pincode].filter(Boolean).join(", ")}</p>
            {o.items.map((item,i)=><p key={i}>{item.qty} × {item.name}</p>)}
            {o.source!=="direct" && step && (cod||o.paymentStatus==="paid") && <button type="button" disabled={busy}
              onClick={()=>void submit("PATCH",{id:o.id,status:step})}>Mark {step}</button>}
          </article>;
        })}
      </section>
    </section>
  </main>;
}
