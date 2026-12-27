package mx.boletera.mobile.data

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

/*
 * Reglas de la puerta que no tocan la pantalla: qué color y qué palabras lleva cada veredicto, cómo se escribe la hora
 * y el código del boleto, qué dice el chip de la señal y cuánto mide cada cosa según el tamaño de la pantalla.
 * Viven aquí, sin Compose, para poderlas probar en la JVM (ReglasPuertaTest) y llevar las mismas a iOS.
 */

// ───────────────────────── Veredicto ─────────────────────────

/** Los tres tonos del veredicto. Verde solo cuando de verdad pasa y se pudo comprobar. */
enum class TonoVeredicto { VERDE, AMBAR, ROJO }

/** Cómo se enseña un PASE: palabra grande, palabra chica debajo (sin señal o sin verificar), tono y una explicación sin jerga. */
data class PresentacionPase(
    /** La palabra grande: «PASE», «SALIDA», «REINGRESO». */
    val palabra: String,
    /** «SIN SEÑAL» (validado en el teléfono y comprobado) o «SIN VERIFICAR» (validado sin poder comprobar el código); null con señal. */
    val subpalabra: String?,
    /** Todo junto, para el historial y para lectores de pantalla: «PASE · SIN VERIFICAR». */
    val completa: String,
    val tono: TonoVeredicto,
    /** Una o dos frases claras para quien está en la puerta; null con señal. */
    val explicacion: String?,
)

/**
 * Un PASE con señal es verde. Sin señal se validó con la lista del teléfono: si el QR se pudo comprobar con la clave del
 * boleto (solo el día del evento) lo dice; si no, NUNCA es verde completo: sale ámbar «PASE · SIN VERIFICAR» con la hora de
 * la lista y la pista de revisar la identificación.
 *
 * Un solo mensaje (A6-PUERTA-02): el color ya dice «cuidado» y la palabra chica dice QUÉ falta («SIN VERIFICAR»); «sin señal»
 * se dice una vez, en la caja de explicación. Antes salía tres veces y el café con «PASE» enorme se leía como «pasa».
 */
fun presentacionDePase(r: ResultadoPuerta.Pase, zona: TimeZone = FormatoEquipo.zonaMx()): PresentacionPase {
    val titulo = r.accion.titulo
    if (!r.sinRed) return PresentacionPase(titulo, null, titulo, TonoVeredicto.VERDE, null)
    if (r.aMano) {
        return PresentacionPase(titulo, "A MANO", "$titulo · A MANO", TonoVeredicto.VERDE, "Dejado pasar a mano: queda registrado a tu nombre.")
    }
    val lista = r.listaMs?.let { "la lista del ${Aparato.nombre} (de las ${horaDelDia(it, zona)})" } ?: "la lista del ${Aparato.nombre}"
    return if (r.firmaVerificada) {
        PresentacionPase(
            titulo, "SIN SEÑAL", "$titulo · SIN SEÑAL", TonoVeredicto.VERDE,
            "El código se comprobó y el boleto está en $lista.",
        )
    } else {
        PresentacionPase(
            titulo, "SIN VERIFICAR", "$titulo · SIN VERIFICAR", TonoVeredicto.AMBAR,
            "Sin señal: pasa según $lista. No se pudo comprobar el código; si dudas, pide su identificación.",
        )
    }
}

/** Lo que hay que hacer tras un aviso (la falla no es del boleto): una orden corta y clara, en mayúsculas. */
fun accionDeAviso(tipo: TipoErrorPersonal): String = when (tipo) {
    TipoErrorPersonal.SESION_VENCIDA -> "ENTRA DE NUEVO"
    TipoErrorPersonal.SIN_PERMISO -> "AVISA A SUPERVISIÓN"
    else -> "REPITE EL ESCANEO"
}

// ───────────────────────── Código y hora ─────────────────────────

/** «Sección A · Fila 3 · Asiento 14» con cada pareja pegada por un espacio duro: «14» nunca queda huérfano en su línea (A6-PUERTA-12). */
fun lugarSinPartir(lugar: String): String =
    lugar.replace("Sección ", "Sección\u00A0").replace("Fila ", "Fila\u00A0").replace("Asiento ", "Asiento\u00A0")

/**
 * Un solo formato para el código de un boleto: `BT-` y las últimas 6 letras o números, en mayúsculas. «BT-7K2M9» se queda
 * igual; un id largo del servidor («cm4x9k2p7q») pasa a «BT-9K2P7Q». Antes se mezclaban los dos y no se podían comparar.
 */
fun codigoLegible(codigo: String?): String {
    val limpio = codigo.orEmpty().trim()
    if (limpio.isEmpty()) return ""
    if (limpio.uppercase().startsWith("BT-")) return limpio.uppercase()
    val cola = limpio.filter { it.isLetterOrDigit() }.takeLast(6).uppercase()
    return if (cola.isEmpty()) "" else "BT-$cola"
}

/** «18:42» (24 h) en hora de México, la misma de las órdenes y de Buscar (no la del teléfono, no UTC). */
fun horaDelDia(ms: Long, zona: TimeZone = FormatoEquipo.zonaMx()): String = Hora12.formato24(ms, zona)

/**
 * Hora del historial: «18:42» si fue hoy; «12 dic · 18:42» si fue otro día (a medianoche el supervisor no se confunde).
 * Siempre en hora de México.
 */
fun horaDeHistorial(ms: Long, ahoraMs: Long = System.currentTimeMillis(), zona: TimeZone = FormatoEquipo.zonaMx()): String {
    val dia = SimpleDateFormat("yyyyMMdd", Locale.US).apply { timeZone = zona }
    val hora = horaDelDia(ms, zona)
    if (dia.format(Date(ms)) == dia.format(Date(ahoraMs))) return hora
    val fecha = SimpleDateFormat("d MMM", Locale.forLanguageTag("es-MX")).apply { timeZone = zona }.format(Date(ms)).replace(".", "")
    return "$fecha · $hora"
}

// ───────────────────────── Historial ─────────────────────────

/** Lo que enseña un renglón del historial de escaneos. */
data class RenglonHistorial(
    val titulo: String,
    /** Nombre del titular; sin él, su lugar («Sección A · Fila 3») o «Entrada general». */
    val principal: String,
    /** «BT-K2P7Q · Sin señal» u otro dato de apoyo. */
    val apoyo: String?,
    val tono: TonoVeredicto,
)

