package mx.boletera.mobile.data

/**
 * Cuánto ignora «Confirmar cobro» los toques al abrir Cobrar. Sin barra abajo (tableta, teléfono acostado) ese botón queda donde
 * estaba «Cobrar», y el segundo toque de un doble toque registraba la venta. La web y iOS esperan lo mismo.
 */
const val GRACIA_DE_CONFIRMAR_MS = 450L

/** Con las dos horas en el mismo reloj monótono: si el toque ya cuenta. */
fun aceptaElToqueDeConfirmar(abiertoMs: Long, ahoraMs: Long): Boolean = ahoraMs - abiertoMs >= GRACIA_DE_CONFIRMAR_MS
