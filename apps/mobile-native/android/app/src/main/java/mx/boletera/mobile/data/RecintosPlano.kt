package mx.boletera.mobile.data

import kotlin.math.max
import kotlin.math.min

/*
 * El plano que se sube para «Leer un plano con IA» (`from-plan`): foto de la cámara o de la galería, o un PDF.
 * El API acepta `data:image/(png|jpeg|webp)|application/pdf;base64,…` de hasta 7,000,000 caracteres (≈ 5 MB de archivo).
 * Aquí solo están las reglas puras; leer el archivo y reducirlo es de `ui/recintos/PlanoArchivo.kt`.
 */

enum class TipoPlano(val mime: String, val esPdf: Boolean) {
    PNG("image/png", false),
    JPEG("image/jpeg", false),
    WEBP("image/webp", false),
    PDF("application/pdf", true),
}

object ReglasPlano {
    /** Peso máximo del archivo que se manda: 5 MB, como dice el API («El plano pesa más de 5 MB»). */
    const val MAX_BYTES = 5_000_000

    /** Una foto de 12 megapíxeles sobra para leer zonas: se reduce a este lado mayor antes de mandarla. */
    const val LADO_MAXIMO_PX = 2000

    /** Calidad del JPEG al reducir. */
    const val CALIDAD_JPEG = 85

    /** Caracteres de base64 que acepta el API como máximo. */
    const val MAX_BASE64 = 7_000_000

    fun tipoPorCabecera(b: ByteArray): TipoPlano? = when {
        b.size >= 4 && b[0] == 0x25.toByte() && b[1] == 0x50.toByte() && b[2] == 0x44.toByte() && b[3] == 0x46.toByte() -> TipoPlano.PDF
        b.size >= 8 && b[0] == 0x89.toByte() && b[1] == 0x50.toByte() && b[2] == 0x4E.toByte() && b[3] == 0x47.toByte() -> TipoPlano.PNG
        b.size >= 3 && b[0] == 0xFF.toByte() && b[1] == 0xD8.toByte() && b[2] == 0xFF.toByte() -> TipoPlano.JPEG
        b.size >= 12 && b[0] == 'R'.code.toByte() && b[1] == 'I'.code.toByte() && b[2] == 'F'.code.toByte() && b[3] == 'F'.code.toByte() &&
            b[8] == 'W'.code.toByte() && b[9] == 'E'.code.toByte() && b[10] == 'B'.code.toByte() && b[11] == 'P'.code.toByte() -> TipoPlano.WEBP
        else -> null
    }

    /** ¿El tipo que dice el sistema es de imagen? (HEIC, AVIF, GIF… se leen como imagen y se convierten a JPEG.) */
    fun esImagen(mime: String?): Boolean = mime?.lowercase()?.startsWith("image/") == true

    fun esPdf(mime: String?): Boolean = mime?.lowercase() == "application/pdf"

    /** Factor para que el lado mayor no pase de [LADO_MAXIMO_PX]; 1 si ya cabe. */
    fun escalaParaReducir(ancho: Int, alto: Int): Float {
        val mayor = max(ancho, alto)
        return if (mayor <= LADO_MAXIMO_PX) 1f else LADO_MAXIMO_PX.toFloat() / mayor
    }

    /** `inSampleSize` (potencia de 2) para leer la foto sin cargarla entera en memoria. */
    fun muestreo(ancho: Int, alto: Int): Int {
        var m = 1
        val lado = max(ancho, alto)
        while (lado / (m * 2) >= LADO_MAXIMO_PX) m *= 2
        return m
    }

    fun cabeEnElApi(bytes: Int): Boolean = bytes in 1..MAX_BYTES

    fun urlDeDatos(tipo: TipoPlano, base64: String): String = "data:${tipo.mime};base64,$base64"

    /** Longitud en base64 de `bytes` bytes (con relleno). */
    fun largoBase64(bytes: Int): Int = (bytes + 2) / 3 * 4

    const val MENSAJE_PESADO = "El archivo pesa más de 5 MB. Adjunta uno más ligero."
    const val MENSAJE_TIPO = "Adjunta una imagen PNG, JPG o WebP, o un PDF."
    const val MENSAJE_ILEGIBLE = "No pude abrir ese archivo. Prueba con otra foto o con un PDF."
    const val MENSAJE_SIN_ZONAS = "No encontré zonas en el plano. Prueba con una imagen más clara."
}

/** Una fila de mapa pequeña para la lista (silueta): cada zona con su color y su contorno ya reducido. */
class ZonaSilueta(val color: String, val contorno: List<Punto>)

/**
 * La miniatura de un recinto: el dibujo del mapa reducido a unos cuantos puntos por zona. Se guarda en disco como texto
 * (unos KB) para que la lista no vuelva a bajar 7 MB por recinto.
 */
class Silueta(val zonas: List<ZonaSilueta>, val escenario: List<Punto>, val minX: Double, val minY: Double, val ancho: Double, val alto: Double) {

    fun aTexto(): String {
        val o = org.json.JSONObject()
        o.put("v", 1).put("x", minX).put("y", minY).put("w", ancho).put("h", alto)
        fun puntos(l: List<Punto>) = org.json.JSONArray().also { a -> l.forEach { a.put(redondear(it.x)).put(redondear(it.y)) } }
        o.put("e", puntos(escenario))
        val zs = org.json.JSONArray()
        zonas.forEach { zs.put(org.json.JSONObject().put("c", it.color).put("p", puntos(it.contorno))) }
        o.put("z", zs)
        return o.toString()
    }

