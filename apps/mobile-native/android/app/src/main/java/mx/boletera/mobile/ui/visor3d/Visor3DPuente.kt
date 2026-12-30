package mx.boletera.mobile.ui.visor3d

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

/*
 * Visor 3D del recinto: el puente entre la app y la página empaquetada (apps/mobile-native/visor3d).
 *
 * Esta parte no toca Android (solo `org.json`) para probarla en la JVM:
 *  - qué le manda la app a la página (`DatosVisor3D` → JSON de «cargar», y los comandos sueltos como texto de JS);
 *  - qué le contesta la página (`EventoVisor3D`, leído de un JSON de una línea).
 * El vocabulario es el mismo que en iOS (`Visor3DPuente.swift`) y el de `window.btVisor`: ver INTEGRAR.md.
 */

enum class ModoVisor3D(val clave: String) { ORBIT("orbit"), SEAT("seat") }

enum class CalidadVisor3D(val clave: String) {
    ALTA("alta"),
    MEDIA("media"),
    BAJA("baja");

    companion object {
        fun deClave(clave: String?): CalidadVisor3D? = entries.firstOrNull { it.clave == clave }
    }
}

enum class TemaVisor3D(val clave: String) { NOCHE("noche"), MARFIL("marfil") }

/** Capa de color del recinto: la de cada zona, o por precio, calidad de vista u ocupación. */
enum class CapaVisor3D(val clave: String) {
    ZONAS("off"),
    PRECIO("price"),
    VISTA("view"),
    OCUPACION("occupancy"),
}

enum class PaletaVisor3D(val clave: String) { ORO("oro"), CATEGORIAS("categorias") }

/** Una zona a la venta (la oferta del API). `zona` es el `zone` de la oferta: se une con el `slug` de la sección. */
data class ZonaPrecio3D(
    val id: String,
    val zona: String,
    val nombre: String? = null,
    val precio: Double,
    val disponibles: Int? = null,
    /** #RRGGBB; sin color, el visor reparte la paleta por precio. */
    val color: String? = null,
)

/**
 * Lo que el visor necesita para dibujar un evento. `seatMapJson` es el `seatMap.snapshotData` del evento TAL CUAL llegó
 * del API (texto): no se vuelve a armar, así un recinto de 17,600 asientos no se copia dos veces.
 * `estadoAsientosJson` es el `statusBySeat` de `GET 3d/events/{id}/interactive` (`{"idAsiento":"sold",…}`).
 */
