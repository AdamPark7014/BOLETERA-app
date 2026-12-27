package mx.boletera.mobile.data

import org.json.JSONObject

// ───────────────────────── M-ADMIN-3 · Marca y tienda ─────────────────────────
//
// Tres cosas distintas viven detrás de una sola pantalla, cada una en su ruta:
//   · Identidad visual: color principal, logo y subdominio  → `GET/POST admin/branding`   (ADMIN, SUPER_ADMIN)
//   · Textos de la tienda: titular, subtítulo, WhatsApp      → `GET/POST admin/site-content` (POST REEMPLAZA todo el contenido)
//   · Datos de la organización: nombre, descripción, sitio…  → `GET/PATCH organization/:orgId`
// Lo único que cambia lo que ve el comprador hoy es el color principal, el titular, el subtítulo y el WhatsApp; el logo sirve al
// buscador y a la vista previa. El correo y el PDF de boletos llevan la marca de Black Ticket y no cambian con esto.
// No hay ruta para subir archivos de la organización: el logo es un enlace https (o una ruta del sitio), nunca un archivo.

/** El tema guardado de la organización (`TenantTheme`). */
data class TemaDeMarca(val colorPrincipal: String, val logo: String?, val subdominio: String?)

/** Los textos de la tienda; `crudo` es el contenido completo tal como llegó, para devolverlo entero al guardar. */
data class ContenidoDeTienda(
    val titular: String,
    val subtitulo: String,
    val whatsapp: String,
    val fotosDelInicio: Int,
    val primeraFoto: String?,
    internal val crudo: JSONObject,
)

/** Los datos de la ficha de la organización que se pueden cambiar desde el teléfono. */
data class FichaDeOrganizacion(
    val nombre: String,
    val descripcion: String,
    val sitio: String,
    val correo: String,
    val telefono: String,
)

/** Lo que la persona escribe en la pantalla, todo como texto. */
data class FormaDeMarca(
    val color: String,
    val logo: String,
    val subdominio: String,
    val titular: String,
    val subtitulo: String,
    val whatsapp: String,
    val nombre: String,
    val descripcion: String,
    val sitio: String,
    val correo: String,
    val telefono: String,
)

/** Todo lo leído de una organización. */
data class MarcaLeida(val tema: TemaDeMarca, val contenido: ContenidoDeTienda, val ficha: FichaDeOrganizacion)

const val COLOR_POR_OMISION = "#171717"

/** El titular y el subtítulo que la tienda enseña cuando no se escribe nada (los de `HomeHero.tsx`). */
const val TITULAR_POR_OMISION = "Vive la emoción en vivo"
const val SUBTITULO_POR_OMISION = "Boletos oficiales para conciertos, festivales y deportes en todo México. Precio final con cargos incluidos."

/** Tope que la app se pone para que el titular y el subtítulo quepan en la portada de un teléfono (el API no limita). */
const val MAXIMO_TITULAR = 70
const val MAXIMO_SUBTITULO = 160

/** Los colores listos para tocar: oscuros y de buen contraste con texto blanco, y el negro de la casa. */
val COLORES_SUGERIDOS: List<Pair<String, String>> = listOf(
    "Negro" to "#171717",
    "Rojo" to "#B3261E",
    "Vino" to "#7A1F3D",
    "Naranja" to "#C2410C",
    "Dorado" to "#8A6A00",
    "Verde" to "#1B6E3E",
    "Azul" to "#1D4ED8",
    "Morado" to "#6D28D9",
)

private val SUBDOMINIOS_RESERVADOS = setOf(
    "www", "admin", "api", "app", "apps", "taquilla", "boletos", "tienda", "panel", "portero", "acceso", "puerta", "auth", "login",
    "cuenta", "cuentas", "mail", "correo", "smtp", "static", "cdn", "assets", "media", "docs", "status", "monitor", "soporte", "ayuda",
    "help", "blog", "pagos", "pago", "checkout", "staging", "dev", "test", "demo", "ia", "blackticket", "black-ticket", "root",
    "administrador", "superadmin", "webhook", "webhooks",
)

