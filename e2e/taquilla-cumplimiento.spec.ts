import { test, expect, type APIRequestContext, type Page } from "@playwright/test";
import type { FVBookingZone, FVEvent, FVTicketRate } from "../src/lib/fourvenues/types";
import { SALE_OPEN_GRACE_MS, isTicketRateBuyableNow, pendingSaleOpening, saleOpensAt } from "../src/lib/checkout/validation";
import { ageNotice, fill, withoutLollipop } from "../src/app/taquilla/native/format";
import { formatEventDate, formatEventTime } from "../src/lib/events";
import { es } from "../src/i18n/dictionaries/es";

// Cumplimiento de la taquilla para el tráfico de anuncios (plan B de Meta,
// LANDING-WEB.md §11 n.º 3 y n.º 4), contra el doble de Fourvenues:
//   1. «+18 · Consumo responsable» visible en la cabecera del evento (y en la
//      lista de eventos), también a 375 px y con el banner de cookies abierto.
//   2. Una tarifa con «Inicio de la venta» programado (valid_from futuro, con o
//      sin current_price) se pinta «A la venta el {día} a las {hora}», nunca
//      «Agotado» (dato de disponibilidad falso, regla del dueño), y no se puede
//      elegir ni comprar (la ruta responde 409 aunque Fourvenues ya publique el
//      precio); las demás tarifas siguen comprables.
//   3. Red de seguridad acordada con META ADS: los nombres de tarifa y su
//      «Incluye» se pintan sin el emoji 🍭 (tarjeta, etiquetas accesibles,
//      resumen y payload del HTML), sin reescribir «copa» ni «chupito».
//   4. Nada de tabaco: ni «shisha» ni «cachimba» en lo que pinta la taquilla
//      (el pie va con `adLanding`, como en /empresas).
//   5. Escalera de tramos y cierres (decisión de Sergi del 30-nov-2026, punto
//      35): el tramo anterior de una tarifa con «Mostrar todos los tramos» se
//      ve tachado y con «No disponible»; zonas VIP llenas y listas cerradas
//      dicen «No disponible». Nunca «Agotado».
//
// Este fichero NO reinicia el mock (POST /__test/reset): checkout-native.spec.ts
// lo reinicia en cada test y los ficheros corren en paralelo; aquí solo se leen
// datos fijos y se filtra el registro por la tarifa propia.

const MOCK = `http://localhost:${process.env.FV_MOCK_PORT ?? "3999"}`;
const EVENT_CODE = "AA6X";
const CONSENT_KEY = "ge_cookie_consent";
const CONSENT_VERSION = "2";
const LOLLIPOP = "\u{1F36D}";
const TOBACCO = /\bshisha\b|\bcachimbas?\b/i;

// Navegador en español: el middleware negocia el idioma por Accept-Language
// (ver checkout-native.spec.ts). El caso en inglés navega a /en/... a propósito.
test.use({ locale: "es-ES" });

interface Fixtures {
  event: FVEvent;
  ref: string;
  rates: FVTicketRate[];
  /** Tarifa del mock con valid_from futuro y sin current_price. */
  upcoming: FVTicketRate;
  /** Tarifa del mock con valid_from futuro pero con current_price ya publicado. */
  upcomingPriced: FVTicketRate;
}

/** «Inicio de la venta» aún no alcanzado (reloj de este proceso, como el del servidor). */
const notOpenYet = (r: FVTicketRate) => Date.parse(r.valid_from) > Date.now();

function unwrap<T>(json: unknown): T[] {
  if (Array.isArray(json)) return json as T[];
  return ((json as { data?: T[] } | null)?.data ?? []) as T[];
}

async function loadFixtures(request: APIRequestContext): Promise<Fixtures> {
  const day = 24 * 60 * 60 * 1000;
  const start = new Date().toISOString().slice(0, 10);
  const end = new Date(Date.now() + 180 * day).toISOString().slice(0, 10);
  const events = unwrap<FVEvent>(await (await request.get(`${MOCK}/events?start_date=${start}&end_date=${end}`)).json());
  const event = events.find((e) => e.code === EVENT_CODE);
  if (!event) throw new Error(`el mock no devuelve el evento ${EVENT_CODE}`);
  const rates = unwrap<FVTicketRate>(
    await (await request.get(`${MOCK}/ticket-rates?event_id=${encodeURIComponent(event._id)}`)).json(),
  );
  const upcoming = rates.find((r) => !r.current_price && notOpenYet(r));
  if (!upcoming) throw new Error("el mock no tiene la tarifa con inicio de venta futuro");
  const upcomingPriced = rates.find((r) => r.current_price && notOpenYet(r));
  if (!upcomingPriced) throw new Error("el mock no tiene la tarifa con inicio de venta futuro y precio publicado");
  return { event, ref: `${event.slug}-${event.code}`, rates, upcoming, upcomingPriced };
}

