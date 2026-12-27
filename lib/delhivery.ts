type Parcel = {weight:number; length:number; width:number; height:number};
type Order = {
 id:string; customer_name:string; mobile:string; address_line1:string; address_line2:string;
 landmark:string; pincode:string; city:string; state:string; total:number; payment_status:string;
 advance_rupees:number|null; captured_at:Date|null; status:string; source:string; items_json:string;
};

async function api(path:string, body?:string) {
 const token=process.env.DELHIVERY_API_TOKEN?.trim();
 if(!token) throw Error("Delhivery not configured");
 const res=await fetch("https://track.delhivery.com"+path,{
   method:body?"POST":"GET",cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000),
   headers:{Authorization:"Token "+token,Accept:"application/json",...(body?{"Content-Type":"application/json"}:{})},body
 });
 if(!res.ok) throw Error("Courier unavailable");
 return res.json();
}

export async function serviceable(pin:string,cod:boolean,amount=0) {
 if(!/^[1-9]\d{5}$/.test(pin)) return false;
 const data=await api("/c/api/pin-codes/json/?filter_codes="+pin);
 return data.delivery_codes?.some(({postal_code:p}:{postal_code:Record<string,string|number>})=>
   String(p.pin)===pin && !String(p.remarks??"").trim() && p[cod?"cod":"pre_paid"]==="Y" &&
   (!cod || !Number(p.max_amount) || amount<=Number(p.max_amount)))===true;
}

export async function surfaceRate(pin:string, grams:number, balance:number){
 if(!/^[1-9]\d{5}$/.test(pin) || !Number.isInteger(grams) || grams<1 || grams>30000 ||
    !Number.isSafeInteger(balance) || balance<0 || balance>1000000) throw Error("Invalid quote");
 if(!await serviceable(pin,balance>0,balance)) return null;
 const args=new URLSearchParams({md:"S",ss:"Delivered",o_pin:"410504",d_pin:pin,cgm:String(grams),pt:balance?"COD":"Pre-paid"});
 if(balance)args.set("cod",String(balance));
 const data=await api("/api/kinko/v1/invoice/charges/.json?"+args);
 const total=Number(data?.[0]?.total_amount);
 if(!Number.isFinite(total)||total<=0)throw Error("Rate unavailable");
 return Math.round(total*100)/100;
}

export function shipment(o:Order,box:Parcel){
 const cod=!!o.advance_rupees;
 if(o.status!=="packed" || o.source==="direct" ||
    (cod ? !o.captured_at || o.payment_status!=="pending" : o.payment_status!=="paid"))
   throw Error("Order not eligible");
 const due=cod?Number(o.total)-Number(o.advance_rupees):0;
 if(!Number.isSafeInteger(due)|| (cod && due<=0) || !Number.isInteger(box.weight) ||
    box.weight<1 || box.weight>30000 || [box.length,box.width,box.height].some(n=>!Number.isFinite(n)||n<1||n>200))
   throw Error("Check dimensions and amount");
 const items=JSON.parse(o.items_json) as {qty:number}[];
 return {pickup_location:{name:"ALPHA QUEEN B2C"},shipments:[{
   order:o.id,name:o.customer_name,phone:o.mobile,pin:o.pincode,
   add:[o.address_line1,o.address_line2,o.landmark].filter(Boolean).join(", "),
   city:o.city,state:o.state,country:"India",payment_mode:cod?"COD":"Prepaid",
   total_amount:Number(o.total),cod_amount:due,shipping_mode:"Surface",
   weight:box.weight,shipment_length:box.length,shipment_width:box.width,shipment_height:box.height,
   products_desc:"Cosmetics and personal care",quantity:items.reduce((s,i)=>s+Number(i.qty),0)
 }]};
}

export async function manifest(payload:ReturnType<typeof shipment>){
 const data=await api("/api/cmu/create.json",new URLSearchParams({format:"json",data:JSON.stringify(payload)}).toString());
 const pkg=data.packages?.[0];
 if(data.success!==true || data.packages.length!==1 || pkg?.status!=="Success" ||
    !/^\d{8,22}$/.test(String(pkg.waybill)) || (pkg.refnum && pkg.refnum!==payload.shipments[0].order))
   throw Error("Verify shipment with Delhivery");
 return String(pkg.waybill);
}