private val FORMA_DE_COLOR = Regex("^#[0-9A-Fa-f]{6}$")
private val FORMA_DE_SUBDOMINIO = Regex("^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$")
private val FORMA_DE_CORREO = Regex("^[^@\\s]+@[^@\\s]+\\.[^@\\s]{2,}$")

private fun JSONObject.txt(k: String): String = if (isNull(k)) "" else optString(k, "").trim()

// ───────────────────────── Lectura ─────────────────────────

fun parseTemaDeMarca(raw: String): TemaDeMarca {
    val o = JSONObject(raw)
    return TemaDeMarca(
        colorPrincipal = o.txt("primaryColor").takeIf { FORMA_DE_COLOR.matches(it) } ?: COLOR_POR_OMISION,
        logo = o.txt("logoUrl").ifBlank { null },
        subdominio = o.txt("subdomain").ifBlank { null },
    )
}

fun parseContenidoDeTienda(raw: String): ContenidoDeTienda {
    val o = JSONObject(raw)
    val fotos = o.optJSONArray("heroSlides")
    return ContenidoDeTienda(
        titular = o.txt("heroHeadline"),
        subtitulo = o.txt("heroSubcopy"),
        whatsapp = o.txt("supportWhatsapp"),
        fotosDelInicio = fotos?.length() ?: 0,
        primeraFoto = fotos?.optJSONObject(0)?.txt("url")?.ifBlank { null },
        crudo = o,
    )
}

fun parseFichaDeOrganizacion(raw: String): FichaDeOrganizacion {
    val o = JSONObject(raw)
    return FichaDeOrganizacion(
        nombre = o.txt("name"),
        descripcion = o.txt("description"),
        sitio = o.txt("website"),
        correo = o.txt("email"),
        telefono = o.txt("phone"),
    )
}

/** La forma de la pantalla con lo que hay guardado. */
fun formaDeMarca(m: MarcaLeida) = FormaDeMarca(
    color = m.tema.colorPrincipal,
    logo = m.tema.logo.orEmpty(),
    subdominio = m.tema.subdominio.orEmpty(),
    titular = m.contenido.titular,
    subtitulo = m.contenido.subtitulo,
    whatsapp = m.contenido.whatsapp,
    nombre = m.ficha.nombre,
    descripcion = m.ficha.descripcion,
    sitio = m.ficha.sitio,
    correo = m.ficha.correo,
    telefono = m.ficha.telefono,
)

// ───────────────────────── Validación (espejo de lo que revisa el API) ─────────────────────────

/** «#abc» o «abc» o «#AABBCC» → «#AABBCC»; null si no es un color. */
fun normalizarColor(texto: String): String? {
    var t = texto.trim().removePrefix("#")
    if (t.length == 3) t = t.map { "$it$it" }.joinToString("")
    val con = "#$t"
    return if (FORMA_DE_COLOR.matches(con)) con.uppercase() else null
}

/** El WhatsApp como lo guarda el servidor: solo dígitos con lada de país; null si no parece un teléfono. */
fun normalizarWhatsapp(texto: String): String? {
    var d = texto.filter { it.isDigit() }
    if (d.length == 10) d = "52$d"
    if (d.length == 13 && d.startsWith("521")) d = "52" + d.drop(3)
    return d.takeIf { it.length in 11..15 }
}

/** «5212221234567» → «+52 222 123 4567» para leerlo; si no tiene la forma de México, «+» y los dígitos. */
fun whatsappLegible(digitos: String): String {
    val d = digitos.filter { it.isDigit() }
    if (d.length == 12 && d.startsWith("52")) return "+52 ${d.substring(2, 5)} ${d.substring(5, 8)} ${d.substring(8)}"
    return if (d.isBlank()) "" else "+$d"
}

/**
 * Errores por campo; vacío = se puede guardar. `direccionGuardada`: la que ya tiene la tienda no se revisa (no se manda si no cambia);
 * si no, una organización con un nombre hoy reservado no podía guardar ni el color.
 */
