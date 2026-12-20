package mx.boletera.mobile.data

import kotlinx.coroutines.delay
import org.json.JSONObject
import java.net.URLEncoder

/**
 * Las llamadas de M-ADMIN-2: reportes, reembolsos, liquidaciones, conciliación, calendario y organizaciones.
 * Cada una usa la ruta que ya usa el panel web; el API autoriza por rol y por organización.
 *
 * `organizacionId` solo lo manda la plataforma (SUPER_ADMIN) cuando elige otra organización: el resto de los roles queda
 * fijo en la suya y el API ignora el parámetro. Va como `?organizationId=` en las rutas que lo entienden
 * (`metrics`, `payments`); `admin/events`, `admin/orders` y el centro de clientes siguen siendo de la organización de quien entra.
 */
class AdminNegocioApi(private val api: ApiClient) {
    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    // ── Reportes (metrics) ──

    suspend fun reporteDeVentas(desde: String, hasta: String, organizacionId: String?): ReporteDeVentas =
        parseReporteDeVentas(api.get("metrics/executive" + consultaDeReporte(desde, hasta, organizacionId)))

    /** El ritmo y la ocupación de cada evento (`events/sales-pace`): no depende del periodo. */
    suspend fun ritmo(organizacionId: String?): List<RitmoEvento> =
        parseRitmo(api.get("metrics/events/sales-pace" + consultaDeReporte(null, null, organizacionId)))

    suspend fun cupones(desde: String, hasta: String, organizacionId: String?): List<CuponDeReporte> =
        parseCuponesDeReporte(api.get("metrics/campaigns" + consultaDeReporte(desde, hasta, organizacionId)))

    suspend fun analiticaDeEvento(eventoId: String, desde: String, hasta: String, organizacionId: String?): AnaliticaDeEvento =
        parseAnaliticaDeEvento(api.get("metrics/events/${enc(eventoId)}/analytics" + consultaDeReporte(desde, hasta, organizacionId)))

    suspend fun analiticaCsv(eventoId: String, desde: String, hasta: String, organizacionId: String?): ByteArray =
        api.getBytes("metrics/events/${enc(eventoId)}/analytics.csv" + consultaDeReporte(desde, hasta, organizacionId))

    suspend fun ocupacionDeZonas(eventoId: String, organizacionId: String?): List<OcupacionDeZona> =
        parseOcupacionDeZonas(api.get("metrics/inventory" + consultaDeReporte(null, null, organizacionId, eventoId)), eventoId)

    /** Solo la plataforma: las organizaciones que puede mirar. Una lista vacía no es un error (se queda en la propia). */
    suspend fun organizaciones(): List<OrganizacionElegible> = parseOrganizaciones(api.get("platform/super/overview"))

    // ── Liquidaciones y conciliación (solo lectura) ──

    suspend fun liquidaciones(desde: String, hasta: String, organizacionId: String?): Liquidaciones =
        parseLiquidaciones(api.get("metrics/settlements" + consultaDeReporte(desde, hasta, organizacionId)))

    /**
     * El cuadre del periodo. Las comprobaciones automáticas (`admin/reconciliation`) son de la organización de quien entra: con otra
     * organización elegida no se piden, para no enseñar las de una y las cifras de otra.
     */
    suspend fun conciliacion(desde: String, hasta: String, organizacionId: String?): Conciliacion {
        val cuadre = parseConciliacion(api.get("payments/reconciliation" + consultaDeReporte(desde, hasta, organizacionId)))
        if (organizacionId != null) return cuadre
        val revisiones = try {
            parseRevisionesDeConciliacion(api.get("admin/reconciliation"))
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Throwable) {
            emptyList()
        }
        return cuadre.copy(revisiones = revisiones)
    }

    // ── Reembolsos ──

    /** `estado`: PENDING, COMPLETED, FAILED, DISPUTED o null para todos. */
    suspend fun reembolsos(estado: String?, cursor: String?, limite: Int = 50, organizacionId: String? = null): PaginaDeReembolsos {
        val partes = mutableListOf("limit=$limite", "sort=newest")
        // La plataforma (SUPER_ADMIN) ve todas las organizaciones si no se acota: las órdenes de la app son las de la propia.
        if (!organizacionId.isNullOrBlank()) partes += "organizationId=${enc(organizacionId)}"
        if (!estado.isNullOrBlank()) partes += "status=${enc(estado)}"
        if (!cursor.isNullOrBlank()) partes += "cursor=${enc(cursor)}"
        return parsePaginaDeReembolsos(api.get("payments/refunds?" + partes.joinToString("&")))
    }

    /**
     * Pide el reembolso de una orden (total o parcial) con `Idempotency-Key`: el API (desde el 20-12) devuelve el primer reembolso
     * si la misma llave llega otra vez (`replayed: true`), así que una caída de señal se puede repetir con la misma llave sin
     * devolver dos veces. Hasta tres intentos con esa llave; solo el último fallo sube («no supimos»). `llave` sale de
     * [llavesDeReembolso]: es la misma mientras la solicitud no tenga respuesta clara. `alReintentar(n)` avisa que viene el
     * intento n. Un 2xx cuyo cuerpo no se puede leer cuenta como registrado (el servidor ya contestó que sí): estado desconocido.
     */
    suspend fun reembolsar(
        ordenId: String,
        monto: MontoDeReembolso,
        motivo: String,
        nota: String,
        cobrado: Double?,
        llave: String,
        alReintentar: (Int) -> Unit = {},
    ): ResultadoDeReembolso {
        require(monto !is MontoDeReembolso.Invalido) { "El importe no es válido." }
        require(llave.isNotBlank()) { "Falta la llave del reembolso." }
        val cuerpo = cuerpoDeReembolso(monto, motivo, nota, cobrado)
        val raw = conLaMismaLlave(espera = { n -> alReintentar(n + 1); delay(1500L * n) }) {
            api.post("admin/orders/${enc(ordenId)}/refund", cuerpo, idempotencyKey = llave, reintentar503 = false)
        }
        val pedido = when (monto) {
            is MontoDeReembolso.Total -> monto.monto
            is MontoDeReembolso.Parcial -> monto.monto
            is MontoDeReembolso.Invalido -> 0.0
        }
        val leido = runCatching { parseResultadoDeReembolso(raw) }.getOrNull()
        return when {
            leido == null -> ResultadoDeReembolso(id = null, estado = "", importe = pedido, errorDePasarela = null)
            leido.importe <= 0.0 -> leido.copy(importe = pedido)
            else -> leido
        }
    }

    /** Cierra un reembolso pendiente: el dinero ya salió del portal de pagos. Libera el inventario de la orden. */
    suspend fun completarReembolso(reembolsoId: String, referencia: String?): Boolean {
        val cuerpo = JSONObject()
        if (!referencia.isNullOrBlank()) cuerpo.put("banorteReference", referencia.trim())
        val raw = api.post("payments/refunds/${enc(reembolsoId)}/complete", cuerpo, reintentar503 = false, sinReintentoDeRed = true)
        return yaEstabaCompletado(raw)
    }

    // ── Calendario ──

    suspend fun calendario(anio: Int, mes: Int): CalendarioDelMes =
        parseCalendario(api.get("events/manage/calendar/$mes/$anio"))
}
