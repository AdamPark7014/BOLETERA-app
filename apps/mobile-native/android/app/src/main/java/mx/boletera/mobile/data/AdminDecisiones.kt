package mx.boletera.mobile.data

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject

/*
 * «Lo que espera tu decisión» de Hoy. Son las MISMAS reglas, el mismo orden y las mismas palabras que el panel web
 * (`apps/admin/lib/sistema-hoy.ts`): si cambian allá, cambian aquí y en `AdminDecisiones.swift`.
 */

/** Qué clase de pendiente es: decide el botón y el ícono. */
enum class TipoDeDecision { SIN_BOLETOS, REEMBOLSO, SIN_RED, PAGOS, CONTRACARGOS, AVISO }

/** Una fila de la lista. */
data class Decision(
    val clave: String,
    val tipo: TipoDeDecision,
    /** El ícono 3D (`v5_mod_<icono>`). */
    val icono: String,
    val titulo: String,
    val detalle: String,
    val monto: Double?,
    /** Desde cuándo espera (ISO). */
    val desde: String?,
    /** Cuántas cosas representa la fila (suma del «N cosas esperan tu decisión»). */
    val cuenta: Int,
    val destino: DestinoAtencion,
)

data class ListaDeDecisiones(val filas: List<Decision>, val total: Int)

/** Lo leído del servidor para armar la lista. */
data class PendientesDeDecidir(
    val porReembolsar: List<OrdenAdmin> = emptyList(),
    val totalPorReembolsar: Int = porReembolsar.size,
    val reembolsos: List<ReembolsoAdmin> = emptyList(),
    val hayMasReembolsos: Boolean = false,
    val sinRed: Int = 0,
    val sinConfirmar: List<OrdenAdmin> = emptyList(),
    val totalSinConfirmar: Int = sinConfirmar.size,
    /** Lo cobrado sin boleto que falta devolver; null si no hay nada o el servidor todavía no lo contesta. */
    val porDevolver: PorDevolver? = null,
    /** Alguna de las lecturas falló: la lista puede estar corta y hay que decirlo. */
    val incompleto: Boolean = false,
)

/** Dinero de una moneda: pesos y dólares nunca se suman. */
data class MontoPorMoneda(val moneda: String, val monto: Double)

/** `GET admin/orders/por-devolver`: cuántos cobros, cuánto por moneda y desde cuándo espera el más viejo. */
data class PorDevolver(val cuantos: Int, val montos: List<MontoPorMoneda>, val desde: String?) {
    /** «$3,348.00», «US$50.00». */
    val cifras: List<String>
        get() = montos.map { m ->
            val cifra = FormatoEquipo.pesos(m.monto, 2)
            when (m.moneda) {
                "MXN" -> cifra
                "USD" -> "US$cifra"
                else -> "$cifra ${m.moneda}"
            }
        }

    /** «3 cobros · el más viejo hace 2 días». */
    fun detalle(ahora: Long): String {
        val hace = haceCuantoEspera(desde, ahora)
        val cobros = if (cuantos == 1) "1 cobro" else "${FormatoEquipo.entero(cuantos)} cobros"
        return when {
            hace.isEmpty() -> cobros
            cuantos == 1 -> "$cobros · $hace"
            else -> "$cobros · el más viejo $hace"
        }
    }
}

/** Null con la cuenta en cero: no hay nada que enseñar. */
internal fun parsePorDevolver(json: String): PorDevolver? {
    val o = JSONObject(json)
    val cuantos = o.optInt("count", 0)
    if (cuantos <= 0) return null
    val lista = o.optJSONArray("amounts") ?: JSONArray()
    val montos = (0 until lista.length()).mapNotNull { i ->
        val m = lista.optJSONObject(i) ?: return@mapNotNull null
        val monto = m.optDouble("amount", 0.0)
        val moneda = m.optString("currency").trim().uppercase()
        if (monto > 0.0 && moneda.isNotEmpty()) MontoPorMoneda(moneda, monto) else null
    }
    return PorDevolver(cuantos, montos, if (o.isNull("since")) null else o.optString("since").ifBlank { null })
}

