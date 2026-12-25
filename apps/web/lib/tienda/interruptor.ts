import { connection } from 'next/server';

/**
 * La tienda «en grande» está APAGADA salvo `TIENDA_GRANDE=1` en el entorno del servidor. Se lee en cada petición, no al
 * compilar: la misma imagen sirve las dos y encenderla es cambiar el `.env`. Toda página del rediseño pregunta aquí; con
 * el interruptor apagado se ve la tienda de siempre. Solo para componentes de servidor.
 */
export async function tiendaGrande(): Promise<boolean> {
  await connection();
  return process.env.TIENDA_GRANDE === '1';
}
