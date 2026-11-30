import type { Metadata, Viewport } from "next";

// Sin zoom ni scroll horizontal en móvil (orden del dueño, 1-sep-2026): el
// cerrojo del eje X vive en globals.css; aquí se fija la escala. Nota: iOS
// ignora user-scalable por accesibilidad, pero esto evita el auto-zoom al
// enfocar inputs y el zoom accidental en Android.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  // Web solo oscura (COL-13): <meta name="color-scheme"> y barra del navegador
  // del color del fondo (--background de globals.css).
  colorScheme: "dark",
  themeColor: "#0a0a0a",
};
import { Poppins, Oswald } from "next/font/google";
import { CookieBanner } from "@/components/legal/cookie-banner";
import { AnalyticsScripts } from "@/components/seo/analytics";
import { CampaignLinkTracker } from "@/components/analytics/campaign-link-tracker";
import { LocaleProvider } from "@/i18n/context";
import MotionConfigProvider from "@/components/ui/motion-config-provider";
import { getServerLocale, getServerT, getDictionary } from "@/i18n/server";
import { dictionaryScopeFor, pickDictionary } from "@/i18n/scoped-dictionary";
import { ScopedNavigationGuard } from "@/i18n/scoped-navigation-guard";
import { HreflangTags } from "@/components/seo/hreflang-tags";
import { headers } from "next/headers";
import "./globals.css";

const poppins = Poppins({
  variable: "--font-poppins",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const oswald = Oswald({
  variable: "--font-oswald",
  subsets: ["latin"],
  weight: ["700"],
  display: "swap",
});

const ogLocaleMap: Record<string, string> = {
  es: "es_ES",
  en: "en_GB",
  de: "de_DE",
  fr: "fr_FR",
  it: "it_IT",
};

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const t = getServerT(locale);

  return {
    metadataBase: new URL("https://www.grupoenjoy.es"),
    verification: {
      google: "949yLzP1TpjpLfi4-yVUoI_rn19gdumwRyCgnkv6fv4",
    },
    title: {
      default: t("meta.title"),
      template: "%s | Grupo Enjoy",
    },
    description: t("meta.description"),
    keywords: t("meta.keywords").split(", "),
    // alternates (canonical + hreflang) handled by <HreflangTags /> server component
    // to avoid Next.js metadata deduplication of identical URLs in cookie-based i18n
    openGraph: {
      title: t("meta.ogTitle"),
      description: t("meta.ogDescription"),
      type: "website",
      locale: ogLocaleMap[locale] || "es_ES",
      siteName: "Grupo Enjoy",
      images: [
        {
          url: "/images/enjoy/489390658_1397879798281690_242980700226707519_n.jpg",
          alt: "Grupo Enjoy — Alcúdia, Mallorca",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: t("meta.ogTitle"),
      description: t("meta.ogDescription"),
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getServerLocale();
  const t = getServerT(locale);
  // Páginas de destino de anuncios: diccionario recortado (ver
  // src/i18n/scoped-dictionary.ts). x-base-path (ruta sin prefijo de idioma) lo
  // fija src/proxy.ts. En el resto de rutas no cambia nada: diccionario entero.
  const scope = dictionaryScopeFor((await headers()).get("x-base-path"));
  const dictionary = scope ? pickDictionary(getDictionary(locale), scope) : getDictionary(locale);

  return (
    <html lang={locale} className={`${poppins.variable} ${oswald.variable}`} style={{ scrollBehavior: "smooth" }} suppressHydrationWarning>
      <head>
        <HreflangTags />
        {/* Override Framer Motion SSR opacity:0 on hero elements for instant LCP paint.
            Removed after hydration via data-hero attribute cleanup in page.tsx */}
        <style dangerouslySetInnerHTML={{ __html: '[data-hero]{opacity:1!important;transform:none!important}' }} />
        {/* La taquilla carga el checkout desde site.fourvenues.com (y salta a
            web. al elegir entrada): conexión abierta antes de llegar al iframe.
            Estático aquí porque un preconnect() desde la página no llega al
            HTML en caliente (el skeleton raíz vacía el shell antes). */}
        <link rel="preconnect" href="https://site.fourvenues.com" />
        <link rel="dns-prefetch" href="https://web.fourvenues.com" />
        <link rel="dns-prefetch" href="https://www.googletagmanager.com" />
        {/* LLM-readable content for AI crawlers (llms.txt convention) */}
        <link rel="help" type="text/plain" href="/llms.txt" title="LLM summary" />
        <link rel="help" type="text/plain" href="/llms-full.txt" title="LLM full reference" />
      </head>
      <body className="min-h-screen bg-background text-foreground font-sans antialiased" suppressHydrationWarning>
        {/* Enlace "saltar al contenido" para usuarios de teclado/lector de pantalla */}
        <a
          href="#contenido"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[300] focus:rounded-full focus:bg-white focus:px-5 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-black"
        >
          {t("nav.skipToContent")}
        </a>
        <MotionConfigProvider>
          <LocaleProvider initialLocale={locale} dictionary={dictionary}>
            {scope && <ScopedNavigationGuard />}
            {children}
            <CookieBanner />
            <AnalyticsScripts />
            <CampaignLinkTracker />
          </LocaleProvider>
        </MotionConfigProvider>
      </body>
    </html>
  );
}
