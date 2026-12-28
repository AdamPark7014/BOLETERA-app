package mx.boletera.mobile.data

import java.net.URLEncoder
import org.json.JSONArray
import org.json.JSONObject

/*
 * Promotor, «Sala» y «Accesos» en el teléfono (paridad PARCIAL con `apps/admin/components/salas`, módulos «Sala» y «Accesos»
 * del portal del promotor; rutas `client-hub` (rutas)).
 *
 *  · Sala: los hilos de soporte con Black Ticket de UN evento. Se leen, se responde, se abre uno nuevo y quien puede marca
 *    «Resuelto» o «Reabrir». El servidor decide qué hilos ve cada quien (círculo); aquí solo se pinta.
 *  · Accesos: las cuentas de la organización por sucursal. Se deshabilitan o habilitan y se les pide contraseña nueva.
 *
 * NO se porta (sigue en la web): Gestionar un hilo (estado, a quién se lo ven, responsable, prioridad), resumen con IA,
 * protocolos con pasos, notas internas, «Ver contraseña» de la bóveda (pide la contraseña de quien administra), crear
 * sucursales y accesos en lote con IA y el correo de recuperación. La regla de negocio vive en el API.
 */

data class HiloDeSala(
    val id: String,
    val titulo: String,
    val tema: String,
    val prioridad: String,
    val estado: String,
    val ultimoMensaje: String,
    val teToca: Boolean,
    val responsable: String?,
    val puedeEscribir: Boolean,
) {
    val resuelto: Boolean get() = estado == "RESUELTO"
}

data class ResumenDeSala(val abiertos: Int, val urgentes: Int, val teToca: Int, val resueltos: Int)

data class SalaDelEvento(
    val eventoId: String,
    val evento: String,
    val puedeAbrirHilos: Boolean,
    /** Con quién se puede compartir un hilo nuevo; vacío para quien es del cliente (el promotor): ahí no se elige. */
    val comparticiones: List<String>,
    val resumen: ResumenDeSala,
    val hilos: List<HiloDeSala>,
)

data class MensajeDeHilo(
    val id: String,
    /** USER, SYSTEM o AI. */
    val tipo: String,
    val texto: String,
    val interno: Boolean,
    val autor: String?,
    val circulo: String?,
    val mio: Boolean,
    val creado: String,
)

data class HiloAbierto(
    val hilo: HiloDeSala,
    val mensajes: List<MensajeDeHilo>,
    val puedeResponder: Boolean,
    val puedeCambiarEstado: Boolean,
)

data class CuentaDeAcceso(
    val id: String,
    val nombre: String,
    val tipo: String,
    /** PUNTO (una taquilla, una puerta) o PERSONA. */
    val clase: String,
    val sucursal: String?,
    val usuario: String,
    val correo: String?,
    val activa: Boolean,
    val ultimoAcceso: String?,
    val enBoveda: Boolean,
)

private fun JSONObject.salaTextoONulo(k: String): String? =
    if (!has(k) || isNull(k)) null else optString(k).trim().takeIf { it.isNotEmpty() && it != "null" }

private fun JSONObject.salaTexto(k: String): String = salaTextoONulo(k).orEmpty()

internal fun parseHilo(o: JSONObject): HiloDeSala = HiloDeSala(
    id = o.salaTexto("id"),
    titulo = o.salaTexto("title"),
    tema = o.salaTexto("topic"),
    prioridad = o.salaTextoONulo("priority") ?: "NORMAL",
    estado = o.salaTextoONulo("status") ?: "ABIERTO",
    ultimoMensaje = o.salaTextoONulo("lastMessageAt") ?: o.salaTexto("createdAt"),
    teToca = o.optBoolean("waitingOnYou", false),
    responsable = o.salaTextoONulo("assignee"),
    puedeEscribir = o.optBoolean("canPost", false),
)

