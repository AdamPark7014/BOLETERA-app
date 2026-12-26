package mx.boletera.mobile.ui

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.CompraAbono
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.EstadoCompraAbono
import mx.boletera.mobile.data.MembresiaApi
import mx.boletera.mobile.data.MisMembresias
import mx.boletera.mobile.data.PlanDeMembresia
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.combinarCompraAbono
import mx.boletera.mobile.data.debeAbrirBanco
import mx.boletera.mobile.data.metodosDeAbono
import mx.boletera.mobile.data.seguirEsperandoPago

/** Lo que enseña «Membresía»: los planes, lo que ya tiene la cuenta y cómo se puede pagar. */
data class MembresiaUi(
    val cargando: Boolean = true,
    val error: ErrorEquipo? = null,
    /** null = todavía no se lee; vacía = no hay planes a la venta (o no se supo de qué organización). */
    val planes: List<PlanDeMembresia>? = null,
    val mias: MisMembresias? = null,
    val metodos: List<String> = metodosDeAbono(null),
    val comprando: Boolean = false,
    val errorCompra: String? = null,
)

/**
 * Lógica de pantalla de la membresía. Igual que `AbonosControl`: no decide precios ni cupos, vive en el ViewModel (recibe su scope) y el
 * pago pasa por el mismo camino (`payments/config`, la página del banco una sola vez y la lectura del estado cada 4 s).
 */
class MembresiaControl(
    private val api: MembresiaApi,
    private val buyer: BuyerApi,
    private val scope: CoroutineScope,
    private val alSesionVencida: () -> Unit,
) {
    private val _ui = MutableStateFlow(MembresiaUi())
    val ui: StateFlow<MembresiaUi> = _ui.asStateFlow()

    private val _pago = MutableStateFlow(PagoAbonoUi())
    val pago: StateFlow<PagoAbonoUi> = _pago.asStateFlow()

    private var orgSlug: String? = null
    private var trabajo: Job? = null

    /** Con planes a la vista se vuelve a pedir en silencio; `forzar` (Reintentar) empieza de cero. */
    fun cargar(forzar: Boolean = false) {
        val enSilencio = !forzar && _ui.value.planes != null
        trabajo?.cancel()
        _ui.update { if (enSilencio) it.copy(errorCompra = null) else it.copy(cargando = true, error = null, errorCompra = null) }
        trabajo = scope.launch {
            try {
                val slug = orgSlug ?: buyer.slugDeOrganizacion().also { orgSlug = it }
                val planes = if (slug == null) emptyList() else api.planes(slug)
                // Lo propio dice qué plan está vigente: si no se puede leer, los planes se enseñan igual y el API pone el límite al comprar.
                val mias = try {
                    api.mias()
                } catch (e: ApiException) {
                    if (e.code == 401) alSesionVencida()
                    _ui.value.mias
                } catch (e: java.io.IOException) {
                    _ui.value.mias
                }
                val config = runCatching { buyer.paymentConfig(null) }.getOrNull()
                _ui.update { it.copy(cargando = false, error = null, planes = planes, mias = mias, metodos = metodosDeAbono(config?.methods)) }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                if (!enSilencio) _ui.update { it.copy(cargando = false, error = clasificarError(e)) }
            }
        }
    }

    /** Crea la compra; si sale bien, `alCrear` lleva a la pantalla de pago. Un doble toque no la repite. */
    fun comprar(plan: PlanDeMembresia, metodo: String, alCrear: (CompraAbono) -> Unit) {
        if (_ui.value.comprando) return
        _ui.update { it.copy(comprando = true, errorCompra = null) }
        scope.launch {
            try {
                val compra = api.comprar(plan.id, metodo)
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
                // 409 («Ya tienes este plan vigente hasta el…», «El plan no tiene cupo») y 400 llegan con el texto del API, en español.
                val texto = if (e is ApiException && (e.code == 409 || e.code == 400)) e.message else clasificarError(e).mensaje
                _ui.update { it.copy(comprando = false, errorCompra = texto) }
            }
        }
    }

    fun limpiarErrorDeCompra() = _ui.update { it.copy(errorCompra = null) }

    fun abrirPago(publicId: String) {
        val actual = _pago.value
        if (actual.publicId == publicId && actual.compra != null) return
        _pago.value = PagoAbonoUi(publicId = publicId, cargando = true)
    }

    suspend fun refrescarPago(publicId: String) {
        try {
            val nueva = api.compra(publicId)
            val antes = _pago.value.compra
            val compra = combinarCompraAbono(antes, nueva)
            _pago.update { it.copy(publicId = publicId, compra = compra, cargando = false, error = null) }
            if (compra.estado == EstadoCompraAbono.Pagada && antes?.estado != EstadoCompraAbono.Pagada) cargar()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            val error = clasificarError(e)
            if (error is ErrorEquipo.SinSesion) alSesionVencida()
            _pago.update { it.copy(cargando = false, error = error) }
        }
    }

    /** Sí mientras el pago esté pendiente o no haya llegado ninguna lectura; con un error que insistir no arregla, no. */
    fun sigueEsperando(): Boolean {
        val p = _pago.value
        val compra = p.compra ?: return p.error == null || p.error is ErrorEquipo.SinSenal
        return seguirEsperandoPago(compra.estado)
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
                api.simularPago(id)
                _pago.update { it.copy(simulando = false) }
                refrescarPago(id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                val texto = if (e is ApiException && e.code == 404) "El pago de prueba no está disponible." else clasificarError(e).mensaje
                _pago.update { it.copy(simulando = false, errorSimular = texto) }
                if (e is ApiException && e.code == 401) alSesionVencida()
            }
        }
    }

    fun cerrarPago() {
        _pago.value = PagoAbonoUi()
    }

    /** Al cerrar sesión: lo propio y el pago en curso no se quedan a la vista de la siguiente cuenta. */
    fun limpiar() {
        trabajo?.cancel()
        _ui.value = MembresiaUi()
        _pago.value = PagoAbonoUi()
    }
}
