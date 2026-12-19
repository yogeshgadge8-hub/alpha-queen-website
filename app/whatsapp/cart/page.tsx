import { publicCatalogSnapshot } from "@/db/catalog-state";
import { productCover } from "@/lib/product-cover";
import { productPath } from "@/lib/catalog";
import { parseCart } from "@/lib/whatsapp-cart";

export const dynamic = "force-dynamic";
export const metadata = { title: "Your cart | Alpha Queen", robots: {index:false} };
const cart = (ids:number[]) => "/whatsapp/cart?items="+ids.join(",");
const control = {display:"inline-block",padding:"10px 14px",border:"1px solid #bcab97",borderRadius:6,marginRight:6};

export default async function CatalogCart({searchParams}:{searchParams:Promise<{items?:string}>}) {
  const {items} = await searchParams;
  const ids = typeof items==="string" && items.length<=260 ? parseCart("BUY "+items)??[] : [];
  const {products,catalog} = await publicCatalogSnapshot();
  const rows = products.filter(p=>p.price>0).map(p=>{
    const row = catalog.find(c=>c.productId===p.id);
    const photo = productCover(p.id)?.url ?? row?.media.find(m=>m.type==="image")?.url;
    return {...p,photo,qty:ids.filter(id=>id===p.id).length,stock:row?.stock??0};
  });
  const selected = rows.filter(p=>p.qty);
  const valid = ids.length>0 && selected.reduce((n,p)=>n+p.qty,0)===ids.length && selected.every(p=>p.qty<=p.stock);
  const total = selected.reduce((n,p)=>n+p.qty*p.price,0);
  return <main style={{maxWidth:620,margin:"auto",padding:"24px 16px",color:"#30261d",lineHeight:1.45}}>
    <strong style={{letterSpacing:4}}>ALPHA QUEEN</strong>
    <h1 style={{fontSize:26,margin:"15px 0"}}>Your cart · {ids.length}</h1>
    {selected.map(p=><article key={p.id} style={{paddingBlock:12,borderTop:"1px solid #ded4c8"}}>
      <div style={{display:"flex",gap:14,alignItems:"center"}}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {p.photo&&<img src={p.photo} alt="" width={100} height={120} style={{objectFit:"contain"}}/>}
        <div><h2 style={{fontSize:16}}>{p.name}</h2><p>{p.size} · ₹{p.price} × {p.qty}</p>
        <a style={{textDecoration:"underline"}} href={productPath(p)}>Product details</a></div>
      </div>
      <div style={{marginTop:10}}>
        <a style={control} aria-label={"Reduce "+p.name} href={cart(ids.filter((_,i)=>i!==ids.indexOf(p.id)))}>−</a>
        <b style={{paddingRight:8}}>{p.qty}</b>
        {ids.length<25&&p.stock>p.qty&&<a style={control} aria-label={"Increase "+p.name} href={cart([...ids,p.id])}>+</a>}
        <a style={control} href={cart(ids.filter(id=>id!==p.id))}>Remove</a>
        {p.qty>p.stock&&<p>Only {p.stock} available.</p>}
      </div>
    </article>)}
    {valid ? <>
      <a href={"/whatsapp/buy?items="+ids.join(",")} style={{display:"block",textAlign:"center",background:"#14533f",color:"white",padding:16,borderRadius:8,fontWeight:700}}>Buy now · Fast Checkout · ₹{total} →</a>
      <p style={{marginTop:8}}>Next: enter your address, review the return policy and pay via Razorpay.</p>
    </> : <p>{items?"Please review unavailable items before checkout.":"Choose a product below."} <a href={cart([])}>Start fresh</a></p>}
    <h2 style={{marginTop:24}}>Add more products</h2>
    {ids.length>=25&&<p>25 items maximum per cart.</p>}
    {rows.filter(p=>p.stock>p.qty&&ids.length<25).map(p=><div key={p.id} style={{display:"flex",alignItems:"center",gap:14,borderTop:"1px solid #ded4c8",paddingBlock:14}}>
      <span style={{flex:1,fontSize:14}}>{p.name} · ₹{p.price}</span>
      <a style={control} href={cart([...ids,p.id])}>+ Add</a>
    </div>)}
  </main>;
}
