package mx.boletera.mobile.ui.visor3d

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.BtTamano
import mx.boletera.mobile.ui.BtTemas
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.animacionesActivas
import mx.boletera.mobile.ui.comun.seminegrita
import android.webkit.WebView

/*
 * Visor 3D del recinto y «vista desde tu asiento» (la misma escena que la web, empaquetada dentro de la app).
 *
 * Uso mínimo (ver INTEGRAR.md):
 *
 *     val control = rememberControlVisor3D()
 *     Visor3D(datos = datos, control = control, alVerPlano = { verPlano() }, alEvento = { … })
 *
 * La escena es nocturna en los dos temas (luces de sala sobre negro); los controles de encima son de la app y siguen
 * el tema (Noche o Marfil) con los tokens de SISTEMA-V2.
 */

sealed interface FaseVisor3D {
    data object Cargando : FaseVisor3D
    data object Listo : FaseVisor3D
    data class Fallo(val codigo: String, val mensaje: String) : FaseVisor3D
}

enum class GestosVisor3D {
    /** El visor se queda con el arrastre y el pellizco (pantalla completa, hoja del mapa). */
    SIEMPRE,

    /** Dentro de una página con scroll: no estorba hasta que la persona toca «Explorar en 3D». */
    TOCAR_PARA_EXPLORAR,
}

/**
 * Manda órdenes al visor y enseña su estado. Se crea con [rememberControlVisor3D] y se pasa a [Visor3D]; todo corre en el
 * hilo principal. Si una orden llega antes de que la página esté lista, se guarda y sale en orden.
 */
@Stable
class ControlVisor3D {
    var fase: FaseVisor3D by mutableStateOf(FaseVisor3D.Cargando)
        internal set
    var modo: ModoVisor3D by mutableStateOf(ModoVisor3D.ORBIT)
        internal set
    var asientoId: String? by mutableStateOf(null)
        internal set
    var calidad: CalidadVisor3D by mutableStateOf(CalidadVisor3D.MEDIA)
        internal set
    var capa: CapaVisor3D by mutableStateOf(CapaVisor3D.ZONAS)
        internal set

    /** Sube con cada «reintentar» o cuando el sistema mata el proceso del WebView: la vista se arma de nuevo. */
    internal var generacion: Int by mutableIntStateOf(0)

    /** El JSON que la página pide con `BtNativo.datos()`. */
    @Volatile
    internal var jsonPendiente: String? = null
    internal var vista: WebView? = null
    internal var cargaEnviada: Boolean by mutableStateOf(false)
    private var puenteListo = false
    private val cola = ArrayDeque<String>()

    /** Mirar el recinto desde ese asiento (la «vista desde tu asiento»). */
    fun verDesdeAsiento(asientoId: String) {
        modo = ModoVisor3D.SEAT
        this.asientoId = asientoId
        ejecutar(PuenteVisor3D.jsModo(ModoVisor3D.SEAT, asientoId))
    }

    /** Volver a la vista general del recinto. */
    fun verRecinto() {
        modo = ModoVisor3D.ORBIT
        asientoId = null
        ejecutar(PuenteVisor3D.jsModo(ModoVisor3D.ORBIT, null))
    }

    fun resaltarZona(id: String?) = ejecutar(PuenteVisor3D.jsResaltarZona(id))

    fun elegirCalidad(nueva: CalidadVisor3D) {
        calidad = nueva
        ejecutar(PuenteVisor3D.jsCalidad(nueva))
    }

    fun elegirCapa(nueva: CapaVisor3D) {
        capa = nueva
        ejecutar(PuenteVisor3D.jsCapa(nueva))
    }

    fun elegirTema(tema: TemaVisor3D) = ejecutar(PuenteVisor3D.jsTema(tema))

    /** Los asientos que la compra ya tiene elegidos (se pintan como elegidos). */
    fun fijarSeleccion(ids: List<String>) = ejecutar(PuenteVisor3D.jsSeleccion(ids))

    fun recentrar() = ejecutar(PuenteVisor3D.JS_RECENTRAR)

    /** En la vista desde el asiento: voltear hacia atrás. */
    fun mirarAtras() = ejecutar(PuenteVisor3D.JS_MIRAR_ATRAS)

    /** Arma otra vez el visor (tras un fallo). */
    fun reintentar() {
        puenteListo = false
        cargaEnviada = false
        cola.clear()
        vista = null
        fase = FaseVisor3D.Cargando
        generacion += 1
    }