internal fun parseSalaDelEvento(raw: String): SalaDelEvento {
    val o = JSONObject(raw)
    val evento = o.optJSONObject("event")
    val yo = o.optJSONObject("me")
    val brief = o.optJSONObject("brief")
    val hilos = o.optJSONArray("threads") ?: JSONArray()
    val opciones = yo?.optJSONArray("shareChoices") ?: JSONArray()
    return SalaDelEvento(
        eventoId = evento?.salaTexto("id").orEmpty(),
        evento = evento?.salaTexto("title").orEmpty(),
        puedeAbrirHilos = yo?.optBoolean("canStartThreads", false) ?: false,
        comparticiones = (0 until opciones.length()).map { opciones.optString(it) }.filter { it.isNotBlank() },
        resumen = ResumenDeSala(
            abiertos = brief?.optInt("open", 0) ?: 0,
            urgentes = brief?.optInt("urgent", 0) ?: 0,
            teToca = brief?.optInt("waitingOnYou", 0) ?: 0,
            resueltos = brief?.optInt("resolved", 0) ?: 0,
        ),
        hilos = (0 until hilos.length()).mapNotNull { hilos.optJSONObject(it) }.map(::parseHilo).filter { it.id.isNotEmpty() },
    )
}

/** Una conversación de cualquier evento que espera al equipo (`client-hub/inbox`). */
data class HiloPendiente(val hilo: HiloDeSala, val evento: String)

internal fun parseHilosPendientes(raw: String): List<HiloPendiente> {
    val a = JSONObject(raw).optJSONArray("items") ?: JSONArray()
    return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
        .map { HiloPendiente(parseHilo(it), it.salaTexto("eventTitle")) }.filter { it.hilo.id.isNotEmpty() }
}

internal fun parseHiloAbierto(raw: String): HiloAbierto {
    val o = JSONObject(raw)
    val yo = o.optJSONObject("me")
    val mensajes = o.optJSONArray("messages") ?: JSONArray()
    return HiloAbierto(
        hilo = parseHilo(o),
        mensajes = (0 until mensajes.length()).mapNotNull { mensajes.optJSONObject(it) }.map { m ->
            MensajeDeHilo(
                id = m.salaTexto("id"),
                tipo = m.salaTextoONulo("kind") ?: "USER",
                texto = m.salaTexto("body"),
                interno = m.optBoolean("internal", false),
                autor = m.salaTextoONulo("author"),
                circulo = m.salaTextoONulo("authorCircle"),
                mio = m.optBoolean("mine", false),
                creado = m.salaTexto("createdAt"),
            )
        },
        puedeResponder = yo?.optBoolean("canPost", false) ?: false,
        puedeCambiarEstado = yo?.optBoolean("canSetStatus", false) ?: false,
    )
}

internal fun parseCuentasDeAcceso(raw: String): List<CuentaDeAcceso> {
    val a = JSONArray(raw)
    return (0 until a.length()).mapNotNull { a.optJSONObject(it) }.map { o ->
        CuentaDeAcceso(
            id = o.salaTexto("id"),
            nombre = o.salaTextoONulo("label") ?: o.salaTexto("username"),
            tipo = o.salaTexto("type"),
            clase = o.salaTextoONulo("kind") ?: "PERSONA",
            sucursal = o.salaTextoONulo("branch"),
            usuario = o.salaTexto("username"),
            correo = o.salaTextoONulo("email"),
            activa = o.optBoolean("active", true),
            ultimoAcceso = o.salaTextoONulo("lastLogin"),
            enBoveda = o.optBoolean("inVault", false),
        )
    }.filter { it.id.isNotEmpty() }
}

/** Lo que contestó «contraseña nueva»: se mandó un enlace al correo, o quedó en la bóveda de quien administra. */
data class ContrasenaNueva(val enviada: Boolean)

/** Reglas puras de Sala y Accesos (probadas sin pantalla). */
object SalaLogica {
    const val TEXTO_MINIMO = 2
    const val TEXTO_MAXIMO = 4000
    const val SIN_SUCURSAL = "Sin sucursal"

    const val SIN_HILOS = "Todavía no hay conversaciones"
    const val SIN_HILOS_TEXTO = "Cuando necesites algo de Black Ticket, abre una conversación y el equipo te contesta aquí."
    const val SIN_RESUELTOS = "Todavía no hay conversaciones resueltas"
    const val SIN_CUENTAS = "Sin accesos todavía"
    const val SIN_CUENTAS_TEXTO = "Black Ticket crea las sucursales y los accesos de tu organización. Si falta alguno, escríbele desde Sala."

