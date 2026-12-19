"use client";

import { productCover } from "@/lib/product-cover";
import { guestCartKey, readGuestCart } from "@/lib/guest-cart";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { categories, isStorefrontCategory, productDiscountPercent, productIdFromSegment, productPath, productUnitPrice, products, type Product } from "@/lib/catalog";
import { customerLanguageEnabled, customerLocales, resolveCustomerLocale, storefrontLanguages, storefrontLocaleCookie, type CustomerLocale } from "@/lib/storefront-locale";
import { customerMessage } from "@/lib/customer-messages";
import { productCareMessages } from "@/lib/product-care-messages";
import { getStorefrontProductCopy } from "@/lib/storefront-product-copy";
import { trackMeta } from "./meta-landing-pixel";

const visibleCategories = categories.filter((item) => isStorefrontCategory(item.name));
const announcementMessages = ["Prepaid orders only", "Launch offer: QUEEN15", "Free shipping on all orders", "Secure checkout"];

function AnnouncementTicker() {
  const [paused, setPaused] = useState(false);
  return <div className="announcement aq-ticker" data-paused={paused}>
    <div className="aq-ticker-window">
      <div className="aq-ticker-track">
        {[0, 1].map((copy) => <ul key={copy} aria-hidden={copy ? true : undefined}>
          {[...announcementMessages, ...announcementMessages].map((message, index) =>
            <li key={index} aria-hidden={index >= announcementMessages.length ? true : undefined}>✦ {message}</li>)}
        </ul>)}
      </div>
    </div>
    <button type="button" aria-pressed={paused} aria-label={paused ? "Resume announcements" : "Pause announcements"} onClick={() => setPaused(!paused)}>{paused ? "▶" : "Ⅱ"}</button>
  </div>;
}

const isComboOffer = (category: string) => category.trim().toLowerCase() === "combo offers";
const isValuePack = (product: Product) =>
  /^(combo offers|gift sets)$/i.test(product.category) || product.form === "combo" ||
  /\bpack of\s+(?:[2-9]|[1-9]\d+)\b/i.test(product.size);

function ProductPrice({ product }: { product: Product }) {
  const discount = productDiscountPercent(product.oldPrice, product.price);
  const unitPrice = productUnitPrice(product.price, product.size);
  return <div className="product-price-values"><div className="product-price-current">
    {discount > 0 && <strong className="product-discount-badge">-{discount}%</strong>}
    <b>₹{product.price}</b>
    {unitPrice && <small className="product-unit-price">({unitPrice})</small>}
    </div>
    {product.oldPrice && product.oldPrice > product.price ? <del>MRP ₹{product.oldPrice}</del> : null}
  </div>;
}

type CatalogState = Awaited<ReturnType<typeof import("@/db/catalog-state").publicCatalogSnapshot>>["catalog"][number];

function HeroCover({ products, catalog, cover }: { products: Product[]; catalog: CatalogState[]; cover: (number | null)[] | null }) {
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [photoFocused, setPhotoFocused] = useState(false);
  const photos = products.flatMap((product) => (catalog.find((row) => row.productId === product.id)?.media ?? [])
    .filter((photo) => photo.type === "image").map((photo) => ({ ...photo, product })));
  const mainPhotos = products.flatMap((product) => {
    const photo = productCover(product.id) ?? photos.find((item) => item.product.id === product.id);
    return photo ? [{ ...photo, product }] : [];
  });
  const selected = cover?.map((id) => photos.find((photo) => photo.id === id)) ??
    [2, 8, 10].map((id) => mainPhotos.find((photo) => photo.product.id === id));
  const seen = new Set<number>();
  const photoSlides = [...selected, ...mainPhotos].filter((photo): photo is typeof mainPhotos[number] => {
    if (!photo || seen.has(photo.product.id)) return false;
    seen.add(photo.product.id);
    return true;
  });
  const videoSlides = products.flatMap((product) => {
    const poster = mainPhotos.find((photo) => photo.product.id === product.id)?.url;
    const state = catalog.find((row) => row.productId === product.id);
    return (state ? productPageMedia(state).media : []).filter((media) => media.type === "video")
      .map((media) => ({ ...media, product, poster }));
  });
  const slides: (typeof photoSlides[number] & { poster?: string })[] = [...photoSlides.slice(0, 2), ...videoSlides, ...photoSlides.slice(2)];
  const count = slides.length;
  const visible = Math.min(count, cover?.filter((id) => id != null).length === 1 ? 1 : 3);
  const rotating = count > visible;
  const current = slide % Math.max(count, 1);
  useEffect(() => {
    if (!rotating || paused || hovering || photoFocused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setSlide((index) => (index + 1) % count), 4200);
    return () => window.clearTimeout(timer);
  }, [count, rotating, slide, paused, hovering, photoFocused]);
  if (!count) return null;
  const active = Array.from({ length: visible }, (_, offset) => slides[(current + offset) % count]);
  const move = (offset: number) => setSlide((index) => (index + count + offset) % count);
  return <section className="hero-cover" aria-label="Alpha Queen collection cover">
    <div className="hero-cover-photos" data-photos={active.length} onMouseEnter={() => setHovering(true)} onMouseLeave={() => setHovering(false)}>
      {active.map((photo) => "poster" in photo ? <a className="hero-video-tile" key={`video-${photo.id}`}
        href={`${productPath(photo.product)}?video=${photo.id}`} aria-label={`Watch video: ${photo.product.name}`}
        onFocus={() => setPhotoFocused(true)} onBlur={() => setPhotoFocused(false)}>
        {photo.poster && <img src={photo.poster} alt="" decoding="async" />}<span>▶ Watch video</span>
      </a> : <a key={photo.product.id} href={productPath(photo.product)} aria-label={photo.product.name}
        onFocus={() => setPhotoFocused(true)} onBlur={() => setPhotoFocused(false)}>
        <img src={photo.url} alt={photo.product.name} decoding="async" />
      </a>)}
    </div>
    <style>{`.hero-cover-photos .hero-video-tile{position:relative;flex:1;min-width:0;aspect-ratio:1;max-height:410px;border-radius:clamp(8px,2vw,26px);overflow:hidden;background:#f7f5ee;box-shadow:0 12px 32px #233a2924}.hero-cover-photos .hero-video-tile:first-child{flex:1.22}.hero-cover-photos .hero-video-tile:nth-child(even){transform:translateY(15px)}.hero-video-tile span{position:absolute;bottom:8%;left:50%;transform:translateX(-50%);white-space:nowrap;border-radius:99px;background:#195b43;color:white;padding:.4em .7em;font-size:clamp(9px,1.25vw,14px)}@media(max-width:900px){.hero-cover-photos .hero-video-tile{max-height:300px}}`}</style>
    {rotating && <div className="hero-cover-controls" role="group" aria-label="Homepage product photos">
      <button type="button" aria-label="Previous homepage product" onClick={() => move(-1)}>‹</button>
      <button type="button" aria-label={paused ? "Resume homepage photos" : "Pause homepage photos"} aria-pressed={paused} onClick={() => setPaused((value) => !value)}>{paused ? "▶" : "Ⅱ"}</button>
      <button type="button" aria-label="Next homepage product" onClick={() => move(1)}>›</button>
    </div>}
  </section>;
}

