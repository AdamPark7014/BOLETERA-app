package mx.boletera.mobile.data

import org.json.JSONObject
import java.text.Normalizer
import java.util.Locale

/*
 * «Crear evento» en un recinto con plano: un precio por cada zona del plano, como en el panel web. Las zonas no se escriben, salen de
 * `GET venues/:id/layout?view=summary`; lo que la persona pone es el precio. Ese precio es el que se vende al publicar.
 */

/** Una sección del plano con sus lugares. `slug` vacío: un servidor anterior que todavía no lo manda (se empareja por nombre). */
data class SeccionDelPlano(val slug: String, val nombre: String, val lugares: Int)

data class PlanoParaPrecios(val recintoId: String, val secciones: List<SeccionDelPlano>)

/** Cómo va la lectura del plano del recinto elegido. */
enum class LecturaDelPlano { SIN_PLANO, LEYENDO, FALLO, LISTO }

fun parsePlanoParaPrecios(raw: String, recintoId: String): PlanoParaPrecios {
    val o = JSONObject(raw)
    val lista = (o.optJSONObject("layout") ?: o).optJSONObject("summary")?.optJSONArray("sections")
    val secciones = (0 until (lista?.length() ?: 0)).mapNotNull { i ->
        val s = lista?.optJSONObject(i) ?: return@mapNotNull null
        val nombre = s.optString("name", "").trim().ifEmpty { return@mapNotNull null }
        SeccionDelPlano(if (s.isNull("slug")) "" else s.optString("slug", "").trim(), nombre, s.optInt("capacity", 0))
    }
    return PlanoParaPrecios(recintoId, secciones)
}

/** ¿Las zonas del borrador salieron del plano? Entonces solo se les pone precio. */
val BorradorDeEvento.preciosPorPlano: Boolean get() = zonas.isNotEmpty() && zonas.all { it.seccion != null }

private fun llano(texto: String): String =
    Normalizer.normalize(texto, Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "").lowercase(Locale.ROOT)
        .replace(Regex("[^a-z0-9]+"), " ").trim()

/** «Gradería 1er nivel · 104» → «Gradería 1er nivel». */
private fun familia(nombre: String): String = nombre.substringBefore(" · ")

/**
 * Pone en el borrador las zonas del plano y conserva los precios que ya había: por sección, por nombre («VIP») o, si solo había un precio
 * general, ese para todas. Un precio del cartel que no es de ninguna zona no se tira: queda escrito en la nota.
 * Una gira que ya trae funciones en otros recintos se queda con sus zonas escritas: cada recinto tiene las suyas.
 */
fun conZonasDelPlano(b: BorradorDeEvento, plano: PlanoParaPrecios?): BorradorDeEvento {
    val secciones = plano?.takeIf { it.recintoId == b.recintoId }?.secciones.orEmpty()
    if (secciones.sumOf { it.lugares } <= 0) {
        return if (b.preciosPorPlano) b.copy(zonas = listOf(ZonaDeBorrador("General", 0.0, null))) else b
    }
    if (!b.preciosPorPlano && b.funciones.any { it.recintoId.isNotBlank() && it.recintoId != b.recintoId }) return b

    val veniaDelPlano = b.preciosPorPlano
    val conPrecio = b.zonas.filter { it.precio > 0 }
    val usadas = mutableSetOf<ZonaDeBorrador>()
    fun precioDe(s: SeccionDelPlano): Double {
        val z = conPrecio.firstOrNull { !it.seccion.isNullOrEmpty() && it.seccion == s.slug }
            ?: conPrecio.firstOrNull { llano(it.nombre) == llano(s.nombre) }
            ?: conPrecio.firstOrNull { !veniaDelPlano && llano(it.nombre) == llano(familia(s.nombre)) }
        if (z != null) usadas += z
        return z?.precio ?: 0.0
    }
    var zonas = secciones.map { ZonaDeBorrador(it.nombre, precioDe(it), it.lugares.takeIf { n -> n > 0 }, it.slug) }
    var nota = b.notaDePrecios
    if (!veniaDelPlano) {
        val sueltas = conPrecio.filter { it !in usadas }
        if (usadas.isEmpty() && sueltas.size == 1) {
            zonas = zonas.map { it.copy(precio = sueltas[0].precio) }
        } else if (sueltas.isNotEmpty()) {
            val leidas = "No son zonas de este recinto: " + sueltas.joinToString(", ") { "${it.nombre} ${Dinero.pesosAuto(it.precio)}" } + "."
            nota = if (nota.isBlank()) leidas else "$nota\n$leidas"
        }
    }
    return if (zonas == b.zonas) b else b.copy(zonas = zonas, notaDePrecios = nota)
}

/** Un campo de precio: una zona, o varias secciones de la misma familia que se cobran igual. `indices` son sus lugares en `zonas`. */
data class GrupoDePrecio(val etiqueta: String, val indices: List<Int>, val lugares: Int, val precio: Double)

private fun porFamilia(zonas: List<ZonaDeBorrador>): Collection<List<Int>> =
    zonas.indices.groupBy { familia(zonas[it].nombre) }.values

/** Un solo campo por familia («Gradería · 104», «Gradería · 105»…), salvo que se pidan separadas o ya lleven precios distintos. */
fun gruposDePrecio(zonas: List<ZonaDeBorrador>, separadas: Boolean): List<GrupoDePrecio> {
    val familias = porFamilia(zonas)
    val aparte = separadas || familias.any { g -> g.map { zonas[it].precio }.distinct().size > 1 }
    val partes = if (aparte) zonas.indices.map { listOf(it) } else familias
    return partes.map { g ->
        val primera = zonas[g.first()]
        GrupoDePrecio(
            etiqueta = if (g.size == 1) primera.nombre else "${familia(primera.nombre)} (${g.size} secciones)",
            indices = g,
            lugares = g.sumOf { zonas[it].cupo ?: 0 },
            precio = primera.precio,
        )
    }
}

fun sePuedenSeparar(zonas: List<ZonaDeBorrador>, separadas: Boolean): Boolean = gruposDePrecio(zonas, separadas).size < zonas.size

fun ponerPrecio(b: BorradorDeEvento, indices: List<Int>, precio: Double): BorradorDeEvento {
    val cuales = indices.toSet()
    return b.copy(zonas = b.zonas.mapIndexed { i, z -> if (i in cuales) z.copy(precio = precio) else z })
}

/** El precio que se ofrece copiar a las zonas que faltan: el primero ya escrito, si hay más de dos campos y todavía falta alguno. */
fun precioParaLasDemas(grupos: List<GrupoDePrecio>): Double? =
    grupos.firstOrNull { it.precio > 0 }?.precio?.takeIf { grupos.size > 2 && grupos.any { g -> g.precio <= 0 } }

fun ponerEnLasQueFaltan(b: BorradorDeEvento, precio: Double): BorradorDeEvento =
    ponerPrecio(b, b.zonas.indices.filter { b.zonas[it].precio <= 0 }, precio)

/** Lo que falta en los precios de un recinto con plano: una falta por campo, en el lugar de su primera sección. */
internal fun faltasDePrecios(b: BorradorDeEvento): List<FaltaDelBorrador> =
    gruposDePrecio(b.zonas, separadas = false).filter { it.precio <= 0 }
        .map { FaltaDelBorrador(CampoDelBorrador.ZONAS, "Falta el precio de «${it.etiqueta}».", it.indices.first()) }
