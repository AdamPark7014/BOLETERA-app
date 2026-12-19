package mx.boletera.mobile.ui.taquilla

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableLongStateOf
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
    data class Lista(
        val total: Double,
        val descuento: Double,
        val subtotal: Double = total,
        val cargos: Double = 0.0,
        val impuestos: Double = 0.0,
    ) : Cotizacion {
        /** «$780.00 + cargo $120.00 + IVA $82.80»: de dónde sale el total. */
        fun desglose(): String = desgloseDeTotal(subtotal, cargos, impuestos, descuento)
    }
    data class Falla(val mensaje: String) : Cotizacion
}

/**
 * ¿Contesta el servidor? Antes de abrir turno se le pregunta (TQ-A4-08): con un error 500 o un servidor lento la pantalla
 * de «Abrir turno» no puede quedar muda, como si todo estuviera bien.
 */
sealed interface EstadoServidor {
    data object Probando : EstadoServidor
    /** Lleva varios segundos sin contestar. */
    data object Lento : EstadoServidor
    data object Listo : EstadoServidor
    data class Falla(val mensaje: String, val sinSenal: Boolean) : EstadoServidor
}

/** Segundos de espera antes de decir que el servidor tarda. */
internal const val SEGUNDOS_SERVIDOR_LENTO = 6L

/**
 * Estado de la taquilla en el teléfono. Vive en un ViewModel: girar la pantalla o abrir el perfil
 * no pierde la venta a medias ni el turno.
 */
