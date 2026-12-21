package mx.boletera.mobile.data

import java.util.Calendar
import java.util.TimeZone
import org.json.JSONObject

/*
 * Ventas cruzadas del evento para el promotor: cada zona contra canal, tipo de comprador o día, en boletos o en dinero.
 * `GET promoter/events/:eventId/sales-matrix` (promoter-portal.controller.ts; roles PROMOTER, ADMIN y SUPER_ADMIN):
 *   { eventId, zones: [{ offerId, name, price, capacity }],
 *     cells: [{ offerId, day (AAAA-MM-DD, hora de México), channel, buyerType, tickets, revenue, orders }] }
 * Solo boletos e importe de boletos (sin cargo por servicio ni comisión) y sin cortesías ni reventa. La cuenta de cada celda la
 * hace el API; aquí solo se agrupa (igual que la web: `apps/admin/components/event-numbers/SalesMatrix.tsx`) y se pinta.
 */

data class ZonaDeMatriz(val id: String, val nombre: String, val precio: Double, val cupo: Int?)

data class CeldaDeMatriz(
    val zonaId: String,
    val dia: String,
    val canal: String,
    val tipo: String,
    val boletos: Int,
    val ingreso: Double,
    val ordenes: Int,
)

data class MatrizDeVentas(val zonas: List<ZonaDeMatriz>, val celdas: List<CeldaDeMatriz>) {
    val boletosTotales: Int get() = celdas.sumOf { it.boletos }

    /** Sin ventas no hay nada que cruzar: la sección no aparece (como «Por tipo de comprador»). */
    val seMuestra: Boolean get() = boletosTotales > 0
}

internal fun parseMatrizDeVentas(raw: String): MatrizDeVentas {
    val o = JSONObject(raw)
    val zArr = o.optJSONArray("zones")
    val cArr = o.optJSONArray("cells")
    val zonas = if (zArr == null) emptyList() else (0 until zArr.length()).mapNotNull { i ->
        val z = zArr.optJSONObject(i) ?: return@mapNotNull null
        val id = z.optStringOrNull("offerId") ?: return@mapNotNull null
        ZonaDeMatriz(
            id = id,
            nombre = z.optStringOrNull("name") ?: "Sin nombre",
            precio = z.optDouble("price", 0.0).let { if (it.isNaN()) 0.0 else it },
            cupo = if (z.isNull("capacity")) null else z.optInt("capacity"),
        )
    }
    val celdas = if (cArr == null) emptyList() else (0 until cArr.length()).mapNotNull { i ->
        val c = cArr.optJSONObject(i) ?: return@mapNotNull null
        CeldaDeMatriz(
            zonaId = c.optStringOrNull("offerId") ?: return@mapNotNull null,
            dia = c.optStringOrNull("day") ?: return@mapNotNull null,
            canal = c.optStringOrNull("channel") ?: "",
            tipo = c.optStringOrNull("buyerType") ?: "General",
            boletos = c.optInt("tickets"),
            ingreso = c.optDouble("revenue", 0.0).let { if (it.isNaN()) 0.0 else it },
            ordenes = c.optInt("orders"),
        )
    }
    return MatrizDeVentas(zonas, celdas)
}

enum class DimensionDeMatriz(val titulo: String, val descripcion: String) {
    CANAL("Canal", "canal de venta"),
    TIPO("Tipo", "tipo de comprador"),
    DIA("Día", "día"),
}

enum class UnidadDeMatriz(val titulo: String) { BOLETOS("Boletos"), DINERO("Dinero") }

/** Una columna del cruce (un canal, un tipo o un día) con lo que sumó en la unidad elegida. */
data class ColumnaDeMatriz(val clave: String, val etiqueta: String, val total: Double)

/** Una zona (o familia de zonas) con lo que sumó y su reparto por columna, en el mismo orden que las columnas. */
data class FilaDeMatriz(
    val zona: String,
    val total: Double,
    val porColumna: List<Double>,
    val aforo: Int,
    val vendidos: Int,
    val precio: Double,
)

data class TablaDeMatriz(
    val columnas: List<ColumnaDeMatriz>,
    val filas: List<FilaDeMatriz>,
    val total: Double,
    /** Si todo cayó en una sola columna (un solo canal, un solo tipo, un solo día), cuál: se dice con palabras y no se pinta. */
    val unica: ColumnaDeMatriz?,
    val boletos: Int,
    val ingreso: Double,
)