fun renglonDeHistorial(r: ResultadoPuerta, zona: TimeZone = FormatoEquipo.zonaMx()): RenglonHistorial = when (r) {
    is ResultadoPuerta.Pase -> {
        val p = presentacionDePase(r, zona)
        val b = r.boleto
        RenglonHistorial(
            titulo = p.completa,
            principal = b.titular?.takeIf { it.isNotBlank() } ?: if (r.sinRed) "Boleto ${codigoLegible(b.codigo)}" else b.lugar,
            apoyo = listOfNotNull(
                codigoLegible(b.codigo).takeIf { it.isNotEmpty() && b.titular != null },
                b.lugar.takeIf { !r.sinRed && b.titular != null },
            ).joinToString(" · ").takeIf { it.isNotEmpty() },
            tono = p.tono,
        )
    }
    is ResultadoPuerta.Rechazo -> RenglonHistorial(
        titulo = r.titulo,
        principal = r.detalle,
        apoyo = listOfNotNull(
            codigoLegible(r.codigo).takeIf { it.isNotEmpty() },
            "Sin señal".takeIf { r.sinRed },
        ).joinToString(" · ").takeIf { it.isNotEmpty() },
        tono = TonoVeredicto.ROJO,
    )
    is ResultadoPuerta.Aviso -> RenglonHistorial(r.titulo, r.detalle, null, TonoVeredicto.AMBAR)
}

// ───────────────────────── Señal y cola ─────────────────────────

/** Qué dice el chip de señal de la puerta: null = no hay nada que decir (con señal y sin nada por enviar). */
data class ChipSenal(val texto: String, val tono: TonoVeredicto)

/**
 * «Sin señal · 3 por enviar» (ámbar) sin señal; «Sincronizando 3…» con señal mientras sube; «3 por enviar» con señal
 * si falta. Un solo origen para el encabezado, En vivo y Perfil.
 */
fun chipDeSenal(hayRed: Boolean, pendientes: Int, sincronizando: Boolean, hayLista: Boolean): ChipSenal? = when {
    !hayRed && pendientes > 0 -> ChipSenal("Sin señal · ${miles(pendientes)} por enviar", TonoVeredicto.AMBAR)
    !hayRed && hayLista -> ChipSenal("Sin señal · validando en el ${Aparato.nombre}", TonoVeredicto.AMBAR)
    !hayRed -> ChipSenal("Sin señal · sin lista descargada", TonoVeredicto.ROJO)
    sincronizando -> ChipSenal("Sincronizando ${miles(pendientes)}…", TonoVeredicto.AMBAR)
    pendientes > 0 -> ChipSenal("${miles(pendientes)} por enviar", TonoVeredicto.AMBAR)
    else -> null
}

/** La línea de estado de la sincronización para Perfil y En vivo: «Todo enviado» o lo que falta. */
fun estadoDeSincronizacion(hayRed: Boolean, pendientes: Int, sincronizando: Boolean): String = when {
    sincronizando -> "Enviando ${miles(pendientes)} escaneos…"
    pendientes > 0 && !hayRed -> "${miles(pendientes)} por enviar cuando vuelva la señal"
    pendientes > 0 -> "${miles(pendientes)} por enviar"
    !hayRed -> "Sin señal · nada pendiente"
    else -> "Todo enviado"
}

/** Lo que dice el Perfil de la puerta cuando todavía no se escaneó nada en la sesión (en lugar de cuatro renglones en cero). */
const val SESION_SIN_ESCANEOS = "Aún no escaneas en esta sesión"

/** ¿Todas las cifras de la sesión valen cero? Boletos revisados, entradas, salidas, rechazos y avisos. */
fun sesionSinEscaneos(escaneos: Int, entradas: Int, salidas: Int, rechazos: Int, avisos: Int): Boolean =
    escaneos == 0 && entradas == 0 && salidas == 0 && rechazos == 0 && avisos == 0

/**
 * Aforo «dentro» que se enseña: lo último que dijo el servidor más lo que se ha movido en este teléfono desde entonces.
 * Sin dato del servidor: lo que se recuerda; sin nada, null (se enseña «—»).
 */
fun aforoDentro(servidor: Int?, recordado: Int?, ajusteLocal: Int): Int? =
    (servidor ?: recordado)?.let { (it + ajusteLocal).coerceAtLeast(0) }

// ───────────────────────── Lo que la puerta recuerda ─────────────────────────

/** La función elegida, con lo que hace falta para nombrarla aunque no haya señal para volver a pedirla. */
data class FuncionRecordada(
    val id: String,
    val titulo: String,
    val inicio: String?,
    val recinto: String?,
    /** Zona horaria de la función: sin señal, la hora y «hora de Cancún» se siguen diciendo en la del recinto. Va al final: las líneas viejas se leen. */
    val zona: String? = null,
) {
    fun enLinea(): String = listOf(id, titulo, inicio.orEmpty(), recinto.orEmpty(), zona.orEmpty()).joinToString("\u001F")

    companion object {
        fun deLinea(linea: String?): FuncionRecordada? {
            val p = linea?.split('\u001F') ?: return null
            if (p.size < 2 || p[0].isBlank() || p[1].isBlank()) return null
            return FuncionRecordada(
                p[0],
                p[1],
                p.getOrNull(2)?.takeIf { it.isNotBlank() },
                p.getOrNull(3)?.takeIf { it.isNotBlank() },
                p.getOrNull(4)?.takeIf { it.isNotBlank() },
            )
        }
    }
}

/** Las cifras de la sesión de la puerta: sobreviven a girar el teléfono, cambiar de perfil o cerrar la app. */
data class ContadoresPuerta(
    val escaneos: Int,
    val entradas: Int,
    val salidas: Int,
    val rechazos: Int,
    val dentro: Int?,
    /**
     * Escaneos que NO marcaron nada («no se pudo validar», sin señal): se cuentan aparte de los rechazos, que sí son un
     * boleto que no debe pasar (capataz r3, PU-G5). Va al final para que las líneas guardadas antes se sigan leyendo.
     */
    val avisos: Int = 0,
) {
    fun enLinea(): String = "$escaneos|$entradas|$salidas|$rechazos|${dentro ?: ""}|$avisos"

    companion object {
        val Cero = ContadoresPuerta(0, 0, 0, 0, null)

        fun deLinea(linea: String?): ContadoresPuerta {
            val p = linea?.split('|') ?: return Cero
            if (p.size < 4) return Cero
            val n = p.take(4).map { it.toIntOrNull() ?: return Cero }
            return ContadoresPuerta(n[0], n[1], n[2], n[3], p.getOrNull(4)?.toIntOrNull(), p.getOrNull(5)?.toIntOrNull() ?: 0)
        }
    }
}

// ───────────────────────── Medidas según la pantalla ─────────────────────────

