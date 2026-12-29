"use client";

import {useEffect, useState} from "react";
import {newYearCode, secondsLeft} from "@/lib/new-year";

export function OfferClock({compact = false, onExpire}: {compact?:boolean; onExpire?:()=>void}) {
  const [left,setLeft] = useState<number | null>(null);
  useEffect(()=>{
    function update() {
      const remaining = secondsLeft(Date.now());
      setLeft(remaining);
      if (!remaining) {
        clearInterval(timer);
        onExpire?.();
      }
    }
    const timer = window.setInterval(update,1000);
    update();
    window.addEventListener("pageshow",update);
    document.addEventListener("visibilitychange",update);
    return ()=>{
      clearInterval(timer);
      window.removeEventListener("pageshow",update);
      document.removeEventListener("visibilitychange",update);
    };
  },[onExpire]);
  if (!left) return null;
  const values = [Math.floor(left/86400),Math.floor(left/3600)%24,Math.floor(left/60)%60,left%60];
  return <section style={{background:"#103f39",color:"white",borderRadius:12,textAlign:"center",
    marginBlock:compact?8:14,padding:compact?"8px 3px":"14px 8px",fontSize:compact?12:15,lineHeight:1.45}}>
    <div style={{fontWeight:700,color:"#ffe4ad"}}>New Year · ₹1,399 {compact?"":"prepaid"}</div>
    <div>Code {newYearCode} · Save ₹100</div>
    <div role="timer" aria-label="Time remaining" style={{display:"flex",justifyContent:"center",gap:compact?3:8,marginBlock:8}}>
      {["Days","Hrs","Min","Sec"].map((unit,i)=>
        <div key={unit} style={{background:"#ffffff19",borderRadius:6,width:compact?30:48,paddingBlock:4,fontSize:compact?10:12}}>
          <div style={{fontVariantNumeric:"tabular-nums",fontWeight:700,fontSize:compact?14:21}}>{String(values[i]).padStart(2,"0")}</div>{unit}
        </div>)}
    </div>
    <div style={{fontSize:compact?11:13}}>Ends 10 Jan 2027{!compact && " · 11:59 PM IST"}</div>
  </section>;
}