/**
 * «Platea 103 · Visibilidad limitada» y «Nivel 300 · 301» juntan en «Platea» y «Nivel 300»: la misma regla de la web, para que
 * un teléfono y la computadora cuenten las mismas zonas.
 */
fun familiaDeZona(nombre: String): String {
    val partes = nombre.split(" · ").filter { !Regex("visibilidad|vista (limitada|parcial)", RegexOption.IGNORE_CASE).containsMatchIn(it) }
    if (partes.size > 1) return partes.dropLast(1).joinToString(" · ")
    val primera = partes.firstOrNull() ?: nombre
    val m = Regex("^(.*\\D)\\s+\\d{2,4}[A-Z]?$").find(primera)
    return m?.groupValues?.get(1)?.trim() ?: primera
}

/** Los canales con la misma palabra que la web del promotor («En línea», no «Web»). */
fun etiquetaDeCanalDeMatriz(canal: String): String = when (canal.uppercase()) {
    "WEB" -> "En línea"
    "MOBILE" -> "App"
    "TAQUILLA" -> "Taquilla"
    "PHONE" -> "Teléfono"
    "ADMIN" -> "Oficina"
    "PROMOTER" -> "Promotor"
    "CORPORATE" -> "Empresas"
    "API" -> "Aliados"
    "AFFILIATE" -> "Afiliados"
    "INVITATION" -> "Invitación"
    "VIP" -> "VIP"
    "" -> "Sin canal"
    else -> canal.lowercase().replaceFirstChar { it.uppercase() }
}

private val SEMANA = listOf("domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado")
private val MESES = listOf(
    "enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
)

/**
 * «lun 15 dic»; con `largo`, «lunes 15 de diciembre». Si el texto no es una fecha («AAAA-MM-DD»), se deja tal cual.
 * Sin `java.time`: la app llega a Android 7 (API 24) y ahí no existe sin desugaring.
 */
fun etiquetaDeDiaDeMatriz(dia: String, largo: Boolean = false): String {
    val partes = dia.take(10).split("-")
    if (partes.size != 3) return dia
    val anio = partes[0].toIntOrNull() ?: return dia
    val mes = partes[1].toIntOrNull()?.takeIf { it in 1..12 } ?: return dia
    val numero = partes[2].toIntOrNull()?.takeIf { it in 1..31 } ?: return dia
    val cal = Calendar.getInstance(TimeZone.getTimeZone("UTC")).apply {
        clear()
        set(anio, mes - 1, numero)
    }
    val semana = SEMANA[cal.get(Calendar.DAY_OF_WEEK) - 1]
    val nombreDelMes = MESES[mes - 1]
    return if (largo) "$semana $numero de $nombreDelMes" else "${semana.take(3)} $numero ${nombreDelMes.take(3)}"
}

/** Cuántos días se enseñan al cruzar por día: los últimos (la web hace lo mismo). */
const val DIAS_DE_LA_MATRIZ = 7

/**
 * Agrupa las celdas del API en la tabla que se ve: una fila por familia de zonas (también las que no han vendido: saber cuál va
 * en cero es el dato) y una columna por canal, tipo de comprador o día. `zonasDelResumen` trae aforo y vendidos de cada zona
 * (el boleto es la verdad: incluye lo vendido fuera de línea y las cortesías).
 *
 * Canal y tipo: las columnas van de la que más boletos vendió a la que menos. Día: los últimos [DIAS_DE_LA_MATRIZ], del más
 * viejo al más nuevo, y los totales cuentan solo esos días para que la suma de la fila cuadre con lo que se ve.
 */