    companion object {
        private fun redondear(v: Double): Double = Math.round(v * 10.0) / 10.0

        fun deTexto(texto: String): Silueta? = runCatching {
            val o = org.json.JSONObject(texto)
            if (o.optInt("v") != 1) return null
            fun leer(a: org.json.JSONArray?): List<Punto> {
                if (a == null) return emptyList()
                return (0 until a.length() / 2).map { Punto(a.optDouble(2 * it), a.optDouble(2 * it + 1)) }
            }
            val zs = o.optJSONArray("z") ?: org.json.JSONArray()
            Silueta(
                zonas = (0 until zs.length()).mapNotNull { i -> zs.optJSONObject(i)?.let { ZonaSilueta(it.texto("c"), leer(it.optJSONArray("p"))) } },
                escenario = leer(o.optJSONArray("e")),
                minX = o.optDouble("x"), minY = o.optDouble("y"), ancho = o.optDouble("w"), alto = o.optDouble("h"),
            )
        }.getOrNull()

        /** La silueta de un mapa: casco convexo de las butacas (como mucho [MUESTRA] por zona) o el contorno de una zona de pie. */
        fun de(mapa: MapaEditable): Silueta {
            val zonas = mapa.zonas.mapNotNull { z ->
                val base = if (z.conButacas) {
                    val paso = max(1, z.asientos.size / MUESTRA)
                    z.asientos.filterIndexed { i, _ -> i % paso == 0 }.map { Punto(it.x, it.y) }
                } else {
                    z.forma
                }
                if (base.size < 3) null else ZonaSilueta(z.color, casco(base))
            }
            val escena = mapa.escenario?.let { s ->
                val x = s.optDouble("x"); val y = s.optDouble("y"); val w = s.optDouble("width"); val d = if (s.has("depth")) s.optDouble("depth", 20.0) else 20.0
                if (w > 0) listOf(Punto(x, y), Punto(x + w, y), Punto(x + w, y + d), Punto(x, y + d)) else emptyList()
            } ?: emptyList()
            val todos = zonas.flatMap { it.contorno } + escena
            if (todos.isEmpty()) return Silueta(emptyList(), emptyList(), 0.0, 0.0, 400.0, 300.0)
            val minX = todos.minOf { it.x }; val minY = todos.minOf { it.y }
            return Silueta(zonas, escena, minX, minY, max(todos.maxOf { it.x } - minX, 1.0), max(todos.maxOf { it.y } - minY, 1.0))
        }

        const val MUESTRA = 600

        /** Casco convexo (cadena monótona de Andrew), antihorario. */
        fun casco(p: List<Punto>): List<Punto> {
            val s = p.distinct().sortedWith(compareBy({ it.x }, { it.y }))
            if (s.size <= 2) return s
            fun cruz(o: Punto, a: Punto, b: Punto) = (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)
            val abajo = ArrayList<Punto>()
            for (q in s) { while (abajo.size >= 2 && cruz(abajo[abajo.size - 2], abajo[abajo.size - 1], q) <= 0) abajo.removeAt(abajo.size - 1); abajo.add(q) }
            val arriba = ArrayList<Punto>()
            for (q in s.asReversed()) { while (arriba.size >= 2 && cruz(arriba[arriba.size - 2], arriba[arriba.size - 1], q) <= 0) arriba.removeAt(arriba.size - 1); arriba.add(q) }
            abajo.removeAt(abajo.size - 1); arriba.removeAt(arriba.size - 1)
            return abajo + arriba
        }
    }
}

/** Un cuadro de la cuadrícula de miniaturas: qué se pinta y si el recinto es apto para bajar su mapa solo. */
object ReglasMiniatura {
    /** Cuántos mapas COMPLETOS se bajan solos por visita a la lista (servidor sin `?view=summary`: cada uno pesa hasta 7 MB). */
    const val MAX_AUTOMATICAS = 6

    /** Cuántos resúmenes se bajan solos por visita (cada uno pesa unos KB, así que alcanza para casi toda una lista). */
    const val MAX_RESUMENES = 30

    /**
     * Con el resumen ligero (`?view=summary`, unos KB) la miniatura se baja sola también con datos móviles. Si el servidor no lo trae
     * y manda el mapa entero (hasta 7 MB), solo con una red sin costo (Wi-Fi) y pocas por visita. Siempre y solo si el recinto tiene zonas.
     */
    fun bajarSolo(r: Recinto, redSinCosto: Boolean, yaBajadas: Int, resumenLigero: Boolean = true): Boolean =
        r.tieneMapa && if (resumenLigero) yaBajadas < MAX_RESUMENES else redSinCosto && yaBajadas < MAX_AUTOMATICAS

    /** Un archivo por recinto; la primera línea guarda la clave de la versión (`Recinto.claveMiniatura`) y la segunda la silueta. */
    fun nombreDeArchivo(recintoId: String): String = recintoId.filter { it.isLetterOrDigit() || it == '-' || it == '_' }.take(64) + ".sil"
}
