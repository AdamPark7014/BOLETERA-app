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
import org.json.JSONArray
import org.json.JSONObject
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
        /** `methodTotals` y `methodSavings` del servidor, tal cual; vacíos cuando todas las formas cuestan igual. */
        val porForma: Map<String, Double> = emptyMap(),
        val ahorros: Map<String, Double> = emptyMap(),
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

/** Cada cuánto se reintenta una venta anotada que no se pudo registrar. */
internal const val REINTENTO_ANOTADAS_MS = 30_000L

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
    /** El cobro llevaba `totalEnsayado`: al confirmar el total nuevo también se manda. */
    val ensayado: Boolean = false,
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

    val rol: String? get() = session.userRole()

    /** Los boletos en papel, por el Wi-Fi del recinto. */
    val impresion = ImpresionEstado(
        viewModelScope,
        ImpresionApi(apiClient),
        ImpresoraRed.enWifi(contexto),
        recordada = local::impresora,
        recordar = local::guardarImpresora,
        alVencerSesion = ::alSinSesion,
    )

    /** Pasa a true cuando el servidor dice 401: la raíz cierra la sesión. */
    var sesionVencida by mutableStateOf(false)
        private set

    /** Una pantalla que lleva sus propias llamadas (Cajas) recibió el 401 definitivo. */
    fun alSinSesion() {
        sesionVencida = true
    }

    /** La raíz ya cerró la sesión: al volver a entrar con este mismo ViewModel no se sale otra vez. */
    fun sesionAtendida() {
        sesionVencida = false
    }

    /** Este ViewModel sigue vivo al cambiar de cuenta: solo envía mientras la sesión es la de su cajero. */
    private fun sesionPropia() = session.userId().orEmpty() == userId

    /** La cuenta cambió a media tarea: lo que falte lo manda quien cobró. */
    private class SesionAjena : Exception()

    /** Al volver a la taquilla (otra vez la misma cuenta): lo cobrado sin registrar se sigue enviando. */
    fun alVolver() {
        // Otra cuenta pudo dejar o resolver un cobro o una devolución en este teléfono: manda lo guardado.
        refrescarDevoluciones()
        val antes = cobroAbierto
        refrescarCobros()
        val ahora = cobroAbierto
        if (antes == null && ahora != null) {
            cobroRecuperado = true
            referenciaTarjeta = ahora.referencia.orEmpty()
            errorRegistro = null
        }
        if (ahora == null) cobroRecuperado = false
        reanudarCobros()
    }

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

    /** La petición del total lleva más de [TotalConfirmado.TARDA_MS]: se dice y se ofrece «Reintentar». */
    var totalTarda by mutableStateOf(false)
        private set

    // De estas tres sale `totalConfirmado`, que enciende el botón de cobrar: tienen que ser estado de Compose. Si no, cuando
    // dos formas de pago cuestan lo mismo la cotización no cambia y la pantalla se queda en «Total sin calcular».

    /** Forma de pago («CASH», «CARD» o «MIXED») de la cotización que está en pantalla. */
    private var familiaCotizada by mutableStateOf<String?>(null)
    /** Clave de la venta cuyo total ya confirmó el servidor al abrir la hoja de cobro. */
    private var claveVerificada by mutableStateOf<String?>(null)
    /** Cuándo (ms) confirmó el servidor la cifra de la venta: vale [VIGENCIA_DEL_TOTAL_MS]. */
    private var momentoVerificadoMs by mutableLongStateOf(0L)
    /** Reloj de la hoja de cobro: avanza cada segundo para que una confirmación vencida deje de enseñarse. */
    private var relojMs by mutableLongStateOf(System.currentTimeMillis())
    private var mantenerJob: Job? = null
    private var verificarJob: Job? = null

    /** Cada confirmación lleva su número: una cancelada que termina tarde no apaga el «Calculando…» de la que sigue. */
    private var serieVerificar = 0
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

    private var cotizarJob: Job? = null

    /** `clientSaleId` del cobro en curso: el mismo mientras la venta no cambie, para no cobrar doble. */
    private var intento by mutableStateOf<Pair<String, String>?>(null)

    /** Cobros mandados que nadie contestó: el servidor los aclara antes de cobrar otro. */
    private val sinRespuesta = VentasSinRespuesta(AlmacenPrefsDeAnteriores(contexto, userId))

    // ── Los tres 409 del cobro (21-12-2026): total cambiado, por devolver y venta fallida ──

    private val devoluciones = DevolucionesPendientes(AlmacenPrefsDeDevoluciones(contexto), organizationId)

    /**
     * Devoluciones que el cajero debe hacer, de la más vieja a la más nueva. Se leen del teléfono al crear el ViewModel: sobreviven a
     * cerrar o a que maten la app. Mientras haya una, la pantalla «Devuelve $X al cliente» cubre toda la taquilla.
     */
    var devolucionesPendientes by mutableStateOf(devoluciones.porHacer())
        private set

    /** Todas, también las devueltas y las del gerente: salen en el Corte. */
    var devolucionesDelCorte by mutableStateOf(devoluciones.leer())
        private set

    private fun refrescarDevoluciones() {
        devolucionesPendientes = devoluciones.porHacer()
        devolucionesDelCorte = devoluciones.leer()
    }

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
    /** La venta (con sus apartados) cuyo total en pantalla salió del ensayo: solo entonces el cobro lleva `totalEnsayado`. */
    private var claveEnsayada: String? = null
    /** Las butacas que el servidor dijo haber apartado, por apartado. Vacía = admisión general. */
    private val butacasDeApartado = HashMap<String, List<String>>()
    /** Firma de la venta cuyo cobro salió y no tuvo respuesta: sus lugares pudieron quedar ya en la orden. */
    private var enviadaSinConfirmar by mutableStateOf<String?>(null)
    /** Del último ensayo del mixto: lo que el servidor deja en efectivo y si las partes mandadas suman su total. */
    private var cashDueEnsayado by mutableStateOf<Double?>(null)
    private var partesCuadran = true
    /** «Confirmar total»: se aparta, se ensaya y se asegura el apartado. La terminal todavía no se toca. */
    var abriendoTerminal by mutableStateOf(false)
        private set

    // ── Cobro con terminal en dos pasos (se guarda en el teléfono) ──

    private val cobros = CobrosEnTerminal(AlmacenPrefsDeCobros(contexto), organizationId.orEmpty())

    /** «Cobra en la terminal» sin contestar o «Ya cobré» sin registrar: la caja no hace otra cosa. Sobrevive a cerrar la app. */
    var cobroAbierto by mutableStateOf(cobros.abierto())
        private set
    /** El cobro abierto se leyó al arrancar (la app se había cerrado): se pregunta «¿Se aprobó el cobro?». */
    var cobroRecuperado by mutableStateOf(false)
        private set
    /** Anotadas para el gerente: la caja quedó libre y se registran solas. */
    var cobrosAnotados by mutableStateOf(cobros.anotados())
        private set
    var registrando by mutableStateOf(false)
        private set
    var errorRegistro by mutableStateOf<String?>(null)
        private set
    /** Aviso del paso «Confirmar total» (título y detalle): el total cambió, no pasó o el efectivo lo cubre. */
    var avisoDeCobro by mutableStateOf<Pair<String, String>?>(null)
        private set
    /** La recién anotada: se enseña «Pendiente de registrar» hasta «Siguiente venta». */
    var anotadoAhora by mutableStateOf<CobroEnTerminal?>(null)
        private set
    /** Lo último que pasó con una anotada (se registró o quedó por devolver). */
    var avisoDeAnotado by mutableStateOf<String?>(null)
        private set
    private var anotadosJob: Job? = null
    private var enviandoAnotada = false
    /** Las ventas del turno según el servidor (`GET taquilla/ventas`). */
    var ventasDelServidor by mutableStateOf<List<VentaDeCaja>>(emptyList())
        private set
    /** Mandando una devolución al servidor, y por qué no se pudo. */
    /** Devoluciones para las que el servidor pidió PIN (403). */
    private var pinExigido by mutableStateOf(emptySet<String>())
    /** Devoluciones para las que el servidor exigió decir cómo se devuelve. */
    private var delCajonExigido by mutableStateOf(emptySet<String>())
    /** El servidor no tiene la ruta: no se reintentan solas en esta sesión. */
    private val sinRuta = mutableSetOf<String>()

    var devolviendo by mutableStateOf(false)
        private set
    var errorDevolver by mutableStateOf<String?>(null)
        private set
    /** Los apartados que ha tenido ESTA hoja: al volver a apartar solo, el plazo sigue contando desde el primero. */
    private var apartadosDeLaHoja = emptyList<String>()
    /** Sube al abrir o cerrar la hoja: una revisión que venía de la anterior ya no abre la terminal. */
    private var serieDeHoja = 0
    private var ventaApartada by mutableStateOf("")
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
        // Un cobro con terminal a medias (la app se cerró o se apagó): se vuelve a preguntar o se termina de registrar.
        cobroAbierto?.let {
            cobroRecuperado = true
            referenciaTarjeta = it.referencia.orEmpty()
            if (turno == null) avisoSinTurno = CobroConTerminal.ABRE_TURNO
        }
        reanudarCobros()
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
                var t = local.terminal(org) ?: api.abrirTerminal(org).also { local.guardarTerminal(org, it) }
                terminal = t
                val abierto = try {
                    api.abrirTurno(t.id, userId, fondo)
                } catch (e: ApiException) {
                    if (!esTerminalDesconocida(e.code, e.errorCode, e.message)) throw e
                    // El servidor ya no conoce la caja guardada: se pide otra, una sola vez.
                    local.borrarTerminal(org)
                    t = api.abrirTerminal(org).also { local.guardarTerminal(org, it) }
                    terminal = t
                    api.abrirTurno(t.id, userId, fondo)
                }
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
                reanudarCobros()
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
        if (zonaId == id || ventaBloqueada()) return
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
        avisoDeCobro = null
    }

    fun cambiarCantidad(delta: Int) {
        if (ventaBloqueada()) return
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
        if (ventaBloqueada()) return
        val actual = tipos[tipo.id] ?: 0
        // `maximoParaTipo` ya descuenta lo que llevan los otros tipos y el máximo por compra.
        val nuevo = if (delta > 0) minOf(actual + delta, maximoParaTipo(cantidad, tipo, tipos)) else maxOf(0, actual + delta)
        if (nuevo == actual) return
        tipos = (tipos + (tipo.id to nuevo)).filterValues { it > 0 }
        cotizar()
    }

    fun elegirMetodo(m: MetodoPago) {
        if (metodo == m || ventaBloqueada()) return
        metodo = m
        if (m != MetodoPago.MIXTO) efectivoMixtoTexto = ""
        avisoDeCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        errorCobro = null
        // La forma de pago es parte de la cotización: efectivo, mixto y tarjeta pueden costar distinto.
        if (hojaCobro) {
            // Lo que se estaba confirmando era de la otra forma de pago: no se espera (son hasta 15 s) ni cuenta.
            soltarVerificacion()
            if (exigeTotalConfirmado(m, cortesia != null) || familiaDeCotizacion(m) != familiaCotizada) verificarTotal()
        } else if (familiaDeCotizacion(m) != familiaCotizada) {
            cotizar()
        }
    }

    fun cambiarEfectivoMixto(texto: String) {
        if (ventaBloqueada()) return
        efectivoMixtoTexto = texto
        avisoDeCobro = null
    }

    // ───────────── Cobro con terminal en dos pasos ─────────────

    /** Nada de la venta se toca mientras se confirma el total, con la terminal abierta o con un cobro sin respuesta. */
    fun ventaBloqueada(): Boolean =
        totalCambiado != null || cobroAbierto != null || abriendoTerminal || (hojaCobro && cobroSinConfirmar())

    /**
     * «Confirmar total» (tarjeta y mixto): aparta los lugares de esta venta, la ensaya y asegura el apartado; la terminal
     * todavía no se toca. Solo si todo cuadra, la venta se guarda en el teléfono y se enseña «Cobra en la terminal».
     */
    fun abrirTerminal() {
        if (abriendoTerminal || cobrando || totalCambiado != null || cobroAbierto != null || devolucionesPendientes.isNotEmpty()) return
        val venta = ventaActual() ?: return
        if (!exigeTotalConfirmado(venta.metodo, venta.cortesia)) return
        if (CobroConTerminal.sinRed(venta.metodo, venta.cortesia, sinConexion)) {
            errorCobro = CobroConTerminal.SIN_CONEXION
            return
        }
        val visto = totalVenta() ?: return
        faltaParaCobrar()?.let {
            errorCobro = it
            return
        }
        errorCobro = null
        avisoDeCobro = null
        abriendoTerminal = true
        val hoja = serieDeHoja
        fun sigue() = hojaCobro && hoja == serieDeHoja
        viewModelScope.launch {
            var cubreElEfectivo: Double? = null
            try {
                // Un total estimado sin señal no sirve para la terminal: se pide al servidor antes de apartar.
                if ((cotizacion as? Cotizacion.Lista)?.estimado == true) {
                    cotizar()
                    cotizarJob?.join()
                }
                if (apartado.activo == null && apartado != EstadoApartado.Apartando) apartarLugares()
                while (sigue() && apartado == EstadoApartado.Apartando) delay(50)
                verificarJob?.join()
                val desde = System.currentTimeMillis()
                verificarTotal(forzar = true)
                verificarJob?.join()
                // Sin confirmación nueva (sin señal, sin lugares, rechazada) ya se dijo por qué.
                if (!sigue() || momentoVerificadoMs < desde || claveVerificada != claveActual()) {
                    if (sigue() && errorVerificacion == null && apartado !is EstadoApartado.Ocupado) {
                        errorCobro = CobroConTerminal.SIN_LUGARES
                    }
                    return@launch
                }
                val ahora = totalVenta() ?: return@launch
                val actual = ventaActual() ?: return@launch
                val tarjeta = CobroConTerminal.parteDeTarjeta(actual.metodo, ahora, cashDueEnsayado, actual.efectivoMixto)
                if (tarjeta == null) {
                    // Sin la parte en efectivo confirmada no hay cifra para la terminal: se confirma otra vez.
                    claveVerificada = null
                    errorCobro = CobroConTerminal.SIN_PARTE_DE_TARJETA
                    return@launch
                }
                if (actual.metodo == MetodoPago.MIXTO && tarjeta <= 0.004) {
                    cubreElEfectivo = ahora
                    return@launch
                }
                if (Math.abs(ahora - visto) > 0.009) {
                    avisoDeCobro = TotalConfirmado.tituloDeCambio(ahora) to
                        TotalConfirmado.detalleDeCambio(visto, tarjeta.takeIf { actual.metodo == MetodoPago.MIXTO })
                    return@launch
                }
                if (actual.firma() != venta.firma()) return@launch
                if (!partesCuadran) {
                    errorCobro = CobroConTerminal.NO_CUADRA
                    return@launch
                }
                val lugares = lugaresParaEnsayo()
                val puede = CobroConTerminal.puedeAbrirTerminal(
                    sinConexion = CobroConTerminal.sinRed(actual.metodo, actual.cortesia, sinConexion),
                    lugares = lugares,
                    boletos = actual.cantidad,
                    claveEnsayada = claveEnsayada,
                    claveActual = claveActual(),
                    confirmadoMs = momentoVerificadoMs,
                    ahoraMs = System.currentTimeMillis(),
                    tarjeta = tarjeta,
                )
                if (!puede) {
                    errorCobro = CobroConTerminal.SIN_LUGARES
                    return@launch
                }
                congelarVenta(actual, ahora, tarjeta, lugares)
            } finally {
                abriendoTerminal = false
                cubreElEfectivo?.let {
                    elegirMetodo(MetodoPago.EFECTIVO)
                    avisoDeCobro = CobroConTerminal.CUBRE_EL_EFECTIVO to "El total es ${dinero(it)}: cóbralo en efectivo."
                }
            }
        }
    }

    /** Guarda la venta ANTES de enseñar «Cobra en la terminal»; si no queda en disco, no se enseña. */
    private fun congelarVenta(venta: PosVenta, total: Double, tarjeta: Double, lugares: List<String>) {
        val t = terminal ?: return
        val s = turno ?: return
        val cot = cotizacion as? Cotizacion.Lista ?: return
        val firma = venta.firma()
        val clientSaleId = intento?.takeIf { it.first == firma }?.second
            ?: UUID.randomUUID().toString().also { intento = firma to it }
        val mixta = venta.metodo == MetodoPago.MIXTO
        val efectivo = if (mixta) redondear2(total - tarjeta) else 0.0
        // En mixto se registran las partes que dijo el servidor.
        val cuerpo = cuerpoDeCobro(
            t.id, s.sessionId, userId, if (mixta) venta.copy(efectivoMixto = efectivo) else venta, clientSaleId,
            recibido = efectivo.takeIf { mixta }, cambio = 0.0.takeIf { mixta }, total = total, holdIds = lugares,
            expectedTotal = total, totalEnsayado = total,
        )
        // También en venta por cantidad se congelan las butacas que apartó el servidor: nunca se registra con otras.
        val butacas = butacasDeApartado[llaveDeApartado(lugares)]
        if (venta.asientos.isEmpty() && !butacas.isNullOrEmpty() && butacas.size == venta.cantidad) {
            cuerpo.getJSONObject("checkoutData").put("seatIds", JSONArray(butacas))
        }
        val nuevo = CobroEnTerminal(
            clientSaleId = clientSaleId,
            organizationId = organizationId.orEmpty(),
            terminalId = t.id,
            sessionId = s.sessionId,
            cuerpo = cuerpo.toString(),
            forma = venta.metodo,
            total = total,
            tarjeta = tarjeta,
            efectivo = efectivo,
            moneda = "MXN",
            resumen = resumenDeLaVenta(venta, cot),
            creadaIso = isoDeMomento(System.currentTimeMillis()),
            cajeroId = userId,
        )
        if (!cobros.guardar(nuevo)) {
            errorCobro = CobroConTerminal.NO_SE_PUDO_GUARDAR
            return
        }
        referenciaTarjeta = ""
        errorRegistro = null
        cobroRecuperado = false
        cobroAbierto = nuevo
    }

    private fun resumenDeLaVenta(venta: PosVenta, cot: Cotizacion.Lista): ResumenDeCobro {
        val f = funcionActual()
        val zona = zonaActual()?.nombre.orEmpty()
        val butacas = asientos.map { it.descripcion }
        val porFila = asientos.groupBy { it.palco to it.fila }.map { (_, grupo) ->
            val primero = grupo.first()
            val numeros = grupo.map { it.numero }
            val juntos = if (numeros.size < 2) numeros.joinToString() else numeros.dropLast(1).joinToString(", ") + " y " + numeros.last()
            listOfNotNull(
                primero.palco.takeIf { it > 0 }?.let { "Palco $it" },
                primero.fila.takeIf { it.isNotBlank() }?.let { "Fila $it" },
                juntos,
            ).joinToString(" · ")
        }
        val cuantos = if (venta.cantidad == 1) "1 boleto" else "${venta.cantidad} boletos"
        return ResumenDeCobro(
            funcion = listOfNotNull(f?.let(::detalleDeFuncion), f?.titulo).filter { it.isNotBlank() }.joinToString(" · "),
            lugares = listOf(zona, porFila.joinToString("; ").ifEmpty { cuantos }).filter { it.isNotBlank() }.joinToString(" · "),
            zona = zona,
            asientos = butacas,
            boletos = venta.cantidad,
            subtotal = cot.subtotal,
            cargos = cot.cargos,
            impuestos = cot.impuestos,
            descuento = cot.descuento,
            venceIso = apartado.activo?.let { isoDeMomento(it.venceMs) },
        )
    }

    /** Lo que iría a la terminal con este total (en mixto, con las partes que dijo el servidor). */
    fun parteEnTarjeta(total: Double): Double? =
        CobroConTerminal.parteDeTarjeta(metodo, total, cashDueEnsayado, efectivoDeMixto(total, efectivoMixtoTexto))

    /** «Ya cobré»: se anota en el teléfono ANTES de enviar nada. */
    fun yaCobre() {
        val c = cobroAbierto ?: return
        if (registrando) return
        // Otra cuenta pudo anotarla o resolverla en este teléfono: manda lo guardado.
        if (cobros.guardado(c.clientSaleId)?.paso != c.paso) return refrescarCobros()
        val cobrado = c.copy(
            paso = PasoDeCobro.COBRADA,
            referencia = referenciaTarjeta.trim().ifEmpty { c.referencia.orEmpty() }.ifEmpty { null },
        )
        if (!cobros.guardar(cobrado)) {
            errorRegistro = CobroConTerminal.NO_SE_GUARDO_COBRADO
            return
        }
        cobroAbierto = cobrado
        cobroRecuperado = false
        registrar(cobrado)
    }

    fun reintentarRegistro() {
        cobroAbierto?.takeIf { it.paso == PasoDeCobro.COBRADA }?.let(::registrar)
    }

    /** «No pasó», ya confirmado: la terminal no cobró. Solo antes de «Ya cobré». */
    fun noPaso() {
        val c = cobroAbierto ?: return
        if (c.paso != PasoDeCobro.EN_TERMINAL || registrando) return
        // Si otra cuenta ya la anotó o la resolvió, «No pasó» no borra nada.
        if (cobros.guardado(c.clientSaleId)?.paso != PasoDeCobro.EN_TERMINAL) return refrescarCobros()
        if (!cobros.quitar(c.clientSaleId)) {
            errorRegistro = CobroConTerminal.NO_SE_PUDO_QUITAR
            return
        }
        // En la recuperada la hoja se cierra: sus lugares se sueltan ahora.
        val recuperada = cobroRecuperado
        cobroRecuperado = false
        referenciaTarjeta = ""
        errorRegistro = null
        refrescarCobros()
        if (hojaCobro && !recuperada) {
            // Antes de volver a usar la terminal se confirma otra vez.
            claveVerificada = null
            avisoDeCobro = CobroConTerminal.NO_PASO_TITULO to CobroConTerminal.NO_PASO_DETALLE
        } else {
            val ids = c.apartados()
            if (ids.isNotEmpty()) viewModelScope.launch {
                filaDeApartado.enFila { TaquillaApartados.devolver(ids, api::liberar)?.let { avisoSinSoltar = it } }
            }
        }
    }

    private fun refrescarCobros() {
        val antes = cobroAbierto?.clientSaleId
        cobroAbierto = cobros.abierto()
        cobrosAnotados = cobros.anotados()
        // Había otra venta congelada detrás de la que se resolvió: se pregunta por ella, como al abrir la app.
        val otra = cobroAbierto
        if (antes != null && otra != null && otra.clientSaleId != antes) {
            cobroRecuperado = true
            referenciaTarjeta = otra.referencia.orEmpty()
            errorRegistro = null
        }
    }

    private fun llaveDeApartado(holdIds: List<String>) = holdIds.sorted().joinToString(",")

    private fun recordarButacas(a: PosApartado) {
        a.butacas?.let { butacasDeApartado[llaveDeApartado(a.holdIds)] = it }
    }

    /**
     * Registra un cobro ya hecho en la terminal, con la misma `clientSaleId` las veces que haga falta. Si ya no se puede
     * registrar, lo dice el servidor.
     */
    private fun registrar(c: CobroEnTerminal) {
        if (registrando || !sesionPropia()) return
        // Con la cuenta de otro, el servidor la mandaría a devolver: espera a quien la cobró.
        if (!esDeEsteCajero(c)) {
            errorRegistro = CobroConTerminal.DE_OTRO_CAJERO
            return
        }
        if (sinConexion) {
            errorRegistro = CobroConTerminal.SIN_SENAL
            registrarAnotados(REINTENTO_ANOTADAS_MS)
            return
        }
        registrando = true
        errorRegistro = null
        // Mientras no haya respuesta, los apartados de esta venta no se sueltan ni se piden otros (pudieron quedar en la orden).
        ventaActual()?.firma()?.takeIf { hojaCobro && intento?.first == it }?.let { enviadaSinConfirmar = it }
        viewModelScope.launch {
            try {
                enviarRegistro(c)
            } finally {
                registrando = false
                // Otra venta cobrada estaba detrás: se intenta registrar también.
                cobroAbierto?.takeIf { it.paso == PasoDeCobro.COBRADA && it.clientSaleId != c.clientSaleId }?.let(::registrar)
            }
        }
    }

    /** Primero «anotar» (el servidor queda sabiendo del cobro) y después el checkout, con la misma clave. */
    private suspend fun enviarRegistro(c: CobroEnTerminal) {
        try {
            val anotada = anotarEnServidor(c)
            val r = api.registrar(anotada.cuerpoParaRegistrar())
            // Un 200 con la orden sin terminar o cancelada no es una venta hecha (ni boletos ni «cobrado»).
            when (salidaDeCobro(r.estado)) {
                SalidaDeCobro.COMPLETA -> registrado(anotada, r)
                SalidaDeCobro.EN_PROCESO -> noSeRegistro(anotada, ApiException(409, AVISO_EN_PROCESO_EN_LINEA))
                SalidaDeCobro.NO_SALIO ->
                    if (r.estado?.trim()?.uppercase() in CobroConTerminal.ORDEN_SIN_VENTA) {
                        pasarADevoluciones(anotada, devolucionDe(anotada, "La orden se canceló."))
                    } else {
                        // Reembolsada en el panel: la venta existió y el dinero ya se devolvió. Nadie lo devuelve otra vez.
                        cerrarSinDevolver(anotada, CobroConTerminal.CON_REEMBOLSO)
                    }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            // «Anulada» puede ser «sin cobro»: antes de pedirle dinero a nadie se mira la fila del servidor.
            if (CobroConTerminal.codigoFinal(e) == CobroConTerminal.CODIGO_ANULADA) {
                when (anuladaSinCobro(c)) {
                    true -> return cerrarSinDevolver(c, CobroConTerminal.SIN_COBRO)
                    null -> {
                        registrarAnotados(REINTENTO_ANOTADAS_MS)
                        if (c.paso != PasoDeCobro.ANOTADA) errorRegistro = CobroConTerminal.SIN_REVISAR_ANULADA
                        return
                    }
                    false -> Unit
                }
            }
            noSeRegistro(c, e)
        }
    }

    /** null = no se pudo leer. */
    private suspend fun anuladaSinCobro(c: CobroEnTerminal): Boolean? = try {
        api.ventasDelTurno(c.sessionId).firstOrNull { it.clientSaleId == c.clientSaleId }?.sinCobro
    } catch (e: CancellationException) {
        throw e
    } catch (e: Throwable) {
        if (rutaInexistente(e)) false else null
    }

    private suspend fun anotarEnServidor(c: CobroEnTerminal): CobroEnTerminal {
        if (c.enServidor) return c
        try {
            api.anotarVenta(c.clientSaleId, CobroConTerminal.cuerpoAnotar(c))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            // Sin red o con el servidor caído no se sigue: se reintenta en el mismo orden. Con un estado final, tampoco. Un
            // servidor anterior, o uno que rechaza solo la anotación, registra con el checkout.
            if (CobroConTerminal.codigoFinal(e) != null || CobroConTerminal.esPasajero(e)) throw e
            return c
        }
        // Solo si la venta sigue guardada.
        cobros.guardado(c.clientSaleId)?.let {
            cobros.guardar(it.copy(enServidor = true))
            refrescarCobros()
        }
        return c.copy(enServidor = true)
    }

    private fun registrado(c: CobroEnTerminal, cobro: PosCobro) {
        cobros.quitar(c.clientSaleId)
        refrescarCobros()
        if (intento?.second == c.clientSaleId) enviadaSinConfirmar = null
        val mixta = c.forma == MetodoPago.MIXTO
        val referencia = c.referencia?.takeIf { it.isNotBlank() }
        if (referencia != null) local.guardarReferencia(cobro.orderId, referencia)
        if (mixta) local.guardarMixto(cobro.orderId, c.efectivo, redondear2(cobro.total - c.efectivo))
        if (c.paso == PasoDeCobro.ANOTADA) {
            avisarDeAnotado(CobroConTerminal.seRegistro(cobro.folio))
            if (anotadoAhora?.clientSaleId == c.clientSaleId) anotadoAhora = null
            cargarFunciones()
            return
        }
        val cierre = cierreDeVenta(
            metodo = c.forma,
            cortesia = false,
            totalCotizado = c.total,
            totalFinal = cobro.total,
            recibido = c.efectivo.takeIf { mixta },
            efectivoMixto = c.efectivo.takeIf { mixta },
            cambioServidor = cobro.cambio?.takeIf { mixta },
            cashDue = cobro.cashDue?.takeIf { mixta },
        )
        val datos = JSONObject(c.cuerpo).getJSONObject("checkoutData")
        intento = null
        cerrarSinSoltar()
        exito = ExitoVenta(
            cobro = cobro.copy(total = cierre.totalFinal),
            metodo = c.forma,
            recibido = cierre.entregado,
            cambio = cierre.cambio,
            aviso = cierre.aviso,
            efectivoMixto = if (mixta) cierre.debidoEnEfectivo ?: c.efectivo else null,
            referencia = referencia,
            incidente = cierre.aviso != null,
            comprador = PosComprador(datos.optString("buyerName"), datos.optString("buyerEmail"), datos.optString("buyerPhone")),
        )
        Retroalimentacion.cobroListo(contexto)
        cargarFunciones()
    }

    /**
     * El registro no salió. Con un estado final del servidor queda por devolver (o ya devuelta); con cualquier otra cosa se
     * vuelve a enviar con la misma clave.
     */
    private fun noSeRegistro(c: CobroEnTerminal, e: Throwable) {
        val err = avisoDe(e, "No se pudo registrar la venta.")
        val codigo = CobroConTerminal.codigoFinal(e)
        val rechazo = e as? ApiException
        if (codigo == null || rechazo == null) {
            registrarAnotados(REINTENTO_ANOTADAS_MS)
            if (c.paso == PasoDeCobro.ANOTADA) return
            errorRegistro = if (err.sinSenal) CobroConTerminal.SIN_SENAL else err.mensaje
            return
        }
        if (codigo == CobroConTerminal.CODIGO_DEVUELTA) {
            yaEstabaDevuelta(c)
            return
        }
        val porQue = listOfNotNull(c.motivo?.let { "Sin referencia: ${it.trimEnd('.')}." }, rechazo.message).joinToString(" ")
        val delServidor = conflictoDeApi(rechazo) as? ConflictoDeCobro.PorDevolver
        val devolucion = if (delServidor != null) {
            devolucionDeConflicto(delServidor, c.forma, c.tarjeta, isoDeMomento(System.currentTimeMillis())).copy(
                referencia = c.referencia, clientSaleId = c.clientSaleId, terminalId = c.terminalId,
                sessionId = c.sessionId, motivo = porQue, cajeroId = c.cajeroId.ifBlank { userId },
            )
        } else {
            devolucionDe(c, porQue)
        }
        pasarADevoluciones(c, devolucion)
        if (TurnoDeCaja.esSinTurnoActivo(rechazo.code, rechazo.message)) perderTurno(TurnoDeCaja.SIN_TURNO_TARJETA)
    }

    /** El servidor dice que esa venta ya se devolvió: ni se registra ni se devuelve otra vez. */
    private fun yaEstabaDevuelta(c: CobroEnTerminal) = cerrarSinDevolver(c, CobroConTerminal.YA_DEVUELTA)

    /** El cobro se resolvió sin nada que devolver: se quita y se dice por qué. */
    private fun cerrarSinDevolver(c: CobroEnTerminal, aviso: String) {
        cobros.quitar(c.clientSaleId)
        refrescarCobros()
        if (intento?.second == c.clientSaleId) enviadaSinConfirmar = null
        avisarDeAnotado(aviso)
        if (anotadoAhora?.clientSaleId == c.clientSaleId) anotadoAhora = null
        errorRegistro = null
        if (c.paso != PasoDeCobro.ANOTADA) {
            intento = null
            despejarVentaTrasConflicto()
        }
    }

    /** Cada registro dice sus boletos: un aviso nuevo se suma, no borra el anterior. */
    private fun avisarDeAnotado(texto: String) {
        if (!sesionPropia()) return
        avisoDeAnotado = listOfNotNull(avisoDeAnotado, texto).distinct().joinToString("\n")
    }

    private fun devolucionDe(c: CobroEnTerminal, motivo: String?): DevolucionPendiente = cobradoSinBoleto(
        InstantaneaDeVenta(c.forma, c.total, c.tarjeta, c.efectivo.takeIf { c.forma == MetodoPago.MIXTO }),
        c.moneda, c.referencia.orEmpty(), c.clientSaleId, c.terminalId, c.sessionId, isoDeMomento(System.currentTimeMillis()),
    ).copy(motivo = motivo, cajeroId = c.cajeroId.ifBlank { userId })

    /** Primero la devolución (en disco) y después se quita el cobro: nunca se queda sin ninguno de los dos. */
    private fun pasarADevoluciones(c: CobroEnTerminal, devolucion: DevolucionPendiente) {
        val anotada = c.paso == PasoDeCobro.ANOTADA
        val caso = devolucion.copy(funcion = c.resumen.funcion.ifBlank { null }, lugares = c.resumen.lugares.ifBlank { null })
        if (!devoluciones.agregarConfirmado(caso)) {
            errorRegistro = CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
            return
        }
        cobros.quitar(c.clientSaleId)
        if (!anotada) errorRegistro = null
        refrescarDevoluciones()
        refrescarCobros()
        if (intento?.second == c.clientSaleId) enviadaSinConfirmar = null
        Retroalimentacion.fallo(contexto)
        if (anotada) {
            avisarDeAnotado(CobroConTerminal.ANOTADA_POR_DEVOLVER)
            if (anotadoAhora?.clientSaleId == c.clientSaleId) anotadoAhora = null
        } else {
            intento = null
            despejarVentaTrasConflicto()
        }
    }

    /** Cierra la hoja sin devolver los lugares: van en la venta que se registra (o se registró). */
    private fun cerrarSinSoltar() {
        hojaCobro = false
        errorCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        avisoDeCobro = null
        verificarJob?.cancel()
        mantenerJob?.cancel()
        claveVerificada = null
        momentoVerificadoMs = 0L
        verificando = false
        serieDeHoja++
        apartarJob?.cancel()
        apartado = EstadoApartado.Ninguno
        lugar.cerrar()
    }

    /** «Anotar para el gerente y seguir»: solo sin red o si el registro falló después de «Ya cobré». */
    val sePuedeAnotar: Boolean
        get() = cobroAbierto?.paso == PasoDeCobro.COBRADA && !registrando && (sinConexion || errorRegistro != null)

    /** Con referencia o motivo. La caja queda libre y la venta se registra sola. Devuelve por qué no se pudo; null = anotada. */
    fun anotarParaElGerente(referencia: String, motivo: String): String? {
        val c = cobroAbierto ?: return null
        if (!sePuedeAnotar) return null
        val ref = referencia.trim().ifEmpty { c.referencia.orEmpty() }
        val porque = motivo.trim()
        if (ref.isEmpty() && porque.isEmpty()) return CobroConTerminal.FALTA_DATO
        val nueva = c.copy(paso = PasoDeCobro.ANOTADA, referencia = ref.ifEmpty { null }, motivo = porque.ifEmpty { null })
        // Con un dato nuevo se vuelve a anotar: el servidor completa lo que tenía vacío.
        val anotada = if (nueva.referencia != c.referencia || nueva.motivo != c.motivo) nueva.copy(enServidor = false) else nueva
        if (!cobros.guardar(anotada)) return CobroConTerminal.NO_SE_PUDO_ANOTAR
        refrescarCobros()
        errorRegistro = null
        cobroRecuperado = false
        intento = null
        cerrarSinSoltar()
        nuevaVenta()
        anotadoAhora = anotada
        registrarAnotados(REINTENTO_ANOTADAS_MS)
        return null
    }

    fun siguienteVentaTrasAnotar() {
        anotadoAhora = null
    }

    fun descartarAvisoDeAnotado() {
        avisoDeAnotado = null
    }

    private fun esDeEsteCajero(c: CobroEnTerminal) = c.cajeroId.isBlank() || c.cajeroId == userId

    /** Envía las anotadas con su misma clave; si algo pasajero lo impide, lo vuelve a intentar cada 30 s. */
    fun registrarAnotados(esperaMs: Long = 0L) {
        if (enviandoAnotada) return
        anotadosJob?.cancel()
        if (!hayPorVigilar()) return
        anotadosJob = viewModelScope.launch {
            delay(esperaMs)
            while (true) {
                revisarPendientes()
                if (!hayPorVigilar()) break
                delay(REINTENTO_ANOTADAS_MS)
            }
        }
    }

    /** Lo que se puede avisar solo: propio y sin PIN (efectivo o de otro turno lo cierra el gerente; va en el corte). */
    /**
     * Lo anotado sin conexión se sube sin PIN, solo por quien cobró y en su caja: si no es de tarjeta propia, el API lo deja
     * por registrar. Lo que ya contestó que pide PIN espera al gerente.
     */
    private fun avisaSinPin(d: DevolucionPendiente) = d.porAvisar && !d.rechazada && d.id !in sinRuta && d.id !in pinExigido &&
        (d.cajeroId == null || d.cajeroId == userId) && (d.terminalId.isNullOrBlank() || d.terminalId == terminal?.id)

    private fun hayPorVigilar() = sesionPropia() &&
        (cobros.anotados().any(::esDeEsteCajero) || devoluciones.leer().any(::avisaSinPin))

    /** Una vuelta: le avisa al servidor lo ya devuelto y envía las anotadas. */
    private suspend fun revisarPendientes() {
        if (cerrando || sinConexion || !sesionPropia()) return
        enviandoAnotada = true
        try {
            avisarDevoluciones()
            for (c in cobros.anotados().filter(::esDeEsteCajero)) {
                // Ya está en devoluciones (o ya se devolvió): no se vuelve a intentar.
                if (devoluciones.leer().any { it.id == c.clientSaleId || it.clientSaleId == c.clientSaleId }) {
                    cobros.quitar(c.clientSaleId)
                    refrescarCobros()
                    continue
                }
                enviarRegistro(c)
            }
        } finally {
            enviandoAnotada = false
        }
    }

    /** Cobrados con la terminal que todavía no tienen boletos. */
    private fun cobradosSinRegistrar(): List<CobroEnTerminal> =
        listOfNotNull(cobroAbierto?.takeIf { it.paso == PasoDeCobro.COBRADA }) + cobrosAnotados

    /** Los que este corte todavía no recibe: ni reportados antes ni ya registrados en el servidor. */
    private fun cobrosPorReportar(): List<CobroEnTerminal> {
        val registradas = ventasDelServidor.filter { it.estado == EstadoDeVenta.REGISTRADA }.map { it.clientSaleId }.toSet()
        // Lo de otro cajero en otro turno no lo reporta este corte: lo suyo sigue pidiéndole su PIN.
        return cobradosSinRegistrar().filter {
            !it.reportada && it.clientSaleId !in registradas && (it.sessionId == turno?.sessionId || esDeEsteCajero(it))
        }
    }

    /** Las que el servidor tiene sin registrar y este teléfono no guarda. */
    val sinRegistrarSoloEnServidor: List<VentaDeCaja>
        get() {
            val locales = (cobradosSinRegistrar().map { it.clientSaleId } + devolucionesDelCorte.mapNotNull { it.clientSaleId } +
                listOfNotNull(cobroAbierto?.clientSaleId) + cola.todas().map { it.clientSaleId }).toSet()
            return ventasDelServidor.filter { it.estado == EstadoDeVenta.SIN_REGISTRAR && it.clientSaleId !in locales }
        }

    /** Lo de otro cajero en otro turno no lo reporta este corte. */
    private fun casosDeEsteCorte(): List<DevolucionPendiente> = casosPorReportar(devolucionesDelCorte).filter {
        it.sessionId == turno?.sessionId || it.cajeroId.isNullOrBlank() || it.cajeroId == userId
    }

    /** Cuántos cobros quedarían anotados si se cierra ahora. */
    val sinRegistrarAlCerrar: Int
        get() = cobrosPorReportar().size + casosDeEsteCorte().size + sinRegistrarSoloEnServidor.size

    /** El corte ya los recibió. Las ventas sin registrar se siguen enviando: lo que pase con ellas lo dice el servidor. */
    private fun anotarEnElCorte(cobrados: List<CobroEnTerminal>, casos: List<DevolucionPendiente>) {
        // Solo lo que sigue guardado: lo que se registró mientras cerraba no vuelve.
        cobrados.forEach { c ->
            cobros.guardado(c.clientSaleId)?.let { cobros.guardar(it.copy(paso = PasoDeCobro.ANOTADA, reportada = true)) }
        }
        devoluciones.marcarReportadas(casos.map { it.id })
        refrescarDevoluciones()
        refrescarCobros()
        anotadoAhora = null
        errorRegistro = null
    }

    /** Al abrir la app o el turno, y al volver la señal. */
    private fun reanudarCobros() {
        cobroAbierto?.takeIf { it.paso == PasoDeCobro.COBRADA }?.let(::registrar)
        registrarAnotados()
    }

    // ───────────── La venta de caja en el servidor ─────────────

    /** Las ventas de caja del turno: el estado del servidor manda sobre lo que guarda el teléfono. */
    private suspend fun cargarVentasDelServidor(): Boolean {
        val sesion = turno?.sessionId ?: return true
        if (!sesionPropia()) return false
        avisarDevoluciones()
        val filas = try {
            api.ventasDelTurno(sesion)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            // Un servidor anterior no tiene la lista: no hay nada que revisar.
            return rutaInexistente(e)
        }
        ventasDelServidor = filas
        filas.forEach { aplicar(it, sesion) }
        return true
    }

    private fun aplicar(v: VentaDeCaja, sesion: String) {
        val anotada = cobrosAnotados.firstOrNull { it.clientSaleId == v.clientSaleId }
        if (v.estado == EstadoDeVenta.REGISTRADA || v.estado == EstadoDeVenta.DEVUELTA || v.sinCobro) quitarRevisada(v)
        // Una venta puede tener más de un caso (lo que faltaba por devolver): lo que diga el servidor vale para todos.
        val casos = devoluciones.leer().filter { it.clientSaleId == v.clientSaleId || it.id == v.clientSaleId }
        val abiertos = casos.filter { it.devueltoIso == null }
        when (v.estado) {
            // La anotada se deja: su reenvío devuelve la misma orden y avisa que hay boletos por entregar. Ya hay boletos:
            // nadie devuelve. El caso no se borra, queda dicho en el Corte.
            EstadoDeVenta.REGISTRADA -> if (abiertos.isNotEmpty()) {
                abiertos.forEach { devoluciones.registradaEnServidor(it.id, CobroConTerminal.REGISTRADA_NO_DEVUELVAS) }
                refrescarDevoluciones()
            }
            EstadoDeVenta.DEVUELTA -> {
                if (anotada != null) {
                    cobros.quitar(v.clientSaleId)
                    refrescarCobros()
                }
                val ahora = isoDeMomento(System.currentTimeMillis())
                abiertos.forEach { devoluciones.marcarDevuelto(it.id, v.devolucionReferencia, ahora) }
                // El servidor ya la tiene devuelta: no queda nada que avisarle ni que registrar.
                casos.filter { it.porAvisar }.forEach { devoluciones.porAvisar(it.id, false) }
                devoluciones.registradaPorGerente(v.clientSaleId)
                if (casos.isNotEmpty()) refrescarDevoluciones()
            }
            EstadoDeVenta.POR_DEVOLVER, EstadoDeVenta.ANULADA -> {
                // Las que siguen en «Por revisar» se resuelven allí: no se piden devolver dos veces.
                if (cola.todas().any { it.clientSaleId == v.clientSaleId }) return
                if (v.sinCobro) {
                    if (anotada != null) {
                        cobros.quitar(v.clientSaleId)
                        refrescarCobros()
                    }
                    if (abiertos.isNotEmpty()) {
                        abiertos.forEach { devoluciones.registradaEnServidor(it.id, CobroConTerminal.SIN_COBRO) }
                        refrescarDevoluciones()
                    }
                    return
                }
                // Ya no queda nada por entregar (lo devuelto está registrado o por registrar): no se vuelve a pedir.
                if (v.porDevolver != null && v.porDevolver <= 0.004) {
                    if (anotada != null) {
                        cobros.quitar(v.clientSaleId)
                        refrescarCobros()
                    }
                    val ahora = isoDeMomento(System.currentTimeMillis())
                    abiertos.forEach { devoluciones.marcarDevuelto(it.id, v.devolucionReferencia, ahora) }
                    if (v.porRegistrar > 0.004) {
                        casos.firstOrNull { it.porAvisar || it.porRegistrar != null || it in abiertos }
                            ?.let { devoluciones.porRegistrarEnServidor(it.id, v.porRegistrar) }
                    } else {
                        devoluciones.registradaPorGerente(v.clientSaleId)
                    }
                    if (casos.isNotEmpty()) refrescarDevoluciones()
                    return
                }
                // Entró dinero en una venta marcada «no devuelvas»: se vuelve a ofrecer.
                val cerradas = abiertos.filter {
                    it.motivo == CobroConTerminal.SIN_COBRO || it.motivo == CobroConTerminal.REGISTRADA_NO_DEVUELVAS ||
                        it.motivo == CobroConTerminal.DEVUELTA_PERO_REGISTRADA
                }
                if (cerradas.isNotEmpty() && (v.porDevolver ?: 0.0) > 0.004) {
                    cerradas.forEach { devoluciones.reabrir(it.id, v.motivo) }
                    refrescarDevoluciones()
                }
                // La que está a la vista se resuelve al reintentar.
                if (casos.isEmpty() && cobroAbierto?.clientSaleId == v.clientSaleId) return
                if (casos.isEmpty()) {
                    // Sin quedar escrita, el cobro guardado no se quita.
                    if (!devoluciones.agregarConfirmado(casoDelServidor(v, sesion, anotada))) {
                        avisarDeAnotado(CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION)
                        return
                    }
                    refrescarDevoluciones()
                }
                if (anotada != null) {
                    cobros.quitar(v.clientSaleId)
                    refrescarCobros()
                }
                tomarCifraDelServidor(v)
                tomarRepartoDelServidor(v)
            }
            EstadoDeVenta.SIN_REGISTRAR -> Unit
        }
    }

    /** El API ya sabe qué pasó con una venta «por revisar»: se quita de la lista y se dice que no se devuelva. */
    private fun quitarRevisada(v: VentaDeCaja) {
        if (cola.porRevisar().none { it.clientSaleId == v.clientSaleId }) return
        cola.quitar(v.clientSaleId)
        if (errorPorRevisar?.first == v.clientSaleId) errorPorRevisar = null
        refrescarCola()
        avisarDeAnotado(
            when {
                v.sinCobro -> CobroConTerminal.SIN_COBRO
                v.estado == EstadoDeVenta.REGISTRADA -> CobroConTerminal.REVISADA_REGISTRADA
                else -> CobroConTerminal.REVISADA_DEVUELTA
            },
        )
    }

    /** Al abrir «Por revisar»: se pregunta por cada una, por si el gerente ya la resolvió. */
    fun revisarPorRevisar() {
        val caja = terminal?.id ?: return
        if (sinConexion || !sesionPropia()) return
        viewModelScope.launch {
            for (venta in cola.porRevisar().take(10)) {
                val v = try {
                    api.ventaDeCaja(venta.clientSaleId, caja)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Throwable) {
                    null
                } ?: continue
                if (v.estado == EstadoDeVenta.REGISTRADA || v.estado == EstadoDeVenta.DEVUELTA || v.sinCobro) quitarRevisada(v)
            }
        }
    }

    /** Las dos partes que faltan, como las dice el API: la app no las calcula. */
    private fun tomarRepartoDelServidor(v: VentaDeCaja) {
        if (v.repartoConocido != true) return
        val falta = v.porDevolver?.takeIf { it > 0.004 } ?: return
        val efectivo = v.porDevolverEfectivo ?: return
        val tarjeta = v.porDevolverTarjeta ?: return
        val caso = devoluciones.leer()
            .firstOrNull { it.clientSaleId == v.clientSaleId && it.devueltoIso == null && !it.enviada } ?: return
        devoluciones.actualizarReparto(caso.id, falta, efectivo, tarjeta)
        refrescarDevoluciones()
    }

    /** Ya devuelto y sin registrar según el API, que no está entre los casos de este teléfono. */
    val porRegistrarSoloEnServidor: List<VentaDeCaja>
        get() {
            val locales = devolucionesDelCorte.filter { it.porRegistrar != null || it.porAvisar }.mapNotNull { it.clientSaleId }.toSet()
            return ventasDelServidor.filter { it.porRegistrar > 0.004 && it.clientSaleId !in locales }
        }

    /** «Registrar devolución» de lo que el API ya tiene sin registrar: motivo y PIN de gerente. */
    fun registrarEnCaja(clientSaleId: String, motivo: String, pin: String) {
        if (devolviendo) return
        errorDevolver = null
        val porque = motivo.trim()
        val clave = pin.trim()
        if (porque.isEmpty() || clave.isEmpty()) {
            errorDevolver = CobroConTerminal.ESCRIBE_MOTIVO_Y_PIN
            return
        }
        val caja = terminal?.id ?: return
        devolviendo = true
        viewModelScope.launch {
            try {
                val v = api.registrarDevolucion(clientSaleId, caja, porque, clave)
                devoluciones.registradaPorGerente(clientSaleId)
                ventasDelServidor = ventasDelServidor.map {
                    if (it.clientSaleId == clientSaleId) v ?: it.copy(porRegistrar = 0.0) else it
                }
                refrescarDevoluciones()
                cargarResumen()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                errorDevolver = when {
                    rutaInexistente(e) -> CobroConTerminal.NO_SE_PUEDE_ANOTAR
                    CobroConTerminal.esPasajero(e) -> CobroConTerminal.SIN_SENAL_PARA_REGISTRAR
                    else -> (e as? ApiException)?.message ?: CobroConTerminal.NO_SE_PUEDE_ANOTAR
                }
            } finally {
                devolviendo = false
            }
        }
    }

    /** El servidor dice que falta devolver de una venta que aquí ya se marcó devuelta: lo resuelve el gerente. */
    val faltaSegunServidor: List<VentaDeCaja>
        get() {
            val casos = devolucionesDelCorte.groupBy { it.clientSaleId }
            return ventasDelServidor.filter { v ->
                (v.estado == EstadoDeVenta.POR_DEVOLVER || v.estado == EstadoDeVenta.ANULADA) && !v.sinCobro &&
                    (v.porDevolver ?: 0.0) > 0.004 &&
                    casos[v.clientSaleId]?.let { suyos -> suyos.all { it.devueltoIso != null && !it.porAvisar } } == true
            }
        }

    /** Al enseñar una devolución se lee la venta en el servidor: lo ya devuelto (panel, gerente) no se vuelve a pedir. */
    fun revisarDevolucion(id: String) {
        val venta = devoluciones.leer().firstOrNull { it.id == id && it.devueltoIso == null }?.clientSaleId ?: return
        val caja = terminal?.id ?: return
        val sesion = turno?.sessionId ?: return
        if (sinConexion || !sesionPropia()) return
        viewModelScope.launch {
            val v = try {
                api.ventaDeCaja(venta, caja)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                null
            } ?: return@launch
            // Mientras se manda una devolución desde aquí, lo leído puede ser de antes.
            if (devolviendo || devoluciones.leer().none { it.id == id && it.devueltoIso == null }) return@launch
            aplicar(v, sesion)
            if (v.estado == EstadoDeVenta.DEVUELTA) avisarDeAnotado(CobroConTerminal.YA_ESTABA_DEVUELTA)
        }
    }

    /** «Devuelve $porDevolver»: una devolución que todavía no se manda toma la cifra del servidor. */
    private fun tomarCifraDelServidor(v: VentaDeCaja) {
        val debido = v.porDevolver?.takeIf { it > 0.004 } ?: return
        val caso = devoluciones.leer()
            .firstOrNull { it.clientSaleId == v.clientSaleId && it.devueltoIso == null && !it.enviada } ?: return
        if (!caso.montoPorConfirmar && kotlin.math.abs(caso.monto - debido) < 0.005) return
        devoluciones.actualizarCifra(caso.id, debido)
        refrescarDevoluciones()
    }

    /** Lo que el servidor dice que hay que devolver, con lo que este teléfono sepa de la venta. */
    private fun casoDelServidor(v: VentaDeCaja, sesion: String, cobro: CobroEnTerminal?): DevolucionPendiente {
        val forma = cobro?.forma ?: when (v.forma) {
            "CASH" -> MetodoPago.EFECTIVO
            "MIXED" -> MetodoPago.MIXTO
            else -> MetodoPago.TARJETA
        }
        val debido = v.porDevolver?.takeIf { it > 0.004 }
        val sinCifra = debido == null && cobro == null && (v.porConfirmar || v.monto == null)
        val monto = debido ?: cobro?.total ?: v.monto?.takeUnless { sinCifra } ?: 0.0
        val tarjeta = minOf(monto, cobro?.tarjeta ?: if (forma == MetodoPago.EFECTIVO) 0.0 else monto)
        return cobradoSinBoleto(
            InstantaneaDeVenta(
                forma, monto, tarjeta,
                cobro?.takeIf { forma == MetodoPago.MIXTO && monto > it.total - 0.005 }?.efectivo,
            ),
            v.moneda, cobro?.referencia ?: v.referencia.orEmpty(), v.clientSaleId,
            v.terminalId ?: terminal?.id.orEmpty(), v.sessionId ?: sesion, isoDeMomento(System.currentTimeMillis()),
        ).copy(
            // En efectivo no hay nada que anular en la terminal.
            origen = if (forma == MetodoPago.EFECTIVO) OrigenDeDevolucion.SERVIDOR else OrigenDeDevolucion.COBRADO_SIN_BOLETO,
            motivo = v.motivo,
            mixtoSinReparto = cobro == null && forma == MetodoPago.MIXTO,
            montoPorConfirmar = sinCifra,
            // La cifra de la venta: con ella cuadra el reparto que escriba el gerente.
            montoDeLaVenta = v.monto,
            cajeroId = cobro?.cajeroId?.ifBlank { null } ?: v.cajeroId,
            paraGerente = true,
            funcion = cobro?.resumen?.funcion?.ifBlank { null },
            lugares = cobro?.resumen?.lugares?.ifBlank { null },
        )
    }

    /** ¿El servidor tiene que enterarse de esta devolución? */
    fun devolucionPideServidor(d: DevolucionPendiente): Boolean {
        val id = d.clientSaleId ?: return false
        if (devueltaEnTerminal(d) || d.origen == OrigenDeDevolucion.SERVIDOR) return true
        return ventasDelServidor.any {
            it.clientSaleId == id && it.estado != EstadoDeVenta.REGISTRADA && it.estado != EstadoDeVenta.DEVUELTA
        }
    }

    /** Con señal, «Registrar devolución» pide motivo y PIN de gerente. Sin señal se registra después. */
    fun pidePinAlDevolver(d: DevolucionPendiente, referencia: String, delCajon: Boolean? = d.delCajon): Boolean =
        devolucionPideServidor(d) && !sinConexion && !esDeUnToque(d)

    /**
     * Devolver de un toque el efectivo de una venta rechazada: la cobró este cajero en esta caja y turno, toda en efectivo
     * y completa. Que no haya orden ni boletos lo comprueba el API; si algo falta pide el PIN.
     */
    fun esDeUnToque(d: DevolucionPendiente): Boolean =
        devolucionPideServidor(d) && d.id !in pinExigido && !d.id.startsWith("resto-") && !d.montoPorConfirmar &&
            !d.seReparteAMano && d.efectivo > 0.004 && d.tarjeta <= 0.004 && d.cajeroId == userId &&
            !d.terminalId.isNullOrBlank() && d.terminalId == terminal?.id &&
            d.sessionId != null && d.sessionId == turno?.sessionId

    /** Sin señal y sin ser una tarjeta propia con referencia: queda hasta que la registre el gerente. */
    fun avisoSinSenalAlDevolver(d: DevolucionPendiente, referencia: String, delCajon: Boolean?): String? =
        CobroConTerminal.QUEDA_POR_REGISTRAR.takeIf { sinConexion && !quedaRegistradaSinPin(d, referencia, delCajon) }

    /** ¿El API la registra sin PIN? Solo tarjeta con referencia, que no sale del cajón, de quien cobró en su caja y turno. */
    private fun quedaRegistradaSinPin(d: DevolucionPendiente, referencia: String, delCajon: Boolean? = d.delCajon): Boolean =
        !pidePinSegunElApi(d, referencia, delCajon)

    private fun pidePinSegunElApi(d: DevolucionPendiente, referencia: String, delCajon: Boolean?): Boolean {
        if (!devolucionPideServidor(d)) return false
        // Lo que sale en efectivo del cajón siempre lo autoriza el gerente.
        if (d.id in pinExigido || delCajon == true) return true
        val fila = ventasDelServidor.firstOrNull { it.clientSaleId == d.clientSaleId }
        if (fila != null && fila.forma != "CARD") return true
        // Sin PIN solo devuelve quien cobró, en su caja y con ese turno.
        val cajero = fila?.cajeroId ?: d.cajeroId
        val caja = fila?.terminalId ?: d.terminalId
        val suTurno = fila?.sessionId ?: d.sessionId
        if ((cajero != null && cajero != userId) || (caja != null && caja != terminal?.id) ||
            (suTurno != null && suTurno != turno?.sessionId)
        ) {
            return true
        }
        return CobroConTerminal.pidePinAlDevolver(d, referencia)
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
                familiaCotizada = familiaDeCotizacion(metodo)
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
        porForma = q.methodTotals,
        ahorros = q.methodSavings,
    )

    /** Aviso en español si la elección de descuentos no vale (el servidor sigue mandando). */
    fun avisoDeTipos(): String? {
        val f = funcionActual() ?: return null
        val z = zonaActual() ?: return null
        return validarTipos(cantidad, f.tipos.filter { it.appliesTo(z.id) }, tipos)
    }

    fun cotizar() {
        cotizarJob?.cancel()
        // Una cotización nueva no es la del ensayo: con la hoja abierta se vuelve a confirmar.
        claveEnsayada = null
        if (hojaCobro) claveVerificada = null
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
                familiaCotizada = familiaDeCotizacion(forma)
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
        if (totalVenta() == null || cobrando || cobroAbierto != null) return
        errorCobro = null
        errorVerificacion = null
        avisoDeTotal = null
        avisoDeCobro = null
        // Cada vez que se abre la hoja se pide una cotización fresca: la de hace minutos ya no vale para la terminal.
        claveVerificada = null
        serieDeHoja++
        apartadosDeLaHoja = emptyList()
        hojaCobro = true
        huboActividadDeCobro()
        ventaCambio = false
        // T8: se apartan los lugares mientras se cobra. Van primero: el total de la terminal sale de ellos.
        apartarLugares()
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
                val conTerminal = exigeTotalConfirmado(metodo, cortesia != null)
                // Con lugares apartados el total sale del ensayo, también en efectivo. Y una cifra de otra forma de pago se
                // vuelve a pedir aunque el cambio haya coincidido con una confirmación en curso.
                val toca = conTerminal && apartado != EstadoApartado.Apartando || lugaresParaEnsayo().isNotEmpty() ||
                    (cotizacion is Cotizacion.Lista && familiaCotizada != familiaDeCotizacion(metodo))
                if (toca && ahora >= proximoMs && !verificando && !cobrando && totalCambiado == null && cobroAbierto == null) {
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
        if (cobrando || totalCambiado != null || cobroAbierto != null) return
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
        avisoDeCobro = null
        serieDeHoja++
        soltarIntentoDe(sinRespuesta.olvidarDichas())
        // T8: los lugares apartados se devuelven al instante, no a los 5 minutos.
        liberarLugares()
    }

    /** El servidor ya dijo en qué quedaron: si el intento era una de esas, la venta que siga lleva otra clave. */
    private fun soltarIntentoDe(claves: Collection<String>) {
        if (intento?.second !in claves) return
        intento = null
        enviadaSinConfirmar = null
    }

    private fun claveActual(): String? =
        ventaActual()?.let { claveDeCotizacion(it) + "|h=" + lugaresParaEnsayo().joinToString(",") }

    /** Los apartados de ESTA venta ya confirmados por el servidor: con ellos el total sale del ensayo. */
    private fun lugaresParaEnsayo(): List<String> {
        val s = turno ?: return emptyList()
        val v = ventaActual() ?: return emptyList()
        if (v.cortesia || (cotizacion as? Cotizacion.Lista)?.estimado == true) return emptyList()
        val clave = ApartadoDeVenta.clave(s.sessionId, v.eventId, v.offerId, v.cantidad, v.asientos)
        return ApartadoDeVenta.holdIds(apartado.activo, ventaApartada, clave)
    }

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
                familiaCotizada == familiaDeCotizacion(metodo)
            }
        }

    /** Deja de esperar la petición del total que va en camino; si contesta tarde, no cuenta. */
    private fun soltarVerificacion() {
        verificarJob?.cancel()
        verificando = false
        totalTarda = false
    }

    /** «Reintentar» del total: suelta la petición que tarda y pide otra. */
    fun reintentarTotal() {
        if (cobrando || abriendoTerminal || cobroAbierto != null || totalCambiado != null) return
        soltarVerificacion()
        verificarTotal()
    }

    /**
     * Pide una cotización fresca con el canal TAQUILLA y la forma de pago de la venta. Si el total cambió respecto del que
     * se enseñaba, la hoja se actualiza y el aviso dice la cifra que hay que cobrar. Sin señal o con error del servidor
     * queda `errorVerificacion` y el cobro no se puede registrar hasta confirmar (nada de cobrar «a ciegas»).
     */
    fun verificarTotal(renovar: Boolean = false, forzar: Boolean = false) {
        val venta = ventaActual() ?: return
        val f = funcionId ?: return
        val z = zonaId ?: return
        if (verificando || cobrando || cobroAbierto != null || verificarJob?.isActive == true) return
        val conTerminal = exigeTotalConfirmado(venta.metodo, venta.cortesia)
        if (CobroConTerminal.sinRed(venta.metodo, venta.cortesia, sinConexion)) {
            errorVerificacion = CobroConTerminal.SIN_CONEXION
            return
        }
        // Con tarjeta o mixto la cifra sale de lugares YA apartados: mientras se piden, o si no se pudo, no se enseña.
        if (conTerminal) {
            when (apartado) {
                EstadoApartado.Apartando, is EstadoApartado.Ocupado -> return
                is EstadoApartado.SinApartar -> {
                    apartarLugares()
                    errorVerificacion = EnsayoDeCobro.NO_SE_PUDO
                    return
                }
                else -> Unit
            }
        }
        val clave = claveActual() ?: return
        val lugares = lugaresParaEnsayo()
        // Tarjeta y mixto: la cifra sale de los lugares de ESTA venta; sin ellos se piden y no se confirma nada.
        if (conTerminal && lugares.isEmpty()) {
            if ((cotizacion as? Cotizacion.Lista)?.estimado == true) cotizar() else apartarLugares()
            return
        }
        // «Reintentar» a mano: si la confirmación sigue vigente no hace falta otra; una renovación sí la pide.
        if (!renovar && !forzar && claveVerificada == clave && cotizacion is Cotizacion.Lista && confirmacionVigente(momentoVerificadoMs, System.currentTimeMillis())) return
        val anterior = totalVenta()
        // Una renovación no tapa la cifra (sigue vigente 120 s): solo se pone «Confirmando…» si aún no había confirmación.
        // En efectivo, solo si la cifra a la vista es de otra forma de pago; si no, aunque el ensayo tarde o falle se cobra lo
        // que se ve, con `expectedTotal`.
        val familia = familiaDeCotizacion(venta.metodo)
        verificando = !renovar && (conTerminal || familiaCotizada != familia)
        if (!renovar) errorVerificacion = null
        val serie = ++serieVerificar
        verificarJob = viewModelScope.launch {
            val aviso = launch {
                delay(TotalConfirmado.TARDA_MS)
                if (serie == serieVerificar && verificando) totalTarda = true
            }
            try {
                var ensayo: EnsayoDelServidor? = null
                val t = terminal
                val s = turno
                if (lugares.isNotEmpty() && t != null && s != null) {
                    // Antes de enseñar la cifra de la terminal el servidor confirma (y alarga) el apartado.
                    if (conTerminal && !confirmarApartadoParaCobrar(s.sessionId, lugares, renovar)) return@launch
                    ensayo = try {
                        val anteriores = sinRespuesta.menos(intento?.takeIf { it.first == venta.firma() }?.second)
                        api.ensayar(t.id, s.sessionId, userId, venta, lugares, anterior, anteriores)?.also {
                            sinRespuesta.aclarar(anteriores)
                            soltarIntentoDe(anteriores)
                        }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Throwable) {
                        // En efectivo, si la cifra a la vista es de otra forma de pago, se pide la cotización del carrito.
                        if (conTerminal || familiaCotizada == familia) throw e
                        null
                    }
                }
                val ensayada = ensayo?.cuenta
                // Con tarjeta o mixto no vale la cuenta del carrito: sin ensayo no hay terminal.
                if (conTerminal && ensayada == null) {
                    errorVerificacion = CobroConTerminal.SERVIDOR_SIN_ENSAYO
                    return@launch
                }
                val q = ensayada ?: api.cotizar(f, z, venta.cantidad, venta.tipos, venta.codigoPromo, venta.metodo)
                // La venta cambió (o ya se está cobrando) mientras se confirmaba: esa cifra ya no es la de esta venta.
                if (claveActual() != clave || cobrando) return@launch
                claveEnsayada = clave.takeIf { ensayada != null }
                cashDueEnsayado = ensayo?.cashDue
                partesCuadran = ensayo?.partsMatch ?: true
                cotizarJob?.cancel()
                val nueva = cotizacionDe(q)
                cotizacion = nueva
                familiaCotizada = familiaDeCotizacion(venta.metodo)
                claveVerificada = clave
                momentoVerificadoMs = System.currentTimeMillis()
                relojMs = momentoVerificadoMs
                errorVerificacion = null
                if (anterior != null && Math.abs(anterior - nueva.total) > 0.009) {
                    if (venta.metodo == MetodoPago.EFECTIVO) {
                        avisoDeTotal = "El total cambió: ${dinero(nueva.total)} y no ${dinero(anterior)}."
                    } else {
                        val tarjeta = CobroConTerminal.parteDeTarjeta(
                            venta.metodo, nueva.total, cashDueEnsayado, efectivoDeMixto(nueva.total, efectivoMixtoTexto),
                        )
                        avisoDeCobro = TotalConfirmado.tituloDeCambio(nueva.total) to
                            TotalConfirmado.detalleDeCambio(anterior, tarjeta?.takeIf { venta.metodo == MetodoPago.MIXTO })
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // Cancelada (se cambió la forma de pago o se cerró la hoja): su error no es de esta venta.
                if (!currentCoroutineContext().isActive) return@launch
                // Una renovación que falla no borra la cifra: sigue vigente hasta que se cumplan sus 120 s.
                val err = avisoDe(e, TotalConfirmado.NO_SE_PUDO)
                // Sin señal y ya en efectivo: el mismo total estimado de `cotizar()` (T5), no el de la otra forma de pago.
                if (!conTerminal && familiaCotizada != familia && err.sinSenal && claveActual() == clave) {
                    val estimada = totalSinSenal(z, venta.cantidad)
                    if (estimada != null) {
                        cotizacion = estimada
                        familiaCotizada = familia
                        errorVerificacion = null
                        return@launch
                    }
                }
                if (!renovar || !confirmacionVigente(momentoVerificadoMs, System.currentTimeMillis())) {
                    errorVerificacion = when {
                        lugares.isEmpty() ->
                            if (err.sinSenal) "Sin señal. ${TotalConfirmado.NO_SE_PUDO}" else err.mensaje.ifBlank { TotalConfirmado.NO_SE_PUDO }
                        // En efectivo se sigue con `expectedTotal`: el servidor no cobra de más. Con la cifra de otra forma
                        // de pago no se puede: se dice por qué y queda «Reintentar».
                        !conTerminal -> if (familiaCotizada == familia) null else err.mensaje.ifBlank { TotalConfirmado.NO_SE_PUDO }
                        else -> {
                            val quedo = ventaAnteriorDe(e)
                            quedo?.clave?.let(sinRespuesta::decir)
                            quedo?.aviso ?: EnsayoDeCobro.mensaje(e)
                        }
                    }
                }
            } finally {
                aviso.cancel()
                if (serie == serieVerificar) {
                    verificando = false
                    totalTarda = false
                }
            }
        }
    }

    /**
     * Renueva «para cobrar». False = no se abre la terminal (ya se dijo por qué). Con un API anterior (404) se sigue como antes.
     */
    private suspend fun confirmarApartadoParaCobrar(sessionId: String, holdIds: List<String>, renovando: Boolean): Boolean {
        val vivo = try {
            withContext(NonCancellable) { filaDeApartado.enFila { api.renovarApartado(sessionId, holdIds, paraCobrar = true) } }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val motivo = EnsayoDeCobro.motivoSinApartado(e) ?: return true
            avisoDe(e, motivo)
            val codigo = (e as? ApiException)?.errorCode
            // Un tropiezo de red al renovar no borra una cifra que sigue vigente.
            if (renovando && codigo == null && confirmacionVigente(momentoVerificadoMs, System.currentTimeMillis())) return false
            claveVerificada = null
            if (currentCoroutineContext().isActive) errorVerificacion = motivo
            // Venció o ya no es de esta caja: se piden de nuevo (con un cobro de terminal abierto, nunca).
            if (cobroAbierto == null && (codigo == "HOLD_EXPIRED" || codigo == "HOLD_NOT_YOURS")) {
                olvidarApartado()
                apartarLugares()
            }
            return false
        }
        apartado.activo?.takeIf { it.holdIds == holdIds }?.let { apartado = EstadoApartado.Listo(vivo.copy(venta = it.venta)) }
        return true
    }

    /**
     * Cobra. `recibidoTexto` es lo que tecleó la persona en efectivo (vacío = exacto).
     * Un doble toque o un reintento por mala señal reutiliza el mismo `clientSaleId`: el servidor
     * devuelve la misma orden y nunca cobra dos veces.
     */
    fun confirmarCobro(recibidoTexto: String, totalVisto: Double? = null) {
        // Con el modal «El total cambió» abierto o una devolución sin hacer no se cobra: primero se resuelve eso.
        if (cobrando || totalCambiado != null || cobroAbierto != null || devolucionesPendientes.isNotEmpty()) return
        val venta = ventaActual() ?: return
        // Tarjeta y mixto se cobran en dos pasos («Confirmar total» y «Ya cobré»), nunca desde aquí.
        if (exigeTotalConfirmado(venta.metodo, venta.cortesia)) return
        val total = totalVenta() ?: return
        if (terminal == null || turno == null) return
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
        // Lo que salió del ensayo se exige tal cual (`totalEnsayado`); lo demás, como siempre.
        val ensayado = total.takeIf { claveEnsayada != null && claveEnsayada == claveActual() }
        val esperado = totalVisto ?: total
        enviarCobro(venta, total, cambio, clientSaleId, firma, referenciaTarjeta.trim(), esperado, ensayado)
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
        totalEnsayado: Double? = null,
    ) {
        val t = terminal ?: return
        val s = turno ?: return
        // Nunca `holdIds` de otra venta (al confirmar un total nuevo se reenvía la venta de entonces).
        val claveEnviada = ApartadoDeVenta.clave(s.sessionId, venta.eventId, venta.offerId, venta.cantidad, venta.asientos)
        val holdIds = ApartadoDeVenta.holdIds(apartado.activo, ventaApartada, claveEnviada)
        cobrando = true
        errorCobro = null
        val anteriores = sinRespuesta.menos(clientSaleId)
        sinRespuesta.enviar(clientSaleId)
        viewModelScope.launch {
            var fallo = false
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
                    totalEnsayado = totalEnsayado,
                    ventasSinRespuesta = anteriores,
                )
                totalCambiado = null
                intento = null
                sinRespuesta.aclarar(anteriores + clientSaleId)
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
                fallo = true
                // Un cobro anterior sin respuesta sí quedó (o sigue en proceso): este no se cobró.
                ventaAnteriorDe(e)?.let { quedo ->
                    intento = null
                    quedo.clave?.let(sinRespuesta::decir)
                    errorCobro = quedo.aviso
                    Retroalimentacion.fallo(contexto)
                    return@launch
                }
                if (conflicto != null) {
                    atenderConflictoDeCobro(conflicto, venta, esperado, cambio, clientSaleId, firma, referencia, totalEnsayado != null)
                    Retroalimentacion.fallo(contexto)
                    return@launch
                }
                // La venta ya no se registra (la cerró el supervisor, quedó por devolver o ya se devolvió): no se repite.
                val cerrada = CobroConTerminal.codigoFinal(e)
                if (venta.metodo == MetodoPago.EFECTIVO && !venta.cortesia &&
                    (cerrada == CobroConTerminal.CODIGO_ANULADA || cerrada == CobroConTerminal.CODIGO_POR_DEVOLVER ||
                        cerrada == CobroConTerminal.CODIGO_DEVUELTA)
                ) {
                    val aDevolver = runCatching { JSONObject((e as? ApiException)?.body.orEmpty()) }.getOrNull()
                        ?.numeroDeCobro("refundAmount")
                    atenderVentaCerrada(cerrada, aDevolver, cambio, clientSaleId, firma)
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
                        perderTurno(TurnoDeCaja.SIN_TURNO)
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
                // Contestó de forma definitiva: ya no hay nada que aclarar de esta clave.
                if (fallo && enviadaSinConfirmar != firma) sinRespuesta.aclarar(listOf(clientSaleId))
                cobrando = false
            }
        }
    }

    /** Cobro en efectivo de una venta que el API ya cerró: si hay dinero que devolver queda escrito antes de soltarla. */
    private suspend fun atenderVentaCerrada(
        codigo: String, aDevolver: Double?, cambio: CambioEfectivo?, clientSaleId: String, firma: String,
    ) {
        val caja = terminal?.id.orEmpty()
        val sesion = turno?.sessionId.orEmpty()
        val fila = if (codigo == CobroConTerminal.CODIGO_DEVUELTA) {
            null
        } else {
            try {
                api.ventaDeCaja(clientSaleId, caja)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                null
            }
        }
        val dicho = when {
            fila?.sinCobro == true -> CobroConTerminal.SIN_COBRO
            codigo == CobroConTerminal.CODIGO_DEVUELTA || fila?.estado == EstadoDeVenta.DEVUELTA ||
                fila?.porDevolver?.let { it <= 0.004 } == true -> CobroConTerminal.YA_DEVUELTA
            else -> null
        }
        if (dicho == null) {
            // La cifra es la del API (la fila o el 409). Sin ella el monto queda por confirmar: sin toque, con PIN.
            val cifra = aDevolver?.takeIf { it > 0.004 }
            val deLaFila = fila?.let { casoDelServidor(it, sesion, null) }
            val caso = deLaFila?.let { if (cifra != null && fila?.porDevolver == null && fila?.porConfirmar != true) it.conCifra(cifra) else it }
                ?: cobradoSinBoleto(
                    InstantaneaDeVenta(MetodoPago.EFECTIVO, cifra ?: 0.0, efectivoRecibido = cambio?.recibido),
                    "MXN", "", clientSaleId, caja, sesion, isoDeMomento(System.currentTimeMillis()),
                ).copy(origen = OrigenDeDevolucion.SERVIDOR, montoPorConfirmar = cifra == null)
            // La devuelve quien cobró, con el cliente enfrente.
            val guardada = devoluciones.agregarConfirmado(caso.copy(paraGerente = false, cajeroId = caso.cajeroId ?: userId))
            if (!guardada) {
                enviadaSinConfirmar = firma
                errorCobro = CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
                return
            }
            refrescarDevoluciones()
        }
        intento = null
        despejarVentaTrasConflicto()
        dicho?.let(::avisarDeAnotado)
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
        ensayado: Boolean,
    ) {
        val instantanea = instantaneaDe(venta, esperado, cambio)
        when (val plan = planDeConflicto(conflicto, instantanea, isoDeMomento(System.currentTimeMillis()))) {
            // El total subió: se confirma con el cliente antes de cobrar. La venta y su `clientSaleId` quedan como están.
            is PlanDeConflicto.PreguntarTotal -> {
                errorCobro = null
                totalCambiado =
                    TotalCambiadoPendiente(plan.conflicto, plan.hoja, venta, instantanea, cambio, clientSaleId, firma, referencia, ensayado)
            }
            // El dinero entró y no hay boletos: se guarda la devolución ANTES de soltar la venta, y nada dice «vendido».
            is PlanDeConflicto.MostrarDevolucion -> {
                // Con la clave de la venta, el servidor la reconoce y no sale un segundo caso.
                val guardada = devoluciones.agregarConfirmado(
                    plan.devolucion.copy(
                        clientSaleId = clientSaleId, terminalId = terminal?.id, sessionId = turno?.sessionId, cajeroId = userId,
                    ),
                )
                refrescarDevoluciones()
                if (guardada) {
                    intento = null
                    despejarVentaTrasConflicto()
                } else {
                    enviadaSinConfirmar = firma
                    errorCobro = CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
                }
            }
            // El servidor todavía la está terminando: el intento NO se suelta (el siguiente «Cobrar» lleva la MISMA `clientSaleId` y
            // el servidor no cobra dos veces), los lugares siguen apartados y la terminal, si ya cobró, queda marcada como cobrada.
            is PlanDeConflicto.SigueEnProceso -> {
                enviadaSinConfirmar = firma
                errorCobro = plan.aviso
            }
            // La venta falló sin cobro del servidor: sigue armada y el siguiente «Cobrar» es una venta NUEVA (otra `clientSaleId`).
            is PlanDeConflicto.RearmarVenta -> {
                intento = null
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
        avisoDeCobro = null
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
        // Un mixto que bajó hasta quedar cubierto por la tarjeta ya no lleva efectivo: se manda como tarjeta.
        val soloTarjeta = p.venta.metodo == MetodoPago.MIXTO && debidoEnEfectivo != null && debidoEnEfectivo <= 0.004
        val ventaNueva = when {
            soloTarjeta -> p.venta.copy(metodo = MetodoPago.TARJETA, efectivoMixto = null)
            p.venta.metodo == MetodoPago.MIXTO && debidoEnEfectivo != null -> p.venta.copy(efectivoMixto = debidoEnEfectivo)
            else -> p.venta
        }
        val cambioNuevo = r.efectivoRecibido?.takeUnless { soloTarjeta }?.let { recibido ->
            val debido = debidoEnEfectivo ?: r.totalEsperado
            CambioEfectivo(total = debido, recibido = recibido, cambio = redondear2(maxOf(0.0, recibido - debido)), falta = 0.0)
        }
        // El modal sigue abierto (con «cargando») hasta que el servidor conteste.
        enviarCobro(
            ventaNueva, r.totalEsperado, cambioNuevo, p.clientSaleId, p.firma, p.referencia,
            esperado = r.totalEsperado,
            totalEnsayado = r.totalEsperado.takeIf { p.ensayado },
        )
    }

    /**
     * «Cancelar» (efectivo): se cierra el aviso y la venta sigue armada, sin cobrar. «Cancelar y devolver $A» (la terminal ya cobró):
     * la devolución queda guardada, se limpia la venta y la pantalla «Devuelve $A al cliente» no se cierra hasta «Ya lo devolví».
     */
    fun cancelarTotalNuevo() {
        val p = totalCambiado ?: return
        if (cobrando) return
        val devolver = p.hoja.devolverAlCancelar
        if (devolver == null) {
            totalCambiado = null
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
        // Sin quedar escrita, la hoja sigue abierta y la venta armada.
        if (!devoluciones.agregarConfirmado(devolucion)) {
            errorCobro = CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
            return
        }
        totalCambiado = null
        refrescarDevoluciones()
        intento = null
        despejarVentaTrasConflicto()
    }

    /**
     * «Ya lo devolví» o «Marcar devuelto»: el servidor la deja DEVUELTA y queda marcada para el Corte. Sin señal, una
     * devolución con tarjeta y referencia queda marcada y se le avisa después; las que piden PIN necesitan señal (el PIN
     * nunca se guarda). Lo que no se pudo se dice en [errorDevolver].
     */
    fun yaDevolvi(
        id: String,
        referencia: String? = null,
        referenciaTerminal: String? = null,
        motivo: String? = null,
        pin: String = "",
        delCajon: Boolean? = null,
        montoTecleado: Double? = null,
        /** Efectivo y tarjeta, escritos por el gerente cuando no se sabe el reparto. */
        reparto: Pair<Double, Double>? = null,
    ) {
        if (devolviendo) return
        errorDevolver = null
        val d = devoluciones.leer().firstOrNull { it.id == id && it.devueltoIso == null } ?: return
        // En efectivo del cajón no hay operación en la terminal que referenciar.
        val ref = if (delCajon == true) "" else referencia?.trim().orEmpty()
        val porque = motivo?.trim().orEmpty()
        val clave = pin.trim()
        fun marcar(avisarDespues: Boolean): Boolean {
            val guardada = devoluciones.marcarEntregada(
                id, ref, isoDeMomento(System.currentTimeMillis()), referenciaTerminal, motivo, avisarDespues, turno?.sessionId,
            )
            refrescarDevoluciones()
            if (!guardada) errorDevolver = CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
            else if (avisarDespues) registrarAnotados(REINTENTO_ANOTADAS_MS)
            return guardada
        }
        /** Sin PIN: con terminal, la referencia o el motivo; del cajón, el motivo. */
        fun falta(): String? =
            if (puedeMarcarDevuelta(d, ref, referenciaTerminal.orEmpty(), porque, pidePin = false, delCajon = delCajon)) null
            else if (devueltaALaTarjeta(d, delCajon)) CobroConTerminal.FALTA_REFERENCIA_O_MOTIVO
            else CobroConTerminal.FALTA_EL_MOTIVO
        val venta = d.clientSaleId
        if (venta == null || !devolucionPideServidor(d)) {
            val falto = falta()
            if (falto != null) errorDevolver = falto else marcar(avisarDespues = false)
            return
        }
        val pregunta = preguntaComoSeDevuelve(d)
        if (pregunta && delCajon == null) {
            errorDevolver = CobroConTerminal.DI_COMO_SE_DEVUELVE
            return
        }
        if (d.montoPorConfirmar && !d.seReparteAMano && montoTecleado == null) {
            errorDevolver = CobroConTerminal.ESCRIBE_EL_MONTO
            return
        }
        val total = if (d.montoPorConfirmar) null else d.montoDeLaVenta ?: d.monto
        if (d.seReparteAMano && !CobroConTerminal.repartoCuadra(reparto?.first, reparto?.second, total)) {
            errorDevolver = total?.let { CobroConTerminal.tienenQueSumar(dinero(it)) } ?: CobroConTerminal.ESCRIBE_EL_REPARTO
            return
        }
        val pidePin = pidePinAlDevolver(d, ref, delCajon)
        if (pidePin && (porque.isEmpty() || clave.isEmpty())) {
            errorDevolver = CobroConTerminal.PIDE_PIN_PARA_DEVOLVER
            return
        }
        if (!pidePin && !esDeUnToque(d)) {
            val falto = falta()
            if (falto != null) {
                errorDevolver = falto
                return
            }
        }
        val lista = devoluciones.prepararEnvio(
            id, delCajon.takeIf { pregunta }, montoTecleado.takeIf { d.montoPorConfirmar }, reparto.takeIf { d.seReparteAMano },
        )
        if (lista == null) {
            errorDevolver = CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
            return
        }
        // Sin señal: el dinero ya se entregó y queda por registrar. El PIN no se guarda.
        if (sinConexion) {
            if (marcar(avisarDespues = true) && !quedaRegistradaSinPin(lista, ref, delCajon)) {
                avisarDeAnotado(CobroConTerminal.QUEDA_POR_REGISTRAR)
            }
            return
        }
        devolviendo = true
        viewModelScope.launch {
            var avisarDespues = false
            var respuesta: RespuestaDevolucion? = null
            var asentadas = 0
            try {
                // Con el reparto escrito a mano, lo que falta de cada forma lo dice el API antes de asentar nada.
                if (lista.repartidaAMano) {
                    val fila = repartoDelApi(lista, if (pidePin) clave else "")
                    val queda = fila?.porDevolver
                    val enEfectivo = fila?.porDevolverEfectivo
                    val aTarjeta = fila?.porDevolverTarjeta
                    if (queda != null && enEfectivo != null && aTarjeta != null &&
                        (Math.abs(enEfectivo - (lista.cobroEfectivo ?: 0.0)) > 0.004 ||
                            Math.abs(aTarjeta - (lista.cobroTarjeta ?: 0.0)) > 0.004)
                    ) {
                        devoluciones.actualizarReparto(id, queda, enEfectivo, aTarjeta)
                        refrescarDevoluciones()
                        errorDevolver = CobroConTerminal.porDevolverAsi(dinero(enEfectivo), dinero(aTarjeta))
                        devolviendo = false
                        return@launch
                    }
                }
                respuesta = enviarDevolucion(lista, ref, porque, if (pidePin) clave else "") { asentadas++ }
            } catch (e: CancellationException) {
                devolviendo = false
                throw e
            } catch (e: Throwable) {
                val http = (e as? ApiException)?.code
                val codigo = CobroConTerminal.codigoDe(e)
                // Un rechazo que llega con otra cuenta dentro no se le enseña: quien cobró lo vuelve a ver.
                if (e !is SesionAjena && !sesionPropia() && !CobroConTerminal.esPasajero(e)) {
                    devolviendo = false
                    return@launch
                }
                val mensaje: String? = when {
                    // El dinero ya se entregó: queda anotada y se registra cuando vuelva su cajero.
                    e is SesionAjena -> {
                        avisarDespues = true
                        null
                    }
                    // El servidor no tiene la ruta: la venta se queda en la lista.
                    http == 404 -> CobroConTerminal.NO_SE_PUEDE_DESDE_AQUI
                    http == 429 -> CobroConTerminal.DEMASIADOS_INTENTOS
                    CobroConTerminal.esPasajero(e) -> {
                        avisarDespues = true
                        null
                    }
                    codigo == CobroConTerminal.CODIGO_REPARTO_REQUERIDO || codigo == CobroConTerminal.CODIGO_REPARTO_NO_CUADRA -> {
                        devoluciones.sinReparto(id)
                        CobroConTerminal.ESCRIBE_EL_REPARTO
                    }
                    codigo == CobroConTerminal.CODIGO_FALTA_DEL_CAJON -> {
                        delCajonExigido = delCajonExigido + id
                        CobroConTerminal.DI_COMO_SE_DEVUELVE
                    }
                    // El API pide PIN (o el motivo) aunque aquí no parecía: se enseñan los campos.
                    !pidePin && (http == 403 || codigo == CobroConTerminal.CODIGO_PIN_GERENTE ||
                        codigo == CobroConTerminal.CODIGO_TURNO_CERRADO ||
                        codigo == CobroConTerminal.CODIGO_PIN || codigo == CobroConTerminal.CODIGO_MOTIVO) -> {
                        pinExigido = pinExigido + id
                        CobroConTerminal.SERVIDOR_PIDE_PIN
                    }
                    codigo == CobroConTerminal.CODIGO_DISTINTA -> {
                        devoluciones.paraElGerentePorRechazo(id, CobroConTerminal.YA_ANOTADA_DISTINTA)
                        avisarDeAnotado(CobroConTerminal.YA_ANOTADA_DISTINTA)
                        CobroConTerminal.YA_ANOTADA_DISTINTA
                    }
                    codigo == CobroConTerminal.CODIGO_TRANSICION -> {
                        devoluciones.registradaEnServidor(id, CobroConTerminal.REGISTRADA_NO_DEVUELVAS)
                        avisarDeAnotado(CobroConTerminal.REGISTRADA_NO_DEVUELVAS)
                        CobroConTerminal.REGISTRADA_NO_DEVUELVAS
                    }
                    codigo == CobroConTerminal.CODIGO_REEMBOLSO -> CobroConTerminal.PANEL_DEVOLVIENDO
                    codigo == CobroConTerminal.CODIGO_SUBIENDO -> CobroConTerminal.SE_ESTA_SUBIENDO
                    CobroConTerminal.codigoFinal(e) == CobroConTerminal.CODIGO_DEVUELTA -> null
                    else -> (e as? ApiException)?.message ?: avisoDe(e, "No se pudo anotar la devolución.").mensaje
                }
                if (mensaje != null) {
                    errorDevolver = mensaje
                    devolviendo = false
                    val rechazada = asentadas == 0 && !CobroConTerminal.esPasajero(e) &&
                        codigo != CobroConTerminal.CODIGO_DISTINTA && codigo != CobroConTerminal.CODIGO_TRANSICION
                    if (rechazada) devoluciones.soltar(id)
                    refrescarDevoluciones()
                    if (rechazada) revisarDevolucion(id)
                    return@launch
                }
            }
            devolviendo = false
            if (!marcar(avisarDespues)) return@launch
            if (avisarDespues && sesionPropia() && !quedaRegistradaSinPin(lista, ref, delCajon)) {
                avisarDeAnotado(CobroConTerminal.QUEDA_POR_REGISTRAR)
                registrarAnotados(REINTENTO_ANOTADAS_MS)
            }
            respuesta?.let { trasDevolver(lista, it, paraElGerente = false) }
        }
    }

    /** Con tarjeta o mixto hay que decir si lo de tarjeta vuelve a la tarjeta o sale en efectivo del cajón. */
    fun preguntaComoSeDevuelve(d: DevolucionPendiente): Boolean {
        if (!devolucionPideServidor(d)) return false
        if (d.id in delCajonExigido) return true
        if (d.seReparteAMano) return true
        // De una mixta a la que solo le queda el efectivo no hay nada que preguntar.
        if (!d.montoPorConfirmar && d.efectivo > 0.004 && d.tarjeta <= 0.004) return false
        val forma = ventasDelServidor.firstOrNull { it.clientSaleId == d.clientSaleId }?.forma
            ?: CobroConTerminal.formaDeDevolucion(d)
        return forma != "CASH"
    }

    /** Manda la devolución (dos, si es mixta): lo que salió del cajón es la suma y lo que falta, lo que diga la última. */
    private suspend fun enviarDevolucion(
        d: DevolucionPendiente, referencia: String, motivo: String, pin: String, sinRed: Boolean = false,
        alAsentar: () -> Unit = {},
    ): RespuestaDevolucion {
        val venta = d.clientSaleId.orEmpty()
        var salio: Double? = null
        var ultima = RespuestaDevolucion()
        val cuerpos = CobroConTerminal.cuerposDevolver(d, terminal?.id.orEmpty(), referencia, motivo, pin, sinRed)
        if (cuerpos.size > 1) asegurarAnotada(d, pin)
        for ((i, cuerpo) in cuerpos.withIndex()) {
            // La parte de tarjeta de un reparto escrito a mano toma lo que el API dice que queda.
            if (i > 0 && d.repartidaAMano) {
                val queda = ultima.porDevolverTarjeta ?: ultima.porDevolver
                if (queda != null) {
                    if (queda <= 0.004) break
                    cuerpo.put("monto", queda)
                }
            }
            if (!sesionPropia()) throw SesionAjena()
            ultima = api.devolverVenta(venta, cuerpo)
            alAsentar()
            ultima.montoDelCajon?.let { salio = (salio ?: 0.0) + it }
        }
        return ultima.copy(montoDelCajon = salio?.let(::redondear2))
    }

    /** Anota la venta con las partes escritas (o la consulta) y devuelve cómo está; null si el API no dice el reparto. */
    private suspend fun repartoDelApi(d: DevolucionPendiente, pin: String): VentaDeCaja? {
        val venta = d.clientSaleId?.takeIf { sesionPropia() } ?: return null
        val caja = terminal?.id.orEmpty()
        val anotada = CobroConTerminal.cuerpoAnotarDevolucion(d, caja, pin)?.let { cuerpo ->
            try {
                api.anotarVenta(venta, cuerpo)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                null
            }
        }
        if (anotada?.repartoConocido == true) return anotada
        val leida = try {
            api.ventaDeCaja(venta, caja)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            null
        }
        return leida?.takeIf { it.repartoConocido == true }
    }

    /** Para devolver por partes el API tiene que conocer la venta: si no está en la lista, se anota antes. */
    private suspend fun asegurarAnotada(d: DevolucionPendiente, pin: String) {
        val venta = d.clientSaleId ?: return
        if (!sesionPropia() || ventasDelServidor.any { it.clientSaleId == venta }) return
        val cuerpo = CobroConTerminal.cuerpoAnotarDevolucion(d, terminal?.id.orEmpty(), pin) ?: return
        try {
            api.anotarVenta(venta, cuerpo)
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            // Ya estaba anotada o no se pudo: lo dice `devolver`.
        }
    }

    /** Lo que contestó el servidor: cuánto salió del cajón y, si todavía falta dinero, queda como devolución nueva. */
    private fun trasDevolver(d: DevolucionPendiente, r: RespuestaDevolucion, paraElGerente: Boolean) {
        if (d.montoPorConfirmar) d.montoTecleado?.let { devoluciones.actualizarCifra(d.id, it) }
        val sinRegistrar = r.porRegistrar?.takeIf { it > 0.004 }
        sinRegistrar?.let { devoluciones.porRegistrarEnServidor(d.id, it) }
        // Lo que queda por registrar no lleva asiento: no se dice que no salió del cajón.
        r.montoDelCajon?.takeIf { sinRegistrar == null }?.let { salio ->
            devoluciones.delCajonDijo(d.id, salio)
            // El servidor no asentó nada del cajón cuando aquí sí salía efectivo: alguien ya la había devuelto.
            val salia = d.delCajon == true || d.efectivo > 0.004 || CobroConTerminal.formaDeDevolucion(d) == "CASH"
            if (salio > 0.004) avisarDeAnotado(CobroConTerminal.salioDelCajon(dinero(salio)))
            else if (salia) avisarDeAnotado(CobroConTerminal.SIN_ASENTAR)
        }
        ventasDelServidor = ventasDelServidor.map {
            if (it.clientSaleId == d.clientSaleId && r.porDevolver != null) it.copy(porDevolver = r.porDevolver) else it
        }
        r.porDevolver?.takeIf { it > 0.004 }?.let { falta ->
            var resto = d.resto(falta, isoDeMomento(System.currentTimeMillis()))
            val efectivo = r.porDevolverEfectivo
            val tarjeta = r.porDevolverTarjeta
            if (efectivo != null && tarjeta != null) resto = resto.conReparto(falta, efectivo, tarjeta)
            val delQueMando = resto.copy(paraGerente = paraElGerente, cajeroId = resto.cajeroId ?: userId)
            if (!devoluciones.agregarConfirmado(delQueMando)) {
                avisarDeAnotado(CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION)
            }
        }
        refrescarDevoluciones()
    }

    /** Las devoluciones marcadas sin señal (tarjeta con referencia): se le avisan al servidor. */
    private suspend fun avisarDevoluciones() {
        if (!sesionPropia()) return
        for (d in devoluciones.leer().filter(::avisaSinPin)) {
            if (!sesionPropia()) break
            if (d.clientSaleId == null) continue
            val lista = devoluciones.prepararEnvio(d.id, d.delCajon, d.montoTecleado)
            if (lista == null) {
                avisarDeAnotado(CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION)
                continue
            }
            try {
                val r = enviarDevolucion(lista, lista.referenciaDevolucion.orEmpty(), "", "", sinRed = true)
                devoluciones.porAvisar(d.id, false)
                trasDevolver(lista, r, paraElGerente = true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if ((e as? ApiException)?.code == 404) {
                    // El servidor no tiene la ruta: sigue en la lista y no se reintenta sola.
                    if (sinRuta.add(d.id)) avisarDeAnotado(CobroConTerminal.NO_SE_PUEDE_DESDE_AQUI)
                    continue
                }
                if (e is SesionAjena || !sesionPropia() || CobroConTerminal.esPasajero(e)) break
                val dicho = rechazoDelAviso(d.id, e, solo = true)
                if (d.id in pinExigido) {
                    // Otro cajero u otra caja: la venta queda abierta para el gerente.
                    avisarDeAnotado(CobroConTerminal.LA_REGISTRA_EL_GERENTE)
                } else if (dicho == CobroConTerminal.YA_ANOTADA_DISTINTA || dicho == CobroConTerminal.PANEL_DEVOLVIENDO ||
                    dicho == CobroConTerminal.NO_SE_PUDO_REGISTRAR_ESTA
                ) {
                    avisarDeAnotado(dicho)
                }
            }
        }
        refrescarDevoluciones()
    }

    /** El dinero ya salió y el servidor no aceptó anotarlo: nunca vuelve a pedirse. Devuelve qué decir, si algo. */
    private fun rechazoDelAviso(id: String, e: Throwable, solo: Boolean = false): String? {
        val codigo = CobroConTerminal.codigoDe(e)
        val http = (e as? ApiException)?.code
        return when {
            CobroConTerminal.codigoFinal(e) == CobroConTerminal.CODIGO_DEVUELTA -> {
                devoluciones.porAvisar(id, false)
                null
            }
            codigo == CobroConTerminal.CODIGO_TRANSICION -> {
                devoluciones.porAvisar(id, false)
                devoluciones.registradaEnServidor(id, CobroConTerminal.DEVUELTA_PERO_REGISTRADA)
                CobroConTerminal.DEVUELTA_PERO_REGISTRADA
            }
            codigo == CobroConTerminal.CODIGO_DISTINTA -> {
                devoluciones.paraElGerentePorRechazo(id, CobroConTerminal.YA_ANOTADA_DISTINTA)
                CobroConTerminal.YA_ANOTADA_DISTINTA
            }
            codigo == CobroConTerminal.CODIGO_REEMBOLSO -> CobroConTerminal.PANEL_DEVOLVIENDO
            codigo == CobroConTerminal.CODIGO_SUBIENDO -> CobroConTerminal.SE_ESTA_SUBIENDO
            // Pide PIN: deja de reintentarse solo y sale el botón en el Corte.
            http == 403 || codigo == CobroConTerminal.CODIGO_PIN_GERENTE || codigo == CobroConTerminal.CODIGO_PIN ||
                codigo == CobroConTerminal.CODIGO_MOTIVO || codigo == CobroConTerminal.CODIGO_TURNO_CERRADO -> {
                pinExigido = pinExigido + id
                (e as? ApiException)?.message ?: CobroConTerminal.SERVIDOR_PIDE_PIN
            }
            http == 404 -> CobroConTerminal.NO_SE_PUEDE_ANOTAR
            // No la acepta tal como se anotó: reintentar cada 30 s no lo arregla. Queda en el Corte para el gerente.
            http == 400 && solo -> {
                devoluciones.marcarRechazada(id)
                CobroConTerminal.NO_SE_PUDO_REGISTRAR_ESTA
            }
            CobroConTerminal.esPasajero(e) -> CobroConTerminal.SIN_SENAL_PARA_REGISTRAR
            else -> (e as? ApiException)?.message ?: CobroConTerminal.NO_SE_PUEDE_ANOTAR
        }
    }

    /** Ya se devolvió y falta registrarla: el gerente puede hacerlo desde el Corte. */
    fun faltaAvisarConPin(d: DevolucionPendiente) =
        d.clientSaleId != null && (d.porAvisar || (d.porRegistrar ?: 0.0) > 0.004)

    /** «Avisar al servidor»: aquí solo se anota, con motivo y PIN de gerente; el dinero ya se entregó. */
    fun avisarConPin(id: String, motivo: String, pin: String) {
        if (devolviendo) return
        errorDevolver = null
        val d = devoluciones.leer().firstOrNull { it.id == id && faltaAvisarConPin(it) } ?: return
        val porque = motivo.trim()
        val clave = pin.trim()
        if (porque.isEmpty() || clave.isEmpty()) {
            errorDevolver = CobroConTerminal.ESCRIBE_MOTIVO_Y_PIN
            return
        }
        // El API ya la tiene: se registra sin asentar dinero nuevo.
        val venta = d.clientSaleId
        if ((d.porRegistrar ?: 0.0) > 0.004 && venta != null) {
            registrarEnCaja(venta, porque, clave)
            return
        }
        val lista = devoluciones.prepararEnvio(id, d.delCajon, d.montoTecleado) ?: return
        devolviendo = true
        viewModelScope.launch {
            try {
                val r = enviarDevolucion(lista, lista.referenciaDevolucion.orEmpty(), porque, clave)
                devoluciones.porAvisar(id, false)
                trasDevolver(lista, r, paraElGerente = true)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (e !is SesionAjena && sesionPropia()) errorDevolver = rechazoDelAviso(id, e)
            } finally {
                devolviendo = false
                refrescarDevoluciones()
            }
        }
    }

    /** «Lo resuelve el gerente»: la caja sigue vendiendo; el caso queda en el Corte. */
    fun dejarAlGerente(id: String) {
        devoluciones.dejarAlGerente(id)
        refrescarDevoluciones()
    }

    /** Desde el Corte: anotar la devolución de un caso que se había dejado al gerente. */
    fun retomarDevolucion(id: String) {
        devoluciones.retomar(id)
        refrescarDevoluciones()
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
        avisoDeCobro = null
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
        if (cobroSinConfirmar() || cobroAbierto != null) return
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
                            // Con la terminal de por medio los vuelve a apartar el servidor, los mismos: otros estorbarían.
                            if (cobroAbierto != null) break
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
                    {
                        sigue ?: api.apartar(terminalId, sessionId, eventId, offerId, n, asientosIds, apartadosDeLaHoja)
                            .also(::recordarButacas)
                            .copy(venta = venta)
                    },
                    ::devolverlo,
                )
            } ?: return false
            apartadosDeLaHoja = (apartadosDeLaHoja + a.holdIds).distinct().takeLast(100)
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
        // Ya va en la cola con su clave: la aclara el envío.
        intento?.let { sinRespuesta.aclarar(listOf(it.second)) }
        enviadaSinConfirmar = null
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
        ventasDelServidor.firstOrNull {
            it.clientSaleId == clientSaleId &&
                (it.estado == EstadoDeVenta.REGISTRADA || it.estado == EstadoDeVenta.DEVUELTA || it.sinCobro)
        }?.let {
            quitarRevisada(it)
            return
        }
        // El servidor no se entera de esto: queda anotada como devuelta para que nadie la devuelva otra vez.
        val monto = (v.revisionEfectiva()?.conflicto() as? ConflictoDeCobro.PorDevolver)?.monto ?: v.total
        val ahora = isoDeMomento(System.currentTimeMillis())
        val abierta = devoluciones.leer().firstOrNull { it.clientSaleId == v.clientSaleId && it.devueltoIso == null }
        if (abierta != null) {
            if (!devoluciones.marcarEntregada(abierta.id, null, ahora, porAvisar = true, turno = turno?.sessionId)) {
                errorPorRevisar = clientSaleId to CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
                return
            }
        } else {
            val guardada = devoluciones.agregarConfirmado(
                DevolucionPendiente(
                    id = v.clientSaleId, publicId = null, monto = monto, efectivo = monto, tarjeta = 0.0, moneda = "MXN",
                    origen = OrigenDeDevolucion.SERVIDOR, creadaIso = ahora, clientSaleId = v.clientSaleId,
                    terminalId = v.terminalId, sessionId = v.sessionId, devueltoIso = ahora, porAvisar = true,
                    cajeroId = userId, motivo = CobroConTerminal.RESUELTA_EN_CAJA, lugares = v.resumen,
                    devueltaEnTurno = turno?.sessionId,
                ),
            )
            // Sin quedar escrita no sale de la lista.
            if (!guardada) {
                errorPorRevisar = clientSaleId to CobroConTerminal.NO_SE_GUARDO_LA_DEVOLUCION
                return
            }
        }
        refrescarDevoluciones()
        cola.quitar(v.clientSaleId)
        if (errorPorRevisar?.first == clientSaleId) errorPorRevisar = null
        refrescarCola()
        registrarAnotados(REINTENTO_ANOTADAS_MS)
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
        reanudarCobros()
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
        viewModelScope.launch { cargarVentasDelServidor() }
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
        // Último intento antes de contar: lo que se registre ya no queda anotado.
        registrarAnotados()
        viewModelScope.launch { cargarVentasDelServidor() }
    }

    fun cancelarCierre() {
        if (cerrando) return
        hojaCierre = false
        errorCierre = null
    }

    /** ¿El descuadre pide el PIN del gerente? Lo decide el umbral que manda el servidor. */
    fun cierreNecesitaPin(contado: Double): Boolean {
        val conCobros = sinRegistrarAlCerrar > 0
        val r = (resumen as? CargaPersonal.Listo)?.datos ?: return pedirPin || conCobros
        return pedirPin || conCobros || Math.abs(redondear2(contado - r.efectivoEsperado)) > r.umbralPin
    }

    fun cerrarTurno(contado: Double, pin: String) {
        val s = turno ?: return
        if (cerrando) return
        cerrando = true
        errorCierre = null
        viewModelScope.launch {
            try {
                // Lo que el servidor tenga del turno manda: se mira antes de decidir qué queda anotado.
                val revisado = cargarVentasDelServidor()
                if (!revisado && pin.isBlank()) {
                    pedirPin = true
                    errorCierre = CobroConTerminal.SIN_REVISAR_EN_SERVIDOR
                    return@launch
                }
                val cobrados = cobrosPorReportar()
                val casos = casosDeEsteCorte()
                val soloEnServidor = sinRegistrarSoloEnServidor
                if ((cobrados.isNotEmpty() || casos.isNotEmpty() || soloEnServidor.isNotEmpty()) && pin.isBlank()) {
                    pedirPin = true
                    errorCierre = CobroConTerminal.FALTA_EL_PIN_PARA_CERRAR
                    return@launch
                }
                val cierre = api.cerrarTurno(
                    s.sessionId, userId, contado, pin.takeIf { it.isNotBlank() },
                    ventasParaElCorte(cobrados, casos, userId, soloEnServidor), sinLeer = !revisado,
                )
                anotarEnElCorte(cobrados, casos)
                cierreMostrado = cierre
                olvidarElTurno()
            } catch (e: CancellationException) {
                throw e
            } catch (e: ApiException) {
                if (e.code == 400 && e.message.contains("ya está cerrado", ignoreCase = true)) {
                    // Se perdió la respuesta o lo cerró alguien más: la caja sigue. Lo guardado no se da por reportado.
                    olvidarElTurno()
                    avisarDeAnotado(CobroConTerminal.TURNO_YA_CERRADO)
                } else if (CobroConTerminal.codigoDe(e) == CobroConTerminal.CODIGO_CORTE_CAMBIO) {
                    // Se anotó una devolución mientras cerraba: el turno sigue abierto y se enseñan las cifras nuevas.
                    errorCierre = CobroConTerminal.CORTE_CAMBIO
                    cargarResumen()
                } else if (CobroConTerminal.codigoDe(e) == CobroConTerminal.CODIGO_PIN_GERENTE) {
                    pedirPin = true
                    errorCierre = CobroConTerminal.CIERRE_CON_POR_REGISTRAR
                } else if (e.code == 403 && e.message.contains("PIN", ignoreCase = true)) {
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

    private fun olvidarElTurno() {
        ventasDelServidor = emptyList()
        local.borrarTurno(userId)
        hojaCierre = false
        turno = null
        funciones = CargaPersonal.Cargando
        resumen = CargaPersonal.Cargando
        exito = null
        cotizacion = Cotizacion.Nada
        zonaId = null
        funcionId = null
        limpiarExtrasDeVenta()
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