    fun etiquetaDeTema(t: String): String = when (t.uppercase()) {
        "AVANCE" -> "Avance"
        "INCIDENCIA" -> "Incidencia"
        "PREGUNTA" -> "Pregunta"
        "PAGOS" -> "Pagos"
        "ACCESO" -> "Acceso"
        "AVISO" -> "Aviso"
        else -> ""
    }

    fun etiquetaDePrioridad(p: String): String = when (p.uppercase()) {
        "URGENTE" -> "Urgente"
        "ALTA" -> "Alta"
        "BAJA" -> "Baja"
        else -> ""
    }

    fun etiquetaDeCirculo(c: String?): String = when (c?.uppercase()) {
        "DIRECCION" -> "Dirección"
        "CUENTA" -> "Black Ticket"
        "CLIENTE" -> "Cliente"
        "CAMPO" -> "Campo"
        else -> ""
    }

    fun etiquetaDeTipoDeCuenta(t: String): String = when (t.uppercase()) {
        "SUCURSAL" -> "Sucursal"
        "PUNTO_DE_VENTA" -> "Punto de venta"
        "TAQUILLA" -> "Taquilla"
        "PUERTA" -> "Puerta"
        "STAFF" -> "Staff"
        "ADMIN_CLIENTE" -> "Administrador"
        else -> t
    }

    /** Las conversaciones que le tocan primero (esperan su respuesta), luego las urgentes y luego las más recientes. */
    fun hilosVisibles(hilos: List<HiloDeSala>, resueltos: Boolean): List<HiloDeSala> =
        hilos.filter { it.resuelto == resueltos }.sortedWith(
            Comparator { a, b ->
                when {
                    a.teToca != b.teToca -> if (a.teToca) -1 else 1
                    (a.prioridad == "URGENTE") != (b.prioridad == "URGENTE") -> if (a.prioridad == "URGENTE") -1 else 1
                    else -> b.ultimoMensaje.compareTo(a.ultimoMensaje)
                }
            },
        )

    fun resumenDeSala(r: ResumenDeSala): String {
        val partes = mutableListOf<String>()
        partes += if (r.abiertos == 1) "1 abierta" else "${r.abiertos} abiertas"
        if (r.teToca > 0) partes += "${r.teToca} te ${if (r.teToca == 1) "toca" else "tocan"}"
        if (r.urgentes > 0) partes += if (r.urgentes == 1) "1 urgente" else "${r.urgentes} urgentes"
        return partes.joinToString(" · ")
    }

    fun puedeEnviar(texto: String): Boolean = texto.trim().length >= TEXTO_MINIMO && texto.length <= TEXTO_MAXIMO

    /** Mensaje nuevo en un hilo. */
    fun cuerpoDeMensaje(texto: String): JSONObject = JSONObject().put("body", texto.trim())

    /**
     * Hilo nuevo. Quien es del cliente no elige con quién se comparte (el servidor lo decide); quien sí puede, lo abre «Solo equipo» y
     * con respuestas, igual que la web.
     */
    fun cuerpoDeHiloNuevo(texto: String, comparticiones: List<String>): JSONObject {
        val o = JSONObject().put("body", texto.trim())
        if (comparticiones.isNotEmpty()) o.put("share", "EQUIPO").put("allowReplies", true)
        return o
    }

    fun cuerpoDeEstado(resuelto: Boolean): JSONObject = JSONObject().put("status", if (resuelto) "RESUELTO" else "ABIERTO")

    /** Quién escribió y de qué círculo («Black Ticket»); «Tú» para lo propio. */
    fun autorDe(m: MensajeDeHilo): String {
        if (m.mio) return "Tú"
        val nombre = m.autor ?: "Alguien"
        val circulo = etiquetaDeCirculo(m.circulo)
        return if (circulo.isBlank()) nombre else "$nombre · $circulo"
    }

    /** Los avisos del sistema y de la IA no son un globo de conversación. */
    fun esMensajeDePersona(m: MensajeDeHilo): Boolean = m.tipo.equals("USER", ignoreCase = true)

