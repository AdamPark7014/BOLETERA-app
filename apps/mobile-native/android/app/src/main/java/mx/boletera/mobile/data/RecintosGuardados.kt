package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

/*
 * La lista de recintos guardada en el teléfono (21-12-2026, maqueta 130): con la última lista que se vio, abrir Recintos sin señal
 * no deja la pantalla vacía. Solo lo puro (texto ↔ lista); el archivo lo maneja `ListaGuardada` en la pantalla.
 * Se guarda lo que `GET admin/venues` ya devolvió, nada más: ningún dato nuevo ni inventado.
 */

private const val VERSION_GUARDADA = 1

/** La lista de recintos como texto para guardar. */
fun recintosATexto(lista: List<Recinto>): String {
    val arr = JSONArray()
    for (r in lista) {
        arr.put(
            JSONObject()
                .put("id", r.id).put("n", r.nombre).put("s", r.slug).put("c", r.ciudad)
                .put("a", r.aforo).put("e", r.eventos).put("z", r.zonas)
                .put("m", r.estadoMapa?.clave ?: JSONObject.NULL)
                .put("v", r.version ?: JSONObject.NULL)
                .put("u", r.actualizado ?: JSONObject.NULL),
        )
    }
    return JSONObject().put("v", VERSION_GUARDADA).put("r", arr).toString()
}

/** Lo contrario; texto dañado o de otra versión = `null` (no hay lista guardada que mostrar). */
fun recintosDeTexto(texto: String): List<Recinto>? = runCatching {
    val o = JSONObject(texto)
    if (o.optInt("v", 0) != VERSION_GUARDADA) return null
    val arr = o.optJSONArray("r") ?: return null
    val out = ArrayList<Recinto>(arr.length())
    for (i in 0 until arr.length()) {
        val j = arr.optJSONObject(i) ?: continue
        val id = j.texto("id")
        if (id.isBlank()) continue
        out += Recinto(
            id = id,
            nombre = j.texto("n").ifBlank { "Recinto sin nombre" },
            slug = j.texto("s"),
            ciudad = j.texto("c"),
            aforo = j.optInt("a", 0).coerceAtLeast(0),
            eventos = j.optInt("e", 0).coerceAtLeast(0),
            zonas = j.optInt("z", 0).coerceAtLeast(0),
            estadoMapa = EstadoMapa.de(j.textoONulo("m")),
            version = if (j.isNull("v")) null else j.optInt("v"),
            actualizado = j.textoONulo("u"),
        )
    }
    out
}.getOrNull()
