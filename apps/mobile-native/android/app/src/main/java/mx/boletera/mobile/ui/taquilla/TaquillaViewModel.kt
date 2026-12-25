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
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.AlCobrar
import mx.boletera.mobile.data.ApartadoDeVenta
import mx.boletera.mobile.data.FilaDeApartado
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.mapa.AsientoElegido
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
        /** Sin señal: el total sale de una cuenta del teléfono (no del servidor) y se confirma al enviar la venta. */
        val estimado: Boolean = false,
    ) : Cotizacion {
        /** «$780.00 + cargo $120.00 + IVA $82.80»: de dónde sale el total. */
        fun desglose(): String = desgloseDeTotal(subtotal, cargos, impuestos, descuento)

        /** El desglose solo cuando dice algo que el total no dice: sin cargo, IVA ni descuento sería «$500.00» repetido bajo «Total $500.00». */
        fun desgloseSiAporta(): String? = desglose().takeIf { cargos > 0.004 || impuestos > 0.004 || descuento > 0.004 }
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
 * El servidor no quiso cobrar la venta con el total que el cajero tenía en pantalla (409 `ORDER_TOTAL_CHANGED`: no creó la orden).
 * Espera su confirmación; confirmar reenvía la MISMA venta (la misma `clientSaleId`) con el total nuevo.
 */
class TotalCambiadoPendiente(
    val conflicto: ConflictoDeCobro.TotalCambiado,
    /** Lo que dice la hoja y lo que hace cada botón (`hojaDeTotalCambiado`). */
    val hoja: HojaDeTotalCambiado,
    val venta: PosVenta,
    val instantanea: InstantaneaDeVenta,
    /** El efectivo con el que se había armado el cobro (null en tarjeta). */
    val cambio: CambioEfectivo?,
    val clientSaleId: String,
    val firma: String,
    val referencia: String,
)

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

    /** Lugar exacto: el plano, el estado de los asientos y lo que se va eligiendo (ver `TaquillaLugarEstado.kt`). */
    val lugar = LugarEstado(viewModelScope, api)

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

    /**
     * Lugar exacto: los asientos que el cajero eligió en el plano o la lista. Vacío = se vende por zona y cantidad. Con asientos,
     * la cantidad es la de asientos (no se cambia con el contador) y todos son de la zona elegida.
     */
    var asientos by mutableStateOf<List<AsientoElegido>>(emptyList())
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

    // ── Los tres 409 del cobro (21-12-2026): total cambiado, por devolver y venta fallida ──

    private val devoluciones = DevolucionesPendientes(AlmacenPrefsDeDevoluciones(contexto))

    /**
     * Devoluciones que el cajero debe hacer, de la más vieja a la más nueva. Se leen del teléfono al crear el ViewModel: sobreviven a
     * cerrar o a que maten la app. Mientras haya una, la pantalla «Devuelve $X al cliente» cubre toda la taquilla.
     */
    var devolucionesPendientes by mutableStateOf(devoluciones.leer())
        private set

    /** El servidor pidió confirmar un total mayor antes de cobrar: mientras está abierto no se cobra ni se cambia la venta. */
    var totalCambiado by mutableStateOf<TotalCambiadoPendiente?>(null)
        private set

    // ── Ola 2: comprador, lugares apartados, boleto en la mano, anular y vender sin señal ──

    /** T2: nombre, correo y celular del comprador (opcionales). Son de UNA venta. */
    var comprador by mutableStateOf(PosComprador())
        private set
    var hojaComprador by mutableStateOf(false)
        private set

    /** T8: los lugares apartados mientras la hoja de cobro está abierta. */
    var apartado by mutableStateOf<EstadoApartado>(EstadoApartado.Ninguno)
        private set
    /** Reloj del contador de lugares apartados: avanza cada segundo mientras la hoja está abierta. */
    var relojApartadoMs by mutableLongStateOf(System.currentTimeMillis())
        private set
    private var apartarJob: Job? = null

    /** Último toque o campo cambiado en el cobro: sin uso no se renueva el apartado. */
    private var actividadDeCobroMs = 0L

    fun huboActividadDeCobro() {
        actividadDeCobroMs = System.currentTimeMillis()
    }

    /** El servidor no pudo devolver unos lugares: se dice y se queda en pantalla hasta que la persona lo cierra. */
    var avisoSinSoltar by mutableStateOf<String?>(null)
        private set
    /** Lo que se intentó soltar y el servidor no confirmó: se vuelve a soltar antes de pedir lugares. Nunca se reutiliza. */
    private var porSoltar = emptyList<PosApartado>()
    private val filaDeApartado = FilaDeApartado()
    /** Firma de la venta cuyo cobro salió y no tuvo respuesta: sus lugares pudieron quedar ya en la orden. */
    private var enviadaSinConfirmar: String? = null
    private var ventaApartada = ""
    /** La venta cambió con lugares apartados y todavía no están apartados los suyos: no se cobra. */
    private var ventaCambio = false

    fun descartarAvisoSinSoltar() {
        avisoSinSoltar = null
    }

    /** T5: ventas en efectivo que esperan señal para llegar al servidor (persisten aunque se cierre la app). */
    private val cola = ColaOffline(AlmacenPrefsDeCola(contexto, userId))

    /** «Por enviar»: las que siguen en camino (esperan señal o al servidor y se reenvían solas). */
    var pendientes by mutableIntStateOf(cola.enCamino().size)
        private set

    /**
     * «Por revisar»: las que el servidor rechazó. El cliente ya pagó en efectivo: se quedan guardadas, con su motivo, hasta que el
     * cajero las resuelve en el Corte. Nunca se reintentan solas ni se reenvían con otra clave.
     */
    var ventasPorRevisar by mutableStateOf(cola.porRevisar())
        private set
    val porRevisar: Int get() = ventasPorRevisar.size

    /** La venta de «Por revisar» que se está reenviando con el total nuevo (una a la vez). */
    var reenviandoPorRevisar by mutableStateOf<String?>(null)
        private set

    /** Por qué falló el último intento de una venta por revisar (sin señal, servidor ocupado): su tarjeta lo dice con «Reintentar». */
    var errorPorRevisar by mutableStateOf<Pair<String, String>?>(null)
        private set
    var enviandoPendientes by mutableStateOf(false)
        private set
    private var enviarJob: Job? = null
    /** Total por boleto de la última cotización normal de cada zona: sirve para estimar sin señal. */
    private val porBoletoUltimo = mutableMapOf<String, Double>()

    /** ¿El teléfono dice que no hay conexión? La pantalla lo avisa con [fijarConexion]. */
    var sinConexion by mutableStateOf(false)
        private set

    /** T1/T4: los boletos de una orden para mandarlos por WhatsApp o correo (desde el éxito, el corte o «Entregar»). */
    var envio by mutableStateOf<EnvioDeBoletos?>(null)
        private set

    /** Se está guardando el correo del cliente en la venta (y creando su enlace) desde la hoja de enviar. */
    var guardandoCorreoEnvio by mutableStateOf(false)
        private set

    /** Por qué no se pudo guardar el correo o crear el enlace, en palabras de ventanilla; null si no hay falla. */
    var errorCorreoEnvio by mutableStateOf<String?>(null)
        private set

    /** T3: la venta que se quiere anular con el PIN del gerente. */
    var anulacion by mutableStateOf<AnulacionPendiente?>(null)
        private set
    var anulando by mutableStateOf(false)
        private set
    var errorAnular by mutableStateOf<String?>(null)
        private set
    /** «Venta anulada…»: se enseña hasta que la persona lo cierra. */
    var avisoAnulado by mutableStateOf<String?>(null)
        private set
    /** Una venta de «Últimas ventas» abierta para elegir qué hacer con ella (reenviar, cambiar o anular). */
    var ventaElegida by mutableStateOf<PosVentaReciente?>(null)
        private set

    /** Cambio de boletos: la venta que se quiere cambiar (con PIN del gerente), su avance y lo que quedó. */
    var cambio by mutableStateOf<CambioPendiente?>(null)
        private set
    var cambiando by mutableStateOf(false)
        private set
    var errorCambio by mutableStateOf<String?>(null)
        private set
    var estimadoDeCambio by mutableStateOf<EstimadoDeCambio>(EstimadoDeCambio.Nada)
        private set
    var cambioHecho by mutableStateOf<ResultadoDeCambio?>(null)
        private set
    private var estimadoCambioJob: Job? = null

    // ── Entregar ──

    var consulta by mutableStateOf("")
    var ordenes by mutableStateOf<CargaPersonal<List<PosOrden>>?>(null)
        private set

    /** La lista es lo que falta por entregar (consulta vacía), no el resultado de una búsqueda. */
    var verPorEntregar by mutableStateOf(false)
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

    /** null = aún no se sabe; false = el servidor es anterior (400 con la consulta vacía): se queda el buscador de siempre. */
    private var porEntregarDisponible: Boolean? = null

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
        // Ventas que quedaron guardadas sin señal (de antes de cerrar la app): se intentan enviar al entrar.
        if (pendientes > 0) enviarPendientes()
    }

    // ───────────── Errores comunes ─────────────

    /** Un 401 cierra la sesión (contrato); el resto se enseña en palabras de la operación. */
    private fun avisoDe(e: Throwable, porOmision: String): ErrorPersonal {
        val err = errorParaPersonal(e, porOmision)
        if (err.tipo == TipoErrorPersonal.SESION_VENCIDA) sesionVencida = true
        return err
    }

    // ───────────── Abrir turno ─────────────

    /** Con cuánto abrió este cajero su última caja (null la primera vez): el botón principal de «Abrir turno». */
    var fondoAnterior by mutableStateOf(local.ultimoFondo(userId))
        private set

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
                // «Abrir con $X» la próxima vez: solo lo que se abrió de verdad, no el fondo de un turno retomado.
                if (!abierto.retomado) {
                    local.guardarUltimoFondo(userId, fondo)
                    fondoAnterior = fondo
                }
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
                    revisarApartado()
                } else {
                    // La zona elegida pudo agotarse: se revisa sin perder lo demás.
                    val f = lista.first { it.id == funcionId }
                    // Con el cobro abierto, «libres» ya descuenta los lugares propios: lo apartado no se quita de la venta.
                    val asegurada = ApartadoDeVenta.eleccionAsegurada(hojaCobro, apartado.activo != null, ventaApartada, claveDeLaVenta())
                    if (!asegurada && zonaId != null && f.ofertas.none { it.id == zonaId && !it.agotada }) {
                        zonaId = null
                        asientos = emptyList()
                        cotizacion = Cotizacion.Nada
                    }
                    cotizar()
                    precargarLugar()
                    revisarApartado()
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
        asientos = emptyList()
        tipos = emptyMap()
        limpiarExtrasDeVenta()
        cotizar()
        precargarLugar()
    }

    fun elegirZona(id: String) {
        if (zonaId == id || totalCambiado != null) return
        zonaId = id
        tipos = emptyMap()
        // Los asientos son de UNA zona: al cambiar de zona se sueltan y la venta vuelve a zona y cantidad.
        asientos = LugarExacto.deLaZona(asientos, id)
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
        comprador = PosComprador()
        hojaComprador = false
    }

    fun cambiarCantidad(delta: Int) {
        if (totalCambiado != null) return
        // Con lugar exacto la cantidad es la de asientos: para cambiarla se cambian los asientos.
        if (asientos.isNotEmpty()) return
        val nueva = (cantidad + delta).coerceIn(1, maximoDeBoletos())
        if (nueva == cantidad) return
        cantidad = nueva
        recortarTipos()
        cotizar()
    }

    /** Al bajar la cantidad, los boletos con descuento no pueden pasar de ella. */
    private fun recortarTipos() {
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
    }

    private fun recortarCantidad() {
        cantidad = if (asientos.isNotEmpty()) asientos.size else cantidad.coerceIn(1, maximoDeBoletos())
    }

    /** Lo que alcanza en la zona; sin dato del servidor, un tope sensato por venta. */
    fun maximoDeBoletos(): Int = (zonaActual()?.libres ?: 99).coerceIn(1, 99)

    fun cambiarTipo(tipo: BuyerType, delta: Int) {
        if (totalCambiado != null) return
        val actual = tipos[tipo.id] ?: 0
        // `maximoParaTipo` ya descuenta lo que llevan los otros tipos y el máximo por compra.
        val nuevo = if (delta > 0) minOf(actual + delta, maximoParaTipo(cantidad, tipo, tipos)) else maxOf(0, actual + delta)
        if (nuevo == actual) return
        tipos = (tipos + (tipo.id to nuevo)).filterValues { it > 0 }
        cotizar()
    }

    fun elegirMetodo(m: MetodoPago) {
        if (metodo == m || totalCambiado != null) return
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
        if (totalCambiado != null) return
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
                // Una venta normal (sin descuentos ni código) enseña cuánto cuesta un boleto de esta zona: sirve sin señal.
                if (forma == MetodoPago.EFECTIVO && seleccion.isEmpty() && codigoPromo.isBlank() && cortesia == null) {
                    VentaSinSenal.porBoleto(q.total, n)?.let { porBoletoUltimo[z] = it }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "No se pudo calcular el total.")
                // Sin señal y en efectivo se puede seguir vendiendo con un total estimado (T5).
                val estimada = if (err.sinSenal) totalSinSenal(z, n) else null
                if (estimada != null) {
                    cotizacion = estimada
                    familiaCotizada = "CASH"
                } else {
                    cotizacion = Cotizacion.Falla(err.mensaje)
                }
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
            comprador = comprador,
            asientos = LugarExacto.ids(asientos),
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

    /**
     * Los dos botones del pie de Vender: «Efectivo» y «Tarjeta» abren la hoja de cobro YA en ese método. Primero se abre la hoja
     * (con el total que hay) y luego se cambia el método, como cuando se toca la pestaña dentro de la hoja: así no se pierde el
     * total mientras se vuelve a cotizar para tarjeta.
     */
    fun abrirCobroCon(m: MetodoPago) {
        abrirCobro()
        if (hojaCobro) elegirMetodo(m)
    }

    fun abrirCobro() {
        if (totalVenta() == null || cobrando) return
        errorCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        // Cada vez que se abre la hoja se pide una cotización fresca: la de hace minutos ya no vale para la terminal.
        claveVerificada = null
        hojaCobro = true
        huboActividadDeCobro()
        ventaCambio = false
        // Tarjeta y mixto: la cifra que se teclea en la terminal del banco se confirma con el servidor antes de enseñarla
        // y, con la hoja abierta, se vuelve a confirmar sola cada 45 s (una confirmación vieja no vale).
        mantenerTotalConfirmado()
        // T8: se apartan los lugares mientras se cobra.
        apartarLugares()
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
                if (exigeTotalConfirmado(metodo, cortesia != null) && ahora >= proximoMs && !verificando && !cobrando && totalCambiado == null) {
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
        if (cobrando || totalCambiado != null) return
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
        // T8: los lugares apartados se devuelven al instante, no a los 5 minutos.
        liberarLugares()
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
        // Con el modal «El total cambió» abierto o una devolución sin hacer no se cobra: primero se resuelve eso.
        if (cobrando || totalCambiado != null || devolucionesPendientes.isNotEmpty()) return
        val venta = ventaActual() ?: return
        val total = totalVenta() ?: return
        if (terminal == null || turno == null) return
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
        // T5: el total salió de una cuenta del teléfono porque no hay señal: la venta va directo a la cola, sin esperar la red.
        // Lo mismo si el teléfono ya dijo que no hay conexión y esta venta puede hacerse sin señal (no se espera a que la red falle).
        if ((cotizacion as? Cotizacion.Lista)?.estimado == true || (sinConexion && VentaSinSenal.razonQueNoPuede(venta) == null)) {
            guardarSinSenal(venta, total, clientSaleId, cambio)
            return
        }
        // T8: no se cobra si otro aparato ya se quedó con esos lugares ni mientras se están apartando.
        when (val a = apartado) {
            is EstadoApartado.Ocupado -> {
                errorCobro = a.mensaje
                return
            }
            EstadoApartado.Apartando -> {
                errorCobro = TaquillaApartados.APARTANDO
                return
            }
            is EstadoApartado.Listo -> if (a.apartado.vencido(System.currentTimeMillis()) && !cobroSinConfirmar()) {
                errorCobro = TaquillaApartados.VENCIDO
                apartarLugares()
                return
            }
            else -> Unit
        }
        // Lo apartado tiene que ser ESTA venta; si cambió, se apartan sus lugares antes y, si no se puede, no se cobra.
        // El reintento de un cobro sin respuesta va tal cual: el servidor contesta con la orden de ese `clientSaleId`.
        val claveVenta = claveDeLaVenta().orEmpty()
        val revision =
            if (cobroSinConfirmar()) AlCobrar.COBRAR
            else ApartadoDeVenta.alCobrar(apartado.activo != null, ventaApartada, claveVenta, ventaCambio)
        when (revision) {
            AlCobrar.REAPARTAR -> {
                reapartar()
                errorCobro = ApartadoDeVenta.CAMBIO
                return
            }
            AlCobrar.BLOQUEAR -> {
                errorCobro = ApartadoDeVenta.SIN_APARTAR_TRAS_CAMBIO
                apartarLugares()
                return
            }
            AlCobrar.COBRAR -> Unit
        }
        // `expectedTotal` = lo que el cajero VIO: si el total real es mayor, el servidor no cobra y contesta 409 (ver `enviarCobro`).
        enviarCobro(venta, total, cambio, clientSaleId, firma, referenciaTarjeta.trim(), esperado = totalVisto ?: total)
    }

    /**
     * Manda el cobro al servidor. `esperado` es el total que el cajero tenía en pantalla; `clientSaleId` el de esta venta (el mismo en un
     * reintento o al confirmar un total nuevo: el servidor no cobra dos veces). Un 409 con uno de los tres códigos del contrato se lee
     * ANTES que cualquier otra clasificación de errores (`atenderConflictoDeCobro`).
     */
    private fun enviarCobro(
        venta: PosVenta,
        total: Double,
        cambio: CambioEfectivo?,
        clientSaleId: String,
        firma: String,
        referencia: String,
        esperado: Double,
    ) {
        val t = terminal ?: return
        val s = turno ?: return
        // Nunca `holdIds` de otra venta (al confirmar un total nuevo se reenvía la venta de entonces).
        val claveEnviada = ApartadoDeVenta.clave(s.sessionId, venta.eventId, venta.offerId, venta.cantidad, venta.asientos)
        val holdIds = ApartadoDeVenta.holdIds(apartado.activo, ventaApartada, claveEnviada)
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
                    total = total,
                    holdIds = holdIds,
                    expectedTotal = esperado,
                )
                totalCambiado = null
                intento = null
                firmaCobradaEnTerminal = null
                // Los lugares apartados los consumió la orden: no hay nada que liberar. Si no iban con ella, se devuelven.
                if (holdIds.isEmpty()) {
                    liberarLugares()
                } else {
                    apartarJob?.cancel()
                    apartado = EstadoApartado.Ninguno
                }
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
                    comprador = venta.comprador,
                )
                hojaCobro = false
                Retroalimentacion.cobroListo(contexto)
                cargarFunciones()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // El modal «El total cambió» (si estaba abierto) ya cumplió: lo que sigue lo decide esta respuesta.
                totalCambiado = null
                // 409 con uno de los tres códigos: no es una falla de red ni un rechazo cualquiera, y de él depende si hay dinero
                // cobrado sin boletos. Se lee antes que todo lo demás.
                val conflicto = (e as? ApiException)?.let { conflictoDeApi(it) }
                enviadaSinConfirmar = null
                if (conflicto != null) {
                    atenderConflictoDeCobro(conflicto, venta, esperado, cambio, clientSaleId, firma, referencia)
                    Retroalimentacion.fallo(contexto)
                    return@launch
                }
                val err = avisoDe(e, "No se pudo cobrar. Revisa la venta e inténtalo de nuevo.")
                if (err.sinSenal || e !is ApiException || e.code >= 500 || e.code == 408) enviadaSinConfirmar = firma
                // Una venta en efectivo que no pudo llegar se guarda con su `clientSaleId` y se envía sola: el servidor no la
                // cobra dos veces aunque la primera sí haya llegado (T5).
                if (err.sinSenal && VentaSinSenal.razonQueNoPuede(venta) == null) {
                    guardarSinSenal(venta, total, clientSaleId, cambio)
                    return@launch
                }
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
                    // Lugar exacto: otro aparato ganó uno de los asientos. No hay orden; se vuelve a elegir (el siguiente intento es otra venta).
                    TaquillaApartados.esOcupado(e) && venta.asientos.isNotEmpty() -> {
                        intento = null
                        volverAElegirLugar(LugarExacto.AVISO_GANADO_POR_OTRO)
                        null
                    }
                    // Los apartados mandados no son los lugares de la venta: no hubo orden; se apartan los suyos.
                    ApartadoDeVenta.noSonLosLugares(e) -> {
                        intento = null
                        olvidarApartado()
                        reapartar()
                        ApartadoDeVenta.CAMBIO
                    }
                    // Los lugares apartados vencieron o ya no existen: se vuelven a apartar y se cobra otra vez (T8).
                    TaquillaApartados.esApartadoVencido(e) -> {
                        olvidarApartado()
                        apartarLugares()
                        TaquillaApartados.VENCIDO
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

    // ───────────── Los tres 409 del cobro ─────────────

    private fun instantaneaDe(venta: PosVenta, esperado: Double, cambio: CambioEfectivo?): InstantaneaDeVenta {
        val tarjeta = when (venta.metodo) {
            MetodoPago.TARJETA -> esperado
            MetodoPago.MIXTO -> redondear2(maxOf(0.0, esperado - (venta.efectivoMixto ?: 0.0)))
            MetodoPago.EFECTIVO -> null
        }
        return InstantaneaDeVenta(forma = venta.metodo, totalEsperado = esperado, tarjeta = tarjeta, efectivoRecibido = cambio?.recibido)
    }

    /** Qué hace la taquilla con cada 409 (el contrato está en `TaquillaConflictos.kt`; la web y el iPhone dicen lo mismo). */
    private fun atenderConflictoDeCobro(
        conflicto: ConflictoDeCobro,
        venta: PosVenta,
        esperado: Double,
        cambio: CambioEfectivo?,
        clientSaleId: String,
        firma: String,
        referencia: String,
    ) {
        val instantanea = instantaneaDe(venta, esperado, cambio)
        when (val plan = planDeConflicto(conflicto, instantanea, isoDeMomento(System.currentTimeMillis()))) {
            // El total subió: se confirma con el cliente antes de cobrar. La venta y su `clientSaleId` quedan como están.
            is PlanDeConflicto.PreguntarTotal -> {
                errorCobro = null
                totalCambiado = TotalCambiadoPendiente(plan.conflicto, plan.hoja, venta, instantanea, cambio, clientSaleId, firma, referencia)
            }
            // El dinero entró y no hay boletos: se guarda la devolución ANTES de soltar la venta, y nada dice «vendido».
            is PlanDeConflicto.MostrarDevolucion -> {
                devolucionesPendientes = devoluciones.agregar(plan.devolucion)
                intento = null
                firmaCobradaEnTerminal = null
                despejarVentaTrasConflicto()
            }
            // El servidor todavía la está terminando: el intento NO se suelta (el siguiente «Cobrar» lleva la MISMA `clientSaleId` y
            // el servidor no cobra dos veces), los lugares siguen apartados y la terminal, si ya cobró, queda marcada como cobrada.
            is PlanDeConflicto.SigueEnProceso -> {
                enviadaSinConfirmar = firma
                if (plan.terminalYaCobro) firmaCobradaEnTerminal = firma
                errorCobro = plan.aviso
            }
            // La venta falló sin cobro del servidor: sigue armada y el siguiente «Cobrar» es una venta NUEVA (otra `clientSaleId`).
            is PlanDeConflicto.RearmarVenta -> {
                intento = null
                if (plan.terminalYaCobro) firmaCobradaEnTerminal = firma
                errorCobro = plan.aviso
                // Si no se pueden soltar ahora, no se retoman: eran de la venta que falló.
                apartado.activo?.let { apartado = EstadoApartado.Listo(it.copy(venta = "")) }
                liberarLugares()
            }
        }
    }

    /** La venta ya no existe (se devuelve el dinero o se canceló): se limpia todo sin pasar por el éxito. */
    private fun despejarVentaTrasConflicto() {
        hojaCobro = false
        errorCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        verificarJob?.cancel()
        mantenerJob?.cancel()
        claveVerificada = null
        momentoVerificadoMs = 0L
        verificando = false
        descartarLugares()
        lugar.cerrar()
        exito = null
        nuevaVenta()
    }

    /**
     * «Cobrar $B», «Ya cobré los $D» o «Ya recibí los $D»: se reenvía la MISMA venta (la misma `clientSaleId`) con el total nuevo. En
     * mixto la tarjeta queda igual y el efectivo sube; el efectivo recibido sube lo que haga falta. No se vuelve a pedir la terminal.
     */
    fun confirmarTotalNuevo() {
        val p = totalCambiado ?: return
        if (cobrando) return
        val r = reenvioTrasConfirmar(p.instantanea, p.conflicto)
        val debidoEnEfectivo = r.efectivoDebido
        val ventaNueva = if (p.venta.metodo == MetodoPago.MIXTO && debidoEnEfectivo != null) p.venta.copy(efectivoMixto = debidoEnEfectivo) else p.venta
        val cambioNuevo = r.efectivoRecibido?.let { recibido ->
            val debido = debidoEnEfectivo ?: r.totalEsperado
            CambioEfectivo(total = debido, recibido = recibido, cambio = redondear2(maxOf(0.0, recibido - debido)), falta = 0.0)
        }
        // El modal sigue abierto (con «cargando») hasta que el servidor conteste.
        enviarCobro(ventaNueva, r.totalEsperado, cambioNuevo, p.clientSaleId, p.firma, p.referencia, esperado = r.totalEsperado)
    }

    /**
     * «Cancelar» (efectivo): se cierra el aviso y la venta sigue armada, sin cobrar. «Cancelar y devolver $A» (la terminal ya cobró):
     * la devolución queda guardada, se limpia la venta y la pantalla «Devuelve $A al cliente» no se cierra hasta «Ya lo devolví».
     */
    fun cancelarTotalNuevo() {
        val p = totalCambiado ?: return
        if (cobrando) return
        totalCambiado = null
        val devolver = p.hoja.devolverAlCancelar
        if (devolver == null) {
            errorCobro = null
            // El total que se enseñaba quedó viejo: se vuelve a calcular.
            cotizar()
            return
        }
        val devolucion = devolucionDeCancelacion(
            monto = devolver,
            forma = p.venta.metodo,
            tarjeta = p.instantanea.tarjeta,
            moneda = p.conflicto.moneda,
            idLocal = "local-${UUID.randomUUID()}",
            ahoraIso = isoDeMomento(System.currentTimeMillis()),
        )
        devolucionesPendientes = devoluciones.agregar(devolucion)
        intento = null
        firmaCobradaEnTerminal = null
        despejarVentaTrasConflicto()
    }

    /** «Ya lo devolví»: esa devolución se quita; si hay otra, la pantalla sigue con la siguiente. */
    fun yaDevolvi(id: String) {
        devolucionesPendientes = devoluciones.resolver(id)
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
        descartarLugares()
        lugar.cerrar()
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
        avisoSinSoltar = null
        envio = null
        cantidad = 1
        asientos = emptyList()
        tipos = emptyMap()
        limpiarExtrasDeVenta()
        recortarCantidad()
        cotizar()
    }

    // ───────────── Ola 2: comprador, lugares apartados, boleto en la mano, anular y vender sin señal ─────────────

    // ── T2: comprador ──

    fun abrirComprador() {
        hojaComprador = true
    }

    fun cerrarComprador() {
        hojaComprador = false
    }

    fun guardarComprador(nuevo: PosComprador) {
        comprador = nuevo
        hojaComprador = false
    }

    // ── T8: lugares apartados ──

    /**
     * Aparta los lugares de la venta al abrir la hoja de cobro y, antes de que venzan, le pide al servidor alargar ESE
     * apartado (nunca lo suelta para volver a pedirlo). Sin señal no se aparta nada.
     */
    private fun apartarLugares() {
        val t = terminal
        val s = turno
        val f = funcionId
        val z = zonaId
        if (t == null || s == null || f == null || z == null) return
        if (!TaquillaApartados.aparta(t.id, s.sessionId, f, z)) return
        if ((cotizacion as? Cotizacion.Lista)?.estimado == true) return
        // Un cobro de esta venta sin respuesta pudo haber usado ya sus lugares: ni se sueltan ni se piden otros.
        if (cobroSinConfirmar()) return
        apartarJob?.cancel()
        // Lo que aún se tenga queda pendiente de soltar: nada se da por apartado sin que lo diga el servidor.
        apartado.activo?.let { porSoltar = porSoltar + it }
        apartado = EstadoApartado.Apartando
        val n = cantidad
        // Lugar exacto: se apartan ESOS asientos (y se vuelven a apartar los mismos al renovar), no «n» cualquiera de la zona.
        val ids = LugarExacto.ids(asientos)
        val venta = ApartadoDeVenta.clave(s.sessionId, f, z, n, ids)
        ventaApartada = venta
        apartarJob = viewModelScope.launch {
            if (!pedirApartado(t.id, s.sessionId, f, z, n, ids)) return@launch
            var sinIntentarHastaMs = 0L
            var renovable = true
            while (hojaCobro) {
                val ahora = System.currentTimeMillis()
                relojApartadoMs = ahora
                val a = apartado.activo ?: break
                if (renovable && !cobrando && !cobroSinConfirmar() && ahora >= sinIntentarHastaMs &&
                    TaquillaApartados.tocaRenovar(a, ahora, actividadDeCobroMs)
                ) {
                    sinIntentarHastaMs = ahora + TaquillaApartados.REINTENTO_RENOVAR_MS
                    val r = withContext(NonCancellable) {
                        filaDeApartado.enFila { ApartadoDeVenta.preguntar { api.renovarApartado(s.sessionId, a.holdIds) } }
                    }
                    // La venta cambió o la hoja se cerró mientras contestaba: lo nuevo ya lleva lo suyo.
                    if (apartado.activo != a) break
                    when (r) {
                        is EnServidor.Vivo -> apartado = EstadoApartado.Listo(r.apartado.copy(venta = a.venta))
                        // Se perdió de verdad (venció o se soltó): se piden de nuevo; aquí no hay nada que devolver.
                        EnServidor.Muerto -> {
                            apartado = EstadoApartado.Apartando
                            if (!pedirApartado(t.id, s.sessionId, f, z, n, ids)) break
                        }
                        // API anterior o tope: corre el reloj; si vence, «Cobrar» vuelve a apartar.
                        is EnServidor.Conservar -> renovable = r.volverAProbar
                    }
                }
                delay(1000)
            }
        }
    }

    /** Aparta. Devuelve false si no quedó apartado (otro aparato lo tomó, error o la hoja ya se cerró). */
    private suspend fun pedirApartado(
        terminalId: String,
        sessionId: String,
        eventId: String,
        offerId: String,
        n: Int,
        asientosIds: List<String> = emptyList(),
    ): Boolean {
        val venta = ventaApartada
        suspend fun devolverlo(viejo: PosApartado) {
            TaquillaApartados.devolver(viejo.holdIds, api::liberar)?.let {
                porSoltar = porSoltar + viejo
                avisoSinSoltar = it
            }
        }
        try {
            // Sin cancelar a medias: si la hoja se cierra o la venta cambia con la petición en el aire, esos lugares se devuelven
            // y no llegan al cobro siguiente.
            val a = filaDeApartado.enFila {
                // Primero se resuelve lo que quedó pendiente (respuesta perdida, hoja cerrada y reabierta): si es de esta venta
                // y sigue vivo se sigue con él; lo demás se vuelve a soltar.
                var sigue: PosApartado? = null
                val pendientes = porSoltar
                if (pendientes.isNotEmpty()) {
                    withContext(NonCancellable) {
                        val r = ApartadoDeVenta.retomar(pendientes, venta, System.currentTimeMillis()) {
                            api.estadoApartado(sessionId, it)
                        }
                        sigue = r.sigue
                        val quedan = ApartadoDeVenta.soltarPendientes(r.porSoltar, System.currentTimeMillis(), api::liberar) + r.enDuda
                        porSoltar = porSoltar - pendientes.toSet() + quedan
                        if (quedan.isNotEmpty()) avisoSinSoltar = TaquillaApartados.SE_LIBERA_SOLO
                    }
                }
                ApartadoDeVenta.pedirVigente(
                    { sigue ?: api.apartar(terminalId, sessionId, eventId, offerId, n, asientosIds).copy(venta = venta) },
                    ::devolverlo,
                )
            } ?: return false
            if (!hojaCobro) {
                withContext(NonCancellable) { filaDeApartado.enFila { devolverlo(a) } }
                apartado = EstadoApartado.Ninguno
                return false
            }
            ventaCambio = false
            apartado = EstadoApartado.Listo(a)
            relojApartadoMs = System.currentTimeMillis()
            return true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            // La falla de una petición que ya nadie espera no pisa lo que lleva la nueva.
            if (!currentCoroutineContext().isActive) return false
            avisoDe(e, TaquillaApartados.SIN_APARTAR)
            apartado = when {
                !TaquillaApartados.esOcupado(e) -> EstadoApartado.SinApartar(TaquillaApartados.SIN_APARTAR)
                // Puede estar chocando con los lugares propios que el servidor no confirmó haber soltado.
                porSoltar.isNotEmpty() -> EstadoApartado.Ocupado(ApartadoDeVenta.SIN_CONFIRMAR)
                else -> EstadoApartado.Ocupado(TaquillaApartados.textoOcupado(n, asientosIds.isNotEmpty()))
            }
            return false
        }
    }

    /** La venta armada, como se compara con lo apartado. Null sin turno o sin zona. */
    private fun claveDeLaVenta(): String? {
        val s = turno ?: return null
        val v = ventaActual() ?: return null
        return ApartadoDeVenta.clave(s.sessionId, v.eventId, v.offerId, v.cantidad, v.asientos)
    }

    private fun cobroSinConfirmar(): Boolean {
        val firma = enviadaSinConfirmar ?: return false
        return intento?.first == firma && ventaActual()?.firma() == firma
    }

    /** Lo apartado es de otra venta: se suelta (avisando si no se puede) y se apartan los lugares de la venta como está. */
    private fun reapartar() {
        ventaCambio = true
        apartarLugares()
    }

    /** Tras reconciliar con el servidor con el cobro abierto: si la venta ya no es la apartada, se vuelve a apartar. */
    private fun revisarApartado() {
        if (!hojaCobro || cobrando || apartado.activo == null) return
        val clave = claveDeLaVenta()
        when {
            clave == ventaApartada -> Unit
            // Sin zona no hay venta que apartar: se sueltan los lugares y no se cobra.
            clave == null -> {
                ventaCambio = true
                liberarLugares()
            }
            else -> reapartar()
        }
    }

    /** El servidor ya rechazó lo apartado: no se consulta ni se reutiliza; solo se intenta soltar. */
    private fun olvidarApartado() {
        apartado.activo?.let { porSoltar = porSoltar + it.copy(venta = "") }
        apartado = EstadoApartado.Ninguno
    }

    /** Devuelve los lugares de la venta que sigue armada; si no se puede, se dice y se quedan en ella. */
    private fun liberarLugares() {
        apartarJob?.cancel()
        val a = apartado.activo
        apartado = EstadoApartado.Ninguno
        if (a == null) return
        // Con un cobro sin respuesta la orden pudo haber usado ya esos lugares: no se sueltan; si no, vencen solos.
        if (cobroSinConfirmar()) return
        viewModelScope.launch {
            filaDeApartado.enFila {
                TaquillaApartados.devolver(a.holdIds, api::liberar)?.let {
                    porSoltar = porSoltar + a
                    avisoSinSoltar = it
                }
            }
        }
    }

    /** La venta ya no sigue (se anuló, se guardó sin señal o se perdió el turno): se devuelve o se dice que vencen solos. */
    private fun descartarLugares() {
        apartarJob?.cancel()
        val lotes = listOfNotNull(apartado.activo) + porSoltar
        apartado = EstadoApartado.Ninguno
        porSoltar = emptyList()
        if (lotes.isEmpty()) return
        viewModelScope.launch {
            filaDeApartado.enFila {
                val quedan = ApartadoDeVenta.soltarPendientes(lotes, System.currentTimeMillis(), api::liberar)
                if (quedan.isNotEmpty()) avisoSinSoltar = TaquillaApartados.SE_LIBERA_SOLO
            }
        }
    }

    /** Segundos que le quedan al apartado de la hoja, o null si no hay lugares apartados. */
    fun segundosDeApartado(): Int? = apartado.activo?.segundosRestantes(relojApartadoMs)

    // ── Lugar exacto ──

    /** Lee el plano de la función en segundo plano para saber, antes de ofrecerlo, si hay asientos numerados que elegir. */
    private fun precargarLugar() {
        val f = funcionActual() ?: return
        if (turno == null || sinConexion) return
        lugar.precargar(f.id, f.ofertas)
    }

    /** «Elegir lugar exacto» se ofrece con la caja abierta, con señal, sin un cobro en curso y si el plano trae asientos numerados. */
    fun puedeElegirLugar(): Boolean {
        if (turno == null || sinConexion || hojaCobro || cobrando || exito != null) return false
        if ((cotizacion as? Cotizacion.Lista)?.estimado == true) return false
        val z = zonaActual()
        if (z != null && z.agotada) return false
        return lugar.sePuedeOfrecer(funcionId)
    }

    /** Abre la página de elegir lugar con los asientos que la venta ya trae. */
    fun abrirLugar(aviso: String? = null) {
        val f = funcionActual() ?: return
        lugar.abrir(f.id, f.ofertas, zonaId, asientos, aviso)
    }

    fun cerrarLugar() {
        lugar.cerrar()
    }

    /**
     * «Usar N asientos»: la zona de los asientos pasa a ser la de la venta y la cantidad es la de asientos. El total lo cotiza el
     * servidor por cantidad, como siempre; los asientos se apartan al abrir el cobro.
     */
    fun usarLugares() {
        val lista = lugar.elegidos
        val zona = lugar.ofertaId ?: return
        if (lista.isEmpty()) return
        if (zona != zonaId) elegirZona(zona)
        asientos = LugarExacto.deLaZona(lista, zonaId)
        if (asientos.isEmpty()) return
        cantidad = asientos.size
        recortarTipos()
        lugar.cerrar()
        cotizar()
    }

    /** «Quitar»: la venta vuelve a ser por zona y cantidad, con la misma cantidad que traía. */
    fun quitarLugares() {
        if (asientos.isEmpty()) return
        asientos = emptyList()
        recortarCantidad()
        cotizar()
    }

    /**
     * Otro aparato se quedó con uno de los asientos (al apartar o al cobrar): se cierra el cobro, se devuelven los lugares que sí se
     * apartaron y se vuelve a la página de elegir con el aviso. La página revisa los lugares y suelta los que ya no están libres.
     */
    fun volverAElegirLugar(aviso: String? = LugarExacto.AVISO_GANADO_POR_OTRO) {
        hojaCobro = false
        errorCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        verificarJob?.cancel()
        mantenerJob?.cancel()
        claveVerificada = null
        momentoVerificadoMs = 0L
        verificando = false
        apartarJob?.cancel()
        val a = apartado.activo
        apartado = EstadoApartado.Ninguno
        val f = funcionActual() ?: return
        viewModelScope.launch {
            // Primero se devuelven los apartados propios: si no, el plano vería «apartado» en los asientos que aún son nuestros
            // y los quitaría de la venta. Si no se pueden devolver, la venta se queda como está.
            if (a != null) {
                val aviso = filaDeApartado.enFila { TaquillaApartados.devolver(a.holdIds, api::liberar) }
                if (aviso != null) {
                    porSoltar = porSoltar + a
                    avisoSinSoltar = aviso
                    return@launch
                }
            }
            lugar.abrir(f.id, f.ofertas, zonaId, asientos, aviso)
        }
    }

    // ── T5: vender sin señal ──

    /**
     * Total que se le dice al cliente sin señal: el de la cotización más reciente de esta zona o, si no hay, el precio de
     * lista. Null si esta venta no se puede hacer sin señal (cortesía, código, tarjeta, boletos con descuento).
     */
    private fun totalSinSenal(zona: String, n: Int): Cotizacion.Lista? {
        val venta = ventaActual() ?: return null
        if (VentaSinSenal.razonQueNoPuede(venta) != null) return null
        val oferta = funcionActual()?.ofertas?.firstOrNull { it.id == zona } ?: return null
        val e = VentaSinSenal.estimar(null, porBoletoUltimo[zona], oferta.precio, n)
        return Cotizacion.Lista(total = e.total, descuento = 0.0, estimado = true)
    }

    /** Guarda la venta en efectivo para enviarla cuando haya señal y le dice a la persona que ya puede entregar los boletos. */
    private fun guardarSinSenal(venta: PosVenta, total: Double, clientSaleId: String, cambio: CambioEfectivo?) {
        val t = terminal ?: return
        val s = turno ?: return
        // `expectedTotal` = el total guardado (el que el cajero vio y cobró): si el servidor pide más al enviarla, queda «por revisar».
        // Solo lo apartado para ESTA venta (o nada): al enviarla el servidor suelta eso y no lo de la venta que siga.
        val susApartados = ApartadoDeVenta.holdIds(
            apartado.activo,
            ventaApartada,
            ApartadoDeVenta.clave(s.sessionId, venta.eventId, venta.offerId, venta.cantidad, venta.asientos),
        )
        val datos = cuerpoDeCobro(t.id, s.sessionId, userId, venta, clientSaleId, cambio?.recibido, cambio?.cambio, total, susApartados, total)
            .getJSONObject("checkoutData")
        val zona = zonaActual()
        val estimado = (cotizacion as? Cotizacion.Lista)?.estimado ?: true
        cola.agregar(
            VentaEnCola(
                clientSaleId = clientSaleId,
                terminalId = t.id,
                sessionId = s.sessionId,
                checkoutData = datos.toString(),
                total = total,
                estimado = estimado,
                boletos = venta.cantidad,
                resumen = "${venta.cantidad} × ${zona?.nombre.orEmpty()}".trim(),
                creadaMs = System.currentTimeMillis(),
                recibido = cambio?.recibido,
                cambio = cambio?.cambio,
            ),
        )
        refrescarCola()
        intento = null
        errorCobro = null
        hojaCobro = false
        verificarJob?.cancel()
        mantenerJob?.cancel()
        descartarLugares()
        exito = ExitoVenta(
            cobro = PosCobro(
                orderId = "",
                folio = "",
                total = total,
                boletos = venta.cantidad,
                metodo = "CASH",
                recibido = cambio?.recibido,
                cambio = cambio?.cambio,
            ),
            metodo = MetodoPago.EFECTIVO,
            recibido = cambio?.recibido,
            cambio = cambio?.cambio,
            aviso = null,
            sinEnviar = true,
            comprador = venta.comprador,
        )
        Retroalimentacion.cobroListo(contexto)
        enviarPendientes()
    }

    private fun refrescarCola() {
        val todas = cola.todas()
        pendientes = todas.count { !it.porRevisar }
        ventasPorRevisar = todas.filter { it.porRevisar }
    }

    /**
     * Manda al servidor las ventas guardadas sin señal, de una en una (así se sabe cuál aceptó). Se repite cada 15 s mientras
     * siga sin señal. Seguro de repetir: el servidor no registra dos veces el mismo `clientSaleId`. Solo envía las que siguen EN
     * CAMINO: una que el servidor rechazó está «por revisar» y solo la mueve el cajero (nunca se reintenta sola).
     */
    fun enviarPendientes() {
        if (enviarJob?.isActive == true) return
        if (!cola.hayQueEnviar()) return
        enviarJob = viewModelScope.launch {
            colaSinSesion = false
            var conSenal = enviarPasada()
            // Sigue mientras haya algo sin enviar que no pudo salir, o ventas «en proceso» esperando su turno (15 s, 30 s, 1, 2 y 5 min).
            while (!colaSinSesion && ((!conSenal && cola.enCamino().isNotEmpty()) || cola.enProceso().isNotEmpty())) {
                delay(esperaDeLaCola(System.currentTimeMillis()))
                conSenal = enviarPasada()
            }
            refrescarCola()
        }
    }

    /** La sesión venció a media cola: se deja de reintentar hasta que el cajero vuelva a entrar (la venta sigue guardada). */
    private var colaSinSesion = false

    /** Cuánto esperar antes de la siguiente pasada: 15 s si hay algo sin enviar, o lo que falte para el turno de la venta «en proceso» más próxima. */
    private fun esperaDeLaCola(ahoraMs: Long): Long {
        val enProceso = cola.enProceso().mapNotNull { it.seguimiento?.proximoMs }.minOrNull()
            ?.let { (it - ahoraMs).coerceIn(1_000L, SeguimientoDeVenta.ESPERAS_MS.last()) }
        return if (cola.enCamino().isNotEmpty()) minOf(15_000L, enProceso ?: 15_000L) else enProceso ?: 15_000L
    }

    /**
     * Una pasada por la cola. Devuelve false si se cortó por falta de señal, por un error del servidor o porque el servidor sigue
     * con una venta (hay que reintentar). Una venta se quita SOLO si el servidor la subió de verdad; si la rechazó queda «por revisar».
     */
    private suspend fun enviarPasada(): Boolean {
        // Lo que espera señal y las «en proceso» a las que ya les toca; las «por revisar» con acción nunca salen solas.
        val porEnviar = cola.paraEnviar(System.currentTimeMillis())
        if (porEnviar.isEmpty()) return true
        var enviadas = 0
        var primera = true
        var siguenEnProceso = false
        for (v in porEnviar) {
            enviandoPendientes = true
            try {
                if (primera) {
                    api.habilitarSinSenal(v.terminalId)
                    primera = false
                }
                // Una «en proceso»: cuentan los 5 s entre envíos y su espera aunque la red falle (nunca dos envíos seguidos).
                if (v.enProceso) cola.anotarEnvio(v.clientSaleId, System.currentTimeMillis())
                val r = api.enviarVentaGuardada(v.terminalId, v)
                when (val destino = destinoDeEnvio(r, v.clientSaleId, System.currentTimeMillis())) {
                    DestinoDeEnvio.Subida -> {
                        cola.quitar(v.clientSaleId)
                        enviadas++
                    }
                    // No llegó al servidor: se queda sin marcar y se reintenta con la misma clave.
                    DestinoDeEnvio.ErrorTecnico -> {
                        cola.marcarIntento(v.clientSaleId)
                        siguenEnProceso = true
                    }
                    // El servidor todavía la está terminando: «en proceso», con la misma clave y su próximo turno.
                    is DestinoDeEnvio.EnProceso -> cola.marcarEnProceso(v.clientSaleId, destino.revision, System.currentTimeMillis())
                    is DestinoDeEnvio.PorRevisar -> cola.marcarPorRevisar(v.clientSaleId, destino.revision)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "El servidor no aceptó la venta.")
                val api = e as? ApiException
                val fallo = destinoDeFallaDeEnvio(e, System.currentTimeMillis())
                when {
                    // Consta que no llegó (sin conexión, portal): se reintenta con la misma clave cuando haya señal.
                    fallo == DestinoDeEnvio.ErrorTecnico -> {
                        cola.marcarIntento(v.clientSaleId)
                        enviandoPendientes = false
                        refrescarCola()
                        return false
                    }
                    // 5xx, tiempo agotado, corte a medio envío: no se sabe si llegó → «en proceso» sin confirmar, misma clave.
                    fallo is DestinoDeEnvio.EnProceso -> {
                        cola.marcarEnProceso(v.clientSaleId, fallo.revision, System.currentTimeMillis())
                        enviandoPendientes = false
                        refrescarCola()
                        return false
                    }
                    err.tipo == TipoErrorPersonal.SESION_VENCIDA -> {
                        // La venta sigue guardada: al volver a entrar se envía.
                        colaSinSesion = true
                        enviandoPendientes = false
                        refrescarCola()
                        return true
                    }
                    // Cualquier otro rechazo del servidor: «por revisar» con su motivo (o «en proceso» si dice `ORDER_PENDING`).
                    else -> anotarRechazoHttp(v.clientSaleId, api?.body, err.mensaje)
                }
            } finally {
                enviandoPendientes = false
                refrescarCola()
            }
        }
        if (enviadas > 0) {
            // Lo vendido sin señal ya cuenta en el servidor: el inventario y el corte se ponen al día.
            if (turno != null) {
                cargarFunciones()
                cargarResumen()
            }
        }
        return !siguenEnProceso
    }

    /**
     * «Ya devolví» / «Ya la resolví»: el cajero resolvió esa venta con el cliente (la pantalla ya le preguntó). Es lo único, junto
     * con un reenvío que sí sube, que saca una venta «por revisar» de la cola.
     */
    fun resolverPorRevisar(clientSaleId: String) {
        val v = cola.porRevisar().firstOrNull { it.clientSaleId == clientSaleId } ?: return
        // Una venta «en proceso» puede completarse en el servidor: no se da por resuelta a mano (sale sola cuando el servidor la sube).
        if (v.enProceso) return
        cola.quitar(v.clientSaleId)
        if (errorPorRevisar?.first == clientSaleId) errorPorRevisar = null
        refrescarCola()
    }

    /**
     * «Confirmar $B y enviar»: el cajero confirmó el total nuevo con el cliente. Se reenvía la MISMA venta (misma `clientSaleId`) con
     * `expectedTotal` = el total nuevo y el efectivo recibido recalculado. Se quita de la cola solo si de verdad sube; si no, sigue
     * ahí con el motivo nuevo (o con un aviso para reintentar si no hubo señal).
     */
    fun confirmarYEnviarPorRevisar(clientSaleId: String) {
        if (reenviandoPorRevisar != null) return
        val v = cola.porRevisar().firstOrNull { it.clientSaleId == clientSaleId } ?: return
        val conflicto = v.revisionEfectiva()?.conflicto() as? ConflictoDeCobro.TotalCambiado ?: return
        val nueva = v.conTotalConfirmado(conflicto)
        reenviandoPorRevisar = clientSaleId
        errorPorRevisar = null
        viewModelScope.launch {
            try {
                api.habilitarSinSenal(v.terminalId)
                val r = api.enviarVentaGuardada(v.terminalId, nueva)
                when (val destino = destinoDeEnvio(r, clientSaleId, System.currentTimeMillis())) {
                    DestinoDeEnvio.Subida -> {
                        cola.quitar(clientSaleId)
                        if (turno != null) {
                            cargarFunciones()
                            cargarResumen()
                        }
                    }
                    DestinoDeEnvio.ErrorTecnico -> {
                        errorPorRevisar = clientSaleId to "No llegó al servidor. La venta sigue guardada: inténtalo otra vez."
                    }
                    // Sigue «en proceso» con el total ya confirmado: los reintentos llevan el total nuevo y la misma clave.
                    is DestinoDeEnvio.EnProceso ->
                        cola.marcarEnProceso(clientSaleId, destino.revision, System.currentTimeMillis(), reemplazo = nueva)
                    is DestinoDeEnvio.PorRevisar -> cola.marcarPorRevisar(clientSaleId, destino.revision)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "No se pudo enviar la venta. Inténtalo de nuevo.")
                val api = e as? ApiException
                val fallo = destinoDeFallaDeEnvio(e, System.currentTimeMillis())
                when {
                    fallo == DestinoDeEnvio.ErrorTecnico -> {
                        errorPorRevisar = clientSaleId to "Sin señal. La venta sigue guardada: inténtalo otra vez cuando haya señal."
                    }
                    // Ya con el total confirmado, no se sabe si llegó: «en proceso» con el total nuevo y la misma clave.
                    fallo is DestinoDeEnvio.EnProceso ->
                        cola.marcarEnProceso(clientSaleId, fallo.revision, System.currentTimeMillis(), reemplazo = nueva)
                    err.tipo == TipoErrorPersonal.SESION_VENCIDA -> {
                        errorPorRevisar = clientSaleId to err.mensaje
                    }
                    else -> anotarRechazoHttp(clientSaleId, api?.body, err.mensaje, reemplazo = nueva)
                }
            } finally {
                reenviandoPorRevisar = null
                refrescarCola()
            }
        }
    }

    /** Un 4xx definitivo del envío: «por revisar» con su motivo, o «en proceso» si el cuerpo dice `ORDER_PENDING`. */
    private fun anotarRechazoHttp(clientSaleId: String, cuerpo: String?, mensaje: String, reemplazo: VentaEnCola? = null) {
        val ahora = System.currentTimeMillis()
        when (val d = destinoDeRechazoHttp(cuerpo, mensaje, ahora)) {
            is DestinoDeEnvio.EnProceso -> cola.marcarEnProceso(clientSaleId, d.revision, ahora, reemplazo)
            is DestinoDeEnvio.PorRevisar -> cola.marcarPorRevisar(clientSaleId, d.revision, ahora)
            else -> cola.marcarIntento(clientSaleId)
        }
    }

    /**
     * «Reintentar ahora» de una venta «en proceso»: se reenvía la MISMA venta (misma `clientSaleId`, el servidor no cobra dos veces)
     * sin esperar su turno, pero con 5 s entre envíos (un doble toque no manda dos). NUNCA la quita de la cola salvo que el servidor la
     * suba: si sigue en proceso, se queda con su próximo turno; si no llegó, se queda igual.
     */
    fun reintentarAhora(clientSaleId: String) {
        if (reenviandoPorRevisar != null) return
        val ahora = System.currentTimeMillis()
        val v = cola.todas().firstOrNull { it.clientSaleId == clientSaleId && it.enProceso } ?: return
        if (!puedeEnviarse(v, ahora, manual = true)) {
            errorPorRevisar = clientSaleId to "Se acaba de enviar. Espera unos segundos y vuelve a intentarlo."
            return
        }
        reenviandoPorRevisar = clientSaleId
        errorPorRevisar = null
        cola.anotarEnvio(clientSaleId, ahora)
        viewModelScope.launch {
            try {
                api.habilitarSinSenal(v.terminalId)
                val r = api.enviarVentaGuardada(v.terminalId, v)
                when (val destino = destinoDeEnvio(r, clientSaleId, System.currentTimeMillis())) {
                    DestinoDeEnvio.Subida -> {
                        cola.quitar(clientSaleId)
                        if (turno != null) {
                            cargarFunciones()
                            cargarResumen()
                        }
                    }
                    DestinoDeEnvio.ErrorTecnico -> {
                        errorPorRevisar = clientSaleId to "No llegó al servidor. Sigue en espera: se vuelve a enviar sola."
                    }
                    is DestinoDeEnvio.EnProceso -> cola.marcarEnProceso(clientSaleId, destino.revision, System.currentTimeMillis())
                    is DestinoDeEnvio.PorRevisar -> cola.marcarPorRevisar(clientSaleId, destino.revision)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                val err = avisoDe(e, "No se pudo enviar la venta. Se vuelve a enviar sola.")
                val api = e as? ApiException
                val fallo = destinoDeFallaDeEnvio(e, System.currentTimeMillis())
                when {
                    fallo is DestinoDeEnvio.EnProceso -> {
                        cola.marcarEnProceso(clientSaleId, fallo.revision, System.currentTimeMillis())
                        errorPorRevisar = clientSaleId to err.mensaje
                    }
                    fallo == DestinoDeEnvio.ErrorTecnico || api == null || err.tipo == TipoErrorPersonal.SESION_VENCIDA ->
                        errorPorRevisar = clientSaleId to err.mensaje
                    else -> anotarRechazoHttp(clientSaleId, api.body, err.mensaje)
                }
            } finally {
                reenviandoPorRevisar = null
                refrescarCola()
                enviarPendientes()
            }
        }
    }

    /** La pantalla avisa si el teléfono tiene conexión. Al volver, se envía lo guardado y se recalcula un total estimado. */
    fun fijarConexion(enLinea: Boolean) {
        val volvio = sinConexion && enLinea
        sinConexion = !enLinea
        if (volvio) alVolverLaSenal()
    }

    /** ¿Se puede cobrar esta venta ahora aunque no haya señal? (efectivo con un total ya calculado, sin descuentos). */
    fun puedeVenderSinSenal(): Boolean {
        val venta = ventaActual() ?: return false
        return cotizacion is Cotizacion.Lista && VentaSinSenal.razonQueNoPuede(venta) == null
    }

    /** La señal volvió: se intenta enviar lo guardado sin esperar los 15 s y un total estimado se pide otra vez al servidor. */
    fun alVolverLaSenal() {
        enviarPendientes()
        if ((cotizacion as? Cotizacion.Lista)?.estimado == true && !hojaCobro && exito == null) cotizar()
    }

    // ── T1 / T4: boleto en la mano ──

    /** Abre la hoja para mandar los boletos de la orden por WhatsApp o correo; carga el recibo con sus códigos. */
    fun pedirEnvio(orderId: String, folio: String, para: PosComprador, enlace: String? = null) {
        val t = terminal ?: return
        if (orderId.isBlank()) return
        envio = EnvioDeBoletos(orderId, folio, para, CargaPersonal.Cargando, enlaceValido(enlace))
        errorCorreoEnvio = null
        viewModelScope.launch {
            var enlaceDeLaCompra = enlaceValido(enlace)
            val resultado: CargaPersonal<PosRecibo> = try {
                val recibo = api.recibo(orderId, t.id)
                enlaceDeLaCompra = enlaceDeLaCompra ?: recibo.enlace
                // El cobro ya trajo su enlace; si no (reenvío desde Entregar o repetición), se pide uno nuevo, pero solo si la orden
                // tiene el correo real del cliente: sin él el enlace no se manda y no se rota un token para nada.
                if (enlaceDeLaCompra == null && enlaceParaMensaje("https://x", para.correo) != null) {
                    enlaceDeLaCompra = api.enlaceDeOrden(orderId)
                }
                CargaPersonal.Listo(recibo)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                CargaPersonal.Falla(avisoDe(e, "No pudimos cargar los boletos. Inténtalo de nuevo."))
            }
            envio = envio?.takeIf { it.orderId == orderId }?.copy(recibo = resultado, enlace = enlaceDeLaCompra)
        }
    }

    fun reintentarEnvio() {
        val e = envio ?: return
        pedirEnvio(e.orderId, e.folio, e.comprador, e.enlace)
    }

    fun cerrarEnvio() {
        envio = null
        errorCorreoEnvio = null
    }

    /**
     * Sin correo real en la venta no va el enlace (el código de 6 dígitos del QR llega a ese correo): pone el correo en la venta
     * (`PATCH taquilla/orders/:id/buyer`) y pide el enlace (`share-link`). Con el correo ya puesto y sin enlace solo lo vuelve a pedir.
     * Cada paso falla aparte y con su propio aviso: guardar el correo no se pierde si el enlace tarda.
     */
    fun guardarCorreoDelEnvio(correo: String) {
        val e = envio ?: return
        if (guardandoCorreoEnvio) return
        val limpio = correo.trim()
        val faltaCorreo = !tieneCorreoReal(e.comprador.correo)
        if (faltaCorreo && !correoValido(limpio)) {
            errorCorreoEnvio = "Revisa el correo: falta algo."
            return
        }
        val orderId = e.orderId
        guardandoCorreoEnvio = true
        errorCorreoEnvio = null
        viewModelScope.launch {
            try {
                var comprador = e.comprador
                if (faltaCorreo) {
                    val guardado = api.guardarComprador(orderId, limpio)
                    comprador = comprador.copy(correo = guardado.correo ?: limpio.lowercase())
                    // Lo que se ve en pantalla sigue a la venta: el éxito, «Últimas ventas» y la hoja misma.
                    ponerCorreoEnLaVenta(orderId, comprador.correo)
                    envio = envio?.takeIf { it.orderId == orderId }?.copy(comprador = comprador)
                }
                val enlace = api.enlaceDeOrden(orderId)
                envio = envio?.takeIf { it.orderId == orderId }?.copy(comprador = comprador, enlace = enlace)
                if (enlace == null) {
                    errorCorreoEnvio = "Guardamos el correo, pero no pudimos crear el enlace. Inténtalo de nuevo."
                } else {
                    ponerEnlaceEnElExito(orderId, comprador, enlace)
                }
            } catch (c: CancellationException) {
                throw c
            } catch (t: Throwable) {
                errorCorreoEnvio = avisoDe(t, "No pudimos guardar el correo. Inténtalo de nuevo.").mensaje
            } finally {
                guardandoCorreoEnvio = false
            }
        }
    }

    /** La persona está corrigiendo el correo: el aviso de la vez pasada ya no aplica. */
    fun olvidarErrorCorreoEnvio() {
        if (errorCorreoEnvio != null) errorCorreoEnvio = null
    }

    /** El correo ya está en la venta: «Últimas ventas» lo enseña sin esperar a recargar el corte. */
    private fun ponerCorreoEnLaVenta(orderId: String, correo: String) {
        val r = (resumen as? CargaPersonal.Listo)?.datos ?: return
        resumen = CargaPersonal.Listo(
            r.copy(recientes = r.recientes.map { if (it.orderId == orderId) it.copy(correo = correo) else it }),
        )
    }

    /** Si la hoja se abrió desde el éxito de la venta, el éxito recuerda el correo y el enlace (al reabrirla ya están). */
    private fun ponerEnlaceEnElExito(orderId: String, comprador: PosComprador, enlace: String) {
        val x = exito?.takeIf { it.cobro.orderId == orderId } ?: return
        exito = x.copy(comprador = x.comprador.copy(correo = comprador.correo), cobro = x.cobro.copy(enlace = enlace))
    }

    // ── T3: anular con el PIN del gerente ──

    /** Una venta de «Últimas ventas»: se abre para elegir reenviar o anular. */
    fun elegirVenta(v: PosVentaReciente?) {
        ventaElegida = v
    }

    fun pedirAnulacion(orderId: String, folio: String, total: Double, efectivo: Boolean) {
        errorAnular = null
        anulacion = AnulacionPendiente(orderId, folio, total, efectivo)
    }

    fun cancelarAnulacion() {
        if (anulando) return
        anulacion = null
        errorAnular = null
    }

    fun confirmarAnulacion(motivo: String, pin: String) {
        val a = anulacion ?: return
        if (anulando || !puedeAnular(pin)) return
        anulando = true
        errorAnular = null
        viewModelScope.launch {
            try {
                val estado = api.anular(a.orderId, turno?.sessionId, motivo, pin)
                avisoAnulado = avisoDeAnulacion(estado, a.total, a.efectivo)
                anulacion = null
                ventaElegida = null
                if (exito?.cobro?.orderId == a.orderId) {
                    // La venta que se acaba de cobrar se anuló: se vuelve a una venta nueva.
                    exito = null
                    nuevaVenta()
                }
                Retroalimentacion.cobroListo(contexto)
                cargarResumen()
                cargarFunciones()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                // El PIN malo o bloqueado llega como 403 con su texto en español: se enseña tal cual.
                errorAnular = if (e.code == 403 && e.message.contains("PIN", ignoreCase = true)) e.message
                else avisoDe(e, "No se pudo anular la venta. Inténtalo de nuevo.").mensaje
                Retroalimentacion.fallo(contexto)
            } catch (e: Throwable) {
                errorAnular = avisoDe(e, "No se pudo anular la venta. Inténtalo de nuevo.").mensaje
                Retroalimentacion.fallo(contexto)
            } finally {
                anulando = false
            }
        }
    }

    fun descartarAvisoAnulado() {
        avisoAnulado = null
    }

    // ───────────── Cambio de boletos ─────────────

    /** Abre «Cambiar boletos» para una venta del corte. La función se busca entre las cargadas para ofrecer sus zonas. */
    fun pedirCambio(v: PosVentaReciente, efectivo: Boolean) {
        errorCambio = null
        estimadoDeCambio = EstimadoDeCambio.Nada
        val funcion = (funciones as? CargaPersonal.Listo)?.datos?.let { funcionDeLaVenta(it, v.funcion) }
        cambio = CambioPendiente(v.orderId, v.folio, v.total, v.boletos, v.funcion, funcion?.id, efectivo)
    }

    fun cancelarCambio() {
        if (cambiando) return
        estimadoCambioJob?.cancel()
        cambio = null
        errorCambio = null
        estimadoDeCambio = EstimadoDeCambio.Nada
    }

    /**
     * Cuánto costaría la venta nueva con la zona y la cantidad elegidas, para decir de antemano si el cliente pone o recibe
     * dinero (es una cotización: el cobro exacto lo fija el servidor al hacer el cambio). Con «la misma zona» no se estima.
     */
    fun estimarCambio(ofertaId: String?, cantidad: Int) {
        estimadoCambioJob?.cancel()
        val c = cambio ?: return
        val evento = c.funcionId
        if (ofertaId == null || evento == null || cantidad < 1) {
            estimadoDeCambio = EstimadoDeCambio.Nada
            return
        }
        estimadoDeCambio = EstimadoDeCambio.Calculando
        estimadoCambioJob = viewModelScope.launch {
            delay(200)
            try {
                val q = api.cotizar(evento, ofertaId, cantidad, emptyMap(), "", MetodoPago.EFECTIVO)
                val nuevo = redondear2(q.total)
                estimadoDeCambio = EstimadoDeCambio.Listo(nuevo, redondear2(nuevo - c.total))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                estimadoDeCambio = EstimadoDeCambio.Falla
            }
        }
    }

    fun confirmarCambio(ofertaId: String?, cantidad: Int, pin: String) {
        val c = cambio ?: return
        if (cambiando || !puedeCambiar(pin, cantidad)) return
        val sesion = turno?.sessionId
        val caja = terminal?.id
        if (sesion == null || caja == null) {
            errorCambio = "Abre tu turno para hacer el cambio."
            return
        }
        cambiando = true
        errorCambio = null
        viewModelScope.launch {
            try {
                val r = api.cambiar(c.orderId, sesion, caja, ofertaId, cantidad, pin)
                cambio = null
                ventaElegida = null
                estimadoDeCambio = EstimadoDeCambio.Nada
                if (exito?.cobro?.orderId == c.orderId) {
                    // La venta que se acaba de cobrar ya no vale: se vuelve a una venta nueva.
                    exito = null
                    nuevaVenta()
                }
                cambioHecho = r
                Retroalimentacion.cobroListo(contexto)
                cargarResumen()
                cargarFunciones()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                errorCambio = mensajeDeFallaDeCambio(e.code, e.message)
                    ?: avisoDe(e, "No se pudo hacer el cambio. Inténtalo de nuevo.").mensaje
                Retroalimentacion.fallo(contexto)
            } catch (e: Throwable) {
                val err = avisoDe(e, "No se pudo hacer el cambio. Inténtalo de nuevo.")
                // Sin respuesta no se sabe si el servidor lo hizo: se manda a revisar antes de repetir (cada intento es una venta nueva).
                errorCambio = if (err.sinSenal) {
                    "Se perdió la señal y no sabemos si el cambio quedó hecho. Revisa «Últimas ventas» en el Corte antes de repetirlo."
                } else {
                    err.mensaje
                }
                Retroalimentacion.fallo(contexto)
                cargarResumen()
            } finally {
                cambiando = false
            }
        }
    }

    fun cerrarCambioHecho() {
        cambioHecho = null
    }

    /** «Enviar boletos nuevos»: la hoja de enviar con la orden que emitió el cambio. */
    fun enviarBoletosDelCambio() {
        val r = cambioHecho ?: return
        cambioHecho = null
        pedirEnvio(r.orderId, r.folioNuevo, PosComprador(), r.enlace)
    }

    // ───────────── Entregar ─────────────

    /** Al abrir Entregar: sin nada escrito, lo que falta por entregar de las próximas funciones. */
    fun alAbrirEntregar() {
        if (consulta.isBlank()) cargarPorEntregar()
    }

    /** El texto del buscador cambió; al borrarlo todo se vuelve a lo que falta por entregar. */
    fun escribirConsulta(texto: String) {
        consulta = texto
        if (texto.isBlank() && !verPorEntregar) cargarPorEntregar()
    }

    /**
     * `willcall/lookup` con la consulta vacía. Si ya había una lista se queda a la vista mientras se actualiza. Un servidor
     * anterior responde 400: se recuerda y Entregar sigue con el buscador de hoy, sin enseñar un error.
     */
    fun cargarPorEntregar() {
        if (porEntregarDisponible == false) {
            if (verPorEntregar) {
                verPorEntregar = false
                ordenes = null
            }
            return
        }
        buscarJob?.cancel()
        val teniaLista = verPorEntregar && ordenes is CargaPersonal.Listo
        if (!teniaLista) ordenes = CargaPersonal.Cargando
        verPorEntregar = true
        buscarJob = viewModelScope.launch {
            try {
                val lista = api.ordenesPorEntregar(organizationId)
                porEntregarDisponible = true
                // Si escribió algo mientras llegaba, no se pisa su búsqueda.
                if (consulta.isBlank()) ordenes = CargaPersonal.Listo(lista)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (PorEntregar.servidorSinLista(e)) {
                    porEntregarDisponible = false
                    verPorEntregar = false
                    if (consulta.isBlank()) ordenes = null
                } else if (consulta.isBlank() && !teniaLista) {
                    ordenes = CargaPersonal.Falla(avisoDe(e, PorEntregar.FALLO))
                }
            }
        }
    }

    fun buscarOrdenes() {
        val q = consulta.trim()
        if (q.length < 2) return
        buscarJob?.cancel()
        verPorEntregar = false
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

    /** T9: lo que leyó la cámara se busca como si se hubiera escrito. */
    fun buscarPorLectura(lectura: String) {
        val q = codigoParaBuscar(lectura)
        if (q.length < 2) return
        consulta = q
        // Una lectura es de una orden concreta: se busca en todas las funciones, no solo en la del turno.
        soloFuncionDelTurno = false
        buscarOrdenes()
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
        // Con ventas sin enviar o por revisar el efectivo del corte no cuadra con el servidor: primero se envían o se resuelven (T5).
        if (pendientes > 0 || porRevisar > 0) return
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
    /** T5: la venta se cobró sin señal y espera para enviarse (aún no hay orden en el servidor: ni folio ni recibo). */
    val sinEnviar: Boolean = false,
    /** T2: el comprador que se capturó en el cobro (para mandarle sus boletos sin volver a teclear). */
    val comprador: PosComprador = PosComprador(),
)

/** T1/T4: los boletos de una orden y el recibo con sus códigos (cargando, listo o con falla). */
data class EnvioDeBoletos(
    val orderId: String,
    val folio: String,
    val comprador: PosComprador,
    val recibo: CargaPersonal<PosRecibo>,
    /** Enlace de la compra (`shareUrl`) para el mensaje; null si no hay o si la orden no tiene el correo del cliente. */
    val enlace: String? = null,
)

/** T3: la venta que se va a anular. `efectivo` dice si hay que devolver billetes. */
data class AnulacionPendiente(val orderId: String, val folio: String, val total: Double, val efectivo: Boolean)

/** La venta del turno que se quiere cambiar. `funcionId` es el evento de la caja que coincide con la venta (null si no se encontró). */
data class CambioPendiente(
    val orderId: String,
    val folio: String,
    val total: Double,
    val boletos: Int,
    val funcion: String,
    val funcionId: String?,
    /** La venta se cobró en efectivo pleno: si no, lo que haya que devolver lo resuelve el gerente (tarjeta, mixto). */
    val efectivo: Boolean = true,
)

/** Lo que costaría la venta nueva y qué diferencia habría con la anterior (una cotización, no el cobro). */
sealed interface EstimadoDeCambio {
    data object Nada : EstimadoDeCambio
    data object Calculando : EstimadoDeCambio
    data object Falla : EstimadoDeCambio
    data class Listo(val totalNuevo: Double, val diferencia: Double) : EstimadoDeCambio
}

/** Lo que se le dice a la persona cuando el servidor le devolvió un turno que ya estaba abierto. */
/** `fondoPedido` es lo que tecleó la persona al abrir; si el turno ya tenía otro fondo, hay que decirle que el suyo no se aplicó. */
data class RetomadoInfo(val inicio: String?, val fondo: Double, val fondoPedido: Double = fondo)

data class CortesiaAutorizada(val motivo: String, val pin: String)

enum class TipoAutorizacion { CORTESIA, CODIGO }