/**
 * Tamaños del veredicto según el tamaño de la pantalla (G9, G10): la palabra crece con el ancho útil y con el alto, pero
 * nunca pasa de lo que cabe en una línea; con letra muy grande la hoja se acota y se desplaza.
 */
data class MedidasVeredicto(
    /** Tamaño de la palabra («PASE») en sp ya compensado: no cambia con la letra del teléfono. */
    val palabraSp: Float,
    val titularSp: Float,
    val detalleSp: Float,
    val instruccionSp: Float,
    /** Ancho máximo del texto en dp: en tableta no se estira a 1,400 dp. */
    val anchoTextoDp: Float,
)

object ReglasVeredicto {
    /** La hoja del veredicto nunca escala la letra por encima de esto (el veredicto debe caber sin perder la instrucción). */
    const val LETRA_TOPE = 1.3f
    const val ANCHO_TEXTO_MAX_DP = 720f

    /** Ancho de una letra mayúscula de la fuente de números/palabras, en múltiplos de su tamaño (con margen). */
    private const val ANCHO_POR_LETRA = 0.68f

    fun medidas(anchoDp: Float, altoDp: Float, palabra: String): MedidasVeredicto {
        val margen = 24f
        val anchoTexto = (anchoDp - 2 * margen).coerceIn(160f, ANCHO_TEXTO_MAX_DP)
        val letras = palabra.length.coerceAtLeast(4)
        val porAncho = anchoTexto / (letras * ANCHO_POR_LETRA)
        // Al menos el 25 % del alto en tabletas (se lee a un metro), sin pasar de lo que cabe a lo ancho.
        val techoPorAlto = (altoDp * 0.25f).coerceAtLeast(88f)
        val palabraSp = minOf(porAncho, techoPorAlto).coerceIn(40f, 280f)
        val factor = (minOf(anchoDp, altoDp * 0.62f) / 360f).coerceIn(1f, 2.2f)
        return MedidasVeredicto(
            palabraSp = palabraSp,
            titularSp = 30f * factor,
            detalleSp = 22f * factor,
            instruccionSp = 22f * factor,
            anchoTextoDp = anchoTexto,
        )
    }

    /**
     * Qué parte del alto cubre la hoja: más con letra grande o en horizontal, para que la instrucción no se corte.
     * A 1x vertical subió de 0.66 a 0.80: con 0.66 el rechazo «YA / ENTRÓ» y el aviso quedaban cortados y la pista
     * «Toca para cerrar» fuera de pantalla (capataz r3, PU-G1).
     */
    fun fraccionDeAlto(apaisado: Boolean, fontScale: Float): Float = when {
        apaisado -> 0.92f
        fontScale >= 1.3f -> 0.86f
        else -> 0.80f
    }

    // ───────────── Puerta v2: veredicto a pantalla completa (SISTEMA-V2 §5.6) ─────────────

    /** Un pase limpio se cierra a 1.5 s, igual en todas las variantes (Android cerraba a 2.5 s, iOS a 1.5 s). */
    const val CIERRE_PASE_LIMPIO_MS = 1500L

    /** La palabra ocupa entre el 85 y el 90 % del ancho: el punto medio. */
    const val FRACCION_ANCHO_PALABRA = 0.88f

    /** Alto de renglón de la palabra, en múltiplos de su tamaño (mayúsculas apretadas). */
    const val INTERLINEADO_PALABRA = 0.96f

    /** Cuánto del alto puede ocupar la palabra: el resto es nombre, lugar y el botón del pulgar. */
    const val FRACCION_ALTO_PALABRA = 0.40f

    /**
     * Cuánto se cierra solo el veredicto: SOLO un pase limpio (sin nada que revisar y comprobado). Todo lo demás espera un toque:
     * una persona decide (PIDE ID, REVISA) o hay que enterarse de por qué no pasa (rechazo, REPITE).
     */
    fun duracionMs(r: ResultadoPuerta): Long? =
        if (r is ResultadoPuerta.Pase && tipoDeVeredicto(r) == TipoVeredicto.PASE && r.boleto.nota.isNullOrBlank()) CIERRE_PASE_LIMPIO_MS else null

    /** ¿Hay que tocar «Entendido» antes de seguir? Un rechazo, un PIDE ID y un pase con franja de revisión sí; un REPITE no. */
    fun requiereEntendido(r: ResultadoPuerta): Boolean = when (r) {
        is ResultadoPuerta.Rechazo -> true
        is ResultadoPuerta.Pase -> duracionMs(r) == null
        is ResultadoPuerta.Aviso -> false
    }

    /**
     * ¿Se ofrece «No pasa · deshacer entrada» en el veredicto? Cuando una persona tiene que decidir (PIDE ID o un pase con franja de
     * revisión) y la respuesta puede ser «no»: sin esto la entrada ya contada solo se deshacía buscándola en el historial.
     */
    fun puedeNoPasar(r: ResultadoPuerta): Boolean =
        r is ResultadoPuerta.Pase && r.accion != AccionPuerta.SALIDA && requiereEntendido(r)

    /**
     * Escáner continuo: mientras se ve un veredicto limpio (o un REPITE) la cámara sigue leyendo y el siguiente boleto lo reemplaza.
     * Lo que pide un «entendido» NO se pisa: un rechazo o un PIDE ID nunca se pasa de largo por leer otro código.
     */
    fun permiteLeerOtro(r: ResultadoPuerta?): Boolean = r == null || !requiereEntendido(r)

    /**
     * Cómo se parte la palabra en renglones: una sola línea si es corta o de una palabra («PASE», «REPITE»); si no, los renglones
     * se balancean por palabras («YA / ENTRÓ», «PUERTA / EQUIVOCADA», «QR VENCIDO / O FALSO») para que la letra no se achique.
     */
    fun lineasDePalabra(palabra: String): List<String> {
        val limpia = palabra.trim().replace(Regex("\\s+"), " ")
        val palabras = limpia.split(' ').filter { it.isNotEmpty() }
        if (palabras.size <= 1 || limpia.length <= 7) return listOf(limpia)
        if (palabras.size == 2) return palabras
        // Tres o más palabras: dos renglones, cortando donde el primero alcanza la mitad del largo.
        val mitad = limpia.length / 2.0
        var acumulado = 0
        var corte = 1
        for ((i, p) in palabras.withIndex()) {
            acumulado += p.length + (if (i > 0) 1 else 0)
            if (acumulado >= mitad) {
                corte = (i + 1).coerceIn(1, palabras.size - 1)
                break
            }
        }
        return listOf(palabras.take(corte).joinToString(" "), palabras.drop(corte).joinToString(" "))
    }

