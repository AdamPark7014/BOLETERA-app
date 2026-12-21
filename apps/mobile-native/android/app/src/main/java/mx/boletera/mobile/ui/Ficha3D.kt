package mx.boletera.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull
import mx.boletera.mobile.data.AvisoDeCaida3D
import mx.boletera.mobile.data.CatalogEvent
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.SEGUNDOS_MAXIMOS_DE_CARGA_3D
import mx.boletera.mobile.data.avisoDeCaida3D
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.mapa.AccionesMapa
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.EnfoqueMapa
import mx.boletera.mobile.ui.mapa.EstiloPlano
import mx.boletera.mobile.ui.mapa.FaseMapa
import mx.boletera.mobile.ui.mapa.MapaSeccion
import mx.boletera.mobile.ui.mapa.MapaUi
import mx.boletera.mobile.ui.mapa.MapaZonas
import mx.boletera.mobile.ui.mapa.Toque3D
import mx.boletera.mobile.ui.mapa.ZonaMapa
import mx.boletera.mobile.ui.mapa.resolverToque3D
import mx.boletera.mobile.ui.mapa.zonaDePiso3D
import mx.boletera.mobile.ui.mapa.zonasDeVisor3D
import mx.boletera.mobile.ui.visor3d.DatosVisor3D
import mx.boletera.mobile.ui.visor3d.EventoVisor3D
import mx.boletera.mobile.ui.visor3d.FaseVisor3D
import mx.boletera.mobile.ui.visor3d.GestosVisor3D
import mx.boletera.mobile.ui.visor3d.ModoVisor3D
import mx.boletera.mobile.ui.visor3d.VecinosVisor3D
import mx.boletera.mobile.ui.visor3d.TemaVisor3D
import mx.boletera.mobile.ui.visor3d.Visor3D
import mx.boletera.mobile.ui.visor3d.calidadDelTelefono
import mx.boletera.mobile.ui.visor3d.rememberControlVisor3D

/*
 * El mapa del recinto con dos vistas: el plano 2D de siempre y el recinto en 3D (la misma escena que la web, dentro de la app).
 * Se ofrece solo si el evento trae mapa (`ui.snapshotJson`); sin él esto es el plano de siempre, sin segmentado y sin errores.
 *
 * Las reglas de compra no cambian: el visor marca el asiento al tocarlo y la compra decide (máximo por compra, una sola zona,
 * zona a la venta) con `resolverToque3D`; si la rechaza, la escena se corrige con `fijarSeleccion`. Contrato en
 * `datos/capataz/boletera-app/2026-12-20-mapas-3d/INTEGRAR.md`.
 */

/** Lo que mide el segmentado «Plano · 3D» más su margen: los controles del plano bajan esto para no quedar debajo. */
internal val ALTO_SEGMENTADO_VISTA = 48.dp

/** ¿Hay 3D que ofrecer? El mapa tiene que estar leído y traer su texto para la escena. */
internal fun hayVista3D(ui: MapaUi, zonas: MapaZonas?): Boolean =
    ui.fase == FaseMapa.LISTO && ui.mapa != null && zonas != null && zonas.zonas.isNotEmpty() && !ui.snapshotJson.isNullOrBlank()

/**
 * Plano o 3D en el mismo lugar. Los parámetros de arriba son los de `MapaSeccion`; `en3D` lo tiene quien llama (así la ficha, el
 * mapa a pantalla completa y el panel de tableta comparten la vista elegida).
 */
