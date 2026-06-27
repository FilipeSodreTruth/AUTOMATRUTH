"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

// A captura da extensao acontece em OUTRA aba (Shopee/ML). Quando o usuario volta
// para a aba do app, atualiza a pagina sozinho para mostrar o anuncio capturado -
// sem precisar recarregar na mao. Debounce para nao refrescar a cada alt-tab.
export function CaptureRefresh() {
  const router = useRouter();
  const lastRef = useRef(0);

  useEffect(() => {
    function onVisible() {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastRef.current < 2000) return;
      lastRef.current = now;
      router.refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [router]);

  return null;
}
