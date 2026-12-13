package mx.boletera.mobile.ui.puerta

import android.content.Context
import android.os.SystemClock
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.taquilla.Retroalimentacion
import mx.boletera.mobile.ui.taquilla.Tono
import java.io.File

/** Veredicto que se está enseñando en la hoja grande (el `id` distingue un escaneo de otro). */
data class VeredictoVisible(val id: Long, val resultado: ResultadoPuerta)

/** Un renglón del historial de los últimos escaneos. */
data class RegistroEscaneo(val id: Long, val ms: Long, val resultado: ResultadoPuerta)

/** La lista de boletos del evento para trabajar sin señal. */
sealed interface EstadoLista {
    data object SinDescargar : EstadoLista
    data class Descargando(val cargados: Int) : EstadoLista
    data class Lista(val meta: MetaManifiesto) : EstadoLista
    data class Falla(val mensaje: String, val meta: MetaManifiesto?) : EstadoLista
}

/** Cuántos escaneos se recuerdan en el historial de la puerta. */
const val ESCANEOS_EN_HISTORIAL = 20

/**
 * Estado de la puerta. Vive en un ViewModel: abrir el perfil o girar el teléfono no pierde
 * la función elegida ni el modo (Entrada/Salida).
 */
class PuertaViewModel(
    private val contexto: Context,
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

    /** Los últimos 20 escaneos, el más nuevo primero: para revisar un veredicto que se pasó. */
    var historial by mutableStateOf<List<RegistroEscaneo>>(emptyList())
        private set
    var escaneos by mutableIntStateOf(0)
        private set
    var entradas by mutableIntStateOf(0)
        private set
    var salidas by mutableIntStateOf(0)
        private set
    var rechazos by mutableIntStateOf(0)
        private set

    // ── Sin señal ──

    /** La UI avisa si hay red (ConnectivityManager). Sin red se valida en el teléfono si hay lista. */
    var hayRed by mutableStateOf(true)
        private set
    var lista by mutableStateOf<EstadoLista>(EstadoLista.SinDescargar)
        private set

    /** Escaneos hechos sin señal que todavía no llegan al servidor. */
    var pendientes by mutableIntStateOf(0)
        private set
    var conflictos by mutableStateOf<List<ConflictoSync>>(emptyList())
        private set
    var sincronizando by mutableStateOf(false)
        private set
    private var validador: ValidadorLocal? = null
    private var trabajoDeLista: Job? = null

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
        eventoId?.let { prepararSinRed(it) }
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
        validador = null
        lista = EstadoLista.SinDescargar
        pendientes = 0
        conflictos = emptyList()
        if (id != null) prepararSinRed(id)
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
                var r: ResultadoPuerta
                if (!hayRed && validador != null) {
                    // Sin señal y con la lista en el teléfono: se valida ahí mismo, sin esperar a que se acabe el tiempo.
                    r = validarEnElTelefono(limpio)
                } else {
                    r = api.escanear(limpio, evento, modo)
                    if (r is ResultadoPuerta.Aviso && r.tipo == TipoErrorPersonal.SIN_SENAL && validador != null) {
                        // La señal cayó a medio escaneo: se sigue con la lista del teléfono.
                        r = validarEnElTelefono(limpio)
                    }
                }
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

    /** Solo en la versión de pruebas: «demo:pase», «demo:rechazo» y «demo:aviso» enseñan cada veredicto sin cámara. */
    fun leidoDeDemostracion(texto: String): Boolean {
        val t = texto.trim().lowercase()
        if (!t.startsWith("demo:")) return false
        val r: ResultadoPuerta = when (t.removePrefix("demo:")) {
            "pase" -> ResultadoPuerta.Pase(
                AccionPuerta.ENTRADA,
                PuertaBoleto("BT-7K2M9", "Cielo 301", "C", "14", "Final Regional", "Ana López Pérez", "General", null, "Credencial INAPAM vigente"),
            )
            "rechazo" -> ResultadoPuerta.Rechazo(
                "YA ENTRÓ",
                "Este boleto ya se usó hace 4 min.",
                "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                "BT-7K2M9",
                yaEntro = true,
            )
            "aviso" -> ResultadoPuerta.Aviso("SIN SEÑAL", "No se pudo validar el boleto. No se marcó. Vuelve a escanear.", TipoErrorPersonal.SIN_SENAL)
            "sinred" -> ResultadoPuerta.Pase(
                AccionPuerta.ENTRADA,
                PuertaBoleto("cm4x9k2p7", null, null, null, null, null, null, null, null),
                sinRed = true,
            )
            else -> return false
        }
        mostrar(r)
        return true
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
            if (r.accion == AccionPuerta.SALIDA) salidas++ else entradas++
        }
        if (r is ResultadoPuerta.Rechazo) rechazos++
        if (r !is ResultadoPuerta.Aviso) escaneos++
        val id = ++contadorVeredictos
        veredicto = VeredictoVisible(id, r)
        historial = (listOf(RegistroEscaneo(id, System.currentTimeMillis(), r)) + historial).take(ESCANEOS_EN_HISTORIAL)
        // Sonido y vibración distintos por resultado: se reconocen sin mirar la pantalla.
        when (r) {
            is ResultadoPuerta.Pase -> {
                Retroalimentacion.sonar(contexto, Tono.PASE)
                Retroalimentacion.vibrar(contexto, longArrayOf(0, 90))
            }
            is ResultadoPuerta.Rechazo -> {
                Retroalimentacion.sonar(contexto, Tono.RECHAZO)
                Retroalimentacion.vibrar(contexto, longArrayOf(0, 260, 120, 260, 120, 420))
            }
            is ResultadoPuerta.Aviso -> {
                Retroalimentacion.sonar(contexto, Tono.AVISO)
                Retroalimentacion.vibrar(contexto, longArrayOf(0, 120, 100, 120))
            }
        }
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

    // ───────────── Sin señal ─────────────

    private fun carpetaDe(evento: String) = File(contexto.filesDir, "puerta-sinred/$userId/${evento.filter { it.isLetterOrDigit() || it == '-' || it == '_' }}")

    /** Carga lo que ya hay en el teléfono para esa función y, con señal, trae la lista al día. */
    private fun prepararSinRed(evento: String) {
        trabajoDeLista?.cancel()
        trabajoDeLista = viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { cargarDeDisco(evento) }
                if (hayRed) {
                    sincronizarCola(evento)
                    actualizarLista(evento, forzar = false)
                }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
                // Sin lista local sigue funcionando en línea.
            }
        }
    }

    private fun cargarDeDisco(evento: String) {
        val almacen = AlmacenSinRed(carpetaDe(evento))
        val meta = almacen.meta()
        if (meta != null && meta.eventId == evento) {
            val v = ValidadorLocal(evento, almacen.cargarLista())
            v.aplicar(almacen.registro())
            validador = v
            lista = EstadoLista.Lista(meta)
        }
        pendientes = almacen.cola().size
        conflictos = almacen.conflictos()
    }

    /** La UI avisa cuando la señal sube o baja. Al volver la señal se manda la cola y se refresca la lista. */
    fun cambioDeRed(hay: Boolean) {
        val antes = hayRed
        hayRed = hay
        val evento = eventoId ?: return
        if (hay && !antes) {
            trabajoDeLista?.cancel()
            trabajoDeLista = viewModelScope.launch {
                try {
                    sincronizarCola(evento)
                    actualizarLista(evento, forzar = false)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                }
            }
        }
    }

    /** Botón «Actualizar lista» / «Sincronizar ahora». */
    fun actualizarListaAhora() {
        val evento = eventoId ?: return
        if (!hayRed) return
        trabajoDeLista?.cancel()
        trabajoDeLista = viewModelScope.launch {
            try {
                sincronizarCola(evento)
                actualizarLista(evento, forzar = true)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
            }
        }
    }

    /** Descarga la lista del evento (varias páginas) y la guarda. La que ya está se conserva si falla. */
    private suspend fun actualizarLista(evento: String, forzar: Boolean) {
        val actual = (lista as? EstadoLista.Lista)?.meta
        // Una lista de menos de 20 minutos no se vuelve a bajar al cambiar de pestaña o de señal.
        if (!forzar && actual != null && System.currentTimeMillis() - actual.descargadoMs < 20 * 60_000L) return
        // Lo escaneado sin señal debe haber llegado al servidor antes de reemplazar la lista.
        if (pendientes > 0) return
        lista = EstadoLista.Descargando(0)
        try {
            val almacen = AlmacenSinRed(carpetaDe(evento))
            val todas = ArrayList<EntradaManifiesto>()
            var cursor: String? = null
            var emitido: String? = null
            var completa = false
            for (pagina in 0 until 60) {
                val p = api.paginaDeLista(evento, cursor)
                todas += p.entradas
                emitido = p.emitido ?: emitido
                lista = EstadoLista.Descargando(todas.size)
                cursor = p.siguiente
                if (cursor == null) {
                    completa = true
                    break
                }
            }
            val meta = MetaManifiesto(evento, emitido, System.currentTimeMillis(), todas.size, completa)
            withContext(Dispatchers.IO) {
                almacen.guardarLista(todas.asSequence(), meta)
                almacen.reiniciarRegistro()
            }
            if (evento == eventoId) {
                validador = ValidadorLocal(evento, todas.associateBy { it.id })
                lista = EstadoLista.Lista(meta)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val previa = (validador != null) && actual != null
            lista = if (previa) EstadoLista.Lista(actual!!) else EstadoLista.Falla(avisoDe(e, "No se pudo descargar la lista.").mensaje, actual)
        }
    }

    /** Manda al servidor lo escaneado sin señal. Si falla, la cola queda como estaba. */
    private suspend fun sincronizarCola(evento: String) {
        if (sincronizando) return
        val almacen = AlmacenSinRed(carpetaDe(evento))
        val cola = withContext(Dispatchers.IO) { almacen.cola() }
        if (cola.isEmpty()) {
            pendientes = 0
            return
        }
        sincronizando = true
        try {
            for (lote in partirEnLotes(cola)) {
                val r = api.sincronizar(lote)
                withContext(Dispatchers.IO) {
                    almacen.quitarDeCola(lote.size)
                    almacen.anotarConflictos(r.conflictos)
                }
                pendientes = (pendientes - lote.size).coerceAtLeast(0)
                if (r.conflictos.isNotEmpty()) conflictos = withContext(Dispatchers.IO) { almacen.conflictos() }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            avisoDe(e, "No se pudo sincronizar.")
        } finally {
            sincronizando = false
            pendientes = withContext(Dispatchers.IO) { almacen.cola().size }
        }
    }

    /** Valida con la lista del teléfono y, si el boleto pasó, lo deja en la cola para sincronizar. */
    private suspend fun validarEnElTelefono(texto: String): ResultadoPuerta {
        val evento = eventoId ?: return ResultadoPuerta.Aviso("SIN SEÑAL", MENSAJE_SIN_SENAL, TipoErrorPersonal.SIN_SENAL)
        val v = validador ?: return ResultadoPuerta.Aviso("SIN SEÑAL", MENSAJE_SIN_SENAL, TipoErrorPersonal.SIN_SENAL)
        val res = v.validar(texto, modo, System.currentTimeMillis())
        res.escaneo?.let { e ->
            withContext(Dispatchers.IO) { AlmacenSinRed(carpetaDe(evento)).anotar(e) }
            pendientes += 1
        }
        return res.resultado
    }

    fun descartarConflictos() {
        val evento = eventoId ?: return
        conflictos = emptyList()
        viewModelScope.launch(Dispatchers.IO) { AlmacenSinRed(carpetaDe(evento)).limpiarConflictos() }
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
