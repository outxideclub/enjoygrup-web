"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { cn } from "@/lib/utils";
import { GroupLogo } from "@/components/ui/logos";
import { LanguageSelector } from "@/components/layout/language-selector";
import { siteContact, telHref } from "@/lib/site";
import { eventCheckoutUrl } from "@/lib/events";
import { useT, useLocale } from "@/i18n";
import { localeFromPath, localizedPath } from "@/i18n/config";

// Destino de reserva según el local en pantalla; en el resto (home, blog…),
// llamada al fijo del grupo. El CTA persistente vive en la barra desde el
// primer scroll. `external` controla el target: los tel: no abren pestaña.
function reserveTarget(basePath: string, locale: string) {
  if (basePath.startsWith("/outxide")) {
    // Entradas SIEMPRE por la taquilla del subdominio (regla del dueño,
    // 1-sep-2026), y el botón dice "Entradas", no "Reservar".
    return {
      href: eventCheckoutUrl(undefined, locale),
      accent: "text-black bg-outxide hover:bg-outxide/90",
      external: false,
      labelKey: "cta.navTickets" as const,
    };
  }
  if (basePath === "/empresas" || basePath.startsWith("/empresas/")) {
    // Destino de los anuncios de empresas (revisión F12, 20-oct-2026): el CTA
    // de la barra lleva al formulario de presupuesto de la propia página, no
    // a una llamada que no queda registrada como solicitud de la campaña. Rosa
    // con letra NEGRA, como los botones de la página (el blanco sobre rosa no
    // llegaba a 4,5:1).
    return {
      href: "#solicitud",
      accent: "text-black bg-enjoy hover:bg-enjoy/90",
      external: false,
      labelKey: "empresas.navCta" as const,
    };
  }
  return {
    href: telHref(siteContact.general.phone),
    accent: "text-white bg-enjoy hover:bg-enjoy/90",
    external: false,
    labelKey: "cta.navReserve" as const,
  };
}

const navItems = [
  { name: "Enjoy Terrace", href: "/enjoy", ariaKey: "nav.goToEnjoy", activeClass: "text-enjoy border-enjoy" },
  { name: "Outxide Club", href: "/outxide", ariaKey: "nav.goToOutxide", activeClass: "text-outxide border-outxide" },
  { name: "Hiru", href: "/hiru", ariaKey: "nav.goToHiru", activeClass: "text-hiru border-hiru" },
];

const secondaryItems = [
  { labelKey: "agenda.title", href: "/agenda" },
  { labelKey: "footer.blog", href: "/blog" },
  { labelKey: "footer.aboutUs", href: "/nosotros" },
  { labelKey: "footer.contactUs", href: "/contacto" },
];

type NavbarProps = {
  /**
   * Origen absoluto para los enlaces internos. La taquilla del subdominio pasa
   * https://www.grupoenjoy.es: navegación directa a la web canónica, sin
   * prefetch contra entradas.grupoenjoy.es (cada prefetch relativo acababa en
   * una redirección 307 que la CSP bloqueaba — tráfico perdido en móvil).
   */
  linkOrigin?: string;
  /** Taquilla: el CTA de la barra dice "Entradas" ya en el HTML del servidor. */
  ticketsMode?: boolean;
};

