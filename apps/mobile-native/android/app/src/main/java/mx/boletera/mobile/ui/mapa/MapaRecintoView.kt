package mx.boletera.mobile.ui.mapa

import mx.boletera.mobile.ui.LocalBt
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.PointerInputScope
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.testTag
import androidx.compose.foundation.clickable
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.platform.LocalViewConfiguration
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.MapaRecinto
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comprador.BotonSecundario
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import mx.boletera.mobile.ui.comun.Ph

/*
 * Mapa del recinto del comprador (capataz §2o). Va arriba de la lista de zonas en la ficha del evento:
 *  - Dibuja el recinto con Canvas (sin WebView) a partir de lo que el API ya manda.
 *  - Tocar una zona la elige; tocar un asiento (al acercar) lo elige; la pastilla dice precio y disponibles.
 *  - Pellizco, arrastre, doble toque y «Ver todo», con límites y resortes (quietos con «Quitar animaciones»).
 *  - Con un dedo y el mapa en «Ver todo», el dedo sigue moviendo la página (no se queda atrapado en el mapa).
 */

/** Lo que se ve de una pastilla: de qué zona (y asiento) habla y un mensaje opcional. */
internal data class EstadoPastilla(val zona: Int, val asiento: Int = -1, val mensaje: String? = null)

/** La cámara y sus movimientos, fuera de la recomposición: el dibujo la lee, no la observa Compose. */
@Stable
internal class ControlMapa(
    val mapa: MapaRecinto,
    private val scope: CoroutineScope,
    val densidad: Float,
) {
    var camara by mutableStateOf<Camara?>(null)
        private set
    var enEncuadre by mutableStateOf(true)
        private set
    var ancho = 0f
        private set
    var alto = 0f
        private set
    var reducido = false

    /** Observado: de aquí sale `enVistaGeneral`, que decide qué rótulos se ven; al girar puede cambiar sin que se mueva la cámara. */
    private var encuadreCam by mutableStateOf<Camara?>(null)
    private var escMin = 1f
    private var escMax = 1f
    private var trabajo: Job? = null

    val escalaMax: Float get() = escMax

    fun medir(w: Float, h: Float) {
        // Se llama desde la fase de medida: leer la cámara aquí no debe volver a medir el lienzo en cada cuadro.
        Snapshot.withoutReadObservation { medirSinObservar(w, h) }
    }

    private fun medirSinObservar(w: Float, h: Float) {
        if (w <= 0f || h <= 0f) return
        ancho = w
        alto = h
        val enc = encuadre(mapa.limites, w, h)
        val reajustar = camara == null || enEncuadre
        encuadreCam = enc
        escMin = escalaMinima(enc)
        escMax = escalaMaxima(enc, mapa.pasoAsiento, densidad, mapa.tieneAsientos)
        val nueva = if (reajustar) enc else limitarCam(camara!!)
        camara = nueva
        enEncuadre = estaEnEncuadre(nueva, enc)
    }

    private fun limitarCam(c: Camara): Camara =
        limitar(c, mapa.limites, ancho, alto, escMin, escMax, ReglasCamara.MARGEN_DP * densidad)

    private fun poner(c: Camara) {
        val l = limitarCam(c)
        camara = l
        encuadreCam?.let { enEncuadre = estaEnEncuadre(l, it) }
    }

    fun detener() { trabajo?.cancel() }

    fun volarA(destino: Camara) {
        val desde = camara ?: return
        val meta = limitarCam(destino)
        trabajo?.cancel()
        if (reducido) { poner(meta); return }
        trabajo = scope.launch {
            val avance = Animatable(0f)
            avance.animateTo(1f, spring(dampingRatio = 0.86f, stiffness = Spring.StiffnessMediumLow)) {
                poner(interpolar(desde, meta, value))
            }
            poner(meta)
        }
    }

    fun verTodo() { encuadreCam?.let { volarA(it) } }

    fun acercar(factor: Float, fx: Float = ancho / 2f, fy: Float = alto / 2f) {
        val c = camara ?: return
        volarA(zoomAlrededor(c, factor, fx, fy, ancho, alto, escMin, escMax))
    }

    /** Pellizco y arrastre: sigue al dedo sin resorte. */
    fun transformar(centro: Offset, pan: Offset, zoom: Float) {
        var c = camara ?: return
        if (zoom != 1f) c = zoomAlrededor(c, zoom, centro.x, centro.y, ancho, alto, escMin, escMax)
        if (pan != Offset.Zero) c = moverPantalla(c, pan.x, pan.y)
        poner(c)
    }

    fun dobleToque(p: Offset) {
        val c = camara ?: return
        val enc = encuadreCam ?: return
        if (c.escala < enc.escala * 1.8f) acercar(2.6f, p.x, p.y) else verTodo()
    }

    /** Centra una zona y la deja ocupando algo más de la mitad del marco. */
    fun volarAZona(z: ZonaMapa) {
        volarA(camaraParaRect(z.seccion.limites, ancho, alto, 0.62f, escMin, escMax))
    }

    /**
     * «Lupa»: un toque sobre asientos todavía chicos acerca el mapa alrededor del dedo hasta que cada asiento tenga 40 dp
     * de pantalla (MAPA-A4-04). El siguiente toque ya elige.
     */
    fun acercarConLupa(p: Offset) {
        val c = camara ?: return
        val meta = escalaParaAsientos(ReglasCamara.ASIENTO_COMODO_DP, mapa.pasoAsiento, densidad).coerceIn(escMin, escMax)
        if (meta <= c.escala * 1.05f) return
        volarA(zoomAlrededor(c, meta / c.escala, p.x, p.y, ancho, alto, escMin, escMax))
    }

    /** Acerca hasta que los asientos de la zona queden cómodos para el dedo, centrado en ella. */
    fun volarAAsientos(z: ZonaMapa) {
        val escala = escalaParaElegirAsientos(mapa.pasoAsiento, densidad, encuadreCam?.escala ?: escMin).coerceIn(escMin, escMax)
        volarA(Camara(escala, z.seccion.cx, z.seccion.cy))
    }

    fun pasoPx(): Float = (camara?.escala ?: 0f) * mapa.pasoAsiento

    /** El mapa casi sin acercar: la vista de bloques de zona con precio (con la piel v4 los asientos aún no se dibujan). */
    fun enVistaGeneral(c: Camara): Boolean {
        val enc = encuadreCam ?: return false
        return esVistaGeneral(c, enc)
    }

    /**
     * Al elegir un asiento lo trae al centro del plano (sin cambiar el zoom) si quedó cerca de un borde; si ya está en la parte de en
     * medio, el mapa no se mueve para no marear a quien elige varios seguidos.
     */
    fun centrarSiHaceFalta(x: Float, y: Float) {
        val c = camara ?: return
        if (ancho <= 0f || alto <= 0f) return
        if (!estaEnElCentro(mundoAPantallaX(c, x, ancho), mundoAPantallaY(c, y, alto), ancho, alto)) volarA(Camara(c.escala, x, y))
    }
}