fun tablaDeMatriz(
    m: MatrizDeVentas,
    dimension: DimensionDeMatriz,
    unidad: UnidadDeMatriz,
    zonasDelResumen: List<ZonaResumen> = emptyList(),
): TablaDeMatriz {
    val familiaDe = m.zonas.associate { it.id to familiaDeZona(it.nombre) }
    fun clave(c: CeldaDeMatriz) = when (dimension) {
        DimensionDeMatriz.CANAL -> c.canal
        DimensionDeMatriz.TIPO -> c.tipo
        DimensionDeMatriz.DIA -> c.dia
    }
    fun valor(boletos: Int, ingreso: Double) = if (unidad == UnidadDeMatriz.BOLETOS) boletos.toDouble() else ingreso

    // Qué columnas hay y cuáles se enseñan.
    val boletosPorClave = LinkedHashMap<String, Int>()
    for (c in m.celdas) boletosPorClave[clave(c)] = (boletosPorClave[clave(c)] ?: 0) + c.boletos
    val claves = when (dimension) {
        DimensionDeMatriz.DIA -> boletosPorClave.keys.sorted().takeLast(DIAS_DE_LA_MATRIZ)
        else -> boletosPorClave.entries.sortedByDescending { it.value }.map { it.key }
    }
    val visibles = claves.toSet()
    val celdas = m.celdas.filter { clave(it) in visibles }

    // Aforo y vendidos por familia.
    class Meta(var aforo: Int = 0, var vendidos: Int = 0, var precio: Double = 0.0)
    val metas = LinkedHashMap<String, Meta>()
    if (zonasDelResumen.isNotEmpty()) {
        for (z in zonasDelResumen) {
            val meta = metas.getOrPut(familiaDeZona(z.nombre)) { Meta() }
            meta.aforo += z.capacidad
            meta.vendidos += z.vendidos
            meta.precio = maxOf(meta.precio, z.precio)
        }
    } else {
        for (z in m.zonas) {
            val meta = metas.getOrPut(familiaDeZona(z.nombre)) { Meta() }
            meta.aforo += z.cupo ?: 0
            meta.precio = maxOf(meta.precio, z.precio)
        }
        for (c in celdas) metas.getOrPut(familiaDe[c.zonaId] ?: "Otra zona") { Meta() }.vendidos += c.boletos
    }

    // Suma de cada familia por columna.
    val porFamilia = LinkedHashMap<String, MutableMap<String, DoubleArray>>() // clave -> [boletos, ingreso]
    for (c in celdas) {
        val familia = familiaDe[c.zonaId] ?: "Otra zona"
        val fila = porFamilia.getOrPut(familia) { LinkedHashMap() }
        val suma = fila.getOrPut(clave(c)) { DoubleArray(2) }
        suma[0] += c.boletos.toDouble()
        suma[1] += c.ingreso
    }

    val totalesDeColumna = claves.associateWith { k ->
        val b = celdas.filter { clave(it) == k }
        valor(b.sumOf { it.boletos }, b.sumOf { it.ingreso })
    }
    val columnas = claves.map { k ->
        ColumnaDeMatriz(
            k,
            when (dimension) {
                DimensionDeMatriz.CANAL -> etiquetaDeCanalDeMatriz(k)
                DimensionDeMatriz.TIPO -> k
                DimensionDeMatriz.DIA -> etiquetaDeDiaDeMatriz(k)
            },
            totalesDeColumna.getValue(k),
        )
    }

    val nombres = LinkedHashSet<String>().apply { addAll(metas.keys); addAll(porFamilia.keys) }
    val filas = nombres.map { familia ->
        val meta = metas[familia] ?: Meta()
        val celdasDeFila = porFamilia[familia].orEmpty()
        val porColumna = claves.map { k -> celdasDeFila[k]?.let { valor(it[0].toInt(), it[1]) } ?: 0.0 }
        FilaDeMatriz(
            zona = familia,
            total = porColumna.sum(),
            porColumna = porColumna,
            aforo = meta.aforo,
            vendidos = meta.vendidos,
            precio = meta.precio,
        )
    }.sortedWith(
        // La que más dinero dejó primero; a igual dinero, la más cara. Las que van en cero quedan al final, a la vista.
        compareByDescending<FilaDeMatriz> { f -> celdas.filter { (familiaDe[it.zonaId] ?: "Otra zona") == f.zona }.sumOf { it.ingreso } }
            .thenByDescending { it.precio },
    )

    return TablaDeMatriz(
        columnas = columnas,
        filas = filas,
        total = columnas.sumOf { it.total },
        unica = if (columnas.size == 1) columnas.first() else null,
        boletos = celdas.sumOf { it.boletos },
        ingreso = celdas.sumOf { it.ingreso },
    )
}
