package mx.boletera.mobile.ui.v4

import java.text.Normalizer
import java.util.Locale
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.ui.comprador.Categorias
import mx.boletera.mobile.ui.comprador.EventoCard
import org.json.JSONArray
import org.json.JSONObject

/*
 * «Mis gustos» y «Para ti», la parte pura (se prueba en la JVM). Misma que `V4GustosLogica.swift` de iPhone.
 *
 * Todo se calcula en el teléfono con lo que la app ya tiene (cartelera, guardados, boletos, a quién sigues y lo que abriste): no se
 * manda a nadie qué le gusta a la persona. Cada recomendación dice por qué sale; sin un motivo real no se enseña.
 */

/** De dónde salen las recomendaciones; cada una se apaga por su cuenta. `clave` es como se guarda en el teléfono. */
enum class V4FuenteDeGusto(val clave: String) {
    COMPRAS("compras"),
    GUARDADOS("guardados"),
    SIGUIENDO("siguiendo"),
    VISTOS("vistos"),
}

/** Una ficha que la persona abrió: de qué era y cuándo. */
data class V4Visto(val eventoId: String, val gusto: String, val cuando: Long)

/** Lo que la persona eligió. `mas` y `menos` guardan el nombre como se lee («Jazz»). */
data class V4Gustos(
    val encendidas: Boolean = true,
    val apagadas: Set<V4FuenteDeGusto> = emptySet(),
    val mas: List<String> = emptyList(),
    val menos: List<String> = emptyList(),
    val vistos: List<V4Visto> = emptyList(),
    /** Ya se le preguntó «¿Qué te gusta ver?» (contestó o dijo «Ahora no»). */
    val preguntado: Boolean = false,
) {
    fun usa(f: V4FuenteDeGusto): Boolean = encendidas && f !in apagadas
}

/** Un evento que la persona guardó o compró: de él salen «Porque guardaste…» y «Porque fuiste a…». */
data class V4Antecedente(val eventoId: String, val titulo: String, val gusto: String?)

/** Lo que la app ya sabe, listo para calcular. */
data class V4SenalesDeGusto(
    val compras: List<V4Antecedente> = emptyList(),
    val guardados: List<V4Antecedente> = emptyList(),
    /** Evento → «Porque sigues a …» (lo arma el servidor en `me/follows/events`). */
    val deSeguidos: Map<String, String> = emptyMap(),
)

/** Un motivo real por el que sale un evento, con la clave de su ícono de módulo. */
data class V4Razon(val modulo: String, val texto: String)

data class V4ParaTi(val evento: EventoCard, val gusto: String, val razones: List<V4Razon>) {
    /** El motivo que más pesa: va en la tarjeta. */
    val porque: String get() = razones.first().texto
}

object V4GustosLogica {
    const val MAXIMO = 8
    /** Con menos de dos no hay sección: una sola tarjeta suelta no recomienda nada. */
    const val MINIMO = 2
    /** Del mismo gusto, para que la fila no salga toda igual. */
    const val TOPE_POR_GUSTO = 3
    private const val TOPE_DE_VISTOS = 60
    private const val NOVENTA_DIAS_MS = 90L * 24 * 60 * 60 * 1000
    private val LOCALE_MX: Locale = Locale.forLanguageTag("es-MX")

    /** El gusto de un evento: su género si el organizador lo puso; si no, su categoría. «Otros» no es un gusto. */
    fun gustoDe(e: EventoCard): String? {
        val genero = e.genero?.trim().orEmpty()
        if (genero.isNotEmpty()) return genero.replaceFirstChar { it.uppercase(LOCALE_MX) }
        return Categorias.etiqueta(e.categoria).takeIf { it != "Otros" }
    }

    /** Para comparar sin mayúsculas ni acentos. */
    fun clave(gusto: String): String =
        Normalizer.normalize(gusto.trim().lowercase(LOCALE_MX), Normalizer.Form.NFD).replace(Regex("\\p{Mn}+"), "")
            // La categoría se llamaba «Conciertos»: lo que ya se eligió en el teléfono sigue contando.
            .let { if (it == "conciertos") "musica" else it }

