package mx.boletera.mobile.data

import kotlinx.coroutines.CancellationException
import org.json.JSONObject
import java.net.URLEncoder

/**
 * Las llamadas de la ola 3 de Admin y Promotor. Una clase para las dos interfaces: el API decide qué roles pasan
 * (un 403 se explica en pantalla, nunca se esconde). Cada lectura y cada acción es una llamada; las decisiones que
 * tocan dinero o venta piden confirmación en la pantalla, no aquí.
 */
class AdminOperacionApi(private val api: ApiClient) {

    private fun enc(s: String): String = URLEncoder.encode(s, "UTF-8")

    // ── Hoy ──

    /**
     * `metrics/today`; si el servidor todavía no lo tiene (404) se arma con lo que ya leía Hoy, sin curva de ayer
     * ni «por atender», y Hoy se ve igual con menos detalle.
     */
    suspend fun tablero(respaldo: suspend () -> HoyAdmin, eventoId: String? = null): TableroHoy = try {
        val q = eventoId?.let { "?eventId=${enc(it)}" }.orEmpty()
        parseTableroHoy(api.get("metrics/today$q"))
    } catch (e: CancellationException) {
        throw e
    } catch (e: ApiException) {
        if (e.code == 404) tableroDeRespaldo(respaldo()) else throw e
    }

    suspend fun pendientes(): PorAtender? = parsePendientes(api.get("metrics/pending"))

    /** Las alertas son un extra: si fallan, Hoy se ve sin ellas. */
    suspend fun alertas(): List<AlertaOperativa> = try {
        parseAlertas(api.get("metrics/alerts"))
    } catch (e: CancellationException) {
        throw e
    } catch (_: Throwable) {
        emptyList()
    }

    // ── Operación de venta (M1) ──

    suspend fun operacion(eventoId: String): OperacionVenta =
        parseOperacionVenta(api.get("admin/events/${enc(eventoId)}/onsale-ops"))

    suspend fun aplicarAccionDeVenta(eventoId: String, accion: AccionVenta): OperacionVenta =
        parseOperacionVenta(api.patch("admin/events/${enc(eventoId)}/onsale-ops", cuerpoDeAccionVenta(accion)))

    // ── Cancelar una orden (M7) ──

    /** Cancela una orden sin cobro y devuelve cuántos lugares apartados se liberaron. El motivo queda en el registro del servidor. */
    suspend fun cancelarOrden(id: String, motivo: String = "Cancelada desde la app"): Int =
        parseCancelacion(api.post("admin/orders/${enc(id)}/cancel", JSONObject().put("reason", motivo)))

    // ── Meta de ventas (M6) ──

    suspend fun meta(eventoId: String): MetaVentas =
        parseMetaVentas(api.get("metrics/events/${enc(eventoId)}/analytics"))

    suspend fun fijarMeta(eventoId: String, boletos: Int?, ingreso: Double?) {
        api.patch("metrics/events/${enc(eventoId)}/sales-goal", cuerpoDeMeta(boletos, ingreso))
    }

    // ── Lista de espera (M11) ──

    suspend fun espera(eventoId: String): EsperaStats =
        parseEsperaStats(api.get("waitlist/event/${enc(eventoId)}/stats"))

    /** Avisa a la siguiente persona de la fila; devuelve cuántas recibieron el aviso. */
    suspend fun avisarEspera(eventoId: String): Int =
        parseAvisoDeEspera(api.post("waitlist/event/${enc(eventoId)}/notify", JSONObject()))

    // ── El evento mientras pasa: acceso, apartados y reventa (solo lectura) ──

    suspend fun acceso(eventoId: String): AccesoEnVivo = parseAccesoEnVivo(api.get(rutaDeAcceso(eventoId, System.currentTimeMillis())))

