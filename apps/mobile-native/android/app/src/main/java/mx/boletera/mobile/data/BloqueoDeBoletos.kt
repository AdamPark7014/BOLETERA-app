package mx.boletera.mobile.data

/**
 * Abrir los boletos con huella, rostro o el bloqueo del teléfono (opcional, en Ajustes). Tras desbloquear, el boleto vuelve a
 * abrirse sin pedir nada durante [GRACIA_DEL_BLOQUEO_MS]: en la fila de la puerta no se pide la huella en cada boleto.
 */
const val GRACIA_DEL_BLOQUEO_MS = 2 * 60_000L

fun hayQueDesbloquear(activo: Boolean, desbloqueadoEn: Long?, ahora: Long): Boolean {
    if (!activo) return false
    if (desbloqueadoEn == null) return true
    // Un reloj que retrocedió (cambio de hora) no deja el boleto abierto para siempre.
    val pasado = ahora - desbloqueadoEn
    return pasado < 0 || pasado > GRACIA_DEL_BLOQUEO_MS
}

/** Cómo está el teléfono para este bloqueo: lo que se le dice a la persona en Ajustes. */
enum class DisponibilidadDelBloqueo {
    /** Android 10 o anterior, o sin sensor ni bloqueo posible: la opción no se ofrece. */
    NoSoportado,

    /** Hay sensor pero la persona no ha puesto huella, rostro ni PIN: se le manda a configurarlo. */
    SinConfigurar,

    Listo,
}

fun textoDelBloqueo(d: DisponibilidadDelBloqueo, activo: Boolean): String = when {
    d == DisponibilidadDelBloqueo.SinConfigurar -> "Primero pon una huella, rostro o PIN en los ajustes de tu ${Aparato.nombre}"
    activo -> "Encendido · pedimos tu huella, rostro o PIN al abrir un boleto"
    else -> "Apagado · cualquiera con tu ${Aparato.nombre} desbloqueado puede ver tus boletos"
}
