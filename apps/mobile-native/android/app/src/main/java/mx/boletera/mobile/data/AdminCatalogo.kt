package mx.boletera.mobile.data

import org.json.JSONArray
import org.json.JSONObject

// ───────────────────────── M-ADMIN-3 · Artistas y promotores ─────────────────────────
//
// Artistas: `GET/POST /artists`, `PATCH/DELETE /artists/:id` (ADMIN y SUPER_ADMIN escriben; la gerencia de recinto lee). El catálogo es de
// la organización del token. No hay ruta para subir la foto: la imagen es un enlace https (o una ruta del sitio).
// Quién se presenta en cada evento ya se arma en «Editar evento › Artistas» (`PUT events/manage/:id/artists`).
// Promotores: no hay catálogo; cada evento tiene su lista de accesos (`events/:eventId/promoters`, solo ADMIN y SUPER_ADMIN). Una contraseña
// nueva se muestra UNA vez: el servidor no la guarda en claro ni la vuelve a dar.

private fun JSONObject.txt(k: String): String = if (isNull(k)) "" else optString(k, "").trim()

private fun JSONObject.entero(k: String): Int = if (isNull(k)) 0 else optInt(k, 0)

private fun JSONArray?.objetos(): List<JSONObject> = if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

private fun arregloDe(raw: String): JSONArray {
    val t = raw.trim()
    if (t.startsWith("[")) return JSONArray(t)
    val o = JSONObject(t)
    return o.optJSONArray("data") ?: o.optJSONArray("items") ?: JSONArray()
}

// ───────────────────────── Artistas ─────────────────────────

data class ArtistaAdmin(
    val id: String,
    val nombre: String,
    val genero: String,
    val bio: String,
    val imagen: String,
    val sitio: String,
    val instagram: String,
    val spotify: String,
    val eventos: Int,
    val proximos: Int,
) {
    /** El API solo borra a quien no está en ningún evento. */
    val sePuedeBorrar: Boolean get() = eventos == 0

    val resumen: String
        get() = buildList {
            if (genero.isNotBlank()) add(genero)
            add(
                when {
                    eventos == 0 -> "Sin eventos"
                    proximos > 0 -> if (proximos == 1) "1 evento próximo" else "$proximos eventos próximos"
                    else -> if (eventos == 1) "1 evento pasado" else "$eventos eventos pasados"
                },
            )
        }.joinToString(" · ")
}

fun parseArtistasAdmin(raw: String): List<ArtistaAdmin> = arregloDe(raw).objetos().mapNotNull { a ->
    val id = a.txt("id").ifBlank { return@mapNotNull null }
    ArtistaAdmin(
        id = id,
        nombre = a.txt("name"),
        genero = a.txt("genre"),
        bio = a.txt("bio"),
        imagen = a.txt("image"),
        sitio = a.txt("website"),
        instagram = a.txt("instagram"),
        spotify = a.txt("spotify"),
        eventos = a.entero("eventCount"),
        proximos = a.entero("upcomingCount"),
    )
}

/** Lo que se escribe para dar de alta o cambiar un artista. */
data class FormaDeArtista(
    val nombre: String = "",
    val genero: String = "",
    val bio: String = "",
    val imagen: String = "",
    val sitio: String = "",
    val instagram: String = "",
    val spotify: String = "",
)

fun formaDeArtista(a: ArtistaAdmin) = FormaDeArtista(a.nombre, a.genero, a.bio, a.imagen, a.sitio, a.instagram, a.spotify)

private val FORMA_DE_ENLACE = Regex("^(https?://\\S+|/\\S*)$", RegexOption.IGNORE_CASE)
private val FORMA_DE_USUARIO = Regex("^@?[A-Za-z0-9._]{1,30}$")

/** Errores por campo (los mismos límites que revisa el API); vacío = se puede mandar. */
fun validarArtista(f: FormaDeArtista): Map<String, String> = buildMap {
    val n = f.nombre.trim()
    if (n.length < 2 || n.length > 80) put("nombre", "El nombre va de 2 a 80 letras.")
    if (f.genero.trim().length > 40) put("genero", "El género cabe en 40 letras.")
    if (f.bio.trim().length > 2000) put("bio", "La biografía cabe en 2,000 letras.")
    for ((clave, valor) in listOf("imagen" to f.imagen, "sitio" to f.sitio, "spotify" to f.spotify)) {
        val t = valor.trim()
        if (t.isNotEmpty() && (t.length > 300 || !FORMA_DE_ENLACE.matches(t))) put(clave, "Va como un enlace que empiece con https://.")
    }
    val ig = f.instagram.trim()
    if (ig.isNotEmpty() && !FORMA_DE_USUARIO.matches(ig) && (ig.length > 300 || !FORMA_DE_ENLACE.matches(ig))) {
        put("instagram", "Escribe @usuario o el enlace de su perfil.")
    }
}

/** `POST artists`: lo escrito; lo vacío no se manda. */
fun cuerpoDeArtistaNuevo(f: FormaDeArtista): JSONObject {
    val cuerpo = JSONObject().put("name", f.nombre.trim())
    listOf("genre" to f.genero, "bio" to f.bio, "image" to f.imagen, "website" to f.sitio, "instagram" to f.instagram, "spotify" to f.spotify)
        .forEach { (clave, valor) -> if (valor.trim().isNotEmpty()) cuerpo.put(clave, valor.trim()) }
    return cuerpo
}

