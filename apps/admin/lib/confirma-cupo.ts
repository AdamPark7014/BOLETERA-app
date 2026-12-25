type Retiro = {
  code?: string;
  zonas?: Array<{ evento: string; zona: string; sobran: number }>;
};

/** Lo escucha el aviso «Sobran N» del evento: guardar o publicar pueden haber cambiado la cifra. */
export const CUPO_CAMBIO = 'bt:cupo';

/**
 * El API no saca lugares de la venta (por bajar el cupo de una zona de pie) sin que alguien lo confirme: responde 409,
 * se pregunta y se repite con la confirmación.
 */
export async function conConfirmacionDeCupo<T>(
  pide: (confirmaRetiro: boolean) => Promise<T>
): Promise<T> {
  const avisa = async (confirmaRetiro: boolean) => {
    const respuesta = await pide(confirmaRetiro);
    globalThis.window?.dispatchEvent?.(new Event(CUPO_CAMBIO));
    return respuesta;
  };
  try {
    return await avisa(false);
  } catch (error) {
    // `adminApi` deja el cuerpo en `body`; `http`, en `details`.
    const { body, details } = (error ?? {}) as { body?: unknown; details?: unknown };
    const cuerpo = (body ?? details) as Retiro | null | undefined;
    if (cuerpo?.code !== 'CUPO_SACA_DE_LA_VENTA') throw error;
    const detalle = (cuerpo.zonas ?? [])
      .slice(0, 8)
      .map((z) => `${z.evento} · ${z.zona}: ${z.sobran}`)
      .join('\n');
    const pregunta =
      'Estos lugares generales salen de la venta por el cupo nuevo:\n' +
      `${detalle}\n\nNo se borran: si subes el cupo, vuelven. ¿Continuar?`;
    if (!window.confirm(pregunta)) throw error;
    return avisa(true);
  }
}
