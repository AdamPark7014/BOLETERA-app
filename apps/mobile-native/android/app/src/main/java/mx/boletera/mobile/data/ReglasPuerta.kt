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
fun presentacionDePase(r: ResultadoPuerta.Pase, zona: TimeZone = TimeZone.getDefault()): PresentacionPase {
    val titulo = r.accion.titulo
    if (!r.sinRed) return PresentacionPase(titulo, null, titulo, TonoVeredicto.VERDE, null)
    val lista = r.listaMs?.let { "la lista del teléfono (de las ${horaDelDia(it, zona)})" } ?: "la lista del teléfono"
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

/** «6:42 p. m.» en la hora del dispositivo (no en UTC ni en otra zona). */
fun horaDelDia(ms: Long, zona: TimeZone = TimeZone.getDefault()): String = Hora12.formato(ms, zona)

/**
 * Hora del historial: «18:42» si fue hoy; «12 dic · 18:42» si fue otro día (a medianoche el supervisor no se confunde).
 * Siempre en la hora del dispositivo.
 */
fun horaDeHistorial(ms: Long, ahoraMs: Long = System.currentTimeMillis(), zona: TimeZone = TimeZone.getDefault()): String {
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

fun renglonDeHistorial(r: ResultadoPuerta, zona: TimeZone = TimeZone.getDefault()): RenglonHistorial = when (r) {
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
    !hayRed && hayLista -> ChipSenal("Sin señal · validando en el teléfono", TonoVeredicto.AMBAR)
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

/**
 * Aforo «dentro» que se enseña: lo último que dijo el servidor más lo que se ha movido en este teléfono desde entonces.
 * Sin dato del servidor: lo que se recuerda; sin nada, null (se enseña «—»).
 */
fun aforoDentro(servidor: Int?, recordado: Int?, ajusteLocal: Int): Int? =
    (servidor ?: recordado)?.let { (it + ajusteLocal).coerceAtLeast(0) }

// ───────────────────────── Lo que la puerta recuerda ─────────────────────────

/** La función elegida, con lo que hace falta para nombrarla aunque no haya señal para volver a pedirla. */
data class FuncionRecordada(val id: String, val titulo: String, val inicio: String?, val recinto: String?) {
    fun enLinea(): String = listOf(id, titulo, inicio.orEmpty(), recinto.orEmpty()).joinToString("\u001F")

    companion object {
        fun deLinea(linea: String?): FuncionRecordada? {
            val p = linea?.split('\u001F') ?: return null
            if (p.size < 2 || p[0].isBlank() || p[1].isBlank()) return null
            return FuncionRecordada(p[0], p[1], p.getOrNull(2)?.takeIf { it.isNotBlank() }, p.getOrNull(3)?.takeIf { it.isNotBlank() })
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

/** Una fila de «Por puerta»; la de «Este aparato» lleva lo que el servidor aún no cuenta. */
data class FilaDePuertaEnVivo(val nombre: String, val entraron: Int, val salieron: Int, val dentro: Int, val esteAparato: Boolean = false)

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
) {
    /** «Incluye 2 sin confirmar»; null si no hay nada sin confirmar. */
    val rotulo: String? get() = rotuloSinConfirmar(sinConfirmar.total)
}

fun cifrasEnVivo(v: PuertaEnVivo, sinConfirmar: ConteoDeCola): CifrasEnVivo {
    val entradasLocales = sinConfirmar.entradas.coerceAtLeast(0)
    val salidasLocales = sinConfirmar.salidas.coerceAtLeast(0)
    val entraron = v.entraron.coerceAtLeast(0) + entradasLocales
    val salieron = v.salieron.coerceAtLeast(0) + salidasLocales
    val esperados = v.esperados.coerceAtLeast(0)
    val filas = v.porPuerta.map { FilaDePuertaEnVivo(it.nombre, it.entraron, it.salieron, it.dentro) }.toMutableList()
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
    "Entraron ${miles(f.entraron)} · Salieron ${miles(f.salieron)} · Dentro ${if (f.esteAparato) conSigno(f.dentro) else miles(f.dentro)}"