private val CANAL_DE_COMPRA = mapOf(
    "WEB" to "en la web", "MOBILE" to "en la app", "APP" to "en la app", "TAQUILLA" to "en taquilla", "PHONE" to "por teléfono",
)

private fun quienCompro(o: OrdenAdmin): String = o.comprador?.trim()?.takeIf { it.isNotEmpty() } ?: "Comprador sin nombre"

private fun juntar(vararg partes: String?): String = partes.filterNot { it.isNullOrBlank() }.joinToString(" · ")

/** «General — Gala en el Foro» → «General (Gala en el Foro)». */
internal fun zonaConEvento(nombre: String): String {
    val partes = nombre.split(" — ", limit = 2)
    return if (partes.size == 2 && partes.none { it.isBlank() }) "${partes[0].trim()} (${partes[1].trim()})" else nombre
}

/** «Diego y Karla», «Diego, Karla y 3 más». */
internal fun nombresJuntos(lista: List<String>, total: Int): String {
    val dos = lista.take(2)
    val resto = total - dos.size
    return if (resto > 0) "${dos.joinToString(", ")} y $resto más" else dos.joinToString(" y ")
}

/** «Inventario bajo — VIP» son el aviso y a quién le toca. «General — Gala» se dice «General (Gala)»: junto a otro nombre no se confunde. */
private fun tituloYNombre(a: AlertaOperativa): Pair<String, String> {
    val titulo = (if (a.dominio == "inventory") textoDeAlertaDeInventario(a).first else a.titulo)
    val partes = titulo.split(" — ", limit = 2)
    val nombre = a.etiqueta.ifBlank { partes.getOrNull(1) ?: titulo }
    return partes[0].trim() to zonaConEvento(nombre.trim())
}

/**
 * La lista en orden: el dinero cobrado sin boleto, los reembolsos pedidos (el más viejo arriba), las ventas sin red, los pagos sin
 * confirmar, los contracargos y los avisos de inventario. El ritmo de venta no entra: se ve en cada evento.
 */