let fx: Fixtures;

test.beforeAll(async ({ playwright }) => {
  const api = await playwright.request.newContext();
  try {
    fx = await loadFixtures(api);
  } finally {
    await api.dispose();
  }
});

/** Consentimiento de cookies ya dado: el banner no tapa la barra fija. */
async function seedCookieConsent(page: Page): Promise<void> {
  await page.addInitScript(
    ([key, version]) => {
      try {
        localStorage.setItem(
          key,
          JSON.stringify({
            consent: { necessary: true, analytics: false, marketing: false },
            version,
            timestamp: new Date().toISOString(),
          }),
        );
      } catch {
        /* sin storage: saldrá el banner, no bloquea */
      }
    },
    [CONSENT_KEY, CONSENT_VERSION],
  );
}

/**
 * IP propia por test (X-Forwarded-For): las rutas /api/checkout/* limitan por
 * IP y así no se comparte el cubo con otros ficheros. Determinista.
 */
function clientIp(): string {
  const info = test.info();
  let h = 11;
  for (const ch of `cumplimiento:${info.testId}:${info.retry}:${info.repeatEachIndex}`) {
    h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  }
  return `10.${(h >>> 16) & 255}.${(h >>> 8) & 255}.${h & 255}`;
}

/** El punto central del elemento lo recibe él (no lo tapa el banner ni otra capa). */
async function expectOnTop(page: Page, testId: string, within: string): Promise<void> {
  const onTop = await page.evaluate(
    ([id, root]) => {
      const el = document.querySelector(`[data-testid="${root}"] [data-testid="${id}"]`);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit !== null && (hit === el || el.contains(hit));
    },
    [testId, within],
  );
  expect(onTop, `${testId} debe verse sin nada encima`).toBe(true);
}