    internal fun cargar(json: String) {
        jsonPendiente = json
        cargaEnviada = false
        if (puenteListo) enviarCarga()
    }

    private fun enviarCarga() {
        val v = vista ?: return
        v.evaluateJavascript(PuenteVisor3D.JS_CARGAR, null)
        cargaEnviada = true
        while (cola.isNotEmpty()) v.evaluateJavascript(cola.removeFirst(), null)
    }

    private fun ejecutar(js: String) {
        val v = vista
        if (v != null && puenteListo && cargaEnviada) v.evaluateJavascript(js, null) else cola.addLast(js)
    }

    internal fun recibir(evento: EventoVisor3D) {
        when (evento) {
            is EventoVisor3D.Puente -> {
                puenteListo = true
                if (jsonPendiente != null) enviarCarga()
            }
            is EventoVisor3D.Listo -> {
                calidad = evento.calidad
                fase = FaseVisor3D.Listo
            }
            is EventoVisor3D.Modo -> {
                modo = evento.modo
                asientoId = evento.asientoId
            }
            is EventoVisor3D.Calidad -> calidad = evento.calidad
            is EventoVisor3D.Error ->
                if (PuenteVisor3D.tiraElVisor(evento)) fase = FaseVisor3D.Fallo(evento.codigo, evento.mensaje)
            is EventoVisor3D.SinWebGL -> fase = FaseVisor3D.Fallo("sin-webgl", evento.motivo)
            is EventoVisor3D.AsientoTocado, is EventoVisor3D.ZonaTocada -> Unit
        }
    }

    internal fun fallo(codigo: String, mensaje: String) {
        if (fase !is FaseVisor3D.Listo || codigo == "proceso-perdido") fase = FaseVisor3D.Fallo(codigo, mensaje)
    }
}

@Composable
fun rememberControlVisor3D(): ControlVisor3D = remember { ControlVisor3D() }

/** Detrás de la escena (que es nocturna en los dos temas): el negro «Noche» del sistema. */
private val FONDO_ESCENA = BtTemas.Noche.canvas

/**
 * @param datos lo que se dibuja; la escena se arma otra vez solo si cambia su contenido (no por ser otra instancia). Los
 *   asientos elegidos (`datos.seleccion`) se actualizan sin reiniciar; para zona resaltada o modo usa los métodos de [control].
 * @param alVerPlano si no es `null`, el visor enseña el segmentado «Plano · 3D» y este es el que se llama al tocar
 *   «Plano» (la pantalla dueña cambia al mapa 2D). También es el camino del respaldo si el 3D no abre.
 * @param puedeVerDesdeAsiento enseña «Desde tu asiento» (con `true`, usa el último asiento tocado o el de `datos.seleccion`).
 * @param pausado `true` cuando el visor no se ve (otra pestaña, otra pantalla encima): se frena la escena y no gasta batería.
 */
