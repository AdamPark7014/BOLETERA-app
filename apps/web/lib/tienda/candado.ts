/**
 * Candado de un solo cobro a la vez.
 *
 * «Pagar», «Reintentar» y el envío del formulario llaman a la misma función de cobro. Un estado de React (`loading`)
 * no basta: se pinta después del toque, y entre un toque y el siguiente la función vuelve a correr con el mismo
 * valor viejo. Un `ref` o este candado se leen al instante.
 *
 * `tomar()` regresa `true` solo a quien lo consigue; los demás no cobran. Se suelta con `soltar()` cuando el cobro
 * falló o se corrigió algo (el comprador puede volver a intentar). Si el cobro salió bien y la página va a navegar
 * (pasarela o página de la orden) NO se suelta: un toque de más en ese rato crearía otra orden con otra llave.
 */
export type Candado = {
  /** `true` si el candado estaba libre y ahora es de quien llamó. */
  tomar(): boolean;
  soltar(): void;
  readonly tomado: boolean;
};

export function crearCandado(): Candado {
  let tomado = false;
  return {
    tomar() {
      if (tomado) return false;
      tomado = true;
      return true;
    },
    soltar() {
      tomado = false;
    },
    get tomado() {
      return tomado;
    },
  };
}

/**
 * Corre `accion` si el candado está libre. `accion` regresa `true` cuando el cobro quedó en marcha y la página va a
 * navegar (el candado se queda puesto) y `false` en cualquier otro caso (se suelta, incluso si lanza un error).
 * Con el candado ocupado no hace nada y regresa `'ocupado'`.
 */
export async function conCandado(
  candado: Candado,
  accion: () => Promise<boolean>
): Promise<'ocupado' | 'navegando' | 'listo'> {
  if (!candado.tomar()) return 'ocupado';
  let navega = false;
  try {
    navega = await accion();
  } finally {
    if (!navega) candado.soltar();
  }
  return navega ? 'navegando' : 'listo';
}