data class DatosVisor3D(
    val seatMapJson: String,
    val estadoAsientosJson: String? = null,
    val zonasPrecio: List<ZonaPrecio3D> = emptyList(),
    val tema: TemaVisor3D = TemaVisor3D.NOCHE,
    val moneda: String = "MXN",
    val calidad: CalidadVisor3D = CalidadVisor3D.MEDIA,
    val seleccion: List<String> = emptyList(),
    val modo: ModoVisor3D = ModoVisor3D.ORBIT,
    /** Con `modo = SEAT`: desde qué asiento se mira (si falta, el último de `seleccion`). */
    val asientoId: String? = null,
    val capa: CapaVisor3D = CapaVisor3D.ZONAS,
    val paleta: PaletaVisor3D = PaletaVisor3D.ORO,
    /** Zona a resaltar al abrir: id de oferta, `zone` o id de sección. */
    val zonaResaltada: String? = null,
    /**
     * La respuesta COMPLETA de `GET 3d/events/{id}/interactive` (sirve cualquiera de sus dos formas). Si va, manda sobre
     * `estadoAsientosJson`.
     */
    val interactiveJson: String? = null,
    /**
     * La categoría del evento tal cual la manda el API (`EventCategory`: `MUSIC`, `COMEDY`, `SPORTS`…). Solo la lee el estilo realista
     * del visor (quién sale en el escenario); sin categoría no se manda el campo.
     */
    val categoria: String? = null,
    /**
     * Dibujo realista del recinto (gradería, butacas con forma, público, luz y escenario). Sale de un ÚNICO interruptor,
     * `EstiloVisor3D.REALISTA` (igual que `Visor3DEstilo.realista` en iPhone y iPad). Se manda solo cuando es `true`: sin el campo la
     * página dibuja como siempre.
     */
    val realista: Boolean = EstiloVisor3D.REALISTA,
    /** El título del evento para la pantalla grande del escenario (solo lo lee el estilo realista). Sin título no se manda nada. */
    val tituloEnPantalla: String? = null,
) {
    init {
        require(seatMapJson.isNotBlank()) { "El mapa del recinto va vacío." }
    }

    companion object {
        /**
         * Arma los datos del visor con lo que la app ya tiene de la compra: la respuesta de `GET discovery/events/{slug}`
         * (de ahí salen el mapa `seatMap.snapshotData`, las ofertas y la moneda) y, si hay, la de
         * `GET 3d/events/{id}/interactive`. `null` si el evento no trae mapa de asientos (no hay nada que dibujar en 3D).
         */
        fun desdeEvento(
            eventoJson: String,
            interactiveJson: String? = null,
            tema: TemaVisor3D = TemaVisor3D.NOCHE,
            calidad: CalidadVisor3D = CalidadVisor3D.MEDIA,
            seleccion: List<String> = emptyList(),
            modo: ModoVisor3D = ModoVisor3D.ORBIT,
            asientoId: String? = null,
            capa: CapaVisor3D = CapaVisor3D.ZONAS,
            zonaResaltada: String? = null,
            realista: Boolean = EstiloVisor3D.REALISTA,
        ): DatosVisor3D? {
            val evento = try { JSONObject(eventoJson) } catch (_: JSONException) { return null }
            val mapa = evento.optJSONObject("seatMap")?.optJSONObject("snapshotData") ?: return null
            val ofertas = evento.optJSONArray("offers") ?: JSONArray()
            val zonas = (0 until ofertas.length()).mapNotNull { i ->
                val o = ofertas.optJSONObject(i) ?: return@mapNotNull null
                val id = o.optString("id")
                if (id.isEmpty()) return@mapNotNull null
                ZonaPrecio3D(
                    id = id,
                    zona = o.optString("zone"),
                    nombre = o.optString("name").ifEmpty { null },
                    // El precio que se enseña es el final (con cargos e impuestos) que manda el API; el base solo si no viene.
                    precio = o.optDouble("allInPrice", o.optDouble("basePrice", 0.0)),
                    disponibles = if (o.has("remainingQuantity") && !o.isNull("remainingQuantity")) o.optInt("remainingQuantity") else null,
                )
            }
            return DatosVisor3D(
                seatMapJson = mapa.toString(),
                interactiveJson = interactiveJson?.takeIf { it.isNotBlank() },
                zonasPrecio = zonas,
                tema = tema,
                moneda = evento.optString("currency").ifEmpty { "MXN" },
                calidad = calidad,
                seleccion = seleccion,
                modo = modo,
                asientoId = asientoId,
                capa = capa,
                zonaResaltada = zonaResaltada,
                categoria = textoDe(evento, "category"),
                realista = realista,
                tituloEnPantalla = textoDe(evento, "title"),
            )
        }

        /** El texto sin espacios de los lados; `null` si queda vacío. */
        fun textoONulo(texto: String?): String? = texto?.trim()?.takeIf { it.isNotEmpty() }

        /** Un campo de texto del JSON; `null` si falta, es `null` (ahí `optString` daría «null») o queda vacío. */
        private fun textoDe(o: JSONObject, campo: String): String? = if (o.isNull(campo)) null else textoONulo(o.optString(campo))
    }

    /**
     * Cambia cuando hay que volver a armar la escena. NO cuenta `seleccion`: los asientos elegidos se mandan aparte
     * (`ControlVisor3D.fijarSeleccion`) para no reiniciar el visor con cada toque.
     */
    val claveCarga: Int
        get() = listOf(
            seatMapJson, estadoAsientosJson, interactiveJson, zonasPrecio, tema, moneda, calidad, modo, asientoId, capa, paleta, zonaResaltada,
            categoria, realista, tituloEnPantalla,
        ).hashCode()

    /** El JSON que lee `btVisor.cargarJson`. */
    fun aJson(): String {
        val sb = StringBuilder(seatMapJson.length + 1024)
        sb.append("{\"seatMap\":").append(seatMapJson)
        if (!interactiveJson.isNullOrBlank()) {
            sb.append(",\"interactive\":").append(interactiveJson)
        } else if (!estadoAsientosJson.isNullOrBlank()) {
            sb.append(",\"interactive\":{\"statusBySeat\":").append(estadoAsientosJson).append('}')
        }
        sb.append(",\"tema\":").append(JSONObject.quote(tema.clave))
        sb.append(",\"moneda\":").append(JSONObject.quote(moneda))
        sb.append(",\"calidad\":").append(JSONObject.quote(calidad.clave))
        sb.append(",\"modo\":").append(JSONObject.quote(modo.clave))
        sb.append(",\"capa\":").append(JSONObject.quote(capa.clave))
        sb.append(",\"paleta\":").append(JSONObject.quote(paleta.clave))
        if (asientoId != null) sb.append(",\"asientoId\":").append(JSONObject.quote(asientoId))
        if (zonaResaltada != null) sb.append(",\"zonaResaltada\":").append(JSONObject.quote(zonaResaltada))
        if (categoria != null) sb.append(",\"categoria\":").append(JSONObject.quote(categoria))
        if (realista) {
            sb.append(",\"realista\":true")
            if (tituloEnPantalla != null) sb.append(",\"arte\":{\"titulo\":").append(JSONObject.quote(tituloEnPantalla)).append('}')
        }
        sb.append(",\"seleccion\":").append(JSONArray(seleccion).toString())
        val zonas = JSONArray()
        for (z in zonasPrecio) {
            zonas.put(
                JSONObject().apply {
                    put("id", z.id)
                    put("zona", z.zona)
                    if (z.nombre != null) put("nombre", z.nombre)
                    put("precio", z.precio)
                    if (z.disponibles != null) put("disponibles", z.disponibles)
                    if (z.color != null) put("color", z.color)
                },
            )
        }
        sb.append(",\"zonasPrecio\":").append(zonas.toString())
        return sb.append('}').toString()
    }
}