export function Navbar({ linkOrigin = "", ticketsMode = false }: NavbarProps) {
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [scrolled, setScrolled] = React.useState(false);
  const pathname = usePathname();
  const t = useT();
  const locale = useLocale();
  // Ruta sin prefijo de idioma para comparar activo y para prefijar los enlaces.
  const { basePath } = localeFromPath(pathname ?? "/");

  // En entradas.grupoenjoy.es el navegador ve la ruta "/" (el rewrite es
  // interno). La taquilla lo resuelve desde el SERVIDOR: `ticketsMode` (CTA
  // "Entradas", no "Reservar" + teléfono) y `linkOrigin` (logo y enlaces a la
  // web canónica: en el subdominio "/" vuelve a servir la taquilla). Antes se
  // detectaba el host tras hidratar: un render de más y enlaces relativos
  // (prefetch → 307 → bloqueo CSP) durante la carga.
  const siteHref = (path: string, loc = locale) => `${linkOrigin}${localizedPath(path, loc)}`;
  const homeHref = siteHref("/");
  const reserve = reserveTarget(ticketsMode ? "/outxide" : basePath, locale);

  React.useEffect(() => {
    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        requestAnimationFrame(() => {
          setScrolled(window.scrollY > 50);
          ticking = false;
        });
        ticking = true;
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Accesibilidad del menú móvil: Escape lo cierra y devuelve el foco al botón,
  // y se bloquea el scroll del fondo mientras el overlay está abierto.
  React.useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        document.getElementById("nav-menu-toggle")?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  return (
    // Arriba la cabecera va sobre el vídeo del hero, que cambia de color: anillo
    // de dos tonos, blanco con un halo oscuro debajo, que se ve sobre cualquier
    // fotograma (A11Y-35). El rosa de la marca bajaba de 3:1 sobre el rosa de Enjoy.
    <header className="fixed top-0 left-0 right-0 z-50 [&_:focus-visible]:outline-white [&_:focus-visible]:shadow-[0_0_0_4px_rgb(10_10_10/0.9)]">
      <nav
        className={cn(
          "mx-auto mt-3 max-w-6xl px-6 transition-all duration-500",
          scrolled
            ? "max-w-5xl rounded-2xl border border-white/5 bg-black/60 backdrop-blur-xl px-5"
            : "bg-transparent"
        )}
      >
        <div className="flex items-center justify-between py-4">
          <Link
            href={homeHref}
            className="flex items-center gap-2"
            aria-label="Grupo Enjoy - Home"
          >
            <GroupLogo />
          </Link>

          {/* Desktop nav */}
          <div className={cn("hidden xl:flex items-center", scrolled ? "gap-4" : "gap-6 2xl:gap-8")}>
            {navItems.map((item) => {
              const isActive = basePath === item.href || basePath.startsWith(item.href + "/");
              return (
                <Link
                  key={item.name}
                  href={siteHref(item.href)}
                  className={cn(
                    "whitespace-nowrap text-sm pb-1 border-b-2 transition-colors duration-300",
                    isActive
                      ? item.activeClass
                      : "link-underline text-muted-foreground border-transparent hover:text-white"
                  )}
                  aria-label={t(item.ariaKey)}
                  aria-current={isActive ? "page" : undefined}
                >
                  {item.name}
                </Link>
              );
            })}
            <span className="h-3 w-px bg-white/20" aria-hidden="true" />
            {secondaryItems.map((item) => {
              const isActive = basePath === item.href || basePath.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={siteHref(item.href)}
                  className={cn(
                    "whitespace-nowrap text-xs transition-colors duration-300",
                    isActive
                      ? "text-white"
                      : "text-muted-foreground hover:text-white"
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  {t(item.labelKey)}
                </Link>
              );
            })}
            <LanguageSelector />
            <a
              href={reserve.href}
              {...(reserve.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className={cn(
                "rounded-full px-5 py-2 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
                reserve.accent,
              )}
            >
              {t(reserve.labelKey)}
            </a>
          </div>

          {/* Mobile toggle */}
          <div className="xl:hidden flex items-center gap-2">
            <a
              href={reserve.href}
              {...(reserve.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className={cn(
                "inline-flex min-h-[44px] items-center rounded-full px-4 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
                reserve.accent,
              )}
            >
              {t(reserve.labelKey)}
            </a>
            <LanguageSelector />
            <button
              id="nav-menu-toggle"
              onClick={() => setMenuOpen(!menuOpen)}
              className="relative z-50 flex h-11 w-11 items-center justify-center text-white"
              aria-label={menuOpen ? t("nav.closeMenu") : t("nav.openMenu")}
              aria-expanded={menuOpen}
              aria-controls="nav-mobile-menu"
            >
              {menuOpen ? <X size={24} aria-hidden /> : <Menu size={24} aria-hidden />}
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile menu */}
      <AnimatePresence>
        {menuOpen && (
          <motion.div
            id="nav-mobile-menu"
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.3 }}
            className="fixed inset-0 z-40 bg-black/95 backdrop-blur-xl flex flex-col items-center justify-center gap-8"
          >
            {navItems.map((item, i) => {
              const isActive = basePath === item.href || basePath.startsWith(item.href + "/");
              return (
                <motion.div
                  key={item.name}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.1 }}
                >
                  <Link
                    href={siteHref(item.href)}
                    onClick={() => setMenuOpen(false)}
                    className={cn(
                      "text-3xl font-display font-bold transition-colors",
                      isActive ? item.activeClass : "text-white hover:text-primary"
                    )}
                    aria-current={isActive ? "page" : undefined}
                  >
                    {item.name}
                  </Link>
                </motion.div>
              );
            })}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: navItems.length * 0.1 }}
              className="w-12 border-t border-white/10"
              aria-hidden="true"
            />
            {secondaryItems.map((item, i) => {
              const isActive = basePath === item.href || basePath.startsWith(item.href + "/");
              return (
                <motion.div
                  key={item.href}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: (navItems.length + 1 + i) * 0.1 }}
                >
                  <Link
                    href={siteHref(item.href)}
                    onClick={() => setMenuOpen(false)}
                    className={cn(
                      "text-xl transition-colors",
                      isActive
                        ? "text-white"
                        : "text-muted-foreground hover:text-white"
                    )}
                    aria-current={isActive ? "page" : undefined}
                  >
                    {t(item.labelKey)}
                  </Link>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