/** Texto esperado de «A la venta el …» con el formato del navegador (Europe/Madrid). */
async function expectedOpensText(page: Page, iso: string, lang: "es" | "en"): Promise<string> {
  return page.evaluate(
    ([at, l]) => {
      const tag = l === "en" ? "en-GB" : "es-ES";
      const d = new Date(at);
      const date = d.toLocaleDateString(tag, { weekday: "short", day: "numeric", month: "short", timeZone: "Europe/Madrid" });
      const time = d.toLocaleTimeString(tag, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
      return l === "en" ? `On sale ${date} at ${time}` : `A la venta el ${date} a las ${time}`;
    },
    [iso, lang] as const,
  );
}

test.describe("Taquilla: cumplimiento para anuncios", () => {
  test.describe("móvil 375 px", () => {
    test.use({ viewport: { width: 375, height: 812 } });

    // Primera visita desde un anuncio: SIN consentimiento de cookies (banner
    // abierto), que es como llega el revisor de Meta.
    test("la cabecera del evento muestra «+18 · Consumo responsable» a la vista", async ({ page }) => {
      await page.goto(`/taquilla?event=${fx.ref}&fbclid=META1`);
      const header = page.getByTestId("event-header");
      await expect(header).toBeVisible({ timeout: 15_000 });
      const notice = header.getByTestId("age-notice");
      await expect(notice).toBeVisible();
      await expect(notice).toHaveText("+18 · Consumo responsable");

      // Dentro del ancho de pantalla, sin nada encima y sin scroll horizontal.
      const box = await notice.boundingBox();
      if (!box) throw new Error("age-notice sin caja");
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(375 + 1);
      expect(box.y + box.height).toBeLessThanOrEqual(812);
      await expectOnTop(page, "age-notice", "event-header");
      const overflowX = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflowX).toBeLessThanOrEqual(1);
    });

    test("la lista de eventos lleva la misma placa en cada tarjeta", async ({ page }) => {
      await seedCookieConsent(page);
      await page.goto("/taquilla");
      await expect(page.getByTestId("event-list")).toBeVisible({ timeout: 15_000 });
      const card = page.getByTestId("event-card").first();
      await expect(card.getByTestId("age-notice")).toHaveText("+18 · Consumo responsable");
      await expect(card.getByTestId("age-notice")).toBeVisible();
    });
  });

  test("la tarifa con inicio de venta programado dice «A la venta el…», no «Agotado», y no se puede elegir", async ({
    page,
  }) => {
    await seedCookieConsent(page);
    await page.goto(`/taquilla?event=${fx.ref}`);
    await expect(page.getByTestId("step-select")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("rate-card")).toHaveCount(fx.rates.length);

    const card = page.locator(`[data-testid="rate-card"][data-rate-id="${fx.upcoming._id}"]`);
    await expect(card).toBeVisible();
    await expect(card).toContainText(fx.upcoming.name);
    await expect(card.getByTestId("rate-opens-at")).toHaveText(
      await expectedOpensText(page, fx.upcoming.valid_from, "es"),
    );
    // Ni «Agotado» ni precio "0,00 €" (no hay current_price), ni stepper.
    await expect(card.getByTestId("rate-soldout")).toHaveCount(0);
    await expect(card).not.toContainText("Agotado");
    await expect(card.getByTestId("rate-price")).toHaveCount(0);
    await expect(card.getByTestId("qty-plus")).toHaveCount(0);
    await expect(card).toHaveAttribute("aria-disabled", "true");
    // En todo el paso: nada agotado en el mock, así que ningún «Agotado».
    await expect(page.getByTestId("step-select")).not.toContainText("Agotado");
    // Continuar sin elegir (FOR-05: nunca deshabilitado) dice qué falta y lleva
    // el foco a un «Añadir» comprable, nunca a la tarifa que aún no abre.
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("bar-missing")).toHaveText("Falta: Entradas");
    expect(await page.evaluate(() => document.activeElement?.getAttribute("data-testid"))).toBe("qty-plus");
    await expect(page.getByTestId("step-select")).toBeVisible();

    // Si Fourvenues ya publicó el precio, se ve (sin atenuar), pero la tarjeta
    // sigue sin stepper ni «Agotado» hasta la hora de apertura.
    const priced = page.locator(`[data-testid="rate-card"][data-rate-id="${fx.upcomingPriced._id}"]`);
    await expect(priced.getByTestId("rate-opens-at")).toHaveText(
      await expectedOpensText(page, fx.upcomingPriced.valid_from, "es"),
    );
    await expect(priced.getByTestId("rate-price")).toContainText("20,00");
    await expect(priced.getByTestId("rate-soldout")).toHaveCount(0);
    await expect(priced.getByTestId("qty-plus")).toHaveCount(0);
    await expect(priced).toHaveAttribute("aria-disabled", "true");

    // Las demás tarifas siguen comprables: stepper activo y se llega a Datos.
    const open = fx.rates.filter((r) => !notOpenYet(r));
    expect(open.length).toBeGreaterThan(0);
    for (const rate of open) {
      const other = page.locator(`[data-testid="rate-card"][data-rate-id="${rate._id}"]`);
      await expect(other.getByTestId("rate-opens-at")).toHaveCount(0);
      await expect(other.getByTestId("qty-plus")).toBeEnabled();
    }
    const ten = open.find((r) => r.current_price?.price === 10);
    if (!ten) throw new Error("el mock no tiene la tarifa de 10 €");
    const tenCard = page.locator(`[data-testid="rate-card"][data-rate-id="${ten._id}"]`);
    await tenCard.getByTestId("qty-plus").click();
    await expect(tenCard.getByTestId("qty-value")).toHaveText("1");
    await expect(page.getByTestId("bar-total")).toHaveText("10,80 €");
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("step-details")).toBeVisible({ timeout: 10_000 });
  });

  // F1/C3 (revisión adversarial, 20-oct): en el evento de OUTXIDIOUS (2º salto
  // del anuncio) el doble lleva una tarifa COMPLETA (6 €) y otra NO DISPONIBLE
  // (7 €), más baratas que el «desde» de la landing. Ni se pintan ni viajan.
  test("OUTXIDIOUS: las tarifas completas o no disponibles no llegan al navegador (ni «Agotado» ni su precio)", async ({
    page,
    request,
  }) => {
    const oxEvents = unwrap<FVEvent>(
      await (
        await request.get(
          `${MOCK}/events?start_date=${new Date().toISOString().slice(0, 10)}&end_date=2026-12-31`,
        )
      ).json(),
    );
    const ox = oxEvents.find((e) => e.code === "OX31");
    if (!ox) throw new Error("el mock no devuelve el evento OX31");
    const oxRates = unwrap<FVTicketRate>(
      await (await request.get(`${MOCK}/ticket-rates?event_id=${encodeURIComponent(ox._id)}`)).json(),
    );
    const blocked = oxRates.filter((r) => r.complete || !r.available);
    expect(blocked.length, "precondición: el doble trae tarifas completas / no disponibles").toBeGreaterThanOrEqual(2);

    await seedCookieConsent(page);
    await page.goto(`/taquilla?event=${ox.slug}-${ox.code}`);
    await expect(page.getByTestId("step-select")).toBeVisible({ timeout: 15_000 });
    const step = page.getByTestId("step-select");
    await expect(step.getByTestId("rate-soldout")).toHaveCount(0);
    await expect(step).not.toContainText("Agotado");
    await expect(step).not.toContainText("0,00 €");
    for (const r of blocked) {
      await expect(page.locator(`[data-testid="rate-card"][data-rate-id="${r._id}"]`)).toHaveCount(0);
    }
    // Ni en el payload RSC del HTML (nombre ni id).
    const html = await page.content();
    for (const r of blocked) {
      expect(html, r.name).not.toContain(r.name);
      expect(html, r._id).not.toContain(r._id);
    }
    // Ningún precio COMPRABLE por debajo de la vendible más barata (12 €). La
    // preventa con inicio futuro (8 €) enseña su precio con «A la venta el…»,
    // como cualquier tarifa programada: no cuenta.
    const prices = await step
      .locator('[data-testid="rate-card"]:not(:has([data-testid="rate-opens-at"])) [data-testid="rate-price"]')
      .allTextContents();
    expect(prices.length).toBeGreaterThan(0);
    for (const p of prices) {
      const value = Number(p.replace(/[^\d,]/g, "").replace(",", "."));
      expect(value, p).toBeGreaterThanOrEqual(12);
    }
  });

  test("los nombres de tarifa e «Incluye» salen sin 🍭 (tarjeta, resumen y HTML) y conservan «copa» y «chupito»", async ({
    page,
    request,
  }) => {
    // Precondición: el doble lleva el 🍭 del panel real en nombre e «includes».
    const raw = fx.rates.find((r) => r.name.includes(LOLLIPOP));
    if (!raw) throw new Error("el mock no tiene la tarifa con 🍭 en el nombre");
    expect(raw.current_price?.includes ?? "").toContain(LOLLIPOP);
    const clean = "ENTRADA COPA + CHUPITO";

    await seedCookieConsent(page);
    await page.goto(`/taquilla?event=${fx.ref}`);
    await expect(page.getByTestId("step-select")).toBeVisible({ timeout: 15_000 });
    const card = page.locator(`[data-testid="rate-card"][data-rate-id="${raw._id}"]`);
    await expect(card.locator("h3")).toHaveText(clean);
    await expect(card).toContainText("Incluye: 1 copa + 1 chupito");
    await expect(card.getByTestId("qty-plus")).toHaveAttribute("aria-label", `Añadir una entrada · ${clean}`);
    expect(await card.textContent()).not.toMatch(/\u{1F36D}|\u{FE0F}/u);
    // Ni en el DOM ni en el payload RSC que lleva el HTML (literal o escapado).
    const html = await page.content();
    expect(html).not.toContain(LOLLIPOP);
    expect(html.toLowerCase()).not.toContain("\\ud83c\\udf6d");
    // La descripción libre del evento (no se pinta) tampoco viaja en el HTML.
    expect(fx.event.description.length).toBeGreaterThan(0);
    expect(html).not.toContain(fx.event.description);
    // Ni las condiciones de las mesas VIP: texto libre del panel que no se pinta.
    const zones = unwrap<FVBookingZone>(
      await (await request.get(`${MOCK}/bookings/zones?event_id=${encodeURIComponent(fx.event._id)}`)).json(),
    );
    const conditions = zones.flatMap((z) => z.spaces.flatMap((sp) => sp.rates.map((r) => r.conditions ?? "")));
    expect(conditions.filter(Boolean).length).toBeGreaterThan(0);
    for (const text of conditions.filter(Boolean)) expect(html).not.toContain(text);

    // Hasta el resumen: la línea de compra tampoco lo lleva.
    await card.getByTestId("qty-plus").click();
    await page.getByTestId("bar-continue").click();
    const form = page.getByTestId("attendee-form").first();
    await expect(form).toBeVisible({ timeout: 10_000 });
    await form.getByTestId("input-full_name").fill("Prueba Emoji");
    await form.getByTestId("input-email").fill("emoji@test.local");
    await form.getByTestId("input-phone").fill("+34 600 000 005");
    await page.getByTestId("consent-adult").check();
    await page.getByTestId("consent-terms").check();
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("step-summary")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("summary-line").first()).toContainText(`1 × ${clean}`);
    await expect(page.getByTestId("step-summary")).not.toContainText(LOLLIPOP);
  });

  test("escalera de tramos: el tramo anterior se ve tachado con «No disponible» (nunca «Agotado») y se compra el vigente", async ({
    page,
  }) => {
    const ladder = fx.rates.find((r) => r.show_all_prices && r.current_price && r.prices.length > 1);
    if (!ladder?.current_price) throw new Error("el mock no tiene una tarifa con escalera de tramos");
    const currentIndex = ladder.prices.findIndex((p) => p._id === ladder.current_price?._id);
    const previous = ladder.prices.slice(0, currentIndex);
    expect(previous.length, "precondición: hay un tramo anterior").toBeGreaterThan(0);

    await seedCookieConsent(page);
    await page.goto(`/taquilla?event=${fx.ref}`);
    const card = page.locator(`[data-testid="rate-card"][data-rate-id="${ladder._id}"]`);
    await expect(card).toBeVisible({ timeout: 15_000 });
    const tiers = card.getByTestId("rate-tier-closed");
    await expect(tiers).toHaveCount(previous.length);
    for (const [i, tier] of previous.entries()) {
      await expect(tiers.nth(i)).toContainText(tier.name);
      await expect(tiers.nth(i).locator("s")).toHaveText(fill("{p},00 €", { p: tier.price }));
      await expect(tiers.nth(i)).toContainText("No disponible");
    }
    await expect(card).not.toContainText("Agotado");
    // El precio grande y lo que se cobra son los del tramo vigente.
    await expect(card.getByTestId("rate-price")).toHaveText(fill("{p},00 €", { p: ladder.current_price.price }));
    await card.getByTestId("qty-plus").click();
    await expect(card.getByTestId("qty-value")).toHaveText("1");
    // Las cifras de stock del tramo cerrado no viajan en el HTML.
    expect(await page.content()).not.toMatch(/\\?"used\\?":/);
  });

  test("en inglés, el tramo anterior dice «Not available»", async ({ page }) => {
    const ladder = fx.rates.find((r) => r.show_all_prices && r.current_price && r.prices.length > 1);
    if (!ladder) throw new Error("el mock no tiene una tarifa con escalera de tramos");
    await seedCookieConsent(page);
    await page.goto(`/en/taquilla?event=${fx.ref}`);
    const card = page.locator(`[data-testid="rate-card"][data-rate-id="${ladder._id}"]`);
    await expect(card.getByTestId("rate-tier-closed").first()).toContainText("Not available", { timeout: 15_000 });
    await expect(card).not.toContainText("Sold out");
  });

  test("zonas VIP llenas y listas cerradas dicen «No disponible», nunca «Agotado», y no se pueden elegir", async ({
    page,
  }) => {
    await seedCookieConsent(page);
    await page.goto(`/taquilla?event=${fx.ref}&mode=vip`);
    await expect(page.getByTestId("step-vip")).toBeVisible({ timeout: 15_000 });
    const full = page.locator('[data-testid="zone-card"][data-zone-slug="terraza"]');
    await expect(full.getByTestId("rate-soldout")).toHaveText("No disponible");
    await expect(full.locator('input[type="radio"]')).toBeDisabled();
    await expect(page.getByTestId("step-vip")).not.toContainText("Agotado");
    // Continuar sin mesa: la barra dice qué falta y el foco va a la primera
    // mesa elegible (no a la zona llena).
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("bar-missing")).toHaveText("Falta: Mesa");
    const focusedZone = await page.evaluate(
      () => document.activeElement?.closest('[data-testid="zone-card"]')?.getAttribute("data-zone-slug") ?? null,
    );
    expect(focusedZone).toBe("vip");

    await page.getByTestId("tab-list").click();
    await expect(page.getByTestId("step-list")).toBeVisible();
    const closed = page.locator('[data-testid="list-rate-card"]', { hasText: "LISTA CERRADA" });
    await expect(closed.getByTestId("rate-soldout")).toHaveText("No disponible");
    await expect(closed.locator('input[type="radio"]')).toBeDisabled();
    await expect(page.getByTestId("step-list")).not.toContainText("Agotado");
  });

  test("lista: Apuntarme nunca está deshabilitado; con los datos vacíos enseña los errores al pulsar y lleva el foco al primero", async ({
    page,
  }) => {
    await seedCookieConsent(page);
    await page.goto(`/taquilla?event=${fx.ref}&mode=list`);
    await expect(page.getByTestId("step-list")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("bar-missing")).toHaveText("Falta: Lista");
    await page.getByTestId("list-rate-card").first().click();
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("step-details")).toBeVisible({ timeout: 10_000 });
    // Formulario de 5 campos: nada en rojo al salir de un campo (UXP-53).
    await page.getByTestId("input-full_name").focus();
    await page.getByTestId("input-email").fill("ana@");
    await page.getByTestId("consent-adult").focus();
    await page.getByTestId("consent-terms").focus();
    await expect(page.getByTestId("field-error")).toHaveCount(0);
    await expect(page.getByTestId("list-submit")).toBeEnabled();
    await page.getByTestId("list-submit").click();
    await expect(page.getByTestId("input-full_name")).toBeFocused();
    await expect(page.getByTestId("input-full_name")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("input-email")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("consent-adult")).toHaveAttribute("aria-invalid", "true");
    // Al corregir, el error se va sin esperar a otro envío.
    await page.getByTestId("input-full_name").fill("Prueba Lista");
    await expect(page.getByTestId("input-full_name")).toHaveAttribute("aria-invalid", "false");
    await page.getByTestId("consent-adult").check();
    await expect(page.getByTestId("consent-adult")).toHaveAttribute("aria-invalid", "false");
    // No se ha creado nada en Fourvenues: la página sigue en el paso de datos.
    await expect(page.getByTestId("list-confirmation")).toHaveCount(0);
  });

  test("mesa VIP: Continuar con los datos vacíos enseña los errores y lleva el foco al primero; salir de un campo vacío no", async ({
    page,
  }) => {
    await seedCookieConsent(page);
    await page.goto(`/taquilla?event=${fx.ref}&mode=vip`);
    await expect(page.getByTestId("step-vip")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("booking-rate-card").first().click();
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("step-details")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("input-email-confirm")).toHaveCount(0);
    await page.getByTestId("input-full_name").focus();
    await page.getByTestId("input-email").focus();
    await page.getByTestId("consent-adult").focus();
    await expect(page.getByTestId("field-error")).toHaveCount(0);
    await page.getByTestId("bar-continue").click();
    await expect(page.getByTestId("input-full_name")).toBeFocused();
    await expect(page.getByTestId("input-phone")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("consent-terms")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("step-summary")).toHaveCount(0);
  });

  test("sin «shisha» ni «cachimba» en lo que pinta la taquilla (meta y pie con «Ver carta»), en los 5 idiomas", async ({
    page,
    request,
  }) => {
    // Marcado servido sin <script>/<style>: el diccionario entero viaja en el
    // payload RSC de toda la web (arquitectura i18n, igual que en /empresas) y
    // no se pinta; lo demás (description, og:/twitter:, pie…) no puede llevarlo.
    const servedMarkup = async (path: string) => {
      const res = await request.get(path, { headers: { "accept-language": "es-ES" } });
      expect(res.status(), path).toBe(200);
      return (await res.text())
        .replace(/<script(?![^>]*application\/ld\+json)[^>]*>[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, " ");
    };
    for (const prefix of ["", "/en", "/de", "/fr", "/it"]) {
      const markup = await servedMarkup(`${prefix}/taquilla?event=${fx.ref}`);
      expect(markup, prefix || "/").not.toMatch(TOBACCO);
      // La heredada de la web lo llevaba («Cocktails, Shisha & Club» en en/de/it).
      expect(markup).toMatch(/<meta property="og:title" content="[^"]*\| Grupo Enjoy"/);
    }
    expect(await servedMarkup("/taquilla"), "/taquilla").not.toMatch(TOBACCO);

    await seedCookieConsent(page);
    for (const path of [`/taquilla?event=${fx.ref}`, "/taquilla"]) {
      await page.goto(path);
      await expect(page.locator("footer")).toBeVisible({ timeout: 15_000 });
      expect(await page.locator("body").innerText(), path).not.toMatch(TOBACCO);
      await expect(page.locator("footer")).toContainText(es.enjoy.viewMenu);
    }
  });

  test("en inglés: «18+ · Drink responsibly» y «On sale … at …»", async ({ page }) => {
    await seedCookieConsent(page);
    await page.goto(`/en/taquilla?event=${fx.ref}`);
    await expect(page.getByTestId("step-select")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("event-header").getByTestId("age-notice")).toHaveText("18+ · Drink responsibly");
    const card = page.locator(`[data-testid="rate-card"][data-rate-id="${fx.upcoming._id}"]`);
    await expect(card.getByTestId("rate-opens-at")).toHaveText(
      await expectedOpensText(page, fx.upcoming.valid_from, "en"),
    );
    await expect(card).not.toContainText("Sold out");
  });

  test("la ruta de compra rechaza (409) la tarifa antes de abrir, también con el precio ya publicado, sin pedir el checkout a Fourvenues", async ({
    request,
    baseURL,
  }) => {
    // Precondición: la del precio adelantado pasa TODAS las demás comprobaciones
    // de la ruta (pública, disponible, no completa, con price_id y solo campos
    // conocidos): lo único que puede rechazarla es la guarda de valid_from.
    const priced = fx.upcomingPriced;
    expect(notOpenYet(priced)).toBe(true);
    expect(priced).toMatchObject({ type: "public", available: true, complete: false });
    expect(priced.current_price?._id ?? "").not.toBe("");
    const openRate = fx.rates.find((r) => r.current_price && r.available && !r.complete && !notOpenYet(r));
    if (!openRate) throw new Error("el mock no tiene una tarifa abierta para el control");

    const ip = clientIp();
    const post = (rateId: string, attendee: Record<string, string>) =>
      request.post("/api/checkout/tickets", {
        headers: { origin: baseURL ?? "", "x-forwarded-for": ip },
        data: {
          eventId: fx.event._id,
          rateId,
          quantity: 1,
          attendees: [attendee],
          consents: { adult: true, terms: true, marketing: false },
          locale: "es",
          website: "",
        },
      });
    const valid = { full_name: "Prueba Apertura", email: "apertura@test.local", phone: "+34 600 000 004" };

    for (const rate of [fx.upcoming, priced]) {
      const res = await post(rate._id, valid);
      expect(res.status(), `${rate.name}: ${await res.text()}`).toBe(409);
      expect(await res.json()).toMatchObject({ ok: false, error: "rate_unavailable" });
    }

    // Control que no llega a Fourvenues: con un email mal formado, una tarifa
    // ya abierta supera las comprobaciones de tarifa y cae en las del asistente
    // (400); la del precio adelantado sigue en 409. El rechazo es, por tanto,
    // la guarda de valid_from, no el evento ni la forma del cuerpo.
    const bad = { ...valid, email: "no-es-un-email" };
    const control = await post(openRate._id, bad);
    expect(control.status(), await control.text()).toBe(400);
    expect(await control.json()).toMatchObject({ ok: false, error: "invalid_input" });
    const guarded = await post(priced._id, bad);
    expect(guarded.status(), await guarded.text()).toBe(409);
    expect(await guarded.json()).toMatchObject({ ok: false, error: "rate_unavailable" });

    // Ningún POST /tickets/checkout con estas tarifas llegó al doble de Fourvenues.
    const log = (await (await request.get(`${MOCK}/__test/requests`)).json()) as {
      method?: string;
      path?: string;
      url?: string;
      body?: unknown;
    }[];
    const reached = log.filter((r) => {
      const body = typeof r.body === "string" ? r.body : JSON.stringify(r.body ?? "");
      return (
        String(r.method).toUpperCase() === "POST" &&
        String(r.path ?? r.url ?? "").includes("/tickets/checkout") &&
        (body.includes(fx.upcoming._id) || body.includes(priced._id))
      );
    });
    expect(reached).toHaveLength(0);
  });
});

