package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.ui.mapa.FaseAsientos
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.fraseSegura
import mx.boletera.mobile.ui.AlturaHoja
import mx.boletera.mobile.ui.MapaConVista3D
import mx.boletera.mobile.ui.ZonaElegidaHoja
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.comprador.etiquetaDeZona
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comprador.interpretarZona
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.textoDisponibles
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.hayVista3D
import mx.boletera.mobile.ui.mapa.AccionesMapa
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.CapaPlano
import mx.boletera.mobile.ui.mapa.EnfoqueMapa
import mx.boletera.mobile.ui.mapa.MapaUi
import mx.boletera.mobile.ui.mapa.MapaZonas
import mx.boletera.mobile.ui.mapa.ZonaMapa
import mx.boletera.mobile.ui.mapa.construirZonas

/*
 * Elegir lugares, diseño v4 (maqueta 03, aprobada por Adam el 21-12-2026): el recinto a pantalla completa con volver y «Plano | 3D»
 * arriba, el título con el evento, el plano con asientos como teclas del color del evento, «Precio | Ocupación» y «Desde tu
 * asiento» sobre el plano, los niveles con su precio, y una hoja con la zona o los asientos elegidos y un solo botón.
 *
 * Es solo la pantalla: quien la llama (`EventDetailScreen`) conserva el estado y las reglas de compra (zona, cantidad, asientos,
 * código, apartado). El recinto en 3D conserva su marco anterior (`vista3DLegada`) hasta que le toque su turno.
 */

/** Un nivel del recinto para los chips y la lista: su nombre, lo más barato que se puede comprar y el color con el que se ve en el plano. */
internal class V4NivelMapa(
    val nombre: String,
    val desde: Double,
    /** Color de sus zonas en la capa que se ve; null si todas están agotadas (se pinta gris). */
    val color: Color?,
    val agotado: Boolean,
    val zonas: List<ZonaMapa>,
)