/** Lo que una franja de controles propia (fuera del dibujo del plano) puede pedirle al mapa: acercar, alejar y «Ver todo». */
@Stable
class AccionesMapa internal constructor(
    private val control: ControlMapa,
    private val alVerTodo: () -> Unit,
) {
    /** Verdadero cuando el mapa ya está en «Ver todo» (el botón no tiene nada que volver a ver). */
    val enEncuadre: Boolean get() = control.enEncuadre
    fun acercar() = control.acercar(1.8f)
    fun alejar() = control.acercar(1f / 1.8f)
    fun verTodo() = alVerTodo()
}

/**
 * La sección «mapa» de la ficha: el mapa con su leyenda, el esqueleto mientras carga o el aviso de recinto sin
 * mapa. `alto` fija el alto del lienzo (una columna); sin él, el lienzo llena el espacio que le den (dos paneles).
 */
@Composable
fun MapaSeccion(
    ui: MapaUi,
    zonas: MapaZonas?,
    ofertaElegidaId: String?,
    asientosElegidos: List<AsientoElegido>,
    enfoque: EnfoqueMapa?,
    maxAsientos: Int,
    onElegirZona: (ZonaMapa) -> Unit,
    onAsientos: (List<AsientoElegido>, ZonaMapa) -> Unit,
    onNecesitaAsientos: () -> Unit,
    onReintentarAsientos: () -> Unit,
    modifier: Modifier = Modifier,
    alto: Dp? = null,
    /** Mapa a pantalla completa (SISTEMA-V2 §5.3): sin marco ni esquinas, sin leyenda; la hoja de la zona la pone quien llama. */
    aSangre: Boolean = false,
    /** Qué tanto bajan los botones de acercar/alejar para no quedar bajo los controles de arriba (solo a sangre). */
    controlesArriba: Dp = 0.dp,
    /** La piel v4 del plano (fondo, rampa del evento, asientos como teclas); null = el plano de siempre. */
    estilo: EstiloPlano? = null,
    /**
     * Vista previa dentro de una página con scroll (la ficha del evento): solo se mira. Sin gestos, sin botones de acercar, sin hoja
     * ni leyenda; un toque encima lo resuelve quien la pone.
     */
    vistaPrevia: Boolean = false,
    /**
     * Una franja propia de controles (acercar, alejar, «Ver todo» y lo que quien llama agregue) que va ENCIMA del dibujo y no sobre él:
     * el plano se mide con el alto que de verdad le queda y los botones nunca tapan asientos. Con ella, el mapa no dibuja sus botones
     * flotantes. Solo con `aSangre`.
     */
    franja: (@Composable (AccionesMapa) -> Unit)? = null,
) {
    val lienzo = if (alto != null) Modifier.fillMaxWidth().height(alto) else Modifier.fillMaxSize()
    when {
        ui.fase == FaseMapa.CARGANDO -> EsqueletoMapa(modifier.then(lienzo))
        ui.fase == FaseMapa.SIN_MAPA || ui.mapa == null || zonas == null || zonas.zonas.isEmpty() -> SinMapaAviso(modifier)
        else -> Column(modifier) {
            // «Acerca el mapa…» solo mientras no se ven los asientos: con el mapa ya acercado el aviso estorba (paridad con iOS r7).
            var asientosALaVista by remember(ui.mapa) { mutableStateOf(false) }
            MapaLienzo(
                ui = ui,
                mapa = ui.mapa,
                zonas = zonas,
                ofertaElegidaId = ofertaElegidaId,
                elegidos = asientosElegidos,
                enfoque = enfoque,
                maxAsientos = maxAsientos,
                onElegirZona = onElegirZona,
                onAsientos = onAsientos,
                onNecesitaAsientos = onNecesitaAsientos,
                onReintentarAsientos = onReintentarAsientos,
                alto = alto,
                onAsientosALaVista = { asientosALaVista = it },
                aSangre = aSangre,
                controlesArriba = controlesArriba,
                estilo = estilo,
                vistaPrevia = vistaPrevia,
                franja = franja,
            )
            if (!aSangre && !vistaPrevia) LeyendaMapa(
                zonas.tramos, zonas.hayAgotadas, ui.mapa.tieneAsientos,
                nombresPorTramo = nombresDeTramos(zonas),
                // Acostado en un teléfono no hay alto para una pista: el mapa y la tarjeta ya lo dicen todo (A6-MAPA-04, A6-MAPA-06).
                mostrarPista = asientosElegidos.isEmpty() && !asientosALaVista && LocalConfiguration.current.screenHeightDp >= 480,
            )
        }
    }
}