    /**
     * Tamaño de la palabra (en dp, que el que dibuja pasa a sp sin la letra del teléfono): el renglón MÁS ANCHO llena
     * `FRACCION_ANCHO_PALABRA` del ancho disponible, sin pasar de lo que cabe a lo alto.
     * `anchoDe100` trae lo que mide cada renglón con letra de 100 (dp), medido con la fuente real.
     */
    fun tamanoDePalabraDp(anchoDe100: List<Float>, anchoDisponibleDp: Float, altoMaximoDp: Float): Float {
        if (anchoDe100.isEmpty()) return 40f
        val masAncho = anchoDe100.max().coerceAtLeast(1f)
        val porAncho = 100f * (anchoDisponibleDp * FRACCION_ANCHO_PALABRA) / masAncho
        val porAlto = altoMaximoDp / (anchoDe100.size * INTERLINEADO_PALABRA)
        return minOf(porAncho, porAlto).coerceIn(32f, 320f)
    }

    /** Lo que ocupa de verdad la palabra del ancho disponible (para comprobar que queda entre 85 y 90 %). */
    fun fraccionLograda(anchoDe100: List<Float>, tamanoDp: Float, anchoDisponibleDp: Float): Float =
        if (anchoDisponibleDp <= 0f) 0f else (anchoDe100.maxOrNull() ?: 0f) * tamanoDp / 100f / anchoDisponibleDp
}

// ───────────────────────── Veredicto v2: las cuatro luminancias ─────────────────────────

/**
 * Los cuatro veredictos de la puerta. La LUMINANCIA manda, no solo el matiz: claro = deja pasar (PASE, PIDE_ID),
 * oscuro = no pases (RECHAZO, REPITE). Así se distinguen en blanco y negro, al sol y con daltonismo.
 */
enum class TipoVeredicto { PASE, PIDE_ID, RECHAZO, REPITE }

/** Un pase que salió ámbar (sin señal y sin poder comprobar el código) es PIDE ID: decide una persona. */
fun tipoDeVeredicto(r: ResultadoPuerta): TipoVeredicto = when (r) {
    is ResultadoPuerta.Pase -> if (presentacionDePase(r).tono == TonoVeredicto.AMBAR) TipoVeredicto.PIDE_ID else TipoVeredicto.PASE
    is ResultadoPuerta.Rechazo -> TipoVeredicto.RECHAZO
    is ResultadoPuerta.Aviso -> TipoVeredicto.REPITE
}

/** Luminancia relativa WCAG de un color ARGB: 0 negro, 1 blanco. */
fun luminanciaRelativa(argb: Int): Double {
    fun canal(c: Int): Double {
        val s = c / 255.0
        return if (s <= 0.03928) s / 12.92 else Math.pow((s + 0.055) / 1.055, 2.4)
    }
    return 0.2126 * canal((argb shr 16) and 0xFF) + 0.7152 * canal((argb shr 8) and 0xFF) + 0.0722 * canal(argb and 0xFF)
}

/** Contraste WCAG entre dos colores ARGB (1:1 … 21:1). */
fun contrasteWcag(a: Int, b: Int): Double {
    val la = luminanciaRelativa(a)
    val lb = luminanciaRelativa(b)
    return (maxOf(la, lb) + 0.05) / (minOf(la, lb) + 0.05)
}

/** Todo lo que dice la pantalla de un veredicto, ya armado en palabras: la pantalla solo lo dibuja. */
data class DatosVeredicto(
    val tipo: TipoVeredicto,
    /** La palabra grande («PASE», «PIDE ID», «YA ENTRÓ», «REPITE»…). */
    val palabra: String,
    /** Una línea bajo la palabra («Pasa según la lista del teléfono (12:00 p. m.)»). */
    val subtitulo: String? = null,
    /** Pastilla sobre la palabra («sin señal»). */
    val pastilla: String? = null,
    val nombre: String? = null,
    /** «Cielo 301» a 32. */
    val seccion: String? = null,
    /** «Fila C · Asiento 14» a 24. */
    val filaAsiento: String? = null,
    /** El tipo de boleto, en píldora («General»). */
    val tipoDeBoleto: String? = null,
    /** La franja de una línea: «REVISA: Credencial INAPAM». */
    val franja: String? = null,
    val detalle: String? = null,
    val consejo: String? = null,
    /** Código del boleto en el formato legible (BT-XXXXXX). */
    val codigo: String? = null,
    /** «Entró a las 5:15 p. m. · hace 4 min · Puerta Norte» (YA ENTRÓ). */
    val primerEscaneo: String? = null,
    /** La puerta a la que sí debe ir (PUERTA EQUIVOCADA). */
    val puertaCorrecta: String? = null,
    /** El botón de abajo: «Siguiente», «Ya revisé · siguiente», «Entendido · siguiente». */
    val accion: String,
    /** Rayas en el fondo: PIDE ID sin señal, «sin comprobar». */
    val conRayas: Boolean = false,
    /** «Llamar a supervisión» a un toque (solo cuando no pasa). */
    val puedeLlamar: Boolean = false,
    /** «Dejar pasar a mano»: la puerta no decide sola. */
    val puedeDejarPasar: Boolean = false,
    /** Un pase limpio se cierra a 1.5 s; el resto espera un toque. */
    val cierraSolo: Boolean = false,
)

/** «Entró a las 17:15 · hace 4 min · Puerta Norte»; null si el servidor no dijo cuándo ni por dónde. */
fun textoDeEntradaPrevia(primeroIso: String?, puerta: String?, ahoraMs: Long, zona: TimeZone = FormatoEquipo.zonaMx()): String? {
    val ms = milisDeIso(primeroIso)
    val partes = listOfNotNull(
        ms?.let { "Entró a las ${Hora12.formato24(it, zona)}" },
        haceCuanto(primeroIso, ahoraMs),
        puerta?.trim()?.takeIf { it.isNotEmpty() }?.let { if (ms == null) "Entró por $it" else it },
    )
    return partes.takeIf { it.isNotEmpty() }?.joinToString(" · ")
}

private fun partesDeLugar(b: PuertaBoleto): Pair<String?, String?> {
    fun limpio(s: String?) = s?.trim()?.takeIf { it.isNotEmpty() }
    val seccion = limpio(b.seccion)
    val fila = limpio(b.fila)
    val asiento = limpio(b.asiento)
    val filaAsiento = listOfNotNull(fila?.let { "Fila\u00A0$it" }, asiento?.let { "Asiento\u00A0$it" }).joinToString(" · ").ifEmpty { null }
    return when {
        seccion != null -> seccion to filaAsiento
        filaAsiento != null -> null to filaAsiento
        else -> "Entrada general" to null
    }
}

