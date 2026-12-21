package mx.boletera.mobile.ui.visor3d

/**
 * «Asiento anterior / siguiente» de la vista desde tu asiento: manda a la página `btVisor.irAlVecino(±1)`. El vecino
 * DISPONIBLE (que salta vendidos, apartados y bloqueados) lo calcula el visor; aquí no se calcula nada. Solo con la escena
 * lista: antes de eso no hay asiento desde el que mirar. Si no hay vecino, la página devuelve `false` y no pasa nada.
 *
 * Vive aparte de `ControlVisor3D` (Visor3D.kt) y usa su `vista` interna: la lectura de «vecinos» llega en `EventoVisor3D.Modo.vecinos`.
 */
fun ControlVisor3D.irAlVecino(delta: Int) {
    if (fase !is FaseVisor3D.Listo) return
    vista?.evaluateJavascript(PuenteVisor3D.jsVecino(delta), null)
}
