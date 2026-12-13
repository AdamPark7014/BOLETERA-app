package mx.boletera.mobile.ui.puerta

import android.content.Context
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.*

/** Veredicto que se está enseñando en la hoja grande (el `id` distingue un escaneo de otro). */
data class VeredictoVisible(val id: Long, val resultado: ResultadoPuerta)

/**
 * Estado de la puerta. Vive en un ViewModel: abrir el perfil o girar el teléfono no pierde
 * la función elegida ni el modo (Entrada/Salida).
 */
class PuertaViewModel(
    contexto: Context,
    apiClient: ApiClient,
    private val session: SessionStore,
) : ViewModel() {

    private val api = PuertaApi(apiClient)
    private val local = PuertaLocal(contexto)
    private val userId: String = session.userId().orEmpty()
    private val antirrebote = AntirrebotePuerta()
    private var contadorVeredictos = 0L

    var sesionVencida by mutableStateOf(false)
        private set

    // ── Función y modo ──

    var funciones by mutableStateOf<CargaPersonal<List<PosFuncion>>>(CargaPersonal.Cargando)
        private set
    var eventoId by mutableStateOf<String?>(local.eventoElegido(userId))
        private set
    var modo by mutableStateOf(local.modo(userId))
        private set

    // ── Escaneo ──

    var validando by mutableStateOf(false)
        private set
    var veredicto by mutableStateOf<VeredictoVisible?>(null)
        private set

    // ── En vivo ──

    var enVivo by mutableStateOf<CargaPersonal<PuertaEnVivo>>(CargaPersonal.Cargando)
        private set

    /** Aforo dentro: lo último del servidor, ajustado en el momento con cada entrada o salida. */
    var dentro by mutableStateOf<Int?>(null)
        private set

    // ── Buscar ──

    var consulta by mutableStateOf("")
    var busqueda by mutableStateOf<CargaPersonal<List<PuertaBoletoBuscado>>?>(null)
        private set
    var porAdmitir by mutableStateOf<PuertaBoletoBuscado?>(null)
        private set
    var admitiendo by mutableStateOf(false)
        private set
    var errorAdmision by mutableStateOf<String?>(null)
        private set

    init {
        cargarFunciones()
    }

    private fun marcarSesion(r: ResultadoPuerta) {
        if (r is ResultadoPuerta.Aviso && r.tipo == TipoErrorPersonal.SESION_VENCIDA) sesionVencida = true
    }

    private fun avisoDe(e: Throwable, porOmision: String): ErrorPersonal {
        val err = errorParaPersonal(e, porOmision)
        if (err.tipo == TipoErrorPersonal.SESION_VENCIDA) sesionVencida = true
        return err
    }

    // ───────────── Función ─────────────

    fun cargarFunciones() {
        if (funciones !is CargaPersonal.Listo) funciones = CargaPersonal.Cargando
        viewModelScope.launch {
            try {
                val lista = api.funciones()
                funciones = CargaPersonal.Listo(lista)
                // La función guardada pudo terminar o cambiarse de organización: si ya no está, se vuelve a elegir.
                if (eventoId != null && lista.none { it.id == eventoId }) elegirFuncion(null)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (funciones is CargaPersonal.Listo) return@launch
                funciones = CargaPersonal.Falla(avisoDe(e, "No se pudieron cargar las funciones."))
            }
        }
    }

    fun funcionActual(): PosFuncion? =
        (funciones as? CargaPersonal.Listo)?.datos?.firstOrNull { it.id == eventoId }

    fun elegirFuncion(id: String?) {
        eventoId = id
        local.guardarEvento(userId, id)
        enVivo = CargaPersonal.Cargando
        dentro = null
        busqueda = null
        consulta = ""
        veredicto = null
        antirrebote.olvidar()
    }

    fun cambiarModo(nuevo: ModoPuerta) {
        modo = nuevo
        local.guardarModo(userId, nuevo)
        antirrebote.olvidar()
    }

    // ───────────── Escanear ─────────────

    /** Lectura de la cámara. Lo ya leído hace menos de 3 s se ignora; uno distinto pasa. */
    fun leido(texto: String) {
        val evento = eventoId ?: return
        val limpio = texto.trim()
        if (limpio.isEmpty() || validando) return
        if (!antirrebote.permite(limpio, SystemClock.elapsedRealtime())) return
        validando = true
        viewModelScope.launch {
            try {
                val r = api.escanear(limpio, evento, modo)
                mostrar(r)
                // Si falló la señal el boleto no se marcó: se puede volver a leer de inmediato.
                if (r is ResultadoPuerta.Aviso) antirrebote.olvidar()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                antirrebote.olvidar()
                mostrar(
                    ResultadoPuerta.Aviso(
                        "NO SE PUDO VALIDAR",
                        "Algo falló al validar. El boleto no se marcó. Vuelve a escanear.",
                        TipoErrorPersonal.OTRO,
                    ),
                )
            } finally {
                validando = false
            }
        }
    }

    private fun mostrar(r: ResultadoPuerta) {
        marcarSesion(r)
        if (r is ResultadoPuerta.Pase) {
            // El contador sube o baja al instante; el servidor lo confirma en el siguiente refresco.
            val actual = dentro
            if (actual != null) {
                dentro = when (r.accion) {
                    AccionPuerta.SALIDA -> (actual - 1).coerceAtLeast(0)
                    else -> actual + 1
                }
            }
        }
        veredicto = VeredictoVisible(++contadorVeredictos, r)
    }

    fun descartarVeredicto(id: Long) {
        if (veredicto?.id == id) veredicto = null
    }

    // ───────────── En vivo ─────────────

    fun refrescarEnVivo() {
        val evento = eventoId ?: return
        viewModelScope.launch {
            try {
                val v = api.enVivo(evento)
                if (evento != eventoId) return@launch
                enVivo = CargaPersonal.Listo(v)
                dentro = v.dentro
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (enVivo !is CargaPersonal.Listo) enVivo = CargaPersonal.Falla(avisoDe(e, "No se pudo cargar el conteo en vivo."))
            }
        }
    }

    // ───────────── Buscar ─────────────

    fun buscar() {
        val evento = eventoId ?: return
        val q = consulta.trim()
        if (q.length < 2) return
        busqueda = CargaPersonal.Cargando
        viewModelScope.launch {
            try {
                busqueda = CargaPersonal.Listo(api.buscar(evento, q))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                busqueda = CargaPersonal.Falla(avisoDe(e, "No se pudo buscar. Inténtalo de nuevo."))
            }
        }
    }

    fun pedirAdmision(boleto: PuertaBoletoBuscado) {
        errorAdmision = null
        porAdmitir = boleto
    }

    fun cancelarAdmision() {
        if (admitiendo) return
        porAdmitir = null
        errorAdmision = null
    }

    fun admitir(nombreConfirmado: String) {
        val evento = eventoId ?: return
        val boleto = porAdmitir ?: return
        if (admitiendo || nombreConfirmado.isBlank()) return
        admitiendo = true
        errorAdmision = null
        viewModelScope.launch {
            try {
                val r = api.admitirManual(evento, boleto.id, nombreConfirmado, modo)
                when (r) {
                    is ResultadoPuerta.Aviso -> {
                        marcarSesion(r)
                        errorAdmision = r.detalle
                    }
                    else -> {
                        porAdmitir = null
                        mostrar(r)
                        if (r is ResultadoPuerta.Pase) {
                            // Ya entró: la búsqueda se refresca para que el estado del boleto quede al día.
                            buscar()
                        }
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                errorAdmision = avisoDe(e, "No se pudo registrar. Inténtalo de nuevo.").mensaje
            } finally {
                admitiendo = false
            }
        }
    }

    class Factory(
        private val contexto: Context,
        private val api: ApiClient,
        private val session: SessionStore,
    ) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T =
            PuertaViewModel(contexto.applicationContext, api, session) as T
    }
}