@Composable
private fun ColumnScope.MapaLienzo(
    ui: MapaUi,
    mapa: MapaRecinto,
    zonas: MapaZonas,
    ofertaElegidaId: String?,
    elegidos: List<AsientoElegido>,
    enfoque: EnfoqueMapa?,
    maxAsientos: Int,
    onElegirZona: (ZonaMapa) -> Unit,
    onAsientos: (List<AsientoElegido>, ZonaMapa) -> Unit,
    onNecesitaAsientos: () -> Unit,
    onReintentarAsientos: () -> Unit,
    /** Alto fijo del lienzo (una columna); null = llena lo que le den (dos paneles). */
    alto: Dp?,
    /** Avisa cuando el mapa se acerca lo bastante para ver los asientos (o se aleja de nuevo). */
    onAsientosALaVista: (Boolean) -> Unit = {},
    aSangre: Boolean = false,
    controlesArriba: Dp = 0.dp,
    estilo: EstiloPlano? = null,
    vistaPrevia: Boolean = false,
    franja: (@Composable (AccionesMapa) -> Unit)? = null,
) {
    val densidad = LocalDensity.current
    val d = densidad.density
    val scope = rememberCoroutineScope()
    val medidor = rememberTextMeasurer(cacheSize = 256)
    val haptico = LocalHapticFeedback.current
    val reducido = rememberMovimientoReducido()
    val lector = rememberLectorActivo()
    val zs = zonas.zonas

    val pintura = remember(mapa, zonas, d, densidad.fontScale, estilo) {
        PinturaMapa(mapa, zonas, medidor, densidad, densidad.fontScale.coerceIn(1f, 1.3f), estilo)
    }
    val control = remember(mapa) { ControlMapa(mapa, scope, d) }
    control.reducido = reducido

    var pastilla by remember(mapa) { mutableStateOf<EstadoPastilla?>(null) }
    val idsElegidos = remember(elegidos) { elegidos.map { it.id }.toSet() }
    val indiceElegida = remember(zonas, ofertaElegidaId) { zs.indexOfFirst { it.ofertaId != null && it.ofertaId == ofertaElegidaId } }

    // Lo que los gestos necesitan leer sin reiniciarse.
    val uiActual by rememberUpdatedState(ui)
    val elegidosActual by rememberUpdatedState(elegidos)
    val maxActual by rememberUpdatedState(maxAsientos)
    val elegirActual by rememberUpdatedState(onElegirZona)
    val asientosActual by rememberUpdatedState(onAsientos)
    val necesitaActual by rememberUpdatedState(onNecesitaAsientos)

    // «Centrar la zona» cuando se eligió desde la lista.
    LaunchedEffect(enfoque?.n) {
        val e = enfoque ?: return@LaunchedEffect
        val i = zs.indexOfFirst { it.ofertaId == e.ofertaId }
        if (i >= 0 && control.camara != null) {
            // «Elegir asientos» de la hoja: el mapa baja hasta los asientos de la zona; si no, solo la centra.
            if (e.asientos && zs[i].seccion.tieneAsientos) {
                necesitaActual()
                control.volarAAsientos(zs[i])
            } else control.volarAZona(zs[i])
            pastilla = EstadoPastilla(i)
        }
    }
    // Pedir los asientos la primera vez que se acerca lo bastante para verlos.
    LaunchedEffect(mapa) {
        if (!mapa.tieneAsientos) return@LaunchedEffect
        snapshotFlow { control.pasoPx() >= ReglasCamara.ASIENTO_VISIBLE_DP * d }
            .distinctUntilChanged()
            .filter { it }
            .collect { necesitaActual() }
    }

    val cercaDeAsientos by remember(control) { derivedStateOf { control.pasoPx() >= ReglasCamara.ASIENTO_VISIBLE_DP * d } }
    LaunchedEffect(cercaDeAsientos) { onAsientosALaVista(cercaDeAsientos) }

    fun tocarAsiento(zona: ZonaMapa, i: Int) {
        val a = zona.seccion.asientos ?: return
        val idx = zs.indexOf(zona)
        val oferta = zona.oferta
        if (oferta == null || !zona.elegible) { pastilla = EstadoPastilla(idx); return }
        val id = a.ids[i]
        val yaElegido = elegidosActual.any { it.id == id }
        if (!yaElegido) {
            val actual = uiActual
            if (actual.faseAsientos != FaseAsientos.LISTA) {
                necesitaActual()
                pastilla = EstadoPastilla(
                    idx, i,
                    if (actual.faseAsientos == FaseAsientos.SIN_SENAL) "Sin señal: no pudimos ver qué asientos están libres." else "Cargando los asientos…",
                )
                return
            }
            if (actual.asientos[id] != EstadoAsiento.DISPONIBLE) { pastilla = EstadoPastilla(idx, i); return }
        }
        val nuevo = AsientoElegido(id, oferta.id, nombreDeNegocio(zona), a.filas[i], a.numeros[i], a.palcos[i], a.xs[i], a.ys[i])
        when (val r = alternarAsiento(elegidosActual, nuevo, maxActual)) {
            is ResultadoAlternar.Cambio -> {
                haptico.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                val agrego = r.lista.size > elegidosActual.size
                asientosActual(r.lista, zona)
                pastilla = EstadoPastilla(idx, i)
                // Con la piel v4, el asiento que se acaba de elegir se trae al centro del plano si quedó cerca de un borde.
                if (agrego && estilo != null) control.centrarSiHaceFalta(a.xs[i], a.ys[i])
            }
            is ResultadoAlternar.Lleno -> pastilla = EstadoPastilla(idx, i, "Máximo ${r.maximo} asientos por compra.")
        }
    }

    fun tocar(p: Offset) {
        val cam = control.camara ?: return
        val w = control.ancho
        val h = control.alto
        val paso = mapa.pasoAsiento * cam.escala
        // En la vista general (piel v4) los asientos no se ven: el toque elige la zona, no un asiento escondido.
        val general = estilo != null && control.enVistaGeneral(cam)
        if (mapa.tieneAsientos && !general && paso >= ReglasCamara.ASIENTO_TOCABLE_DP * d) {
            val a = asientoEnPunto(zs, cam, w, h, p.x, p.y, radioDeToqueAsiento(paso, d))
            if (a != null) {
                // Asientos de menos de 36 dp: el primer toque acerca (lupa) y el segundo elige.
                if (debeAcercarAntesDeElegir(paso, d) && a.zona.elegible && a.zona.oferta != null) {
                    pastilla = EstadoPastilla(zs.indexOf(a.zona), mensaje = "Acercamos el mapa: toca el asiento que quieres.")
                    control.acercarConLupa(p)
                    return
                }
                tocarAsiento(a.zona, a.indice)
                return
            }
        }
        val z = zonaEnPunto(zs, cam, w, h, p.x, p.y, ReglasCamara.TOQUE_MIN_DP / 2f * d)
        if (z == null) { pastilla = null; return }
        pastilla = EstadoPastilla(zs.indexOf(z))
        if (z.elegible) elegirActual(z)
    }

    val datos = DatosDeCuadro(
        zonaElegida = indiceElegida,
        zonaPastilla = pastilla?.zona ?: -1,
        elegidos = elegidos,
        idsElegidos = idsElegidos,
        estados = ui.asientos,
        asientosListos = ui.faseAsientos == FaseAsientos.LISTA,
    )

    // La tarjeta: el plano arriba y, debajo, los controles de 48 dp FUERA del plano (capataz r3, M-04): ya no tapan zonas.
    Column(
        (if (alto != null) Modifier.fillMaxWidth() else Modifier.fillMaxWidth().weight(1f))
            .then(
                // A sangre no lleva marco, pero sí recorta: el lienzo no clipea solo y los asientos se saldrían sobre el encabezado.
                if (aSangre) Modifier.clipToBounds()
                else Modifier.clip(RoundedCornerShape(Radio.Tarjeta)).border(1.dp, MedidasComprador.BordeTarjeta, RoundedCornerShape(Radio.Tarjeta)),
            ),
    ) {
    val acciones = remember(control) { AccionesMapa(control) { pastilla = null; control.verTodo() } }
    if (franja != null && !vistaPrevia) franja(acciones)
    Box(
        (if (alto != null) Modifier.fillMaxWidth().height(alto) else Modifier.fillMaxWidth().weight(1f))
            .background(Color(estilo?.fondo ?: PaletaMapa.FONDO))
            // Con una zona acercada el lienzo dibuja fuera de su caja: sin recorte pasaba por encima de la franja de controles de arriba.
            .clipToBounds()
            .semantics {
                contentDescription = textoDelMapa(mapa)
                testTag = "mapa-recinto"
            },
    ) {
        Canvas(
            Modifier
                .fillMaxSize()
                .pointerInput(control, vistaPrevia) {
                    if (!vistaPrevia) {
                        gestosDelMapa(
                            control = control,
                            alTocar = ::tocar,
                        )
                    }
                }
                .layout { medible, restricciones ->
                    val p = medible.measure(restricciones)
                    control.medir(p.width.toFloat(), p.height.toFloat())
                    layout(p.width, p.height) { p.place(0, 0) }
                },
        ) {
            val cam = control.camara ?: return@Canvas
            pintura.pintar(this, cam, size.width, size.height, datos, vistaGeneral = estilo != null && control.enVistaGeneral(cam))
        }

        // Los nodos por zona solo existen con un lector de pantalla encendido (hasta ~75 zonas, sin costo para el resto).
        if (lector) {
            zs.forEachIndexed { i, z ->
                key(z.seccion.id) {
                    val elegida = i == indiceElegida
                    Box(
                        Modifier
                            .nodoDeZona(control, z)
                            .semantics {
                                contentDescription = textoAccesibleZona(z, elegida)
                                role = Role.Button
                                selected = elegida
                                testTag = "mapa-zona-${z.seccion.slug}"
                                if (!z.elegible) disabled()
                                onClick(label = if (z.elegible) "Elegir esta zona" else "Ver su estado") {
                                    pastilla = EstadoPastilla(i)
                                    if (z.elegible) elegirActual(z)
                                    true
                                }
                            },
                    )
                }
            }
        }

        // Con el mapa acercado, cada asiento a la vista es un nodo con su fila, número y estado; tocarlo lo elige o lo quita (A6-MAPA-02).
        if (lector && cercaDeAsientos && mapa.tieneAsientos) {
            val cam = control.camara
            if (cam != null) {
                asientosALaVista(zs, cam, control.ancho, control.alto).forEach { v ->
                    val a = v.zona.seccion.asientos ?: return@forEach
                    val id = a.ids[v.indice]
                    key(id) {
                        val elegido = id in idsElegidos
                        val estadoTexto = textoDeEstadoAsiento(ui.asientos[id].takeIf { ui.faseAsientos == FaseAsientos.LISTA }, elegido)
                        Box(
                            Modifier
                                .offset { IntOffset((v.x - 24.dp.toPx()).toInt(), (v.y - 24.dp.toPx()).toInt()) }
                                .size(48.dp)
                                .semantics {
                                    contentDescription = "${nombreDeNegocio(v.zona)}, ${a.descripcion(v.indice)}"
                                    stateDescription = estadoTexto
                                    role = Role.Button
                                    selected = elegido
                                    onClick(label = if (elegido) "Quitar este asiento" else "Elegir este asiento") {
                                        tocarAsiento(v.zona, v.indice)
                                        true
                                    }
                                },
                        )
                    }
                }
            }
        }

        if (ui.faseAsientos == FaseAsientos.SIN_SENAL && mapa.tieneAsientos && cercaDeAsientos) {
            // A todo el ancho del plano (MAPA-A4-06): con letra grande el texto ya no queda en una palabra por línea.
            AvisoSinSenalAsientos(onReintentarAsientos, Modifier.align(Alignment.BottomStart).fillMaxWidth().padding(Esp.Mini))
        }

        // Los controles flotan dentro del plano (MAPA-A4-01): la barra de compra de la página ya no los tapa. Acercar y
        // alejar, en la esquina de arriba a la derecha; «Ver todo» solo cuando hay algo que volver a ver (con zoom).
        if (!vistaPrevia && franja == null) Column(Modifier.align(Alignment.TopEnd).padding(Esp.Mini).padding(top = controlesArriba), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
            BotonMapa(Ph.Plus, "Acercar el mapa", { control.acercar(1.8f) }, estilo = estilo)
            BotonMapa(Ph.Minus, "Alejar el mapa", { control.acercar(1f / 1.8f) }, estilo = estilo)
        }
        if (!vistaPrevia && franja == null && !control.enEncuadre) {
            ChipVerTodo(
                Ph.ArrowsOut,
                onClick = { pastilla = null; control.verTodo() },
                modifier = Modifier.align(Alignment.TopStart).padding(Esp.Mini).padding(top = controlesArriba),
                estilo = estilo,
            )
        }

        if (ui.faseAsientos == FaseAsientos.CARGANDO && mapa.tieneAsientos && cercaDeAsientos) {
            AvisoCargandoAsientos(Modifier.align(Alignment.BottomStart).padding(Esp.Mini))
        }
    }
    }

    // La hoja de la zona tocada: opaca, debajo del plano (el recinto queda visible por completo) y con el botón de 48 dp o más.
    val p = pastilla
    // A sangre, la hoja de las zonas que se pueden comprar es la de la ficha (con cantidad y botón); aquí solo salen los
    // avisos: zona agotada o sin venta, un asiento tocado y los mensajes («Máximo 8 asientos», «Cargando…»).
    // Con la piel v4, un asiento ya elegido lo dice la hoja de la pantalla (fila, asiento y precio): aquí solo salen los avisos y los
    // asientos tocados que no se pudieron elegir.
    val asientoYaElegido = p != null && estilo != null && p.mensaje == null && p.zona in zs.indices && p.asiento >= 0 &&
        zs[p.zona].seccion.asientos?.let { a -> p.asiento < a.cantidad && a.ids[p.asiento] in idsElegidos } == true
    if (!vistaPrevia && p != null && !asientoYaElegido && p.zona in zs.indices && (!aSangre || !zs[p.zona].elegible || p.asiento >= 0 || p.mensaje != null)) {
        val zona = zs[p.zona]
        key(p.zona, p.asiento) {
            HojaDeZona(
                zona = zona,
                estado = p,
                ui = ui,
                elegidos = elegidos,
                control = control,
                colorTramo = zonas.tramos.getOrNull(zona.tramo)?.let { Color(it.color) } ?: Color(zona.borde),
                onCerrar = { pastilla = null },
                onVerAsientos = {
                    necesitaActual()
                    control.volarAAsientos(zona)
                },
                modifier = Modifier.padding(top = Esp.S),
            )
        }
    }
}

