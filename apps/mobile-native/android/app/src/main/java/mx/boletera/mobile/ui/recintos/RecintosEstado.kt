package mx.boletera.mobile.ui.recintos

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.BloqueoButaca
import mx.boletera.mobile.data.CapaResumen
import mx.boletera.mobile.data.CategoriaBloqueo
import mx.boletera.mobile.data.EventoDelRecinto
import mx.boletera.mobile.data.FlujoMapa
import mx.boletera.mobile.data.HistorialMapa
import mx.boletera.mobile.data.MapaCargado
import mx.boletera.mobile.data.MapaEditable
import mx.boletera.mobile.data.MotorDeMapa
import mx.boletera.mobile.data.OpEdicion
import mx.boletera.mobile.data.PasoFlujo
import mx.boletera.mobile.data.PlantillaMapa
import mx.boletera.mobile.data.Recinto
import mx.boletera.mobile.data.RecintoNuevo
import mx.boletera.mobile.data.RecintosApi
import mx.boletera.mobile.data.RecintosHttp
import mx.boletera.mobile.data.ReglasMiniatura
import mx.boletera.mobile.data.ResultadoMapaNuevo
import mx.boletera.mobile.data.Silueta
import mx.boletera.mobile.data.TurnoChat
import mx.boletera.mobile.data.VersionMapa
import mx.boletera.mobile.data.deResumen
import mx.boletera.mobile.data.lineas
import mx.boletera.mobile.data.recintosATexto
import mx.boletera.mobile.data.recintosDeTexto
import mx.boletera.mobile.data.parseMapaRecinto
import org.json.JSONException
import java.io.File
import java.io.IOException
import java.net.SocketTimeoutException

/* ── Fallas dichas en palabras ── */

enum class TipoFalla { SIN_SENAL, SESION, PERMISO, OTRA }

class Falla(val tipo: TipoFalla, val mensaje: String)

/** Convierte una excepción en una frase para la pantalla. La cancelación NO es una falla: se relanza. */
fun fallaDe(e: Throwable): Falla {
    if (e is CancellationException) throw e
    return when (e) {
        is ApiException -> when (e.code) {
            401 -> Falla(TipoFalla.SESION, "Tu sesión venció. Vuelve a entrar.")
            403 -> Falla(TipoFalla.PERMISO, e.message)
            404 -> Falla(TipoFalla.OTRA, "No encontramos eso. Puede que ya no exista.")
            429 -> Falla(TipoFalla.OTRA, "Vas muy rápido. Espera unos segundos e inténtalo de nuevo.")
            0 -> Falla(TipoFalla.SIN_SENAL, "Sin señal. Revisa tu conexión e inténtalo de nuevo.")
            else -> Falla(TipoFalla.OTRA, e.message)
        }
        is SocketTimeoutException -> Falla(TipoFalla.OTRA, "El servidor tardó demasiado en contestar. Revisa tu señal e inténtalo de nuevo.")
        is IOException -> Falla(TipoFalla.SIN_SENAL, "Sin señal. Revisa tu conexión e inténtalo de nuevo.")
        is JSONException -> Falla(TipoFalla.OTRA, "No entendimos la respuesta del servidor. Inténtalo de nuevo.")
        else -> Falla(TipoFalla.OTRA, "Algo salió mal. Inténtalo de nuevo.")
    }
}

sealed interface Carga<out T> {
    data class Cargando(val leidos: Long = 0, val total: Long = -1, val texto: String? = null) : Carga<Nothing>
    data class Listo<T>(val dato: T) : Carga<T>
    data class Fallo(val falla: Falla) : Carga<Nothing>
}

/* ── Miniaturas guardadas en disco ── */

/** Una silueta por recinto en `cache/recintos/`; la primera línea es la clave de la versión: si cambia el mapa, se vuelve a hacer. */
class SiluetasCache(private val dir: File) {
    fun leer(r: Recinto): Silueta? = runCatching {
        val f = File(dir, ReglasMiniatura.nombreDeArchivo(r.id))
        if (!f.exists()) return null
        val lineas = f.readText().split('\n', limit = 2)
        if (lineas.size < 2 || lineas[0] != r.claveMiniatura) return null
        Silueta.deTexto(lineas[1])
    }.getOrNull()