@Composable
internal fun MapaConVista3D(
    ui: MapaUi,
    zonas: MapaZonas?,
    evento: CatalogEvent,
    ofertaElegidaId: String?,
    asientosElegidos: List<AsientoElegido>,
    enfoque: EnfoqueMapa?,
    maxAsientos: Int,
    onElegirZona: (ZonaMapa) -> Unit,
    onAsientos: (List<AsientoElegido>, ZonaMapa) -> Unit,
    onNecesitaAsientos: () -> Unit,
    onReintentarAsientos: () -> Unit,
    en3D: Boolean,
    onEn3D: (Boolean) -> Unit,
    onEstados3D: suspend () -> String?,
    modifier: Modifier = Modifier,
    alto: Dp? = null,
    aSangre: Boolean = false,
    controlesArriba: Dp = 0.dp,
    /**
     * Teléfono acostado: el mapa ya empieza bajo la barra de estado (quien lo llama la descuenta), así que el plano no reserva
     * franja arriba para el segmentado: este flota sobre él y los botones de zoom bajan lo que ocupa.
     */
    acostado: Boolean = false,
    /** `TOCAR_PARA_EXPLORAR` cuando el mapa va dentro de una página con scroll; `SIEMPRE` a pantalla completa. */
    gestos: GestosVisor3D = GestosVisor3D.SIEMPRE,
    pausado: Boolean = false,
    /** Con el teléfono acostado y en 3D, el botón de volver va dentro del riel de controles y no flota sobre el recinto. */
    botonVolver: (@Composable () -> Unit)? = null,
    /** La piel v4 del plano (null = el plano de siempre). */
    estilo: EstiloPlano? = null,
    /** El segmentado «Plano · 3D» sobre el plano; Elegir lugares v4 lo pone en su propia barra y lo apaga aquí. */
    conSegmentado: Boolean = true,
    /** Al abrir el 3D, entrar directo a «Desde tu asiento» con este asiento (el atajo de la pantalla del plano). */
    verAsientoAlAbrir: String? = null,
    alVerAsientoAbierto: () -> Unit = {},
    /**
     * La miniatura de la ficha del evento: el plano solo se mira (sin gestos ni botones) y, mientras el 3D carga, el plano ocupa su
     * lugar: nunca queda un rectángulo negro esperando el primer cuadro del visor.
     */
    vistaPrevia: Boolean = false,
    /** Franja de controles propia, encima del plano y fuera de su dibujo (Elegir lugares v4): ver `MapaSeccion`. */
    franja: (@Composable (AccionesMapa) -> Unit)? = null,
) {
    if (!hayVista3D(ui, zonas)) {
        MapaSeccion(
            ui = ui, zonas = zonas, ofertaElegidaId = ofertaElegidaId, asientosElegidos = asientosElegidos, enfoque = enfoque,
            maxAsientos = maxAsientos, onElegirZona = onElegirZona, onAsientos = onAsientos, onNecesitaAsientos = onNecesitaAsientos,
            onReintentarAsientos = onReintentarAsientos, modifier = modifier, alto = alto, aSangre = aSangre || vistaPrevia, controlesArriba = controlesArriba,
            estilo = estilo, vistaPrevia = vistaPrevia, franja = franja,
        )
        return
    }
    // El plano de paso (siempre, no solo en la miniatura): mientras el visor no ha pintado, la persona ve el recinto y no un hueco negro.
    val planoDePaso: @Composable () -> Unit = {
        MapaSeccion(
            ui = ui, zonas = zonas, ofertaElegidaId = ofertaElegidaId, asientosElegidos = asientosElegidos, enfoque = enfoque,
            maxAsientos = maxAsientos, onElegirZona = onElegirZona, onAsientos = onAsientos, onNecesitaAsientos = onNecesitaAsientos,
            onReintentarAsientos = onReintentarAsientos, modifier = Modifier, alto = alto, aSangre = true, estilo = estilo,
            vistaPrevia = true,
        )
    }
    // Si el 3D no abre o tarda de más, la ficha pasa sola al plano y lo dice: nunca queda un rectángulo negro esperando.
    var caida by remember(evento.id) { mutableStateOf<AvisoDeCaida3D?>(null) }
    var sin3D by remember(evento.id) { mutableStateOf(false) }
    LaunchedEffect(en3D) { if (en3D) caida = null }
    Box(modifier) {
        if (en3D) {
            Mapa3D(
                ui = ui, zonas = zonas!!, evento = evento, ofertaElegidaId = ofertaElegidaId, asientosElegidos = asientosElegidos,
                maxAsientos = maxAsientos, onElegirZona = onElegirZona, onAsientos = onAsientos, onVerPlano = { onEn3D(false) },
                onCaida = { aviso, codigoFatal ->
                    if (codigoFatal) sin3D = true
                    caida = aviso
                    onEn3D(false)
                },
                onEstados3D = onEstados3D, gestos = gestos, pausado = pausado,
                lateral = acostado && alto == null, botonVolver = botonVolver,
                verAsientoAlAbrir = verAsientoAlAbrir, alVerAsientoAbierto = alVerAsientoAbierto,
                planoDePaso = planoDePaso,
                modifier = if (alto != null) Modifier.fillMaxWidth().height(alto) else Modifier.fillMaxSize(),
            )
        } else {
            // El segmentado flota arriba a la izquierda. A pantalla completa en vertical el plano empieza debajo de él (así no
            // lo tapa); en un teléfono acostado el plano llega hasta arriba y solo sus botones bajan.
            val reserva = if (acostado || !conSegmentado) 0.dp else Esp.S + Esp.Mini + ALTO_SEGMENTADO_VISTA + Esp.S
            MapaSeccion(
                ui = ui, zonas = zonas, ofertaElegidaId = ofertaElegidaId, asientosElegidos = asientosElegidos, enfoque = enfoque,
                maxAsientos = maxAsientos, onElegirZona = onElegirZona, onAsientos = onAsientos, onNecesitaAsientos = onNecesitaAsientos,
                onReintentarAsientos = onReintentarAsientos,
                modifier = (if (alto == null) Modifier.fillMaxSize() else Modifier).padding(top = reserva),
                alto = alto?.let { (it - reserva).coerceAtLeast(160.dp) }, aSangre = aSangre || vistaPrevia,
                controlesArriba = if (acostado) controlesArriba + ALTO_SEGMENTADO_VISTA else controlesArriba,
                estilo = estilo, vistaPrevia = vistaPrevia, franja = franja,
            )
            if (conSegmentado) SegmentadoVista(
                en3D = false,
                alPlano = {},
                // Un teléfono que ya dijo «no puedo dibujar el 3D» no lo vuelve a intentar a cada toque: se le repite por qué.
                al3D = { if (sin3D) caida = avisoDeCaida3D("sin-webgl") else onEn3D(true) },
                modifier = Modifier.align(Alignment.TopStart).padding(Esp.S + Esp.Mini),
            )
            caida?.let { aviso ->
                AvisoDeCaida3DTarjeta(
                    aviso = aviso,
                    onCerrar = { caida = null },
                    onReintentar = if (aviso.puedeReintentar) ({ caida = null; onEn3D(true) }) else null,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = if (conSegmentado) Esp.S + Esp.Mini + ALTO_SEGMENTADO_VISTA + Esp.S else Esp.S, start = Esp.M, end = Esp.M),
                )
            }
        }
    }
}

