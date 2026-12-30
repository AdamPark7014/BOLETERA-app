package mx.boletera.mobile.data

import org.json.JSONObject
import kotlin.math.hypot

/*
 * El plano 2D de la página de un recinto: solo se mira. Los nombres de zona y los colores son los de la web
 * (`lib/tienda/zonas-recinto.ts` y `PlanoRecinto.tsx`); si cambian allá, cambian aquí y en `PlanoDeRecinto.swift`.
 */

/** Una zona de la leyenda; `tono` es su lugar en `BtMapa.Zonas` (se repiten si hay más zonas que tonos). */
data class ZonaDelPlano(val nombre: String, val tono: Int)

class PlanoDeRecinto(
    val mapa: MapaRecinto,
    /** De la más cara a la más barata. */
    val zonas: List<ZonaDelPlano>,
    /** El tono de cada sección, en el orden de `mapa.secciones`. */
    val tonos: IntArray,
    /** Las butacas de cada sección como x0, y0, x1, y1…; null si la sección no trae butacas. */
    val butacas: List<FloatArray?>,
    /** Lugar libre alrededor de una butaca: de ahí sale el tamaño de su cuadrito. */
    val pasoDeButaca: Float,
)

private val LADO_DE_ZONA = Regex("\\s+(derech[oa]|izquierd[oa])$", RegexOption.IGNORE_CASE)
private val CENTRO_DE_ZONA = Regex("\\s+central$", RegexOption.IGNORE_CASE)
private val NUMERO_DE_SECCION = Regex("\\s+\\d{2,4}$")

/** «Nivel 300 · 301» y «Platea 103» son «Nivel 300» y «Platea». */
private fun sinSeccion(nombre: String): String {
    val partes = nombre.split(" · ")
    return if (partes.getOrNull(1)?.firstOrNull()?.let { it in '0'..'9' } == true) partes[0] else partes[0].replace(NUMERO_DE_SECCION, "")
}

/**
 * De cada sección a su zona: «Luneta Derecha», «Luneta Izquierda» y «Luneta Central» son «Luneta»; un «Balcón Central» sin lados
 * con el mismo nombre se queda como está.
 */
internal fun zonasDeRecinto(nombres: List<String>): (String) -> String {
    val conLados = nombres.map(::sinSeccion).filter { LADO_DE_ZONA.containsMatchIn(it) }.map { it.replace(LADO_DE_ZONA, "").lowercase() }.toSet()
    return { nombre ->
        val zona = sinSeccion(nombre)
        val base = zona.replace(CENTRO_DE_ZONA, "")
        when {
            LADO_DE_ZONA.containsMatchIn(zona) -> zona.replace(LADO_DE_ZONA, "")
            base.lowercase() in conLados -> base
            else -> zona
        }
    }
}

/**
 * La distancia de una butaca a su vecina más cercana, sea de su fila, de la de atrás o de su mesa: el paso que declara el plano a
 * veces es otro y los cuadritos salían como un manchón. Se mide en una muestra.
 */
private fun pasoReal(butacas: List<FloatArray?>, declarado: Float): Float {
    val cada = maxOf(1, (butacas.sumOf { (it?.size ?: 0) / 2 } + 399) / 400)
    val saltos = ArrayList<Float>()
    for (b in butacas) {
        if (b == null) continue
        for (i in 0 until b.size / 2 step cada) {
            var cerca = Float.MAX_VALUE
            for (j in 0 until b.size / 2) {
                val d = hypot(b[i * 2] - b[j * 2], b[i * 2 + 1] - b[j * 2 + 1])
                if (d > 0.5f && d < cerca) cerca = d
            }
            if (cerca < Float.MAX_VALUE) saltos += cerca
        }
    }
    saltos.sort()
    return saltos.getOrNull(saltos.size / 4) ?: declarado
}

/** null si el mapa no trae nada que dibujar. Un recinto grande pesa varios MB: llamar fuera del hilo de la pantalla. */
fun planoDeRecinto(snapshot: JSONObject?): PlanoDeRecinto? {
    val mapa = parseMapaRecinto(snapshot, conPistas = true) ?: return null
    val zonaDe = zonasDeRecinto(mapa.secciones.map { it.nombre })
    val rangos = mapa.secciones.mapNotNull { it.rangoDePrecio }.distinct().sorted()
    val tonoDe = LinkedHashMap<String, Int>()
    for (s in mapa.secciones.sortedBy { it.rangoDePrecio ?: Int.MAX_VALUE }) {
        val zona = zonaDe(s.nombre)
        if (zona in tonoDe) continue
        tonoDe[zona] = rangos.indexOf(s.rangoDePrecio ?: -1).takeIf { it >= 0 } ?: tonoDe.size
    }
    val butacas = mapa.secciones.map { s ->
        s.asientos?.takeIf { it.cantidad > 0 }?.let { a -> FloatArray(a.cantidad * 2) { k -> if (k % 2 == 0) a.xs[k / 2] else a.ys[k / 2] } }
    }
    return PlanoDeRecinto(
        mapa = mapa,
        zonas = tonoDe.map { (nombre, tono) -> ZonaDelPlano(nombre, tono) },
        tonos = IntArray(mapa.secciones.size) { tonoDe.getValue(zonaDe(mapa.secciones[it].nombre)) },
        butacas = butacas,
        pasoDeButaca = pasoReal(butacas, mapa.pasoAsiento),
    )
}
