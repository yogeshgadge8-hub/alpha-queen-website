import Link from "next/link";
import { WhatsAppShop } from "./shop";

export const metadata = { title: "WhatsApp Shop | Alpha Queen" };

export default function WhatsAppPage() {
  return <main style={{maxWidth:680, margin:"auto",padding:"28px 16px",color:"#332a24"}}>
    <Link href="/" style={{letterSpacing:4,fontWeight:700}}>ALPHA QUEEN</Link>
    <h1 style={{fontSize:28, margin:"20px 0 8px"}}>WhatsApp Shop</h1>
    <p>Choose your products, then enter your address and pay securely via Razorpay.</p>
    <WhatsAppShop />
  </main>;
}