/** `PATCH artists/:id`: solo lo que cambió; vaciar un dato lo manda como texto vacío (el API lo guarda como «sin dato»). null = nada que mandar. */
fun cuerpoDeArtistaEditado(original: ArtistaAdmin, f: FormaDeArtista): JSONObject? {
    val cuerpo = JSONObject()
    if (f.nombre.trim() != original.nombre) cuerpo.put("name", f.nombre.trim())
    listOf(
        Triple("genre", f.genero, original.genero),
        Triple("bio", f.bio, original.bio),
        Triple("image", f.imagen, original.imagen),
        Triple("website", f.sitio, original.sitio),
        Triple("instagram", f.instagram, original.instagram),
        Triple("spotify", f.spotify, original.spotify),
    ).forEach { (clave, nuevo, viejo) -> if (nuevo.trim() != viejo) cuerpo.put(clave, nuevo.trim()) }
    return cuerpo.takeIf { it.length() > 0 }
}

/** Filtra el catálogo por lo que se escribe en el buscador (sin acentos ni mayúsculas). */
fun filtrarArtistas(lista: List<ArtistaAdmin>, busqueda: String): List<ArtistaAdmin> {
    val q = sinMarcas(busqueda)
    if (q.isBlank()) return lista
    return lista.filter { sinMarcas(it.nombre).contains(q) || sinMarcas(it.genero).contains(q) }
}

private fun sinMarcas(s: String): String =
    java.text.Normalizer.normalize(s.trim().lowercase(), java.text.Normalizer.Form.NFD).replace(Regex("\\p{InCombiningDiacriticalMarks}+"), "")

// ───────────────────────── Promotores de un evento ─────────────────────────

data class PromotorDeEvento(
    val userId: String,
    val correo: String,
    val nombre: String,
    val ultimoAcceso: String?,
    val desde: String?,
    val quitado: Boolean,
)

fun parsePromotoresDeEvento(raw: String): List<PromotorDeEvento> = arregloDe(raw).objetos().mapNotNull { p ->
    val id = p.txt("id").ifBlank { return@mapNotNull null }
    val nombre = listOf(p.txt("firstName"), p.txt("lastName")).filter { it.isNotBlank() }.joinToString(" ")
    PromotorDeEvento(
        userId = id,
        correo = p.txt("email"),
        nombre = nombre.ifBlank { p.txt("email") },
        ultimoAcceso = p.txt("lastLogin").ifBlank { null },
        desde = p.txt("grantedAt").ifBlank { null },
        quitado = !p.isNull("revokedAt") && p.txt("revokedAt").isNotBlank(),
    )
}

/** Los que siguen con acceso van primero; los quitados al final, para poder volver a darles el evento. */
fun ordenarPromotores(lista: List<PromotorDeEvento>): List<PromotorDeEvento> = lista.sortedWith(compareBy({ it.quitado }, { it.nombre.lowercase() }))

data class FormaDePromotor(val correo: String = "", val nombre: String = "", val apellido: String = "", val clave: String = "")

private val FORMA_DE_CORREO = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}$")

fun validarPromotor(f: FormaDePromotor): Map<String, String> = buildMap {
    if (!FORMA_DE_CORREO.matches(f.correo.trim())) put("correo", "Escribe un correo válido.")
    if (f.nombre.trim().length < 2) put("nombre", "Escribe el nombre del promotor.")
    if (f.clave.isNotEmpty() && f.clave.length < 10) put("clave", "La contraseña lleva al menos 10 caracteres, o déjala vacía para que se genere una.")
}

fun cuerpoDePromotor(f: FormaDePromotor): JSONObject {
    val cuerpo = JSONObject().put("email", f.correo.trim().lowercase()).put("firstName", f.nombre.trim())
    if (f.apellido.isNotBlank()) cuerpo.put("lastName", f.apellido.trim())
    if (f.clave.isNotEmpty()) cuerpo.put("password", f.clave)
    return cuerpo
}

/** El acceso recién dado: la contraseña solo existe aquí, una vez (`null` si ya tenía cuenta y se le dio el evento sin tocarla). */
class AccesoDePromotor(val userId: String, val correo: String, val clave: String?, val cuentaNueva: Boolean) {
    // Nunca se imprime la contraseña por accidente (registros, depuración).
    override fun toString(): String = "AccesoDePromotor(correo=$correo, cuentaNueva=$cuentaNueva)"
}

fun parseAccesoDePromotor(raw: String): AccesoDePromotor {
    val o = JSONObject(raw)
    return AccesoDePromotor(
        userId = o.txt("userId"),
        correo = o.txt("email"),
        clave = o.txt("password").ifBlank { null },
        cuentaNueva = o.optBoolean("newAccount", false),
    )
}

/** El texto que se comparte con el promotor para que entre. Sin la dirección de la app: la persona ya sabe dónde. */
fun mensajeDeAccesoDePromotor(a: AccesoDePromotor, eventoTitulo: String): String = buildString {
    append("Ya tienes acceso como promotor de «").append(eventoTitulo).append("» en Black Ticket.\n")
    append("Correo: ").append(a.correo)
    if (a.clave != null) append("\nContraseña: ").append(a.clave).append("\nCámbiala al entrar.")
    else append("\nEntra con tu contraseña de siempre.")
}
