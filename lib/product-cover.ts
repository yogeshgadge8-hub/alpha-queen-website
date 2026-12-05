export function productCover(productId: number) {
  return productId === 15 ? {
    id: -15,
    type: "image",
    url: "/images/hair-oil-shampoo-combo-cover.jpg",
    alt: "Alpha Queen Premium Herbal Hair Oil 110 ml and Fermented Rice Water Shampoo 300 ml",
  } : undefined;
}