fun armarDecisiones(p: PendientesDeDecidir, contracargos: Int, alertas: List<AlertaOperativa>): ListaDeDecisiones {
    val filas = buildList {
        p.porReembolsar.forEach { o ->
            add(
                Decision(
                    clave = "sb-${o.id}", tipo = TipoDeDecision.SIN_BOLETOS, icono = "a_sinboletos",
                    titulo = "${quienCompro(o)} pagó y no recibió boletos",
                    detalle = juntar(
                        if (o.boletos > 0) "${FormatoEquipo.boletos(o.boletos)} de ${o.evento}" else o.evento,
                        CANAL_DE_COMPRA[o.canal?.uppercase()]?.let { "comprados $it" },
                    ),
                    monto = o.cobrado ?: o.total, desde = o.creada, cuenta = 1,
                    destino = DestinoAtencion.Orden(o.id, o.folio),
                ),
            )
        }
        val demas = p.totalPorReembolsar - p.porReembolsar.size
        if (demas > 0) add(
            Decision(
                "sb-mas", TipoDeDecision.SIN_BOLETOS, "a_sinboletos", "$demas más cobradas sin boleto", "Ver la lista completa",
                null, null, demas, DestinoAtencion.Ordenes("PENDING_REFUND"),
            ),
        )
        p.reembolsos.sortedBy { it.solicitado.orEmpty() }.forEach { r ->
            add(
                Decision(
                    "re-${r.id}", TipoDeDecision.REEMBOLSO, "reembolsos",
                    "Reembolso · ${r.comprador?.trim()?.takeIf { it.isNotEmpty() } ?: "Comprador sin nombre"}",
                    r.evento, r.importe, r.solicitado, 1, DestinoAtencion.Reembolsos,
                ),
            )
        }
        if (p.hayMasReembolsos) add(
            Decision(
                "re-mas", TipoDeDecision.REEMBOLSO, "reembolsos", "Hay más reembolsos pedidos", "Ver la cola completa",
                null, null, 0, DestinoAtencion.Reembolsos,
            ),
        )
        if (p.sinRed > 0) add(
            Decision(
                "sin-red", TipoDeDecision.SIN_RED, "a_atorados",
                "${p.sinRed} ${if (p.sinRed == 1) "venta sin red" else "ventas sin red"} por revisar",
                "Se cobraron sin internet", null, null, p.sinRed, DestinoAtencion.Cajas,
            ),
        )
        if (p.totalSinConfirmar > 0) {
            val completas = p.sinConfirmar.size >= p.totalSinConfirmar
            val una = p.totalSinConfirmar == 1
            val primera = p.sinConfirmar.firstOrNull()
            add(
                Decision(
                    "pagos", TipoDeDecision.PAGOS, "a_atorados",
                    if (una) "Pago de ${primera?.let(::quienCompro) ?: "un comprador"} sin confirmar"
                    else "${p.totalSinConfirmar} pagos sin confirmar",
                    if (una) primera?.evento.orEmpty()
                    else nombresJuntos(p.sinConfirmar.map(::quienCompro).distinct(), p.totalSinConfirmar),
                    if (completas) p.sinConfirmar.sumOf { it.cobrado ?: it.total } else null,
                    p.sinConfirmar.mapNotNull { it.creada }.minOrNull(), p.totalSinConfirmar,
                    DestinoAtencion.Ordenes("PENDING"),
                ),
            )
        }
        if (contracargos > 0) add(
            Decision(
                "contracargos", TipoDeDecision.CONTRACARGOS, "a_contracargos",
                if (contracargos == 1) "1 contracargo abierto" else "$contracargos contracargos abiertos",
                "Se responden en el portal de pagos", null, null, contracargos, DestinoAtencion.Ninguno,
            ),
        )
        alertas.filter { it.id.startsWith(PREFIJO_COBRO_DUPLICADO) }.forEach { a ->
            add(
                Decision(
                    a.id, TipoDeDecision.AVISO, "reembolsos", "Cobro repetido por devolver", a.explicacion.ifBlank { a.etiqueta },
                    null, null, 1, DestinoAtencion.Orden(a.entidadId, a.etiqueta),
                ),
            )
        }
        // Los avisos se juntan por tipo: «3 zonas agotadas» en vez de tres filas casi iguales.
        alertas
            .filter { it.dominio != "events" && it.severidad != "info" && !it.id.startsWith(PREFIJO_COBRO_DUPLICADO) }
            .groupBy({ tituloYNombre(it).first }, { it })
            .forEach { (titulo, lista) ->
                val nombres = lista.map { tituloYNombre(it).second }
                val una = lista.singleOrNull()
                add(
                    Decision(
                        "aviso-$titulo", TipoDeDecision.AVISO, if (lista[0].dominio == "fraud") "a_contracargos" else "recintos",
                        if (una != null) "$titulo: ${nombres[0]}" else "$titulo · ${lista.size}",
                        if (una != null) "Revisar el evento" else nombresJuntos(nombres, nombres.size),
                        null, null, 1,
                        if (una != null && una.entidadTipo.equals("event", ignoreCase = true) && una.entidadId.isNotBlank()) {
                            DestinoAtencion.Evento(una.entidadId)
                        } else DestinoAtencion.Eventos,
                    ),
                )
            }
    }
    return ListaDeDecisiones(filas, filas.sumOf { it.cuenta })
}

/** «Nada espera tu decisión», «1 cosa espera tu decisión», «6 cosas esperan tu decisión». */
fun tituloDeDecisiones(total: Int): String = when (total) {
    0 -> "Nada espera tu decisión"
    1 -> "1 cosa espera tu decisión"
    else -> "${FormatoEquipo.entero(total)} cosas esperan tu decisión"
}

/** «ahora», «hace 45 min», «hace 2 h», «hace 3 días»; vacío sin fecha. */
fun haceCuantoEspera(iso: String?, ahora: Long): String {
    val t = FormatoEquipo.parseInstante(iso) ?: return ""
    val min = ((ahora - t) / 60_000L).coerceAtLeast(0L)
    val dias = min / 1440L
    return when {
        min < 1 -> "ahora"
        min < 60 -> "hace $min min"
        min < 1440 -> "hace ${min / 60} h"
        else -> "hace $dias ${if (dias == 1L) "día" else "días"}"
    }
}

