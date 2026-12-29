import { createHmac } from "node:crypto";
import { POST as placeOrder } from "../../api/orders/route";
import { storedCheckout } from "@/db/orders";
import { razorpayConfig, validSignature } from "@/lib/razorpay";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control":"private, no-store", "Referrer-Policy":"no-referrer",
  "Content-Type":"text/html; charset=utf-8","X-Frame-Options":"DENY" };
const idPattern = /^AQ-(?:\d{6}-[A-F0-9]{12}|(?:WA|IG)-[A-F0-9]{24})$/;
const signText = (id:string,expires:number)=>"secure-checkout:"+id+":"+expires;
function screen(body:string,status=200) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
  <title>Alpha Queen · Secure payment</title><style>body{margin:3rem auto;padding:1.3rem;max-width:460px;font:16px/1.55 system-ui;background:#faf7f2;color:#332921}button{background:#18543b;color:white;border:0;border-radius:8px;width:100%;font-size:18px;padding:16px}button:disabled{opacity:.6}a{color:#18543b}</style></head>
  <body><b>ALPHA QUEEN</b><h1>Secure payment</h1>${body}<p><a href="/your-orders">Check orders</a></p></body></html>`,{status,headers});
}
const unavailable = () => screen("<p>Payment unavailable. Please check your orders before retrying.</p>",400);

export async function POST(req:Request) {
  const cfg=razorpayConfig();
  const origin=req.headers.get("origin");
  if(!cfg || !origin || (origin!=="https://alphaqueenofficial.com" && origin!=="https://www.alphaqueenofficial.com" &&
      !(process.env.NODE_ENV==="development" && origin===new URL(req.url).origin))) return unavailable();
  const form=await req.formData();
  const ids=String(form.get("items")??"");
  if(form.get("consent")!=="yes" || !/^[1-9]\d{0,9}(,[1-9]\d{0,9}){0,99}$/.test(ids)) return unavailable();
  const fields=Object.fromEntries(["mobile","customerEmail","customerName","addressLine1","addressLine2","landmark","pincode","city","state"].map(k=>[k,String(form.get(k)??"")]));
  const result=await placeOrder(new Request(req.url,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({...fields,cod:form.get("cod")==="yes",codConsent:form.get("codConsent")==="yes",source:"website",expectedTotal:Number(form.get("total")),
      offerCode:form.get("offerCode")??undefined,whatsappCart:form.get("wa")??undefined,items:ids.split(",").map(id=>({id,name:"Product",qty:1}))})}));
  const data=await result.json();
  if(!result.ok) return screen("<p>Could not start payment. Go back and check your details, stock and cart link before trying again.</p>",400);
  const id=data.order?.id;
  if(typeof id!=="string" || !idPattern.test(id)) return unavailable();
  const expires=Date.now()+30*60*1000;
  const sig=createHmac("sha256",cfg.keySecret).update(signText(id,expires)).digest("hex");
  const redirect=new Response(null,{status:303,headers:{...headers,Location:"/checkout/secure?id="+id+"&expires="+expires+"&sig="+sig}});
  const cookie=result.headers.get("set-cookie");
  if(cookie) redirect.headers.set("set-cookie",cookie);
  return redirect;
}

export async function GET(req:Request) {
  const p=new URL(req.url).searchParams;
  const id=p.get("id")??"", expires=Number(p.get("expires")), cfg=razorpayConfig();
  if(!cfg || !idPattern.test(id) || !Number.isSafeInteger(expires) || expires<=Date.now() ||
      !validSignature(signText(id,expires),p.get("sig"),cfg.keySecret)) return unavailable();
  const order=await storedCheckout(id);
  if(!order || order.status==="cancelled") return unavailable();
  if(order.captured_at)return screen("<p>Advance received. Do not pay again. Check your order for the balance.</p>");
  if(order.payment_status==="paid") return screen("<p>Payment received. Do not pay again.</p>");
  const amount=Number(order.advance_rupees ?? order.total)*100;
  if(!Number.isSafeInteger(amount)||amount<100||!/^order_[a-zA-Z0-9]+$/.test(order.gateway_order_id))return unavailable();
  return screen(`<p>Order ${id}</p><h2>₹${amount/100}</h2>
    <button disabled id="pay">Pay with Razorpay</button>
    <p id="status" role="status">If payment does not open, open this page in Chrome or Safari.</p>
    <a href="" id="retry">Reload payment page</a>
    <script>
    const btn=document.getElementById("pay"), msg=document.getElementById("status");
    let verifying=false;
    function ready(){
      if(typeof window.Razorpay!=="function")return;
      btn.disabled=false; msg.textContent="Tap Pay to choose a payment method.";
      btn.onclick=function(){
        btn.disabled=true;
        try {
          new window.Razorpay({key:"${cfg.keyId}",order_id:"${order.gateway_order_id}",amount:${amount},currency:"INR",name:"Alpha Queen Cosmetics",
            modal:{ondismiss:function(){if(!verifying)btn.disabled=false}},
            handler:async function(payment){
              verifying=true;btn.disabled=true;document.getElementById("retry").hidden=true;
              msg.textContent="Checking payment. Do not pay again.";
              try {
                const result=await fetch("/api/payments/razorpay",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payment)});
                const data=await result.json();
                if(result.status===200 && data.id==="${id}"){
                  msg.textContent=data.needsStockReview?"Payment received. Order under review.":"Payment received.";
                  return;
                }
              }catch{}
              msg.textContent="Confirmation pending. Check your orders. Do not pay again.";
            }
          }).open();
        }catch{msg.textContent="Open this payment page in Chrome or Safari.";}
      };
    }
    </script><script async src="https://checkout.razorpay.com/v1/checkout.js" onload="ready()"></script>`);
}
