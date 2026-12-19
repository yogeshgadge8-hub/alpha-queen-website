"use client";

import { useEffect, useState } from "react";
import { productCover } from "@/lib/product-cover";

type Product = { id:number; name:string; price:number };
type Inventory = { productId:number; stock:number; media:{type:string;url:string}[] };
type Item = Product & { stock:number; photo?:string };

export function WhatsAppShop({seller=false}:{seller?:boolean}) {
  const [items,setItems] = useState<Item[]>([]);
  const [ids,setIds] = useState<number[]>([]);
  const [status,setStatus] = useState("Loading products…");
  const [copied,setCopied] = useState("");
  useEffect(()=>{
    let active = true;
    void fetch("/api/catalog",{cache:"no-store"}).then(async response=>{
      if (!response.ok) throw Error();
      const {products,catalog}:{products:Product[];catalog:Inventory[]} = await response.json();
      const list = products.filter(p=>p.price>0).map(p=>{
        const row = catalog.find(r=>r.productId===p.id);
        return {...p,stock:row?.stock??0,photo:productCover(p.id)?.url??row?.media.find(m=>m.type==="image")?.url};
      });
      if (!active) return;
      setItems(list);
      setStatus(!list.length ? "No products available." : location.search.includes("stock=changed") ?
        "Stock changed. Please choose your products again." : "");
    }).catch(()=>{if(active) setStatus("Unable to load products. Please refresh.");});
    return ()=>{ active=false; };
  },[]);
  const path = "/whatsapp" + (ids.length ? "/buy?items="+ids.join(",") : "");
  const url = "https://alphaqueenofficial.com"+path;
  const total = ids.reduce((sum,id)=>sum+(items.find(p=>p.id===id)?.price??0),0);
  const message = "Alpha Queen 🌿\n"+ (ids.length ? "Your cart · ₹"+total+"\n" : "") + "Enter your delivery address and pay via Razorpay:\n"+url;
  const control = {width:36,height:40,background:"#fff",border:"1px solid #d5c9bb",borderRadius:6,fontSize:18};
  const action = {display:"block",textAlign:"center" as const,background:"#14533f",color:"white",padding:14,borderRadius:8,fontWeight:600};
  return <div>
    {status && <p role="status">{status}</p>}
    <div style={seller?{maxHeight:330,overflowY:"auto"}:{}}>
      {items.map(p=>{
        const qty = ids.filter(id=>id===p.id).length;
        return <div key={p.id} style={{display:"flex",gap:10,alignItems:"center",padding:"15px 0",borderBottom:"1px solid #dfd6cd"}}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.photo && <img src={p.photo} width={58} height={68} alt="" style={{objectFit:"contain"}}/>}
          <div style={{flex:1,fontSize:14,lineHeight:1.4}}>{p.name}<br/><b>₹{p.price}</b> {seller&&"· #AQ"+p.id}</div>
          {p.stock>0 ? <div style={{display:"flex",alignItems:"center",gap:7}}>
            <button type="button" aria-label={"Remove "+p.name} style={control} disabled={!qty}
              onClick={()=>setIds(ids.filter((_,index)=>index!==ids.indexOf(p.id)))}>−</button>
            {qty}
            <button type="button" aria-label={"Add "+p.name} style={control} disabled={qty>=p.stock||ids.length>=25}
              onClick={()=>setIds([...ids,p.id])}>+</button>
          </div> : <small>Sold out</small>}
        </div>;
      })}
    </div>
    <div style={{position:"sticky",bottom:0,background:"#faf7f1",padding:"12px 0 max(12px, env(safe-area-inset-bottom))"}}>
      {ids.length>0&&<p aria-live="polite" style={{marginBottom:10}}>{ids.length} selected · ₹{total}　<button type="button" onClick={()=>setIds([])}>Clear</button></p>}
      {seller ? <>
        <input aria-label="Reusable WhatsApp shop link" readOnly value={url} onFocus={e=>e.target.select()} style={{width:"100%"}}/>
        <button type="button" style={{padding:10}} onClick={async()=>{
          try {await navigator.clipboard.writeText(url); setCopied(url);}
          catch {setCopied("manual");}
        }}>{copied===url?"Copied ✓":copied==="manual"?"Select and copy the link above":"Copy link"}</button>
        <a style={action} href={"https://wa.me/?text="+encodeURIComponent(message)} target="_blank" rel="noopener noreferrer">Share {ids.length?"cart":"shop"} on WhatsApp →</a>
      </> : ids.length>0 ? <a style={action} href={path}>Continue to checkout →</a> : <p>Tap + to add a product.</p>}
    </div>
  </div>;
}
