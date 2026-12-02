"use client";

import { useEffect, useRef } from "react";
import { useT } from "@/i18n";

/**
 * Texto de las pantallas de carga (loading.tsx). Con movimiento reducido el
 * esqueleto se queda quieto (GAD-08) y «Cargando…» es lo que dice que la
 * página sigue trabajando (EST-23). La región role="status" nace vacía y se
 * rellena al montar, que es lo que hace que el lector la anuncie (GAD-11); el
 * texto visible va aria-hidden para que no se lea dos veces.
 */
export function LoadingStatus() {
  const t = useT();
  const text = t("common.loading");
  const region = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    // Sincroniza con el lector de pantalla: escribir en una región viva que ya
    // estaba en el DOM es lo que dispara el anuncio.
    if (region.current) region.current.textContent = text;
  }, [text]);

  return (
    <>
      <p aria-hidden="true" className="relative text-sm text-muted-foreground">
        {text}
      </p>
      <p ref={region} role="status" className="sr-only" />
    </>
  );
}