function ProductVisual({ product, large = false, state }: { product: Product; large?: boolean; state?: CatalogState }) {
  const photos = state?.media.filter((media) => media.type === "image") ?? [];
  const primary = productCover(product.id);
  const images = primary ? [primary, ...photos] : photos;
  const [slide, setSlide] = useState(0);
  // Hair & Bath's first catalog photo is already the complete studio cover.
  const hasCover = product.id !== 16 && !primary && isComboOffer(product.category) && (images.length === 2 || images.length === 4);
  const cover = hasCover ? <div className={`combo-photo-cover${images.length === 2 ? " combo-photo-cover--pair" : ""}`} role="img" aria-label={`${product.name}: all ${images.length} products`}>{images.map((photo) => <span className="combo-photo-tile" key={photo.id}><img src={photo.url} alt="" /></span>)}</div> : null;
  const count = images.length + Number(hasCover);
  const active = slide % Math.max(count, 1);
  const image = images[Math.max(0, active - Number(hasCover))];
  if (image && large) return <div className={`product-gallery ${images.length > 1 ? "product-gallery--multiple" : ""}`}>
    {images.length > 1 && <div className="product-gallery-thumbnails" role="group" aria-label="Product photos">
      {(hasCover ? [null, ...images] : images).map((photo, index) => <button key={photo?.id ?? "cover"} type="button" aria-label={photo ? `Show photo ${index + 1} of ${count}` : "Show combo cover"} aria-pressed={active === index} onPointerEnter={(event) => { if (event.pointerType === "mouse") setSlide(index); }} onClick={() => setSlide(index)}>
        {photo ? <img src={photo.url} alt="" loading="lazy" /> : cover}
      </button>)}
    </div>}
    <div className="product-visual product-photo product-visual--large">
      <div className="product-gallery-zoom"
        onPointerMove={(event) => {
          if (event.pointerType !== "mouse") return;
          const frame = event.currentTarget;
          const bounds = frame.getBoundingClientRect();
          frame.style.setProperty("--zoom-x", `${(event.clientX - bounds.left) / bounds.width * 100}%`);
          frame.style.setProperty("--zoom-y", `${(event.clientY - bounds.top) / bounds.height * 100}%`);
        }}>
        {hasCover && active === 0 ? cover : <img key={image.id} src={image.url} alt={image.alt || product.name} />}
      </div>
      {images.length > 1 && <div className="product-gallery-controls">
        <button type="button" aria-label="Previous photo" onClick={() => setSlide((active + count - 1) % count)}>‹</button>
        <span aria-live="polite">{active + 1} / {count}</span>
        <button type="button" aria-label="Next photo" onClick={() => setSlide((active + 1) % count)}>›</button>
      </div>}
    </div>
  </div>;
  if (image) return <div className="product-visual product-photo">{cover ?? <img src={image.url} alt={image.alt || product.name} />}</div>;
  return (
    <div className={`product-visual photo-pending ${large ? "product-visual--large" : ""}`} style={{ "--shade": product.shade, "--accent": product.accent } as React.CSSProperties}>
      <span className="photo-monogram">AQ</span>
      <div className="photo-copy"><b>{product.category}</b><small>Original product photo will be added here</small></div>
      <span className="photo-orbit photo-orbit--one" /><span className="photo-orbit photo-orbit--two" />
    </div>
  );
}