    fun guardar(recintoId: String, clave: String, s: Silueta) {
        runCatching {
            dir.mkdirs()
            File(dir, ReglasMiniatura.nombreDeArchivo(recintoId)).writeText(clave + "\n" + s.aTexto())
        }
    }

    fun borrar(recintoId: String) {
        runCatching { File(dir, ReglasMiniatura.nombreDeArchivo(recintoId)).delete() }
    }
}

/** La última lista de recintos que se vio, guardada en el teléfono: sin señal la pantalla no queda vacía (maqueta 130). */
class ListaGuardada(private val archivo: File) {
    fun leer(): List<Recinto>? = runCatching { if (archivo.exists()) recintosDeTexto(archivo.readText()) else null }.getOrNull()

    fun guardar(lista: List<Recinto>) {
        runCatching {
            archivo.parentFile?.mkdirs()
            archivo.writeText(recintosATexto(lista))
        }
    }
}

/* ── La lista de recintos ── */

/** Más lugares que esto y el plano completo de la ficha (hasta 7 MB) solo se baja con Wi-Fi. */
private const val MAX_AFORO_VISTA_SIN_WIFI = 6000

class RecintosVM(
    private val svc: RecintosApi,
    private val cache: SiluetasCache,
    private val redSinCosto: () -> Boolean,
    private val guardada: ListaGuardada? = null,
) : ViewModel() {

    var lista by mutableStateOf<Carga<List<Recinto>>>(Carga.Cargando())
        private set
    var consulta by mutableStateOf("")
    val siluetas = mutableStateMapOf<String, Silueta>()
    var bajando by mutableStateOf<String?>(null)
        private set

    private var trabajo: Job? = null
    private var yaBajadas = 0

    /** Falso cuando el servidor ignora `?view=summary` y manda el mapa entero: entonces las miniaturas solo se bajan solas con Wi-Fi. */
    private var resumenLigero = true

    /** Un aviso que no tapa la lista (por ejemplo, no se pudo actualizar). Va ANTES del `init`: `cargar()` arranca ahí. */
    var aviso by mutableStateOf<String?>(null)

    /** El aviso es por falta de señal (la pantalla lo dice con su propia tarjeta y deja «Reintentar»). */
    var avisoSinSenal by mutableStateOf(false)
        private set

    /** La lista que se ve es la guardada de la última vez, no la de ahora. */
    var deGuardada by mutableStateOf(false)
        private set

    /** Los eventos de cada recinto (ficha del recinto): se piden al abrirla, de uno en uno. */
    val eventosDe = mutableStateMapOf<String, Carga<List<EventoDelRecinto>>>()

    init { cargar() }

    fun cargar() {
        trabajo?.cancel()
        if (lista !is Carga.Listo) lista = Carga.Cargando()
        trabajo = viewModelScope.launch {
            try {
                val r = svc.recintos()
                lista = Carga.Listo(r)
                aviso = null
                avisoSinSenal = false
                deGuardada = false
                if (guardada != null) withContext(Dispatchers.IO) { guardada.guardar(r) }
                pintarMiniaturas(r)
            } catch (e: Exception) {
                val falla = fallaDe(e)
                if (lista is Carga.Listo) {
                    // Si ya había una lista, se queda a la vista y el aviso sale aparte.
                    aviso = falla.mensaje
                    avisoSinSenal = falla.tipo == TipoFalla.SIN_SENAL
                } else {
                    // Sin lista en pantalla: la guardada de la última vez, si la hay y el problema no es de sesión o de permiso.
                    val vieja = if (falla.tipo == TipoFalla.SESION || falla.tipo == TipoFalla.PERMISO) null
                    else guardada?.let { withContext(Dispatchers.IO) { it.leer() } }
                    if (vieja != null) {
                        lista = Carga.Listo(vieja)
                        aviso = falla.mensaje
                        avisoSinSenal = falla.tipo == TipoFalla.SIN_SENAL
                        deGuardada = true
                        pintarMiniaturas(vieja)
                    } else {
                        lista = Carga.Fallo(falla)
                    }
                }
            }
        }
    }

    /** Pide los eventos de un recinto para su ficha (una sola vez por visita; «Reintentar» lo vuelve a pedir). */
    fun cargarEventos(recintoId: String, otraVez: Boolean = false) {
        val actual = eventosDe[recintoId]
        if (actual is Carga.Cargando && !otraVez && actual.texto == "pidiendo") return
        if (actual is Carga.Listo && !otraVez) return
        eventosDe[recintoId] = Carga.Cargando(texto = "pidiendo")
        viewModelScope.launch {
            try {
                eventosDe[recintoId] = Carga.Listo(svc.eventosDelRecinto(recintoId))
            } catch (e: Exception) {
                eventosDe[recintoId] = Carga.Fallo(fallaDe(e))
            }
        }
    }

    private suspend fun pintarMiniaturas(todos: List<Recinto>) {
        for (r in todos) {
            if (!r.tieneMapa) continue
            val guardada = withContext(Dispatchers.IO) { cache.leer(r) }
            if (guardada != null) siluetas[r.id] = guardada
        }
        // Lo que falta se baja solo y de uno en uno. Con el resumen ligero (unos KB) alcanza también con datos móviles; si el
        // servidor manda el mapa entero (hasta 7 MB), solo con Wi-Fi.
        for (r in todos) {
            if (siluetas.containsKey(r.id)) continue
            if (!ReglasMiniatura.bajarSolo(r, redSinCosto(), yaBajadas, resumenLigero)) continue
            yaBajadas += 1
            bajarMiniatura(r)
        }
    }

    /** Baja el resumen de un recinto solo para dibujar su miniatura (`?view=summary`). También se usa al tocar «Ver plano». */
    suspend fun bajarMiniatura(r: Recinto) {
        bajando = r.id
        try {
            val s = when (val capa = svc.cargarResumen(r.id)) {
                is CapaResumen.Ligera -> withContext(Dispatchers.Default) { Silueta.deResumen(capa.resumen) }
                is CapaResumen.Completa -> {
                    resumenLigero = false
                    withContext(Dispatchers.Default) { Silueta.de(capa.capa.mapa) }
                }
            }
            siluetas[r.id] = s
            withContext(Dispatchers.IO) { cache.guardar(r.id, r.claveMiniatura, s) }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Sin miniatura no pasa nada: la fila sigue mostrando el recinto.
        } finally {
            bajando = null
        }
    }

    fun verPlano(r: Recinto) { viewModelScope.launch { bajarMiniatura(r) } }

    /** El plano completo de la ficha (zonas y butacas como en el editor), para que la ficha muestre el mismo dibujo y no una silueta. */
    val vistas = mutableStateMapOf<String, VistaMapa>()
    private val cargandoVista = HashSet<String>()

    /** Lo baja de uno en uno al abrir la ficha; un recinto enorme solo con Wi-Fi (la silueta de la lista basta mientras tanto). */
    fun cargarVista(r: Recinto) {
        if (!r.tieneMapa || vistas.containsKey(r.id) || !cargandoVista.add(r.id)) return
        if (r.aforo > MAX_AFORO_VISTA_SIN_WIFI && !redSinCosto()) { cargandoVista.remove(r.id); return }
        viewModelScope.launch {
            try {
                val m = svc.cargarMapa(r.id)
                val v = withContext(Dispatchers.Default) { vistaDe(m.mapa) }
                if (v != null) vistas[r.id] = v
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Sin plano completo la ficha se queda con la silueta.
            } finally {
                cargandoVista.remove(r.id)
            }
        }
    }

    /** Una silueta nueva que el editor calculó al abrir o guardar un mapa. */
    fun siluetaNueva(recintoId: String, s: Silueta) {
        siluetas[recintoId] = s
        vistas.remove(recintoId)
    }

    /* Crear recinto */
    var creando by mutableStateOf(false)
        private set
    var falloAlCrear by mutableStateOf<String?>(null)

    fun crear(nuevo: RecintoNuevo, alCrear: (String, String) -> Unit) {
        if (creando) return
        creando = true
        falloAlCrear = null
        viewModelScope.launch {
            try {
                val id = svc.crearRecinto(nuevo)
                alCrear(id, nuevo.nombre.trim())
                cargar()
            } catch (e: Exception) {
                falloAlCrear = fallaDe(e).mensaje
            } finally {
                creando = false
            }
        }
    }
}