/** Los niveles del mapa, del más caro al más barato. Una zona sin oferta (sin venta) no cuenta. */
internal fun v4Niveles(zonas: MapaZonas): List<V4NivelMapa> =
    zonas.zonas
        .filter { it.oferta != null }
        .groupBy { interpretarZona(it.oferta!!).nivel }
        .map { (nombre, zs) ->
            val vivas = zs.filter { !it.agotada }
            val base = vivas.ifEmpty { zs }
            V4NivelMapa(
                nombre = nombre,
                desde = base.minOf { it.oferta!!.allInPrice },
                color = vivas.firstOrNull()?.let { Color(it.color) },
                agotado = vivas.isEmpty(),
                zonas = zs,
            )
        }
        .sortedByDescending { it.desde }

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun V4ElegirLugares(
    event: CatalogEvent,
    mapaUi: MapaUi,
    elegida: ZonaElegidaHoja?,
    enfoque: EnfoqueMapa?,
    maxAsientos: Int,
    asientosElegidos: List<AsientoElegido>,
    onElegirZona: (ZonaMapa) -> Unit,
    /** Elegir una zona desde la lista o un chip: además de elegirla, el plano se centra en ella. */
    onElegirDeLista: (OfferCard) -> Unit,
    onAsientos: (List<AsientoElegido>, ZonaMapa) -> Unit,
    onNecesitaAsientos: () -> Unit,
    onReintentarAsientos: () -> Unit,
    en3D: Boolean,
    onEn3D: (Boolean) -> Unit,
    onEstados3D: suspend () -> String?,
    onCantidad: (Int) -> Unit,
    onQuitarAsientos: () -> Unit,
    onQuitarAsiento: (AsientoElegido) -> Unit,
    onCerrarZona: () -> Unit,
    onVolver: () -> Unit,
    onVerAsientos: () -> Unit,
    /** Aparta y sigue al pago; `mejorLugar` es cómo se asignan los lugares (los mejores que queden o lugar libre en la zona). */
    onComprar: (mejorLugar: Boolean) -> Unit,
    /** Cómo se asignan los lugares cuando no se eligen asientos: el valor que tiene la compra ahora y cómo cambiarlo. */
    mejorLugar: Boolean,
    onModo: (Boolean) -> Unit,
    cargando: Boolean,
    error: String?,
    codigo: String,
    onCodigo: (String) -> Unit,
    pideCodigo: Boolean,
    /** «6 zonas · de $320 a $2,180». */
    resumenZonas: String,
    /** El recinto en 3D (y «Desde tu asiento»): conserva su marco anterior. `verAsientoAlAbrir` entra directo a la vista de ese asiento. */
    vista3DLegada: @Composable (verAsientoAlAbrir: String?, alVerAsientoAbierto: () -> Unit) -> Unit,
) {
    // Estado que sobrevive a pasar al 3D y volver: la altura de la hoja y la capa del plano.
    var altura by rememberSaveable { mutableStateOf(AlturaHoja.Reposo) }
    var capa by rememberSaveable { mutableStateOf(CapaPlano.PRECIO) }
    var miraAlAbrir by remember { mutableStateOf<String?>(null) }
    // «Necesito un lugar accesible»: la hoja con los lugares libres de la zona marcados como accesibles.
    var verAccesibles by rememberSaveable { mutableStateOf(false) }
    if (en3D) {
        vista3DLegada(miraAlAbrir) { miraAlAbrir = null }
        return
    }

    val matiz = rememberMatizDelEvento(event.arte, event.image)
    // Tableta y teléfono acostado (maquetas 92): el teléfono vertical conserva su columna; las demás formas usan el ancho.
    val formaDePantalla = v4Forma()
    V4Tema(matiz = matiz, columna = formaDePantalla == V4Forma.TELEFONO) {
        val c = LocalV4.current
        val tinte = LocalV4Tinte.current
        BackHandler { if (altura == AlturaHoja.Alta) altura = AlturaHoja.Reposo else onVolver() }

        val estilo = remember(c, tinte, capa) { v4EstiloPlano(c, tinte, capa) }
        val zonas = remember(mapaUi.mapa, event.offers, estilo) { mapaUi.mapa?.let { construirZonas(it, event.offers, estilo) } }
        val niveles = remember(zonas) { zonas?.let { v4Niveles(it) }.orEmpty() }
        val hay3D = hayVista3D(mapaUi, zonas)
        val destino = when {
            altura == AlturaHoja.Alta -> AlturaHoja.Alta
            elegida != null -> AlturaHoja.Media
            else -> AlturaHoja.Reposo
        }
        val grande = letraGrande()
        // En un teléfono angosto o con letra grande, Precio | Ocupación y los botones de acercar no caben en una sola línea.
        val estrecho = grande || LocalConfiguration.current.screenWidthDp < 392
        // Letra al doble con una zona elegida: la hoja ya dice nivel y precio; sin la franja ni los chips el plano no desaparece.
        val soloPlano = elegida != null && androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.6f

        val sub = listOfNotNull(
            event.title.takeIf { it.isNotBlank() },
            diaLargo(event.startsAt, event.timezone).takeIf { it.isNotEmpty() },
            V4EventoLogica.hora24(event.startsAt, event.timezone).takeIf { it.isNotEmpty() && !grande },
            etiquetaDeZona(event.startsAt, event.timezone).takeIf { !grande },
        ).joinToString(" · ")
        val tabletaV = formaDePantalla == V4Forma.TABLET_V
        val marcoDelPlano = if (tabletaV) {
            val forma = RoundedCornerShape(V4Dim.R2xl)
            Modifier.padding(horizontal = 16.dp).clip(forma).border(1.dp, c.line2, forma)
        } else Modifier

        if (formaDePantalla.acostada) {
            val tabletaH = formaDePantalla == V4Forma.TABLET_H
            val conDesdeTuAsiento = hay3D && asientosElegidos.isNotEmpty()
            val marco = RoundedCornerShape(V4Dim.R2xl)
            val formaHoja = RoundedCornerShape(V4Dim.RXl)
            val altoDePantalla = LocalConfiguration.current.screenHeightDp.dp
            // En tableta la lista de zonas siempre está a la vista; en teléfono acostado cede el lugar a la zona elegida.
            val listaVisible = elegida == null || tabletaH
            Row(
                Modifier.fillMaxSize().statusBarsPadding().padding(start = 24.dp, end = 24.dp, top = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(24.dp),
            ) {
                // El plano, en su tarjeta: sus controles van en la franja de arriba, fuera del dibujo.
                Box(
                    Modifier
                        .weight(if (tabletaH) 0.62f else 0.60f)
                        .fillMaxHeight()
                        .navigationBarsPadding()
                        .padding(bottom = 12.dp)
                        .v4Sombra(1, marco)
                        .clip(marco)
                        .background(c.card)
                        .border(1.dp, c.line2, marco),
                ) {
                    MapaConVista3D(
                        ui = mapaUi,
                        zonas = zonas,
                        evento = event,
                        ofertaElegidaId = elegida?.oferta?.id,
                        asientosElegidos = asientosElegidos,
                        enfoque = enfoque,
                        maxAsientos = maxAsientos,
                        onElegirZona = onElegirZona,
                        onAsientos = onAsientos,
                        onNecesitaAsientos = onNecesitaAsientos,
                        onReintentarAsientos = onReintentarAsientos,
                        en3D = false,
                        onEn3D = onEn3D,
                        onEstados3D = onEstados3D,
                        modifier = Modifier.fillMaxSize(),
                        aSangre = true,
                        pausado = false,
                        estilo = estilo,
                        conSegmentado = false,
                        franja = { acciones ->
                            V4FranjaDelPlano(
                                capa = capa,
                                onCapa = { capa = it },
                                acciones = acciones,
                                estrecho = grande,
                            )
                        },
                    )
                    if (capa == CapaPlano.OCUPACION) {
                        V4LeyendaDeOcupacion(Modifier.align(Alignment.BottomStart).padding(12.dp))
                    }
                }
                // Lo que se elige: volver, Plano | 3D, las zonas con su precio y la hoja con la zona o los asientos.
                Column(
                    Modifier
                        .weight(if (tabletaH) 0.38f else 0.40f)
                        .fillMaxHeight()
                        .navigationBarsPadding()
                        .padding(bottom = 12.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4BotonIcono(V4Gl.CaretLeft, "Volver al evento", onVolver)
                        Column(Modifier.weight(1f)) {
                            Text(
                                "Elegir lugares",
                                color = c.tx,
                                style = if (tabletaH) V4Letra.Title else V4Letra.Section,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.semantics { heading() },
                            )
                            if (tabletaH && sub.isNotEmpty()) {
                                Text(sub, color = c.tx3, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                    if (hay3D) {
                        V4Segmentado(
                            opciones = listOf("Plano", "3D"),
                            indice = 0,
                            onElegir = { if (it == 1) onEn3D(true) },
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    if (listaVisible) {
                        Box(Modifier.weight(1f).fillMaxWidth()) {
                            if (niveles.isNotEmpty()) {
                                V4ListaDeZonas(
                                    niveles = niveles,
                                    elegidaId = elegida?.oferta?.id,
                                    onCerrar = {},
                                    onElegir = { o -> onElegirDeLista(o) },
                                    conTitulo = false,
                                )
                            }
                        }
                    }
                    if (conDesdeTuAsiento) {
                        V4PildoraDesdeTuAsiento { miraAlAbrir = asientosElegidos.first().id; onEn3D(true) }
                    }
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .then(if (listaVisible) Modifier.heightIn(max = altoDePantalla * 0.62f) else Modifier.weight(1f, fill = false))
                            .v4Sombra(2, formaHoja)
                            .clip(formaHoja)
                            .background(c.card)
                            .then(if (c.oscuro) Modifier.border(1.dp, c.line2, formaHoja) else Modifier)
                            .padding(horizontal = V4Dim.Pad, vertical = 16.dp),
                    ) {
                        if (elegida == null) {
                            Text("Elige tu lugar en el mapa", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                            if (resumenZonas.isNotEmpty()) {
                                Text(resumenZonas, color = c.tx3, style = V4Letra.Body, modifier = Modifier.padding(top = 4.dp))
                            }
                        } else {
                            V4HojaConZona(
                                z = elegida,
                                colorZona = zonas?.deOferta(elegida.oferta.id)?.let { Color(it.color) } ?: tinte.ev,
                                grande = grande,
                                onCantidad = onCantidad,
                                onQuitarAsientos = onQuitarAsientos,
                                onQuitarAsiento = onQuitarAsiento,
                                onCerrar = onCerrarZona,
                                onVerAsientos = onVerAsientos,
                                onComprar = onComprar,
                                mejorLugar = mejorLugar,
                                onModo = onModo,
                                cargando = cargando,
                                error = error,
                                codigo = codigo,
                                onCodigo = onCodigo,
                                pideCodigo = pideCodigo,
                                onAccesible = { verAccesibles = true; onNecesitaAsientos() },
                            )
                        }
                    }
                }
            }
        } else Column(
            Modifier
                .then(if (tabletaV) Modifier.widthIn(max = V4Forma.ANCHO_TABLET_V + V4Dim.Pad * 2) else Modifier)
                .fillMaxSize(),
        ) {
            // Volver y «Plano | 3D».
            Row(
                Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver al evento", onVolver)
                Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                    if (hay3D) {
                        V4Segmentado(
                            opciones = listOf("Plano", "3D"),
                            indice = 0,
                            onElegir = { if (it == 1) onEn3D(true) },
                            modifier = Modifier.padding(horizontal = 8.dp).widthIn(max = 260.dp).fillMaxWidth(),
                        )
                    }
                }
                Spacer(Modifier.size(44.dp))
            }
            // El título y de qué evento es.
            Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = 10.dp)) {
                Text(
                    "Elegir lugares",
                    color = c.tx,
                    style = V4Letra.Title,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                val sub = listOfNotNull(
                    event.title.takeIf { it.isNotBlank() },
                    diaLargo(event.startsAt, event.timezone).takeIf { it.isNotEmpty() },
                    V4EventoLogica.hora24(event.startsAt, event.timezone).takeIf { it.isNotEmpty() && !grande },
                    etiquetaDeZona(event.startsAt, event.timezone).takeIf { !grande },
                ).joinToString(" · ")
                if (sub.isNotEmpty()) {
                    Text(sub, color = c.tx3, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                }
            }

            // El recinto. Sus controles (Precio | Ocupación, Ver todo, + y −) van en una franja propia ENCIMA del dibujo y los niveles y
            // «Desde tu asiento» en otra DEBAJO: nada flota sobre los asientos y el plano se mide con el alto que de verdad le queda.
            Box(Modifier.weight(1f).fillMaxWidth().then(marcoDelPlano)) {
                MapaConVista3D(
                    ui = mapaUi,
                    zonas = zonas,
                    evento = event,
                    ofertaElegidaId = elegida?.oferta?.id,
                    asientosElegidos = asientosElegidos,
                    enfoque = enfoque,
                    maxAsientos = maxAsientos,
                    onElegirZona = onElegirZona,
                    onAsientos = onAsientos,
                    onNecesitaAsientos = onNecesitaAsientos,
                    onReintentarAsientos = onReintentarAsientos,
                    en3D = false,
                    onEn3D = onEn3D,
                    onEstados3D = onEstados3D,
                    modifier = Modifier.fillMaxSize(),
                    aSangre = true,
                    pausado = destino == AlturaHoja.Alta,
                    estilo = estilo,
                    conSegmentado = false,
                    franja = { acciones ->
                        if (!soloPlano) V4FranjaDelPlano(
                            capa = capa,
                            onCapa = { capa = it },
                            acciones = acciones,
                            estrecho = estrecho,
                        )
                    },
                )
                if (destino == AlturaHoja.Alta) {
                    // La lista cubre el plano: un velo del color del fondo (se apaga sin partir la pantalla en dos) y un toque la baja.
                    Box(
                        Modifier.fillMaxSize().background(c.bg.copy(alpha = 0.72f))
                            .clickable(role = Role.Button, onClickLabel = "Cerrar la lista de zonas") { altura = AlturaHoja.Reposo },
                    )
                }
            }
            if (zonas != null && zonas.zonas.isNotEmpty() && destino != AlturaHoja.Alta) {
                val conDesdeTuAsiento = hay3D && asientosElegidos.isNotEmpty()
                if (capa == CapaPlano.PRECIO) {
                    if ((niveles.isNotEmpty() && !soloPlano) || conDesdeTuAsiento) {
                        LazyRow(
                            Modifier.padding(top = 6.dp, bottom = 10.dp),
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            // «Desde tu asiento» solo existe cuando hay un asiento elegido y el recinto tiene 3D.
                            if (conDesdeTuAsiento) {
                                item(key = "desde-tu-asiento") {
                                    V4PildoraDesdeTuAsiento { miraAlAbrir = asientosElegidos.first().id; onEn3D(true) }
                                }
                            }
                            items(niveles, key = { it.nombre }) { n ->
                                V4ChipDeNivel(
                                    n = n,
                                    seleccionado = elegida?.oferta?.id?.let { id -> n.zonas.any { it.ofertaId == id } } == true,
                                ) {
                                    val unica = n.zonas.singleOrNull()
                                    val oferta = unica?.oferta
                                    if (unica != null && oferta != null && unica.elegible) onElegirDeLista(oferta) else altura = AlturaHoja.Alta
                                }
                            }
                        }
                    }
                } else {
                    Row(Modifier.padding(top = 6.dp, bottom = 10.dp).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        V4LeyendaDeOcupacion(Modifier.weight(1f, fill = false))
                        if (conDesdeTuAsiento) V4PildoraDesdeTuAsiento { miraAlAbrir = asientosElegidos.first().id; onEn3D(true) }
                    }
                }
            }

            // La hoja.
            V4HojaDelPlano(
                destino = destino,
                onSubir = { altura = AlturaHoja.Alta },
                onBajar = { altura = AlturaHoja.Reposo },
                grande = grande,
            ) {
                when {
                    destino == AlturaHoja.Alta -> V4ListaDeZonas(
                        niveles = niveles,
                        elegidaId = elegida?.oferta?.id,
                        onCerrar = { altura = AlturaHoja.Reposo },
                        onElegir = { o -> onElegirDeLista(o); altura = AlturaHoja.Reposo },
                    )
                    elegida == null -> V4HojaEnReposo(resumenZonas) { altura = AlturaHoja.Alta }
                    else -> V4HojaConZona(
                        z = elegida,
                        colorZona = zonas?.deOferta(elegida.oferta.id)?.let { Color(it.color) } ?: tinte.ev,
                        grande = grande,
                        onCantidad = onCantidad,
                        onQuitarAsientos = onQuitarAsientos,
                        onQuitarAsiento = onQuitarAsiento,
                        onCerrar = { altura = AlturaHoja.Reposo; onCerrarZona() },
                        onVerAsientos = onVerAsientos,
                        onComprar = onComprar,
                        mejorLugar = mejorLugar,
                        onModo = onModo,
                        cargando = cargando,
                        error = error,
                        codigo = codigo,
                        onCodigo = onCodigo,
                        pideCodigo = pideCodigo,
                        onAccesible = { verAccesibles = true; onNecesitaAsientos() },
                    )
                }
            }
        }
        if (verAccesibles && elegida != null && zonas != null) {
            val oferta = elegida.oferta
            val estados = mapaUi.asientos
            val fase = when (mapaUi.faseAsientos) {
                FaseAsientos.LISTA -> FaseAccesibles.LISTA
                FaseAsientos.SIN_SENAL -> FaseAccesibles.SIN_SENAL
                else -> FaseAccesibles.CARGANDO
            }
            val lugares = remember(zonas, oferta.id, estados, fase) {
                if (fase != FaseAccesibles.LISTA) emptyList() else lugaresAccesiblesDeZona(zonas, oferta, estados)
            }
            V4HojaLugaresAccesibles(
                zona = elegida.nombre,
                fase = fase,
                lugares = lugares,
                elegidos = asientosElegidos.filter { it.ofertaId == oferta.id },
                tope = maxAsientos,
                onConfirmar = { lista ->
                    zonas.deOferta(oferta.id)?.let { z -> onAsientos(lista, z) }
                    verAccesibles = false
                },
                onCerrar = { verAccesibles = false },
            )
        }
    }
}

/* ── Controles del plano ── */

/**
 * La franja de arriba del plano: «Precio | Ocupación» a la izquierda y, a la derecha, «Ver todo», alejar y acercar. Está FUERA del
 * dibujo (el mapa se mide debajo de ella), así que ningún botón tapa filas de asientos. «Ver todo» siempre ocupa su lugar: apagado
 * mientras el mapa ya está completo, para que los demás botones no se muevan.
 */
@Composable
private fun V4FranjaDelPlano(capa: CapaPlano, onCapa: (CapaPlano) -> Unit, acciones: AccionesMapa, estrecho: Boolean) {
    val selector: @Composable (Modifier) -> Unit = { m ->
        V4Segmentado(
            opciones = listOf("Precio", "Ocupación"),
            indice = if (capa == CapaPlano.PRECIO) 0 else 1,
            onElegir = { onCapa(if (it == 0) CapaPlano.PRECIO else CapaPlano.OCUPACION) },
            modifier = m,
        )
    }
    val botones: @Composable () -> Unit = {
        val completo = acciones.enEncuadre
        V4BotonIcono(
            V4Gl.ArrowsOut,
            "Ver todo el recinto",
            { if (!completo) acciones.verTodo() },
            Modifier.alpha(if (completo) 0.38f else 1f),
        )
        V4BotonIcono(V4Gl.Minus, "Alejar el mapa", { acciones.alejar() })
        V4BotonIcono(V4Gl.Plus, "Acercar el mapa", { acciones.acercar() })
    }
    if (estrecho) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            // Con letra grande «Ocupación» necesita todo el ancho (no el tope de 300 dp) para no cortarse.
            selector(if (letraGrande()) Modifier.fillMaxWidth() else Modifier.widthIn(max = 300.dp).fillMaxWidth())
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End, verticalAlignment = Alignment.CenterVertically) { botones() }
        }
    } else {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) { selector(Modifier.widthIn(max = 260.dp).fillMaxWidth()) }
            Spacer(Modifier.width(8.dp))
            botones()
        }
    }
}

/** «Desde tu asiento»: champaña, con el ojo; abre el recinto en 3D mirando desde el asiento elegido. */
@Composable
private fun V4PildoraDesdeTuAsiento(onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val fondo = if (c.oscuro) V4Oro.C700.copy(alpha = 0.45f) else V4Oro.C100
    val letra = if (c.oscuro) V4Oro.C200 else V4Oro.C700
    Row(
        Modifier
            .heightIn(min = 44.dp)
            .clip(forma)
            .background(fondo)
            .border(1.dp, if (c.oscuro) V4Oro.C600 else V4Oro.C300, forma)
            .clickable(role = Role.Button, onClickLabel = "Ver el recinto desde tu asiento", onClick = onClick)
            .padding(horizontal = 18.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        V4Icono(V4Gl.EyeFill, letra, tam = 20.dp)
        Text("Desde tu asiento", color = letra, style = V4Letra.LabelStrong, maxLines = 1)
    }
}

/** Un nivel con su color del plano y su precio; el de la zona elegida lleva el color del evento y su filo. */
@Composable
private fun V4ChipDeNivel(n: V4NivelMapa, seleccionado: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    val color = if (n.agotado) c.seatOff else (n.color ?: c.seatOff)
    val forma = RoundedCornerShape(50)
    Row(
        Modifier
            .heightIn(min = 48.dp)
            .v4Sombra(1, forma)
            .clip(forma)
            .background(if (seleccionado) c.bg2 else c.card)
            .border(if (seleccionado) 2.dp else 1.dp, if (seleccionado) color else c.line2, forma)
            .selectable(selected = seleccionado, role = Role.Button, onClick = onClick)
            .padding(horizontal = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Box(Modifier.size(12.dp).clip(RoundedCornerShape(4.dp)).background(color))
        Text(n.nombre, color = c.tx2, style = V4Letra.Label, maxLines = 1)
        Text(
            if (n.agotado) "Agotado" else precio(n.desde),
            color = if (n.agotado) c.tx3 else c.tx,
            style = V4Letra.LabelStrong,
            maxLines = 1,
        )
    }
}

/** La leyenda de la capa «Ocupación»: cuánto se ha llenado cada zona. No se toca: el color nunca va solo, cada tramo dice qué es. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun V4LeyendaDeOcupacion(modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    FlowRow(
        modifier
            .v4Sombra(1, forma)
            .clip(forma)
            .background(c.card)
            .border(1.dp, c.line2, forma)
            .padding(horizontal = 14.dp, vertical = 10.dp)
            .semantics { contentDescription = "Ocupación: hay lugares, quedan pocos, casi lleno, agotado" },
        horizontalArrangement = Arrangement.spacedBy(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        listOf("Hay lugares" to c.ok, "Quedan pocos" to c.warn, "Casi lleno" to c.bad, "Agotado" to c.seatOff).forEach { (texto, color) ->
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Box(Modifier.size(12.dp).clip(RoundedCornerShape(4.dp)).background(color))
                Text(texto, color = c.tx2, style = V4Letra.Meta, maxLines = 1)
            }
        }
    }
}

/* ── La hoja ── */

/**
 * La hoja de abajo: esquinas de 36, asa que se arrastra o se toca (sube la lista de zonas y la baja), sombra de hoja. Lo que va
 * dentro se desplaza si no cabe (letra grande); el botón de abajo no se mueve nunca (cada contenido lo fija abajo).
 */
@Composable
private fun V4HojaDelPlano(
    destino: AlturaHoja,
    onSubir: () -> Unit,
    onBajar: () -> Unit,
    grande: Boolean,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(topStart = V4Dim.R2xl, topEnd = V4Dim.R2xl)
    val altoPantalla = LocalConfiguration.current.screenHeightDp.dp
    Column(
        Modifier
            .fillMaxWidth()
            .then(
                when {
                    destino == AlturaHoja.Alta -> Modifier.heightIn(max = altoPantalla * 0.86f)
                    grande -> Modifier.heightIn(max = altoPantalla * 0.56f)
                    else -> Modifier
                },
            )
            .v4Sombra(3, forma)
            .clip(forma)
            .background(c.card)
            .then(if (c.oscuro) Modifier.border(1.dp, c.line2, forma) else Modifier)
            .animateContentSize(),
    ) {
        // El asa: 56×4 visible, 44 dp de zona táctil. Arrastrar arriba abre la lista; abajo, la cierra. Un toque alterna.
        Box(
            Modifier
                .fillMaxWidth()
                .height(44.dp)
                .pointerInput(destino) {
                    var acumulado = 0f
                    detectVerticalDragGestures(
                        onDragStart = { acumulado = 0f },
                        onVerticalDrag = { _, dy -> acumulado += dy },
                        onDragEnd = { if (acumulado < -40f) onSubir() else if (acumulado > 40f) onBajar() },
                    )
                }
                .clickable(
                    role = Role.Button,
                    onClickLabel = if (destino == AlturaHoja.Alta) "Ver menos" else "Ver todas las zonas",
                ) { if (destino == AlturaHoja.Alta) onBajar() else onSubir() },
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.size(width = 56.dp, height = 4.dp).clip(CircleShape).background(c.line2))
        }
        Column(
            Modifier
                .weight(1f, fill = false)
                .navigationBarsPadding()
                .padding(horizontal = V4Dim.Pad)
                .padding(bottom = 14.dp),
        ) { contenido() }
    }
}

/** Sin zona elegida: dice qué hacer y cuánto cuestan las zonas. */
@Composable
private fun V4HojaEnReposo(resumenZonas: String, onVerZonas: () -> Unit) {
    val c = LocalV4.current
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("Elige tu lugar en el mapa", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
        if (resumenZonas.isNotEmpty()) Text(resumenZonas, color = c.tx3, style = V4Letra.Body)
        Row(
            Modifier
                .heightIn(min = V4Dim.Tap)
                .clip(RoundedCornerShape(50))
                .clickable(role = Role.Button, onClickLabel = "Ver todas las zonas", onClick = onVerZonas)
                .padding(end = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Text("Ver todas las zonas", color = c.goldText, style = V4Letra.Strong)
            V4Icono(V4Gl.CaretUp, c.goldText, tam = 18.dp)
        }
    }
}

/** Con zona elegida: dónde, cuánto, qué asientos o cuántos boletos y el único botón. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ColumnScope.V4HojaConZona(
    z: ZonaElegidaHoja,
    colorZona: Color,
    grande: Boolean,
    onCantidad: (Int) -> Unit,
    onQuitarAsientos: () -> Unit,
    onQuitarAsiento: (AsientoElegido) -> Unit,
    onCerrar: () -> Unit,
    onVerAsientos: () -> Unit,
    onComprar: (Boolean) -> Unit,
    mejorLugar: Boolean,
    onModo: (Boolean) -> Unit,
    cargando: Boolean,
    error: String?,
    codigo: String,
    onCodigo: (String) -> Unit,
    pideCodigo: Boolean,
    /** «Necesito un lugar accesible»: abre la lista de lugares libres marcados como accesibles. */
    onAccesible: () -> Unit = {},
) {
    val c = LocalV4.current
    val porAsiento = z.asientos.isNotEmpty()
    val cantidad = (if (porAsiento) z.asientos.size else z.cantidad).coerceAtLeast(1)
    val eligeAsientos = z.tieneAsientos && !porAsiento
    // Con asientos elegidos o en una zona general, el precio es el total; mientras se eligen asientos, el de cada boleto.
    val precioGrande = if (eligeAsientos) z.total / cantidad else z.total
    val precioNota = if (eligeAsientos) "c/u · cargos e IVA" else "${FormatoEquipo.boletos(cantidad)} · cargos e IVA"

    // Los tres enlaces bajo «Elegir asientos». Con letra grande o con la pantalla acostada (teléfono o tableta: la hoja es un panel de
    // poca altura al lado del plano) van DENTRO de la parte que se desplaza: fijos abajo se comían la hoja, el nombre, el precio y el
    // contador de boletos quedaban sin sitio o cortados tras el botón.
    val pantalla = LocalConfiguration.current
    val enlacesDentro = grande || pantalla.screenHeightDp < 500 || pantalla.screenWidthDp > pantalla.screenHeightDp
    val enlacesDeLugar: @Composable () -> Unit = {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(50))
                    .clickable(enabled = !cargando, role = Role.Button, onClick = onAccesible)
                    .padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    V4Icono(V4Gl.Wheelchair, c.goldText, tam = 20.dp)
                    Text("Necesito un lugar accesible", color = c.goldText, style = V4Letra.Strong, textAlign = TextAlign.Center)
                }
            }
            Box(
                Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(50))
                    .clickable(enabled = !cargando, role = Role.Button, onClick = { onComprar(true) })
                    .padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    V4Icono(V4Gl.SparkleFill, c.goldText, tam = 18.dp)
                    Text(
                        if (z.cantidad == 1) "Mejor lugar disponible" else "Mejor lugar · ${z.cantidad} juntos",
                        color = c.goldText,
                        style = V4Letra.Strong,
                        textAlign = TextAlign.Center,
                    )
                }
            }
            Box(
                Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(50))
                    .clickable(enabled = !cargando, role = Role.Button, onClick = { onComprar(false) })
                    .padding(horizontal = 14.dp),
                contentAlignment = Alignment.Center,
            ) { Text("Lugar libre en la zona", color = c.tx3, style = V4Letra.LabelStrong, textAlign = TextAlign.Center) }
        }
    }

    // La información se desplaza si no cabe (letra grande); el botón de abajo no se mueve nunca.
    Column(Modifier.weight(1f, fill = false).v4Desplazable(fondo = LocalV4.current.card)) {
        val bloqueNombre: @Composable (Modifier) -> Unit = { m ->
            Column(m) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(Modifier.size(14.dp).clip(RoundedCornerShape(4.dp)).background(colorZona))
                    Text(
                        z.nombre,
                        color = c.tx,
                        style = V4Letra.Section,
                        maxLines = if (grande) 3 else 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false).semantics { heading() },
                    )
                }
                val detalle = if (porAsiento) V4EventoLogica.textoDeAsientos(z.asientos)
                else textoDisponibles(z.oferta) ?: if (cantidad >= z.tope) "Máximo ${z.tope} por compra" else "Hasta ${z.tope} por compra"
                Text(detalle, color = c.tx3, style = V4Letra.Body, maxLines = if (grande) 6 else 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
            }
        }
        val bloquePrecio: @Composable (Alignment.Horizontal) -> Unit = { alineacion ->
            Column(horizontalAlignment = alineacion) {
                TextoQueSeEncoge(precio(precioGrande), style = V4Letra.FigL, color = c.tx)
                Text(precioNota, color = c.tx3, style = V4Letra.Meta, maxLines = if (grande) 3 else 1, modifier = Modifier.padding(top = 2.dp))
            }
        }
        val botonCerrar: @Composable () -> Unit = {
            Box(
                Modifier.size(36.dp).clip(CircleShape).background(c.bg2)
                    .clickable(role = Role.Button, onClickLabel = "Quitar la zona elegida", onClick = onCerrar),
                contentAlignment = Alignment.Center,
            ) { V4Icono(V4Gl.X, c.tx2, tam = 16.dp, descripcion = "Quitar la zona elegida") }
        }
        // Apilado (nombre y × arriba, precio debajo) con letra grande o si la hoja es angosta: lado a lado el nombre se quedaba con
        // ~110 dp y «Mezanine» se partía en «Mezanin / e» (tableta horizontal y teléfonos de 360 dp; a 411 dp sobran ~170 dp y cabe).
        BoxWithConstraints(Modifier.fillMaxWidth()) {
        val apilado = grande || maxWidth < 360.dp
        Column(Modifier.fillMaxWidth()) {
        if (apilado) {
            // Letra grande: el nombre arriba con su ×, y el precio debajo a todo el ancho: ya no se parten «Platea» ni «disponibles».
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                bloqueNombre(Modifier.weight(1f))
                botonCerrar()
            }
            Spacer(Modifier.height(8.dp))
            bloquePrecio(Alignment.Start)
        } else {
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                bloqueNombre(Modifier.weight(1f))
                bloquePrecio(Alignment.End)
                botonCerrar()
            }
        }
        }
        }

        Spacer(Modifier.height(14.dp))
        when {
            porAsiento -> FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                z.asientos.forEach { a -> V4FichaDeAsiento(a, onQuitar = { onQuitarAsiento(a) }) }
                if (z.asientos.size >= 2) {
                    Box(
                        Modifier.heightIn(min = V4Dim.Tap).clip(RoundedCornerShape(50))
                            .clickable(role = Role.Button, onClickLabel = "Quitar todos los asientos", onClick = onQuitarAsientos)
                            .padding(horizontal = 10.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("Quitar todos", color = c.goldText, style = V4Letra.LabelStrong) }
                }
            }
            // Con asientos por elegir también se pide cuántos boletos: lo usa «Mejor lugar · N juntos» (antes de v4 la hoja ya traía el contador).
            else -> Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Boletos", color = c.tx, style = V4Letra.Strong)
                    Text(
                        if (cantidad >= z.tope) "Máximo ${z.tope} por compra" else "Hasta ${z.tope} por compra",
                        color = c.tx3,
                        style = V4Letra.Meta,
                    )
                }
                V4Cantidad(z.cantidad, z.tope, onCantidad)
            }
        }
        if (!porAsiento && !eligeAsientos) {
            Spacer(Modifier.height(14.dp))
            Text("¿Dónde te sientas?", color = c.tx, style = V4Letra.Strong, modifier = Modifier.padding(bottom = 8.dp))
            V4Segmentado(
                opciones = listOf("Mejor lugar", "Lugar libre en la zona"),
                indice = if (mejorLugar) 0 else 1,
                onElegir = { onModo(it == 0) },
                modifier = Modifier.fillMaxWidth(),
            )
            Text(
                if (mejorLugar) "Te damos los mejores asientos que queden en la zona." else "Entras a la zona y te sientas donde haya lugar.",
                color = c.tx3,
                style = V4Letra.Meta,
                modifier = Modifier.padding(top = 8.dp),
            )
        }

        if (pideCodigo || codigo.isNotBlank()) {
            Spacer(Modifier.height(14.dp))
            V4Campo(codigo, onCodigo, "Código de preventa")
        }
        fraseSegura(error, "apartar tus lugares")?.let {
            Text(it, color = c.bad, style = V4Letra.Label, modifier = Modifier.padding(top = 12.dp))
        }
        if (eligeAsientos && enlacesDentro) {
            Spacer(Modifier.height(8.dp))
            enlacesDeLugar()
        }
    }

    Spacer(Modifier.height(14.dp))
    V4Boton(
        texto = when {
            cargando -> "Apartando…"
            eligeAsientos -> "Elegir asientos"
            else -> "Continuar al pago"
        },
        onClick = { if (eligeAsientos) onVerAsientos() else onComprar(mejorLugar) },
        habilitado = !cargando,
    )
    if (eligeAsientos && !enlacesDentro) {
        // La compra sin elegir asiento: el sistema asigna. Texto, no otro botón principal (la maqueta lleva una sola salida).
        // Una acción por renglón y 12 dp de aire bajo el botón negro: en dos columnas se partían en dos líneas y lo tocaban.
        Spacer(Modifier.height(12.dp))
        enlacesDeLugar()
    }
}

