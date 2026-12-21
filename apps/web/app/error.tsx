'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { comun as c } from '@/components/inicio/Campo';
import { BarraInferior } from '@/components/inicio/BarraInferior';
import { Encabezado } from '@/components/inicio/Encabezado';
import { InicioRaiz } from '@/components/inicio/InicioRaiz';
import { PantallaEstado } from '@/components/inicio/PantallaEstado';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  // Esta pantalla no puede pedir datos (justo falló algo): encabezado sin menú ni ciudades, que no depende de la API.
  return (
    <InicioRaiz>
      <Encabezado ciudad={null} ciudades={[]} categorias={[]} hayMembresias={false} />
      <main id="contenido" tabIndex={-1} data-marco="">
        <PantallaEstado
          conIcono
          titulo="No pudimos cargar esta pantalla"
          texto="Tus boletos y apartados siguen a salvo."
          acciones={
            <>
              <button
                type="button"
                className={`${c.btn} ${c.btnChamp} ${c.lg}`}
                onClick={() => reset()}
              >
                Intentar de nuevo
              </button>
              <Link href="/" className={`${c.btn} ${c.btnGlass} ${c.lg}`}>
                Ir a la cartelera
              </Link>
            </>
          }
        />
      </main>
      <BarraInferior activa="ninguna" />
    </InicioRaiz>
  );
}