fun validarMarca(f: FormaDeMarca, direccionGuardada: String? = null): Map<String, String> = buildMap {
    if (normalizarColor(f.color) == null) put("color", "El color va como #RRGGBB, por ejemplo #B3261E.")
    val logo = f.logo.trim()
    if (logo.isNotEmpty() && !(logo.length <= 1000 && (Regex("^https://[^\\s\"'<>]+$").matches(logo) || Regex("^/[^/\\s\"'<>][^\\s\"'<>]*$").matches(logo)))) {
        put("logo", "El logo va como un enlace que empiece con https://.")
    }
    val sub = f.subdominio.trim().lowercase()
    if (sub.isNotEmpty() && sub != direccionGuardada) {
        if (!FORMA_DE_SUBDOMINIO.matches(sub)) put("subdominio", "De 3 a 40 letras minúsculas, números o guiones; sin empezar ni terminar en guion.")
        else if (sub in SUBDOMINIOS_RESERVADOS) put("subdominio", "Ese nombre está reservado: elige otro.")
    }
    if (f.titular.trim().length > MAXIMO_TITULAR) put("titular", "Cabe en $MAXIMO_TITULAR letras para que se lea completo en el teléfono.")
    if (f.subtitulo.trim().length > MAXIMO_SUBTITULO) put("subtitulo", "Cabe en $MAXIMO_SUBTITULO letras para que se lea completo en el teléfono.")
    if (f.whatsapp.isNotBlank() && normalizarWhatsapp(f.whatsapp) == null) put("whatsapp", "No parece un teléfono: escribe 10 dígitos o el número con lada de país.")
    if (f.nombre.isBlank()) put("nombre", "Pon el nombre de la organización.")
    else if (f.nombre.trim().length > 500) put("nombre", "Es demasiado largo.")
    if (f.descripcion.trim().length > 500) put("descripcion", "Cabe en 500 letras.")
    val sitio = f.sitio.trim()
    if (sitio.isNotEmpty() && !Regex("^https?://\\S+$", RegexOption.IGNORE_CASE).matches(sitio)) put("sitio", "El sitio va como un enlace que empiece con https://.")
    val correo = f.correo.trim()
    if (correo.isNotEmpty() && !FORMA_DE_CORREO.matches(correo)) put("correo", "Revisa el correo.")
    if (f.telefono.trim().length > 500) put("telefono", "Es demasiado largo.")
}

// ───────────────────────── Lo que se manda: solo lo que cambió ─────────────────────────

/** Qué partes cambiaron respecto de lo guardado; ninguna = no hay nada que guardar. */
data class CambiosDeMarca(val tema: Boolean, val contenido: Boolean, val ficha: Boolean) {
    val hay: Boolean get() = tema || contenido || ficha
}

fun cambiosDeMarca(original: MarcaLeida, f: FormaDeMarca): CambiosDeMarca {
    val t = original.tema
    val c = original.contenido
    val o = original.ficha
    return CambiosDeMarca(
        tema = (normalizarColor(f.color) ?: f.color.trim()) != t.colorPrincipal.uppercase() ||
            f.logo.trim() != t.logo.orEmpty() ||
            f.subdominio.trim().lowercase() != t.subdominio.orEmpty(),
        contenido = f.titular.trim() != c.titular ||
            f.subtitulo.trim() != c.subtitulo ||
            (normalizarWhatsapp(f.whatsapp) ?: f.whatsapp.trim()) != (normalizarWhatsapp(c.whatsapp) ?: c.whatsapp),
        ficha = f.nombre.trim() != o.nombre ||
            f.descripcion.trim() != o.descripcion ||
            f.sitio.trim() != o.sitio ||
            f.correo.trim() != o.correo ||
            f.telefono.trim() != o.telefono,
    )
}

