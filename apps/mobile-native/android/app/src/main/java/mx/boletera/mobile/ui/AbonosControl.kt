package mx.boletera.mobile.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.Abono
import mx.boletera.mobile.data.AbonoComprado
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.CatalogoAbonos
import mx.boletera.mobile.data.CompraAbono
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.EstadoCompraAbono
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.combinarCompraAbono
import mx.boletera.mobile.data.debeAbrirBanco
import mx.boletera.mobile.data.metodosDeAbono
import mx.boletera.mobile.data.seguirEsperandoPago

/** Lo que enseña «Abonos de temporada»: la venta de la organización y «Mis abonos». */
data class AbonosUi(
    val cargando: Boolean = true,
    val error: ErrorEquipo? = null,
    /** El API respondió, pero no dijo de qué organización son los abonos. */
    val sinOrganizacion: Boolean = false,
    val catalogo: CatalogoAbonos? = null,
    /** Métodos que el cobro tiene encendidos y que aceptan los abonos. */
    val metodos: List<String> = metodosDeAbono(null),
    val misAbonos: List<AbonoComprado>? = null,
    val cargandoMis: Boolean = false,
    val errorMis: ErrorEquipo? = null,
    val comprando: Boolean = false,
    val errorCompra: String? = null,
)

/** El pago de una compra de abonos: lo último que dijo el API y qué falta por hacer. */
data class PagoAbonoUi(
    val publicId: String? = null,
    val compra: CompraAbono? = null,
    /** Aún no llega la primera lectura. */
    val cargando: Boolean = false,
    /** Falló la lectura: sin compra a la vista es una pantalla de error; con compra, un aviso de «sin señal». */
    val error: ErrorEquipo? = null,
    /** La pantalla del banco ya se abrió una vez para esta compra (no se reabre sola al girar la pantalla). */
    val bancoAbierto: Boolean = false,
    val simulando: Boolean = false,
    val errorSimular: String? = null,
)

/**
 * Lógica de pantalla de los abonos del comprador. No decide precios ni existencias: llama al API y guarda lo que
 * contesta. Vive en el ViewModel de la app (recibe su scope) para sobrevivir a girar la pantalla.
 */