/** La razón por la que se volvió al plano, en una tarjeta que se puede cerrar y, si sirve, probar el 3D otra vez. */
@Composable
private fun AvisoDeCaida3DTarjeta(
    aviso: AvisoDeCaida3D,
    onCerrar: () -> Unit,
    onReintentar: (() -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Md)
    Column(
        modifier
            .widthIn(max = 420.dp)
            .clip(forma)
            .background(bt.surface2)
            .border(BorderStroke(1.dp, bt.line), forma)
            .padding(Esp.M)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalArrangement = Arrangement.spacedBy(Esp.Mini),
    ) {
        Text(aviso.titulo, style = BtLetra.BodyStrong.estilo, color = bt.text1)
        Text(aviso.detalle, style = BtLetra.Callout.estilo, color = bt.text2)
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.CenterVertically) {
            if (onReintentar != null) {
                Box(
                    Modifier.heightIn(min = Alto.Toque).clip(RoundedCornerShape(BtRadio.Pill))
                        .clickable(role = Role.Button, onClick = onReintentar).padding(horizontal = Esp.S),
                    contentAlignment = Alignment.Center,
                ) { Text("Probar el 3D", style = BtLetra.BodyStrong.estilo, color = bt.goldText) }
            }
            Box(
                Modifier.heightIn(min = Alto.Toque).clip(RoundedCornerShape(BtRadio.Pill))
                    .clickable(role = Role.Button, onClick = onCerrar).padding(horizontal = Esp.S),
                contentAlignment = Alignment.Center,
            ) { Text("Entendido", style = BtLetra.BodyStrong.estilo, color = bt.text2) }
        }
    }
}

