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