@Composable
fun Visor3D(
    datos: DatosVisor3D,
    modifier: Modifier = Modifier,
    control: ControlVisor3D = rememberControlVisor3D(),
    alEvento: (EventoVisor3D) -> Unit = {},
    alVerPlano: (() -> Unit)? = null,
    puedeVerDesdeAsiento: Boolean = datos.seleccion.isNotEmpty(),
    gestos: GestosVisor3D = GestosVisor3D.SIEMPRE,
    mostrarControles: Boolean = true,
    pausado: Boolean = false,
) {
    val bt = LocalBt.current
    val alEventoActual by rememberUpdatedState(alEvento)
    val ultimoAsiento = remember { mutableStateOf<String?>(null) }
    var explorando by remember(gestos) { mutableStateOf(gestos == GestosVisor3D.SIEMPRE) }

    // Una orden del tema para los controles nativos y para la página (fondo de carga).
    LaunchedEffect(bt.oscuro, control.cargaEnviada) {
        if (control.cargaEnviada) control.elegirTema(if (bt.oscuro) TemaVisor3D.NOCHE else TemaVisor3D.MARFIL)
    }

    // Datos nuevos: se arma el JSON fuera del hilo principal (un recinto grande son varios MB) y se manda.
    LaunchedEffect(datos.claveCarga, control.generacion) {
        control.modo = datos.modo
        control.asientoId = datos.asientoId
        control.capa = datos.capa
        control.calidad = datos.calidad
        val json = withContext(Dispatchers.Default) { datos.aJson() }
        control.cargar(json)
    }

    // Los asientos elegidos cambian a cada toque: se mandan aparte, sin reiniciar la escena.
    LaunchedEffect(datos.seleccion) { control.fijarSeleccion(datos.seleccion) }

    // Si la página no contesta, o la escena no arranca, se cae al respaldo en vez de dejar un esqueleto eterno.
    LaunchedEffect(control.generacion) {
        delay(15_000)
        if (control.fase is FaseVisor3D.Cargando && !control.cargaEnviada) control.fallo("sin-puente", "La página del visor no respondió.")
    }
    LaunchedEffect(control.cargaEnviada, control.generacion) {
        if (!control.cargaEnviada) return@LaunchedEffect
        delay(30_000)
        if (control.fase is FaseVisor3D.Cargando) control.fallo("tiempo", "El visor 3D tardó demasiado en abrir.")
    }

    val dueno = LocalLifecycleOwner.current
    DisposableEffect(dueno, control.generacion) {
        val observador = LifecycleEventObserver { _, evento ->
            when (evento) {
                Lifecycle.Event.ON_PAUSE -> control.vista?.let { it.onPause(); it.pauseTimers() }
                Lifecycle.Event.ON_RESUME -> if (!pausado) control.vista?.let { it.onResume(); it.resumeTimers() }
                else -> Unit
            }
        }
        dueno.lifecycle.addObserver(observador)
        onDispose { dueno.lifecycle.removeObserver(observador) }
    }
    LaunchedEffect(pausado, control.generacion, control.fase) {
        control.vista?.let { if (pausado) { it.onPause(); it.pauseTimers() } else { it.onResume(); it.resumeTimers() } }
    }

    Box(
        modifier
            .background(FONDO_ESCENA)
            .clipToBounds()
            .semantics { contentDescription = "Recinto en 3D. Arrastra para girar y pellizca para acercar." },
    ) {
        key(control.generacion) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { contexto ->
                    val puente = PuenteNativoVisor3D(
                        alTexto = { texto ->
                            PuenteVisor3D.leerEvento(texto)?.let { e ->
                                if (e is EventoVisor3D.AsientoTocado && e.seleccionado) ultimoAsiento.value = e.id
                                control.recibir(e)
                                alEventoActual(e)
                            }
                        },
                        origenDatos = { control.jsonPendiente },
                    )
                    crearWebViewVisor3D(
                        contexto = contexto,
                        assets = contexto.assets,
                        puente = puente,
                        alProcesoPerdido = {
                            control.fallo("proceso-perdido", "El sistema cerró el visor para liberar memoria.")
                            alEventoActual(EventoVisor3D.Error("proceso-perdido", "El sistema cerró el visor para liberar memoria."))
                        },
                        depurable = BuildConfig.DEBUG,
                    ).also {
                        control.vista = it
                        it.loadUrl(ServidorAssetsVisor3D.URL_INICIAL)
                    }
                },
                update = { it.capturarGestos = explorando },
                onRelease = { vista ->
                    if (control.vista === vista) control.vista = null
                    vista.stopLoading()
                    vista.removeJavascriptInterface(PuenteVisor3D.NOMBRE_NATIVO)
                    vista.destroy()
                },
            )
        }

        when (val fase = control.fase) {
            FaseVisor3D.Cargando -> EsqueletoVisor3D(Modifier.fillMaxSize())
            FaseVisor3D.Listo -> Unit
            is FaseVisor3D.Fallo -> RespaldoVisor3D(
                fase,
                alVerPlano = alVerPlano,
                alReintentar = { control.reintentar() },
                modifier = Modifier.fillMaxSize(),
            )
        }

        if (control.fase is FaseVisor3D.Listo) {
            if (!explorando) {
                Box(
                    Modifier
                        .fillMaxSize()
                        .clickable(role = Role.Button, onClickLabel = "Explorar el recinto en 3D") { explorando = true },
                ) {
                    PildoraVidrio(
                        texto = "Explorar en 3D",
                        icono = Ph.ArrowsOut,
                        modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = Esp.M),
                    )
                }
            } else if (mostrarControles) {
                ControlesVisor3D(
                    control = control,
                    alVerPlano = alVerPlano,
                    puedeVerDesdeAsiento = puedeVerDesdeAsiento || ultimoAsiento.value != null || control.modo == ModoVisor3D.SEAT,
                    alVerDesdeAsiento = {
                        val id = control.asientoId ?: ultimoAsiento.value ?: datos.seleccion.lastOrNull()
                        if (id != null) control.verDesdeAsiento(id)
                    },
                    alSoltar = if (gestos == GestosVisor3D.TOCAR_PARA_EXPLORAR) ({ explorando = false }) else null,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
    }
}