    /** Las cortesías son un extra: si esa lectura falla, los lugares se enseñan igual. */
    suspend fun lugares(eventoId: String, conOrdenes: Boolean): LugaresDelEvento {
        val inventario = api.get("metrics/inventory" + consultaDeReporte(null, null, null, eventoId))
        val cortesias = if (!conOrdenes) null else try {
            parsePaginaOrdenes(api.get("admin/orders?channel=COURTESY&eventId=${enc(eventoId)}&limit=20")).ordenes
                .filter { it.canal == "COURTESY" }.map { CortesiaEntregada(it.titulo, it.boletos) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }
        return parseLugaresDelEvento(inventario, eventoId, cortesias)
    }

    suspend fun reventa(eventoId: String): ReventaDelEvento = parseReventaDelEvento(
        api.get("resale/events/${enc(eventoId)}/stats"),
        api.get("resale/listings?eventId=${enc(eventoId)}&limit=50"),
    )

    // ── «Avísame cuando abra la venta» (ola 4) ──

    suspend fun avisosDeVenta(eventoId: String): AvisosDeVenta =
        parseAvisosDeVenta(api.get("admin/events/${enc(eventoId)}/sale-alerts"))

    /** `enviar = false` es la vista previa: no sale nada. Mientras el correo esté apagado el API tampoco envía con `true`. */
    suspend fun avisarDeVenta(eventoId: String, enviar: Boolean): ResultadoAvisoDeVenta =
        parseResultadoAvisoDeVenta(
            api.post("admin/events/${enc(eventoId)}/sale-alerts/notify", JSONObject().put("send", enviar)),
        )

    // ── Cupones (M2) ──

    suspend fun cupones(eventoId: String): List<Cupon> = parseCupones(api.get("campaigns/list/${enc(eventoId)}"))

    /** Crea el cupón y lo publica: quien lo crea quiere que funcione. Devuelve el id de la campaña. */
    suspend fun crearCupon(organizacion: String, eventoId: String, forma: FormaDeCupon, ahoraMs: Long = System.currentTimeMillis()): String {
        val creada = JSONObject(
            api.post("campaigns/create/${enc(organizacion)}/${enc(eventoId)}", cuerpoDeCupon(forma, ahoraMs)),
        )
        val id = creada.optString("id")
        if (id.isNotBlank()) api.post("campaigns/${enc(id)}/publish", JSONObject())
        return id
    }

    suspend fun pausarCupon(id: String) {
        api.post("campaigns/${enc(id)}/pause", JSONObject())
    }

    suspend fun reanudarCupon(id: String) {
        // Un cupón sin publicar también se activa con «resume» del API; «publish» es lo mismo para los dos.
        api.post("campaigns/${enc(id)}/publish", JSONObject())
    }

    suspend fun terminarCupon(id: String) {
        api.post("campaigns/${enc(id)}/end", JSONObject())
    }

    /** `PATCH campaigns/:id` (API 4052255e): solo lo que cambió; sin cambios no se llama. El servidor responde 400 si algo no es válido. */
    suspend fun editarCupon(cupon: Cupon, forma: FormaDeEdicionDeCupon) {
        val cuerpo = cuerpoDeEdicionDeCupon(cupon, forma) ?: return
        api.patch("campaigns/${enc(cupon.id)}", cuerpo)
    }

    /** `DELETE campaigns/:id`: solo uno que nadie ha usado. Con usos el servidor responde 409 y la salida es terminarlo. */
    suspend fun borrarCupon(id: String) {
        try {
            api.delete("campaigns/${enc(id)}")
        } catch (e: ApiException) {
            if (e.code == 409) throw ApiException(409, "Ya se usó: termínalo en vez de borrarlo.")
            throw e
        }
    }

    // ── Estado de cuenta y exportes (M5, M8) ──

    suspend fun estadoDeCuenta(eventoId: String): EstadoDeCuenta =
        parseEstadoDeCuenta(api.get("promoter/events/${enc(eventoId)}/statement"))

    suspend fun estadoDeCuentaCsv(eventoId: String): ByteArray =
        api.getBytes("promoter/events/${enc(eventoId)}/statement.csv")

    suspend fun ventasCsv(eventoId: String): ByteArray =
        api.getBytes("promoter/events/${enc(eventoId)}/sales.csv")

    suspend fun analiticaCsv(eventoId: String): ByteArray =
        api.getBytes("metrics/events/${enc(eventoId)}/analytics.csv")

    // ── Equipo (M9) ──

    suspend fun equipo(organizacion: String): List<MiembroEquipo> = parseEquipo(api.get("organization/${enc(organizacion)}/team"))

    suspend fun invitaciones(organizacion: String): List<InvitacionEquipo> = try {
        parseInvitaciones(api.get("auth/invitations?organizationId=${enc(organizacion)}")).filter { !it.aceptada }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Throwable) {
        emptyList()
    }

    /** Guarda la invitación; devuelve si el servidor además mandó el correo (apagado por omisión). */
    suspend fun invitar(organizacion: String, correo: String, rol: String): Boolean =
        parseInvitacionEnviada(api.post("auth/invitations", cuerpoDeInvitacion(organizacion, correo, rol)))

    suspend fun revocarInvitacion(id: String) {
        api.delete("auth/invitations/${enc(id)}")
    }

    /** Alta (activo = true) o baja (false) de una persona del equipo: no se borra, se desactiva y se puede revertir. */
    suspend fun cambiarActivo(organizacion: String, usuario: String, activo: Boolean) {
        api.patch("organization/${enc(organizacion)}/team/${enc(usuario)}", JSONObject().put("active", activo))
    }
}