    /** Los gustos que de verdad hay en la cartelera, del que más eventos tiene al que menos, cada uno con el evento que presta su foto. */
    fun gustosDeLaCartelera(eventos: List<EventoCard>): List<Pair<String, EventoCard>> {
        val grupos = LinkedHashMap<String, MutableList<EventoCard>>()
        eventos.forEach { e -> gustoDe(e)?.let { grupos.getOrPut(clave(it)) { mutableListOf() } += e } }
        val usadas = mutableSetOf<String>()
        return grupos.values.sortedByDescending { it.size }.mapNotNull { lista ->
            val conFoto = lista.filter { tieneFoto(it) }
            // Cada gusto con una foto distinta, si la hay.
            val foto = conFoto.firstOrNull { (it.imagen ?: it.id) !in usadas } ?: conFoto.firstOrNull() ?: return@mapNotNull null
            usadas += foto.imagen ?: foto.id
            gustoDe(lista.first())!! to foto
        }
    }

    private fun tieneFoto(e: EventoCard): Boolean = e.arte != null || !e.imagen.isNullOrBlank()

    /** Pone un gusto en «Más de esto» y lo saca de «Menos de esto». */
    fun conMas(g: V4Gustos, gusto: String): V4Gustos = sin(g, gusto).let { it.copy(mas = it.mas + gusto) }

    fun conMenos(g: V4Gustos, gusto: String): V4Gustos = sin(g, gusto).let { it.copy(menos = it.menos + gusto) }

    fun sin(g: V4Gustos, gusto: String): V4Gustos {
        val k = clave(gusto)
        return g.copy(mas = g.mas.filter { clave(it) != k }, menos = g.menos.filter { clave(it) != k })
    }

    /** Lo elegido en «¿Qué te gusta ver?»: reemplaza a los que estaban en esa pantalla y respeta los demás. */
    fun conElegidos(g: V4Gustos, ofrecidos: List<String>, elegidos: Set<String>): V4Gustos {
        var r = g.copy(preguntado = true)
        ofrecidos.forEach { o ->
            val elegido = elegidos.any { clave(it) == clave(o) }
            val estaba = r.mas.any { clave(it) == clave(o) }
            if (elegido && !estaba) r = conMas(r, o) else if (!elegido && estaba) r = sin(r, o)
        }
        return r
    }

    /** Anota la ficha que se abrió (una vez por evento). Con la fuente apagada no se anota nada. */
    fun conVisto(g: V4Gustos, e: EventoCard, ahora: Long): V4Gustos {
        val gusto = gustoDe(e) ?: return g
        if (!g.usa(V4FuenteDeGusto.VISTOS)) return g
        val otros = vigentes(g, ahora).filter { it.eventoId != e.id }
        return g.copy(vistos = (listOf(V4Visto(e.id, gusto, ahora)) + otros).take(TOPE_DE_VISTOS))
    }

    fun vigentes(g: V4Gustos, ahora: Long): List<V4Visto> = g.vistos.filter { ahora - it.cuando in 0..NOVENTA_DIAS_MS }

    /**
     * Lo que se recomienda, con su motivo. Pesa más lo que la persona dijo (a quién sigue, «Más de esto») que lo que hizo (boletos,
     * guardados, fichas abiertas). «Menos de esto» manda sobre todo lo demás. No salen los agotados, los que ya pasaron, los que ya
     * guardó ni los que ya compró.
     */
    fun paraTi(eventos: List<EventoCard>, g: V4Gustos, s: V4SenalesDeGusto, ahora: Long): List<V4ParaTi> {
        if (!g.encendidas) return emptyList()
        val compras = if (g.usa(V4FuenteDeGusto.COMPRAS)) s.compras else emptyList()
        val guardados = if (g.usa(V4FuenteDeGusto.GUARDADOS)) s.guardados else emptyList()
        val seguidos = if (g.usa(V4FuenteDeGusto.SIGUIENDO)) s.deSeguidos else emptyMap()
        val vistos = if (g.usa(V4FuenteDeGusto.VISTOS)) vigentes(g, ahora).groupingBy { clave(it.gusto) }.eachCount() else emptyMap()
        val mas = g.mas.map(::clave).toSet()
        val menos = g.menos.map(::clave).toSet()
        val yaSuyos = (s.compras + s.guardados).map { it.eventoId }.toSet()

        val conPuntos = eventos.mapNotNull { e ->
            val gusto = gustoDe(e) ?: return@mapNotNull null
            val k = clave(gusto)
            val inicio = FormatoEquipo.parseInstante(e.inicio)
            if (k in menos || e.agotado || e.id in yaSuyos || (inicio != null && inicio < ahora)) return@mapNotNull null
            val compra = compras.firstOrNull { it.gusto != null && clave(it.gusto) == k }
            val guardado = guardados.firstOrNull { it.gusto != null && clave(it.gusto) == k }
            val veces = vistos[k] ?: 0
            // Abrir una sola ficha puede ser curiosidad: cuenta desde la segunda.
            val puntos = (if (e.id in seguidos) 8 else 0) + (if (k in mas) 6 else 0) + (if (compra != null) 4 else 0) +
                (if (guardado != null) 3 else 0) + (if (veces >= 2) minOf(veces, 4) - 1 else 0)
            if (puntos == 0) return@mapNotNull null
            val razones = buildList {
                seguidos[e.id]?.let { add(V4Razon("siguiendo", it)) }
                if (k in mas) add(V4Razon(V4Mod.categoria(e.categoria).id, "Te gusta: $gusto"))
                if (compra != null) add(V4Razon("compras", "Compraste ${compra.titulo}"))
                if (guardado != null) add(V4Razon("guardados", "Guardaste ${guardado.titulo}"))
                if (veces >= 2) add(V4Razon("buscar", "Has visto varios: $gusto"))
            }
            Triple(V4ParaTi(e, gusto, razones), puntos, inicio ?: Long.MAX_VALUE)
        }.sortedWith(compareByDescending<Triple<V4ParaTi, Int, Long>> { it.second }.thenBy { it.third })

        val cuantos = mutableMapOf<String, Int>()
        val elegidos = conPuntos.map { it.first }.filter { r ->
            val k = clave(r.gusto)
            val n = cuantos[k] ?: 0
            (n < TOPE_POR_GUSTO).also { if (it) cuantos[k] = n + 1 }
        }.take(MAXIMO)
        return if (elegidos.size < MINIMO) emptyList() else elegidos
    }