/** Arma lo que dice un veredicto (ver SISTEMA-V2 §5.6 y 04-taquilla-puerta §4.1 y §4.2). */
fun datosDeVeredicto(r: ResultadoPuerta, ahoraMs: Long = System.currentTimeMillis(), zona: TimeZone = FormatoEquipo.zonaMx()): DatosVeredicto = when (r) {
    is ResultadoPuerta.Pase -> {
        val p = presentacionDePase(r, zona)
        val tipo = tipoDeVeredicto(r)
        val b = r.boleto
        val (seccion, filaAsiento) = if (r.sinRed && b.seccion == null && b.fila == null && b.asiento == null) null to null else partesDeLugar(b)
        val franja = b.nota?.trim()?.takeIf { it.isNotEmpty() }?.let { "REVISA: $it" }
        val sinPoderComprobar = tipo == TipoVeredicto.PIDE_ID
        DatosVeredicto(
            tipo = tipo,
            palabra = if (sinPoderComprobar) "PIDE ID" else p.palabra,
            subtitulo = when {
                sinPoderComprobar -> r.listaMs?.let { "Pasa según la lista del ${Aparato.nombre} (${horaDelDia(it, zona)})" } ?: "Pasa según la lista del ${Aparato.nombre}"
                else -> p.explicacion
            },
            pastilla = if (r.sinRed && !sinPoderComprobar) "sin señal" else null,
            nombre = b.titular?.trim()?.takeIf { it.isNotEmpty() }
                ?: if (r.sinRed) codigoLegible(b.codigo).takeIf { it.isNotEmpty() }?.let { "Boleto $it" } else "Sin nombre en el boleto",
            seccion = seccion,
            filaAsiento = filaAsiento,
            tipoDeBoleto = b.tipo?.trim()?.takeIf { it.isNotEmpty() },
            franja = franja,
            codigo = codigoLegible(b.codigo).takeIf { it.isNotEmpty() },
            accion = if (franja != null || sinPoderComprobar) "Ya revisé · siguiente" else "Siguiente",
            conRayas = sinPoderComprobar,
            cierraSolo = ReglasVeredicto.duracionMs(r) != null,
        )
    }
    is ResultadoPuerta.Rechazo -> {
        // Si el servidor mandó de quién es el boleto (PUERTA EQUIVOCADA, YA ENTRÓ) se dice: nombre, lugar y tipo. Sin eso, solo el motivo.
        val b = r.boleto
        val (seccion, filaAsiento) = if (b != null) partesDeLugar(b) else null to null
        DatosVeredicto(
            tipo = TipoVeredicto.RECHAZO,
            palabra = r.titulo,
            nombre = b?.titular?.trim()?.takeIf { it.isNotEmpty() },
            seccion = seccion,
            filaAsiento = filaAsiento,
            tipoDeBoleto = b?.tipo?.trim()?.takeIf { it.isNotEmpty() },
            detalle = r.detalle,
            consejo = r.consejo,
            codigo = codigoLegible(r.codigo ?: b?.codigo?.takeIf { it.isNotBlank() }).takeIf { it.isNotEmpty() },
            primerEscaneo = if (r.yaEntro) textoDeEntradaPrevia(r.primerEscaneoIso, r.primeraPuerta, ahoraMs, zona) else null,
            puertaCorrecta = r.puertaCorrecta,
            accion = if (r.decidir != null) "No pasa · siguiente" else "Entendido · siguiente",
            puedeLlamar = true,
            puedeDejarPasar = r.decidir != null,
            pastilla = "sin señal".takeIf { r.sinRed },
        )
    }
    is ResultadoPuerta.Aviso -> {
        // Un fallo del sistema no se parece a ninguna decisión sobre la persona: pizarra y un verbo, «REPITE».
        val delSistema = r.tipo == TipoErrorPersonal.SIN_SENAL || r.tipo == TipoErrorPersonal.OTRO
        DatosVeredicto(
            tipo = TipoVeredicto.REPITE,
            palabra = if (delSistema) "REPITE" else r.titulo,
            subtitulo = if (delSistema) "No se marcó nada. Vuelve a escanear." else accionDeAviso(r.tipo),
            pastilla = r.titulo.takeIf { delSistema && !it.equals("REPITE", ignoreCase = true) },
            // Sin señal el subtítulo ya dice todo; repetirlo abajo solo tapa el verbo. Otra falla sí explica qué pasó.
            detalle = r.detalle.takeIf { r.tipo != TipoErrorPersonal.SIN_SENAL },
            accion = "Siguiente",
        )
    }
}

/**
 * Pestañas y píldora de función con letra grande (G15): a partir de 1.3 el nombre de la función va en dos líneas y se
 * quitan la fecha y la sede, que mandan el nombre fuera de la pantalla.
 */
/** ¿Hay algo que graficar en «entradas por minuto»? Con todo en cero la gráfica son diez rayas iguales. */
fun hayActividadPorMinuto(porMinuto: List<Int>, ultimosDiezMin: Int): Boolean = ultimosDiezMin > 0 || porMinuto.any { it > 0 }

object ReglasFuncion {
    fun lineasDeNombre(fontScale: Float): Int = if (fontScale >= 1.3f) 2 else 1
    fun conDetalle(fontScale: Float): Boolean = fontScale < 1.3f

    /**
     * Renglones del nombre en la píldora de la cámara (PU-A4-04, A6-PUERTA-04): caben dos, de pie y acostado. Dos renglones de 17 sp
     * caben en los 56 dp de la píldora: el visor no pierde alto y «Función de Ho…» ya no se corta.
     */
    fun lineasDeNombreEnPildora(fontScale: Float, acostado: Boolean): Int = maxOf(2, lineasDeNombre(fontScale))


    const val LINEAS_DE_DETALLE = 2
}

// ───────────────────────── Admisión manual y lista de boletos (capataz r4: PU-A4-07, PU-A4-08) ─────────────────────────

/**
 * «Dejar pasar a los 2» apagado no decía por qué (PU-A4-08): la casilla estaba arriba y el motivo no estaba junto al botón.
 * Ahora, mientras falte algo, una frase junto al botón dice qué. `null` si ya se puede confirmar o si está enviando.
 */
object ReglasAdmision {
    const val MARCA_IDENTIFICACION = "Marca «Vi su identificación» para poder dejar pasar."
    const val ESCRIBE_NOMBRE = "Escribe el nombre del titular para poder dejar pasar."
    const val NOMBRE_E_IDENTIFICACION = "Escribe el nombre del titular y marca «Vi su identificación» para poder dejar pasar."