/* ── Gestos ── */

/**
 * Un dedo arrastra, dos pellizcan, un toque elige y dos toques acercan. Con el mapa en «Ver todo» el arrastre
 * de un dedo NO se consume: pasa a la página y esta se desplaza (el mapa no atrapa el dedo mientras no hay nada
 * que mover). Con zoom, el mapa se queda el arrastre.
 */
private suspend fun PointerInputScope.gestosDelMapa(control: ControlMapa, alTocar: (Offset) -> Unit) {
    var ultimoToque: Pair<Long, Offset>? = null
    awaitEachGesture {
        val abajo = awaitFirstDown(requireUnconsumed = false)
        control.detener()
        val holgura = viewConfiguration.touchSlop
        var movio = false
        var variosDedos = false
        var alPadre = false
        do {
            val evento = awaitPointerEvent()
            val cambios = evento.changes
            val presionados = cambios.count { it.pressed }
            if (presionados >= 2) {
                variosDedos = true
                movio = true
                val zoom = evento.calculateZoom()
                val pan = evento.calculatePan()
                if (zoom != 1f || pan != Offset.Zero) {
                    control.transformar(evento.calculateCentroid(useCurrent = true), pan, zoom)
                    cambios.forEach { if (it.positionChanged()) it.consume() }
                }
            } else if (!variosDedos) {
                val c = cambios.firstOrNull { it.id == abajo.id } ?: cambios.first()
                if (!movio && (c.position - abajo.position).getDistance() > holgura) movio = true
                if (movio) {
                    if (control.enEncuadre) { alPadre = true; break }
                    control.transformar(c.position, c.position - c.previousPosition, 1f)
                    if (c.positionChanged()) c.consume()
                }
            }
        } while (cambios.any { it.pressed })

        if (!movio && !variosDedos && !alPadre) {
            val ahora = abajo.uptimeMillis
            val previo = ultimoToque
            val p = abajo.position
            if (previo != null && ahora - previo.first <= viewConfiguration.doubleTapTimeoutMillis &&
                (p - previo.second).getDistance() < 48f * density
            ) {
                ultimoToque = null
                control.dobleToque(p)
            } else {
                ultimoToque = ahora to p
                alTocar(p)
            }
        }
    }
}