    /**
     * El gusto de cada compra y de cada guardado. La cartera y los guardados no dicen de qué es el evento: se cruza con la cartelera
     * y, si ya no está ahí, con las fichas que se abrieron.
     */
    fun antecedentes(eventosPropios: List<Pair<String, String>>, cartelera: List<EventoCard>, g: V4Gustos): List<V4Antecedente> {
        val deLaCartelera = cartelera.associateBy { it.id }
        val deVistos = g.vistos.associate { it.eventoId to it.gusto }
        return eventosPropios.distinctBy { it.first }.map { (id, titulo) ->
            V4Antecedente(id, titulo, deLaCartelera[id]?.let(::gustoDe) ?: deVistos[id])
        }
    }

    /** ¿Toca preguntar «¿Qué te gusta ver?»? Una sola vez, y solo si hay de dónde elegir. */
    fun tocaPreguntar(g: V4Gustos, eventos: List<EventoCard>): Boolean =
        !g.preguntado && g.mas.isEmpty() && gustosDeLaCartelera(eventos).size >= 3

    /* ── Guardar en el teléfono ── */

    fun aTexto(g: V4Gustos): String = JSONObject()
        .put("encendidas", g.encendidas)
        .put("apagadas", JSONArray(g.apagadas.map { it.clave }))
        .put("mas", JSONArray(g.mas))
        .put("menos", JSONArray(g.menos))
        .put("preguntado", g.preguntado)
        .put("vistos", JSONArray(g.vistos.map { JSONObject().put("id", it.eventoId).put("gusto", it.gusto).put("cuando", it.cuando) }))
        .toString()

    /** Un texto roto no tira la pantalla: queda como recién instalada. */
    fun deTexto(raw: String?): V4Gustos {
        val o = runCatching { JSONObject(raw.orEmpty()) }.getOrNull() ?: return V4Gustos()
        fun lista(k: String) = o.optJSONArray(k)?.let { a -> (0 until a.length()).map { a.optString(it) }.filter { it.isNotBlank() } }.orEmpty()
        val claves = lista("apagadas").toSet()
        val vistos = o.optJSONArray("vistos")?.let { a ->
            (0 until a.length()).mapNotNull { i ->
                val v = a.optJSONObject(i) ?: return@mapNotNull null
                val id = v.optString("id").takeIf { it.isNotBlank() } ?: return@mapNotNull null
                val gusto = v.optString("gusto").takeIf { it.isNotBlank() } ?: return@mapNotNull null
                V4Visto(id, gusto, v.optLong("cuando"))
            }
        }.orEmpty()
        return V4Gustos(
            encendidas = o.optBoolean("encendidas", true),
            apagadas = V4FuenteDeGusto.entries.filter { it.clave in claves }.toSet(),
            mas = lista("mas"),
            menos = lista("menos"),
            vistos = vistos,
            preguntado = o.optBoolean("preguntado", false),
        )
    }
}
