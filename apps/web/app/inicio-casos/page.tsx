import { notFound } from 'next/navigation';
import { Inicio } from '@/components/inicio/Inicio';
import { InicioRaiz } from '@/components/inicio/InicioRaiz';
import { armarInicio } from '@/lib/inicio/datos';
import { CASOS, construirCaso, type Caso } from './casos';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Casos del Inicio', robots: { index: false, follow: false } };

/**
 * Solo desarrollo: `/inicio-casos?caso=arte|uno|cincuenta|largo|agotado|sinprecio|sinfoto|vacio|ciudad|error|busqueda|sinresultados`.
 * En producción no existe.
 */
export default async function InicioCasos({
  searchParams,
}: {
  searchParams: Promise<{ caso?: string }>;
}) {
  if (process.env.NODE_ENV === 'production') notFound();
  const { caso } = await searchParams;
  const elegido = (CASOS as readonly string[]).includes(caso ?? '') ? (caso as Caso) : 'arte';
  const datos = armarInicio(construirCaso(elegido, new Date()));
  return (
    <InicioRaiz>
      <Inicio datos={datos} cuentaEliminada={false} />
    </InicioRaiz>
  );
}