/* ── El editor de un recinto ── */

class MensajeChat(val delUsuario: Boolean, val texto: String, val error: Boolean = false)

sealed interface Propuesta {
    val mapa: MapaEditable

    /** Cambios que pidió la IA en el chat, ya aplicados sobre una copia. */
    class Edicion(override val mapa: MapaEditable, val hecho: List<String>, val omitido: List<String>) : Propuesta

    /** Mapa que salió de leer un plano: nada se guardó todavía. */
    class Plano(override val mapa: MapaEditable, val zonasLeidas: List<String>) : Propuesta

    /**
     * Mapa nuevo de una plantilla o de «Descríbela», en VISTA PREVIA (`dryRun`): el servidor no guardó nada. Al confirmar se
     * guarda. `titulo` es lo que dice la tarjeta («Mapa de la plantilla»); `etiqueta`, el nombre del paso en el historial
     * («Plantilla Teatro»); `reemplaza`, si había un mapa que se cambia.
     */
    class Nuevo(override val mapa: MapaEditable, val zonas: List<String>, val titulo: String, val etiqueta: String, val reemplaza: Boolean) : Propuesta
}

class Pensando(val texto: String, val desdeMs: Long)

/** Lo que hay que confirmar antes de hacerlo (reemplazar el mapa o rehacerlo entero). */
sealed interface Pendiente {
    class Reconstruir(val op: OpEdicion.Reconstruir) : Pendiente
    class Paso(val paso: PasoFlujo) : Pendiente
    class Restaurar(val version: VersionMapa) : Pendiente
}

