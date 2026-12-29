import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { GALLETA_VISTA, paseVale } from './vista-previa';

/**
 * La tienda «en grande» está APAGADA salvo `TIENDA_GRANDE=1` en el entorno del servidor. Se lee en cada petición, no al
 * compilar: la misma imagen sirve las dos y encenderla es cambiar el `.env`. Toda página del rediseño pregunta aquí; con
 * el interruptor apagado se ve la tienda de siempre, salvo en el teléfono que abrió la liga de `/vista-nueva`
 * (`TIENDA_GRANDE_CLAVE`). Solo para componentes de servidor.
 */
export async function tiendaGrande(): Promise<boolean> {
  await connection();
  if (process.env.TIENDA_GRANDE === '1') return true;
  const clave = process.env.TIENDA_GRANDE_CLAVE;
  if (!clave) return false;
  return paseVale((await cookies()).get(GALLETA_VISTA)?.value, clave);
}