/** Un asiento elegido, en champaña: «F 11» con su × para quitarlo. */
@Composable
private fun V4FichaDeAsiento(a: AsientoElegido, onQuitar: () -> Unit) {
    val c = LocalV4.current
    val etiqueta = (a.fila + " " + a.numero).trim()
    val fondo = if (c.oscuro) V4Oro.C700.copy(alpha = 0.40f) else V4Oro.C100
    val letra = if (c.oscuro) V4Oro.C100 else V4Oro.C700
    Row(
        Modifier
            .heightIn(min = V4Dim.Tap)
            .clip(RoundedCornerShape(50))
            .background(fondo)
            .border(1.dp, if (c.oscuro) V4Oro.C600 else V4Oro.C200, RoundedCornerShape(50))
            .clickable(role = Role.Button, onClickLabel = "Quitar el asiento $etiqueta", onClick = onQuitar)
            .padding(start = 18.dp, end = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(etiqueta, color = letra, style = V4Letra.LabelStrong, maxLines = 1)
        V4Icono(V4Gl.X, letra, tam = 14.dp)
    }
}

/** − 2 +: dos botones de 48 dp y el número entre ellos. */
@Composable
private fun V4Cantidad(cantidad: Int, tope: Int, onCantidad: (Int) -> Unit) {
    val c = LocalV4.current
    Row(
        Modifier.clip(RoundedCornerShape(50)).background(c.bg2),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4PasoDeCantidad(V4Gl.Minus, "Quitar un boleto", cantidad > 1) { onCantidad(cantidad - 1) }
        Text(
            "$cantidad",
            color = c.tx,
            style = V4Letra.FigS,
            modifier = Modifier.widthIn(min = 32.dp).semantics { contentDescription = FormatoEquipo.boletos(cantidad) },
            maxLines = 1,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        V4PasoDeCantidad(V4Gl.Plus, "Agregar un boleto", cantidad < tope) { onCantidad(cantidad + 1) }
    }
}

@Composable
private fun V4PasoDeCantidad(@androidx.annotation.DrawableRes glifo: Int, descripcion: String, habilitado: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(V4Dim.Tap)
            .clip(CircleShape)
            .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { V4Icono(glifo, if (habilitado) c.tx else c.tx3.copy(alpha = 0.5f), tam = 20.dp, descripcion = descripcion) }
}

/* ── Todas las zonas ── */

/** La lista de zonas por nivel: el color del plano, el nombre, cuántos quedan y el precio. Elegir una la centra en el plano. */
@Composable
private fun V4ListaDeZonas(
    niveles: List<V4NivelMapa>,
    elegidaId: String?,
    onCerrar: () -> Unit,
    onElegir: (OfferCard) -> Unit,
    /** En el panel de tableta la lista no es una hoja que se cierra: va sin su título y sin la equis. */
    conTitulo: Boolean = true,
) {
    val c = LocalV4.current
    if (conTitulo) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text("Zonas", color = c.tx, style = V4Letra.Section, modifier = Modifier.weight(1f).semantics { heading() })
        V4BotonIcono(V4Gl.X, "Cerrar la lista de zonas", onCerrar, tam = 40.dp)
    }
    // En el panel la lista termina junto a la tarjeta de la zona: se apaga en la orilla en vez de cortar un renglón a la mitad.
    val lista = rememberLazyListState()
    LazyColumn(Modifier.fillMaxWidth().padding(top = 4.dp).then(if (conTitulo) Modifier else Modifier.v4OrillaDeAbajo(lista)), state = lista, contentPadding = PaddingValues(bottom = 8.dp)) {
        niveles.forEach { n ->
            // Un nivel con una sola sección que se llama igual que él («VIP» / «VIP») va en un solo renglón: sin encabezado repetido.
            val unSoloRenglon = n.zonas.size == 1 &&
                n.zonas[0].oferta?.let { interpretarZona(it).rotulo.trim().equals(n.nombre.trim(), ignoreCase = true) } == true
            if (!unSoloRenglon) item(key = "n-${n.nombre}") {
                Row(
                    Modifier.fillMaxWidth().padding(top = 14.dp, bottom = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(Modifier.size(12.dp).clip(RoundedCornerShape(4.dp)).background(if (n.agotado) c.seatOff else (n.color ?: c.seatOff)))
                    Text(n.nombre, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(if (n.agotado) "Agotado" else "desde ${precio(n.desde)}", color = c.tx3, style = V4Letra.Meta, maxLines = 1)
                }
            }
            items(n.zonas, key = { it.seccion.id }) { z ->
                val o = z.oferta ?: return@items
                val elegida = o.id == elegidaId
                val rotulo = interpretarZona(o).rotulo
                val disponibles = if (z.agotada) "Agotada" else textoDisponibles(o)
                Row(
                    Modifier
                        .padding(top = if (unSoloRenglon) 10.dp else 0.dp)
                        .fillMaxWidth()
                        .heightIn(min = 56.dp)
                        .clip(RoundedCornerShape(V4Dim.RSm))
                        .background(if (elegida) c.bg2 else Color.Transparent)
                        .then(
                            if (z.elegible) Modifier.selectable(selected = elegida, role = Role.Button, onClick = { onElegir(o) })
                            else Modifier,
                        )
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (unSoloRenglon) Box(Modifier.size(12.dp).clip(RoundedCornerShape(4.dp)).background(if (z.agotada) c.seatOff else (n.color ?: c.seatOff)))
                    Column(Modifier.weight(1f)) {
                        Text(rotulo, color = if (z.elegible) c.tx else c.tx3, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        val linea = listOfNotNull(disponibles, "Visibilidad limitada".takeIf { z.visibilidadLimitada }).joinToString(" · ")
                        if (linea.isNotEmpty()) Text(linea, color = c.tx3, style = V4Letra.Meta, maxLines = 2)
                    }
                    if (!z.agotada) Text(precio(o.allInPrice), color = c.tx, style = V4Letra.LabelStrong.copy(fontWeight = FontWeight.SemiBold), maxLines = 1)
                    if (elegida) V4Icono(V4Gl.Check, c.goldText, tam = 20.dp)
                }
            }
        }
    }
}