    /**
     * Lo que dice el botón de la hoja (A6-PUERTA-01): con todo listo, el verbo («Dejar pasar a los 3»); si falta algo, QUÉ
     * falta, en el propio botón apagado, sin una línea de aviso aparte que se coma la hoja con letra grande o acostado.
     */
    fun etiquetaDelBoton(verbo: String, cantidad: Int, nombre: String, identificacionVista: Boolean, enviando: Boolean): String {
        if (!enviando) {
            if (nombre.isBlank() && !identificacionVista) return "Falta el nombre y la identificación"
            if (nombre.isBlank()) return "Escribe el nombre del titular"
            if (!identificacionVista) return "Marca «Vi su identificación»"
        }
        return if (cantidad > 1) "$verbo a los $cantidad" else verbo
    }

    /**
     * Los boletos de la hoja en pocas líneas: «3 boletos» y, por cada tipo/sección/fila, «General · Fila GA · Asientos 2, 5, 3»
     * (antes eran N líneas de 3 renglones que se comían la hoja). Un boleto solo conserva su descripción de siempre.
     */
    fun resumenDeBoletos(boletos: List<PuertaBoletoBuscado>): List<String> {
        if (boletos.size <= 1) return boletos.map { it.descripcion }
        val junto = '\u00A0'
        return boletos.groupBy { Triple(it.tipo?.trim().orEmpty(), it.seccion?.trim().orEmpty(), it.fila?.trim().orEmpty()) }
            .map { (llave, grupo) ->
                val asientos = grupo.mapNotNull { it.asiento?.trim()?.takeIf { a -> a.isNotEmpty() } }
                val base = descripcionDeBoleto(llave.first.ifEmpty { null }, llave.second.ifEmpty { null }, llave.third.ifEmpty { null }, null)
                    .takeUnless { it == "Entrada general" && asientos.isNotEmpty() }
                val partes = listOfNotNull(
                    base,
                    asientos.takeIf { it.isNotEmpty() }?.let { (if (it.size == 1) "Asiento$junto" else "Asientos$junto") + it.joinToString(", ") },
                    if (base == null && asientos.isEmpty()) "Entrada general" else null,
                )
                (if (boletos.size == grupo.size) "" else "${grupo.size} × ") + partes.joinToString(" · ")
            }
    }

    fun motivoApagado(nombre: String, identificacionVista: Boolean, enviando: Boolean, salida: Boolean = false): String? {
        if (enviando) return null
        val sinNombre = nombre.isBlank()
        val texto = when {
            sinNombre && !identificacionVista -> NOMBRE_E_IDENTIFICACION
            sinNombre -> ESCRIBE_NOMBRE
            !identificacionVista -> MARCA_IDENTIFICACION
            else -> return null
        }
        return if (salida) texto.replace("dejar pasar", "registrar la salida") else texto
    }
}

/**
 * Un boleto que «ya entró» visto con la puerta en Entrada no puede pasar, pero con la puerta en Salida sí: en vez de una línea muerta
 * se ofrece «Cambiar a Salida» (y a la inversa). `null` si ya puede pasar en el modo actual o si de ningún modo puede (revendido,
 * no válido). Mismo comportamiento que iOS (PuertaCambioDeModo).
 */
object CambioDeModoPuerta {
    fun sugerido(boleto: PuertaBoletoBuscado, actual: ModoPuerta): ModoPuerta? {
        if (boleto.puedePasar(actual)) return null
        val otro = if (actual == ModoPuerta.ENTRADA) ModoPuerta.SALIDA else ModoPuerta.ENTRADA
        return if (boleto.puedePasar(otro)) otro else null
    }

    fun textoDelBoton(modo: ModoPuerta): String = "Cambiar a ${modo.etiqueta}"
}

/**
 * La descripción de un boleto en la lista de búsqueda: «General · Sección General · Fila GA · Asiento 4» repetía el tipo como
 * sección y partía «Asiento / 2» en dos renglones (PU-A4-07). Ahora no repite lo que ya dice el tipo y mantiene cada pareja
 * («Asiento 2») junta con un espacio que no se parte.
 */
