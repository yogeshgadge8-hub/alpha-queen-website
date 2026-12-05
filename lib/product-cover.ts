export function productCover(productId: number) {
  if (productId === 13 || productId === 14) {
    const dePigment = productId === 13;
    return {
      id: -productId,
      type: "image",
      url: dePigment ? "/images/de-pigment-combo-cover.jpg" : "/images/skin-up-combo-cover.jpg",
      alt: `Alpha Queen ${dePigment ? "De Pigment" : "Skin Up"} Face Serum with Moisturizing Lotion, SPF 50 Sunscreen and Vitamin C Face Wash`,
    };
  }
  return productId === 15 ? {
    id: -15,
    type: "image",
    url: "/images/hair-oil-shampoo-combo-cover.jpg",
    alt: "Alpha Queen Premium Herbal Hair Oil 110 ml and Fermented Rice Water Shampoo 300 ml",
  } : undefined;
}