/* ── Nodo invisible de una zona para el lector de pantalla ── */

private fun Modifier.nodoDeZona(control: ControlMapa, z: ZonaMapa): Modifier =
    this
        .offset {
            val c = control.camara ?: return@offset IntOffset.Zero
            val l = z.seccion.limites
            IntOffset(
                max(0f, mundoAPantallaX(c, l.minX, control.ancho)).toInt(),
                max(0f, mundoAPantallaY(c, l.minY, control.alto)).toInt(),
            )
        }
        .layout { medible, _ ->
            val c = control.camara
            val l = z.seccion.limites
            var w = 1
            var h = 1
            if (c != null) {
                val x0 = max(0f, mundoAPantallaX(c, l.minX, control.ancho))
                val x1 = min(control.ancho, mundoAPantallaX(c, l.maxX, control.ancho))
                val y0 = max(0f, mundoAPantallaY(c, l.minY, control.alto))
                val y1 = min(control.alto, mundoAPantallaY(c, l.maxY, control.alto))
                w = max(1, (x1 - x0).toInt())
                h = max(1, (y1 - y0).toInt())
            }
            val p = medible.measure(Constraints.fixed(w, h))
            layout(w, h) { p.place(0, 0) }
        }

/* ── Hoja de la zona (antes, pastilla translúcida encima del plano) ── */