/** Asientos libres de al lado del que se mira; `null` = no hay y ese botón se apaga. Los ids son del visor: la app no los interpreta. */
data class VecinosVisor3D(val anterior: String?, val siguiente: String?)

/** Lo que la página le avisa a la app. */
sealed interface EventoVisor3D {
    /** La página ya cargó y entiende comandos. */
    data class Puente(val version: String) : EventoVisor3D

    /** El visor ya tiene los datos y el lienzo existe; que se vea algo lo dice `PrimerCuadro`. */
    data class Listo(val asientos: Int, val zonas: Int, val calidad: CalidadVisor3D, val ms: Int) : EventoVisor3D

    /** El lienzo ya tiene imagen (la página mide sus píxeles). Llega después de `Listo` y se repite tras cada carga o al volver a verse. */
    data class PrimerCuadro(val ms: Int) : EventoVisor3D

    /** Tocaron el piso de una pista general (de pie). */
    data class ZonaTocada(val id: String, val nombre: String) : EventoVisor3D

    data class AsientoTocado(
        val id: String,
        val etiqueta: String,
        val fila: String,
        /** Id de la oferta de su zona (o de la sección si no hay oferta). */
        val zonaId: String,
        val zona: String,
        val precio: Double?,
        /** Cómo queda el asiento tras el toque: elegido o no. */
        val seleccionado: Boolean,
    ) : EventoVisor3D

    /**
     * Cambió el modo o el asiento desde el que se mira. Con `vecinos` (evento «vecinos» de la página, solo en modo `seat`)
     * trae además los asientos DISPONIBLES de al lado: el visor los calcula (salta vendidos, apartados y bloqueados) y la
     * app solo enciende o apaga «Asiento anterior / siguiente». Un «modo» normal trae `vecinos = null`.
     */
    data class Modo(val modo: ModoVisor3D, val asientoId: String?, val vecinos: VecinosVisor3D? = null) : EventoVisor3D

    /** Cambió la calidad: la pidió la app o el visor la bajó solo porque el teléfono no daba los cuadros. */
    data class Calidad(val calidad: CalidadVisor3D, val automatica: Boolean) : EventoVisor3D

    data class Error(val codigo: String, val mensaje: String) : EventoVisor3D

    /** Este teléfono no ofrece WebGL: la app debe caer al plano 2D. */
    data class SinWebGL(val motivo: String) : EventoVisor3D
}

object PuenteVisor3D {
    /** Nombre con el que la página ve a la app: `window.BtNativo` (ver `Visor3DWebView.kt`). */
    const val NOMBRE_NATIVO = "BtNativo"

    /** Errores tras los cuales el visor ya no sirve en este teléfono y conviene caer al plano. */
    /**
     * Los últimos cinco son del diagnóstico de la página (como en iPhone): el lienzo existe pero no hay con qué verlo (no se creó el
     * contexto, mide 0 px, no dibuja nada o dibuja en negro). Antes de ellos la persona veía un rectángulo negro; ahora cae al plano.
     */
    private val ERRORES_QUE_TIRAN_EL_3D = setOf(
        "contexto-perdido", "tiempo", "render", "datos", "json", "proceso-perdido",
        "contexto-no-creado", "lienzo-cero", "sin-dibujo", "lienzo-vacio", "sin-primer-cuadro",
    )

