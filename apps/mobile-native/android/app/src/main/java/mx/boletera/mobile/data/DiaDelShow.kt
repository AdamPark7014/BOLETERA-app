package mx.boletera.mobile.data

/*
 * El «día del show» en palabras: cuánto falta (cuenta regresiva en vivo), si ya abrieron las puertas y qué decirle a la persona
 * en cada momento. Todo es puro (recibe la hora): lo prueba la JVM sin teléfono y la pantalla solo lo dibuja cada segundo.
 */

private const val MIN = 60_000L
private const val HORA = 60 * MIN
private const val DIA = 24 * HORA

/** Un evento largo (festival, teatro) sigue «en curso» este rato después de empezar antes de darse por terminado. */
const val DURACION_SUPUESTA_MS = 6 * HORA

/** Desde cuándo el boleto entra en «modo día del show»: el día de antes de empezar. */
const val ANTICIPACION_MODO_SHOW_MS = DIA

enum class FaseDelShow {
    /** Falta más de un día: solo la cuenta regresiva en días. */
    Lejos,

    /** Menos de un día y las puertas siguen cerradas: hora de puertas, puerta asignada y cómo llegar. */
    Pronto,

    /** Las puertas ya abrieron y el evento no empieza. */
    PuertasAbiertas,

    /** Ya empezó. */
    EnCurso,

    /** Ya pasó (más de [DURACION_SUPUESTA_MS] después del inicio). */
    Terminado,
}

fun faseDelShow(ahora: Long, inicio: Long?, puertas: Long?): FaseDelShow {
    if (inicio == null) return FaseDelShow.Lejos
    return when {
        ahora >= inicio + DURACION_SUPUESTA_MS -> FaseDelShow.Terminado
        ahora >= inicio -> FaseDelShow.EnCurso
        puertas != null && puertas < inicio && ahora >= puertas -> FaseDelShow.PuertasAbiertas
        inicio - ahora <= ANTICIPACION_MODO_SHOW_MS -> FaseDelShow.Pronto
        else -> FaseDelShow.Lejos
    }
}

/** «Modo día del show»: del día de antes hasta que termina. */
fun enModoDiaDelShow(fase: FaseDelShow): Boolean = fase == FaseDelShow.Pronto || fase == FaseDelShow.PuertasAbiertas || fase == FaseDelShow.EnCurso

/**
 * «Faltan 3 h 12 min», «Falta 1 día y 3 h», «Faltan 42 min 15 s». Lo que falta menos de una hora cuenta los segundos.
 * Devuelve null cuando ya empezó (la pantalla dice «Ya empezó» con la fase).
 */
fun textoCuentaRegresiva(restanteMs: Long): String? {
    if (restanteMs <= 0) return null
    val dias = restanteMs / DIA
    val horas = (restanteMs % DIA) / HORA
    val minutos = (restanteMs % HORA) / MIN
    val segundos = (restanteMs % MIN) / 1000
    fun verbo(primero: Long) = if (primero == 1L) "Falta" else "Faltan"
    return when {
        dias >= 2 -> "Faltan $dias días"
        dias == 1L -> if (horas == 0L) "Falta 1 día" else "Falta 1 día y $horas h"
        horas >= 1 -> "${verbo(horas)} $horas h ${if (minutos == 0L) "" else "$minutos min"}".trim()
        else -> {
            val m = minutos
            if (m == 0L) "${verbo(segundos.coerceAtLeast(1))} ${segundos.coerceAtLeast(1)} s" else "${verbo(m)} $m min $segundos s"
        }
    }
}

/** Cada cuánto vuelve a pintarse la cuenta: cada segundo en la última hora; si no, cada 20 s alcanza. */
fun intervaloDeLaCuenta(restanteMs: Long): Long = if (restanteMs in 1 until HORA) 1_000L else 20_000L

/**
 * La línea de acceso del modo día del show. `horaPuertas` y `horaInicio` llegan ya escritas («7:00 p. m.») porque la zona y el
 * formato son de la pantalla; aquí solo se decide qué decir.
 */
fun lineaDeAcceso(fase: FaseDelShow, horaPuertas: String?, horaInicio: String?): String? = when (fase) {
    FaseDelShow.Lejos, FaseDelShow.Terminado -> null
    FaseDelShow.Pronto -> when {
        horaPuertas != null -> "Puertas a las $horaPuertas" + (horaInicio?.let { " · empieza a las $it" } ?: "")
        horaInicio != null -> "Empieza a las $horaInicio"
        else -> null
    }
    FaseDelShow.PuertasAbiertas -> "Las puertas ya abrieron" + (horaInicio?.let { " · empieza a las $it" } ?: "")
    FaseDelShow.EnCurso -> "El evento ya empezó"
}