fun descripcionDeBoleto(tipo: String?, seccion: String?, fila: String?, asiento: String?): String {
    val junto = '\u00A0'
    fun limpio(s: String?) = s?.trim()?.takeIf { it.isNotEmpty() }
    fun llave(s: String) = java.text.Normalizer.normalize(s, java.text.Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase()
    val tipoLimpio = limpio(tipo)
    val sec = limpio(seccion)?.takeIf { tipoLimpio == null || llave(it) != llave(tipoLimpio) }
    val partes = listOfNotNull(
        tipoLimpio,
        sec?.let { "Sección$junto$it" },
        limpio(fila)?.let { "Fila$junto$it" },
        limpio(asiento)?.let { "Asiento$junto$it" },
    )
    return if (partes.isEmpty()) "Entrada general" else partes.joinToString(" · ")
}

// ───────────────────────── En vivo: una sola base de cifras ─────────────────────────

/** Los escaneos de este teléfono que todavía no llegan al servidor, separados en entradas y salidas. */
data class ConteoDeCola(val entradas: Int = 0, val salidas: Int = 0) {
    val total: Int get() = entradas + salidas

    fun con(modo: ModoPuerta): ConteoDeCola =
        if (modo == ModoPuerta.ENTRADA) copy(entradas = entradas + 1) else copy(salidas = salidas + 1)
}

fun conteoDeCola(cola: List<EscaneoLocal>): ConteoDeCola =
    ConteoDeCola(entradas = cola.count { it.modo == ModoPuerta.ENTRADA }, salidas = cola.count { it.modo != ModoPuerta.ENTRADA })

/**
 * Una fila de «Por puerta»; la de «Este aparato» lleva lo que el servidor aún no cuenta. `id` es la zona de acceso, `esMia` marca la
 * puerta que eligió esta persona y `rebotes` los boletos que llegaron a la puerta equivocada (el servidor los cuenta por puerta).
 */
data class FilaDePuertaEnVivo(
    val nombre: String,
    val entraron: Int,
    val salieron: Int,
    val dentro: Int,
    val esteAparato: Boolean = false,
    val id: String? = null,
    val rebotes: Int = 0,
    val esMia: Boolean = false,
)

/**
 * Todas las cifras de En vivo salen de aquí (iguales a las de iOS, `EnVivoPuerta.cifras`):
 *  - `entraron` y `salieron` = lo del servidor + lo de este teléfono sin confirmar;
 *  - `dentro` = entraron − salieron, sin bajar de 0;
 *  - `faltan` = esperados − entraron, sin bajar de 0;
 *  - `avance` = entraron / esperados, de 0 a 1.
 */
data class CifrasEnVivo(
    val entraron: Int,
    val salieron: Int,
    val dentro: Int,
    val esperados: Int,
    val faltan: Int,
    val avance: Float,
    val sinConfirmar: ConteoDeCola,
    val filas: List<FilaDePuertaEnVivo>,
    /** Boletos que llegaron a la puerta equivocada en toda la función (`wrongGateTotal`). */
    val rebotesTotal: Int = 0,
) {
    /** «Incluye 2 sin confirmar»; null si no hay nada sin confirmar. */
    val rotulo: String? get() = rotuloSinConfirmar(sinConfirmar.total)

    /** La fila de la puerta de esta persona (con lo que este teléfono aún no manda ya sumado); null si no eligió o el servidor no la trae. */
    val miPuerta: FilaDePuertaEnVivo? get() = filas.firstOrNull { it.esMia }
}

fun cifrasEnVivo(v: PuertaEnVivo, sinConfirmar: ConteoDeCola, miPuertaId: String? = null): CifrasEnVivo {
    val entradasLocales = sinConfirmar.entradas.coerceAtLeast(0)
    val salidasLocales = sinConfirmar.salidas.coerceAtLeast(0)
    val entraron = v.entraron.coerceAtLeast(0) + entradasLocales
    val salieron = v.salieron.coerceAtLeast(0) + salidasLocales
    val esperados = v.esperados.coerceAtLeast(0)
    val filas = v.porPuerta
        .map { FilaDePuertaEnVivo(it.nombre, it.entraron, it.salieron, it.dentro, id = it.id, rebotes = it.rebotes, esMia = miPuertaId != null && it.id == miPuertaId) }
        // La puerta de esta persona va primero; el resto conserva el orden del servidor (las que más tienen dentro).
        .sortedByDescending { it.esMia }
        .toMutableList()
    if (entradasLocales + salidasLocales > 0) {
        filas += FilaDePuertaEnVivo("Este aparato · sin confirmar", entradasLocales, salidasLocales, entradasLocales - salidasLocales, esteAparato = true)
    }
    return CifrasEnVivo(
        entraron = entraron,
        salieron = salieron,
        dentro = (entraron - salieron).coerceAtLeast(0),
        esperados = esperados,
        faltan = (esperados - entraron).coerceAtLeast(0),
        avance = if (esperados > 0) (entraron.toFloat() / esperados).coerceIn(0f, 1f) else 0f,
        sinConfirmar = ConteoDeCola(entradasLocales, salidasLocales),
        filas = filas,
        rebotesTotal = v.rebotesTotal.coerceAtLeast(0),
    )
}

fun rotuloSinConfirmar(n: Int): String? = if (n > 0) "Incluye ${miles(n)} sin confirmar" else null

/** «+2», «−1», «0»: la cifra con signo de la fila de este aparato. */
fun conSigno(valor: Int): String = when {
    valor > 0 -> "+${miles(valor)}"
    valor < 0 -> "−${miles(-valor)}"
    else -> "0"
}

/** Lo que dice una fila de «Por puerta», todo con rótulo: «Entraron 5 · Salieron 1 · Dentro 4». */
fun renglonDePuerta(f: FilaDePuertaEnVivo): String =
    "Entraron ${miles(f.entraron)} · Salieron ${miles(f.salieron)} · Dentro ${if (f.esteAparato) conSigno(f.dentro) else miles(f.dentro)}" +
        if (f.rebotes > 0) " · Puerta equivocada ${miles(f.rebotes)}" else ""

// ───────────────────────── Deshacer una entrada por error (P4) ─────────────────────────

/**
 * El API solo deja deshacer la ÚLTIMA acción del boleto, si fue entrada o reingreso, dentro de 10 minutos y por quien la marcó
 * (o un administrador): `POST access/events/:id/undo-entry`. Aquí se decide cuándo enseñar el botón; el servidor manda.
 */
object ReglasDeshacer {
    const val PLAZO_MS = 10 * 60_000L

    /** ¿Se ofrece «Deshacer»? Solo una entrada o reingreso, que no se haya deshecho ya y dentro del plazo. */
    fun sePuede(accion: AccionPuerta, cuandoMs: Long, ahoraMs: Long, yaDeshecha: Boolean = false): Boolean =
        !yaDeshecha && accion != AccionPuerta.SALIDA && ahoraMs - cuandoMs in 0..PLAZO_MS

    /** Minutos que quedan para deshacer (al alza), o 0 si ya pasó el plazo. */
    fun minutosQueQuedan(cuandoMs: Long, ahoraMs: Long): Int {
        val resta = PLAZO_MS - (ahoraMs - cuandoMs)
        return if (resta <= 0) 0 else ((resta + 59_999L) / 60_000L).toInt()
    }

    /** Con el movimiento de un boleto buscado: ¿su última acción fue una entrada de hace menos de 10 min? */
    fun sePuedeDelBuscado(b: PuertaBoletoBuscado, ahoraMs: Long): Boolean {
        val ultimo = b.ultimoMovimiento ?: return false
        if (!b.estado.equals("USED", ignoreCase = true) || ultimo.esSalida) return false
        val ms = milisDeIso(ultimo.cuando) ?: return false
        return ahoraMs - ms in 0..PLAZO_MS
    }

    /** La pregunta de la confirmación, con el nombre o el código de quien entró. */
    fun pregunta(nombreOCodigo: String?): String =
        if (nombreOCodigo.isNullOrBlank()) "¿Deshacer esta entrada?" else "¿Deshacer la entrada de $nombreOCodigo?"

    const val EXPLICACION = "El boleto vuelve a quedar sin usar y el conteo de «dentro» baja en uno."

    /** El conteo de este teléfono tras deshacer una entrada: baja una entrada, un boleto revisado y el aforo (sin pasar de 0). */
    fun contadoresTras(c: ContadoresPuerta): ContadoresPuerta = c.copy(
        escaneos = (c.escaneos - 1).coerceAtLeast(0),
        entradas = (c.entradas - 1).coerceAtLeast(0),
        dentro = c.dentro?.let { (it - 1).coerceAtLeast(0) },
    )
}

// ───────────────────────── Escribir el código a mano (P3) ─────────────────────────

/**
 * El código escrito de un boleto (`BLT-` y 16 letras o números hexadecimales): quien lo teclea puede equivocarse con mayúsculas,
 * espacios, guiones raros o dejar fuera el prefijo. El API lo compara exacto, así que aquí se deja como lo imprime el boleto.
 */
object CodigoEscrito {
    const val LARGO_MINIMO = 4
    const val LARGO_MAXIMO = LARGO_MAXIMO_CODIGO_ESCRITO
    private val HEX16 = Regex("[0-9A-F]{16}")
    private val BLT_SIN_GUION = Regex("BLT([0-9A-F]{16})")

    /** Sin espacios (incluidos los de no separación), guiones largos como «-», mayúsculas y «BLT-» si faltaba el prefijo. */
    fun normalizar(texto: String): String {
        val limpio = texto
            .replace(Regex("[\\s\\u00A0\\u200B-\\u200D\\uFEFF]+"), "")
            .replace(Regex("[\\u2010-\\u2015\\u2212]"), "-")
            .uppercase()
        return when {
            HEX16.matches(limpio) -> "BLT-$limpio"
            BLT_SIN_GUION.matches(limpio) -> "BLT-" + limpio.removePrefix("BLT")
            else -> limpio
        }
    }

    /** Qué le falta al código para poder validarse; null = se puede mandar. */
    fun motivoInvalido(texto: String): String? {
        val c = normalizar(texto)
        return when {
            c.isEmpty() -> "Escribe el código del boleto."
            c.startsWith("{") -> "Eso es un QR, no un código escrito. Apunta la cámara al QR."
            c.length < LARGO_MINIMO -> "El código es muy corto. Revísalo en el boleto."
            c.length > LARGO_MAXIMO -> "El código es muy largo (máximo $LARGO_MAXIMO caracteres)."
            else -> null
        }
    }

    fun esValido(texto: String): Boolean = motivoInvalido(texto) == null
}

// ───────────────────────── Un fotograma con varios QR ─────────────────────────

/** Lo que dice un fotograma de la cámara: ningún QR, uno (se valida) o varios distintos (no se adivina cuál). */
sealed interface LecturaDeFotograma {
    data object Nada : LecturaDeFotograma
    data class Uno(val texto: String) : LecturaDeFotograma
    data object Varios : LecturaDeFotograma
}

/**
 * La cámara lee todo el cuadro, no solo el marco. Si ve dos boletos distintos (dos teléfonos juntos en la fila) NO se queda con el
 * primero: se pide enfocar uno solo, porque validar el boleto de la persona de atrás cuenta su entrada a la equivocada.
 * El mismo QR repetido en el cuadro cuenta como uno.
 */
fun interpretarFotograma(valores: List<String?>): LecturaDeFotograma {
    val distintos = valores.mapNotNull { it?.trim()?.takeIf(String::isNotEmpty) }.distinct()
    return when (distintos.size) {
        0 -> LecturaDeFotograma.Nada
        1 -> LecturaDeFotograma.Uno(distintos[0])
        else -> LecturaDeFotograma.Varios
    }
}

const val AVISO_VARIOS_QR = "Hay más de un QR a la vista. Apunta a un solo boleto."

// ───────────────────────── Lector externo / teclado (P2) ─────────────────────────

/**
 * Los lectores Bluetooth o USB «HID» escriben el código como si fuera un teclado y cierran con Enter (o Tab). Esta clase arma el
 * código tecla por tecla y lo entrega completo. Una pausa larga entre teclas (alguien escribiendo a mano, o una tecla suelta)
 * reinicia lo armado: un lector manda decenas de teclas por segundo, una persona no.
 * Sin Enter final, `vaciarSiQuieto` entrega lo armado cuando el lector dejó de mandar teclas.
 */
class LectorDeTeclado(
    private val pausaMaxMs: Long = 250L,
    private val largoMinimo: Int = CodigoEscrito.LARGO_MINIMO,
    private val largoMinimoSinFin: Int = 8,
    private val largoMaximo: Int = 800,
) {
    private val armado = StringBuilder()
    private var ultimoMs = 0L

    /** Hay algo a medio armar. */
    val enCurso: Boolean get() = armado.isNotEmpty()

    /**
     * Una tecla que bajó. `caracter` es el texto de la tecla (null para Shift, flechas…, que se ignoran); `fin` es Enter o Tab.
     * Devuelve el código completo cuando llega el fin, y null mientras sigue armándose.
     */
    fun tecla(caracter: Char?, fin: Boolean, ahoraMs: Long): String? {
        if (armado.isNotEmpty() && ahoraMs - ultimoMs > pausaMaxMs) armado.clear()
        if (fin) {
            val codigo = armado.toString().trim()
            armado.clear()
            return codigo.takeIf { it.length >= largoMinimo }
        }
        if (caracter == null || caracter.isISOControl()) return null
        if (armado.length >= largoMaximo) armado.clear()
        armado.append(caracter)
        ultimoMs = ahoraMs
        return null
    }

    /** Para lectores que no cierran con Enter: si pasó la pausa sin teclas, lo armado (de largo suficiente) es el código. */
    fun vaciarSiQuieto(ahoraMs: Long, quietoMs: Long = 120L): String? {
        if (armado.isEmpty() || ahoraMs - ultimoMs < quietoMs) return null
        val codigo = armado.toString().trim()
        armado.clear()
        return codigo.takeIf { it.length >= largoMinimoSinFin }
    }

    fun reiniciar() {
        armado.clear()
    }
}

/** «Se enviaron 12 escaneos»: el aviso de que lo escaneado sin señal ya llegó al servidor. */
fun textoDeEnvio(n: Int): String = if (n == 1) "Se envió 1 escaneo" else "Se enviaron ${miles(n)} escaneos"

// ───────────────────────── Zoom de la cámara (P5) ─────────────────────────

/**
 * El zoom del escáner: un botón que da la vuelta 1× → 2× → 3× → 1× (lo que el teléfono alcance) y el pellizco, que acota al
 * máximo de la cámara. Un QR chico o lejano (en la fila, en una pantalla) se lee con el zoom y sin acercar el teléfono.
 */
object ReglasZoom {
    private val PASOS = listOf(1f, 2f, 3f)

    /** El siguiente paso del botón; si la cámara no llega a 2×, el botón no se ofrece y esto devuelve 1×. */
    fun siguiente(actual: Float, maximo: Float): Float {
        val pasos = PASOS.filter { it <= maximo + 0.01f }
        if (pasos.size < 2) return 1f
        return pasos.firstOrNull { it > actual + 0.05f } ?: pasos.first()
    }

    /** ¿Vale la pena ofrecer el botón? Solo si la cámara llega por lo menos a 2×. */
    fun seOfrece(maximo: Float): Boolean = maximo >= 1.99f

    fun acotar(zoom: Float, maximo: Float): Float = zoom.coerceIn(1f, maxOf(1f, maximo))

    /** «1×», «2×», «2.5×». */
    fun rotulo(zoom: Float): String {
        val entero = Math.round(zoom)
        return if (Math.abs(zoom - entero) < 0.05f) "$entero×" else String.format(Locale.US, "%.1f×", zoom)
    }
}
