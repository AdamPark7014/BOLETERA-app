package mx.boletera.mobile.ui.puerta

import mx.boletera.mobile.data.Aparato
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
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.taquilla.Retroalimentacion
import mx.boletera.mobile.ui.taquilla.Tono
import java.io.File

/**
 * Veredicto que se está enseñando a pantalla completa (el `id` distingue un escaneo de otro). `codigoLeido` es lo que leyó la
 * cámara: si SIGUE a la vista mientras el veredicto espera un toque, no cuenta como una lectura nueva.
 */
data class VeredictoVisible(val id: Long, val resultado: ResultadoPuerta, val codigoLeido: String? = null)

/** Un renglón del historial de los últimos escaneos. */
data class RegistroEscaneo(val id: Long, val ms: Long, val resultado: ResultadoPuerta)

/** Una entrada que se quiere deshacer, esperando la confirmación de quien está en la puerta. */
data class PorDeshacer(
    /** Id del boleto si ya se sabe; si no, se busca por su código al confirmar. */
    val ticketId: String?,
    val codigo: String,
    val nombre: String?,
    /** El renglón del historial de este teléfono (para marcarlo «deshecha»), o null. */
    val registroId: Long?,
    /** Se validó en el teléfono sin señal: puede seguir en la cola y entonces basta quitarla de ahí. */
    val sinRed: Boolean,
    /** La marcó este teléfono: baja también sus cifras. Si la marcó otra puerta, solo baja el aforo. */
    val propia: Boolean,
)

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
    // Escáner continuo: un código que sigue a la vista no se vuelve a leer hasta que sale de la cámara.
    private val antirrebote = AntirrebotePuerta(renovarAlVerlo = true)
    private val lectorTeclado = LectorDeTeclado()
    private var vaciadoDelLector: Job? = null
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

    /**
     * La función elegida con su nombre, guardada en el teléfono: sin señal (o mientras baja la lista de funciones) la
     * puerta sigue diciendo cuál es en vez de «Función». G8.
     */
    private var recordada by mutableStateOf(local.funcionRecordada(userId))

    // ── Mi puerta (P1) ──

    /** Las puertas de la función: las que dijo el API o, sin señal, las de la última vez. null = aún no se sabe. */
    var puertas by mutableStateOf<PuertasDelEvento?>(null)
        private set

    /** La puerta que eligió esta persona en esta función: todo escaneo y toda admisión a mano la mandan como `zoneId`. */
    var puertaElegida by mutableStateOf<PuertaElegida?>(null)
        private set
    var hojaDePuerta by mutableStateOf(false)
        private set

    /** El id que se manda como `zoneId`; null si no eligió puerta (o eligió «sin puerta»). */
    val miPuertaId: String? get() = puertaElegida?.id

    /** Con reglas por puerta no se puede dejar sin elegir; sin reglas sí (elegir solo sirve para contar por puerta). */
    val puedeOmitirPuerta: Boolean get() = puertas?.let(ReglasMiPuerta::sePuedeOmitir) ?: true

    /** ¿Vale la pena enseñar el chip de puerta? Con dos o más puertas, o si ya eligió una. */
    val hayQueElegirPuerta: Boolean get() = (puertas?.puertas?.size ?: 0) >= 2 || puertaElegida?.id != null

    // ── Teléfono de supervisión ──

    var telefonoDeSupervision by mutableStateOf(local.telefonoDeSupervision(userId))
        private set

    // ── Deshacer (P4) ──

    var porDeshacer by mutableStateOf<PorDeshacer?>(null)
        private set
    var deshaciendo by mutableStateOf(false)
        private set
    var errorDeshacer by mutableStateOf<String?>(null)
        private set

    /** Renglones del historial cuya entrada ya se deshizo. */
    var deshechos by mutableStateOf<Set<Long>>(emptySet())
        private set

    // ── Escaneo ──

    var validando by mutableStateOf(false)
        private set

    /** «Hay más de un QR a la vista…»: un aviso breve sobre la cámara (no es un veredicto ni entra al historial). */
    var avisoDeCamara by mutableStateOf<String?>(null)
        private set
    private var avisoDeCamaraJob: Job? = null

    /** La cámara vio dos o más boletos distintos a la vez: no se valida ninguno hasta que quede uno solo a la vista. */
    fun variosQrALaVista() {
        if (validando || !ReglasVeredicto.permiteLeerOtro(veredicto?.resultado)) return
        avisoDeCamara = AVISO_VARIOS_QR
        avisoDeCamaraJob?.cancel()
        avisoDeCamaraJob = viewModelScope.launch {
            delay(2_500)
            avisoDeCamara = null
        }
    }
    var veredicto by mutableStateOf<VeredictoVisible?>(null)
        private set

    /** Los últimos 20 escaneos, el más nuevo primero: para revisar un veredicto que se pasó. */
    var historial by mutableStateOf<List<RegistroEscaneo>>(emptyList())
        private set

    // Las cifras de la sesión se leen del teléfono al abrir la función y se guardan con cada escaneo: girar la pantalla,
    // cambiar de perfil o cerrar la app no las pierde, y hay un solo origen para Perfil, En vivo y la cabecera.
    private val cifrasGuardadas = eventoId?.let { local.contadores(userId, it) } ?: ContadoresPuerta.Cero
    var escaneos by mutableIntStateOf(cifrasGuardadas.escaneos)
        private set
    var entradas by mutableIntStateOf(cifrasGuardadas.entradas)
        private set
    var salidas by mutableIntStateOf(cifrasGuardadas.salidas)
        private set
    var rechazos by mutableIntStateOf(cifrasGuardadas.rechazos)
        private set

    /** Escaneos que no marcaron nada (sin señal, «no se pudo validar»): aparte de los rechazos (PU-G5). */
    var avisos by mutableIntStateOf(cifrasGuardadas.avisos)
        private set

    // ── Sin señal ──

    /** La UI avisa si hay red (ConnectivityManager). Sin red se valida en el teléfono si hay lista. */
    var hayRed by mutableStateOf(true)
        private set
    /** La persona ya ocultó el aviso «Las claves se descargan el día del evento» de esta función (A6-PUERTA-04). */
    var avisoDeClavesDescartado by mutableStateOf(false)
        private set

    fun descartarAvisoDeClaves() {
        avisoDeClavesDescartado = true
    }

    var lista by mutableStateOf<EstadoLista>(EstadoLista.SinDescargar)
        private set

    /** Escaneos hechos sin señal que todavía no llegan al servidor. */
    var pendientes by mutableIntStateOf(0)
        private set

    /** Lo de este teléfono que el servidor aún no cuenta, separado en entradas y salidas: En vivo lo suma a las cifras del servidor. */
    var sinConfirmar by mutableStateOf(ConteoDeCola())
        private set
    var conflictos by mutableStateOf<List<ConflictoSync>>(emptyList())
        private set
    var sincronizando by mutableStateOf(false)
        private set

    /** «Se enviaron 12 escaneos»: sale unos segundos tras sincronizar y se va solo. */
    var avisoDeEnvio by mutableStateOf<String?>(null)
        private set
    private var apagadoDelAviso: Job? = null
    private var validador: ValidadorLocal? = null

    /** Escaneos ya anotados en disco (se cuenta en el hilo de la pantalla): al estrenar una lista dice si releer. */
    private var anotaciones = 0
    private var trabajoDeLista: Job? = null

    /** Espera la hora `expiresAt` de las claves y las borra aunque nadie toque la pantalla. */
    private var vigilante: Job? = null

    /** Un cierre a la vez: dos cierres de la misma carpeta no mandan la cola dos veces. */
    private val candadoDeCierre = Mutex()
    private var cierreDeSesion: Job? = null

    // ── En vivo ──

    var enVivo by mutableStateOf<CargaPersonal<PuertaEnVivo>>(CargaPersonal.Cargando)
        private set

    /** Aforo dentro: lo último del servidor, ajustado en el momento con cada entrada o salida. */
    var dentro by mutableStateOf<Int?>(cifrasGuardadas.dentro)
        private set

    // ── Buscar ──

    var consulta by mutableStateOf("")
    var busqueda by mutableStateOf<CargaPersonal<List<PuertaBoletoBuscado>>?>(null)
        private set
    /** Los boletos que se van a dejar pasar con UNA confirmación de identificación (uno, o todos los de una persona). */
    var porAdmitir by mutableStateOf<List<PuertaBoletoBuscado>>(emptyList())
        private set
    var admitiendo by mutableStateOf(false)
        private set
    var errorAdmision by mutableStateOf<String?>(null)
        private set

    init {
        cargarFunciones()
        // Claves vencidas de cualquier función se van al abrir la puerta (y la carpeta de versiones viejas).
        viewModelScope.launch(Dispatchers.IO) { LimpiezaLocal.barrerPuerta(contexto) }
        eventoId?.let {
            prepararSinRed(it)
            cargarPuertas(it)
        }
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
                if (eventoId != null && lista.none { it.id == eventoId }) elegirFuncion(null) else recordarFuncion()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (funciones is CargaPersonal.Listo) return@launch
                funciones = CargaPersonal.Falla(avisoDe(e, "No se pudieron cargar las funciones."))
            }
        }
    }

    /** La función elegida: de la lista que bajó o, si no hay (sin señal), la que el teléfono recuerda. */
    fun funcionActual(): PosFuncion? =
        (funciones as? CargaPersonal.Listo)?.datos?.firstOrNull { it.id == eventoId }
            ?: recordada?.takeIf { it.id == eventoId }?.let { PosFuncion(it.id, it.titulo, it.inicio, it.recinto, emptyList(), emptyList(), zona = it.zona) }

    /** Guarda el nombre de la función elegida para poder enseñarlo sin señal. */
    private fun recordarFuncion() {
        val f = (funciones as? CargaPersonal.Listo)?.datos?.firstOrNull { it.id == eventoId } ?: return
        val r = FuncionRecordada(f.id, f.titulo, f.inicio, f.recinto, f.zona)
        if (r != recordada) {
            recordada = r
            local.guardarFuncionRecordada(userId, r)
        }
    }

    /** Guarda las cifras de esta función: un solo lugar, el teléfono. */
    private fun guardarCifras() {
        val evento = eventoId ?: return
        local.guardarContadores(userId, evento, ContadoresPuerta(escaneos, entradas, salidas, rechazos, dentro, avisos))
    }

    private fun cargarCifras(evento: String?) {
        val c = evento?.let { local.contadores(userId, it) } ?: ContadoresPuerta.Cero
        escaneos = c.escaneos
        entradas = c.entradas
        salidas = c.salidas
        rechazos = c.rechazos
        avisos = c.avisos
        dentro = c.dentro
    }

    fun elegirFuncion(id: String?) {
        val previa = eventoId
        // Lo que se estaba bajando o esperando de la función anterior se corta: no debe guardar nada después de cerrarla.
        val trabajoPrevio = trabajoDeLista
        trabajoPrevio?.cancel()
        vigilante?.cancel()
        eventoId = id
        local.guardarEvento(userId, id)
        if (id == null) {
            recordada = null
            local.guardarFuncionRecordada(userId, null)
        } else {
            recordarFuncion()
        }
        enVivo = CargaPersonal.Cargando
        // Cada función tiene sus cifras; las de la anterior se quedan guardadas con ella.
        if (previa != id) {
            cargarCifras(id)
            historial = emptyList()
        }
        busqueda = null
        consulta = ""
        veredicto = null
        antirrebote.olvidar()
        validador = null
        lista = EstadoLista.SinDescargar
        avisoDeClavesDescartado = false
        pendientes = 0
        sinConfirmar = ConteoDeCola()
        conflictos = emptyList()
        puertas = null
        puertaElegida = null
        hojaDePuerta = false
        porDeshacer = null
        deshechos = emptySet()
        if (previa != null && previa != id) {
            // Cerrar la función: primero sube lo escaneado sin señal y DESPUÉS se borran su lista y sus claves.
            val motivo = if (id == null) MotivoBorrado.CERRAR_FUNCION else MotivoBorrado.OTRA_FUNCION
            viewModelScope.launch {
                trabajoPrevio?.join()
                // Si la persona volvió a esa misma función antes de terminar de cerrarla, su lista nueva no se toca.
                if (eventoId == previa) return@launch
                cerrarCarpetas(listOf(AlmacenSinRed(carpetaDe(previa))), motivo)
            }
        }
        if (id != null) {
            prepararSinRed(id)
            cargarPuertas(id)
        }
    }

    // ───────────── Mi puerta ─────────────

    /** Las puertas de la función (con señal, del API; sin ella, las de la última vez) y la que esta persona ya había elegido. */
    private fun cargarPuertas(evento: String) {
        puertaElegida = local.puertaElegida(userId, evento)
        puertas = local.puertasConocidas(userId, evento)
        ajustarPuerta()
        viewModelScope.launch {
            try {
                val p = api.puertas(evento)
                if (evento != eventoId) return@launch
                puertas = p
                local.guardarPuertasConocidas(userId, evento, p)
                ajustarPuerta()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                // Sin señal o sin permiso para ver las puertas: se sigue con las que se sabían (o sin puertas).
                avisoDe(e, "No se pudieron cargar las puertas.")
            }
        }
    }

    /** Con las puertas a la vista: una sola se toma sola; dos o más se preguntan una vez; la guardada que ya no existe se olvida. */
    private fun ajustarPuerta() {
        val p = puertas ?: return
        val evento = eventoId ?: return
        val vigente = ReglasMiPuerta.vigente(p, puertaElegida)
        if (vigente != puertaElegida) {
            puertaElegida = vigente
            local.guardarPuertaElegida(userId, evento, vigente)
        }
        if (puertaElegida == null) {
            val sola = ReglasMiPuerta.automatica(p)
            if (sola != null) elegirPuerta(sola) else if (ReglasMiPuerta.debePreguntar(p, null)) hojaDePuerta = true
        }
    }

    fun elegirPuerta(puerta: PuertaElegida) {
        val evento = eventoId ?: return
        puertaElegida = puerta
        hojaDePuerta = false
        local.guardarPuertaElegida(userId, evento, puerta)
        // El conteo en vivo pone «tu puerta» primero.
        refrescarEnVivo()
    }

    /** Dejar de elegir (solo si el evento no tiene reglas por puerta). */
    fun omitirPuerta() {
        if (puedeOmitirPuerta) elegirPuerta(PuertaElegida.SinPuerta)
    }

    fun abrirHojaDePuerta() {
        if ((puertas?.puertas?.size ?: 0) >= 1) hojaDePuerta = true
    }

    /** Se cierra sin elegir solo si se puede omitir o ya hay una elegida. */
    fun cerrarHojaDePuerta() {
        if (puertaElegida != null || puedeOmitirPuerta) hojaDePuerta = false
    }

    // ───────────── Supervisión ─────────────

    fun guardarTelefonoDeSupervision(telefono: String) {
        val limpio = telefono.filter { it.isDigit() || it == '+' }.take(20)
        local.guardarTelefonoDeSupervision(userId, limpio.ifBlank { null })
        telefonoDeSupervision = limpio.ifBlank { null }
    }

    fun cambiarModo(nuevo: ModoPuerta) {
        modo = nuevo
        local.guardarModo(userId, nuevo)
        antirrebote.olvidar()
    }

    // ───────────── Escanear ─────────────

    /** Lectura de la cámara. Lo ya leído (o que sigue a la vista) se ignora; uno distinto pasa. */
    fun leido(texto: String) {
        leerCodigo(texto, escrito = false)
    }

    /**
     * Un código escrito a mano o leído por un lector de teclado (P2 y P3). Devuelve por qué no se puede mandar (código muy corto,
     * un QR pegado…) o null si salió a validar. Pasa por el mismo camino que el QR: mismo veredicto, misma puerta.
     */
    fun leidoEscrito(texto: String): String? {
        CodigoEscrito.motivoInvalido(texto)?.let { return it }
        // Con otro boleto validándose el código se perdía en silencio (la hoja se cerraba como si hubiera salido): se avisa para no cerrarla.
        if (eventoId != null && validando) return MOTIVO_OCUPADO
        leerCodigo(CodigoEscrito.normalizar(texto), escrito = true)
        return null
    }

    /**
     * Una tecla de un lector externo (HID): arma el código y, con Enter o Tab, lo manda a validar. Un lector que no cierra con
     * Enter se entrega solo cuando deja de mandar teclas.
     */
    fun teclaDeLector(caracter: Char?, fin: Boolean) {
        val completo = lectorTeclado.tecla(caracter, fin, SystemClock.elapsedRealtime())
        if (completo != null) {
            entregarDelLector(completo)
            return
        }
        if (!fin && caracter != null) {
            vaciadoDelLector?.cancel()
            vaciadoDelLector = viewModelScope.launch {
                delay(160)
                lectorTeclado.vaciarSiQuieto(SystemClock.elapsedRealtime())?.let { entregarDelLector(it) }
            }
        }
    }

    /**
     * Lo que armó el lector externo. Un lector de QR escribe el contenido del QR (un JSON con minúsculas): va tal cual, como si
     * lo hubiera leído la cámara; subirlo a mayúsculas o rechazarlo como «código escrito» dejaba el lector inservible con QR.
     * Un código de boleto sí pasa por la revisión del código escrito.
     */
    private fun entregarDelLector(completo: String) {
        if (esPayloadQr(completo)) leerCodigo(completo.trim(), escrito = false) else avisarSiNoSirve(leidoEscrito(completo))
    }

    /** Un código del lector que no pasa la revisión se dice con un REPITE, no se traga en silencio. */
    private fun avisarSiNoSirve(motivo: String?) {
        if (motivo == null || motivo == MOTIVO_OCUPADO || !ReglasVeredicto.permiteLeerOtro(veredicto?.resultado)) return
        mostrar(ResultadoPuerta.Aviso("CÓDIGO NO VÁLIDO", motivo, TipoErrorPersonal.OTRO), contar = false)
    }

    private fun leerCodigo(texto: String, escrito: Boolean) {
        val evento = eventoId ?: return
        val limpio = texto.trim()
        if (limpio.isEmpty() || validando) return
        val ahora = SystemClock.elapsedRealtime()
        // Un rechazo o un «pide ID» espera su toque: leer otro código no lo pasa de largo. Si el código que lo causó sigue
        // frente a la cámara, solo se renueva la ventana para que no cuente como una lectura nueva al cerrarlo.
        if (!ReglasVeredicto.permiteLeerOtro(veredicto?.resultado)) {
            if (!escrito && limpio == veredicto?.codigoLeido) antirrebote.permite(limpio, ahora)
            return
        }
        // Un código escrito a mano nunca se ignora por «repetido»: lo escribió una persona a propósito.
        if (!escrito && !antirrebote.permite(limpio, ahora)) return
        validando = true
        val zona = miPuertaId
        viewModelScope.launch {
            try {
                var r: ResultadoPuerta
                if (!hayRed && validador != null) {
                    // Sin señal y con la lista en el teléfono: se valida ahí mismo, sin esperar a que se acabe el tiempo.
                    r = validarEnElTelefono(limpio, zona)
                } else {
                    r = api.escanear(limpio, evento, modo, zona)
                    if (r is ResultadoPuerta.Aviso && r.sePuedeValidarEnElTelefono && validador != null) {
                        // La señal cayó a medio escaneo o el servidor no contestó (5xx, saturado): se sigue con la lista del teléfono.
                        r = validarEnElTelefono(limpio, zona)
                    }
                }
                anotarComprobado(evento, leerQr(limpio)?.ticketId, r, zona)
                mostrar(conPuertaConocida(r), codigoLeido = limpio)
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

    /** YA ENTRÓ dice el NOMBRE de la puerta por la que entró (el API manda su id): se resuelve con la lista de puertas. */
    private fun conPuertaConocida(r: ResultadoPuerta): ResultadoPuerta =
        if (r is ResultadoPuerta.Rechazo && r.yaEntro && r.primeraPuerta == null && r.primeraPuertaId != null) {
            r.copy(primeraPuerta = puertas?.nombreDe(r.primeraPuertaId))
        } else {
            r
        }

    /** Códigos que «demo:sinred» ya dejó pasar en esta sesión (solo versión de pruebas). */
    private val demoSinRed = HashSet<String>()

    /** Solo en la versión de pruebas: «demo:pase», «demo:rechazo» y «demo:aviso» enseñan cada veredicto sin cámara. */
    fun leidoDeDemostracion(texto: String): Boolean {
        // Doble candado (PU-A4-06): aunque alguien llegara a llamarla en la tienda, no enseña veredictos inventados.
        if (!BuildConfig.DEBUG) return false
        val t = texto.trim().lowercase()
        if (!t.startsWith("demo:")) return false
        val r: ResultadoPuerta = when (t.removePrefix("demo:")) {
            "pase" -> ResultadoPuerta.Pase(
                AccionPuerta.ENTRADA,
                PuertaBoleto("BT-7K2M9", "Cielo 301", "C", "14", "Final Regional", "Ana López Pérez", "General", null, null),
            )
            "franja" -> ResultadoPuerta.Pase(
                AccionPuerta.ENTRADA,
                PuertaBoleto("BT-7K2M9", "Cielo 301", "C", "14", "Final Regional", "Ana López Pérez", "Preferente · INAPAM", null, "Credencial INAPAM vigente"),
            )
            "rechazo", "yaentro" -> ResultadoPuerta.Rechazo(
                "YA ENTRÓ",
                "Este boleto ya se usó hace 4 min.",
                "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                "BT-7K2M9",
                yaEntro = true,
                primerEscaneoIso = isoDeMs(System.currentTimeMillis() - 4 * 60_000L),
                primeraPuerta = puertaElegida?.nombre?.takeIf { puertaElegida?.id != null } ?: "Puerta Norte",
            )
            "equivocada" -> ResultadoPuerta.Rechazo(
                "PUERTA EQUIVOCADA",
                "Este boleto entra por la puerta Norte.",
                "Mándalo a la puerta Norte. No se marcó como usado.",
                "BT-7K2M9",
                puertaCorrecta = "Norte",
            )
            "aviso" -> ResultadoPuerta.Aviso("SIN SEÑAL", "No se pudo validar el boleto. No se marcó. Vuelve a escanear.", TipoErrorPersonal.SIN_SENAL)
            "sinred" -> {
                // Igual que sin señal de verdad: el mismo boleto una segunda vez es «YA ENTRÓ», no otro PASE.
                val codigo = codigoLegible("cm4x9k2p7")
                if (!demoSinRed.add(codigo)) {
                    ResultadoPuerta.Rechazo(
                        "YA ENTRÓ",
                        "Este boleto ya entró, en este ${Aparato.nombre}.",
                        "Posible reventa o copia. Habla con la persona o llama a supervisión.",
                        codigo,
                        yaEntro = true,
                        sinRed = true,
                    )
                } else {
                    ResultadoPuerta.Pase(
                        AccionPuerta.ENTRADA,
                        PuertaBoleto(codigo, null, null, null, null, null, null, null, null),
                        sinRed = true,
                        listaMs = System.currentTimeMillis() - 12 * 60_000L,
                    )
                }
            }
            else -> return false
        }
        // Los veredictos de demostración se enseñan pero NO cuentan: antes inflaban «Entradas» y «Rechazos» del Perfil y el
        // aforo del encabezado (8 entradas contra 5 en el servidor), y las cifras ya no concilian con En vivo (PU-G5).
        mostrar(r, contar = false)
        return true
    }

    /** «Dejar pasar a mano», esperando la confirmación. El veredicto sigue detrás: no se lee otro boleto entre tanto. */
    var porDejarPasar by mutableStateOf<VeredictoVisible?>(null)
        private set

    fun pedirDejarPasar(id: Long) {
        porDejarPasar = veredicto?.takeIf { it.id == id && (it.resultado as? ResultadoPuerta.Rechazo)?.decidir != null }
    }

    fun cancelarDejarPasar() {
        porDejarPasar = null
    }

    fun confirmarDejarPasar() {
        val v = porDejarPasar ?: return
        porDejarPasar = null
        val decision = (v.resultado as? ResultadoPuerta.Rechazo)?.decidir ?: return
        val evento = eventoId ?: return
        if (validando) return
        validando = true
        val zona = miPuertaId
        viewModelScope.launch {
            try {
                val r = when (decision) {
                    is DecisionPersonal.SinRed -> {
                        val res = validador?.dejarPasar(decision.ticketId, decision.firma, System.currentTimeMillis(), zona)
                        if (res != null) {
                            guardarEscaneo(evento, res)
                            res.resultado
                        } else {
                            ResultadoPuerta.Aviso("SIN SEÑAL", MENSAJE_SIN_SENAL, TipoErrorPersonal.SIN_SENAL)
                        }
                    }
                    DecisionPersonal.EnLinea ->
                        api.escanear(v.codigoLeido.orEmpty(), evento, modo, zona, confirmarSinComprobar = true)
                            .also { anotarComprobado(evento, leerQr(v.codigoLeido.orEmpty())?.ticketId, it, zona) }
                }
                if (r is ResultadoPuerta.Aviso) antirrebote.olvidar()
                mostrar(r, codigoLeido = v.codigoLeido)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                antirrebote.olvidar()
                mostrar(ResultadoPuerta.Aviso("NO SE PUDO VALIDAR", "Algo falló. Vuelve a escanear.", TipoErrorPersonal.OTRO))
            } finally {
                validando = false
            }
        }
    }

    /** Suma un resultado a las cifras de la sesión y al aforo, sin enseñar veredicto ni sonar. */
    private fun contarSinMostrar(r: ResultadoPuerta) {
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
        if (r is ResultadoPuerta.Aviso) avisos++
        if (r !is ResultadoPuerta.Aviso) escaneos++
        guardarCifras()
    }

    private fun mostrar(r: ResultadoPuerta, contar: Boolean = true, codigoLeido: String? = null) {
        if (contar) contarSinMostrar(r)
        val id = ++contadorVeredictos
        veredicto = VeredictoVisible(id, r, codigoLeido)
        historial = (listOf(RegistroEscaneo(id, System.currentTimeMillis(), r)) + historial).take(ESCANEOS_EN_HISTORIAL)
        // Sonido y vibración distintos por veredicto (PASE, PIDE ID, RECHAZO, REPITE): se reconocen sin mirar la pantalla.
        RetroPuerta.dar(contexto, tipoDeVeredicto(r))
    }

    fun descartarVeredicto(id: Long) {
        if (veredicto?.id == id) veredicto = null
    }

    /** «No pasa · deshacer entrada» desde el veredicto PIDE ID: cierra el veredicto y abre la confirmación de deshacer esa entrada. */
    fun noPasaDesdeVeredicto(id: Long) {
        val registro = historial.firstOrNull { it.id == id }
        descartarVeredicto(id)
        if (registro != null) pedirDeshacerDelHistorial(registro)
    }

    // ───────────── Deshacer una entrada por error (P4) ─────────────

    /** Desde el historial: solo una entrada o reingreso de los últimos 10 minutos que no se haya deshecho ya. */
    fun pedirDeshacerDelHistorial(r: RegistroEscaneo) {
        val pase = r.resultado as? ResultadoPuerta.Pase ?: return
        if (!ReglasDeshacer.sePuede(pase.accion, r.ms, System.currentTimeMillis(), yaDeshecha = r.id in deshechos)) return
        errorDeshacer = null
        porDeshacer = PorDeshacer(
            ticketId = pase.ticketId ?: pase.boleto.id,
            codigo = pase.boleto.codigo,
            nombre = pase.boleto.titular,
            registroId = r.id,
            sinRed = pase.sinRed,
            propia = true,
        )
    }

    /** Desde Buscar: un boleto cuya última acción fue una entrada de hace menos de 10 minutos. */
    fun pedirDeshacerDeLaBusqueda(b: PuertaBoletoBuscado) {
        val ahora = System.currentTimeMillis()
        if (!ReglasDeshacer.sePuedeDelBuscado(b, ahora)) return
        // Si la marcó este teléfono, está en el historial: se marca ahí y baja también la cifra de esta puerta.
        val propia = historial.firstOrNull { r ->
            val p = r.resultado as? ResultadoPuerta.Pase
            p != null && p.accion != AccionPuerta.SALIDA && p.boleto.codigo.equals(b.codigo, ignoreCase = true) && r.id !in deshechos
        }
        errorDeshacer = null
        porDeshacer = PorDeshacer(
            ticketId = b.id,
            codigo = b.codigo,
            nombre = b.titular,
            registroId = propia?.id,
            sinRed = false,
            propia = propia != null,
        )
    }

    fun cancelarDeshacer() {
        if (deshaciendo) return
        porDeshacer = null
        errorDeshacer = null
    }

    /**
     * Confirmado: si la entrada se hizo sin señal y todavía está en la cola, se quita de la cola (el servidor nunca la vio);
     * si no, se deshace en el servidor (`undo-entry`). Al terminar el conteo baja en uno (aforo y, si la marcó este teléfono,
     * sus cifras) y En vivo se refresca. Si no se puede, se dice por qué y no cambia nada.
     */
    fun confirmarDeshacer() {
        val pd = porDeshacer ?: return
        val evento = eventoId ?: return
        if (deshaciendo) return
        deshaciendo = true
        errorDeshacer = null
        viewModelScope.launch {
            try {
                val id = pd.ticketId
                if (pd.sinRed && id != null && quitarDeLaColaLocal(evento, id)) {
                    alDeshacer(pd)
                    return@launch
                }
                val ticketId = id ?: resolverIdDelBoleto(evento, pd.codigo)
                if (ticketId == null) {
                    errorDeshacer = "No se encontró ese boleto. Búscalo en la pestaña Buscar."
                    return@launch
                }
                when (val r = api.deshacerEntrada(evento, ticketId)) {
                    is ResultadoDeshacer.Hecho -> {
                        withContext(Dispatchers.IO) {
                            val almacen = AlmacenSinRed(carpetaDe(evento))
                            almacen.olvidarEntrada(ticketId)
                            validador?.restaurar(ticketId, almacen.registro().lastOrNull { it.ticketId == ticketId })
                        }
                        alDeshacer(pd)
                    }
                    is ResultadoDeshacer.NoSePuede -> errorDeshacer = r.mensaje
                    is ResultadoDeshacer.Aviso -> {
                        errorDeshacer = r.mensaje
                        if (r.tipo == TipoErrorPersonal.SESION_VENCIDA) sesionVencida = true
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                errorDeshacer = avisoDe(e, "No se pudo deshacer. Inténtalo de nuevo.").mensaje
            } finally {
                deshaciendo = false
            }
        }
    }

    /** El API no manda el id del boleto en el escaneo: se busca por su código y se toma el que coincide exacto. */
    private suspend fun resolverIdDelBoleto(evento: String, codigo: String): String? =
        api.buscar(evento, codigo).firstOrNull { it.codigo.equals(codigo, ignoreCase = true) }?.id

    /** Quita la última entrada de ese boleto de la cola sin enviar. true = estaba ahí (el servidor nunca la vio). */
    private suspend fun quitarDeLaColaLocal(evento: String, ticketId: String): Boolean {
        val resultado = withContext(Dispatchers.IO) {
            val almacen = AlmacenSinRed(carpetaDe(evento))
            if (!almacen.quitarUltimaEntrada(ticketId)) return@withContext null
            validador?.restaurar(ticketId, almacen.registro().lastOrNull { it.ticketId == ticketId })
            almacen.cola()
        } ?: return false
        pendientes = resultado.size
        sinConfirmar = conteoDeCola(resultado)
        return true
    }

    private fun alDeshacer(pd: PorDeshacer) {
        val nuevas = ReglasDeshacer.contadoresTras(ContadoresPuerta(escaneos, entradas, salidas, rechazos, dentro, avisos))
        if (pd.propia) {
            escaneos = nuevas.escaneos
            entradas = nuevas.entradas
        }
        // El aforo es de todas las puertas: baja siempre en uno; el servidor lo confirma en el siguiente refresco.
        dentro = nuevas.dentro
        pd.registroId?.let { deshechos = deshechos + it }
        guardarCifras()
        porDeshacer = null
        errorDeshacer = null
        Retroalimentacion.vibrar(contexto, longArrayOf(0, 40))
        refrescarEnVivo()
        if (busqueda is CargaPersonal.Listo) buscar()
    }

    // ───────────── En vivo ─────────────

    fun refrescarEnVivo() {
        val evento = eventoId ?: return
        viewModelScope.launch {
            try {
                val v = api.enVivo(evento)
                if (evento != eventoId) return@launch
                enVivo = CargaPersonal.Listo(v)
                // Una sola base (PU6-02 de iOS): lo del servidor MÁS lo de este teléfono que aún no cuenta; así el encabezado,
                // «Dentro ahora» y «Han entrado − Han salido» dicen lo mismo en teléfono y en tableta.
                dentro = cifrasEnVivo(v, sinConfirmar, miPuertaId).dentro
                guardarCifras()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (enVivo !is CargaPersonal.Listo) enVivo = CargaPersonal.Falla(avisoDe(e, "No se pudo cargar el conteo en vivo."))
            }
        }
    }

    // ───────────── Sin señal ─────────────

    /**
     * La lista y las claves viven en `noBackupFilesDir`: no entran en copias de seguridad ni en la transferencia
     * a otro teléfono. Una carpeta por usuario y por función.
     */
    private fun carpetaDe(evento: String) =
        File(LimpiezaLocal.raizPuerta(contexto), "$userId/${evento.filter { it.isLetterOrDigit() || it == '-' || it == '_' }}")

    /** Las carpetas de función de este usuario que NO son `excepto`. */
    private fun carpetasDeOtrasFunciones(excepto: String?): List<File> {
        // Sin id de persona no hay carpeta propia: nunca se recorre la raíz (son las de todos).
        if (userId.isBlank()) return emptyList()
        val mia = excepto?.let { carpetaDe(it).name }
        return File(LimpiezaLocal.raizPuerta(contexto), userId).listFiles()
            ?.filter { it.isDirectory && it.name != mia }
            .orEmpty()
    }

    /** Carga lo que ya hay en el teléfono para esa función y, con señal, trae la lista al día. */
    private fun prepararSinRed(evento: String) {
        trabajoDeLista?.cancel()
        trabajoDeLista = viewModelScope.launch {
            try {
                withContext(Dispatchers.IO) { cargarDeDisco(evento) }
                vigilarVencimiento(evento, (lista as? EstadoLista.Lista)?.meta)
                if (hayRed) {
                    sincronizarCola(evento)
                    cerrarFuncionesViejas(evento)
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
        // Claves vencidas, o una lista sin su `meta.json`: se borran antes de usarlas.
        almacen.sanear(System.currentTimeMillis())
        val meta = almacen.meta()
        if (meta != null && meta.eventId == evento) {
            val v = ValidadorLocal(evento, almacen.cargarLista(), listaMs = meta.descargadoMs)
            v.aplicar(almacen.registro())
            validador = v
            lista = EstadoLista.Lista(meta)
        }
        val colaGuardada = almacen.cola()
        pendientes = colaGuardada.size
        sinConfirmar = conteoDeCola(colaGuardada)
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
                    cerrarFuncionesViejas(evento)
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
        val inicio = System.currentTimeMillis()
        try {
            val almacen = AlmacenSinRed(carpetaDe(evento))
            val todas = ArrayList<EntradaManifiesto>()
            val clavesPorPagina = ArrayList<ClavesManifiesto?>()
            var cursor: String? = null
            var emitido: String? = null
            var completa = false
            for (pagina in 0 until 60) {
                val p = api.paginaDeLista(evento, cursor)
                // La función se cerró o cambió mientras bajaba: no se guarda nada (y menos claves).
                if (evento != eventoId) return
                todas += p.entradas
                clavesPorPagina += p.claves
                emitido = p.emitido ?: emitido
                lista = EstadoLista.Descargando(todas.size)
                cursor = p.siguiente
                if (cursor == null) {
                    completa = true
                    break
                }
            }
            val ahora = System.currentTimeMillis()
            // Las claves se guardan solo si la primera página dijo `included` con un `expiresAt` que aún no pasa.
            val claves = decidirClaves(clavesPorPagina, ahora)
            val entradas = if (claves.guardar) todas else todas.map { if (it.claveFirma != null) it.copy(claveFirma = null) else it }
            val meta = MetaManifiesto(evento, emitido, ahora, entradas.size, completa, claves.vencenMs, claves.motivo)
            withContext(Dispatchers.IO) { almacen.instalarLista(entradas, meta, claves.guardar, inicio) }
            // Lo escaneado mientras se instalaba ya está en el registro; si algo más se anota al leerlo, se lee otra vez.
            var registro: List<EscaneoLocal>
            do {
                val marca = anotaciones
                registro = withContext(Dispatchers.IO) { almacen.registro() }
            } while (marca != anotaciones)
            if (evento == eventoId) {
                validador = ValidadorLocal(evento, entradas.associateBy { it.id }, listaMs = meta.descargadoMs).apply { aplicar(registro) }
                lista = EstadoLista.Lista(meta)
                vigilarVencimiento(evento, meta)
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
            sinConfirmar = ConteoDeCola()
            return
        }
        sincronizando = true
        var enviadosEnTotal = 0
        try {
            enviarCola(almacen) { enviados, hayConflictos ->
                enviadosEnTotal += enviados
                pendientes = (pendientes - enviados).coerceAtLeast(0)
                sinConfirmar = withContext(Dispatchers.IO) { conteoDeCola(almacen.cola()) }
                if (hayConflictos) conflictos = withContext(Dispatchers.IO) { almacen.conflictos() }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            avisoDe(e, "No se pudo sincronizar.")
        } finally {
            sincronizando = false
            val restante = withContext(Dispatchers.IO) { almacen.cola() }
            pendientes = restante.size
            sinConfirmar = conteoDeCola(restante)
            if (enviadosEnTotal > 0) anunciarEnvio(enviadosEnTotal)
        }
    }

    /** «Se enviaron 12 escaneos» unos segundos: quien está en la puerta ve que lo escaneado sin señal ya llegó. */
    private fun anunciarEnvio(n: Int) {
        avisoDeEnvio = textoDeEnvio(n)
        apagadoDelAviso?.cancel()
        apagadoDelAviso = viewModelScope.launch {
            delay(5_000)
            avisoDeEnvio = null
        }
    }

    /**
     * Sube la cola de UNA carpeta por lotes (máximo 500). Cada lote que el servidor recibe se quita de la cola; si
     * uno falla, lanza y lo que falta queda como estaba. No toca el estado de la pantalla: sirve igual para la
     * función abierta que para una que ya se cerró.
     */
    private suspend fun enviarCola(almacen: AlmacenSinRed, alAvanzar: suspend (enviados: Int, hayConflictos: Boolean) -> Unit = { _, _ -> }) {
        val cola = withContext(Dispatchers.IO) { almacen.cola() }
        for (lote in partirEnLotes(cola)) {
            val r = api.sincronizar(lote)
            withContext(Dispatchers.IO) {
                almacen.quitarDeCola(lote.size)
                almacen.anotarConflictos(r.conflictos)
            }
            alAvanzar(lote.size, r.conflictos.isNotEmpty())
        }
    }

    // ───────────── Cerrar y borrar: la lista y las claves no se quedan ─────────────

    /**
     * Cierra una o más funciones: con señal sube lo pendiente (hasta 8 s en total) y, pase lo que pase, BORRA la lista
     * y las claves. `cola.log` y `registro.log` se quedan si la cola no alcanzó a subir; el siguiente arranque con
     * señal la manda (`cerrarFuncionesViejas`).
     */
    private suspend fun cerrarCarpetas(almacenes: List<AlmacenSinRed>, motivo: MotivoBorrado) {
        // No se cancela a medias: unas claves que se quedan por una pantalla que se cerró son justo lo que se evita.
        withContext(NonCancellable) {
            candadoDeCierre.withLock {
                if (hayRed && motivo != MotivoBorrado.ELIMINAR_CUENTA) {
                    withTimeoutOrNull(8_000L) {
                        for (a in almacenes) {
                            try {
                                if (withContext(Dispatchers.IO) { a.cola().isNotEmpty() }) enviarCola(a)
                            } catch (e: CancellationException) {
                                throw e
                            } catch (_: Throwable) {
                                // Sin subir: la cola se queda y se reintenta después.
                            }
                        }
                    }
                }
                withContext(Dispatchers.IO) { almacenes.forEach { it.borrar(motivo) } }
            }
        }
    }

    /**
     * Funciones de este usuario que ya no son la abierta (se quedaron con la cola sin subir): con señal se suben
     * y se borran sus listas y claves.
     */
    private suspend fun cerrarFuncionesViejas(actual: String?) {
        val carpetas = withContext(Dispatchers.IO) { carpetasDeOtrasFunciones(actual) }
        if (carpetas.isEmpty()) return
        cerrarCarpetas(carpetas.map { AlmacenSinRed(it) }, MotivoBorrado.OTRA_FUNCION)
    }

    /**
     * Cerrar sesión: se sube lo pendiente (con señal) y se borran las listas y las claves de TODAS las funciones de
     * este usuario. Al terminar se llama `alTerminar` (salir de verdad), pase lo que pase.
     */
    fun salirDeLaPuerta(motivo: MotivoBorrado, alTerminar: () -> Unit) {
        // Un solo cierre a la vez (doble toque, o sesión vencida mientras se toca «Cerrar sesión»).
        if (cierreDeSesion?.isActive == true) return
        trabajoDeLista?.cancel()
        vigilante?.cancel()
        // La memoria también: las claves no se quedan en el teléfono ni «prestadas» al ViewModel.
        validador = null
        lista = EstadoLista.SinDescargar
        cierreDeSesion = viewModelScope.launch {
            try {
                val carpetas = withContext(Dispatchers.IO) { carpetasDeOtrasFunciones(null) }
                cerrarCarpetas(carpetas.map { AlmacenSinRed(it) }, motivo)
            } finally {
                // Este ViewModel sigue vivo en la actividad: si la misma persona vuelve a entrar, no arranca «vencida».
                sesionVencida = false
                alTerminar()
            }
        }
    }

    /** Vigila la hora `expiresAt`: borra lista y claves aunque la pantalla esté quieta (comprueba el reloj cada ≤ 1 min). */
    private fun vigilarVencimiento(evento: String, meta: MetaManifiesto?) {
        vigilante?.cancel()
        val vence = meta?.clavesVencenMs ?: return
        vigilante = viewModelScope.launch {
            while (true) {
                val espera = esperaHastaVencer(System.currentTimeMillis(), vence)
                if (espera <= 0L) {
                    vencerClaves(evento)
                    return@launch
                }
                delay(espera)
            }
        }
    }

    /** Llegó la hora de las claves: se van la lista y las claves; lo escaneado sin señal sigue en la cola hasta que suba. */
    private suspend fun vencerClaves(evento: String) {
        if (evento != eventoId) return
        validador = null
        lista = EstadoLista.SinDescargar
        val almacen = AlmacenSinRed(carpetaDe(evento))
        withContext(NonCancellable + Dispatchers.IO) { almacen.borrar(MotivoBorrado.VENCIMIENTO) }
        if (hayRed) {
            try {
                sincronizarCola(evento)
                withContext(NonCancellable + Dispatchers.IO) { almacen.borrar(MotivoBorrado.VENCIMIENTO) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Throwable) {
            }
        }
        val restante = withContext(Dispatchers.IO) { almacen.cola() }
        pendientes = restante.size
        sinConfirmar = conteoDeCola(restante)
    }

    /**
     * La puerta volvió a verse (abrir o reanudar). Si ya pasó `expiresAt`, se borra ya. Si la lista bajó sin claves
     * porque todavía no era el día del evento y el evento es hoy o mañana, se vuelve a pedir para que traiga las claves.
     */
    fun alReanudar() {
        val evento = eventoId ?: return
        val ahora = System.currentTimeMillis()
        val meta = (lista as? EstadoLista.Lista)?.meta
        viewModelScope.launch(Dispatchers.IO) { LimpiezaLocal.barrerPuerta(contexto, ahora) }
        if (meta?.clavesVencidas(ahora) == true) {
            viewModelScope.launch { vencerClaves(evento) }
            return
        }
        val inicio = milisDeIso(funcionActual()?.inicio)
        if (hayRed && meta?.sinClavesMotivo == "NOT_EVENT_DAY" && inicio != null && inicio - ahora <= 36 * 3_600_000L &&
            trabajoDeLista?.isActive != true
        ) {
            trabajoDeLista = viewModelScope.launch {
                try {
                    actualizarLista(evento, forzar = false)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Throwable) {
                }
            }
        }
    }

    /** Valida con la lista del teléfono y, si el boleto pasó, lo deja en la cola para sincronizar. */
    private suspend fun validarEnElTelefono(texto: String, zona: String?): ResultadoPuerta {
        val evento = eventoId ?: return ResultadoPuerta.Aviso("SIN SEÑAL", MENSAJE_SIN_SENAL, TipoErrorPersonal.SIN_SENAL)
        val v = validador ?: return ResultadoPuerta.Aviso("SIN SEÑAL", MENSAJE_SIN_SENAL, TipoErrorPersonal.SIN_SENAL)
        // La puerta elegida viaja con el escaneo de la cola: al sincronizar el servidor lo cuenta en ESA puerta.
        val res = v.validar(texto, modo, System.currentTimeMillis(), zona)
        guardarEscaneo(evento, res)
        return res.resultado
    }

    /** Lo que el servidor comprobó con señal queda anotado: si se cae la red, su repetido es «YA ENTRÓ». */
    private suspend fun anotarComprobado(evento: String, idDelQr: String?, r: ResultadoPuerta, zona: String?) {
        val pase = r as? ResultadoPuerta.Pase ?: return
        if (pase.sinRed || validador == null) return
        val id = pase.ticketId ?: idDelQr ?: return
        val e = EscaneoLocal.conSenal(id, pase.accion, System.currentTimeMillis(), zona)
        withContext(Dispatchers.IO) { AlmacenSinRed(carpetaDe(evento)).anotarSoloRegistro(e) }
        anotaciones++
        validador?.restaurar(id, e)
    }

    private suspend fun guardarEscaneo(evento: String, res: ValidacionLocal) {
        val e = res.escaneo ?: return
        val antes = validador
        withContext(Dispatchers.IO) { AlmacenSinRed(carpetaDe(evento)).anotar(e) }
        anotaciones++
        // Si llegó una lista nueva mientras se escribía, el validador nuevo también tiene que saberlo.
        if (validador !== antes && evento == eventoId) validador?.restaurar(e.ticketId, e)
        pendientes += 1
        sinConfirmar = sinConfirmar.con(e.modo)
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

    fun pedirAdmision(boleto: PuertaBoletoBuscado) = pedirAdmision(listOf(boleto))

    fun pedirAdmision(boletos: List<PuertaBoletoBuscado>) {
        if (boletos.isEmpty()) return
        errorAdmision = null
        porAdmitir = boletos
    }

    fun cancelarAdmision() {
        if (admitiendo) return
        porAdmitir = emptyList()
        errorAdmision = null
    }

    /**
     * Deja pasar (o registra la salida de) todos los boletos elegidos con la misma identificación confirmada. Cada uno va
     * por la misma ruta del API que un boleto suelto; si uno falla se detiene y se dice cuál, y los ya registrados no se
     * repiten. El veredicto grande es el del último; el resto solo suma a los contadores.
     */
    fun admitir(nombreConfirmado: String) {
        val evento = eventoId ?: return
        val boletos = porAdmitir
        if (boletos.isEmpty() || admitiendo || nombreConfirmado.isBlank()) return
        admitiendo = true
        errorAdmision = null
        viewModelScope.launch {
            try {
                val pendientes = boletos.toMutableList()
                var ultimo: ResultadoPuerta? = null
                while (pendientes.isNotEmpty()) {
                    val boleto = pendientes.first()
                    val r = api.admitirManual(evento, boleto.id, nombreConfirmado, modo, miPuertaId)
                    anotarComprobado(evento, boleto.id, r, miPuertaId)
                    if (r is ResultadoPuerta.Aviso) {
                        marcarSesion(r)
                        errorAdmision = r.detalle
                        porAdmitir = pendientes.toList()
                        break
                    }
                    pendientes.removeAt(0)
                    if (r is ResultadoPuerta.Rechazo) {
                        // Un rechazo en medio del grupo se enseña ya: el portero tiene que ver por qué ese boleto no pasa.
                        porAdmitir = emptyList()
                        mostrar(r)
                        buscar()
                        break
                    }
                    if (pendientes.isEmpty()) {
                        porAdmitir = emptyList()
                        mostrar(r)
                        // Ya entró: la búsqueda se refresca para que el estado de los boletos quede al día.
                        if (r is ResultadoPuerta.Pase) buscar()
                    } else {
                        contarSinMostrar(r)
                        ultimo = r
                    }
                }
                if (ultimo != null && pendientes.isNotEmpty()) buscar()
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

private const val MOTIVO_OCUPADO = "Se está validando otro boleto. Espera un segundo y vuelve a validar."
