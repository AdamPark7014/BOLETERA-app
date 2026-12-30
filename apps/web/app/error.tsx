'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { startTransition, useCallback, useEffect, useState } from 'react';
import { comun as c } from '@/components/inicio/Campo';
import { EncabezadoTienda } from '@/components/tienda/EncabezadoTienda';
import { InicioRaiz } from '@/components/inicio/InicioRaiz';
import { PantallaEstado } from '@/components/inicio/PantallaEstado';
import { enviarFalla, fallaDe } from '@boletera/shared';
import { DIGEST_OCUPADO, esperaReintento } from '@/lib/tienda/errores-api';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://127.0.0.1:4000/api/v1';

// Reintentos automáticos por ruta: la pantalla se vuelve a montar en cada intento y la cuenta no puede empezar de cero.
const intentos = new Map<string, { n: number; en: number }>();

export default function ErrorPage({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  const router = useRouter();
  const ocupado = error.digest === DIGEST_OCUPADO;
  const [seguimos, setSeguimos] = useState(true);

  const reintentar = useCallback(() => {
    if (unstable_retry) unstable_retry();
    else
      startTransition(() => {
        router.refresh();
        reset();
      });
  }, [reset, router, unstable_retry]);

  useEffect(() => {
    console.error(error);
    // «Muchas visitas» es esperado y se reintenta solo: no es una falla que avisar.
    if (error.digest === DIGEST_OCUPADO) return;
    enviarFalla(API, fallaDe('tienda', 'pantalla', error, { ruta: window.location.pathname }));
  }, [error]);

  // Con muchas visitas la página se vuelve a pedir sola, cada vez más despacio; después queda el botón.
  useEffect(() => {
    if (!ocupado) return;
    const ruta = window.location.pathname;
    const antes = intentos.get(ruta);
    const n = antes && Date.now() - antes.en < 90_000 ? antes.n : 0;
    const espera = esperaReintento(n);
    if (espera === null) {
      setSeguimos(false);
      return;
    }
    setSeguimos(true);
    const t = window.setTimeout(() => {
      intentos.set(ruta, { n: n + 1, en: Date.now() });
      reintentar();
    }, espera);
    return () => window.clearTimeout(t);
  }, [error, ocupado, reintentar]);

  const titulo = !ocupado
    ? 'No pudimos cargar esta pantalla'
    : seguimos
      ? 'Estamos recibiendo muchas visitas, reintentando…'
      : 'Estamos recibiendo muchas visitas';

  // Esta pantalla no puede pedir datos (justo falló algo): el encabezado único, que no depende de la API.
  return (
    <InicioRaiz>
      <EncabezadoTienda variante="escenario" />
      <main id="contenido" tabIndex={-1} data-marco="">
        <PantallaEstado
          conIcono
          titulo={titulo}
          texto="Tus boletos y apartados siguen a salvo."
          acciones={
            <>
              <button
                type="button"
                className={`${c.btn} ${c.btnChamp} ${c.lg}`}
                onClick={() => {
                  if (!ocupado) return reset();
                  intentos.delete(window.location.pathname);
                  reintentar();
                }}
              >
                {ocupado ? 'Reintentar' : 'Intentar de nuevo'}
              </button>
              <Link href="/" className={`${c.btn} ${c.btnGlass} ${c.lg}`}>
                Ir a la cartelera
              </Link>
            </>
          }
        />
      </main>
    </InicioRaiz>
  );
}