// ───────────────────────── controles nativos ─────────────────────────

@Composable
private fun ControlesVisor3D(
    control: ControlVisor3D,
    alVerPlano: (() -> Unit)?,
    puedeVerDesdeAsiento: Boolean,
    alVerDesdeAsiento: () -> Unit,
    alSoltar: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val enAsiento = control.modo == ModoVisor3D.SEAT
    Box(modifier.padding(Esp.S + Esp.Mini)) {
        Column(Modifier.align(Alignment.TopStart), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            if (alVerPlano != null) SegmentadoPlano3D(alVerPlano)
            if (!enAsiento) {
                Row(
                    Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    ChipCapa("Precio", control.capa == CapaVisor3D.PRECIO) {
                        control.elegirCapa(if (control.capa == CapaVisor3D.PRECIO) CapaVisor3D.ZONAS else CapaVisor3D.PRECIO)
                    }
                    ChipCapa("Ocupación", control.capa == CapaVisor3D.OCUPACION) {
                        control.elegirCapa(if (control.capa == CapaVisor3D.OCUPACION) CapaVisor3D.ZONAS else CapaVisor3D.OCUPACION)
                    }
                }
            }
        }
        if (alSoltar != null) {
            PildoraVidrio(
                texto = "Listo",
                icono = Ph.Check,
                modifier = Modifier.align(Alignment.TopEnd),
                alTocar = alSoltar,
            )
        }
        Row(
            Modifier.align(Alignment.BottomStart),
            horizontalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            if (enAsiento) {
                PildoraVidrio("Vista general", Ph.MapTrifold, alTocar = { control.verRecinto() }, activa = true)
            } else if (puedeVerDesdeAsiento) {
                PildoraVidrio("Desde tu asiento", Ph.Eye, alTocar = alVerDesdeAsiento)
            }
        }
        Column(Modifier.align(Alignment.BottomEnd), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            if (enAsiento) BotonRedondoVidrio(Ph.ArrowUUpLeft, "Mirar atrás") { control.mirarAtras() }
            BotonRedondoVidrio(Ph.ArrowsClockwise, "Recentrar el recinto") { control.recentrar() }
        }
    }
}

@Composable
private fun SegmentadoPlano3D(alVerPlano: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        Modifier
            .clip(forma)
            .background(bt.glass)
            .border(BorderStroke(1.dp, bt.line), forma)
            .padding(3.dp)
            .semantics { contentDescription = "Vista del recinto" },
        horizontalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        SegmentoVidrio("Plano", activo = false, alTocar = alVerPlano)
        SegmentoVidrio("3D", activo = true, alTocar = {})
    }
}

@Composable
private fun SegmentoVidrio(texto: String, activo: Boolean, alTocar: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Box(
        Modifier
            .heightIn(min = BtTamano.Chip)
            .widthIn(min = 56.dp)
            .clip(forma)
            .background(if (activo) bt.goldWash else Color.Transparent)
            .then(if (activo) Modifier.border(BorderStroke(1.dp, bt.goldDeep), forma) else Modifier)
            .semantics {
                role = Role.Tab
                selected = activo
            }
            .clickable(enabled = !activo, onClick = alTocar)
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, style = Tipo.Secundario.seminegrita(), color = if (activo) bt.goldText else bt.text2)
    }
}

@Composable
private fun ChipCapa(texto: String, activo: Boolean, alTocar: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Box(
        Modifier
            .heightIn(min = BtTamano.Chip)
            .clip(forma)
            .background(if (activo) bt.goldWash else bt.glass)
            .border(BorderStroke(1.dp, if (activo) bt.goldDeep else bt.line), forma)
            .semantics {
                role = Role.Switch
                selected = activo
            }
            .clickable(onClick = alTocar)
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, style = Tipo.Secundario.seminegrita(), color = if (activo) bt.goldText else bt.text1)
    }
}