    fun tiraElVisor(e: EventoVisor3D.Error): Boolean = e.codigo in ERRORES_QUE_TIRAN_EL_3D

    /** Texto de JS entre comillas, a salvo de comillas, saltos de línea y separadores raros. */
    fun literalJs(texto: String): String =
        JSONObject.quote(texto).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")

    private fun literalOpcional(texto: String?): String = if (texto == null) "null" else literalJs(texto)

    /** El único comando que lleva datos grandes: la página los pide a la app (`BtNativo.datos()`), no van en el script. */
    const val JS_CARGAR = "btVisor.cargarJson(BtNativo.datos())"

    fun jsModo(modo: ModoVisor3D, asientoId: String?) = "btVisor.modo(${literalJs(modo.clave)},${literalOpcional(asientoId)})"
    fun jsResaltarZona(id: String?) = "btVisor.resaltarZona(${literalOpcional(id)})"
    fun jsCalidad(c: CalidadVisor3D) = "btVisor.calidad(${literalJs(c.clave)})"
    fun jsTema(t: TemaVisor3D) = "btVisor.tema(${literalJs(t.clave)})"
    fun jsCapa(c: CapaVisor3D) = "btVisor.capa(${literalJs(c.clave)})"
    fun jsPaleta(p: PaletaVisor3D) = "btVisor.paleta(${literalJs(p.clave)})"
    fun jsSeleccion(ids: List<String>) = "btVisor.seleccion(${JSONArray(ids)})"
    /** Salta al asiento disponible de al lado: -1 anterior, 1 siguiente. La página devuelve `false` si no hay. */
    fun jsVecino(delta: Int) = "btVisor.irAlVecino(${if (delta < 0) -1 else 1})"
    const val JS_RECENTRAR = "btVisor.recentrar()"
    const val JS_MIRAR_ATRAS = "btVisor.mirarAtras()"

    /** Lee un evento de la página. Un texto que no es un evento conocido da `null` (se ignora, no se cae). */
    fun leerEvento(texto: String?): EventoVisor3D? {
        if (texto.isNullOrBlank()) return null
        return try {
            val o = JSONObject(texto)
            when (o.optString("tipo")) {
                "puente" -> EventoVisor3D.Puente(o.optString("version"))
                "listo" -> EventoVisor3D.Listo(
                    asientos = o.optInt("asientos"),
                    zonas = o.optInt("zonas"),
                    calidad = CalidadVisor3D.deClave(o.optString("calidad")) ?: CalidadVisor3D.MEDIA,
                    ms = o.optInt("ms"),
                )
                "primerCuadro" -> EventoVisor3D.PrimerCuadro(o.optInt("ms"))
                "zonaTocada" -> {
                    val id = o.optString("id")
                    if (id.isEmpty()) null else EventoVisor3D.ZonaTocada(id, o.optString("nombre"))
                }
                "asientoTocado" -> {
                    val id = o.optString("id")
                    if (id.isEmpty()) {
                        null
                    } else {
                        EventoVisor3D.AsientoTocado(
                            id = id,
                            etiqueta = o.optString("etiqueta"),
                            fila = o.optString("fila"),
                            zonaId = o.optString("zonaId"),
                            zona = o.optString("zona"),
                            precio = if (o.isNull("precio") || !o.has("precio")) null else o.optDouble("precio"),
                            seleccionado = o.optBoolean("seleccionado"),
                        )
                    }
                }
                "modo" -> {
                    val modo = ModoVisor3D.entries.firstOrNull { it.clave == o.optString("modo") }
                    if (modo == null) null else EventoVisor3D.Modo(modo, if (o.isNull("asientoId")) null else o.optString("asientoId"))
                }
                "vecinos" -> {
                    val id = o.optString("asientoId")
                    if (id.isEmpty()) {
                        null
                    } else {
                        fun idONulo(clave: String): String? = if (!o.has(clave) || o.isNull(clave)) null else o.optString(clave).ifEmpty { null }
                        EventoVisor3D.Modo(ModoVisor3D.SEAT, id, VecinosVisor3D(idONulo("anterior"), idONulo("siguiente")))
                    }
                }
                "calidad" -> {
                    val c = CalidadVisor3D.deClave(o.optString("calidad"))
                    if (c == null) null else EventoVisor3D.Calidad(c, automatica = o.optString("motivo") == "automatica")
                }
                "error" -> EventoVisor3D.Error(o.optString("codigo", "desconocido"), o.optString("mensaje"))
                "sinWebGL" -> EventoVisor3D.SinWebGL(o.optString("motivo"))
                else -> null
            }
        } catch (_: JSONException) {
            null
        }
    }
}
