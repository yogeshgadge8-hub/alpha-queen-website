import type { Metadata } from "next";
import "./globals.css";

// The storefront changes frequently while products and launch content are being prepared.
// Rendering dynamically prevents Hostinger's CDN from caching HTML that points to removed
// versioned CSS/JS assets after a new deployment.
export const dynamic = "force-dynamic";
export const revalidate = 0;

const storePreview = {
  url: "/alpha-queen-catalogue-studio.jpg",
  width: 1200,
  height: 630,
  alt: "Eight Alpha Queen products: Vitamin C Face Wash, Skin Up Serum, De Pigment Serum, moisturizer, sunscreen, Multani Mitti Soap, herbal hair oil and rice water shampoo",
};

export const metadata: Metadata = {
  metadataBase: new URL("https://alphaqueenofficial.com"),
  applicationName: "Alpha Queen Cosmetics",
  title: "Alpha Queen Cosmetics — Everyday Beauty, Made for Your Glow",
  description: "Shop Alpha Queen body wash, face wash, body scrub and everyday cosmetic essentials.",
  alternates: { canonical: "/" },
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [
      { url: "/favicon-round.svg", type: "image/svg+xml", sizes: "192x192" },
    ],
    shortcut: "/favicon-round.svg",
    apple: [{ url: "/apple-touch-icon.png", type: "image/png", sizes: "180x180" }],
  },
  openGraph: {
    title: "Alpha Queen Cosmetics",
    description: "Everyday beauty, made for your glow.",
    type: "website",
    images: [storePreview],
  },
  twitter: {
    card: "summary_large_image",
    title: "Alpha Queen Cosmetics",
    description: "Everyday beauty, made for your glow.",
    images: [storePreview],
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": "https://alphaqueenofficial.com/#organization",
        name: "Alpha Queen Cosmetics",
        url: "https://alphaqueenofficial.com/",
        logo: {
          "@type": "ImageObject",
          url: "https://alphaqueenofficial.com/favicon-512.png",
          width: 512,
          height: 512,
        },
      },
      {
        "@type": "WebSite",
        "@id": "https://alphaqueenofficial.com/#website",
        url: "https://alphaqueenofficial.com/",
        name: "Alpha Queen Cosmetics",
        publisher: { "@id": "https://alphaqueenofficial.com/#organization" },
      },
    ],
  };

  return <html lang="en"><body><script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />{children}</body></html>;
}
