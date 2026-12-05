export const storefrontLanguages = {
  en: "English",
  hi: "हिन्दी",
  mr: "मराठी",
  gu: "ગુજરાતી",
  bn: "বাংলা",
  ta: "தமிழ்",
  te: "తెలుగు",
  kn: "ಕನ್ನಡ",
  ml: "മലയാളം",
  pa: "ਪੰਜਾਬੀ",
  or: "ଓଡ଼ିଆ",
  as: "অসমীয়া",
  ur: "اردو",
} as const;

export type StorefrontLocale = keyof typeof storefrontLanguages;
export const storefrontLocaleCookie = "aq_storefront_locale";
export const customerLocales = ["en", "mr", "hi"] as const;
export type CustomerLocale = typeof customerLocales[number];

export function storefrontTextDirection(locale: StorefrontLocale): "ltr" | "rtl" {
  return locale === "ur" ? "rtl" : "ltr";
}

function supported(tag: string): StorefrontLocale | undefined {
  const primary = tag.trim().toLowerCase().split(/[-_]/, 1)[0];
  return Object.hasOwn(storefrontLanguages, primary)
    ? primary as StorefrontLocale
    : undefined;
}

// An explicit customer choice takes precedence over browser preferences.
export function resolveStorefrontLocale(
  savedChoice: string | undefined,
  acceptLanguage: string | undefined,
): StorefrontLocale {
  const saved = savedChoice && supported(savedChoice);
  if (saved) return saved;

  const preferred = (acceptLanguage ?? "").split(",").map((entry) => {
    const [tag, ...params] = entry.split(";");
    const quality = params.find((parameter) => /^\s*q=/i.test(parameter));
    return { locale: supported(tag), quality: quality ? Number(quality.split("=")[1]) : 1 };
  }).filter(({ quality }) => quality > 0 && quality <= 1)
    .sort((a, b) => b.quality - a.quality);

  return preferred.find(({ locale }) => locale)?.locale ?? "en";
}

export function resolveCustomerLocale(saved: string | undefined, accepted: string | undefined): CustomerLocale {
  const allowed = (tag: string) => customerLocales.some((locale) => locale === supported(tag));
  const preferences = accepted?.split(",").filter((item) => allowed(item.split(";")[0])).join(",");
  return resolveStorefrontLocale(saved && allowed(saved) ? saved : undefined, preferences) as CustomerLocale;
}

export const customerLanguageEnabled = process.env.NEXT_PUBLIC_STOREFRONT_LANGUAGE_PREVIEW !== "0";