/**
 * Lo que dice la hoja: título, línea de precio y disponibles, y un aviso opcional. Separado del dibujo para
 * probarlo en la JVM. El título usa el nombre de negocio («Nivel 300 · Sección 301»), no la clave interna ni
 * «Visibilidad limitada» pegado al nombre (ese aviso va en su línea).
 */
internal class TextoHoja(val titulo: String, val linea2: String, val linea3: String?)

internal fun textoDeHoja(zona: ZonaMapa, estado: EstadoPastilla, ui: MapaUi, elegidos: List<AsientoElegido>): TextoHoja {
    val a = zona.seccion.asientos
    val delAsiento = estado.asiento >= 0 && a != null && estado.asiento < a.cantidad
    if (delAsiento) {
        val id = a!!.ids[estado.asiento]
        val elegido = elegidos.any { it.id == id }
        val est = textoDeEstadoAsiento(ui.asientos[id].takeIf { ui.faseAsientos == FaseAsientos.LISTA }, elegido)
        // Con varios asientos elegidos en esta zona la tarjeta los nombra a todos como lista («Fila K · 8, 9, 10»), no solo
        // el último tocado (MAPA-A4-05).
        if (elegido && elegidos.size >= 2) {
            // UNA tarjeta con todo lo elegido, aunque sea de varias zonas (paridad con iOS r7); con varias zonas dice cuántas.
            val zonasElegidas = elegidos.map { it.ofertaId }.distinct().size
            return TextoHoja(
                titulo = listaDeAsientos(elegidos),
                linea2 = if (zonasElegidas == 1) {
                    listOfNotNull(nombreDeNegocio(zona), zona.oferta?.let { mx.boletera.mobile.ui.comprador.precio(it.allInPrice) + " c/u" }).joinToString(" · ")
                } else {
                    "$zonasElegidas zonas"
                },
                linea3 = estado.mensaje ?: "${elegidos.size} asientos elegidos",
            )
        }
        return TextoHoja(
            titulo = a.descripcion(estado.asiento),
            linea2 = listOfNotNull(nombreDeNegocio(zona), zona.oferta?.let { mx.boletera.mobile.ui.comprador.precio(it.allInPrice) }).joinToString(" · "),
            linea3 = estado.mensaje ?: est,
        )
    }
    return TextoHoja(
        titulo = nombreDeNegocio(zona),
        linea2 = resumenDePastilla(zona),
        linea3 = estado.mensaje ?: if (zona.visibilidadLimitada) "Visibilidad limitada" else null,
    )
}

