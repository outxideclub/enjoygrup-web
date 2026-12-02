"use client";

import { useState } from "react";
import Link from "next/link";
import { Mail, Phone, ArrowRight } from "lucide-react";
import { InstagramIcon } from "@/components/ui/instagram-icon";
import { GroupLogo } from "@/components/ui/logos";
import { CookieSettingsButton } from "@/components/layout/cookie-settings-button";
import { useT, useLocale } from "@/i18n";
import { localizedPath } from "@/i18n/config";
import { siteContact, telHref } from "@/lib/site";
import { EVENT_PHASE } from "@/lib/mundial/event-config";

function NewsletterForm({ linkOrigin }: { linkOrigin: string }) {
  const t = useT();
  const locale = useLocale();
  const siteHref = (path: string, loc = locale) => `${linkOrigin}${localizedPath(path, loc)}`;
  const [email, setEmail] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [status, setStatus] = useState<"idle" | "success" | "error" | "loading">("idle");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // RGPD: sin aceptación expresa de la política de privacidad no se envía.
    if (!privacyAccepted || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setStatus("error");
      return;
    }
    setStatus("loading");
    try {
      const res = await fetch("/api/newsletter", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // consent viaja al servidor: el checkbox deja de ser solo del cliente.
        body: JSON.stringify({ email, consent: privacyAccepted }),
      });
      if (!res.ok) throw new Error();
      setStatus("success");
      setEmail("");
      setPrivacyAccepted(false);
    } catch {
      setStatus("error");
    }
  };

  return (
    <div className="mt-12 flex flex-col items-center gap-3 border-t border-white/5 pt-10">
      <p className="text-sm text-muted-foreground">
        {t("footer.newsletterTagline")}
      </p>
      <form onSubmit={handleSubmit} className="flex w-full max-w-sm flex-col gap-2 sm:flex-row">
        <input
          type="email"
          value={email}
          onChange={(e) => { setEmail(e.target.value); setStatus("idle"); }}
          placeholder={t("footer.newsletterPlaceholder")}
          aria-label={t("footer.newsletterPlaceholder")}
          className="min-w-0 flex-1 rounded-full border border-white/10 bg-white/5 px-4 py-2.5 text-sm text-white placeholder:text-white/50 focus-visible:outline-hidden focus:border-white/25 focus-visible:ring-2 focus-visible:ring-white/70 transition-colors"
        />
        <button
          type="submit"
          disabled={status === "loading"}
          className="btn-magnetic flex items-center justify-center gap-1.5 rounded-full bg-white px-5 py-2.5 text-sm font-medium text-black hover:bg-white/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed sm:shrink-0"
        >
          {status === "loading" ? t("common.sending") : t("footer.newsletterSubmit")}
          {status !== "loading" && <ArrowRight size={14} />}
        </button>
      </form>
      {/* Cláusula informativa + consentimiento expreso (RGPD art. 13) */}
      <label className="flex max-w-sm cursor-pointer items-start gap-2 text-left">
        <input
          type="checkbox"
          checked={privacyAccepted}
          onChange={(e) => { setPrivacyAccepted(e.target.checked); setStatus("idle"); }}
          className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-white"
        />
        <span className="text-[11px] leading-relaxed text-white/60">
          {t("footer.newsletterPrivacy")}{" "}
          <Link href={siteHref("/legal/privacidad", locale)} className="underline underline-offset-2 hover:text-white">
            {t("footer.newsletterPrivacyLink")}
          </Link>
        </span>
      </label>
      {/* Información básica de primera capa (art. 11 LOPDGDD) */}
      <p className="max-w-sm text-left text-[10px] leading-relaxed text-white/60">
        {t("footer.newsletterInfoLayer")}
      </p>
      <div aria-live="polite" role="status">
        {status === "loading" && <p className="sr-only">{t("common.sending")}</p>}
        {status === "success" && (
          <p className="text-xs text-green-400">{t("footer.newsletterSuccess")}</p>
        )}
        {status === "error" && (
          <p className="text-xs text-red-400">
            {!privacyAccepted ? t("footer.newsletterPrivacyRequired") : t("footer.newsletterError")}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * `linkOrigin`: origen absoluto para los enlaces internos (ver Navbar).
 * `adLanding`: página destino de anuncios (p. ej. /empresas). El enlace a la
 * carta de Enjoy dice «Ver carta» en vez de «Cocktails & Shisha»: la shisha en
 * una landing de Meta es publicidad de tabaco (COPYS §3 de la campaña de
 * empresas) y puede hacer que rechacen el anuncio. El resto de páginas no cambia.
 * `adultPlate`: placa legal («+18 · Consumo responsable») que la página destino
 * de anuncios repite en el pie (paquete creativo de /empresas, §3 fila 7). Llega
 * ya traducida del servidor; sin ella, el pie de siempre.
 */
export function Footer({
  linkOrigin = "",
  adLanding = false,
  adultPlate,
}: {
  linkOrigin?: string;
  adLanding?: boolean;
  adultPlate?: string;
}) {
  const locale = useLocale();
  const t = useT();
  const siteHref = (path: string, loc = locale) => `${linkOrigin}${localizedPath(path, loc)}`;
  return (
    <footer className="border-t border-white/5 bg-black">
      <div className="mx-auto max-w-6xl px-6 py-16">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-6 lg:gap-12">
          {/* Brand */}
          <div className="col-span-2 md:col-span-1">
            <GroupLogo />
            <p className="mt-4 text-sm text-muted-foreground leading-relaxed">
              {t("footer.tagline")}
            </p>
          </div>

          {/* Enjoy */}
          <div>
            <p className="text-sm font-semibold text-enjoy uppercase tracking-wider">
              Enjoy Terrace
            </p>
            <ul className="mt-4 space-y-3">
              <li>
                <Link
                  href={siteHref("/enjoy", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.enjoyTerrace")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/enjoy#carta", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {adLanding ? t("enjoy.viewMenu") : t("footer.enjoyCocktails")}
                </Link>
              </li>
            </ul>
          </div>

          {/* Outxide */}
          <div>
            <p className="text-sm font-semibold text-outxide uppercase tracking-wider">
              Outxide Club
            </p>
            <ul className="mt-4 space-y-3">
              <li>
                <Link
                  href={siteHref("/outxide", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("common.discover")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/outxide#eventos", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("common.events")}
                </Link>
              </li>
            </ul>
          </div>

          {/* Hiru */}
          <div>
            <p className="text-sm font-semibold text-hiru uppercase tracking-wider">
              Hiru Food & Drinks
            </p>
            <ul className="mt-4 space-y-3">
              <li>
                <Link
                  href={siteHref("/hiru", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("common.discover")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/hiru#carta", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("cta.hiruFarewell")}
                </Link>
              </li>
            </ul>
          </div>

          {/* Company (títulos de columna a white/60: con /40 daban 3,65:1, PA-4) */}
          <div>
            <p className="text-sm font-semibold text-white/60 uppercase tracking-wider">
              {t("footer.company")}
            </p>
            <ul className="mt-4 space-y-3">
              {/* Enlace a la sección de competición: SOLO visible con torneo
                  activo (EVENT_PHASE != "off"). El sistema queda listo para
                  reactivarse con la palanca en futuras competiciones. */}
              {EVENT_PHASE !== "off" && (
                <li>
                  <Link
                    href={siteHref("/mundial", locale)}
                    className="link-underline text-sm font-medium text-emerald-300 hover:text-emerald-200 transition-colors"
                  >
                    {t("mundial.navLabel")}
                  </Link>
                </li>
              )}
              <li>
                <Link
                  href={siteHref("/nosotros", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.aboutUs")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/blog", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.blog")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/contacto", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.contactUs")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/faq", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.faqShort")}
                </Link>
              </li>
            </ul>
          </div>

          {/* Legal */}
          <div>
            <p className="text-sm font-semibold text-white/60 uppercase tracking-wider">
              {t("footer.legal")}
            </p>
            <ul className="mt-4 space-y-3">
              <li>
                <Link
                  href={siteHref("/legal/aviso-legal", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.avisoLegal")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/legal/privacidad", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.privacy")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/legal/cookies", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.cookies")}
                </Link>
              </li>
              <li>
                <Link
                  href={siteHref("/legal/condiciones-venta", locale)}
                  className="link-underline text-sm text-muted-foreground hover:text-white transition-colors"
                >
                  {t("footer.salesConditions")}
                </Link>
              </li>
              <li>
                <CookieSettingsButton />
              </li>
            </ul>
          </div>
        </div>

        <NewsletterForm linkOrigin={linkOrigin} />

        {adultPlate && (
          <p
            data-testid="footer-adult-plate"
            className="mt-12 inline-block rounded-md bg-[#1e1f1f] px-3 py-1.5 text-sm font-semibold leading-tight text-[#f8f8f8]"
          >
            {adultPlate}
          </p>
        )}

        <div className="mt-16 flex flex-col items-center justify-between gap-4 border-t border-white/5 pt-8 md:flex-row">
          <div className="flex flex-col sm:flex-row items-center gap-2 sm:gap-4">
            <p className="text-xs text-muted-foreground">
              &copy; {new Date().getFullYear()} Grupo Enjoy · Alcúdia, Mallorca.
            </p>
            <span className="hidden sm:inline text-xs text-white/10">|</span>
            <a
              href={`mailto:${siteContact.general.privacyEmail}`}
              className="text-xs text-muted-foreground hover:text-white transition-colors"
            >
              {siteContact.general.privacyEmail}
            </a>
          </div>
          <div className="flex items-center gap-5">
            <a
              href={siteContact.venues.enjoy.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-magnetic flex items-center gap-1.5 text-muted-foreground hover:text-enjoy transition-colors"
              aria-label="Instagram Enjoy"
            >
              <InstagramIcon />
              <span className="text-xs">Enjoy</span>
            </a>
            <a
              href={siteContact.venues.outxide.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-magnetic flex items-center gap-1.5 text-muted-foreground hover:text-outxide transition-colors"
              aria-label="Instagram Outxide"
            >
              <InstagramIcon />
              <span className="text-xs">Outxide</span>
            </a>
            <a
              href={siteContact.venues.hiru.instagram}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-magnetic flex items-center gap-1.5 text-muted-foreground hover:text-hiru transition-colors"
              aria-label="Instagram Hiru"
            >
              <InstagramIcon />
              <span className="text-xs">Hiru</span>
            </a>
            <a
              href={`mailto:${siteContact.general.email}`}
              className="btn-magnetic text-muted-foreground hover:text-white transition-colors"
              aria-label={t("footer.email")}
            >
              <Mail size={18} />
            </a>
            <a
              href={telHref(siteContact.general.phone)}
              className="btn-magnetic text-muted-foreground hover:text-white transition-colors"
              aria-label="Teléfono"
            >
              <Phone size={18} />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
