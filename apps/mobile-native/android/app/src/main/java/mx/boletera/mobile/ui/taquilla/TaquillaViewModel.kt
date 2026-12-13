package mx.boletera.mobile.ui.taquilla

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.*
import java.util.UUID

/** Total que cobrará el servidor para la venta armada en pantalla. */
sealed interface Cotizacion {
    data object Nada : Cotizacion
    data object Calculando : Cotizacion
    data class Lista(val total: Double, val descuento: Double) : Cotizacion
    data class Falla(val mensaje: String) : Cotizacion
}

/**
 * Estado de la taquilla en el teléfono. Vive en un ViewModel: girar la pantalla o abrir el perfil
 * no pierde la venta a medias ni el turno.
 */
class TaquillaViewModel(
    contexto: Context,
    apiClient: ApiClient,
    private val session: SessionStore,
) : ViewModel() {

    private val api = TaquillaApi(apiClient)
    private val local = TaquillaLocal(contexto)

    val userId: String = session.userId().orEmpty()
    val organizationId: String? = session.organizationId()

    /** Pasa a true cuando el servidor dice 401: la raíz cierra la sesión. */
    var sesionVencida by mutableStateOf(false)
        private set

    // ── Turno ──

    var terminal by mutableStateOf(organizationId?.let { local.terminal(it) })
        private set
    var turno by mutableStateOf(local.turno(userId))
        private set
    var abriendoTurno by mutableStateOf(false)
        private set
    var errorAbrir by mutableStateOf<String?>(null)
        private set
    var turnoRetomado by mutableStateOf(false)
        private set

    /** Resultado del último corte: se enseña hasta que la persona lo cierra. */
    var cierreMostrado by mutableStateOf<PosCierre?>(null)
        private set

    // ── Funciones y venta ──

    var funciones by mutableStateOf<CargaPersonal<List<PosFuncion>>>(CargaPersonal.Cargando)
        private set
    var funcionId by mutableStateOf<String?>(null)
        private set
    var zonaId by mutableStateOf<String?>(null)
        private set
    var cantidad by mutableIntStateOf(1)
        private set
    var tipos by mutableStateOf<Map<String, Int>>(emptyMap())
        private set
    var metodo by mutableStateOf(MetodoPago.EFECTIVO)
        private set
    var cotizacion by mutableStateOf<Cotizacion>(Cotizacion.Nada)
        private set

    var hojaCobro by mutableStateOf(false)
        private set
    var cobrando by mutableStateOf(false)
        private set
    var errorCobro by mutableStateOf<String?>(null)
        private set
    var exito by mutableStateOf<ExitoVenta?>(null)
        private set

    private var cotizarJob: Job? = null

    /** `clientSaleId` del cobro en curso: el mismo mientras la venta no cambie, para no cobrar doble. */
    private var intento: Pair<String, String>? = null

    // ── Entregar ──

    var consulta by mutableStateOf("")
    var ordenes by mutableStateOf<CargaPersonal<List<PosOrden>>?>(null)
        private set
    var ordenPorEntregar by mutableStateOf<PosOrden?>(null)
        private set
    var entregando by mutableStateOf(false)
        private set
    var errorEntrega by mutableStateOf<String?>(null)
        private set
    private var buscarJob: Job? = null

    // ── Corte ──

    var resumen by mutableStateOf<CargaPersonal<PosResumen>>(CargaPersonal.Cargando)
        private set
    var hojaCierre by mutableStateOf(false)
        private set
    var cerrando by mutableStateOf(false)
        private set
    var errorCierre by mutableStateOf<String?>(null)
        private set
    var pedirPin by mutableStateOf(false)
        private set

    init {
        if (turno != null) cargarFunciones()
    }

    // ───────────── Errores comunes ─────────────

    /** Un 401 cierra la sesión (contrato); el resto se enseña en palabras de la operación. */
    private fun avisoDe(e: Throwable, porOmision: String): ErrorPersonal {
        val err = errorParaPersonal(e, porOmision)
        if (err.tipo == TipoErrorPersonal.SESION_VENCIDA) sesionVencida = true
        return err
    }

    // ───────────── Abrir turno ─────────────

    fun abrirTurno(fondo: Double) {
        if (abriendoTurno) return
        val org = organizationId
        if (org.isNullOrBlank()) {
            errorAbrir = "Tu cuenta no tiene una organización asignada. Pide a tu administrador que te la asigne."
            return
        }
        abriendoTurno = true
        errorAbrir = null
        viewModelScope.launch {
            try {
                val t = local.terminal(org) ?: api.abrirTerminal(org).also { local.guardarTerminal(org, it) }
                terminal = t
                val abierto = api.abrirTurno(t.id, userId, fondo)
                val nuevo = PosTurnoLocal(abierto.sessionId, abierto.fondo)
                local.guardarTurno(userId, nuevo)
                turnoRetomado = abierto.retomado
                cierreMostrado = null
                turno = nuevo
                cargarFunciones()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                errorAbrir = avisoDe(e, "No se pudo abrir el turno. Inténtalo de nuevo.").mensaje
            } finally {
                abriendoTurno = false
            }
        }
    }

    fun limpiarErrorAbrir() {
        errorAbrir = null
    }

    // ───────────── Funciones ─────────────

    fun cargarFunciones() {
        // Si ya hay datos se refrescan sin esconderlos: «libres» cambia con cada venta.
        if (funciones !is CargaPersonal.Listo) funciones = CargaPersonal.Cargando
        viewModelScope.launch {
            try {
                val lista = api.funciones()
                funciones = CargaPersonal.Listo(lista)
                if (funcionId == null || lista.none { it.id == funcionId }) {
                    lista.firstOrNull()?.let { elegirFuncion(it.id, lista) }
                } else {
                    // La zona elegida pudo agotarse: se revisa sin perder lo demás.
                    val f = lista.first { it.id == funcionId }
                    if (zonaId != null && f.ofertas.none { it.id == zonaId && !it.agotada }) {
                        zonaId = null
                        cotizacion = Cotizacion.Nada
                    }
                    cotizar()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (funciones is CargaPersonal.Listo) return@launch // se queda lo que ya se veía
                funciones = CargaPersonal.Falla(avisoDe(e, "No se pudieron cargar las funciones."))
            }
        }
    }

    fun funcionActual(): PosFuncion? =
        (funciones as? CargaPersonal.Listo)?.datos?.firstOrNull { it.id == funcionId }

    fun zonaActual(): PosOferta? = funcionActual()?.ofertas?.firstOrNull { it.id == zonaId }

    // ───────────── Venta ─────────────

    fun elegirFuncion(id: String, lista: List<PosFuncion>? = null) {
        val todas = lista ?: (funciones as? CargaPersonal.Listo)?.datos ?: return
        val f = todas.firstOrNull { it.id == id } ?: return
        funcionId = f.id
        // Una sola zona vendible: ya viene elegida (menos toques).
        val vendibles = f.ofertas.filter { !it.agotada }
        zonaId = vendibles.singleOrNull()?.id
        cantidad = 1
        tipos = emptyMap()
        cotizar()
    }

    fun elegirZona(id: String) {
        if (zonaId == id) return
        zonaId = id
        tipos = emptyMap()
        recortarCantidad()
        cotizar()
    }

    fun cambiarCantidad(delta: Int) {
        val nueva = (cantidad + delta).coerceIn(1, maximoDeBoletos())
        if (nueva == cantidad) return
        cantidad = nueva
        // Al bajar, los boletos con descuento no pueden pasar de la cantidad.
        var exceso = tipos.values.sum() - cantidad
        if (exceso > 0) {
            val ajustado = tipos.toMutableMap()
            for (k in ajustado.keys.toList()) {
                if (exceso <= 0) break
                val quita = minOf(exceso, ajustado.getValue(k))
                ajustado[k] = ajustado.getValue(k) - quita
                exceso -= quita
            }
            tipos = ajustado.filterValues { it > 0 }
        }
        cotizar()
    }

    private fun recortarCantidad() {
        cantidad = cantidad.coerceIn(1, maximoDeBoletos())
    }

    /** Lo que alcanza en la zona; sin dato del servidor, un tope sensato por venta. */
    fun maximoDeBoletos(): Int = (zonaActual()?.libres ?: 99).coerceIn(1, 99)

    fun cambiarTipo(tipo: BuyerType, delta: Int) {
        val actual = tipos[tipo.id] ?: 0
        // `maximoParaTipo` ya descuenta lo que llevan los otros tipos y el máximo por compra.
        val nuevo = if (delta > 0) minOf(actual + delta, maximoParaTipo(cantidad, tipo, tipos)) else maxOf(0, actual + delta)
        if (nuevo == actual) return
        tipos = (tipos + (tipo.id to nuevo)).filterValues { it > 0 }
        cotizar()
    }

    fun elegirMetodo(m: MetodoPago) {
        metodo = m
    }

    /** Aviso en español si la elección de descuentos no vale (el servidor sigue mandando). */
    fun avisoDeTipos(): String? {
        val f = funcionActual() ?: return null
        val z = zonaActual() ?: return null
        return validarTipos(cantidad, f.tipos.filter { it.appliesTo(z.id) }, tipos)
    }

    fun cotizar() {
        cotizarJob?.cancel()
        val f = funcionId
        val z = zonaId
        if (f == null || z == null) {
            cotizacion = Cotizacion.Nada
            return
        }
        if (avisoDeTipos() != null) {
            cotizacion = Cotizacion.Nada
            return
        }
        cotizacion = Cotizacion.Calculando
        val n = cantidad
        val seleccion = tipos
        cotizarJob = viewModelScope.launch {
            delay(180) // si toca varias veces el +, solo se pregunta la última
            try {
                val q = api.cotizar(f, z, n, seleccion)
                cotizacion = Cotizacion.Lista(redondear2(q.total), redondear2(q.discount))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "No se pudo calcular el total.")
                cotizacion = Cotizacion.Falla(err.mensaje)
            }
        }
    }

    fun totalVenta(): Double? = (cotizacion as? Cotizacion.Lista)?.total

    fun ventaActual(): PosVenta? {
        val f = funcionId ?: return null
        val z = zonaId ?: return null
        return PosVenta(f, z, cantidad, metodo, tipos)
    }

    fun abrirCobro() {
        if (totalVenta() == null || cobrando) return
        errorCobro = null
        hojaCobro = true
    }

    fun cerrarCobro() {
        if (cobrando) return
        hojaCobro = false
        errorCobro = null
    }

    /**
     * Cobra. `recibidoTexto` es lo que tecleó la persona en efectivo (vacío = exacto).
     * Un doble toque o un reintento por mala señal reutiliza el mismo `clientSaleId`: el servidor
     * devuelve la misma orden y nunca cobra dos veces.
     */
    fun confirmarCobro(recibidoTexto: String) {
        if (cobrando) return
        val venta = ventaActual() ?: return
        val total = totalVenta() ?: return
        val t = terminal ?: return
        val s = turno ?: return
        val cambio = if (venta.metodo == MetodoPago.EFECTIVO) calcularCambio(total, recibidoTexto) else null
        if (cambio != null && !cambio.suficiente) {
            errorCobro = "Falta ${dinero(cambio.falta)} para cubrir el total."
            return
        }
        val firma = venta.firma()
        val clientSaleId = intento?.takeIf { it.first == firma }?.second
            ?: UUID.randomUUID().toString().also { intento = firma to it }
        cobrando = true
        errorCobro = null
        viewModelScope.launch {
            try {
                val cobro = api.cobrar(
                    terminalId = t.id,
                    sessionId = s.sessionId,
                    cashierId = userId,
                    venta = venta,
                    clientSaleId = clientSaleId,
                    recibido = cambio?.recibido,
                    cambio = cambio?.cambio,
                )
                intento = null
                // El cambio se calcula con el total que cobró el servidor, no con el estimado.
                val cambioFinal = if (venta.metodo == MetodoPago.EFECTIVO) {
                    calcularCambio(cobro.total, cambio?.recibido?.toString().orEmpty())
                } else null
                exito = ExitoVenta(
                    cobro = cobro,
                    metodo = venta.metodo,
                    recibido = cambioFinal?.recibido,
                    cambio = cambioFinal?.cambio,
                    totalCambioDistinto = cobro.total > 0 && Math.abs(cobro.total - total) > 0.009,
                )
                hojaCobro = false
                cargarFunciones()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "No se pudo cobrar. Revisa la venta e inténtalo de nuevo.")
                errorCobro = if (err.sinSenal) {
                    "Sin señal. No sabemos si llegó el cobro: toca «Cobrar» otra vez, no se cobra doble."
                } else err.mensaje
            } finally {
                cobrando = false
            }
        }
    }

    /** «Nueva venta»: vuelve a empezar conservando función y zona. */
    fun nuevaVenta() {
        exito = null
        cantidad = 1
        tipos = emptyMap()
        recortarCantidad()
        cotizar()
    }

    // ───────────── Entregar ─────────────

    fun buscarOrdenes() {
        val q = consulta.trim()
        if (q.length < 2) return
        buscarJob?.cancel()
        ordenes = CargaPersonal.Cargando
        buscarJob = viewModelScope.launch {
            try {
                ordenes = CargaPersonal.Listo(api.buscarOrdenes(q, organizationId))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                ordenes = CargaPersonal.Falla(avisoDe(e, "No se pudo buscar. Inténtalo de nuevo."))
            }
        }
    }

    fun pedirEntrega(orden: PosOrden) {
        errorEntrega = null
        ordenPorEntregar = orden
    }

    fun cancelarEntrega() {
        if (entregando) return
        ordenPorEntregar = null
        errorEntrega = null
    }

    fun confirmarEntrega() {
        val orden = ordenPorEntregar ?: return
        if (entregando) return
        entregando = true
        errorEntrega = null
        viewModelScope.launch {
            try {
                api.entregar(orden.orderId, userId, terminal?.id)
                val ahora = isoAhora()
                val actual = (ordenes as? CargaPersonal.Listo)?.datos.orEmpty()
                ordenes = CargaPersonal.Listo(
                    actual.map { if (it.orderId == orden.orderId) it.copy(entregadaEn = ahora, entregadaPor = userId) else it },
                )
                ordenPorEntregar = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                errorEntrega = avisoDe(e, "No se pudo marcar como entregada. Inténtalo de nuevo.").mensaje
            } finally {
                entregando = false
            }
        }
    }

    // ───────────── Corte ─────────────

    fun cargarResumen() {
        val s = turno ?: return
        if (resumen !is CargaPersonal.Listo) resumen = CargaPersonal.Cargando
        viewModelScope.launch {
            try {
                resumen = CargaPersonal.Listo(api.resumen(s.sessionId))
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (e.code == 400 && e.message.contains("Session not found", ignoreCase = true)) {
                    // El turno ya no existe en el servidor: se pide abrir uno nuevo.
                    local.borrarTurno(userId)
                    turno = null
                    return@launch
                }
                if (resumen !is CargaPersonal.Listo) resumen = CargaPersonal.Falla(avisoDe(e, "No se pudo cargar el corte."))
            } catch (e: Throwable) {
                if (resumen !is CargaPersonal.Listo) resumen = CargaPersonal.Falla(avisoDe(e, "No se pudo cargar el corte."))
            }
        }
    }

    fun abrirCierre() {
        errorCierre = null
        pedirPin = false
        hojaCierre = true
    }

    fun cancelarCierre() {
        if (cerrando) return
        hojaCierre = false
        errorCierre = null
    }

    /** ¿El descuadre pide el PIN del gerente? Lo decide el umbral que manda el servidor. */
    fun cierreNecesitaPin(contado: Double): Boolean {
        val r = (resumen as? CargaPersonal.Listo)?.datos ?: return pedirPin
        return pedirPin || Math.abs(redondear2(contado - r.efectivoEsperado)) > r.umbralPin
    }

    fun cerrarTurno(contado: Double, pin: String) {
        val s = turno ?: return
        if (cerrando) return
        cerrando = true
        errorCierre = null
        viewModelScope.launch {
            try {
                val cierre = api.cerrarTurno(s.sessionId, userId, contado, pin.takeIf { it.isNotBlank() })
                local.borrarTurno(userId)
                hojaCierre = false
                cierreMostrado = cierre
                turno = null
                funciones = CargaPersonal.Cargando
                resumen = CargaPersonal.Cargando
                exito = null
                cotizacion = Cotizacion.Nada
                zonaId = null
                funcionId = null
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (e.code == 403 && e.message.contains("PIN", ignoreCase = true)) {
                    pedirPin = true
                    errorCierre = if (pin.isBlank()) "Pide el PIN de gerente para cerrar con este descuadre." else e.message
                } else {
                    errorCierre = avisoDe(e, "No se pudo cerrar el turno. Inténtalo de nuevo.").mensaje
                }
            } catch (e: Throwable) {
                errorCierre = avisoDe(e, "No se pudo cerrar el turno. Inténtalo de nuevo.").mensaje
            } finally {
                cerrando = false
            }
        }
    }

    fun descartarCierre() {
        cierreMostrado = null
    }

    private fun isoAhora(): String {
        val f = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US)
        f.timeZone = java.util.TimeZone.getTimeZone("UTC")
        return f.format(java.util.Date())
    }

    class Factory(
        private val contexto: Context,
        private val api: ApiClient,
        private val session: SessionStore,
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T =
            TaquillaViewModel(contexto.applicationContext, api, session) as T
    }
}

/** Venta cobrada: lo que se enseña en la pantalla de éxito. */
data class ExitoVenta(
    val cobro: PosCobro,
    val metodo: MetodoPago,
    val recibido: Double?,
    val cambio: Double?,
    /** El servidor cobró distinto a lo estimado: se avisa para revisar el cambio. */
    val totalCambioDistinto: Boolean,
)