class TaquillaViewModel(
    private val contexto: Context,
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
    /** ¿Contesta el servidor? Se pregunta al llegar a «Abrir turno», sin esperar a que la persona toque el botón. */
    var servidor by mutableStateOf<EstadoServidor>(EstadoServidor.Probando)
        private set
    private var sondeoJob: Job? = null

    /** Se llena cuando el servidor devolvió un turno que ya estaba abierto: hay que decírselo a la persona. */
    var retomado by mutableStateOf<RetomadoInfo?>(null)
        private set

    /** «Cerrar y abrir uno nuevo» desde el aviso: la raíz lleva a Corte y abre el cierre. */
    var cerrarRetomadoPendiente by mutableStateOf(false)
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

    /** Pago mixto: lo que tecleó la persona como efectivo (el resto va a la tarjeta). */
    var efectivoMixtoTexto by mutableStateOf("")
        private set

    /** Cortesía autorizada por el gerente (motivo y PIN); null = venta normal. */
    var cortesia by mutableStateOf<CortesiaAutorizada?>(null)
        private set

    /** Código de descuento ya autorizado y comprobado contra la cotización. */
    var codigoPromo by mutableStateOf("")
        private set
    var hojaAutorizar by mutableStateOf<TipoAutorizacion?>(null)
        private set
    var verificandoPin by mutableStateOf(false)
        private set
    var errorAutorizar by mutableStateOf<String?>(null)
        private set

    /** Últimos 4 dígitos o número de autorización de la terminal. Solo queda en el teléfono (el API no lo guarda). */
    var referenciaTarjeta by mutableStateOf("")

    var hojaCobro by mutableStateOf(false)
        private set
    var cobrando by mutableStateOf(false)
        private set

    /** Se está pidiendo al servidor el total de ESTA venta con ESTA forma de pago (tarjeta y mixto, TQ-A4-01/02). */
    var verificando by mutableStateOf(false)
        private set
    var errorVerificacion by mutableStateOf<String?>(null)
        private set
    /** El servidor confirmó otra cifra que la que se enseñaba: se dice cuánto cobrar antes de tocar la terminal. */
    var avisoDeTotal by mutableStateOf<String?>(null)
        private set

    /** Forma de pago («CASH» o «CARD») de la cotización que está en pantalla. */
    private var familiaCotizada: String? = null
    /** Clave de la venta cuyo total ya confirmó el servidor al abrir la hoja de cobro. */
    private var claveVerificada: String? = null
    /** Cuándo (ms) confirmó el servidor la cifra de la venta: vale [VIGENCIA_DEL_TOTAL_MS]. */
    private var momentoVerificadoMs: Long = 0L
    /** Reloj de la hoja de cobro: avanza cada segundo para que una confirmación vencida deje de enseñarse. */
    private var relojMs by mutableLongStateOf(System.currentTimeMillis())
    private var mantenerJob: Job? = null
    private var verificarJob: Job? = null
    var errorCobro by mutableStateOf<String?>(null)
        private set
    var exito by mutableStateOf<ExitoVenta?>(null)
        private set

    /**
     * El cobro falló porque no hay un turno activo de este cajero en esta caja (A6-TAQUILLA-04): se dice en «Abrir turno»,
     * con un solo mensaje, hasta que se abra uno.
     */
    var avisoSinTurno by mutableStateOf<String?>(null)
        private set

    /**
     * Firma de la venta que la terminal del banco ya cobró (tarjeta o mixto) pero el servidor no pudo registrar (sin turno):
     * mientras la venta sea la misma, la hoja dice que solo falta registrarla y NO cobrar otra vez.
     */
    private var firmaCobradaEnTerminal by mutableStateOf<String?>(null)

    /** ¿La terminal ya cobró esta venta y solo falta registrarla? */
    val terminalYaCobro: Boolean
        get() = firmaCobradaEnTerminal != null && ventaActual()?.firma() == firmaCobradaEnTerminal

    private var cotizarJob: Job? = null

    /** `clientSaleId` del cobro en curso: el mismo mientras la venta no cambie, para no cobrar doble. */
    private var intento: Pair<String, String>? = null

    // ── Entregar ──

    var consulta by mutableStateOf("")
    var ordenes by mutableStateOf<CargaPersonal<List<PosOrden>>?>(null)
        private set
    var ordenPorEntregar by mutableStateOf<PosOrden?>(null)
        private set
    /** Entregar solo lo del evento del turno (con «Ver todas» se abre a todo). */
    var soloFuncionDelTurno by mutableStateOf(true)
        private set
    var entregando by mutableStateOf(false)
        private set
    var errorEntrega by mutableStateOf<String?>(null)
        private set
    private var buscarJob: Job? = null

    // ── Corte ──

    var resumen by mutableStateOf<CargaPersonal<PosResumen>>(CargaPersonal.Cargando)
        private set
    /** Cuándo (ms) se cargó por última vez el corte: sirve para el sello «último dato de las 10:32» sin señal (TQ-A4-19). */
    var resumenCargadoMs by mutableStateOf<Long?>(null)
        private set
    var hojaCierre by mutableStateOf(false)
        private set
    var cerrando by mutableStateOf(false)
        private set
    var errorCierre by mutableStateOf<String?>(null)
        private set
    var pedirPin by mutableStateOf(false)
        private set
    var hojaRetiro by mutableStateOf(false)
        private set
    var retirando by mutableStateOf(false)
        private set
    var errorRetiro by mutableStateOf<String?>(null)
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
                val nuevo = PosTurnoLocal(abierto.sessionId, abierto.fondo, abierto.inicio)
                local.guardarTurno(userId, nuevo)
                retomado = if (abierto.retomado) RetomadoInfo(abierto.inicio, abierto.fondo, fondoPedido = fondo) else null
                cierreMostrado = null
                avisoSinTurno = null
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

    /**
     * Pregunta al servidor (las funciones de hoy, que también sirven para vender) y dice cómo contestó: bien, lento, con
     * error o sin señal. Mientras no contesta bien, «Abrir turno» no se ofrece como si nada.
     */
    fun sondearServidor(reintentar: Boolean = false) {
        if (sondeoJob?.isActive == true) {
            if (!reintentar) return
            sondeoJob?.cancel()
        }
        servidor = EstadoServidor.Probando
        sondeoJob = viewModelScope.launch {
            val aviso = launch {
                delay(SEGUNDOS_SERVIDOR_LENTO * 1000)
                if (servidor is EstadoServidor.Probando) servidor = EstadoServidor.Lento
            }
            try {
                api.funciones()
                servidor = EstadoServidor.Listo
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "No pudimos hablar con el servidor.")
                servidor = EstadoServidor.Falla(err.mensaje, err.sinSenal)
            } finally {
                aviso.cancel()
            }
        }
    }

    /** «Seguir con este turno»: el aviso se cierra y la caja sigue como estaba. */
    fun seguirConTurnoRetomado() {
        retomado = null
    }

    /** «Cerrar ese turno y abrir uno nuevo»: se pasa al corte con el cierre (y su PIN) listo. */
    fun cerrarTurnoRetomado() {
        retomado = null
        cerrarRetomadoPendiente = true
    }

    fun cierreRetomadoAtendido() {
        cerrarRetomadoPendiente = false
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
        limpiarExtrasDeVenta()
        cotizar()
    }

    fun elegirZona(id: String) {
        if (zonaId == id) return
        zonaId = id
        tipos = emptyMap()
        recortarCantidad()
        // El código de descuento valía para la zona anterior: se vuelve a pedir.
        codigoPromo = ""
        cotizar()
    }

    /**
     * Cortesía, código, método y efectivo del mixto son de UNA venta: no pasan a la siguiente. El método vuelve a
     * Efectivo (capataz r3, TQ-B2): con prisa, un cajero que no mira el selector no cobra con el de la venta anterior.
     */
    private fun limpiarExtrasDeVenta() {
        metodo = MetodoPago.EFECTIVO
        cortesia = null
        codigoPromo = ""
        efectivoMixtoTexto = ""
        referenciaTarjeta = ""
        errorAutorizar = null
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
        if (metodo == m) return
        metodo = m
        if (m != MetodoPago.MIXTO) efectivoMixtoTexto = ""
        errorVerificacion = null
        avisoDeTotal = null
        errorCobro = null
        // La forma de pago es parte de la cotización: efectivo y mixto comparten total; con tarjeta se pide otra.
        if (hojaCobro) {
            if (exigeTotalConfirmado(m, cortesia != null) || formaDeCotizacion(m) != familiaCotizada) verificarTotal()
        } else if (formaDeCotizacion(m) != familiaCotizada) {
            cotizar()
        }
    }

    fun cambiarEfectivoMixto(texto: String) {
        efectivoMixtoTexto = texto
    }

    // ───────────── Cortesía y código de descuento (piden PIN de gerente) ─────────────

    fun pedirAutorizacion(tipo: TipoAutorizacion) {
        errorAutorizar = null
        hojaAutorizar = tipo
    }

    fun cancelarAutorizacion() {
        if (verificandoPin) return
        hojaAutorizar = null
        errorAutorizar = null
    }

    fun quitarCortesia() {
        cortesia = null
    }

    fun quitarCodigo() {
        codigoPromo = ""
        cotizar()
    }

    /** Comprueba el PIN en el servidor y, si es del gerente, deja la cortesía lista. */
    fun autorizarCortesia(pin: String, motivo: String) {
        verificarPinYSeguir(pin) {
            cortesia = CortesiaAutorizada(motivo.trim().ifBlank { "house" }, pin)
            hojaAutorizar = null
        }
    }

    /** PIN del gerente y después el código: solo se queda si el servidor lo acepta y da descuento. */
    fun autorizarCodigo(pin: String, codigo: String) {
        val f = funcionId ?: return
        val z = zonaId ?: return
        val limpio = codigo.trim().uppercase()
        if (limpio.isBlank()) {
            errorAutorizar = "Escribe el código de descuento."
            return
        }
        verificarPinYSeguir(pin) {
            val q = api.cotizar(f, z, cantidad, tipos, limpio, metodo)
            if (redondear2(q.discount) <= 0.004) {
                errorAutorizar = "Ese código no da descuento en esta venta."
            } else {
                codigoPromo = limpio
                cotizacion = cotizacionDe(q)
                familiaCotizada = formaDeCotizacion(metodo)
                hojaAutorizar = null
            }
        }
    }

    private fun verificarPinYSeguir(pin: String, siguiente: suspend () -> Unit) {
        if (verificandoPin) return
        val org = organizationId
        if (org.isNullOrBlank() || pin.isBlank()) {
            errorAutorizar = "Escribe el PIN del gerente."
            return
        }
        verificandoPin = true
        errorAutorizar = null
        viewModelScope.launch {
            try {
                api.verificarPin(org, pin)
                siguiente()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                errorAutorizar = when {
                    e.code == 403 -> "PIN de gerente incorrecto."
                    else -> avisoDe(e, "No se pudo comprobar. Inténtalo de nuevo.").mensaje
                }
            } catch (e: Throwable) {
                errorAutorizar = avisoDe(e, "No se pudo comprobar. Inténtalo de nuevo.").mensaje
            } finally {
                verificandoPin = false
            }
        }
    }

    private fun cotizacionDe(q: CartQuote) = Cotizacion.Lista(
        total = redondear2(q.total),
        descuento = redondear2(q.discount),
        subtotal = redondear2(q.subtotal),
        cargos = redondear2(q.fees),
        impuestos = redondear2(q.taxes),
    )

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
        val forma = metodo
        cotizarJob = viewModelScope.launch {
            delay(180) // si toca varias veces el +, solo se pregunta la última
            try {
                val q = api.cotizar(f, z, n, seleccion, codigoPromo, forma)
                cotizacion = cotizacionDe(q)
                familiaCotizada = formaDeCotizacion(forma)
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
        val total = totalVenta()
        val efectivo = if (metodo == MetodoPago.MIXTO && total != null) efectivoDeMixto(total, efectivoMixtoTexto) else null
        val c = cortesia
        return PosVenta(
            eventId = f,
            offerId = z,
            cantidad = cantidad,
            metodo = metodo,
            tipos = tipos,
            efectivoMixto = efectivo,
            cortesia = c != null,
            motivoCortesia = c?.motivo.orEmpty(),
            pinGerente = c?.pin.orEmpty(),
            codigoPromo = if (c == null) codigoPromo else "",
        )
    }

    /** ¿Se puede cobrar así? Mixto necesita las dos partes; si no, se dice qué falta. */
    fun faltaParaCobrar(): String? {
        val total = totalVenta() ?: return null
        if (cortesia != null) return null
        if (metodo == MetodoPago.MIXTO) {
            val efectivo = efectivoDeMixto(total, efectivoMixtoTexto)
            if (efectivo <= 0.004) return "Escribe cuánto paga en efectivo."
            if (efectivo >= total - 0.004) return "Si todo es efectivo, elige Efectivo."
        }
        return null
    }

    fun abrirCobro() {
        if (totalVenta() == null || cobrando) return
        errorCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        // Cada vez que se abre la hoja se pide una cotización fresca: la de hace minutos ya no vale para la terminal.
        claveVerificada = null
        hojaCobro = true
        // Tarjeta y mixto: la cifra que se teclea en la terminal del banco se confirma con el servidor antes de enseñarla
        // y, con la hoja abierta, se vuelve a confirmar sola cada 45 s (una confirmación vieja no vale).
        mantenerTotalConfirmado()
    }

    /**
     * Mientras la hoja de cobro está abierta: confirma la cifra al abrir y la renueva a los 45 s (vale 120 s). Si una
     * confirmación falla espera 4 s para reintentar. Revisa cada segundo, así un cambio de forma de pago se confirma enseguida.
     */
    private fun mantenerTotalConfirmado() {
        mantenerJob?.cancel()
        mantenerJob = viewModelScope.launch {
            var proximoMs = 0L
            while (hojaCobro) {
                val ahora = System.currentTimeMillis()
                relojMs = ahora
                if (exigeTotalConfirmado(metodo, cortesia != null) && ahora >= proximoMs && !verificando && !cobrando) {
                    val sinConfirmar = claveVerificada == null || claveVerificada != claveActual()
                    if (sinConfirmar || tocaRenovarTotal(momentoVerificadoMs, ahora)) {
                        verificarTotal(renovar = !sinConfirmar)
                        proximoMs = ahora + REINTENTO_TRAS_FALLA_MS
                    }
                }
                delay(1000)
            }
        }
    }

    fun cerrarCobro() {
        if (cobrando) return
        hojaCobro = false
        errorCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        verificarJob?.cancel()
        mantenerJob?.cancel()
        // Cancelar el cobro descarta la confirmación: la próxima hoja pide una cotización fresca.
        claveVerificada = null
        momentoVerificadoMs = 0L
        verificando = false
    }

    private fun claveActual(): String? = ventaActual()?.let { claveDeCotizacion(it) }

    /**
     * ¿La cifra de la hoja es la que el servidor cobrará para ESTA venta? Tarjeta y mixto exigen una cotización fresca,
     * pedida al abrir la hoja con el canal y la forma de pago de la orden; el efectivo, que la cotización en pantalla sea
     * de su misma forma de pago. La cortesía no cobra.
     */
    val totalConfirmado: Boolean
        get() {
            if (cotizacion !is Cotizacion.Lista || verificando) return false
            if (cortesia != null) return true
            return if (exigeTotalConfirmado(metodo, false)) {
                claveVerificada != null && claveVerificada == claveActual() && confirmacionVigente(momentoVerificadoMs, relojMs)
            } else {
                familiaCotizada == formaDeCotizacion(metodo)
            }
        }

    /**
     * Pide una cotización fresca con el canal TAQUILLA y la forma de pago de la venta. Si el total cambió respecto del que
     * se enseñaba, la hoja se actualiza y el aviso dice la cifra que hay que cobrar. Sin señal o con error del servidor
     * queda `errorVerificacion` y el cobro no se puede registrar hasta confirmar (nada de cobrar «a ciegas»).
     */
    fun verificarTotal(renovar: Boolean = false) {
        val venta = ventaActual() ?: return
        val f = funcionId ?: return
        val z = zonaId ?: return
        val clave = claveDeCotizacion(venta)
        if (verificando || cobrando) return
        // «Reintentar» a mano: si la confirmación sigue vigente no hace falta otra; una renovación sí la pide.
        if (!renovar && claveVerificada == clave && cotizacion is Cotizacion.Lista && confirmacionVigente(momentoVerificadoMs, System.currentTimeMillis())) return
        val anterior = totalVenta()
        val enTarjeta = venta.metodo == MetodoPago.TARJETA
        // Una renovación no tapa la cifra (sigue vigente 120 s): solo se pone «Confirmando…» si aún no había confirmación.
        verificando = !renovar
        if (!renovar) errorVerificacion = null
        verificarJob = viewModelScope.launch {
            try {
                val q = api.cotizar(f, z, venta.cantidad, venta.tipos, venta.codigoPromo, venta.metodo)
                // La venta cambió mientras se confirmaba: esa cifra ya no es la de esta venta.
                if (claveActual() != clave) return@launch
                cotizarJob?.cancel()
                val nueva = cotizacionDe(q)
                cotizacion = nueva
                familiaCotizada = formaDeCotizacion(venta.metodo)
                claveVerificada = clave
                momentoVerificadoMs = System.currentTimeMillis()
                relojMs = momentoVerificadoMs
                errorVerificacion = null
                if (anterior != null && Math.abs(anterior - nueva.total) > 0.009) {
                    val efectivo = if (venta.metodo == MetodoPago.MIXTO) efectivoDeMixto(nueva.total, efectivoMixtoTexto) else 0.0
                    val enTerminal = if (enTarjeta) nueva.total else redondear2(maxOf(0.0, nueva.total - efectivo))
                    avisoDeTotal = if (venta.metodo == MetodoPago.EFECTIVO) {
                        "El servidor confirmó otro total: ${dinero(nueva.total)} y no ${dinero(anterior)}."
                    } else {
                        TotalConfirmado.avisoDeCambio(anterior, nueva.total, enTerminal, esParteDeTarjeta = venta.metodo == MetodoPago.MIXTO)
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // Una renovación que falla no borra la cifra: sigue vigente hasta que se cumplan sus 120 s.
                val err = avisoDe(e, TotalConfirmado.NO_SE_PUDO)
                if (!renovar || !confirmacionVigente(momentoVerificadoMs, System.currentTimeMillis())) {
                    errorVerificacion = if (err.sinSenal) "Sin señal. ${TotalConfirmado.NO_SE_PUDO}" else err.mensaje.ifBlank { TotalConfirmado.NO_SE_PUDO }
                }
            } finally {
                verificando = false
            }
        }
    }

    /**
     * Cobra. `recibidoTexto` es lo que tecleó la persona en efectivo (vacío = exacto).
     * Un doble toque o un reintento por mala señal reutiliza el mismo `clientSaleId`: el servidor
     * devuelve la misma orden y nunca cobra dos veces.
     */
    fun confirmarCobro(recibidoTexto: String, totalVisto: Double? = null) {
        if (cobrando) return
        val venta = ventaActual() ?: return
        val total = totalVenta() ?: return
        val t = terminal ?: return
        val s = turno ?: return
        // La cifra que la persona tenía en pantalla al tocar: si una renovación la cambió justo antes del envío, no se
        // registra nada (con tarjeta ya se tecleó en la terminal del banco y eso no se deshace).
        if (totalVisto != null && exigeTotalConfirmado(venta.metodo, venta.cortesia) && Math.abs(totalVisto - total) > 0.009) {
            errorCobro = TotalConfirmado.cambioMientrasConfirmaba(totalVisto, total)
            return
        }
        // Con tarjeta o mixto no se registra una cifra que el servidor no haya confirmado para ESTA venta.
        if (!totalConfirmado) {
            errorCobro = if (verificando) TotalConfirmado.ESPERA else TotalConfirmado.FALTA_CONFIRMAR
            return
        }
        // Efectivo: contra el total. Mixto: contra la parte que se paga en efectivo. Tarjeta y cortesía: sin cambio.
        val aCobrarEnEfectivo = when {
            venta.cortesia -> null
            venta.metodo == MetodoPago.EFECTIVO -> total
            venta.metodo == MetodoPago.MIXTO -> venta.efectivoMixto
            else -> null
        }
        val cambio = aCobrarEnEfectivo?.let { calcularCambio(it, recibidoTexto) }
        if (cambio != null && !cambio.suficiente) {
            errorCobro = "Falta ${dinero(cambio.falta)} para cubrir el efectivo."
            return
        }
        faltaParaCobrar()?.let {
            errorCobro = it
            return
        }
        val firma = venta.firma()
        val clientSaleId = intento?.takeIf { it.first == firma }?.second
            ?: UUID.randomUUID().toString().also { intento = firma to it }
        cobrando = true
        errorCobro = null
        val referencia = referenciaTarjeta.trim()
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
                    total = total,
                )
                intento = null
                firmaCobradaEnTerminal = null
                // Todo lo que se enseña sale de la ORDEN que creó el servidor: su total final, lo que pide en efectivo (`cashDue`)
                // y un cambio que se calcula aquí (entregado − lo debido) y solo se contrasta con el del servidor.
                val cierre = cierreDeVenta(
                    metodo = venta.metodo,
                    cortesia = venta.cortesia,
                    totalCotizado = total,
                    totalFinal = cobro.total,
                    recibido = cambio?.recibido,
                    efectivoMixto = venta.efectivoMixto,
                    cambioServidor = cobro.cambio?.takeIf { venta.metodo != MetodoPago.TARJETA && !venta.cortesia },
                    cashDue = cobro.cashDue?.takeIf { venta.metodo == MetodoPago.MIXTO && !venta.cortesia },
                )
                if (referencia.isNotBlank() && venta.metodo != MetodoPago.EFECTIVO && !venta.cortesia) {
                    local.guardarReferencia(cobro.orderId, referencia)
                }
                if (venta.metodo == MetodoPago.MIXTO && !venta.cortesia) {
                    val efectivo = cierre.debidoEnEfectivo ?: venta.efectivoMixto ?: 0.0
                    local.guardarMixto(cobro.orderId, efectivo, redondear2(cierre.totalFinal - efectivo))
                }
                exito = ExitoVenta(
                    cobro = cobro.copy(total = cierre.totalFinal),
                    metodo = venta.metodo,
                    recibido = cierre.entregado,
                    cambio = cierre.cambio,
                    aviso = cierre.aviso,
                    cortesia = venta.cortesia,
                    efectivoMixto = if (venta.metodo == MetodoPago.MIXTO) cierre.debidoEnEfectivo ?: venta.efectivoMixto else venta.efectivoMixto,
                    referencia = referencia.takeIf { it.isNotBlank() && venta.metodo != MetodoPago.EFECTIVO && !venta.cortesia },
                    incidente = cierre.aviso != null && venta.metodo != MetodoPago.EFECTIVO,
                )
                hojaCobro = false
                Retroalimentacion.cobroListo(contexto)
                cargarFunciones()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "No se pudo cobrar. Revisa la venta e inténtalo de nuevo.")
                val api = e as? ApiException
                errorCobro = when {
                    err.sinSenal -> "Sin señal. No sabemos si llegó el cobro: toca «Cobrar» otra vez, no se cobra doble."
                    // Sin turno activo (400/403 con su texto en español): la orden no existe; se abre turno y se registra.
                    api != null && TurnoDeCaja.esSinTurnoActivo(api.code, api.message) -> {
                        val yaCobroLaTerminal = venta.metodo != MetodoPago.EFECTIVO && !venta.cortesia
                        if (yaCobroLaTerminal) firmaCobradaEnTerminal = firma
                        perderTurno(if (yaCobroLaTerminal) TurnoDeCaja.SIN_TURNO_TARJETA else TurnoDeCaja.SIN_TURNO)
                        null
                    }
                    // La tarjeta cobró de más: el servidor anuló la orden. Es un incidente; el siguiente intento es otra orden.
                    TotalConfirmado.esTarjetaCobroDeMas(err.mensaje) -> {
                        intento = null
                        claveVerificada = null
                        TotalConfirmado.avisoTarjetaDeMas(err.mensaje)
                    }
                    TotalConfirmado.esPartesNoSuman(err.mensaje) -> {
                        // El total de la orden no es el que se enseñaba: se vuelve a calcular antes de tocar la terminal.
                        claveVerificada = null
                        intento = null
                        verificarTotal()
                        TotalConfirmado.NO_SUMAN
                    }
                    else -> {
                        // Un rechazo definitivo (400/403/404/422) no dejó orden: el siguiente intento es otra venta. Un 5xx o
                        // un corte sí pudo dejarla, y se reintenta con el mismo `clientSaleId` para no cobrar doble.
                        if (api != null && api.code in listOf(400, 403, 404, 422)) intento = null
                        err.mensaje
                    }
                }
                Retroalimentacion.fallo(contexto)
            } finally {
                cobrando = false
            }
        }
    }

    /**
     * El servidor no reconoce un turno activo de este cajero en esta caja: se olvida el turno de este teléfono, se cierra la
     * hoja (la venta queda armada) y «Abrir turno» lo dice con una sola frase.
     */
    private fun perderTurno(mensaje: String) {
        local.borrarTurno(userId)
        turno = null
        hojaCobro = false
        verificarJob?.cancel()
        mantenerJob?.cancel()
        verificando = false
        errorCobro = null
        avisoSinTurno = mensaje
        funciones = CargaPersonal.Cargando
        resumen = CargaPersonal.Cargando
        exito = null
    }

    fun descartarAvisoSinTurno() {
        avisoSinTurno = null
    }

    /** «Nueva venta»: vuelve a empezar conservando función y zona. */
    fun nuevaVenta() {
        exito = null
        cantidad = 1
        tipos = emptyMap()
        limpiarExtrasDeVenta()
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

    fun cambiarFiltroDeEntrega(soloLaDelTurno: Boolean) {
        soloFuncionDelTurno = soloLaDelTurno
    }

    /** Órdenes a mostrar: del evento del turno si el filtro está puesto; sin entregar primero. */
    fun ordenesVisibles(todas: List<PosOrden>): List<PosOrden> {
        val filtradas = if (soloFuncionDelTurno) ordenesDeLaFuncion(todas, funcionActual()?.titulo) else todas
        return ordenesSinEntregarPrimero(filtradas)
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
                resumenCargadoMs = System.currentTimeMillis()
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

    /** Referencia de tarjeta que tecleó la persona en esta venta (solo vive en este teléfono). */
    fun referenciaDe(orderId: String): String? = local.referencia(orderId)

    fun mixtoDe(orderId: String): Pair<Double, Double>? = local.mixto(orderId)

    fun abrirRetiro() {
        errorRetiro = null
        hojaRetiro = true
    }

    fun cancelarRetiro() {
        if (retirando) return
        hojaRetiro = false
        errorRetiro = null
    }

    /** Saca efectivo de la caja a media jornada. Siempre con el PIN del gerente; el corte se actualiza solo. */
    fun retirar(monto: Double, nota: String, pin: String) {
        val s = turno ?: return
        if (retirando) return
        if (pin.isBlank()) {
            errorRetiro = "Escribe el PIN del gerente."
            return
        }
        retirando = true
        errorRetiro = null
        viewModelScope.launch {
            try {
                resumen = CargaPersonal.Listo(api.retirar(s.sessionId, userId, monto, nota, pin))
                hojaRetiro = false
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                errorRetiro = if (e.code == 403) "PIN de gerente incorrecto." else avisoDe(e, "No se pudo registrar el retiro.").mensaje
            } catch (e: Throwable) {
                errorRetiro = avisoDe(e, "No se pudo registrar el retiro.").mensaje
            } finally {
                retirando = false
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
                limpiarExtrasDeVenta()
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
    /** Lo que hay que hacer si lo cobrado difiere de lo que se enseñó (total final, cambio o terminal). Null si coincide. */
    val aviso: String?,
    val cortesia: Boolean = false,
    /** Mixto: la parte que se cobró en efectivo (el resto fue con tarjeta). */
    val efectivoMixto: Double? = null,
    /** Referencia que tecleó la persona (últimos 4 o autorización); no viaja al servidor. */
    val referencia: String? = null,
    /** La terminal del banco quedó con otra cifra que la orden (o el efectivo se ajustó): se lee ANTES que el total. */
    val incidente: Boolean = false,
)

/** Lo que se le dice a la persona cuando el servidor le devolvió un turno que ya estaba abierto. */
/** `fondoPedido` es lo que tecleó la persona al abrir; si el turno ya tenía otro fondo, hay que decirle que el suyo no se aplicó. */
data class RetomadoInfo(val inicio: String?, val fondo: Double, val fondoPedido: Double = fondo)

data class CortesiaAutorizada(val motivo: String, val pin: String)

enum class TipoAutorizacion { CORTESIA, CODIGO }