class EditorVM(
    private val svc: RecintosApi,
    private val cache: SiluetasCache,
    val recintoId: String,
    val nombre: String,
    private val alSiluetaNueva: (String, Silueta) -> Unit,
    private val reloj: () -> Long = { System.currentTimeMillis() },
) : ViewModel() {

    var carga by mutableStateOf<Carga<Unit>>(Carga.Cargando())
        private set
    var cargado: MapaCargado? = null
        private set
    var historial by mutableStateOf(HistorialMapa(MapaEditable.vacioNuevo()))
        private set
    var flujo by mutableStateOf<FlujoMapa?>(null)
        private set
    var propuesta by mutableStateOf<Propuesta?>(null)
        private set
    var vista by mutableStateOf<VistaMapa?>(null)
        private set
    /** Sube cada vez que hay un mapa nuevo (cargado, plantilla, propuesta): el lienzo vuelve a «ver todo». */
    var reencuadre by mutableStateOf(0)
        private set
    var ocupado by mutableStateOf<String?>(null)
        private set
    var guardando by mutableStateOf(false)
        private set
    var aviso by mutableStateOf<String?>(null)
    var falla by mutableStateOf<Falla?>(null)
    var pensando by mutableStateOf<Pensando?>(null)
        private set
    var pendiente by mutableStateOf<Pendiente?>(null)
    val chat = mutableStateListOf<MensajeChat>()
    var zonaElegida by mutableStateOf<String?>(null)

    val mapaVisible: MapaEditable get() = propuesta?.mapa ?: historial.actual
    val sinMapa: Boolean get() = historial.actual.vacio && propuesta == null

    private var trabajoIA: Job? = null
    private var versionVista = 0

    /** Suelta lo pesado (el mapa puede pesar 7 MB) al salir del editor y cancela lo que siga corriendo. */
    fun liberar() {
        trabajoIA?.cancel()
        cargado = null
        historial = HistorialMapa(MapaEditable.vacioNuevo())
        propuesta = null
        vista = null
        flujo = null
        pendiente = null
        chat.clear()
        marcadas.clear()
        bloqueos = emptyList()
        carga = Carga.Cargando()
    }

    /* Cargar */

    fun cargar() {
        carga = Carga.Cargando()
        viewModelScope.launch {
            try {
                val m = svc.cargarMapa(recintoId, RecintosHttp.Progreso { leidos, total -> carga = Carga.Cargando(leidos, total) })
                cargado = m
                historial = HistorialMapa(m.mapa)
                propuesta = null
                chat.clear()
                zonaElegida = null
                construirVista()
                carga = Carga.Listo(Unit)
                guardarSilueta(m.mapa)
                refrescarFlujo()
            } catch (e: Exception) {
                carga = Carga.Fallo(fallaDe(e))
            }
        }
    }

    private suspend fun guardarSilueta(mapa: MapaEditable) {
        if (mapa.vacio) return
        val s = withContext(Dispatchers.Default) { Silueta.de(mapa) }
        alSiluetaNueva(recintoId, s)
    }

    /** Por qué no se pudo leer el estado de publicación (null = bien o todavía leyendo). */
    var flujoFalla by mutableStateOf<Falla?>(null)
        private set

    private suspend fun refrescarFlujo() {
        try {
            flujo = svc.flujo(recintoId)
            flujoFalla = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            flujoFalla = fallaDe(e)
        }
    }

    fun recargarFlujo() {
        flujoFalla = null
        viewModelScope.launch { refrescarFlujo() }
    }

    /** El mapa que se ve (con la propuesta si hay una) como texto JSON, para el visor 3D. */
    fun mapaParaVisor(): String = mapaVisible.aJson().toString()

    /** Arma lo que se pinta a partir del mapa visible (en otro hilo: leer 8,000 butacas no debe congelar el dedo). */
    private suspend fun construirVista(nuevoMapa: Boolean = true) {
        val mapa = mapaVisible
        val v = withContext(Dispatchers.Default) { vistaDe(mapa) }
        vista = v
        if (nuevoMapa) reencuadre += 1
        versionVista += 1
    }

    private fun reconstruirVista() {
        viewModelScope.launch { construirVista(nuevoMapa = false) }
    }

    /* Edición directa */

    fun elegirZona(id: String?) { zonaElegida = id }

    fun renombrarZona(zonaId: String, nuevo: String) {
        val limpio = nuevo.trim()
        if (limpio.isEmpty()) return
        cambiar(MotorDeMapa.renombrar(historial.actual, zonaId, limpio), "Nombre de zona")
    }

    fun recolorearZona(zonaId: String, hex: String) {
        cambiar(MotorDeMapa.recolorear(historial.actual, zonaId, hex), "Color de zona")
    }

    /** «Nivel de precio» de una zona (1 = la más cara; `null` lo quita). Entra al historial: «Deshacer» lo revierte. */
    fun nivelDePrecioZona(zonaId: String, nivel: Int?) {
        cambiar(MotorDeMapa.nivelDePrecio(historial.actual, zonaId, nivel), "Nivel de precio")
    }

    /** «Proteger de la IA»: la IA solo podrá cambiarle el color a la zona. Entra al historial. */
    fun protegerZona(zonaId: String, protegida: Boolean) {
        cambiar(MotorDeMapa.proteger(historial.actual, zonaId, protegida), if (protegida) "Zona protegida" else "Zona sin protección")
    }

    private fun cambiar(nuevo: MapaEditable, etiqueta: String) {
        if (nuevo === historial.actual) return
        historial = historial.registrar(nuevo, etiqueta)
        propuesta = null
        reconstruirVista()
    }

    fun deshacer() {
        if (!historial.puedeDeshacer) return
        val etiqueta = historial.etiquetaDeshacer
        historial = historial.deshacer()
        propuesta = null
        aviso = "Se deshizo: ${etiqueta ?: "el último cambio"}."
        reconstruirVista()
    }

    fun rehacer() {
        if (!historial.puedeRehacer) return
        val etiqueta = historial.etiquetaRehacer
        historial = historial.rehacer()
        propuesta = null
        aviso = "Se rehízo: ${etiqueta ?: "el cambio"}."
        reconstruirVista()
    }

    /* Guardar */

    /** Guarda el borrador en el servidor. `alTerminar(true)` si quedó guardado (o no había nada que guardar). */
    fun guardar(alTerminar: (Boolean) -> Unit = {}) {
        if (guardando) return
        if (!historial.sinGuardar) { alTerminar(true); return }
        val mapa = historial.actual
        if (mapa.vacio) { aviso = "El mapa no tiene zonas todavía."; alTerminar(false); return }
        guardando = true
        falla = null
        viewModelScope.launch {
            try {
                svc.guardarMapa(recintoId, mapa)?.let { cargado = it }
                // Si entre tanto cambió el mapa, solo lo guardado queda como «al día».
                historial = if (historial.actual === mapa) historial.guardadoComo(mapa) else historial
                guardarSilueta(mapa)
                refrescarFlujo()
                aviso = "Borrador guardado."
                alTerminar(true)
            } catch (e: Exception) {
                falla = fallaDe(e)
                alTerminar(false)
            } finally {
                guardando = false
            }
        }
    }

    /* Crear el mapa */

    /**
     * Mapa nuevo desde plantilla, en VISTA PREVIA: el servidor arma el mapa y NO lo guarda (`dryRun`); se ve en pantalla y se
     * guarda al confirmar con «Usar este mapa». Lo anterior queda en el historial para deshacer.
     */
    fun aplicarPlantilla(p: PlantillaMapa, aforo: Int, zonas: Int? = null, alTerminar: (Boolean) -> Unit = {}) {
        trabajar("Armando el mapa…", alTerminar) {
            val r = svc.aplicarPlantilla(recintoId, p, aforo, zonas, RecintosHttp.Progreso { l, t -> progresoDescarga = l to t })
            recibirMapaNuevo(r, "Mapa de la plantilla", "Plantilla ${p.nombre}")
        }
    }

    fun describirSala(texto: String, alTerminar: (Boolean) -> Unit = {}) {
        trabajar("Entendiendo la sala…", alTerminar) {
            val r = svc.describirSala(recintoId, texto, RecintosHttp.Progreso { l, t -> progresoDescarga = l to t })
            recibirMapaNuevo(r, "Mapa según tu descripción", "Sala descrita")
        }
    }

    /** Un mapa nuevo del servidor: en vista previa (lo normal) queda como propuesta; si el servidor ya lo guardó (viejo), se toma. */
    private suspend fun recibirMapaNuevo(r: ResultadoMapaNuevo, titulo: String, etiqueta: String) {
        when (r) {
            is ResultadoMapaNuevo.Vista -> {
                propuesta = Propuesta.Nuevo(r.mapa, r.resumen.lineas(), titulo, etiqueta, reemplaza = !historial.actual.vacio)
                zonaElegida = null
                construirVista()
            }
            is ResultadoMapaNuevo.Guardado -> tomarMapaGuardado(r.capa, etiqueta)
        }
    }

    var progresoDescarga by mutableStateOf<Pair<Long, Long>?>(null)
        private set

    private suspend fun tomarMapaGuardado(m: MapaCargado, etiqueta: String) {
        cargado = m
        historial = historial.guardadoComo(m.mapa, etiqueta)
        propuesta = null
        zonaElegida = null
        construirVista()
        guardarSilueta(m.mapa)
        refrescarFlujo()
    }

    fun leerPlano(archivo: String, aforo: Int, notas: String, alTerminar: (Boolean) -> Unit = {}) {
        trabajar("Leyendo el plano. Tarda de 15 a 40 segundos…", alTerminar) {
            val p = svc.leerPlano(recintoId, archivo, aforo, notas)
            propuesta = Propuesta.Plano(p.mapa, p.zonasLeidas)
            construirVista()
        }
    }

    private fun trabajar(texto: String, alTerminar: (Boolean) -> Unit, bloque: suspend () -> Unit) {
        if (ocupado != null) return
        ocupado = texto
        pensando = Pensando(texto, reloj())
        falla = null
        progresoDescarga = null
        trabajoIA = viewModelScope.launch {
            try {
                bloque()
                alTerminar(true)
            } catch (e: Exception) {
                falla = fallaDe(e)
                alTerminar(false)
            } finally {
                ocupado = null
                pensando = null
                progresoDescarga = null
            }
        }
    }

    fun cancelarTrabajo() { trabajoIA?.cancel() }

    /* Chat con la IA */

    fun enviar(texto: String) {
        val limpio = texto.trim()
        if (limpio.isEmpty() || ocupado != null) return
        val base = mapaVisible
        val previo = propuesta as? Propuesta.Edicion
        chat += MensajeChat(true, limpio)
        ocupado = "Preparando el cambio…"
        pensando = Pensando("Preparando el cambio…", reloj())
        trabajoIA = viewModelScope.launch {
            try {
                val turnos = chat.dropLast(1).filter { !it.error }.map { TurnoChat(it.delUsuario, it.texto) }
                val r = svc.editarConIA(recintoId, limpio, base, turnos)
                if (r.ops.isEmpty()) {
                    chat += MensajeChat(false, r.texto.ifBlank { "No entendí el cambio. Dime la zona y qué quieres hacer." })
                    return@launch
                }
                val res = withContext(Dispatchers.Default) { MotorDeMapa.aplicar(base, r.ops) }
                val reconstruir = res.reconstruir
                if (reconstruir != null) {
                    chat += MensajeChat(false, r.texto.ifBlank { "Eso es rehacer todo el mapa." })
                    pendiente = Pendiente.Reconstruir(reconstruir)
                    return@launch
                }
                chat += MensajeChat(false, r.texto.ifBlank { "Listo, revisa la propuesta." })
                if (res.hecho.isEmpty()) {
                    propuesta = previo
                    if (res.omitido.isNotEmpty()) chat += MensajeChat(false, res.omitido.joinToString(" "), error = true)
                    return@launch
                }
                propuesta = Propuesta.Edicion(res.mapa, (previo?.hecho ?: emptyList()) + res.hecho, (previo?.omitido ?: emptyList()) + res.omitido)
                construirVista(nuevoMapa = false)
            } catch (e: Exception) {
                chat += MensajeChat(false, fallaDe(e).mensaje, error = true)
            } finally {
                ocupado = null
                pensando = null
            }
        }
    }

    fun aplicarPropuesta() {
        val p = propuesta ?: return
        if (guardando) return
        val etiqueta = when (p) {
            is Propuesta.Plano -> "Plano leído"
            is Propuesta.Nuevo -> p.etiqueta
            is Propuesta.Edicion -> "Cambio con IA"
        }
        historial = historial.registrar(p.mapa, etiqueta)
        propuesta = null
        zonaElegida = null
        aviso = when (p) {
            is Propuesta.Plano -> "Listo, el mapa del plano ya está en el borrador. Guárdalo para conservarlo."
            is Propuesta.Nuevo -> null
            is Propuesta.Edicion -> "Listo, ya está en el mapa. Guárdalo para conservarlo."
        }
        viewModelScope.launch { construirVista(nuevoMapa = p is Propuesta.Plano || p is Propuesta.Nuevo) }
        // Una plantilla o una descripción se guardan al confirmar (en la vista previa el servidor no guardó nada).
        if (p is Propuesta.Nuevo) guardar()
    }

    fun descartarPropuesta() {
        if (propuesta == null) return
        propuesta = null
        aviso = "Descartado. El mapa quedó como estaba."
        viewModelScope.launch { construirVista(nuevoMapa = false) }
    }

    /* Confirmaciones */

    fun confirmarPendiente() {
        when (val p = pendiente) {
            is Pendiente.Reconstruir -> aplicarPlantilla(p.op.plantilla, p.op.lugares, p.op.zonas)
            is Pendiente.Paso -> hacerPaso(p.paso)
            is Pendiente.Restaurar -> restaurar(p.version)
            null -> Unit
        }
        pendiente = null
    }

    /* Flujo de publicación */

    fun hacerPaso(paso: PasoFlujo) {
        if (ocupado != null) return
        guardar { guardado ->
            if (!guardado) return@guardar
            trabajar("Un momento…", {}) {
                flujo = svc.hacer(recintoId, paso)
                aviso = when (paso) {
                    PasoFlujo.ENVIAR_A_REVISION -> "Mapa enviado a revisión."
                    PasoFlujo.PUBLICAR -> "Mapa publicado."
                    PasoFlujo.VOLVER_A_BORRADOR -> "El mapa volvió a borrador."
                    PasoFlujo.ARCHIVAR -> "Mapa archivado."
                }
            }
        }
    }

    fun restaurar(v: VersionMapa) {
        trabajar("Restaurando la versión ${v.version}…", {}) {
            flujo = svc.restaurar(recintoId, v)
            val m = svc.cargarMapa(recintoId)
            tomarMapaGuardado(m, "Antes de restaurar")
            aviso = "Se restauró la versión ${v.version}."
        }
    }

    /* Bloquear lugares de un evento */

    var eventos by mutableStateOf<Carga<List<EventoDelRecinto>>>(Carga.Cargando())
        private set
    var eventoElegido by mutableStateOf<EventoDelRecinto?>(null)
        private set
    var bloqueos by mutableStateOf<List<BloqueoButaca>>(emptyList())
        private set
    val marcadas = mutableStateListOf<String>()
    var modoButacas by mutableStateOf(false)

    fun abrirBloqueos() {
        modoButacas = true
        marcadas.clear()
        if (eventos is Carga.Listo) return
        eventos = Carga.Cargando()
        viewModelScope.launch {
            try {
                val e = svc.eventosDelRecinto(recintoId)
                eventos = Carga.Listo(e)
                if (e.size == 1) elegirEvento(e[0])
            } catch (x: Exception) {
                eventos = Carga.Fallo(fallaDe(x))
            }
        }
    }

    fun cerrarBloqueos() { modoButacas = false; marcadas.clear() }

    /** Vuelve a la lista de eventos (el que se había elegido se suelta con sus bloqueos y lo elegido en el mapa). */
    fun cambiarEvento() { eventoElegido = null; marcadas.clear(); bloqueos = emptyList() }

    fun elegirEvento(e: EventoDelRecinto) {
        eventoElegido = e
        marcadas.clear()
        bloqueos = emptyList()
        viewModelScope.launch {
            try { bloqueos = svc.bloqueos(e.id) } catch (x: CancellationException) { throw x } catch (x: Exception) { falla = fallaDe(x) }
        }
    }

    fun alternarButaca(id: String) { if (!marcadas.remove(id)) marcadas.add(id) }

    val idsBloqueados: Set<String> get() = bloqueos.map { it.asientoId }.toSet()

    fun bloquear(motivo: String, categoria: CategoriaBloqueo, etiqueta: String, alTerminar: (Boolean) -> Unit) {
        val e = eventoElegido ?: return
        val layout = cargado?.layoutId ?: return
        if (ocupado != null || marcadas.isEmpty()) return
        val ids = marcadas.toList()
        trabajar("Bloqueando ${ids.size} ${if (ids.size == 1) "lugar" else "lugares"}…", alTerminar) {
            svc.bloquear(layout, e.id, ids, motivo, categoria, etiqueta)
            marcadas.clear()
            bloqueos = svc.bloqueos(e.id)
            aviso = if (ids.size == 1) "Lugar bloqueado." else "${ids.size} lugares bloqueados."
        }
    }

    fun liberar(bloqueosAliberar: List<BloqueoButaca>, motivo: String, categoria: CategoriaBloqueo, alTerminar: (Boolean) -> Unit) {
        val e = eventoElegido ?: return
        val layout = cargado?.layoutId ?: return
        if (ocupado != null || bloqueosAliberar.isEmpty()) return
        trabajar("Devolviendo a la venta…", alTerminar) {
            svc.liberar(layout, e.id, bloqueosAliberar.map { it.id }, motivo, categoria)
            bloqueos = svc.bloqueos(e.id)
            aviso = "Lugares devueltos a la venta."
        }
    }

    // Al final: `cargar()` toca propiedades declaradas arriba y debajo; con todo ya creado no hay orden que cuidar.
    init { cargar() }
}

/** El mapa listo para pintar: el dibujo (lector del comprador), el color de cada zona y su nombre. */
fun vistaDe(mapa: MapaEditable): VistaMapa? {
    val lector = parseMapaRecinto(mapa.aJson()) ?: return null
    val colores = HashMap<String, Color>()
    val nombres = HashMap<String, String>()
    val gris = ZONA_SIN_COLOR
    for (z in mapa.zonas) {
        colores[z.id] = colorDeHex(z.color, gris)
        nombres[z.id] = z.nombre
    }
    return VistaMapa(lector, colores, nombres)
}