/** `POST admin/branding`: solo los campos que cambiaron (vacío borra el logo o el subdominio). null = nada que mandar. */
fun cuerpoDeTema(original: TemaDeMarca, f: FormaDeMarca): JSONObject? {
    val cuerpo = JSONObject()
    val color = normalizarColor(f.color)
    if (color != null && color != original.colorPrincipal.uppercase()) cuerpo.put("primaryColor", color)
    if (f.logo.trim() != original.logo.orEmpty()) cuerpo.put("logoUrl", f.logo.trim())
    if (f.subdominio.trim().lowercase() != original.subdominio.orEmpty()) cuerpo.put("subdomain", f.subdominio.trim().lowercase())
    return cuerpo.takeIf { it.length() > 0 }
}

/**
 * `POST admin/site-content` REEMPLAZA todo el contenido: se manda el que llegó (fotos del inicio, tarjetas y ciudades intactas) con solo
 * el titular, el subtítulo y el WhatsApp cambiados. Vacío los quita y la tienda usa su texto de siempre.
 */
fun cuerpoDeContenido(original: ContenidoDeTienda, f: FormaDeMarca): JSONObject {
    val copia = JSONObject(original.crudo.toString())
    fun poner(clave: String, valor: String?) {
        if (valor.isNullOrBlank()) copia.remove(clave) else copia.put(clave, valor)
    }
    poner("heroHeadline", f.titular.trim())
    poner("heroSubcopy", f.subtitulo.trim())
    poner("supportWhatsapp", normalizarWhatsapp(f.whatsapp))
    return JSONObject().put("siteContent", copia)
}

/** `PATCH organization/:orgId`: solo lo que cambió; un dato opcional vaciado se manda como `null`. null = nada que mandar. */
fun cuerpoDeFicha(original: FichaDeOrganizacion, f: FormaDeMarca): JSONObject? {
    val cuerpo = JSONObject()
    if (f.nombre.trim() != original.nombre) cuerpo.put("name", f.nombre.trim())
    fun opcional(clave: String, nuevo: String, viejo: String) {
        if (nuevo.trim() != viejo) cuerpo.put(clave, if (nuevo.isBlank()) JSONObject.NULL else nuevo.trim())
    }
    opcional("description", f.descripcion, original.descripcion)
    opcional("website", f.sitio, original.sitio)
    opcional("email", f.correo, original.correo)
    opcional("phone", f.telefono, original.telefono)
    return cuerpo.takeIf { it.length() > 0 }
}

// ───────────────────────── Vista previa ─────────────────────────

/** Lo que enseña la vista previa de la tienda; se arma con lo escrito, no con lo guardado. */
data class VistaPreviaDeTienda(
    val color: String,
    val logo: String?,
    val nombre: String,
    val titular: String,
    val subtitulo: String,
    val whatsapp: String?,
    val foto: String?,
    val textoPropio: Boolean,
)

fun vistaPrevia(f: FormaDeMarca, primeraFoto: String?): VistaPreviaDeTienda = VistaPreviaDeTienda(
    color = normalizarColor(f.color) ?: COLOR_POR_OMISION,
    logo = f.logo.trim().takeIf { it.isNotEmpty() && validarMarca(f)["logo"] == null },
    nombre = f.nombre.trim().ifBlank { "Tu organización" },
    titular = f.titular.trim().ifBlank { TITULAR_POR_OMISION },
    subtitulo = f.subtitulo.trim().ifBlank { SUBTITULO_POR_OMISION },
    whatsapp = normalizarWhatsapp(f.whatsapp)?.let { whatsappLegible(it) },
    foto = primeraFoto,
    textoPropio = f.titular.isNotBlank() || f.subtitulo.isNotBlank(),
)

/** Lo que cambió, dicho en una frase corta para el aviso al guardar. */
fun resumenDeCambios(c: CambiosDeMarca): String {
    val partes = buildList {
        if (c.tema) add("la marca")
        if (c.contenido) add("los textos de la tienda")
        if (c.ficha) add("los datos de la organización")
    }
    return when (partes.size) {
        0 -> "No había nada que guardar."
        1 -> "Se guardó ${partes[0]}."
        2 -> "Se guardaron ${partes[0]} y ${partes[1]}."
        else -> "Se guardaron ${partes[0]}, ${partes[1]} y ${partes[2]}."
    }
}
