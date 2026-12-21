package mx.boletera.mobile.ui.taquilla

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.TaquillaApi
import mx.boletera.mobile.data.TipoErrorPersonal
import mx.boletera.mobile.data.errorParaPersonal
import mx.boletera.mobile.data.parseMapaRecinto
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.EnfoqueMapa
import mx.boletera.mobile.ui.mapa.FaseAsientos
import mx.boletera.mobile.ui.mapa.FaseMapa
import mx.boletera.mobile.ui.mapa.MapaUi
import mx.boletera.mobile.ui.mapa.MapaZonas
import mx.boletera.mobile.ui.mapa.ZonaMapa
import mx.boletera.mobile.ui.mapa.construirZonas
import org.json.JSONObject

/** Cómo se ve el lugar exacto: el plano del recinto o la lista accesible (sección → fila → asiento). */
enum class VistaDeLugar { PLANO, LISTA }

/**
 * El estado del lugar exacto de UNA venta de taquilla: el plano leído, el estado de cada asiento, lo que se va eligiendo y lo que
 * se le dice al cajero. No dibuja nada: `TaquillaLugarUi.kt` lo lee. Vive dentro de `TaquillaViewModel` (una sola instancia).
 *
 * Los asientos NO se apartan al elegirlos: se apartan al abrir el cobro (el apartado de siempre, T8) y la orden los consume. Si otro
 * aparato se quedó con uno antes, el cobro lo dice y se vuelve aquí con el aviso.
 */
