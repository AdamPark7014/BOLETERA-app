package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.PosBoletoOrden
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.lugarLegible
import mx.boletera.mobile.ui.mapa.EstiloPlano
import mx.boletera.mobile.ui.mapa.tramoDe
import mx.boletera.mobile.ui.mapa.tramosDePrecio

/*
 * Lógica pura de Taquilla para el diseño v4 (21-12-2026): nada de Compose, para probarla sin el teléfono. Solo cambia cómo se
 * DICE lo que ya sabe la app; el dinero, los permisos y las llamadas no se tocan.
 */

/** Una línea de lugar de una orden: lo que se dice («General · 2 boletos») y los códigos de los boletos que cubre. */
class LugarDeEntrega(val texto: String, val codigos: List<String>)

private val LUGAR_CRUDO = Regex("^(.+)-([^-\\s]+)-([^-\\s]+)$")

/** Una «fila» que en realidad es la zona entera: GA, GENERAL o el nombre de la propia zona. No hay butaca que decir. */
internal fun esFilaGeneral(zona: String, fila: String): Boolean =
    fila.equals("GA", ignoreCase = true) || fila.equals("GENERAL", ignoreCase = true) || fila.equals(zona.trim(), ignoreCase = true)

private fun cuantosBoletos(n: Int): String = if (n == 1) "1 boleto" else "$n boletos"

/**
 * Los lugares de una orden como se dicen en ventanilla. Un boleto con butaca va en su línea («Platea 104 · Fila C · Asiento 3»).
 * Los de una zona sin butacas se juntan por zona: «General · 2 boletos», no «Fila GENERAL · Asiento 6» una vez por boleto.
 */
fun lugaresDeEntrega(boletos: List<PosBoletoOrden>): List<LugarDeEntrega> {
    val salida = ArrayList<LugarDeEntrega>()
    val generales = LinkedHashMap<String, MutableList<String>>()
    // Para conservar el orden de aparición, cada zona general deja un hueco (null) en `salida` que se rellena al final.
    val huecos = ArrayList<String?>()
    for (b in boletos) {
        val t = b.lugar.trim()
        val m = LUGAR_CRUDO.matchEntire(t)
        val zonaGeneral = when {
            t.isEmpty() || t.equals("GA", ignoreCase = true) -> "Entrada general"
            m != null && esFilaGeneral(m.groupValues[1], m.groupValues[2]) -> m.groupValues[1].trim()
            else -> null
        }
        if (zonaGeneral != null) {
            if (zonaGeneral !in generales) {
                generales[zonaGeneral] = ArrayList()
                huecos.add(zonaGeneral)
            }
            generales.getValue(zonaGeneral).add(b.codigo)
        } else {
            huecos.add(null)
            salida.add(LugarDeEntrega(lugarLegible(b.lugar), listOf(b.codigo)))
        }
    }
    val resultado = ArrayList<LugarDeEntrega>()
    var siguienteConButaca = 0
    for (h in huecos) {
        if (h == null) {
            resultado.add(salida[siguienteConButaca++])
        } else {
            val codigos = generales.getValue(h)
            resultado.add(LugarDeEntrega("$h · ${cuantosBoletos(codigos.size)}", codigos))
        }
    }
    return resultado
}

/** El resumen de una orden en una línea: «General · 2 boletos, Platea 104 · Fila C · Asiento 3». */
fun resumenDeEntrega(boletos: List<PosBoletoOrden>): String =
    if (boletos.isEmpty()) "Sin boletos" else lugaresDeEntrega(boletos).joinToString(", ") { it.texto }

/**
 * El color de una zona de Vender: el MISMO que tiene en el plano de «Elegir lugar exacto» (mismos tramos de precio y misma rampa
 * del evento), para que «VIP» sea del mismo tono en la lista y en el recinto. Una zona agotada va en gris.
 */
fun colorDeZonaDeVenta(todas: List<PosOferta>, oferta: PosOferta, estilo: EstiloPlano): Long {
    if (oferta.agotada) return estilo.agotadaBorde
    val tramos = tramosDePrecio(todas.filter { !it.agotada }.map { it.precio }, estilo)
    val i = tramoDe(tramos, oferta.precio)
    return if (i in tramos.indices) tramos[i].color else estilo.sinDato
}

/**
 * Cuánto de la zona sigue libre (0 a 1) para la barra de disponibles: lo libre contra el total de la oferta (`totalQuantity`).
 * SIN total no hay barra (null): no se inventa un aforo ni se compara contra otra zona; el texto «N disponibles» sigue diciendo lo
 * que sí se sabe. Con total, la barra nunca baja de 0.04 mientras queden lugares, para que se vea que no está agotada.
 */
fun fraccionDisponible(oferta: PosOferta): Float? {
    val total = oferta.total?.takeIf { it > 0 } ?: return null
    val libres = oferta.libres ?: return null
    if (libres <= 0) return 0f
    return (libres.toFloat() / total).coerceIn(0.04f, 1f)
}

/** ¿Quedan pocos? (la barra y la cifra pasan a ámbar). Con total conocido, el 15 % o menos; sin él, 20 o menos, como siempre. */
fun quedanPocos(oferta: PosOferta): Boolean {
    val libres = oferta.libres ?: return false
    if (libres <= 0) return false
    val total = oferta.total?.takeIf { it > 0 }
    return if (total != null) libres.toFloat() / total <= 0.15f else libres <= 20
}