@Composable
private fun Mapa3D(
    ui: MapaUi,
    zonas: MapaZonas,
    evento: CatalogEvent,
    ofertaElegidaId: String?,
    asientosElegidos: List<AsientoElegido>,
    maxAsientos: Int,
    onElegirZona: (ZonaMapa) -> Unit,
    onAsientos: (List<AsientoElegido>, ZonaMapa) -> Unit,
    onVerPlano: () -> Unit,
    /** El 3D no abrió o tardó de más: el aviso y si ya no vale la pena reintentar (el teléfono no puede dibujarlo). */
    onCaida: (AvisoDeCaida3D, Boolean) -> Unit,
    onEstados3D: suspend () -> String?,
    gestos: GestosVisor3D,
    pausado: Boolean,
    lateral: Boolean,
    botonVolver: (@Composable () -> Unit)?,
    verAsientoAlAbrir: String?,
    alVerAsientoAbierto: () -> Unit,
    /** El plano que se ve mientras el visor no ha pintado su primer cuadro (null = solo la tarjeta de carga). */
    planoDePaso: (@Composable () -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val control = rememberControlVisor3D()
    // El atajo «Desde tu asiento» del plano: cuando el recinto termina de dibujar, se entra a la vista de ese asiento (una vez).
    val alVerAsiento = rememberUpdatedState(alVerAsientoAbierto)
    LaunchedEffect(verAsientoAlAbrir, control.fase) {
        val id = verAsientoAlAbrir ?: return@LaunchedEffect
        if (control.fase is FaseVisor3D.Listo) {
            control.verDesdeAsiento(id)
            alVerAsiento.value()
        }
    }
    val haptico = LocalHapticFeedback.current
    // «Atrás» desde «Desde tu asiento» vuelve a la vista general del recinto; solo de ahí sale del mapa.
    BackHandler(enabled = control.modo == ModoVisor3D.SEAT) { control.verRecinto() }

    // Los estados vivos de cada asiento (vendidos y apartados). Se esperan poco: sin ellos el 3D se dibuja igual.
    var estados by remember(ui.eventId) { mutableStateOf<String?>(null) }
    var listos by remember(ui.eventId) { mutableStateOf(false) }
    val pedirEstados = rememberUpdatedState(onEstados3D)
    LaunchedEffect(ui.eventId) {
        estados = withTimeoutOrNull(4_000) {
            try {
                pedirEstados.value()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                null
            }
        }
        listos = true
    }

    // La escena se arma una vez; los asientos elegidos y la zona resaltada se mandan aparte (no reinician el visor).
    val temaAlAbrir = if (bt.oscuro) TemaVisor3D.NOCHE else TemaVisor3D.MARFIL
    val eleccionAlAbrir = remember { asientosElegidos.map { it.id } }
    // La calidad con la que arranca depende del teléfono (ahorro de batería, caliente, sin animaciones); el visor además baja solo.
    val contexto = LocalContext.current
    val calidadAlAbrir = remember { calidadDelTelefono(contexto) }
    // El estilo realista sale del interruptor único (`EstiloVisor3D.REALISTA`, valor por omisión de `DatosVisor3D`): el título del
    // evento va en la pantalla del escenario y la categoría decide quién sale en él.
    val datos = remember(ui.snapshotJson, estados, listos, evento.offers, zonas, evento.title, evento.category) {
        if (!listos) null else DatosVisor3D(
            seatMapJson = ui.snapshotJson.orEmpty(),
            interactiveJson = estados,
            zonasPrecio = zonasDeVisor3D(evento.offers, zonas),
            tema = temaAlAbrir,
            moneda = evento.currency.ifBlank { "MXN" },
            calidad = calidadAlAbrir,
            seleccion = eleccionAlAbrir,
            categoria = DatosVisor3D.textoONulo(evento.category),
            tituloEnPantalla = DatosVisor3D.textoONulo(evento.title),
        )
    }

    // Nunca un rectángulo negro: si el visor falla (sin WebGL, memoria, página que no contesta) o no dibuja en pocos segundos,
    // se pasa solo al plano con una frase clara. El visor tiene su propio tope de 30 s; a la persona le bastan 6, contados solo
    // mientras la pantalla se ve (en segundo plano el reloj no corre y al volver empieza de nuevo).
    val alCaer = rememberUpdatedState(onCaida)
    val faseVisor = control.fase
    LaunchedEffect(faseVisor) {
        if (faseVisor is FaseVisor3D.Fallo) alCaer.value(avisoDeCaida3D(faseVisor.codigo), faseVisor.codigo == "sin-webgl")
    }
    val ciclo = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(datos != null, control.generacion, pausado) {
        if (datos == null || pausado) return@LaunchedEffect
        ciclo.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            // En la versión de pruebas (debug) el emulador de las capturas dibuja el 3D por software y tarda decenas de segundos: ahí
            // se espera más para poder fotografiarlo; mientras tanto se ve el plano. La de tienda (release) usa los 6 s.
            delay((if (BuildConfig.DEBUG) 90 else SEGUNDOS_MAXIMOS_DE_CARGA_3D) * 1000L)
            if (control.fase is FaseVisor3D.Cargando) alCaer.value(avisoDeCaida3D("carga-lenta"), false)
        }
    }

    // Los asientos libres de al lado del que se mira: los manda el visor (evento «vecinos»); fuera de «Desde tu asiento» no hay.
    var vecinos by remember { mutableStateOf<VecinosVisor3D?>(null) }
    var aviso by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(aviso) {
        if (aviso != null) {
            delay(3_200)
            aviso = null
        }
    }

    val elegidosAhora = rememberUpdatedState(asientosElegidos)
    val maximoAhora = rememberUpdatedState(maxAsientos)
    val alAsientos = rememberUpdatedState(onAsientos)
    val alElegirZona = rememberUpdatedState(onElegirZona)

    // Con el 3D a pantalla completa (o en el panel de tableta) los controles son de la app y van FUERA de la escena: una barra
    // arriba, otra abajo (o un riel con el teléfono acostado). Dentro de una página con scroll (`TOCAR_PARA_EXPLORAR`) se queda el
    // control mínimo del visor.
    val barrasPropias = gestos == GestosVisor3D.SIEMPRE
    // «Elegir este lugar»: el asiento que se mira pasa a ser el elegido. Si ya lo era, solo se vuelve a la vista general; si había
    // UN asiento elegido, el que se mira lo reemplaza (se compara «27» contra «28», no se compran los dos).
    val elegirEsteLugar: (String) -> Unit = { id ->
        val actuales = elegidosAhora.value
        if (actuales.any { it.id == id }) {
            control.verRecinto()
        } else {
            val base = if (actuales.size == 1) emptyList() else actuales
            when (val r = resolverToque3D(zonas, base, maximoAhora.value, id, null, true)) {
                is Toque3D.Cambio -> {
                    haptico.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                    alAsientos.value(r.lista, r.zona)
                    control.fijarSeleccion(r.lista.map { it.id })
                    control.verRecinto()
                }
                is Toque3D.Rechazo -> { aviso = r.mensaje ?: "No pudimos elegir ese asiento." }
            }
        }
    }
    val escena: @Composable (Modifier) -> Unit = { m ->
        Box(m.background(BtTemas.Noche.canvas)) {
            // `Listo` llega cuando el lienzo ya pintó sus primeros cuadros: hasta entonces el plano tapa la escena, no un hueco negro.
            val verPlanoDePaso = planoDePaso != null && control.fase !is FaseVisor3D.Listo
            if (datos == null) {
                if (verPlanoDePaso) Box(Modifier.matchParentSize()) { planoDePaso?.invoke() }
                AvanceDeCarga3D(paso = 1, alVerPlano = onVerPlano, modifier = Modifier.align(Alignment.Center).padding(Esp.M))
            } else {
                Visor3D(
                    datos = datos,
                    control = control,
                    modifier = Modifier.fillMaxSize(),
                    gestos = gestos,
                    alVerPlano = onVerPlano,
                    mostrarControles = !barrasPropias,
                    puedeVerDesdeAsiento = asientosElegidos.isNotEmpty(),
                    pausado = pausado,
                    alEvento = { e ->
                        when (e) {
                            is EventoVisor3D.AsientoTocado -> {
                                when (val r = resolverToque3D(zonas, elegidosAhora.value, maximoAhora.value, e.id, e.zonaId, e.seleccionado)) {
                                    is Toque3D.Cambio -> {
                                        haptico.performHapticFeedback(HapticFeedbackType.TextHandleMove)
                                        alAsientos.value(r.lista, r.zona)
                                        control.fijarSeleccion(r.lista.map { it.id })
                                    }
                                    is Toque3D.Rechazo -> {
                                        control.fijarSeleccion(r.ids)
                                        r.mensaje?.let { aviso = it }
                                    }
                                }
                            }
                            is EventoVisor3D.ZonaTocada -> {
                                val z = zonaDePiso3D(zonas, e.id)
                                when {
                                    z == null -> Unit
                                    z.elegible -> alElegirZona.value(z)
                                    else -> aviso = if (z.oferta == null) "Esa zona no está a la venta." else "Esa zona ya no tiene lugares."
                                }
                            }
                            is EventoVisor3D.Modo -> { vecinos = if (e.modo == ModoVisor3D.SEAT) e.vecinos else null }
                            else -> Unit
                        }
                    },
                )
                // Lo que cambia por fuera (el plano, «Quitar» de la hoja, otra zona de la lista) también se ve en la escena.
                val ids = asientosElegidos.map { it.id }
                LaunchedEffect(ids) { control.fijarSeleccion(ids) }
                LaunchedEffect(ofertaElegidaId) { control.resaltarZona(ofertaElegidaId) }
                if (verPlanoDePaso) Box(Modifier.matchParentSize()) { planoDePaso?.invoke() }
                if (control.fase is FaseVisor3D.Cargando) {
                    AvanceDeCarga3D(paso = 2, alVerPlano = onVerPlano, modifier = Modifier.align(Alignment.Center).padding(Esp.M))
                }
            }
            aviso?.let { texto ->
                Text(
                    texto,
                    style = Tipo.Secundario.seminegrita(),
                    color = bt.text1,
                    textAlign = TextAlign.Center,
                    modifier = Modifier
                        .align(Alignment.TopCenter)
                        .padding(top = Esp.M, start = Esp.M, end = Esp.M)
                        .widthIn(max = 360.dp)
                        .clip(RoundedCornerShape(BtRadio.Pill))
                        .background(bt.surface2)
                        .border(BorderStroke(1.dp, bt.line), RoundedCornerShape(BtRadio.Pill))
                        .padding(horizontal = Esp.M, vertical = Esp.S)
                        .semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
        }
    }
    when {
        !barrasPropias -> escena(modifier)
        lateral -> Row(modifier) {
            RielLateral3D(control = control, asientos = asientosElegidos, alPlano = onVerPlano, botonVolver = botonVolver)
            escena(Modifier.weight(1f).fillMaxHeight())
        }
        else -> Column(modifier.background(BtTemas.Noche.canvas)) {
            if (control.modo == ModoVisor3D.SEAT && control.fase is FaseVisor3D.Listo) {
                CabeceraDeAsiento3D(evento = evento, alVolver = { control.verRecinto() })
            } else {
                BarraSuperior3D(control = control, alPlano = onVerPlano)
            }
            escena(Modifier.weight(1f).fillMaxWidth())
            if (control.fase is FaseVisor3D.Listo) {
                BarraInferior3D(
                    control = control, asientos = asientosElegidos,
                    vecinos = vecinos, zonas = zonas, alElegirEsteLugar = elegirEsteLugar,
                )
            }
        }
    }
}

/** «Plano · 3D», el mismo segmentado de cristal que el visor pone sobre la escena (para que no salte al cambiar). */
@Composable
internal fun SegmentadoVista(en3D: Boolean, alPlano: () -> Unit, al3D: () -> Unit, modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        modifier
            .clip(forma)
            .background(bt.glass)
            .border(BorderStroke(1.dp, bt.line), forma)
            .padding(3.dp)
            .semantics { contentDescription = "Vista del recinto" },
        horizontalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(2.dp),
    ) {
        SegmentoVista("Plano", activo = !en3D, alTocar = alPlano)
        SegmentoVista("3D", activo = en3D, alTocar = al3D)
    }
}

@Composable
private fun SegmentoVista(texto: String, activo: Boolean, alTocar: () -> Unit) {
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
