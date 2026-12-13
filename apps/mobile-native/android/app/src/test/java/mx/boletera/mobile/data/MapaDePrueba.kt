package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/**
 * Un recinto de mentira con la misma forma que el `snapshotData` del API: escenario arriba, dos niveles, una platea
 * con tres filas de cinco asientos, un palco con dos asientos, una pista sin asientos (con polígono dibujado) y una
 * sección sin nada que dibujar. Los números están pensados para que las cuentas de las pruebas salgan a mano.
 */
object MapaDePrueba {
    const val PASO = 22f

    fun asiento(id: String, fila: String, numero: Int, x: Double, y: Double, palco: Int = 0, restringido: Boolean = false): JSONObject =
        JSONObject()
            .put("id", id).put("x", x).put("y", y).put("row", fila).put("label", "$fila-$numero")
            .apply {
                if (palco > 0) put("metadata", JSONObject().put("box", palco))
                if (restringido) put("visibility", JSONObject().put("restrictedView", true))
            }

    /** `filas` filas de `porFila` asientos, la primera en (x0, y0); cada fila 38 unidades más abajo. */
    fun asientos(prefijo: String, filas: Int, porFila: Int, x0: Double, y0: Double): JSONArray {
        val arr = JSONArray()
        for (f in 0 until filas) {
            val letra = ('A' + f).toString()
            for (n in 1..porFila) arr.put(asiento("$prefijo-$letra-$n", letra, n, x0 + (n - 1) * PASO, y0 + f * 38.0))
        }
        return arr
    }

    fun seccion(slug: String, nombre: String, nivel: String, asientos: JSONArray? = null): JSONObject =
        JSONObject().put("id", "sec-$slug").put("name", nombre).put("slug", slug).put("levelId", nivel)
            .put("seatPitch", PASO.toDouble()).put("rowPitch", 38).apply { if (asientos != null) put("seats", asientos) }

    fun snapshot(tipoEscenario: String = "stage"): JSONObject {
        val platea = seccion("platea-1", "Platea 1", "n1", asientos("p1", 3, 5, 100.0, 300.0))
        val palco = seccion("palco-1", "Palco 1", "n2", JSONArray().apply {
            put(asiento("pa-P-1", "P", 1, 400.0, 150.0, palco = 1, restringido = true))
            put(asiento("pa-P-2", "P", 2, 422.0, 150.0, palco = 1))
        })
        val pista = seccion("pista", "Pista general", "n1").put("capacity", 500).put(
            "shape",
            JSONObject().put(
                "points",
                JSONArray("[[100,120],[300,120],[300,240],[100,240]]"),
            ),
        )
        val vacia = seccion("sin-forma", "Sin forma", "n1")
        return JSONObject()
            .put(
                "venue",
                JSONObject()
                    .put("stage", JSONObject().put("x", 100).put("y", 20).put("width", 200).put("depth", 60).put("kind", tipoEscenario))
                    .put(
                        "levels",
                        JSONArray()
                            .put(JSONObject().put("id", "n1").put("name", "Nivel 1").put("zIndex", 0))
                            .put(JSONObject().put("id", "n2").put("name", "Nivel 2").put("zIndex", 1)),
                    ),
            )
            .put("sections", JSONArray().put(platea).put(palco).put(pista).put(vacia))
    }

    fun mapa(tipoEscenario: String = "stage"): MapaRecinto = parseMapaRecinto(snapshot(tipoEscenario))!!
}