@Composable
private fun PildoraVidrio(
    texto: String,
    icono: ImageVector,
    modifier: Modifier = Modifier,
    activa: Boolean = false,
    alTocar: (() -> Unit)? = null,
) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        modifier
            .heightIn(min = BtTamano.TactilMinimo)
            .clip(forma)
            .background(if (activa) bt.goldWash else bt.glass)
            .border(BorderStroke(1.dp, if (activa) bt.goldDeep else bt.line), forma)
            .then(if (alTocar != null) Modifier.clickable(role = Role.Button, onClick = alTocar) else Modifier)
            .padding(horizontal = Esp.M),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Icon(icono, contentDescription = null, tint = if (activa) bt.goldText else bt.text1, modifier = Modifier.size(BtTamano.IconoFila))
        Text(texto, style = Tipo.Secundario.seminegrita(), color = if (activa) bt.goldText else bt.text1)
    }
}

@Composable
private fun BotonRedondoVidrio(icono: ImageVector, descripcion: String, alTocar: () -> Unit) {
    val bt = LocalBt.current
    Box(
        Modifier
            .size(BtTamano.TactilMinimo)
            .clip(CircleShape)
            .background(bt.glass)
            .border(BorderStroke(1.dp, bt.line), CircleShape)
            .semantics { contentDescription = descripcion }
            .clickable(role = Role.Button, onClick = alTocar),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icono, contentDescription = null, tint = bt.text1, modifier = Modifier.size(BtTamano.IconoAccion))
    }
}

// ───────────────────────── carga y respaldo ─────────────────────────

/** Mientras abre la escena: un teatro hecho de formas (escenario, tres filas de gradas) que respira. */
@Composable
private fun EsqueletoVisor3D(modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val alfa = if (animacionesActivas()) {
        val t = rememberInfiniteTransition(label = "esqueleto3d")
        t.animateFloat(
            initialValue = 0.35f,
            targetValue = 0.8f,
            animationSpec = infiniteRepeatable(tween(1100, easing = LinearEasing), RepeatMode.Reverse),
            label = "alfa",
        ).value
    } else {
        0.55f
    }
    val tono = bt.surface3.copy(alpha = alfa)
    Canvas(
        modifier
            .background(FONDO_ESCENA)
            .semantics { contentDescription = "Cargando el recinto en 3D" },
    ) {
        val w = size.width
        val h = size.height
        drawRoundRect(tono, Offset(w * 0.22f, h * 0.16f), Size(w * 0.56f, h * 0.09f), CornerRadius(10.dp.toPx()))
        for (i in 0 until 3) {
            val ancho = w * (0.46f + i * 0.16f)
            drawArc(
                color = tono,
                startAngle = 200f,
                sweepAngle = 140f,
                useCenter = false,
                topLeft = Offset((w - ancho) / 2f, h * (0.30f + i * 0.07f)),
                size = Size(ancho, h * 0.20f),
                style = Stroke(width = 14.dp.toPx(), cap = StrokeCap.Round),
            )
        }
    }
}

/** Si el 3D no abre (sin WebGL, memoria, tiempo): lo dice sin culpar a la persona y deja el plano a un toque. */
@Composable
private fun RespaldoVisor3D(
    fase: FaseVisor3D.Fallo,
    alVerPlano: (() -> Unit)?,
    alReintentar: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    Box(modifier.background(bt.surface2).padding(Esp.L), contentAlignment = Alignment.Center) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(Esp.M),
            modifier = Modifier.semantics { contentDescription = "El recinto en 3D no está disponible" },
        ) {
            Icon(Ph.WarningCircle, contentDescription = null, tint = bt.warn, modifier = Modifier.size(BtTamano.IconoVacio))
            Text("No pudimos abrir el 3D", style = Tipo.Subtitulo, color = bt.text1, textAlign = TextAlign.Center)
            Text(
                if (fase.codigo == "sin-webgl") "Este teléfono no puede dibujar el recinto en 3D. El plano funciona igual." else "Algo falló al abrir el recinto en 3D. El plano sigue disponible.",
                style = Tipo.Secundario,
                color = bt.text2,
                textAlign = TextAlign.Center,
            )
            Spacer(Modifier.height(Esp.S))
            if (alVerPlano != null) {
                BotonBT("Ver el plano", alVerPlano, estilo = EstiloBoton.Primario)
                if (fase.codigo != "sin-webgl") BotonBT("Reintentar", alReintentar, estilo = EstiloBoton.Secundario)
            } else if (fase.codigo != "sin-webgl") {
                BotonBT("Reintentar", alReintentar, estilo = EstiloBoton.Primario)
            }
        }
    }
}