/** Dos días o más esperando: se marca en ámbar. */
fun yaEsViejo(iso: String?, ahora: Long): Boolean =
    FormatoEquipo.parseInstante(iso)?.let { ahora - it >= 48 * 3_600_000L } ?: false

/** Quién puede ver las ventas sin red que dejó un corte (`GET taquilla/pendientes`). */
private val ROLES_SIN_RED = setOf("VENUE_MANAGER", "ADMIN", "SUPER_ADMIN")

/** ¿Este rol decide algo en Hoy? Mercadotecnia y auditoría solo miran. */
fun tieneDecisiones(rol: String?): Boolean = seccionesDeOrdenes(rol).isNotEmpty() || rol?.trim()?.uppercase() in ROLES_SIN_RED

/**
 * Lee lo que espera decisión, solo lo que el rol puede ver. Si falla una lectura se enseña lo demás y se avisa (`incompleto`);
 * si fallan todas, falla la carga. Una sesión vencida siempre se propaga.
 */
internal suspend fun leerPendientesDeDecidir(api: ApiClient, rol: String?, ahora: Long): PendientesDeDecidir = coroutineScope {
    val fallos = mutableListOf<Throwable>()
    suspend fun <T> intentar(leer: suspend () -> T): T? = try {
        leer()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Throwable) {
        if (e is ApiException && e.code == 401) throw e
        synchronized(fallos) { fallos += e }
        null
    }

    val veOrdenes = SeccionDeOrdenes.ORDENES in seccionesDeOrdenes(rol)
    val veReembolsos = SeccionDeOrdenes.REEMBOLSOS in seccionesDeOrdenes(rol)
    val veSinRed = rol?.trim()?.uppercase() in ROLES_SIN_RED
    val devolver = async {
        if (!veOrdenes) null else intentar { parsePaginaOrdenes(api.get(rutaOrdenes(FiltroOrdenes(estado = "PENDING_REFUND"), null, 20))) }
    }
    // Es un dato de más: si el servidor todavía no lo contesta (404) no se enseña y no se avisa de una falla.
    val dinero = async {
        if (!veOrdenes) null else intentar {
            try {
                parsePorDevolver(api.get("admin/orders/por-devolver"))
            } catch (e: ApiException) {
                if (e.code == 404 || e.code == 403) null else throw e
            }
        }
    }
    val reembolsos = async {
        if (!veReembolsos) null
        else intentar { parsePaginaDeReembolsos(api.get("payments/refunds?status=PENDING&limit=20&sort=oldest")) }
    }
    // Pagos de las últimas 48 h que llevan 15 min o más: antes de eso la persona todavía está pagando.
    val pagos = async {
        if (!veOrdenes) null else intentar {
            val filtro = FiltroOrdenes(estado = "PENDING", desdeMs = ahora - 48 * 3_600_000L, hastaMs = ahora - 15 * 60_000L)
            parsePaginaOrdenes(api.get(rutaOrdenes(filtro, null, 100)))
        }
    }
    val sinRed = async { if (!veSinRed) null else intentar { JSONArray(api.get("taquilla/pendientes")).length() } }

    val d = devolver.await()
    val r = reembolsos.await()
    val p = pagos.await()
    val s = sinRed.await()
    val porDevolver = dinero.await()
    if (fallos.isNotEmpty() && d == null && r == null && p == null && s == null) throw fallos.first()
    PendientesDeDecidir(
        porReembolsar = d?.ordenes.orEmpty(), totalPorReembolsar = d?.let { it.totalDeFilas ?: it.ordenes.size } ?: 0,
        reembolsos = r?.reembolsos.orEmpty(), hayMasReembolsos = r?.hayMas ?: false,
        sinRed = s ?: 0,
        sinConfirmar = p?.ordenes.orEmpty(), totalSinConfirmar = p?.let { it.totalDeFilas ?: it.ordenes.size } ?: 0,
        porDevolver = porDevolver,
        incompleto = fallos.isNotEmpty(),
    )
}
