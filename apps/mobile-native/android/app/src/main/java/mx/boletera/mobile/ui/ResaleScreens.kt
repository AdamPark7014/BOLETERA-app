package mx.boletera.mobile.ui

/*
 * La pantalla de Reventa es `ui/v4/V4Reventa.kt` (`V4ReventaScreen`, diseño v4: Comprar, Vender y Mis ventas, con las hojas de comprar
 * y de poner en venta). Aquí quedan las dos frases en español de los estados del API (ACTIVE, SOLD, PAID…) que otras pantallas y
 * sus pruebas ya usan; la reventa v4 dice los estados con `V4ReventaLogica`, igual que iPhone.
 *
 * Reventa oficial: se entra desde el boleto («Vender», con ese boleto elegido) y desde la ficha del evento («Comprar en reventa»,
 * solo anuncios de ese evento). «Cambiar precio» no existe: el API no tiene ese endpoint, y no se finge un botón que no hace nada.
 */

/** Estado del anuncio en español sencillo (el API manda ACTIVE, SOLD…). */
fun etiquetaAnuncio(status: String?): String = when (status.orEmpty().trim().uppercase()) {
    "ACTIVE", "LISTED", "OPEN" -> "Publicado"
    "SOLD", "COMPLETED" -> "Vendido"
    "PENDING", "RESERVED" -> "En proceso de compra"
    "CANCELLED", "CANCELED" -> "Cancelado"
    "EXPIRED" -> "Venció"
    "" -> "Publicado"
    else -> status.orEmpty().lowercase().replaceFirstChar { it.uppercase() }
}

/**
 * Línea de pago de una venta. Mientras nadie compra no hay depósito: se dice eso,
 * no «Pago: ACTIVE».
 */
fun etiquetaPagoVenta(estadoPago: String?, estadoAnuncio: String?): String {
    val pago = estadoPago.orEmpty().trim().uppercase()
    val anuncio = estadoAnuncio.orEmpty().trim().uppercase()
    return when {
        pago == "PAID" -> "Depositado"
        pago == "PENDING" -> "Depósito en proceso"
        pago == "FAILED" -> "Depósito con problema: escríbenos"
        anuncio in setOf("ACTIVE", "LISTED", "OPEN", "") -> "Aún sin comprador: no hay depósito"
        anuncio in setOf("CANCELLED", "CANCELED", "EXPIRED") -> "Sin depósito"
        else -> "Depósito en proceso"
    }
}