@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
private fun HojaDeZona(
    zona: ZonaMapa,
    estado: EstadoPastilla,
    ui: MapaUi,
    elegidos: List<AsientoElegido>,
    control: ControlMapa,
    colorTramo: Color,
    onCerrar: () -> Unit,
    onVerAsientos: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val a = zona.seccion.asientos
    val delAsiento = estado.asiento >= 0 && a != null && estado.asiento < a.cantidad
    val texto = textoDeHoja(zona, estado, ui, elegidos)
    val lejos by remember(control) { derivedStateOf { control.pasoPx() < ReglasCamara.ASIENTO_TOCABLE_DP * control.densidad } }
    val verAsientos = !delAsiento && zona.elegible && zona.seccion.tieneAsientos && lejos
    val forma = RoundedCornerShape(Radio.Tarjeta)
    // La tarjeta de la zona (también la de «Agotada») siempre queda a la vista: si está bajo la barra de compra, la página
    // se desplaza hasta ella (MAPA-A4-13).
    val aLaVista = remember { androidx.compose.foundation.relocation.BringIntoViewRequester() }
    LaunchedEffect(estado.zona, estado.asiento, estado.mensaje) { aLaVista.bringIntoView() }
    Column(
        modifier
            .fillMaxWidth()
            .bringIntoViewRequester(aLaVista)
            .background(LocalBt.current.surface2, forma)
            .border(1.dp, LocalBt.current.line, forma)
            .semantics { liveRegion = LiveRegionMode.Polite }
            .padding(start = Esp.M, top = Esp.S, bottom = Esp.S, end = Esp.Mini),
    ) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f).padding(top = Esp.Mini + 2.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    if (zona.tramo >= 0) {
                        Box(Modifier.size(10.dp).background(colorTramo, CircleShape))
                        Spacer(Modifier.width(Esp.S))
                    }
                    Text(texto.titulo, color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita(), maxLines = 3, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                }
                Text(
                    texto.linea2,
                    color = if (zona.agotada) Marca.TintaSuave else Marca.DoradoSuave,
                    style = Tipo.Secundario.tnum().negrita(),
                    modifier = Modifier.padding(top = 2.dp),
                )
                if (texto.linea3 != null) {
                    Text(texto.linea3, color = if (estado.mensaje != null) Marca.Aviso else Marca.TintaSuave, style = Tipo.Etiqueta, modifier = Modifier.padding(top = 2.dp))
                }
            }
            Box(
                Modifier
                    .size(Alto.Toque)
                    .clickable(role = Role.Button, onClickLabel = "Cerrar", onClick = onCerrar),
                contentAlignment = Alignment.Center,
            ) { Icon(Ph.X, contentDescription = "Cerrar", tint = Marca.TintaSuave, modifier = Modifier.size(20.dp)) }
        }
        if (verAsientos) {
            BotonSecundario("Elegir asientos", onVerAsientos, Modifier.fillMaxWidth().padding(end = Esp.S, top = Esp.Mini))
        }
    }
}

/* ── Texto del mapa para el lector de pantalla ── */

internal fun textoDelMapa(mapa: MapaRecinto): String {
    val donde = ubicacionDelEscenario(mapa)
    val e = mapa.escenario
    val que = if (e?.tipo == mx.boletera.mobile.data.TipoEscenario.CANCHA) "La cancha" else "El escenario"
    return buildString {
        append("Mapa del recinto. ")
        if (donde != null) append("$que está $donde. ")
        append("Cada zona se puede elegir. Hay botones para acercar, alejar y, con el mapa acercado, ver todo.")
    }
}