    /** Cuentas por sucursal, en el orden en que llegan; la búsqueda mira nombre, usuario y sucursal. */
    fun cuentasPorSucursal(cuentas: List<CuentaDeAcceso>, consulta: String): List<Pair<String, List<CuentaDeAcceso>>> {
        val q = consulta.trim().lowercase()
        val filtradas = cuentas.filter {
            q.isEmpty() || it.nombre.lowercase().contains(q) || it.usuario.lowercase().contains(q) || (it.sucursal ?: "").lowercase().contains(q)
        }
        val grupos = LinkedHashMap<String, MutableList<CuentaDeAcceso>>()
        for (c in filtradas) grupos.getOrPut(c.sucursal ?: SIN_SUCURSAL) { ArrayList() }.add(c)
        return grupos.map { it.key to it.value.toList() }
    }

    fun etiquetaDeCuenta(c: CuentaDeAcceso): String =
        listOf(etiquetaDeTipoDeCuenta(c.tipo), if (c.clase == "PUNTO") "Punto" else "Persona", if (c.activa) "Activa" else "Deshabilitada")
            .filter { it.isNotBlank() }
            .joinToString(" · ")

    /** El botón de contraseña: un punto (taquilla, puerta) recibe una nueva; una persona, un enlace a su correo. */
    fun textoDeContrasena(c: CuentaDeAcceso): String = if (c.clase == "PUNTO") "Contraseña nueva" else "Enviar enlace"

    fun avisoDeContrasena(c: CuentaDeAcceso, r: ContrasenaNueva): String =
        if (r.enviada) "Enviamos el enlace a ${c.correo ?: "su correo"}." else "${c.nombre}: la contraseña nueva quedó en la bóveda de Black Ticket."

    fun avisoDeActiva(c: CuentaDeAcceso, ahoraActiva: Boolean): String = "${c.nombre}: ${if (ahoraActiva) "habilitada" else "deshabilitada"}."

    fun preguntaDeContrasena(c: CuentaDeAcceso): String =
        if (c.clase == "PUNTO") "¿Cambiar la contraseña de ${c.nombre}?" else "¿Enviar el enlace de contraseña a ${c.nombre}?"

    fun detalleDeContrasena(c: CuentaDeAcceso): String =
        if (c.clase == "PUNTO") "La contraseña de ahora deja de servir en cuanto se cambie. Quien la usa necesitará la nueva."
        else "Le llega un enlace a ${c.correo ?: "su correo"} para elegir una contraseña nueva."
}

/** `client-hub` (rutas) del portal del promotor. El servidor filtra por círculo y por cliente: lo que no le toca responde 404. */
class PromotorSalaApi(private val api: ApiClient) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    suspend fun sala(eventoId: String): SalaDelEvento = parseSalaDelEvento(api.get("client-hub/events/${enc(eventoId)}/room"))

    suspend fun pendientes(): List<HiloPendiente> = parseHilosPendientes(api.get("client-hub/inbox"))

    suspend fun hilo(hiloId: String): HiloAbierto = parseHiloAbierto(api.get("client-hub/threads/${enc(hiloId)}"))

    suspend fun abrirHilo(eventoId: String, texto: String, comparticiones: List<String>): HiloAbierto =
        parseHiloAbierto(api.post("client-hub/events/${enc(eventoId)}/room/threads", SalaLogica.cuerpoDeHiloNuevo(texto, comparticiones)))

    suspend fun responder(hiloId: String, texto: String): HiloAbierto =
        parseHiloAbierto(api.post("client-hub/threads/${enc(hiloId)}/messages", SalaLogica.cuerpoDeMensaje(texto)))

    suspend fun marcarResuelto(hiloId: String, resuelto: Boolean): HiloAbierto =
        parseHiloAbierto(api.patch("client-hub/threads/${enc(hiloId)}", SalaLogica.cuerpoDeEstado(resuelto)))

    suspend fun cuentas(): List<CuentaDeAcceso> = parseCuentasDeAcceso(api.get("client-hub/accounts/mine"))

    suspend fun cambiarActiva(cuentaId: String, activa: Boolean) {
        api.patch("client-hub/accounts/${enc(cuentaId)}", JSONObject().put("active", activa))
    }

    suspend fun contrasenaNueva(cuentaId: String): ContrasenaNueva {
        val raw = api.post("client-hub/accounts/${enc(cuentaId)}/password", JSONObject())
        val enviada = runCatching { JSONObject(raw).optBoolean("sent", false) }.getOrDefault(false)
        return ContrasenaNueva(enviada)
    }
}