// Lógica pura que decide en servidor (sin navegador ni mock): casos límite que
// el doble de Fourvenues no cubre.
test.describe("Taquilla: reglas puras de cumplimiento", () => {
  test("isTicketRateBuyableNow: completa, no disponible o sin precio vigente (tramo caducado) no se manda al navegador", () => {
    const price = (p: unknown) => ({ price: p });
    expect(isTicketRateBuyableNow({ available: true, complete: false, current_price: price(12) })).toBe(true);
    // Gratis con precio vigente: se puede pedir (0 € real, no «0,00 €» inventado).
    expect(isTicketRateBuyableNow({ available: true, complete: false, current_price: price(0) })).toBe(true);
    // Sáb 31 desde las 18:00: el último tramo online caduca y Fourvenues deja la
    // tarifa disponible pero sin current_price → antes salía «Agotado» y 0,00 €.
    expect(isTicketRateBuyableNow({ available: true, complete: false, current_price: null })).toBe(false);
    expect(isTicketRateBuyableNow({ available: true, complete: false })).toBe(false);
    expect(isTicketRateBuyableNow({ available: true, complete: true, current_price: price(6) })).toBe(false);
    expect(isTicketRateBuyableNow({ available: false, complete: false, current_price: price(7) })).toBe(false);
    expect(isTicketRateBuyableNow({ complete: false, current_price: price(7) })).toBe(false);
    for (const bad of [Number.NaN, -1, "12", null, undefined]) {
      expect(isTicketRateBuyableNow({ available: true, complete: false, current_price: price(bad) })).toBe(false);
    }
  });

  test("saleOpensAt: solo un valid_from legible y FUTURO marca la venta como no abierta", () => {
    const now = Date.parse("2026-10-19T10:00:00.000Z");
    expect(saleOpensAt("2026-10-22T10:00:00.000Z", now)).toBe("2026-10-22T10:00:00.000Z");
    // Con desfase horario explícito → se normaliza a ISO UTC.
    expect(saleOpensAt("2026-10-22T12:00:00+02:00", now)).toBe("2026-10-22T10:00:00.000Z");
    expect(saleOpensAt("2026-10-19T10:00:00.000Z", now)).toBeNull(); // justo ahora: ya se vende
    expect(saleOpensAt("2026-01-01T00:00:00.000Z", now)).toBeNull();
    for (const raw of [undefined, null, "", "mañana", 1761127200000, {}]) {
      expect(saleOpensAt(raw, now)).toBeNull();
    }
  });

  test("pendingSaleOpening: con valid_from futuro siempre; ya abierta, solo 2 min y sin precio vigente", () => {
    const open = "2026-10-22T10:00:00.000Z";
    const at = Date.parse(open);
    expect(SALE_OPEN_GRACE_MS).toBe(2 * 60 * 1000);
    // Antes de abrir, con o sin precio adelantado por Fourvenues.
    expect(pendingSaleOpening(open, false, at - 1)).toBe(open);
    expect(pendingSaleOpening(open, true, at - 1)).toBe(open);
    // Ya abierta y con precio vigente: se vende con normalidad.
    expect(pendingSaleOpening(open, true, at)).toBeNull();
    expect(pendingSaleOpening(open, true, at + 1_000)).toBeNull();
    // Recién abierta sin precio (caché de 30 s / Fourvenues publicando): sigue
    // «A la venta el…» en vez de un «Agotado» falso…
    expect(pendingSaleOpening(open, false, at)).toBe(open);
    expect(pendingSaleOpening(open, false, at + SALE_OPEN_GRACE_MS - 1)).toBe(open);
    // …y pasado el margen, lo de siempre (Fourvenues decide si está agotada).
    expect(pendingSaleOpening(open, false, at + SALE_OPEN_GRACE_MS)).toBeNull();
    for (const raw of [undefined, null, "", "mañana"]) expect(pendingSaleOpening(raw, false, at)).toBeNull();
  });

  test("«A la venta el…» sale en hora de Madrid a ambos lados del cambio de hora del 25-oct", () => {
    const tpl = es.checkout.opensAt;
    const at = (iso: string) => fill(tpl, { date: formatEventDate(iso, "es"), time: formatEventTime(iso, "es") });
    // Jueves 22-oct 12:00 en Madrid (CEST, UTC+2) = 10:00 UTC.
    expect(at("2026-10-22T10:00:00.000Z")).toBe("A la venta el jue, 22 oct a las 12:00");
    // Domingo 25-oct 12:00 en Madrid ya en CET (UTC+1) = 11:00 UTC.
    expect(at("2026-10-25T11:00:00.000Z")).toBe("A la venta el dom, 25 oct a las 12:00");
    // Medianoche de Madrid: el día es el de Madrid, no el UTC.
    expect(at("2026-10-30T23:00:00.000Z")).toBe("A la venta el sáb, 31 oct a las 00:00");
  });

  test("ageNotice: +18 por defecto y la edad real del evento si es otra", () => {
    const tpl = es.checkout.adultsResponsible;
    expect(ageNotice(18, tpl)).toBe("+18 · Consumo responsable");
    expect(ageNotice(21, tpl)).toBe("+21 · Consumo responsable");
    expect(ageNotice(0, tpl)).toBe("+18 · Consumo responsable");
    expect(ageNotice(Number.NaN, tpl)).toBe("+18 · Consumo responsable");
  });

  test("withoutLollipop: quita solo el 🍭 (con o sin selector) y el espacio sobrante", () => {
    expect(withoutLollipop("🍭 ENTRADA COPA + CHUPITO")).toBe("ENTRADA COPA + CHUPITO");
    expect(withoutLollipop("ENTRADA 🍭\u{FE0F} COPA")).toBe("ENTRADA COPA");
    expect(withoutLollipop("2 COPAS🍭🍭")).toBe("2 COPAS");
    expect(withoutLollipop("ENTRADA\u{1F36D}\u{FE0E}GENERAL")).toBe("ENTRADA GENERAL");
    // Sin 🍭: intacto (incluidos otros emoji y las palabras «copa»/«chupito»).
    expect(withoutLollipop("🎃 ENTRADA + chupito ")).toBe("🎃 ENTRADA + chupito ");
    expect(withoutLollipop(undefined)).toBeUndefined();
  });
});
