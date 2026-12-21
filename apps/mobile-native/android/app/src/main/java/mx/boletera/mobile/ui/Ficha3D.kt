package mx.boletera.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.EnfoqueMapa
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
import mx.boletera.mobile.ui.visor3d.TemaVisor3D
import mx.boletera.mobile.ui.visor3d.Visor3D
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
) {
    if (!hayVista3D(ui, zonas)) {
        MapaSeccion(
            ui = ui, zonas = zonas, ofertaElegidaId = ofertaElegidaId, asientosElegidos = asientosElegidos, enfoque = enfoque,
            maxAsientos = maxAsientos, onElegirZona = onElegirZona, onAsientos = onAsientos, onNecesitaAsientos = onNecesitaAsientos,
            onReintentarAsientos = onReintentarAsientos, modifier = modifier, alto = alto, aSangre = aSangre, controlesArriba = controlesArriba,
        )
        return
    }
    Box(modifier) {
        if (en3D) {
            Mapa3D(
                ui = ui, zonas = zonas!!, evento = evento, ofertaElegidaId = ofertaElegidaId, asientosElegidos = asientosElegidos,
                maxAsientos = maxAsientos, onElegirZona = onElegirZona, onAsientos = onAsientos, onVerPlano = { onEn3D(false) },
                onEstados3D = onEstados3D, gestos = gestos, pausado = pausado,
                lateral = acostado && alto == null, botonVolver = botonVolver,
                modifier = if (alto != null) Modifier.fillMaxWidth().height(alto) else Modifier.fillMaxSize(),
            )
        } else {
            // El segmentado flota arriba a la izquierda. A pantalla completa en vertical el plano empieza debajo de él (así no
            // lo tapa); en un teléfono acostado el plano llega hasta arriba y solo sus botones bajan.
            val reserva = if (acostado) 0.dp else Esp.S + Esp.Mini + ALTO_SEGMENTADO_VISTA + Esp.S
            MapaSeccion(
                ui = ui, zonas = zonas, ofertaElegidaId = ofertaElegidaId, asientosElegidos = asientosElegidos, enfoque = enfoque,
                maxAsientos = maxAsientos, onElegirZona = onElegirZona, onAsientos = onAsientos, onNecesitaAsientos = onNecesitaAsientos,
                onReintentarAsientos = onReintentarAsientos,
                modifier = (if (alto == null) Modifier.fillMaxSize() else Modifier).padding(top = reserva),
                alto = alto?.let { (it - reserva).coerceAtLeast(160.dp) }, aSangre = aSangre,
                controlesArriba = if (acostado) controlesArriba + ALTO_SEGMENTADO_VISTA else controlesArriba,
            )
            SegmentadoVista(
                en3D = false,
                alPlano = {},
                al3D = { onEn3D(true) },
                modifier = Modifier.align(Alignment.TopStart).padding(Esp.S + Esp.Mini),
            )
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
    onEstados3D: suspend () -> String?,
    gestos: GestosVisor3D,
    pausado: Boolean,
    lateral: Boolean,
    botonVolver: (@Composable () -> Unit)?,
    modifier: Modifier = Modifier,
) {
    val bt = LocalBt.current
    val control = rememberControlVisor3D()
    val haptico = LocalHapticFeedback.current
    // «Atrás» desde «Desde tu asiento» vuelve a la vista general del recinto; solo de ahí sale del mapa.
    BackHandler(enabled = control.modo == ModoVisor3D.SEAT) { control.verRecinto() }

    // Los estados vivos de cada asiento (vendidos y apartados). Se esperan poco: sin ellos el 3D se dibuja igual.
    var estados by remember(ui.eventId) { mutableStateOf<String?>(null) }
    var listos by remember(ui.eventId) { mutableStateOf(false) }
    val pedirEstados = rememberUpdatedState(onEstados3D)
    LaunchedEffect(ui.eventId) {
        estados = withTimeoutOrNull(6_000) {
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
    val datos = remember(ui.snapshotJson, estados, listos, evento.offers, zonas) {
        if (!listos) null else DatosVisor3D(
            seatMapJson = ui.snapshotJson.orEmpty(),
            interactiveJson = estados,
            zonasPrecio = zonasDeVisor3D(evento.offers, zonas),
            tema = temaAlAbrir,
            moneda = evento.currency.ifBlank { "MXN" },
            seleccion = eleccionAlAbrir,
        )
    }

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
    val escena: @Composable (Modifier) -> Unit = { m ->
        Box(m.background(BtTemas.Noche.canvas)) {
            if (datos == null) {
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
                            else -> Unit
                        }
                    },
                )
                // Lo que cambia por fuera (el plano, «Quitar» de la hoja, otra zona de la lista) también se ve en la escena.
                val ids = asientosElegidos.map { it.id }
                LaunchedEffect(ids) { control.fijarSeleccion(ids) }
                LaunchedEffect(ofertaElegidaId) { control.resaltarZona(ofertaElegidaId) }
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
            BarraSuperior3D(control = control, alPlano = onVerPlano)
            escena(Modifier.weight(1f).fillMaxWidth())
            if (control.fase is FaseVisor3D.Listo) BarraInferior3D(control = control, asientos = asientosElegidos)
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
