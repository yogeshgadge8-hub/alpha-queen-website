export function whatsAppOrderHelp(orderId: string) {
  return `https://wa.me/919226313693?text=${encodeURIComponent(`Hello Alpha Queen, could you share the status of order ${orderId}?`)}`;
}
