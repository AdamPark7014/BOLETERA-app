package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.esMarcaDeAdmisionGeneral
import mx.boletera.mobile.ui.comprador.celdasBoleto

/**
 * La lógica pura del Boleto v4 (maqueta 06): los textos de la barra, del anillo del QR y del titular, y cómo se parte el nombre del
 * evento en título y subtítulo. Solo presentación: el QR se firma y se renueva en el teléfono (`RotatingTicketCode`), igual que siempre.
 */
object V4BoletoLogica {
    /** Los segundos que faltan para que el anillo pase a ámbar: el código está por cambiar. */
    const val SEGUNDOS_DE_AVISO = 3

    /** «Platea baja · Fila F»: zona y fila (sin el asiento, que va en su celda). Sin ninguna va el texto completo de siempre. */
    fun ubicacionCorta(zona: String?, fila: String?, respaldo: String): String {
        // Boleto de piso: «Fila GENERAL» no dice nada; dice solo «Admisión general» (con la zona si la zona dice algo).
        if (esMarcaDeAdmisionGeneral(fila?.trim()?.takeIf { it.isNotEmpty() })) {
            val z = zona?.trim()?.takeIf { it.isNotEmpty() && !esMarcaDeAdmisionGeneral(it) }
            return if (z != null) "$z · Admisión general" else "Admisión general"
        }
        val partes = listOfNotNull(
            zona?.trim()?.takeIf { it.isNotEmpty() },
            fila?.trim()?.takeIf { it.isNotEmpty() }?.let { "Fila $it" },
        )
        return if (partes.isEmpty()) respaldo else partes.joinToString(" · ")
    }

    /**
     * Las celdas de zona, fila y asiento del boleto. Un boleto de piso (fila «GENERAL», «GA»…) no tiene butaca: en lugar de
     * «Fila GENERAL · Asiento 1» lleva solo «Admisión general» (y la zona si dice algo: «Pista»). Lo demás, como siempre.
     */
    fun celdas(zona: String?, fila: String?, asiento: String?, puerta: String?, tipoComprador: String?): List<Pair<String, String>> {
        val f = fila?.trim().orEmpty()
        if (f.isEmpty() || !esMarcaDeAdmisionGeneral(f)) return celdasBoleto(zona, fila, asiento, puerta, tipoComprador)
        val z = zona?.trim()?.takeIf { it.isNotEmpty() && !esMarcaDeAdmisionGeneral(it) }
        val celdas = mutableListOf<Pair<String, String>>()
        if (z != null) celdas += "Zona" to z
        celdas += (if (z != null) "Acceso" else "Entrada") to "Admisión general"
        if (celdas.size < 3) puerta?.trim()?.takeIf { it.isNotEmpty() }?.let { celdas += "Puerta" to it }
        if (celdas.size < 3) tipoComprador?.trim()?.takeIf { it.isNotEmpty() }?.let { celdas += "Tipo" to it }
        return celdas
    }

    /** Lo que queda de la ventana del código, de 0 a 1 (1 = recién cambió). El anillo se vacía con esto. */
    fun avance(milisRestantes: Long, segundosTotales: Int): Float {
        if (segundosTotales <= 0) return 0f
        return (milisRestantes / (segundosTotales * 1000f)).coerceIn(0f, 1f)
    }

    /** Los segundos que se dicen: redondeados hacia arriba (a 14 001 ms faltan «15 s», nunca «0 s»). */
    fun segundosQueFaltan(milisRestantes: Long): Int = ((milisRestantes + 999L) / 1000L).toInt().coerceAtLeast(1)

    fun porVencer(segundos: Int): Boolean = segundos <= SEGUNDOS_DE_AVISO

    /** La línea de conexión que acompaña a «En vivo». */
    fun conexion(sincronizada: Boolean): String = if (sincronizada) "funciona sin internet" else "Sin conexión · copia guardada"

    /** Lo que dice el boleto bajo su código cuando ya sirve para la puerta. */
    fun listo(sincronizada: Boolean): String = if (sincronizada) "Listo para entrar, con o sin señal" else conexion(false)

    /** Lo que lee TalkBack de la línea «En vivo». */
    fun vozDelEstado(segundos: Int, sincronizada: Boolean): String =
        "En vivo. Se renueva en $segundos segundos. " + if (sincronizada) "Funciona sin internet." else "Sin conexión, copia guardada."

    /** El titular que se muestra: el del boleto, el de la sesión o, si no hay ninguno, «Titular de la cuenta». */
    fun titular(holderName: String?, respaldo: String?): String =
        holderName?.trim()?.takeIf { it.isNotEmpty() } ?: respaldo?.trim()?.takeIf { it.isNotEmpty() } ?: "Titular de la cuenta"

    /** El tipo de boleto solo se enseña si dice algo que la zona y la admisión general no dicen ya. */
    fun tipoVisible(tipo: String?, zona: String?): String? {
        val t = tipo?.trim()?.takeIf { it.isNotEmpty() } ?: return null
        val minusculas = t.lowercase()
        if (minusculas == "general" || minusculas == "admisión general" || minusculas == "admision general") return null
        if (zona?.trim()?.equals(t, ignoreCase = true) == true) return null
        return t
    }

    /** «Daniel Boaventura · En Casa Tour» → («Daniel Boaventura», «En Casa Tour»). Sin separador claro, todo es el título. */
    fun partirTitulo(titulo: String): Pair<String, String?> {
        val limpio = titulo.trim()
        for (separador in listOf(" · ", " — ", " – ", " - ")) {
            val corte = limpio.indexOf(separador)
            if (corte < 0) continue
            val principal = limpio.substring(0, corte).trim()
            val resto = limpio.substring(corte + separador.length).trim()
            if (principal.isNotEmpty() && resto.isNotEmpty()) return principal to resto
        }
        return limpio to null
    }

    /** Lo que lee TalkBack de los puntos del carrusel. */
    fun pistaDeDeslizar(actual: Int, total: Int): String =
        if (total > 1) "Boleto $actual de $total. Desliza para ver los demás." else "Tu boleto"
}