class LugarEstado(
    private val scope: CoroutineScope,
    private val api: TaquillaApi,
) {
    /** La página de elegir lugar está a la vista. */
    var abierta by mutableStateOf(false)
        private set

    /** El evento cuyo plano está leído (o se está leyendo). */
    var eventId by mutableStateOf("")
        private set

    /** Lo que el plano del comprador necesita para dibujarse (`MapaSeccion`). */
    var mapaUi by mutableStateOf(MapaUi())
        private set
    var zonas by mutableStateOf<MapaZonas?>(null)
        private set

    /** Lo tocado en esta página (todos de la misma zona); la venta lo toma con «Usar N asientos». */
    var elegidos by mutableStateOf<List<AsientoElegido>>(emptyList())
        private set

    /** La zona con la que se trabaja: la de la venta al abrir y la que se toque después. */
    var ofertaId by mutableStateOf<String?>(null)
        private set

    /** «Centra esta zona»: cambia cada vez que se pide. */
    var enfoque by mutableStateOf<EnfoqueMapa?>(null)
        private set

    /** Por qué no hay plano (sin señal, error del servidor); null si todo va bien. */
    var fallo by mutableStateOf<String?>(null)
        private set

    /** Lo último que hay que decir: «Otro aparato ya tomó…», «Máximo 6 asientos». */
    var aviso by mutableStateOf<String?>(null)
        private set

    var vista by mutableStateOf(VistaDeLugar.PLANO)

    /** La sección que se muestra en la lista (id de `SeccionMapa`); null = la de la venta; [TODAS_LAS_SECCIONES] = el índice de secciones. */
    var seccionDeLista by mutableStateOf<String?>(null)

    companion object {
        /** Valor de [seccionDeLista] cuando la persona pide ver todas las secciones. */
        const val TODAS_LAS_SECCIONES = ""
    }

    private var ofertas by mutableStateOf<List<PosOferta>>(emptyList())

    /** La piel v4 del plano (colores de la pantalla y del evento); null = la de siempre. Las zonas se pintan con ella. */
    private var estiloPlano: mx.boletera.mobile.ui.mapa.EstiloPlano? = null

    /** Cambia la piel del plano (Marfil o Noche) y vuelve a pintar las zonas con sus colores. */
    fun usarEstilo(estilo: mx.boletera.mobile.ui.mapa.EstiloPlano) {
        if (estiloPlano === estilo) return
        estiloPlano = estilo
        if (mapaUi.mapa != null) rearmarZonas()
    }
    private var trabajoPlano: Job? = null
    private var trabajoAsientos: Job? = null
    private var pedidosDeEnfoque = 0

    // ───────────── Lo que se ve ─────────────

    /** El evento no trae plano: la venta sigue por zona y cantidad. */
    val sinPlano: Boolean get() = mapaUi.fase == FaseMapa.SIN_MAPA

    val hayPlano: Boolean get() = mapaUi.fase == FaseMapa.LISTO && zonas != null

    /** ¿Hay asientos numerados que elegir? Una zona general o un evento sin plano no ofrecen el botón. */
    val hayAsientosNumerados: Boolean get() = hayPlano && mapaUi.mapa?.tieneAsientos == true

    /**
     * «Elegir lugar exacto» se ofrece solo cuando ya se leyó el plano de ESTA función y trae asientos numerados; si el plano no se
     * pudo leer (señal débil) también, porque la página trae «Reintentar» y no se pierde la venta por asiento.
     */
    fun sePuedeOfrecer(funcionId: String?): Boolean =
        funcionId != null && eventId == funcionId && (fallo != null || hayAsientosNumerados)

    val oferta: PosOferta? get() = ofertas.firstOrNull { it.id == ofertaId }

    /** Cuántos asientos se pueden elegir: lo que quede libre de la zona, hasta 99. */
    val maximo: Int get() = LugarExacto.maximo(oferta?.libres)

    // ───────────── Abrir y cerrar ─────────────

    /**
     * Lee el plano de `funcionId` en segundo plano para saber, ANTES de ofrecer el botón, si hay asientos que elegir. Sin señal no
     * se pide nada (el plano viene del servidor). Si el plano de esta función ya está leído, solo se actualizan las zonas.
     */
    fun precargar(funcionId: String, nuevas: List<PosOferta>) {
        ofertas = nuevas
        if (eventId == funcionId && (hayPlano || sinPlano)) {
            if (hayPlano) rearmarZonas()
            return
        }
        if (eventId == funcionId && trabajoPlano?.isActive == true) return
        leerPlano(funcionId)
    }

    /**
     * Abre la página con los asientos que la venta ya trae. `aviso` es lo que hay que decir de entrada (un asiento ganado por otro).
     * Los estados de los asientos se piden de nuevo cada vez: pudieron cambiar desde la última vez.
     */
    fun abrir(funcionId: String, nuevas: List<PosOferta>, zonaId: String?, confirmados: List<AsientoElegido>, avisoInicial: String? = null) {
        ofertas = nuevas
        ofertaId = zonaId
        elegidos = LugarExacto.deLaZona(confirmados, zonaId)
        aviso = avisoInicial
        fallo = null
        seccionDeLista = null
        abierta = true
        if (eventId != funcionId || (!hayPlano && !sinPlano)) {
            leerPlano(funcionId)
        } else {
            if (hayPlano) rearmarZonas()
            trabajoAsientos?.cancel()
            mapaUi = mapaUi.copy(faseAsientos = FaseAsientos.NINGUNA, asientos = emptyMap())
            if (hayAsientosNumerados) cargarAsientos(forzar = true)
        }
        if (zonaId != null) acercarALaZona()
    }

    /** Cierra la página sin cambiar la venta. */
    fun cerrar() {
        abierta = false
        aviso = null
    }

    /** Lo olvida todo (cambió el cajero o terminó la sesión). */
    fun olvidar() {
        trabajoPlano?.cancel()
        trabajoAsientos?.cancel()
        abierta = false
        eventId = ""
        mapaUi = MapaUi()
        zonas = null
        elegidos = emptyList()
        ofertaId = null
        enfoque = null
        fallo = null
        aviso = null
        ofertas = emptyList()
    }

    fun reintentar() {
        if (eventId.isEmpty()) return
        fallo = null
        leerPlano(eventId)
    }

    // ───────────── Leer el plano y el estado de los asientos ─────────────

    private fun leerPlano(funcionId: String) {
        trabajoPlano?.cancel()
        trabajoAsientos?.cancel()
        eventId = funcionId
        mapaUi = MapaUi(eventId = funcionId, fase = FaseMapa.CARGANDO)
        zonas = null
        trabajoPlano = scope.launch {
            try {
                val crudo = api.planoDelEvento(funcionId)
                // Un recinto grande trae 17,600 asientos: se lee fuera del hilo principal.
                val (mapa, texto) = withContext(Dispatchers.Default) {
                    val json = JSONObject(crudo)
                    parseMapaRecinto(json) to json.toString()
                }
                if (eventId != funcionId) return@launch
                if (mapa == null) {
                    mapaUi = MapaUi(funcionId, FaseMapa.SIN_MAPA)
                    return@launch
                }
                // Las ofertas se leen AHORA: pudieron cambiar (cupo, agotada) mientras llegaba el plano.
                val actuales = ofertas
                val unidas = withContext(Dispatchers.Default) { construirZonas(mapa, actuales.map(LugarExacto::ofertaParaElPlano), estiloPlano) }
                if (eventId != funcionId) return@launch
                mapaUi = MapaUi(funcionId, FaseMapa.LISTO, mapa, snapshotJson = texto)
                zonas = unidas
                fallo = null
                // Con la página ya abierta (venía de «Reintentar» o de un asiento ganado por otro) se revisan los lugares de una vez.
                if (abierta && mapa.tieneAsientos) {
                    cargarAsientos(forzar = true)
                    if (ofertaId != null) acercarALaZona()
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (eventId != funcionId) return@launch
                if (e is ApiException && e.code == 404) {
                    // El evento no tiene plano: se vende por zona y cantidad.
                    mapaUi = MapaUi(funcionId, FaseMapa.SIN_MAPA)
                } else {
                    // El plano sigue «cargando» para `precargar` (se vuelve a pedir) y la página dice por qué con «Reintentar».
                    fallo = if (errorParaPersonal(e).tipo == TipoErrorPersonal.SIN_SENAL) LugarExacto.SIN_SENAL else LugarExacto.FALLO_AL_LEER
                }
            }
        }
    }

    /** Las ofertas cambiaron (cupo, agotada): las zonas del plano se vuelven a unir a ellas. */
    private fun rearmarZonas() {
        val mapa = mapaUi.mapa ?: return
        val unidas = ofertas
        val funcionId = eventId
        scope.launch {
            val nuevas = withContext(Dispatchers.Default) { construirZonas(mapa, unidas.map(LugarExacto::ofertaParaElPlano), estiloPlano) }
            if (eventId == funcionId) zonas = nuevas
        }
    }

    /**
     * Pide el estado de cada asiento (libre, apartado, ocupado) en páginas de 5,000. Sin señal queda `SIN_SENAL` y el plano de
     * zonas sigue sirviendo. Al terminar, lo elegido que otro aparato ya tomó sale de la selección y se avisa.
     */
    fun cargarAsientos(forzar: Boolean = false) {
        val m = mapaUi
        if (m.fase != FaseMapa.LISTO || m.mapa?.tieneAsientos != true) return
        if (!forzar && (m.faseAsientos == FaseAsientos.CARGANDO || m.faseAsientos == FaseAsientos.LISTA)) return
        val funcionId = m.eventId
        trabajoAsientos?.cancel()
        mapaUi = mapaUi.copy(faseAsientos = FaseAsientos.CARGANDO)
        trabajoAsientos = scope.launch {
            try {
                val todos = HashMap<String, EstadoAsiento>()
                var cursor: String? = null
                var paginas = 0
                do {
                    val pagina = api.paginaDeAsientos(funcionId, cursor)
                    todos.putAll(pagina.estados)
                    cursor = pagina.siguiente
                    paginas++
                    if (cursor != null) delay(125)
                } while (cursor != null && paginas < 30)
                if (mapaUi.eventId != funcionId) return@launch
                mapaUi = mapaUi.copy(faseAsientos = FaseAsientos.LISTA, asientos = todos)
                soltarNoLibres(todos)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                if (mapaUi.eventId == funcionId) mapaUi = mapaUi.copy(faseAsientos = FaseAsientos.SIN_SENAL)
            }
        }
    }

    /** Un asiento que otro aparato ya apartó o vendió sale de la selección en cuanto se sabe, y se dice. */
    private fun soltarNoLibres(estados: Map<String, EstadoAsiento>) {
        val (libres, perdidos) = LugarExacto.separarNoLibres(elegidos, estados)
        if (perdidos.isEmpty()) return
        elegidos = libres
        aviso = LugarExacto.avisoDePerdidos(perdidos.size)
    }

    /** Acerca el plano a los asientos de la zona de la venta (el mismo camino que «Elegir asientos» de la tarjeta de la zona). */
    fun acercarALaZona() {
        val id = ofertaId ?: return
        pedidosDeEnfoque++
        enfoque = EnfoqueMapa(ofertaId = id, n = pedidosDeEnfoque, asientos = true)
    }

    // ───────────── Lo que pasa en el plano y en la lista ─────────────

    /** La zona se tocó en el plano: pasa a ser la de la venta y los asientos de otra zona se sueltan. */
    fun elegirDelMapa(zona: ZonaMapa) {
        val o = zona.oferta ?: return
        ofertaId = o.id
        elegidos = LugarExacto.deLaZona(elegidos, o.id)
        aviso = null
    }

    /** Los asientos tocados en el plano; si son de otra zona, esa zona pasa a ser la de la venta. */
    fun elegirAsientos(lista: List<AsientoElegido>, zona: ZonaMapa) {
        elegidos = lista
        zona.oferta?.let { ofertaId = it.id }
        aviso = null
    }

    /** Un asiento tocado en la lista. */
    fun alternar(asiento: AsientoElegido) {
        val tope = ofertas.firstOrNull { it.id == asiento.ofertaId }?.libres.let { LugarExacto.maximo(it) }
        val (lista, dicho) = LugarExacto.alternar(elegidos, asiento, tope)
        elegidos = lista
        ofertaId = asiento.ofertaId
        aviso = dicho
    }

    fun quitarTodos() {
        elegidos = emptyList()
        aviso = null
    }

    fun descartarAviso() {
        aviso = null
    }
}