class AbonosControl(
    private val buyer: BuyerApi,
    private val scope: CoroutineScope,
    /** 401: la sesión ya no vale; la app vuelve a Entrar. */
    private val alSesionVencida: () -> Unit,
) {
    private val _ui = MutableStateFlow(AbonosUi())
    val ui: StateFlow<AbonosUi> = _ui.asStateFlow()

    private val _pago = MutableStateFlow(PagoAbonoUi())
    val pago: StateFlow<PagoAbonoUi> = _pago.asStateFlow()

    /** Se pregunta una vez; la organización de la app no cambia mientras está abierta. */
    private var orgSlug: String? = null
    private var trabajo: Job? = null
    private var trabajoMis: Job? = null

    /**
     * Abre «Abonos de temporada»: la venta y «Mis abonos». Con datos ya a la vista se vuelve a pedir en silencio
     * (las existencias cambian) y no se enseña el esqueleto; `forzar` (Reintentar) empieza de cero.
     */
    fun cargar(forzar: Boolean = false) {
        val enSilencio = !forzar && _ui.value.catalogo != null
        trabajo?.cancel()
        if (!enSilencio) _ui.update { it.copy(cargando = true, error = null, sinOrganizacion = false) }
        trabajo = scope.launch {
            try {
                val slug = orgSlug ?: buyer.slugDeOrganizacion().also { orgSlug = it }
                if (slug == null) {
                    if (!enSilencio) _ui.update { it.copy(cargando = false, sinOrganizacion = true) }
                    return@launch
                }
                val catalogo = buyer.abonosPublicos(slug)
                val config = runCatching { buyer.paymentConfig(null) }.getOrNull()
                _ui.update {
                    it.copy(
                        cargando = false,
                        catalogo = catalogo,
                        metodos = metodosDeAbono(config?.methods),
                    )
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Con datos a la vista, un fallo al refrescar no los tapa con un error.
                if (!enSilencio) _ui.update { it.copy(cargando = false, error = clasificarError(e)) }
            }
        }
        cargarMisAbonos()
    }

    fun cargarMisAbonos() {
        trabajoMis?.cancel()
        _ui.update { it.copy(cargandoMis = true, errorMis = null) }
        trabajoMis = scope.launch {
            try {
                val lista = buyer.misAbonos()
                _ui.update { it.copy(cargandoMis = false, misAbonos = lista) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val error = clasificarError(e)
                if (error is ErrorEquipo.SinSesion) alSesionVencida()
                _ui.update { it.copy(cargandoMis = false, errorMis = error) }
            }
        }
    }

    /** Crea la compra; si sale bien, `alCrear` lleva a la pantalla de pago. Un doble toque no la repite. */
    fun comprar(abono: Abono, cantidad: Int, metodo: String, alCrear: (CompraAbono) -> Unit) {
        if (_ui.value.comprando) return
        _ui.update { it.copy(comprando = true, errorCompra = null) }
        scope.launch {
            try {
                val compra = buyer.comprarAbono(abono.id, cantidad, metodo)
                _pago.value = PagoAbonoUi(publicId = compra.publicId, compra = compra)
                _ui.update { it.copy(comprando = false) }
                alCrear(compra)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (e is ApiException && e.code == 401) {
                    _ui.update { it.copy(comprando = false) }
                    alSesionVencida()
                    return@launch
                }
                _ui.update { it.copy(comprando = false, errorCompra = mensajeDeCompra(e)) }
            }
        }
    }

    private fun mensajeDeCompra(e: Throwable): String = when (val error = clasificarError(e)) {
        // 409 («Ya no quedan abonos suficientes») y 400 llegan con el texto del API, que ya está en español.
        is ErrorEquipo.Otro -> if (e is ApiException && (e.code == 409 || e.code == 400)) e.message else error.mensaje
        else -> error.mensaje
    }

    /** Entra a la pantalla de un pago ya creado (desde el catálogo, o al volver a abrir el enlace). */
    fun abrirPago(publicId: String) {
        val actual = _pago.value
        if (actual.publicId == publicId && actual.compra != null) return
        _pago.value = PagoAbonoUi(publicId = publicId, cargando = true)
    }

    /**
     * Pregunta al API cómo va el pago. La pantalla la llama cada 4 s mientras está a la vista y esté pendiente.
     * Cuando el pago queda acreditado, «Mis abonos» se vuelve a pedir.
     */
    suspend fun refrescarPago(publicId: String) {
        try {
            val nueva = buyer.compraDeAbono(publicId)
            val antes = _pago.value.compra
            val compra = combinarCompraAbono(antes, nueva)
            _pago.update { it.copy(publicId = publicId, compra = compra, cargando = false, error = null) }
            if (compra.estado == EstadoCompraAbono.Pagada && antes?.estado != EstadoCompraAbono.Pagada) cargarMisAbonos()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSesionVencida()
            _pago.update { it.copy(cargando = false, error = error) }
        }
    }

    /** ¿Hay que volver a preguntar? Sí mientras el pago esté pendiente o todavía no haya llegado ni una lectura. */
    fun sigueEsperando(): Boolean {
        val p = _pago.value
        val compra = p.compra
        return when {
            compra != null -> seguirEsperandoPago(compra.estado)
            // Sin compra y con un error que reintentar no arregla (no existe, sin sesión): se deja de insistir.
            p.error is ErrorEquipo.SinSesion || p.error is ErrorEquipo.SinPermiso -> false
            p.error is ErrorEquipo.Otro -> false
            else -> true
        }
    }

    /** La dirección del banco, UNA sola vez por compra y solo con tarjeta real; null si no toca abrir nada. */
    fun urlDelBancoPorAbrir(): String? {
        val p = _pago.value
        val compra = p.compra ?: return null
        if (p.bancoAbierto || compra.estado != EstadoCompraAbono.Pendiente || !debeAbrirBanco(compra)) return null
        _pago.update { it.copy(bancoAbierto = true) }
        return compra.redirectUrl
    }

    /** Solo en modo demo: el API da el pago por recibido y se vuelve a leer el estado. */
    fun simularPago() {
        val id = _pago.value.publicId ?: return
        if (_pago.value.simulando) return
        _pago.update { it.copy(simulando = true, errorSimular = null) }
        scope.launch {
            try {
                buyer.simularPagoDeAbono(id)
                _pago.update { it.copy(simulando = false) }
                refrescarPago(id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val texto = when {
                    e is ApiException && e.code == 404 -> "El pago de prueba no está disponible."
                    else -> clasificarError(e).mensaje
                }
                _pago.update { it.copy(simulando = false, errorSimular = texto) }
                if (e is ApiException && e.code == 401) alSesionVencida()
            }
        }
    }

    /** Sale de la pantalla de pago. */
    fun cerrarPago() {
        _pago.value = PagoAbonoUi()
    }

    /** Al cerrar sesión: «Mis abonos» y el pago en curso son de esa cuenta y no se quedan a la vista de la siguiente. */
    fun limpiar() {
        trabajo?.cancel()
        trabajoMis?.cancel()
        _ui.value = AbonosUi()
        _pago.value = PagoAbonoUi()
    }

    fun limpiarErrorDeCompra() {
        _ui.update { it.copy(errorCompra = null) }
    }
}