function PromiseGallery({ products, catalog }: { products: Product[]; catalog: CatalogState[] }) {
  const images = products.flatMap((product) => {
    const photo = catalog.find((entry) => entry.productId === product.id)?.media.find((media) => media.type === "image");
    return photo ? [{ ...photo, alt: product.name }] : [];
  });
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [visible, setVisible] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const count = images.length;
  const active = slide % Math.max(1, count);

  useEffect(() => {
    if (!frame.current) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [count]);

  useEffect(() => {
    if (!visible || paused || count < 2 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setSlide((current) => (current + 1) % count), 4000);
    return () => window.clearTimeout(timer);
  }, [visible, paused, slide, count]);

  if (!count) return products[0] ? <ProductVisual product={products[0]} large /> : null;
  const image = images[active];
  const move = (offset: number) => {
    setSlide((current) => (current + count + offset) % count);
  };
  return <div className="promise-gallery" ref={frame}>
    <img key={image.id} src={image.url} alt={image.alt} />
    {count > 1 && <div className="promise-gallery-controls" role="group" aria-label="Featured product photos">
      <button type="button" aria-label="Previous featured photo" onClick={() => move(-1)}>‹</button>
      <span>{active + 1} / {count}</span>
      <button type="button" aria-label="Next featured photo" onClick={() => move(1)}>›</button>
      <button type="button" aria-label="Pause featured photo slideshow" aria-pressed={paused} onClick={() => setPaused((value) => !value)}>{paused ? "▶" : "Ⅱ"}</button>
    </div>}
  </div>;
}

const hairCareVideo = "/videos/hair-care-combo-1080x1920.mp4";
function productPageMedia(state: CatalogState): CatalogState {
  if (state.productId !== 15) return state;
  return { ...state, media: state.media.filter((media) => media.id !== 70)
    .map((media) => media.id === 71 && media.type === "video" ? { ...media, url: hairCareVideo } : media) };
}

export default function Storefront({ detail }: { detail?: { product: Product; inventory?: CatalogState; videoId?: string } }) {
  const languagePreview = customerLanguageEnabled;
  const [locale, setLocale] = useState<CustomerLocale>("en");
  useEffect(() => {
    if (!languagePreview) return;
    const saved = document.cookie.split("; ").find((part) => part.startsWith(storefrontLocaleCookie + "="))?.split("=")[1];
    const detected = resolveCustomerLocale(saved, navigator.languages.join(","));
    const update = window.requestAnimationFrame(() => setLocale(detected));
    return () => window.cancelAnimationFrame(update);
  }, [languagePreview]);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [category, setCategory] = useState("All");
  const [cart, setCart] = useState<number[]>([]);
  const [liked, setLiked] = useState<number[]>([]);
  const [bagReady, setBagReady] = useState(false);
  useEffect(() => {
    setCart(readGuestCart());
    try {
      const read = (key: string) => {
        const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
        return Array.isArray(value) ? value.filter((item): item is number => Number.isSafeInteger(item) && item > 0) : [];
      };
      setLiked(read("aq-store-wishlist"));
    } catch { /* Storage may be unavailable. */ }
    setBagReady(true);
  }, []);
  useEffect(() => {
    if (!bagReady) return;
    try {
      localStorage.setItem(guestCartKey, JSON.stringify(cart));
      localStorage.setItem("aq-store-wishlist", JSON.stringify(liked));
    } catch { /* Keep the in-page state usable. */ }
  }, [bagReady, cart, liked]);
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === guestCartKey) setCart(readGuestCart()); };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) setCart(readGuestCart()); };
    window.addEventListener("storage", sync);
    window.addEventListener("pageshow", restore);
    return () => { window.removeEventListener("storage", sync); window.removeEventListener("pageshow", restore); };
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [toast, setToast] = useState("");
  const [catalogState, setCatalogState] = useState<CatalogState[]>(() => detail?.inventory ? [productPageMedia(detail.inventory)] : []);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState("");
  const [cover, setCover] = useState<(number | null)[] | null>(null);
  const openedSharedProduct = useRef(false);
  const [storeProducts, setStoreProducts] = useState<Product[]>(() => detail ? [detail.product] : products.filter((product) => isStorefrontCategory(product.category)));
  const selected = detail?.product;
  const openProduct = (product: Product) => {
    const path = productPath(product);
    window.location.assign(path);
  };
  const [reviewFile, setReviewFile] = useState<File | null>(null);
  const [review, setReview] = useState({ orderId: "", mobile: "", customerName: "", rating: "5", title: "", text: "", mediaUrl: "" });

  const loadCatalog = useCallback(async () => {
    try {
      const response = await fetch("/api/catalog", { cache: "no-store" });
      const data = await response.json() as { products?: Product[]; catalog?: CatalogState[]; cover?: (number | null)[] | null; error?: string };
      if (!response.ok || !Array.isArray(data.products) || !Array.isArray(data.catalog)) throw new Error(data.error ?? "Inventory response is incomplete");
      setStoreProducts(data.products);
      setCatalogState(detail ? data.catalog.map(productPageMedia) : data.catalog);
      setCover(data.cover ?? null);
      setCatalogError("");
      if (!openedSharedProduct.current && !detail) {
        openedSharedProduct.current = true;
        const segment = /^\/products\/([^/]+)\/?$/.exec(window.location.pathname)?.[1];
        const id = (segment ? productIdFromSegment(segment) : null) ?? new URLSearchParams(window.location.search).get("product");
        const shared = data.products.find((product) => String(product.id) === id);
        if (shared) window.location.replace(productPath(shared) + window.location.hash);
        else if (id) setToast("This product is no longer available.");
      }
    } catch {
      setCatalogError("Live stock could not be loaded. Please retry.");
    } finally {
      setCatalogLoading(false);
    }
  }, [detail]);

  useEffect(() => {
    if (!detail) {
      const params = new URLSearchParams(window.location.search);
      if (params.has("search")) setQuery(params.get("search") ?? "");
      if (params.has("category")) setCategory(params.get("category") ?? "All");
    }
    const refresh = () => { if (document.visibilityState === "visible") void loadCatalog(); };
    void loadCatalog();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [detail, loadCatalog]);

  const searchResults = useMemo(() => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return storeProducts.filter((product) => {
      const text = [product.name, product.category, product.subtitle, product.concern, product.seoKeywords].join(" ").toLowerCase();
      return tokens.every((token) => text.includes(token));
    });
  }, [storeProducts, query]);
  const filtered = searchResults.filter((product) => !isComboOffer(product.category) && (query.trim() || category === "All" || product.category === category));
  const valuePacks = storeProducts.filter((product) => isValuePack(product) &&
    (catalogState.find((entry) => entry.productId === product.id)?.stock ?? 0) > 0);
  const storeCategories = useMemo(() => ["All", ...Array.from(new Set([...visibleCategories.map((item) => item.name), ...storeProducts.map((product) => product.category).filter(Boolean)])).filter((name) => !isComboOffer(name))], [storeProducts]);
  const categoryShortcuts = storeCategories.slice(1).map((name) =>
    visibleCategories.find((item) => item.name === name) ?? { name, icon: "✦", note: "", color: "#dce9e0" },
  );
  const featuredReviews = useMemo(() => catalogState.flatMap((state) => state.reviews.map((item) => ({ ...item, product: storeProducts.find((product) => product.id === state.productId)?.name ?? "Alpha Queen product" }))).slice(0, 3), [catalogState, storeProducts]);

  const addToCart = (product: Product) => {
    if (!bagReady || cart.length >= 100) return;
    const state = catalogState.find((item) => item.productId === product.id);
    const alreadyInCart = cart.filter((id) => id === product.id).length;
    if (!state || state.stock <= alreadyInCart) { setToast(state?.stock ? `Only ${state.stock} unit(s) available` : `${product.name} is out of stock`); setTimeout(() => setToast(""), 2200); return; }
    setCart((items) => items.length < 100 && items.filter((id) => id === product.id).length < state.stock ? [...items, product.id] : items);
    trackMeta("AddToCart", { value: product.price, currency: "INR" });
    setWishlistOpen(false);
    setCartOpen(true);
    setToast(`${product.name} added to your bag`);
    setTimeout(() => setToast(""), 2200);
  };

  const shareProduct = async (product: Product) => {
    const url = new URL(productPath(product), "https://alphaqueenofficial.com");
    url.searchParams.set("preview", "2");
    const shareText = `${product.name}\n${url.href}`;
    try {
      if (navigator.share) {
        try { await navigator.share({ title: product.name, text: product.name, url: url.href }); return; }
        catch (error) { if (error instanceof DOMException && error.name === "AbortError") return; }
      }
      await navigator.clipboard.writeText(shareText);
      setToast("Product name and link copied");
      window.setTimeout(() => setToast(""), 2500);
    } catch {
      window.prompt("Copy this product name and link", shareText);
    }
  };

  const cartProducts = cart.map((id) => storeProducts.find((item) => item.id === id)!).filter(Boolean);
  const cartLines = storeProducts.map((product) => ({ product, quantity: cart.filter((id) => id === product.id).length })).filter((line) => line.quantity > 0);
  const likedProducts = storeProducts.filter((product) => liked.includes(product.id));
  const cartTotal = cartProducts.reduce((sum, item) => sum + item.price, 0);

  const removeFromCart = (productId: number) => setCart((items) => items.filter((id) => id !== productId));
  const reduceCartQuantity = (productId: number) => setCart((items) => {
    const index = items.lastIndexOf(productId);
    return index < 0 ? items : items.filter((_, itemIndex) => itemIndex !== index);
  });

  const scrollToShop = (nextCategory = "All") => {
    if (detail) {
      const params = new URLSearchParams();
      if (query.trim()) params.set("search", query.trim());
      else if (nextCategory !== "All") params.set("category", nextCategory);
      window.location.assign("/" + (params.size ? "?" + params : "") + "#shop");
      return;
    }
    setCategory(nextCategory);
    document.getElementById("shop")?.scrollIntoView({ behavior: "smooth" });
    setMenuOpen(false);
  };

  const showSocialLinkPending = (channel: string) => {
    setToast(`${channel} official link will be connected here`);
    setTimeout(() => setToast(""), 2500);
  };

  const submitReview = async (event: FormEvent) => {
    event.preventDefault(); if (!selected) return;
    const form = new FormData(); form.set("productId", String(selected.id)); Object.entries(review).forEach(([key, value]) => form.set(key, value)); if (reviewFile) form.set("file", reviewFile);
    const response = await fetch("/api/reviews", { method: "POST", body: form });
    const data = await response.json() as { error?: string; message?: string };
    setToast(response.ok ? data.message ?? "Review submitted for approval" : data.error ?? "Unable to submit review");
    if (response.ok) { setReview({ orderId: "", mobile: "", customerName: "", rating: "5", title: "", text: "", mediaUrl: "" }); setReviewFile(null); }
    setTimeout(() => setToast(""), 3000);
  };

  const localizedSelected = selected ? getStorefrontProductCopy(locale, selected.id) : undefined;
  const localizedCare = selected ? productCareMessages(locale, selected.id) : undefined;
  return (
    <main className="storefront">
      <AnnouncementTicker />
      <header className={detail ? "header" : "header header--showcase"}>
        <button className="menu-button" aria-label="Open menu" onClick={() => setMenuOpen(!menuOpen)}>☰</button>
        <a className="logo" href="/" aria-label="Alpha Queen home">{detail ? <img src="/images/alpha-queen-logo-header.png" alt="" /> : <><img src="/favicon-round.svg" width="38" height="38" alt="" /><strong className="header-brand-name">Alpha Queen</strong></>}</a>
        <div className="store-location"><span>⌖</span><div><small>DELIVERING ACROSS</small><b>India</b></div></div>
        <form className="search-wrap" role="search" onSubmit={(event) => { event.preventDefault(); setSearchOpen(false); scrollToShop(); }} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchOpen(false); }}>
          <span>⌕</span>
          <input aria-label="Search products" value={query} onFocus={() => setSearchOpen(true)} onKeyDown={(event) => { if (event.key === "Escape") setSearchOpen(false); }} onChange={(event) => { setQuery(event.target.value); setCategory("All"); setSearchOpen(true); }} placeholder="Search Alpha Queen products, ingredients or skin concern…" />
          {query && <button type="button" aria-label="Clear search" onClick={() => setQuery("")}>×</button>}
          {searchOpen && query.trim() && <div className="search-results" aria-label="Product search results">
            {catalogLoading ? <p>Looking up products…</p> : catalogError ? <p>Products could not be loaded. Please try again.</p> : searchResults.length ? <>
              {searchResults.slice(0, 5).map((product) => <button key={product.id} type="button" onClick={() => { setSearchOpen(false); openProduct(product); }}>{product.name}</button>)}
              <button type="submit">See all results ({searchResults.length}) →</button>
            </> : <p>No products found.</p>}
          </div>}
        </form>
        <nav className={menuOpen ? "nav nav--open" : "nav"}>
          <button onClick={() => scrollToShop("All")}>All products ›</button>
          <a href={detail ? "/#launch" : "#launch"} onClick={() => setMenuOpen(false)}>Offers ›</a>
          <button onClick={() => scrollToShop("Herbal Soap")}>Bath & body</button>
          <button onClick={() => scrollToShop("Face Wash")}>Skin care</button>
          <button onClick={() => scrollToShop("Herbal Soap")}>Herbal care</button>
          <a href={detail ? "/#value-packs" : "#value-packs"} onClick={() => setMenuOpen(false)}>Value packs</a>
          <a href={detail ? "/#story" : "#story"} onClick={() => setMenuOpen(false)}>About us</a>
          <button className="mobile-menu-wishlist" type="button" onClick={() => { setMenuOpen(false); setCartOpen(false); setWishlistOpen(true); }}>Wishlist</button>
        </nav>
        <div className="header-actions">
          {languagePreview && <label className="storefront-language-picker">
            <span aria-hidden="true">🌐</span>
            <select aria-label="Choose language" value={locale} onChange={(event) => {
              const next = resolveCustomerLocale(event.target.value, undefined);
              setLocale(next);
              document.cookie = `${storefrontLocaleCookie}=${next}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
            }}>
              {customerLocales.map((code) => <option key={code} value={code} lang={code}>{storefrontLanguages[code]}</option>)}
            </select>
          </label>}
          <a className="orders-header-link" href="/your-orders">Your orders</a>
          <button className="header-wishlist" aria-label={`Wishlist with ${liked.length} items`} onClick={() => { setCartOpen(false); setWishlistOpen(true); }}><span>♡</span><small>Wishlist</small>{liked.length > 0 && <i>{liked.length}</i>}</button>
          <button className="guest-cart-trigger" aria-label={`Shopping cart with ${cart.length} items`} onClick={() => { setWishlistOpen(false); setCartOpen(true); }}><svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M5 8h14l1 13H4L5 8Zm4 1V6a3 3 0 0 1 6 0v3"/></svg><small>Cart</small>{cart.length > 0 && <i>{cart.length}</i>}</button>
        </div>
      </header>

      {selected ? <>
        <nav className="product-breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/#shop">All products</a> / <span>{selected.category}</span></nav>
{selected && (() => { const state = catalogState.find((item) => item.productId === selected.id); const inStock = Boolean(!catalogError && state && state.stock > 0); const videos = state?.media.filter((media) => media.type === "video") ?? []; const featuredVideo = videos.find((media) => String(media.id) === detail?.videoId); return <section className="product-detail"><div className="product-media-column">{featuredVideo && <video key={featuredVideo.id} controls autoPlay muted playsInline preload="metadata" src={featuredVideo.url} aria-label={`${selected.name} video`} style={{ marginBottom: "1rem", scrollMarginTop: "8rem" }} /> }<ProductVisual product={selected} state={state} large />{videos.filter((media) => media.id !== featuredVideo?.id).map((media) => <video key={media.id} controls playsInline preload="none" src={media.url} />)}</div><div className="modal-info"><span className="kicker">{selected.category}</span><h1>{selected.name}</h1>{inStock && <a className="buy-now" style={{display:"flex",minHeight:48}} href={"/checkout?items="+selected.id}>Fast Checkout · ₹{selected.price} →</a>}<div className="rating"><span>{state?.reviewCount ? "★★★★★" : "☆☆☆☆☆"}</span> {state?.reviewCount ? `${state.rating} (${state.reviewCount})` : "No approved reviews yet"}</div>{selected.description ? <p className="product-extra-copy">{selected.description}</p> : <p>A launch-preview formula featuring {selected.subtitle.toLowerCase()}, designed for {selected.concern.toLowerCase()}. Final ingredients, directions and claims will be confirmed before sale.</p>}{localizedSelected && <dl className="localized-product-notes"><dt>{locale === "hi" ? "मुख्य सामग्री / कॉम्बो में शामिल वस्तुएँ" : "प्रमुख घटक / कॉम्बोमधील वस्तू"}</dt><dd>{localizedSelected.ingredients}</dd><dt>{locale === "hi" ? "फ़ायदे" : "फायदे"}</dt><dd>{localizedSelected.benefit}</dd></dl>}{selected.directions && <div><strong>{customerMessage(locale, "howToUse", "How to use")}</strong><p className="product-extra-copy">{localizedCare?.directions ?? selected.directions}</p></div>}{selected.precautions && <div><strong>{customerMessage(locale, "precautions", "Precautions")}</strong><p className="product-extra-copy">{localizedCare?.precautions ?? selected.precautions}</p></div>}<ul><li>{selected.size} pack</li><li>Prepaid online order</li><li>{catalogError ? "Stock check unavailable" : !state ? "Checking stock" : !inStock ? "Out of stock" : state.stock <= state.lowStockThreshold ? `Only ${state.stock} remaining` : `${state.stock} available`}</li></ul><div className="modal-price"><ProductPrice product={selected} /><small>{selected.size} · Inclusive of all taxes</small></div>{inStock ? <a className="primary" style={{display:"inline-flex",alignItems:"center"}} href={"/whatsapp/cart?items="+selected.id} onClick={event=>{if(bagReady && cart.length<100){event.preventDefault();addToCart(selected);}}}>Add to cart →</a> : <button className="primary" disabled>{catalogError?"Stock unavailable":"Out of stock"}</button>}{inStock && <a className="buy-now" href={`/checkout?items=${selected.id}`}>Buy now →</a>}<button type="button" className="text-button" onClick={() => void shareProduct(selected)}>Share link</button><a className="text-button" href={`https://wa.me/919226313693?text=${encodeURIComponent("Hello Alpha Queen, I have a question about " + selected.name + ": https://alphaqueenofficial.com" + productPath(selected))}`} target="_blank" rel="noopener noreferrer">Ask on WhatsApp</a><div className="approved-reviews" id="product-reviews"><h3>Customer reviews</h3>{state?.reviews.length ? state.reviews.map((item) => <article key={item.id}><b>{"★".repeat(item.rating)}{"☆".repeat(5 - item.rating)} {item.title}</b><p>{item.text}</p><small>Verified purchase · {item.customerName}</small>{item.mediaUrl && (item.mediaType === "video" ? <video controls preload="metadata" src={item.mediaUrl} /> : <img src={item.mediaUrl} alt={`Review by ${item.customerName}`} />)}</article>) : <p>No approved customer reviews yet.</p>}</div><form className="review-form" onSubmit={submitReview}><h3>Write a verified review</h3><p>Only customers with a paid order can submit a rating.</p><div><input required placeholder="Paid order number (AQ-...)" value={review.orderId} onChange={(event) => setReview((current) => ({ ...current, orderId: event.target.value }))} /><input required inputMode="numeric" maxLength={10} placeholder="Registered mobile" value={review.mobile} onChange={(event) => setReview((current) => ({ ...current, mobile: event.target.value.replace(/\D/g, "") }))} /></div><div><input required placeholder="Your name" value={review.customerName} onChange={(event) => setReview((current) => ({ ...current, customerName: event.target.value }))} /><select value={review.rating} onChange={(event) => setReview((current) => ({ ...current, rating: event.target.value }))}>{[5,4,3,2,1].map((rating) => <option key={rating} value={rating}>{rating} stars</option>)}</select></div><input placeholder="Review title" value={review.title} onChange={(event) => setReview((current) => ({ ...current, title: event.target.value }))} /><textarea required minLength={10} placeholder="Share your experience" value={review.text} onChange={(event) => setReview((current) => ({ ...current, text: event.target.value }))} /><label className="review-file"><span>Upload review photo/video (optional, max 5 MB)</span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={(event) => setReviewFile(event.target.files?.[0] ?? null)} /></label><button>Submit rating for approval</button></form></div></section>; })()}
      </> : <>

      <nav className="showcase-products" aria-label="Shop products by photo">
        <div className="showcase-products-inner">
          {storeProducts.map((product) => {
            const photo = catalogState.find((row) => row.productId === product.id)?.media.find((media) => media.type === "image");
            if (!photo) return null;
            const short = product.name.replace(/^alpha queen\s+/i, "").split(/\s*\||\s+[–—]\s+|\s+with\s+/i)[0];
            return <a key={product.id} href={productPath(product)} title={product.name} aria-label={product.name}>
              <span className="showcase-product-ring"><img src={photo.url} alt="" decoding="async" /></span>
              <span className="showcase-product-name">{short}</span>
            </a>;
          })}
        </div>
      </nav>

      <section className="hero hero--featured">
        <div className="hero-copy">
          <div className="eyebrow"><span /> ALPHA QUEEN COSMETICS</div>
          <h1>Everyday beauty,<br /><em>made for your glow.</em></h1>
          <p>Body wash, face wash, scrubs and daily skincare made for Indian routines. Explore the launch collection in one easy marketplace.</p>
          <div className="hero-buttons">
            <button className="primary" onClick={() => scrollToShop()}>Shop launch collection <span>→</span></button>
            <a href="#launch">View launch offers</a>
          </div>
          <div className="trust-row"><span>✓ Secure prepaid checkout</span><span>◎ Pan-India delivery plan</span><span>♻ Carefully packed</span></div>
        </div>
        <HeroCover products={storeProducts} catalog={catalogState} cover={cover} />
      </section>

      <section className="store-benefit-banner" id="launch"><div><span>✦</span><p><b>Alpha Queen Launch Privileges</b><small>Discover bath, body, skin care and herbal essentials in one place.</small></p></div><button onClick={() => scrollToShop()}>Explore now</button></section>

      <section className="category-section">
        <div className="section-heading"><div><span className="kicker">SHOP BY CATEGORY</span><h2>Categories</h2></div><button onClick={() => scrollToShop()}>View all products →</button></div>
        <div className="category-grid">
          {categoryShortcuts.map((item) => {
            const illustrated = item.name === "Combo Offers" || item.name === "Gift Sets";
            const photo = illustrated ? undefined : storeProducts.filter((product) => product.category === item.name)
              .map((product) => catalogState.find((row) => row.productId === product.id)?.media.find((media) => media.type === "image"))
              .find(Boolean);
            return <button key={item.name} className="category-card" style={{ "--card": item.color } as React.CSSProperties} onClick={() => scrollToShop(item.name)}>
              <span className={`category-icon ${photo ? "category-icon--photo" : ""} ${illustrated ? "category-icon--illustrated" : ""}`} aria-hidden="true">
                {item.name === "Combo Offers" ? <svg viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="#60350f" strokeWidth="1.5" strokeLinejoin="round">
                  <path fill="#f6ba54" d="m4 13 10-6 10 6-10 6z"/><path fill="#ffd783" d="M4 13v12l10 6V19z"/><path fill="#df8640" d="m14 19 10-6v12l-10 6z"/>
                  <path fill="#83cdb0" d="m22 20 7-4 7 4-7 4z"/><path fill="#a6e3c9" d="M22 20v9l7 4v-9z"/><path fill="#4aa481" d="m29 24 7-4v9l-7 4z"/>
                  <path d="M30 6v6m-3-3h6" stroke="#b65e14" strokeLinecap="round"/>
                </svg> : item.name === "Gift Sets" ? <svg viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="#62255a" strokeWidth="1.5" strokeLinejoin="round">
                  <path fill="#c26ca4" d="M8 19h24v14H8z"/><path fill="#ecabd0" d="M6 14h28v6H6z"/><path fill="#ffdc88" d="M17 14h6v19h-6z"/>
                  <path fill="#e687ba" d="M20 14C10 15 8 6 13 6c3 0 6 4 7 8Zm0 0c10 1 12-8 7-8-3 0-6 4-7 8Z"/>
                  <path d="M34 6v5m-2.5-2.5h5" stroke="#9f4b88" strokeLinecap="round"/>
                </svg> : photo ? <img src={photo.url} alt="" width="70" height="70" loading="lazy" /> :
                  <svg viewBox="0 0 32 32" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                    {item.name === "Herbal Soap" ? <><rect x="5" y="13" width="22" height="13" rx="5"/><path d="M10 19h12M22 6v4m-2-2h4M12 5v3m-1.5-1.5h3"/></> :
                      <path d="M13 5h6v5h-6zM11 12l2-2h6l2 2v14H11zM13 18h6m-6 4h6M24 6v5m-2.5-2.5h5"/>}
                  </svg>}
              </span><div><b>{item.name}</b><small>{item.note}</small></div><i>›</i>
            </button>;
          })}
        </div>
      </section>

      <section className="shop-section" id="shop">
        <div className="section-heading"><div><span className="kicker">ALPHA QUEEN STORE</span><h2>Best Selling Products</h2></div><div className="filters">{storeCategories.map((item) => <button key={item} className={category === item ? "active" : ""} onClick={() => setCategory(item)}>{item}</button>)}</div></div>
        {catalogError && <div className="inventory-alert" role="alert"><span>{catalogError}</span><button onClick={() => { setCatalogLoading(true); void loadCatalog(); }}>Retry stock check</button></div>}
        {query && <p className="result-note">Showing {filtered.length} result{filtered.length !== 1 ? "s" : ""} for “{query}”</p>}
        <div className="product-grid">
          {filtered.map((product) => (
            <article className="product-card" key={product.id}>
              <div className="product-image">
                {product.badge && <span className="badge">{product.badge}</span>}
                <button className={`heart ${liked.includes(product.id) ? "heart--liked" : ""}`} aria-label={`Save ${product.name}`} onClick={(event) => { event.stopPropagation(); setLiked((items) => items.includes(product.id) ? items.filter((id) => id !== product.id) : [...items, product.id]); }}>♥</button>
                <a href={productPath(product)} aria-label={product.name}><ProductVisual product={product} state={catalogState.find((item) => item.productId === product.id)} /><span className="quick-view">View product</span></a>
              </div>
              {(() => { const state = catalogState.find((item) => item.productId === product.id); const stockFailed = !catalogLoading && Boolean(catalogError || !state); const inStock = Boolean(!catalogLoading && !catalogError && state && state.stock > 0); const stockText = catalogLoading ? "Checking stock…" : stockFailed ? "Stock check unavailable" : !inStock ? "Out of stock" : state && state.stock <= state.lowStockThreshold ? `Only ${state.stock} remaining` : `In stock · ${state?.stock ?? 0} available`; return <div className="product-info"><div className="rating"><span>{state?.reviewCount ? "★★★★★" : "☆☆☆☆☆"}</span> {state?.reviewCount ? `${state.rating} (${state.reviewCount})` : "No reviews yet"}</div><small>{product.category} · {product.size}</small><h3><a href={productPath(product)}>{product.name}</a></h3><p>{product.subtitle}</p><p className="concern">For {product.concern}</p><div className="price"><ProductPrice product={product} /><span>incl. taxes</span></div><em className={`stock-note ${!inStock ? "stock-note--out" : state && state.stock <= state.lowStockThreshold ? "stock-note--low" : ""}`}>{stockText}</em><button disabled={catalogLoading || (!stockFailed && !inStock)} onClick={() => { if (stockFailed) { setCatalogLoading(true); void loadCatalog(); } else addToCart(product); }}>{stockFailed ? "Retry stock" : inStock ? "Add to cart" : catalogLoading ? "Checking…" : "Out of stock"} <span>{stockFailed ? "↻" : inStock ? "＋" : "×"}</span></button>{inStock && <a className="buy-now" href={`/checkout?items=${product.id}`}>Buy now →</a>}<div className="product-card-actions"><button type="button" className="review-link" onClick={() => window.location.assign(productPath(product) + "#product-reviews")}>★ Ratings, reviews & photos</button><button type="button" className="review-link product-share" onClick={() => void shareProduct(product)}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M10 13a4 4 0 0 0 6 .5l4-4a4 4 0 0 0-6-5l-2 2"/><path d="M14 11a4 4 0 0 0-6-.5l-4 4a4 4 0 0 0 6 5l2-2"/></svg>Share link</button></div></div>; })()}
            </article>
          ))}
        </div>
        {filtered.length === 0 && <div className="empty-state"><span>○</span><h3>No products found</h3><p>Try a different search or explore our complete collection.</p><button className="primary" onClick={() => { setQuery(""); setCategory("All"); }}>See everything</button></div>}
      </section>

      <section className="shop-section value-packs" id="value-packs" aria-labelledby="value-packs-title">
        <div className="value-packs-heading"><span className="kicker">ALPHA QUEEN VALUE PICKS</span><h2 id="value-packs-title">Value Combo Packs</h2><p>Shop available bundles and multipacks.</p></div>
        {valuePacks.length > 0 ? <div className="product-grid">
          {valuePacks.map((product) => <article className="product-card" key={product.id}>
            <div className="product-image"><a href={productPath(product)} aria-label={product.name}><ProductVisual product={product} state={catalogState.find((item) => item.productId === product.id)} /></a></div>
            <div className="product-info"><small>{product.size}</small><h3><a href={productPath(product)}>{product.name}</a></h3><div className="price"><ProductPrice product={product} /></div><button type="button" onClick={() => addToCart(product)}>Add to cart <span aria-hidden="true">＋</span></button><a className="buy-now" href={`/checkout?items=${product.id}`}>Buy now →</a></div>
          </article>)}
        </div> : <p>{catalogLoading ? "Loading value packs…" : catalogError ? "Value packs could not be loaded." : "No value packs are in stock right now."}</p>}
      </section>

      <section className="promise" id="story">
        <div className="promise-art"><div className="promise-photo-frame"><PromiseGallery products={storeProducts} catalog={catalogState} /></div><span className="promise-seal">MADE WITH CARE<br />✦<br />FOR EVERY BODY</span></div>
        <div className="promise-copy"><span className="kicker">THE ALPHA QUEEN PROMISE</span><h2>Simple shopping.<br /><em>Confident beauty.</em></h2><p>One focused cosmetics destination with clear ingredients, sizes, prices and prepaid checkout. Final claims and product details will be added only after each formula is approved.</p><ul><li><span>01</span><div><b>Transparent product pages</b><small>Ingredients, usage and warnings presented clearly.</small></div></li><li><span>02</span><div><b>Secure prepaid orders</b><small>Payment confirmation and order tracking in one place.</small></div></li><li><span>03</span><div><b>Made for Indian customers</b><small>Mobile-first shopping and WhatsApp support planned.</small></div></li></ul><button className="text-button" onClick={() => scrollToShop()}>Explore products →</button></div>
      </section>

      <section className="reviews" id="help"><span className="kicker">VERIFIED CUSTOMER RATINGS</span><h2>Customer reviews & photos.</h2>{featuredReviews.length ? <div className="review-grid">{featuredReviews.map((item, index) => <blockquote key={item.id}><div>{String(index + 1).padStart(2, "0")}</div><p>{"★".repeat(item.rating)}{"☆".repeat(5 - item.rating)}<br />{item.text}</p><footer><span>✓</span><b>{item.customerName}<small>Verified purchase · {item.product}</small></b></footer>{item.mediaUrl && (item.mediaType === "video" ? <video controls preload="metadata" src={item.mediaUrl} /> : <img src={item.mediaUrl} alt={`Review by ${item.customerName}`} />)}</blockquote>)}</div> : <div className="reviews-empty"><b>No approved customer reviews yet.</b><p>Paid customers can open any product and submit a rating, photo or video. Admin approvalनंतर review इथे दिसेल.</p><button onClick={() => scrollToShop()}>Choose a product →</button></div>}</section>

      <section className="newsletter"><span>ALPHA QUEEN LAUNCH LIST</span><h2>Be first to know.</h2><p>New products, launch dates and prepaid offers in your inbox.</p><form onSubmit={(e) => { e.preventDefault(); setToast("You are on the Alpha Queen launch list"); }}><input type="email" required aria-label="Email address" placeholder="Your email address" /><button>Notify me →</button></form></section>
      </>}

      <footer><div><button className="logo logo--footer" onClick={() => { if (detail) window.location.assign("/"); else window.scrollTo({ top: 0, behavior: "smooth" }); }} aria-label="Alpha Queen home"><img src="/images/alpha-queen-logo-header.png" alt="Alpha Queen" /></button><p>Your focused online destination for everyday cosmetics.</p><b className="footer-connect-title">CONNECT WITH ALPHA QUEEN</b><div className="socials"><button type="button" onClick={() => window.open("https://www.instagram.com/alphaqueencosmetics/", "_blank", "noopener,noreferrer")}>Instagram</button><button type="button" onClick={() => window.open("https://www.facebook.com/alphaqueencosmetics/", "_blank", "noopener,noreferrer")}>Facebook</button><button type="button" onClick={() => showSocialLinkPending("YouTube")}>YouTube</button><a href="https://wa.me/919226313693" target="_blank" rel="noopener noreferrer" aria-label="Chat with Alpha Queen on WhatsApp Business at +91 92263 13693">WhatsApp Business · +91 92263 13693</a></div></div><div><b>SHOP</b><a href="/#shop">Face care</a><a href="/#shop">Gift sets</a></div><div><b>HELP</b><a href="mailto:care@alphaqueenofficial.com">Contact us</a><a href="/policies#shipping">Shipping policy</a><a href="/policies#returns">Return policy</a><a href="/policies#cancellation">Cancellation policy</a></div><div><b>ABOUT</b><a href="/#story">Our story</a><a href="/#story">Ingredients</a><a href="/#story">Why Alpha Queen</a></div><div className="footer-contact"><b>NEED HELP?</b><p>Mon–Sat, 10am–6pm IST</p><a href="mailto:care@alphaqueenofficial.com">care@alphaqueenofficial.com</a></div></footer>
      <div className="legal"><span>© 2026 Alpha Queen. Preview storefront.</span><span><a href="/policies">Terms · Shipping · Returns</a> · <a href="/privacy">Privacy Policy</a></span><span>alphaqueenofficial.com</span></div>

      {toast && <div className="toast">✓ {toast}</div>}
      {wishlistOpen && <><button className="overlay" aria-label="Close wishlist" onClick={() => setWishlistOpen(false)} /><aside className="cart-drawer wishlist-drawer"><div className="drawer-head"><div><small>YOUR WISHLIST</small><h2>Saved products ({liked.length})</h2></div><button aria-label="Close wishlist" onClick={() => setWishlistOpen(false)}>×</button></div>{likedProducts.length === 0 ? <div className="cart-empty"><span>♡</span><h3>Your wishlist is empty</h3><p>Tap the heart on any product to save it here.</p><button className="primary" onClick={() => { setWishlistOpen(false); scrollToShop(); }}>Explore products</button></div> : <div className="cart-items">{likedProducts.map((product) => <div className="cart-item" key={`wish-${product.id}`}><ProductVisual product={product} state={catalogState.find((item) => item.productId === product.id)} /><div><small>{product.category} · {product.size}</small><b>{product.name}</b><p>₹{product.price}</p><div className="wishlist-actions"><button onClick={() => addToCart(product)}>Add to cart</button><button className="remove-item" onClick={() => setLiked((items) => items.filter((id) => id !== product.id))}>Remove</button></div></div></div>)}</div>}</aside></>}
      {cartOpen && <><button className="overlay" aria-label="Close cart" onClick={() => setCartOpen(false)} /><aside className="cart-drawer" role="dialog" aria-modal="true" aria-label="Shopping cart"><div className="drawer-head"><div><small>YOUR CART</small><h2>Shopping cart ({cart.length})</h2></div><button aria-label="Close cart" onClick={() => setCartOpen(false)}>×</button></div>{cartLines.length === 0 ? <div className="cart-empty"><span>□</span><h3>Your cart is empty</h3><p>No products are available in your cart yet.</p><button className="primary" onClick={() => { setCartOpen(false); scrollToShop(); }}>Start shopping</button></div> : <><div className="cart-items">{cartLines.map(({ product, quantity }) => <div className="cart-item" key={`cart-${product.id}`}><ProductVisual product={product} state={catalogState.find((item) => item.productId === product.id)} /><div><small>{product.category} · {product.size}</small><b>{product.name}</b><p>₹{product.price} × {quantity}</p><div className="cart-line-controls"><button aria-label={`Reduce ${product.name} quantity`} onClick={() => reduceCartQuantity(product.id)}>−</button><span>{quantity}</span><button aria-label={`Increase ${product.name} quantity`} onClick={() => addToCart(product)}>+</button><button className="remove-item" onClick={() => removeFromCart(product.id)}>Remove</button></div></div></div>)}</div><div className="cart-summary"><div><span>Subtotal</span><b>₹{cartTotal}</b></div><small>Prepaid orders only. Shipping will be calculated at checkout.</small><button onClick={() => { window.location.href = `/checkout?from=cart&items=${cartProducts.map(({ id }) => id).join(",")}`; }}>Guest checkout →</button></div></>}</aside></>}
    </main>
  );
}
