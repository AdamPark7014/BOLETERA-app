package mx.boletera.mobile.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.CalendarContract
import android.widget.Toast
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInParent
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.FechaEvento
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HoldResult
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.cantidadDeEspera
import mx.boletera.mobile.data.fraseSegura
import mx.boletera.mobile.data.eventShareUrl
import mx.boletera.mobile.data.mapsUrl
import mx.boletera.mobile.data.ofertaDeEspera
import mx.boletera.mobile.data.resumenPreciosPorTipo
import mx.boletera.mobile.data.whatsappUrl
import mx.boletera.mobile.data.TipoSeguido
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.AvisoDeVentaProxima
import mx.boletera.mobile.ui.comprador.BotonSeguir
import mx.boletera.mobile.ui.comprador.etiquetaVenta
import mx.boletera.mobile.ui.comprador.rememberIdDeRecinto
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.BotonSecundario
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.Insignia
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.NivelZonas
import mx.boletera.mobile.ui.comprador.Segmentado
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.ZonaVista
import mx.boletera.mobile.ui.v4.V4TusBoletos
import mx.boletera.mobile.ui.v4.V4ZonasSinMapa
import mx.boletera.mobile.ui.comprador.agruparZonas
import mx.boletera.mobile.ui.comprador.direccionSinRepetir
import mx.boletera.mobile.ui.comprador.escalaDeLetra
import mx.boletera.mobile.ui.comprador.etiquetaRejilla
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.resumenNivel
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.etiquetaDisponibilidad
import mx.boletera.mobile.ui.comprador.textoDisponibles
import mx.boletera.mobile.ui.comprador.lineasDesglose
import mx.boletera.mobile.ui.comprador.maximoBoletos
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.textoComprar
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.comprador.horaConZona
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comprador.tintaDeEvento
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.EnfoqueMapa
import mx.boletera.mobile.ui.mapa.FaseAsientos
import mx.boletera.mobile.ui.mapa.FaseMapa
import mx.boletera.mobile.ui.mapa.MapaUi
import mx.boletera.mobile.ui.mapa.ZonaMapa
import mx.boletera.mobile.ui.mapa.asientosDeZona
import mx.boletera.mobile.ui.mapa.construirZonas
import mx.boletera.mobile.ui.mapa.resumenDeAsientos
import mx.boletera.mobile.ui.visor3d.GestosVisor3D
import mx.boletera.mobile.ui.mapa.CapaPlano
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.LocalV4Tinte
import mx.boletera.mobile.ui.v4.V4Compra
import mx.boletera.mobile.ui.v4.v4EstiloPlano
import mx.boletera.mobile.ui.v4.V4ElegirLugares
import mx.boletera.mobile.ui.v4.V4FichaEvento
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/**
 * Ficha del evento (ronda 2 del capataz, n.º 39 a 49): cartel con volver, compartir y guardar; fecha y
 * lugar con «Añadir al calendario» y «Cómo llegar»; zonas agrupadas por nivel (nunca la clave interna),
 * de la más barata a la más cara; y una barra de compra fija abajo con el único botón principal:
 * «Comprar · N boletos · $X». Con el teléfono horizontal son dos columnas: cartel e información a la
 * izquierda, zonas y compra a la derecha.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun EventDetailScreen(
    event: CatalogEvent,
    cargando: Boolean,
    error: String?,
    onVolver: () -> Unit,
    /** `seatIds` va lleno cuando el comprador eligió asientos en el mapa (entonces `qty` es su cantidad). */
    onApartar: (offer: OfferCard, qty: Int, accessCode: String, best: Boolean, seatIds: List<String>) -> Unit,
    onEspera: (OfferCard) -> Unit,
    /** Ya quedó apuntado en la lista de espera de este evento (la ficha lo dice en lugar de «Agotado»). */
    esperaUnida: Boolean = false,
    onPuntosVenta: () -> Unit = {},
    /** Abre la página del artista (slug). */
    onArtista: (slug: String) -> Unit = {},
    /** Otra fecha del mismo evento (slug). */
    onFecha: (slug: String) -> Unit = {},
    /** Reventa oficial, solo de este evento. */
    onReventa: () -> Unit = {},
    /** El corazón del cartel: guardado en este teléfono. */
    guardado: Boolean = false,
    onGuardar: () -> Unit = {},
    /**
     * Hay puntos de venta físicos. Mientras la lista de puntos esté vacía el enlace no se enseña:
     * un callejón sin salida peor que no ofrecerlo. Para volver a mostrarlo basta pasar true.
     */
    hayPuntosVenta: Boolean = false,
    /** El mapa del recinto (null = esta pantalla se usa sin mapa, como antes). */
    mapaUi: MapaUi? = null,
    /** Se pide cuando el mapa se acerca lo bastante para ver asientos: ahí se leen sus estados. */
    onNecesitaAsientos: () -> Unit = {},
    onReintentarAsientos: () -> Unit = {},
    /** El estado vivo de cada asiento para el recinto en 3D (texto crudo; null si no se pudo leer: el 3D sirve sin él). */
    onEstados3D: suspend () -> String? = { null },
    /**
     * Solo desde el aviso de la lista de espera: la zona y los boletos que se ofrecieron llegan ya elegidos. La
     * compra sigue siendo la de siempre (apartar → pago con «¿Quiénes van?»); si la zona ya se agotó, queda la de siempre.
     */
    ofertaInicial: String? = null,
    cantidadInicial: Int? = null,
) {
    val ctx = LocalContext.current
    val niveles = remember(event.offers) { agruparZonas(event.offers) }
    val ofertaAviso = remember(event.id, ofertaInicial) { ofertaDeEspera(event.offers, ofertaInicial) }
    // Sin zona elegida de antemano (capataz r3, B-02 y M-09): antes arrancaba en la más barata y lejana y el botón de
    // comprar ya estaba activo, o sea que se podía pagar sin ver dónde sentarse. Solo la lista de espera llega con zona.
    var selected by remember(event.id) { mutableStateOf<OfferCard?>(ofertaAviso) }
    var qty by remember(event.id) { mutableIntStateOf(if (ofertaAviso != null) cantidadDeEspera(cantidadInicial) else 1) }
    var code by remember { mutableStateOf("") }
    var mejorLugar by remember { mutableStateOf(true) }
    // Todos los niveles cerrados al llegar: veinte zonas iguales no se enseñan de golpe (capataz r2, G-04).
    var abiertos by remember(event.id) {
        // Con la zona de la lista de espera elegida, su nivel llega abierto para verla.
        mutableStateOf(
            if (ofertaAviso == null) emptySet<String>()
            else niveles.filter { n -> !n.esUnaZona && n.zonas.any { it.oferta.id == ofertaAviso.id } }.map { it.nombre }.toSet(),
        )
    }
    var busy by remember { mutableStateOf(false) }
    // Teléfono con mapa: el mapa se abre a pantalla completa desde la tarjeta de la ficha (SISTEMA-V2 §5.2 y §5.3).
    var verMapa by rememberSaveable(event.id) { mutableStateOf(false) }
    // Mapa: asientos elegidos en él y «centra esta zona» cuando la zona se elige desde la lista.
    var asientos by remember(event.id) { mutableStateOf<List<AsientoElegido>>(emptyList()) }
    var enfoque by remember(event.id) { mutableStateOf<EnfoqueMapa?>(null) }
    var pedidosDeEnfoque by remember(event.id) { mutableIntStateOf(0) }
    // Plano o recinto en 3D: la misma vista en la ficha, en el mapa a pantalla completa y en el panel de tableta.
    // Sin elegir todavía (null), el recinto abre en Plano: el 3D solo entra cuando la persona toca «3D» (Adam, 21-12: un cuadro
    // negro enorme esperando el primer cuadro del visor no se ve bien). Quien toca «Plano» o «3D» lo decide.
    var elegida3D by rememberSaveable(event.id) { mutableStateOf<Boolean?>(null) }
    val zonasMapa = remember(mapaUi?.mapa, event.offers) { mapaUi?.mapa?.let { construirZonas(it, event.offers) } }
    val vista3D: Boolean = elegida3D ?: false

    val offer = selected
    val agotado = event.offers.isEmpty() || event.offers.all { it.agotada }
    // «Venta abre mañana 11:00 a. m.» mientras la venta no abre (el API manda `salesStartAt` en la ficha).
    val ventaProxima = remember(event.salesStartAt) { etiquetaVenta(event.salesStartAt, System.currentTimeMillis()) }
    val tinta = remember(event.id, event.category) { tintaDeEvento(event.category, event.id) }
    val tope = maximoBoletos(offer)
    LaunchedEffect(tope) { if (qty > tope) qty = tope }
    // Con asientos elegidos, la cantidad es la de asientos; si no, la del contador.
    val porAsiento = asientos.isNotEmpty()
    val cantidad = if (porAsiento) asientos.size else qty
    val totalPagar = ((offer?.desglose?.total ?: offer?.allInPrice) ?: 0.0) * cantidad
    // Un asiento que otra persona ya apartó o compró sale de la selección en cuanto se sabe.
    LaunchedEffect(mapaUi?.faseAsientos, mapaUi?.asientos) {
        val m = mapaUi ?: return@LaunchedEffect
        if (m.faseAsientos == FaseAsientos.LISTA && asientos.isNotEmpty()) {
            val libres = asientos.filter { m.asientos[it.id] == EstadoAsiento.DISPONIBLE }
            if (libres.size != asientos.size) asientos = libres
        }
    }
    fun abrirNivelDe(o: OfferCard) {
        val n = niveles.firstOrNull { nv -> nv.zonas.any { it.oferta.id == o.id } } ?: return
        if (!n.esUnaZona && n.nombre !in abiertos) abiertos = abiertos + n.nombre
    }
    // Lista y mapa dicen lo mismo: lo que se elige en uno se ve elegido en el otro.
    val elegirDeLista: (OfferCard) -> Unit = { o ->
        selected = o
        asientos = asientosDeZona(asientos, o.id)
        pedidosDeEnfoque += 1
        enfoque = EnfoqueMapa(o.id, pedidosDeEnfoque)
    }
    val elegirDelMapa: (ZonaMapa) -> Unit = { z ->
        z.oferta?.let { o ->
            selected = o
            asientos = asientosDeZona(asientos, o.id)
            abrirNivelDe(o)
        }
    }
    val elegirAsientos: (List<AsientoElegido>, ZonaMapa) -> Unit = { lista, z ->
        asientos = lista
        z.oferta?.let { o ->
            if (selected?.id != o.id) {
                selected = o
                abrirNivelDe(o)
            }
        }
    }
    val pideCodigo = error?.contains("código", ignoreCase = true) == true

    val compartir = {
        val cuando = diaYHora(event.startsAt, event.timezone)
        val texto = listOfNotNull(event.title, cuando.takeIf { it.isNotEmpty() }, event.venueName).joinToString(" · ") +
            "\n" + eventShareUrl(BuildConfig.WEB_BASE_URL, event.slug)
        compartirTexto(ctx, event.title, texto)
    }

    val informacion: @Composable ColumnScope.() -> Unit = {
        FichaInformacion(
            event = event,
            hayPuntosVenta = hayPuntosVenta,
            onPuntosVenta = onPuntosVenta,
            onArtista = onArtista,
            onFecha = onFecha,
        )
    }
    // Con mapa a la vista la información baja debajo de la lista de zonas: «Elige tu fecha» sube bajo el título, antes del
    // mapa, y la información ya no la repite (A6-COMP-02).
    val informacionSinFecha: @Composable ColumnScope.() -> Unit = {
        FichaInformacion(
            event = event,
            hayPuntosVenta = hayPuntosVenta,
            onPuntosVenta = onPuntosVenta,
            onArtista = onArtista,
            onFecha = onFecha,
            conFechas = false,
        )
    }

    // El mapa (o el aviso de que no hay) va arriba de la lista; `altoMapa` null = no va en la lista (dos paneles).
    val mapaEnLista: @Composable (Dp) -> Unit = { alto ->
        MapaConVista3D(
            ui = mapaUi ?: MapaUi.SinMapa,
            zonas = zonasMapa,
            evento = event,
            ofertaElegidaId = offer?.id,
            asientosElegidos = asientos,
            enfoque = enfoque,
            maxAsientos = tope,
            onElegirZona = elegirDelMapa,
            onAsientos = elegirAsientos,
            onNecesitaAsientos = onNecesitaAsientos,
            onReintentarAsientos = onReintentarAsientos,
            en3D = vista3D,
            onEn3D = { elegida3D = it },
            onEstados3D = onEstados3D,
            alto = alto,
            // Dentro de la página con scroll: el 3D no estorba al desplazarte hasta que tocas «Explorar en 3D».
            gestos = GestosVisor3D.TOCAR_PARA_EXPLORAR,
        )
    }

    // Zonas y boletos: lo que se elige antes de comprar. Lo usan la lista de siempre y la ficha v4 de los eventos sin mapa.
    val seccionesDeCompra: @Composable ColumnScope.((@Composable () -> Unit)?, Boolean) -> Unit = { slotMapa, enV4 ->
        if (enV4) {
            // Evento sin mapa en la ficha v4 (maquetas 83 y 84): tarjetas de zona y «Tus boletos» con el sistema nuevo.
            V4ZonasSinMapa(niveles = niveles, seleccionada = offer, edadEvento = event.eventMinAge ?: 0, onElegir = elegirDeLista)
            if (offer != null) {
                Spacer(Modifier.height(28.dp))
                V4TusBoletos(
                    oferta = offer,
                    cantidad = qty,
                    tope = tope,
                    onCantidad = { qty = it.coerceIn(1, tope) },
                    mejorLugar = mejorLugar,
                    onModo = { mejorLugar = it },
                    codigo = code,
                    onCodigo = { code = it },
                    pideCodigo = pideCodigo,
                )
            }
        } else {
        SeccionZonas(
            niveles = niveles,
            seleccionada = offer,
            abiertos = abiertos,
            edadEvento = event.eventMinAge ?: 0,
            onAbrir = { n -> abiertos = if (n in abiertos) abiertos - n else abiertos + n },
            onElegir = elegirDeLista,
            mapa = slotMapa,
            hayMapa = mapaUi != null && mapaUi.fase != FaseMapa.SIN_MAPA,
        )
        if (offer != null) Spacer(Modifier.height(Esp.L))
        if (offer != null) SeccionBoletos(
            oferta = offer,
            cantidad = qty,
            tope = tope,
            onCantidad = { qty = it.coerceIn(1, tope) },
            mejorLugar = mejorLugar,
            onModo = { mejorLugar = it },
            codigo = code,
            onCodigo = { code = it },
            pideCodigo = pideCodigo,
            asientos = asientos,
            hayAsientosEnMapa = zonasMapa?.zonas?.any { it.elegible && it.seccion.tieneAsientos } == true,
            onQuitarAsiento = { a -> asientos = asientos.filter { it.id != a.id } },
            onQuitarTodos = { asientos = emptyList() },
        )
        }
    }

    val zonas: @Composable ColumnScope.(Dp?) -> Unit = { altoMapa ->
        val slotMapa: (@Composable () -> Unit)? = if (altoMapa != null) {
            @Composable { mapaEnLista(altoMapa) }
        } else null
        if (agotado && ventaProxima != null) {
            // La venta todavía no abre: no está «agotado», se puede pedir un aviso (me/sale-alerts).
            AvisoDeVentaProxima(eventId = event.id, cuando = ventaProxima)
        } else if (agotado) {
            AvisoAgotado(onEspera = {
                event.offers.firstOrNull()?.let(onEspera) ?: onEspera(OfferCard("", "General", null, 0.0, 0.0, 0, false))
            })
        } else {
            seccionesDeCompra(slotMapa, false)
        }
        // La reventa es la segunda opción, no compite con el botón de compra: tarjeta con contorno.
        if (event.allowResale) {
            Spacer(Modifier.height(Esp.L))
            TarjetaReventa(onReventa)
        }
        Spacer(Modifier.height(Esp.M))
    }

    val desde = remember(event.offers) { event.offers.filter { !it.agotada }.minOfOrNull { it.allInPrice } }
    val barra: @Composable (Boolean) -> Unit = { conMapaCompacto ->
        if (!agotado && offer == null) {
            if (conMapaCompacto) {
                // Teléfono con mapa: «desde $X» y el botón dorado que abre el mapa a pantalla completa.
                BarraElegirBoletos(desde = desde, onClick = { verMapa = true })
            } else {
                // Explorando la lista: la barra es de una línea y el botón no se puede tocar hasta elegir zona.
                BarraElegirZona()
            }
        } else if (!agotado && offer != null) {
            BarraCompra(
                // Con letra grande el botón dice «Comprar · $1,339.20» (el resumen de arriba ya trae cuántos boletos).
                texto = if (cargando) "Apartando…" else if (letraGrande()) "Comprar · " + precio(totalPagar) else textoComprar(cantidad, totalPagar),
                // Los asientos exactos (fila y número) ya están en la tarjeta del mapa y en «Tus asientos»; la barra solo dice cuántos
                // y de qué zona, para no repetir el mismo resumen tres veces.
                resumen = (if (porAsiento) (if (asientos.size == 1) "1 asiento" else "${asientos.size} asientos") else FormatoEquipo.boletos(qty)) +
                    " · " + resumenZona(niveles, offer),
                lineasResumen = 2,
                lineas = lineasDesglose(offer, cantidad),
                error = error,
                habilitado = !cargando && !busy,
                cargando = cargando,
                onComprar = {
                    if (busy || cargando) return@BarraCompra
                    busy = true
                    onApartar(offer, cantidad, code, mejorLugar, asientos.map { it.id })
                    busy = false
                },
            )
        }
    }

    val escala = escalaDeLetra()
    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo)) {
        // Dos columnas con 600 dp o más de ancho (tableta, también vertical) o con el teléfono horizontal.
        val dosColumnas = maxWidth.value >= Adaptable.CORTE_MEDIA || Adaptable.dosPaneles(maxWidth.value, maxHeight.value)
        // El cartel crece con la letra para que el título de tres renglones no choque con los botones de arriba.
        val factor = escala.coerceIn(1f, 1.6f)
        // Con mapa en dos paneles: el mapa a la izquierda, a pantalla completa, y el cartel compacto, la
        // información, la lista de zonas y la compra a la derecha. Sin mapa del recinto queda el reparto de siempre.
        // Tableta vertical (MAPA-A4-12): un panel angosto y alto dejaba el mapa flotando con 35 % de negro arriba y abajo.
        // Ahí el mapa va ARRIBA, a todo lo ancho, y la lista debajo; el panel lateral solo es para pantallas apaisadas.
        val tabletaVertical = maxWidth.value >= Adaptable.CORTE_MEDIA && maxHeight.value > maxWidth.value
        // Teléfono acostado (menos de 480 dp de alto).
        val telefonoAcostado = maxHeight.value < 480f
        val altoDePantalla = maxHeight
        // Con mapa, el teléfono acostado hace lo mismo que en vertical: la ficha primero y el mapa a pantalla completa después,
        // con la hoja convertida en un panel a la derecha (antes: mapa chico, cartel enorme y la zona elegida repetida en dos lados).
        val telefonoAcostadoConMapa = telefonoAcostado && maxWidth.value > maxHeight.value && !agotado && mapaUi != null && mapaUi.fase != FaseMapa.SIN_MAPA
        val panelMapa = dosColumnas && !tabletaVertical && !telefonoAcostadoConMapa && !agotado && mapaUi != null && mapaUi.fase != FaseMapa.SIN_MAPA
        // Tableta: el mapa ocupa el 60 % del ancho; en un teléfono acostado, la mitad (M-05).
        val pesoMapa = if ((maxWidth.value >= Adaptable.CORTE_MEDIA && maxHeight.value >= Adaptable.CORTE_MEDIA) || telefonoAcostado) 0.6f else 0.5f
        // Con mapa, el cartel se encoge y el mapa queda a la vista al entrar, sin desplazar (M-01).
        val mapaALaVista = !agotado && mapaUi != null && mapaUi.fase != FaseMapa.SIN_MAPA
        // En una columna el mapa ocupa media pantalla (entre 300 y 480 dp): se ve el recinto entero y queda lista debajo.
        val altoMapa = (maxHeight.value * 0.5f).coerceIn(300f, if (tabletaVertical) 680f else 480f).dp
        // El mapa a pantalla completa: en vertical con la hoja abajo, en un teléfono acostado con el panel a la derecha.
        val zonaMapa = zonasMapa?.deOferta(offer?.id)
        val elegidaHoja = offer?.let { o ->
            ZonaElegidaHoja(
                oferta = o,
                nombre = resumenZona(niveles, o),
                color = zonaMapa?.let { z -> zonasMapa?.tramos?.getOrNull(z.tramo)?.let { Color(it.color) } },
                tieneAsientos = zonaMapa?.seccion?.tieneAsientos == true,
                cantidad = qty,
                tope = tope,
                total = totalPagar,
                asientos = asientos,
            )
        }
        val verAsientosDeLaZona: () -> Unit = {
            offer?.let { o ->
                pedidosDeEnfoque += 1
                enfoque = EnfoqueMapa(o.id, pedidosDeEnfoque, asientos = true)
            }
        }
        val apartarAhora: (Boolean) -> Unit = { mejor ->
            val o = offer
            if (o != null && !busy && !cargando) {
                busy = true
                mejorLugar = mejor
                onApartar(o, cantidad, code, mejor, asientos.map { it.id })
                busy = false
            }
        }
        // El mapa con el marco anterior: lo usa el teléfono acostado y, mientras no le toca su turno, el recinto en 3D del diseño v4.
        val pantallaMapaLegada: @Composable (String?, () -> Unit) -> Unit = { verAsientoAlAbrir, alVerAsientoAbierto ->
            PantallaMapa(
                event = event,
                mapaUi = mapaUi ?: MapaUi.SinMapa,
                zonas = zonasMapa,
                elegida = elegidaHoja,
                enfoque = enfoque,
                maxAsientos = tope,
                asientosElegidos = asientos,
                onElegirZona = elegirDelMapa,
                onAsientos = elegirAsientos,
                onNecesitaAsientos = onNecesitaAsientos,
                onReintentarAsientos = onReintentarAsientos,
                en3D = vista3D,
                onEn3D = { elegida3D = it },
                onEstados3D = onEstados3D,
                onCantidad = { qty = it.coerceIn(1, tope) },
                onQuitarAsientos = { asientos = emptyList() },
                onCerrarZona = { selected = null; asientos = emptyList(); enfoque = null },
                onVolver = { verMapa = false },
                onVerAsientos = verAsientosDeLaZona,
                onComprar = { _ ->
                    val o = offer
                    if (o != null && !busy && !cargando) {
                        busy = true
                        onApartar(o, cantidad, code, mejorLugar, asientos.map { it.id })
                        busy = false
                    }
                },
                cargando = cargando,
                error = error,
                codigo = code,
                onCodigo = { code = it },
                pideCodigo = pideCodigo,
                resumenZonas = resumenDeZonas(event.offers),
                listaDeZonas = { alElegir ->
                    SeccionZonas(
                        niveles = niveles,
                        seleccionada = offer,
                        abiertos = abiertos,
                        edadEvento = event.eventMinAge ?: 0,
                        onAbrir = { n -> abiertos = if (n in abiertos) abiertos - n else abiertos + n },
                        onElegir = { o -> elegirDeLista(o); alElegir() },
                        mapa = null,
                        hayMapa = false,
                        conTitulo = false,
                    )
                },
                verAsientoAlAbrir = verAsientoAlAbrir,
                alVerAsientoAbierto = alVerAsientoAbierto,
            )
        }
        val pantallaMapa: @Composable () -> Unit = { pantallaMapaLegada(null) {} }
        // Elegir lugares con el diseño v4 (plano con teclas, «Precio | Ocupación», hoja con un solo botón).
        val pantallaMapaV4: @Composable () -> Unit = {
            V4ElegirLugares(
                event = event,
                mapaUi = mapaUi ?: MapaUi.SinMapa,
                elegida = elegidaHoja,
                enfoque = enfoque,
                maxAsientos = tope,
                asientosElegidos = asientos,
                onElegirZona = elegirDelMapa,
                onElegirDeLista = elegirDeLista,
                onAsientos = elegirAsientos,
                onNecesitaAsientos = onNecesitaAsientos,
                onReintentarAsientos = onReintentarAsientos,
                en3D = vista3D,
                onEn3D = { elegida3D = it },
                onEstados3D = onEstados3D,
                onCantidad = { qty = it.coerceIn(1, tope) },
                onQuitarAsientos = { asientos = emptyList() },
                onQuitarAsiento = { a -> asientos = asientos.filter { it.id != a.id } },
                onCerrarZona = { selected = null; asientos = emptyList(); enfoque = null },
                onVolver = { verMapa = false },
                onVerAsientos = verAsientosDeLaZona,
                onComprar = apartarAhora,
                mejorLugar = mejorLugar,
                onModo = { mejorLugar = it },
                cargando = cargando,
                error = error,
                codigo = code,
                onCodigo = { code = it },
                pideCodigo = pideCodigo,
                resumenZonas = resumenDeZonas(event.offers),
                vista3DLegada = pantallaMapaLegada,
            )
        }
        // Con el mapa a la vista o el evento agotado, en cualquier forma de pantalla (teléfono, tableta vertical o acostada y teléfono
        // acostado): la ficha con el diseño v4 (maqueta 91). Solo el evento SIN mapa de recinto en una pantalla ancha conserva el
        // diseño anterior hasta su turno.
        // Un evento sin mapa de recinto (teléfono vertical) también va con la ficha v4: sus zonas y su cantidad entran en «Elige tu zona».
        // También en tableta y teléfono acostado: la ficha ancha de V4Evento ya trae «Elige tu zona» con las mismas tarjetas.
        val sinMapaV4 = !mapaALaVista && !agotado
        val vistaV4 = sinMapaV4 || ((mapaALaVista || agotado) && !(mapaALaVista && verMapa))
        if (vistaV4) {
            val ahoraFicha = remember { System.currentTimeMillis() }
            val compraV4 = if (!agotado && offer != null) {
                V4Compra(
                    texto = if (cargando) "Apartando…" else if (letraGrande()) "Comprar · " + precio(totalPagar) else textoComprar(cantidad, totalPagar),
                    resumen = (if (porAsiento) (if (asientos.size == 1) "1 asiento" else "${asientos.size} asientos") else FormatoEquipo.boletos(qty)) +
                        " · " + resumenZona(niveles, offer),
                    lineas = lineasDesglose(offer, cantidad),
                    error = fraseSegura(error, "apartar tus lugares"),
                    habilitado = !cargando && !busy,
                    cargando = cargando,
                    onComprar = {
                        if (!busy && !cargando) {
                            busy = true
                            onApartar(offer, cantidad, code, mejorLugar, asientos.map { it.id })
                            busy = false
                        }
                    },
                )
            } else if (sinMapaV4) {
                // Maqueta 83: sin zona elegida la barra de abajo ya está, apagada, con «Elige una zona».
                V4Compra(texto = "Elige una zona", resumen = "", lineas = emptyList(), error = null, habilitado = false, cargando = false, onComprar = {})
            } else null
            val seguirRecinto: (@Composable () -> Unit)? = if (event.venueSlug != null && event.venueName != null) {
                { BotonSeguir(TipoSeguido.RECINTO, rememberIdDeRecinto(event.venueSlug, event.venueId), event.venueName, v4 = true) }
            } else null
            val avisoVenta: (@Composable () -> Unit)? = if (agotado && ventaProxima != null) {
                { AvisoDeVentaProxima(eventId = event.id, cuando = ventaProxima) }
            } else null
            val hay3D = hayVista3D(mapaUi ?: MapaUi.SinMapa, zonasMapa)
            V4FichaEvento(
                event = event,
                niveles = niveles,
                ahora = ahoraFicha,
                guardado = guardado,
                agotado = agotado,
                onElegirLugares = { verMapa = true },
                compra = compraV4,
                desde = desde,
                onVolver = onVolver,
                onGuardar = onGuardar,
                onCompartir = compartir,
                onCalendario = { agregarAlCalendario(ctx, event) },
                onComoLlegar = { comoLlegar(ctx, event) },
                onFecha = onFecha,
                onArtista = onArtista,
                hayPuntosVenta = hayPuntosVenta,
                onPuntosVenta = onPuntosVenta,
                onWhatsapp = {
                    event.supportWhatsapp?.let { wa ->
                        val cuando = event.startsAt?.take(16)?.replace('T', ' ')
                        abrirEnlace(ctx, whatsappUrl(wa, event.title, cuando))
                    }
                },
                onReventa = onReventa,
                onAbrirEnlace = { abrirEnlace(ctx, it) },
                onEspera = {
                    event.offers.firstOrNull()?.let(onEspera) ?: onEspera(OfferCard("", "General", null, 0.0, 0.0, 0, false))
                },
                esperaUnida = esperaUnida,
                hay3D = hay3D,
                en3D = vista3D,
                onEn3D = { elegida3D = it },
                // La miniatura de «Elige tu lugar» es el recinto de verdad (el plano con el color del evento o el 3D), no un dibujo de relleno.
                vista3D = if (mapaUi != null && mapaUi.fase != FaseMapa.SIN_MAPA) {
                    { alto ->
                        val c4 = LocalV4.current
                        val t4 = LocalV4Tinte.current
                        val estiloFicha = remember(c4, t4) { v4EstiloPlano(c4, t4, CapaPlano.PRECIO) }
                        val zonasFicha = remember(mapaUi.mapa, event.offers, estiloFicha) { mapaUi.mapa?.let { construirZonas(it, event.offers, estiloFicha) } }
                        MapaConVista3D(
                            ui = mapaUi,
                            zonas = zonasFicha,
                            evento = event,
                            ofertaElegidaId = offer?.id,
                            asientosElegidos = asientos,
                            enfoque = enfoque,
                            maxAsientos = tope,
                            onElegirZona = elegirDelMapa,
                            onAsientos = elegirAsientos,
                            onNecesitaAsientos = onNecesitaAsientos,
                            onReintentarAsientos = onReintentarAsientos,
                            en3D = vista3D,
                            onEn3D = { elegida3D = it },
                            onEstados3D = onEstados3D,
                            alto = alto,
                            // Dentro de la página con scroll: el 3D no estorba al desplazarte hasta que tocas «Explorar en 3D».
                            gestos = GestosVisor3D.TOCAR_PARA_EXPLORAR,
                            estilo = estiloFicha,
                            conSegmentado = false,
                            vistaPrevia = true,
                        )
                    }
                } else null,
                avisoVentaProxima = avisoVenta,
                seguirRecinto = seguirRecinto,
                contenidoSinMapa = if (sinMapaV4) ({ seccionesDeCompra(null, true) }) else null,
            )
        }
        if (!vistaV4 && mapaALaVista && verMapa) {
            // Elegir lugares (maqueta 92) en todas las formas: el propio diseño reparte el ancho.
            pantallaMapaV4()
        } else if (!vistaV4) ContenidoCentrado {
            if (panelMapa) {
                Row(Modifier.fillMaxSize()) {
                    Column(
                        Modifier
                            .weight(pesoMapa)
                            .fillMaxHeight()
                            .windowInsetsPadding(WindowInsets.statusBars.only(WindowInsetsSides.Top))
                            .padding(start = Adaptable.Margen, end = Esp.S, top = Esp.S, bottom = Esp.S),
                    ) {
                        MapaConVista3D(
                            ui = mapaUi ?: MapaUi.SinMapa,
                            zonas = zonasMapa,
                            evento = event,
                            ofertaElegidaId = offer?.id,
                            asientosElegidos = asientos,
                            enfoque = enfoque,
                            maxAsientos = tope,
                            onElegirZona = elegirDelMapa,
                            onAsientos = elegirAsientos,
                            onNecesitaAsientos = onNecesitaAsientos,
                            onReintentarAsientos = onReintentarAsientos,
                            en3D = vista3D,
                            onEn3D = { elegida3D = it },
                            onEstados3D = onEstados3D,
                            modifier = Modifier.fillMaxSize(),
                        )
                    }
                    Column(Modifier.weight(1f - pesoMapa).fillMaxHeight()) {
                        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                            FichaCartel(event, tinta, ((if (telefonoAcostado) 96f else 150f) * factor).dp, guardado, onVolver, onGuardar, compartir, compacto = true)
                            Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S + Esp.Mini, bottom = Esp.S), content = informacion)
                            Column(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S)) { zonas(null) }
                        }
                        barra(false)
                    }
                }
            } else if (telefonoAcostadoConMapa && verMapa) {
                pantallaMapa()
            } else if (telefonoAcostadoConMapa) {
                // Ficha acostada: el cartel a un lado (a sangre, a todo el alto) y a la derecha lo que se lee y se toca.
                val desplazamiento = rememberScrollState()
                IconosDeEstadoClaros(true)
                Row(Modifier.fillMaxSize()) {
                    Box(Modifier.weight(0.42f).fillMaxHeight()) {
                        FichaCartel(event, tinta, altoDePantalla, guardado, onVolver, onGuardar, compartir, compacto = true)
                    }
                    Column(Modifier.weight(0.58f).fillMaxHeight()) {
                        Column(Modifier.weight(1f).verticalScroll(desplazamiento)) {
                            if (event.fechas.size > 1) {
                                Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.M)) { EligeFecha(event.fechas, event.id, onFecha) }
                            }
                            Spacer(Modifier.height(Esp.M))
                            TarjetaMapa(
                                resumen = resumenDeZonas(event.offers),
                                zonaElegida = offer?.let { resumenZona(niveles, it) },
                                con3D = hayVista3D(mapaUi ?: MapaUi.SinMapa, zonasMapa),
                                onAbrir3D = { elegida3D = true; verMapa = true },
                                onAbrirPlano = { elegida3D = false; verMapa = true },
                            )
                            Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S), content = informacionSinFecha)
                            if (event.allowResale) {
                                Column(Modifier.padding(horizontal = Adaptable.Margen).padding(bottom = Esp.M)) { TarjetaReventa(onReventa) }
                            }
                        }
                        barra(true)
                    }
                }
            } else if (dosColumnas && !(mapaALaVista && tabletaVertical)) {
                Row(Modifier.fillMaxSize()) {
                    Column(Modifier.weight(0.46f).fillMaxHeight().verticalScroll(rememberScrollState())) {
                        FichaCartel(event, tinta, (220f * factor).dp, guardado, onVolver, onGuardar, compartir)
                        Column(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S + Esp.Mini), content = informacion)
                    }
                    Column(Modifier.weight(0.54f).fillMaxHeight()) {
                        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen, vertical = Esp.M)) {
                            // Sin mapa de recinto el aviso va arriba de la lista (el alto no se usa: solo es el aviso).
                            zonas(0.dp)
                        }
                        barra(false)
                    }
                }
            } else if (mapaALaVista && verMapa) {
                pantallaMapaV4()
            } else {
                Column(Modifier.fillMaxSize()) {
                    val desplazamiento = rememberScrollState()
                    // El cartel es una foto oscura bajo la barra de estado: íconos claros hasta que el cartel sube y sale.
                    IconosDeEstadoClaros(desplazamiento.value < 500)
                    Column(Modifier.weight(1f).verticalScroll(desplazamiento)) {
                        if (mapaALaVista) {
                            // Ficha v2 (SISTEMA-V2 §5.2): cartel a sangre, la fecha primero, una tarjeta compacta que abre el mapa a
                            // pantalla completa, y la información debajo. La compra vive en el mapa (hoja inferior) y en la barra.
                            FichaCartel(event, tinta, (340f * factor).dp, guardado, onVolver, onGuardar, compartir, compacto = true)
                            if (event.fechas.size > 1) {
                                Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.M)) { EligeFecha(event.fechas, event.id, onFecha) }
                            }
                            TarjetaMapa(
                                resumen = resumenDeZonas(event.offers),
                                zonaElegida = offer?.let { resumenZona(niveles, it) },
                                con3D = hayVista3D(mapaUi ?: MapaUi.SinMapa, zonasMapa),
                                onAbrir3D = { elegida3D = true; verMapa = true },
                                onAbrirPlano = { elegida3D = false; verMapa = true },
                            )
                            Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S), content = informacionSinFecha)
                            if (event.allowResale) {
                                Column(Modifier.padding(horizontal = Adaptable.Margen).padding(bottom = Esp.M)) { TarjetaReventa(onReventa) }
                            }
                        } else {
                            FichaCartel(event, tinta, (260f * factor).dp, guardado, onVolver, onGuardar, compartir)
                            Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.M, bottom = Esp.S), content = informacion)
                            // Sin mapa en este evento también va el aviso: nunca queda solo la lista (B-01).
                            Column(Modifier.padding(horizontal = Adaptable.Margen)) { zonas(altoMapa) }
                        }
                    }
                    barra(mapaALaVista)
                }
            }
        }
    }
}

private val FondoTarjeta = MedidasComprador.FondoTarjeta

/* ── Cartel con las tres acciones: volver, compartir y guardar ── */

/**
 * El cartel de la ficha, a sangre (SISTEMA-V2 §5.2): llega hasta arriba, bajo la barra de estado, con los tres botones de
 * cristal; abajo, un velo que lo funde con el fondo y sobre él la fecha en oro, el nombre y el lugar. Su letra es siempre la
 * de Noche porque va sobre una foto.
 */
@Composable
private fun FichaCartel(
    event: CatalogEvent,
    tinta: Pair<Color, Color>,
    alto: Dp,
    guardado: Boolean,
    onVolver: () -> Unit,
    onGuardar: () -> Unit,
    onCompartir: () -> Unit,
    /** Cartel bajo (con el mapa a la vista): crece lo que pida el título en vez de cortarlo y no se encima con los botones. */
    compacto: Boolean = false,
) {
    val n = BtTemas.Noche
    val bt = LocalBt.current
    val forma = if (bt.oscuro) RoundedCornerShape(0.dp) else RoundedCornerShape(bottomStart = BtRadio.Xl, bottomEnd = BtRadio.Xl)
    val barraEstado = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    Box(Modifier.fillMaxWidth().clip(forma).then(if (compacto) Modifier.heightIn(min = alto) else Modifier.height(alto))) {
        CartelEvento(event.image, tinta, Modifier.matchParentSize(), anchoPx = 1000, titulo = event.title)
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(
                    colorStops = arrayOf(
                        0f to n.canvas.copy(alpha = 0.62f),
                        0.22f to n.canvas.copy(alpha = 0f),
                        0.42f to n.canvas.copy(alpha = 0.34f),
                        0.66f to n.canvas.copy(alpha = 0.90f),
                        1f to n.canvas.copy(alpha = if (bt.oscuro) 1f else 0.94f),
                    ),
                ),
            ),
        )
        Row(
            Modifier.align(Alignment.TopStart).fillMaxWidth().statusBarsPadding().padding(Esp.S),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            BotonCartel(Ph.ArrowLeft, "Volver", onVolver)
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                BotonCartel(Ph.Export, "Compartir", onCompartir)
                BotonCartel(
                    if (guardado) Ph.HeartFill else Ph.Heart,
                    if (guardado) "Quitar de guardados" else "Guardar el evento",
                    onGuardar,
                    tinta = if (guardado) n.gold else n.text1,
                )
            }
        }
        Column(
            Modifier
                .align(Alignment.BottomStart)
                .fillMaxWidth()
                .padding(horizontal = Adaptable.Margen)
                .padding(bottom = Esp.M)
                // El título nunca sube hasta los botones: deja libre la barra de estado y la fila de botones.
                .padding(top = barraEstado + Alto.Toque + Esp.M),
            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
        ) {
            val cuando = listOfNotNull(diaLargo(event.startsAt, event.timezone).uppercase().takeIf { it.isNotEmpty() }, horaConZona(event.startsAt, event.timezone).takeIf { it.isNotEmpty() }).joinToString(" · ")
            if (cuando.isNotEmpty()) Text(cuando, color = n.gold, style = BtLetra.Overline.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                event.title.uppercase(),
                style = BtLetra.Hero.estilo,
                color = n.text1,
                maxLines = 4,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.semantics { heading() },
            )
            val lugar = listOfNotNull(event.venueName, event.city?.takeIf { event.venueName != null }).joinToString(", ").ifEmpty { event.city.orEmpty() }
            if (lugar.isNotEmpty()) Text(lugar, color = n.text2, style = BtLetra.Callout.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
    }
}

/** Botón redondo de cristal sobre el cartel: 48 dp táctiles, 44 dp visibles. */
@Composable
internal fun BotonCartel(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    descripcion: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tinta: Color = BtTemas.Noche.text1,
) {
    IconButton(onClick = onClick, modifier = modifier.size(Alto.Toque)) {
        Box(
            Modifier.size(44.dp).background(Color.Black.copy(alpha = 0.42f), CircleShape).border(1.dp, Color.White.copy(alpha = 0.14f), CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icono, contentDescription = descripcion, tint = tinta, modifier = Modifier.size(22.dp))
        }
    }
}

/** «6 zonas · de $320 a $2,180» (o «desde $320» si todas valen lo mismo); vacío si no hay zonas a la venta. */
internal fun resumenDeZonas(ofertas: List<OfferCard>): String {
    val vivas = ofertas.filter { !it.agotada }
    if (vivas.isEmpty()) return ""
    val min = vivas.minOf { it.allInPrice }
    val max = vivas.maxOf { it.allInPrice }
    val zonas = if (vivas.size == 1) "1 zona" else "${vivas.size} zonas"
    return if (max - min < 0.005) "$zonas · ${precio(min)}" else "$zonas · de ${precio(min)} a ${precio(max)}"
}

/**
 * La entrada al mapa (SISTEMA-V2 §5.2). Si el evento trae recinto en 3D, esa es la entrada principal: una tarjeta con el cubo,
 * lo que se puede hacer ahí (girar, elegir asiento, mirar desde él) y un botón dorado «Abrir en 3D»; el plano queda como
 * segunda opción. Sin 3D es la tarjeta del plano de siempre.
 */
@Composable
private fun TarjetaMapa(
    resumen: String,
    zonaElegida: String?,
    con3D: Boolean,
    onAbrir3D: () -> Unit,
    onAbrirPlano: () -> Unit,
) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Lg)
    if (con3D) {
        Column(
            Modifier
                .padding(horizontal = Adaptable.Margen, vertical = Esp.M)
                .fillMaxWidth()
                .clip(forma)
                .background(bt.surface2)
                .border(1.dp, bt.goldDeep, forma)
                .padding(Esp.M),
            verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini),
        ) {
            Row(
                Modifier.clickable(role = Role.Button, onClickLabel = "Abrir el recinto en 3D", onClick = onAbrir3D),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(Modifier.size(72.dp).clip(RoundedCornerShape(BtRadio.Md)).background(bt.goldWash), contentAlignment = Alignment.Center) {
                    IconoCubo(bt.gold, tamano = 44.dp)
                }
                Spacer(Modifier.width(Esp.M))
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        zonaElegida ?: "Mira el recinto en 3D",
                        color = bt.text1,
                        style = BtLetra.Subhead.estilo,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text(
                        "Gira el recinto, elige tu asiento y mira cómo se ve desde ahí.",
                        color = bt.text2,
                        style = BtLetra.Callout.estilo,
                        maxLines = 3,
                        overflow = TextOverflow.Ellipsis,
                    )
                    if (resumen.isNotEmpty()) Text(resumen, color = bt.text2, style = BtLetra.Caption.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
            BotonBT(if (zonaElegida != null) "Cambiar lugar en 3D" else "Abrir en 3D", onAbrir3D, icono = Ph.ArrowsOut)
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Alto.Toque)
                    .clip(RoundedCornerShape(BtRadio.Pill))
                    .clickable(role = Role.Button, onClickLabel = "Ver el plano y elegir tu lugar", onClick = onAbrirPlano),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Icon(Ph.MapTrifold, contentDescription = null, tint = bt.goldText, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(Esp.S))
                Text("Prefiero ver el plano", color = bt.goldText, style = BtLetra.BodyStrong.estilo)
            }
        }
        return
    }
    Row(
        Modifier
            .padding(horizontal = Adaptable.Margen, vertical = Esp.M)
            .fillMaxWidth()
            .clip(forma)
            .background(bt.surface2)
            .border(1.dp, bt.line, forma)
            .clickable(role = Role.Button, onClickLabel = "Ver el mapa y elegir tu lugar", onClick = onAbrirPlano)
            .padding(Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(80.dp).clip(RoundedCornerShape(BtRadio.Md)).background(bt.goldWash), contentAlignment = Alignment.Center) {
            Icon(Ph.MapTrifold, contentDescription = null, tint = bt.gold, modifier = Modifier.size(40.dp))
        }
        Spacer(Modifier.width(Esp.M))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(
                zonaElegida ?: "Elige tu lugar en el mapa",
                color = bt.text1,
                style = BtLetra.BodyStrong.estilo,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (resumen.isNotEmpty()) Text(resumen, color = bt.text2, style = BtLetra.Callout.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Row(Modifier.padding(top = Esp.Mini), verticalAlignment = Alignment.CenterVertically) {
                Text(if (zonaElegida != null) "Cambiar lugar" else "Ver mapa y elegir", color = bt.goldText, style = BtLetra.BodyStrong.estilo)
                Icon(Ph.CaretRight, contentDescription = null, tint = bt.goldText, modifier = Modifier.size(16.dp))
            }
        }
    }
}

/** La barra de la ficha en teléfono con mapa: «desde $X» y el botón dorado que abre el mapa. */
@Composable
private fun BarraElegirBoletos(desde: Double?, onClick: () -> Unit) {
    val bt = LocalBt.current
    val grande = letraGrande()
    Column(Modifier.fillMaxWidth().background(bt.glass)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
        val precioDesde: @Composable (Modifier) -> Unit = { m ->
            if (desde != null) Column(m) {
                Text("desde", color = bt.text2, style = BtLetra.Caption.estilo)
                TextoQueSeEncoge(precio(desde), style = BtLetra.Figure.estilo, color = bt.text1) // una sola línea: «$870.48» nunca se parte en dos
            }
        }
        if (grande) {
            // Letra grande: el precio arriba y el botón a todo lo ancho; lado a lado no cabrían sin cortarse.
            Column(
                Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S + Esp.Mini),
                verticalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                precioDesde(Modifier.fillMaxWidth())
                BotonBT("Elegir boletos", onClick)
            }
        } else {
            Row(
                Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S + Esp.Mini),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                precioDesde(Modifier.weight(1f))
                Spacer(Modifier.width(Esp.M))
                BotonBT("Elegir boletos", onClick, anchoCompleto = false, modifier = Modifier.widthIn(min = 168.dp))
            }
        }
    }
}

/* ── Información: cuándo, dónde, quién ── */

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FichaInformacion(
    event: CatalogEvent,
    hayPuntosVenta: Boolean,
    onPuntosVenta: () -> Unit,
    onArtista: (String) -> Unit,
    onFecha: (String) -> Unit,
    /** `false` cuando «Elige tu fecha» ya salió arriba, antes del mapa. */
    conFechas: Boolean = true,
) {
    val ctx = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini / 2)) {
        if (conFechas && event.fechas.size > 1) EligeFecha(event.fechas, event.id, onFecha)
        val cuando = diaYHora(event.startsAt, event.timezone)
        if (cuando.isNotEmpty()) {
            FilaInfo(
                icono = Ph.CalendarBlank,
                titulo = cuando,
                detalle = null,
                accion = "Añadir al calendario",
                onAccion = { agregarAlCalendario(ctx, event) },
            )
        }
        if (event.venueName != null || event.city != null) {
            FilaInfo(
                icono = Ph.MapPin,
                titulo = event.venueName ?: event.city.orEmpty(),
                // Sin repetir la ciudad que la dirección ya trae al final («…, Monterrey, N. L., Monterrey», C-m5).
                detalle = direccionSinRepetir(event.venueAddress, event.city.takeIf { event.venueName != null }),
                accion = "Cómo llegar",
                onAccion = { comoLlegar(ctx, event) },
            )
            if (event.venueSlug != null && event.venueName != null) {
                // Seguir el recinto (como en la web): te avisamos cuando anuncie fechas nuevas.
                Box(Modifier.padding(start = 22.dp + Esp.S + Esp.Mini, bottom = Esp.S)) {
                    BotonSeguir(TipoSeguido.RECINTO, rememberIdDeRecinto(event.venueSlug, event.venueId), event.venueName)
                }
            }
        }
        // «Con: Artista A, Artista B»: cada nombre abre su página.
        if (event.artists.isNotEmpty()) {
            FlowRow(verticalArrangement = Arrangement.Center, horizontalArrangement = Arrangement.spacedBy(Esp.Mini / 2)) {
                Text("Con:", color = Marca.TintaSuave, style = Tipo.Secundario, modifier = Modifier.align(Alignment.CenterVertically))
                event.artists.forEachIndexed { i, a ->
                    TextButton(onClick = { onArtista(a.slug) }, modifier = Modifier.heightIn(min = Alto.Toque)) {
                        Text(
                            if (i < event.artists.lastIndex) "${a.name}," else a.name,
                            color = Marca.DoradoSuave,
                            style = Tipo.Cuerpo.seminegrita(),
                        )
                    }
                }
            }
        }
        event.ageSummary?.let { Text(it, color = Marca.TintaSuave, style = Tipo.Secundario, modifier = Modifier.padding(vertical = Esp.Mini)) }
        event.boxOfficeHours?.let { horas ->
            // Con letra grande el enlace baja debajo del horario en vez de apretarlo (FlowRow).
            FlowRow(verticalArrangement = Arrangement.Center, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                Text("Taquilla: $horas", color = Marca.TintaSuave, style = Tipo.Secundario, modifier = Modifier.align(Alignment.CenterVertically))
                // Puntos de venta: se enseña solo si existen. Al volver a haber puntos, hayPuntosVenta = true lo regresa.
                if (hayPuntosVenta) TextButton(onClick = onPuntosVenta, modifier = Modifier.heightIn(min = Alto.Toque)) { Text("Puntos de venta", color = Marca.DoradoSuave, style = Tipo.Secundario) }
            }
        }
        event.supportWhatsapp?.let { wa ->
            TextButton(
                onClick = {
                    val c = event.startsAt?.take(16)?.replace('T', ' ')
                    abrirEnlace(ctx, whatsappUrl(wa, event.title, c))
                },
                modifier = Modifier.heightIn(min = Alto.Toque),
                contentPadding = PaddingValues(horizontal = 0.dp),
            ) { Text("Dudas por WhatsApp", color = Marca.DoradoSuave, style = Tipo.Cuerpo) }
        }
    }
}

/** «Elige tu fecha»: se desliza de lado; la que se está viendo va con borde dorado y lavado y no se toca. */
@Composable
private fun EligeFecha(fechas: List<FechaEvento>, actualId: String, onFecha: (String) -> Unit) {
    val bt = LocalBt.current
    // Entrando por la tercera fecha, esa queda a la vista: la fila se recorre hasta la tarjeta actual al dibujarse.
    val desplazamiento = rememberScrollState()
    var xActual by remember(actualId) { mutableStateOf<Int?>(null) }
    // `maxValue` se conoce hasta que la fila se mide: el efecto vuelve a correr cuando cambia, y no recorre de más.
    val maximo = desplazamiento.maxValue
    LaunchedEffect(xActual, maximo) {
        val x = xActual ?: return@LaunchedEffect
        if (maximo > 0 && desplazamiento.value == 0) desplazamiento.scrollTo(minOf(x, maximo))
    }
    Column(Modifier.padding(bottom = Esp.S)) {
        Text(
            "Elige tu fecha",
            color = bt.text1,
            style = BtLetra.Headline.estilo,
            modifier = Modifier.padding(vertical = Esp.Mini).semantics { heading() },
        )
        Row(
            Modifier.horizontalScroll(desplazamiento).height(IntrinsicSize.Max),
            horizontalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            fechas.forEach { f ->
                val actual = f.id == actualId
                Surface(
                    onClick = { if (!actual) onFecha(f.slug) },
                    shape = RoundedCornerShape(BtRadio.Md),
                    color = if (actual) bt.goldWash else bt.surface2,
                    border = BorderStroke(if (actual) 2.dp else 1.dp, if (actual) bt.gold else bt.line),
                    modifier = Modifier.widthIn(min = 132.dp, max = 260.dp).fillMaxHeight().heightIn(min = Alto.Toque)
                        .then(if (actual) Modifier.onGloballyPositioned { xActual = it.positionInParent().x.toInt() } else Modifier)
                        .semantics { selected = actual },
                ) {
                    Column(Modifier.padding(horizontal = Esp.M, vertical = Esp.S)) {
                        Text(
                            diaYHora(f.inicio, f.timezone),
                            color = if (f.agotada) bt.text2 else bt.text1,
                            style = BtLetra.BodyStrong.estilo.tnum(),
                        )
                        val lugar = listOfNotNull(f.recinto, f.ciudad).joinToString(", ")
                        if (lugar.isNotEmpty()) Text(lugar, color = bt.text2, style = BtLetra.Caption.estilo)
                        val nota = if (f.agotada) "Agotado" else f.marca
                        if (nota != null) {
                            Text(nota, color = if (f.agotada) bt.text2 else bt.warn, style = BtLetra.Caption.estilo.seminegrita())
                        }
                    }
                }
            }
        }
    }
}

/**
 * Una fila de la ficha («Sáb 14 dic · 20:00» con «Añadir al calendario»). Con letra grande la acción baja
 * debajo del texto y las dos líneas se pueden partir en más renglones: la fecha y la dirección no se cortan.
 */
@Composable
private fun FilaInfo(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    titulo: String,
    detalle: String?,
    accion: String,
    onAccion: () -> Unit,
) {
    val grande = letraGrande()
    val texto: @Composable (Modifier) -> Unit = { m ->
        Column(m) {
            Text(titulo, color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita().tnum(), maxLines = 4, overflow = TextOverflow.Ellipsis)
            if (detalle != null) Text(detalle, color = Marca.TintaSuave, style = Tipo.Secundario, maxLines = 4, overflow = TextOverflow.Ellipsis)
        }
    }
    val boton: @Composable () -> Unit = {
        TextButton(onClick = onAccion, modifier = Modifier.heightIn(min = Alto.Toque), contentPadding = PaddingValues(horizontal = if (grande) 0.dp else Esp.S + Esp.Mini)) {
            Text(accion, color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita())
        }
    }
    Row(Modifier.fillMaxWidth().padding(vertical = Esp.Mini), verticalAlignment = Alignment.CenterVertically) {
        Icon(icono, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        if (grande) {
            Column(Modifier.weight(1f)) {
                texto(Modifier.fillMaxWidth())
                boton()
            }
        } else {
            texto(Modifier.weight(1f))
            boton()
        }
    }
}

private fun agregarAlCalendario(ctx: Context, event: CatalogEvent) =
    agregarEventoAlCalendario(
        ctx, event.title, event.startsAt,
        listOfNotNull(event.venueName, event.venueAddress, event.city).joinToString(", "),
    )

/** Abre «Nuevo evento» del calendario del teléfono con el título, la hora y el lugar. Lo usan la ficha y la confirmación de la compra. */
internal fun agregarEventoAlCalendario(ctx: Context, titulo: String, inicioIso: String?, lugar: String) {
    val inicio = FormatoEquipo.parseInstante(inicioIso) ?: return
    val intent = Intent(Intent.ACTION_INSERT).apply {
        data = CalendarContract.Events.CONTENT_URI
        putExtra(CalendarContract.Events.TITLE, titulo)
        putExtra(CalendarContract.Events.EVENT_LOCATION, lugar)
        putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, inicio)
        putExtra(CalendarContract.EXTRA_EVENT_END_TIME, inicio + 3 * 60 * 60 * 1000L)
        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    try {
        ctx.startActivity(intent)
    } catch (_: ActivityNotFoundException) {
        Toast.makeText(ctx, "No encontramos una app de calendario en este teléfono.", Toast.LENGTH_LONG).show()
    }
}

/** Abre el mapa del teléfono (`geo:`) en el recinto; sin app de mapas, la página de mapas en el navegador. */
private fun comoLlegar(ctx: Context, event: CatalogEvent) {
    val lugar = listOfNotNull(event.venueName, event.venueAddress, event.city).joinToString(", ")
    val uri = if (event.venueLat != null && event.venueLng != null) {
        Uri.parse("geo:${event.venueLat},${event.venueLng}?q=${event.venueLat},${event.venueLng}(${Uri.encode(event.venueName ?: event.title)})")
    } else {
        Uri.parse("geo:0,0?q=${Uri.encode(lugar)}")
    }
    try {
        ctx.startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
        if (!abrirEnlace(ctx, mapsUrl(event.venueName, event.venueAddress, event.city))) {
            Toast.makeText(ctx, "No encontramos una app de mapas en este teléfono.", Toast.LENGTH_LONG).show()
        }
    }
}

/* ── Zonas: niveles, de la más barata a la más cara ── */

/**
 * Los niveles llegan cerrados, cada uno con su resumen («Nivel 300 · 20 secciones · desde $982.80»), y se
 * abren con un toque. Un nivel con muchas secciones al mismo precio se abre como rejilla de números (301,
 * 302…) y no como veinte filas iguales. La zona más barata ya viene elegida, así que no hace falta abrir nada
 * para comprar. Arriba va el mapa del recinto (`ui/mapa`), dibujado con el plano que el API manda en la ficha;
 * mapa y lista eligen lo mismo.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SeccionZonas(
    niveles: List<NivelZonas>,
    seleccionada: OfferCard?,
    abiertos: Set<String>,
    edadEvento: Int,
    onAbrir: (String) -> Unit,
    onElegir: (OfferCard) -> Unit,
    /** El mapa del recinto (o su aviso): va entre el título y la lista. */
    mapa: (@Composable () -> Unit)? = null,
    /** Hay un mapa que tocar (no es el aviso de «sin mapa»): el subtítulo lo invita a usarlo. */
    hayMapa: Boolean = mapa != null,
    /** En la hoja del mapa el título «Zonas» ya lo pone la hoja: no se repite «Elige tu zona». */
    conTitulo: Boolean = true,
) {
    if (conTitulo) Text(
        "Elige tu zona",
        modifier = Modifier.semantics { heading() },
        color = Marca.Tinta,
        style = Tipo.Subtitulo.copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold),
    )
    Text(
        if (hayMapa) "Toca una zona del mapa o elígela en la lista. Los precios ya incluyen cargos e impuestos."
        else "Los precios ya incluyen cargos e impuestos.",
        color = Marca.TintaSuave,
        style = Tipo.Secundario,
        modifier = Modifier.padding(top = 2.dp, bottom = Esp.S + Esp.Mini),
    )
    if (mapa != null) {
        mapa()
        Spacer(Modifier.height(Esp.M))
    }
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
        niveles.forEach { nivel ->
            key(nivel.nombre) {
                if (nivel.esUnaZona) {
                    FilaZona(nivel.zonas[0], seleccionada?.id == nivel.zonas[0].oferta.id, edadEvento, mostrarNivel = true) { onElegir(nivel.zonas[0].oferta) }
                } else {
                    val abierto = nivel.nombre in abiertos
                    val elegidaAqui = nivel.zonas.firstOrNull { it.oferta.id == seleccionada?.id }
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(FondoTarjeta)
                            .border(1.dp, if (elegidaAqui != null) Marca.Dorado else MedidasComprador.BordeTarjeta, RoundedCornerShape(14.dp)),
                    ) {
                        EncabezadoNivel(nivel, abierto, elegidaAqui) { onAbrir(nivel.nombre) }
                        AnimatedVisibility(abierto) {
                            if (nivel.comoRejilla) {
                                RejillaDeSecciones(nivel, seleccionada, onElegir)
                            } else {
                                Column(Modifier.padding(start = Esp.S, end = Esp.S, bottom = Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                                    nivel.zonas.forEach { z ->
                                        key(z.oferta.id) {
                                            FilaZona(z, seleccionada?.id == z.oferta.id, edadEvento, mostrarNivel = false) { onElegir(z.oferta) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Fila de resumen del nivel: el nombre, cuántas secciones hay y desde cuánto; con un toque se abre. */
@Composable
private fun EncabezadoNivel(nivel: NivelZonas, abierto: Boolean, elegida: ZonaVista?, onClick: () -> Unit) {
    val resumen = resumenNivel(nivel)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .semantics(mergeDescendants = true) { contentDescription = "${nivel.nombre}. $resumen" }
            .clickable(role = Role.Button, onClickLabel = if (abierto) "Cerrar ${nivel.nombre}" else "Ver las secciones de ${nivel.nombre}", onClick = onClick)
            .padding(horizontal = Esp.M, vertical = Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(nivel.nombre, color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita(), maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                resumen,
                color = if (nivel.agotado) Marca.Aviso else Marca.TintaSuave,
                style = Tipo.Secundario.tnum(),
                maxLines = 2,
            )
            if (elegida != null) {
                Text("Elegiste: ${elegida.rotulo}", color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita(), maxLines = 2)
            }
        }
        Icon(
            if (abierto) Ph.CaretUp else Ph.CaretDown,
            contentDescription = null,
            tint = Marca.DoradoSuave,
        )
    }
}

/** Las secciones de un nivel con precio parejo, como números de 48 dp: se elige con un toque, sin lista larga. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun RejillaDeSecciones(nivel: NivelZonas, seleccionada: OfferCard?, onElegir: (OfferCard) -> Unit) {
    Column(Modifier.padding(start = Esp.M, end = Esp.M, bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Text(
            "Todas cuestan ${precio(nivel.desde)}. Elige tu sección:",
            color = Marca.TintaSuave,
            style = Tipo.Secundario.tnum(),
        )
        FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            nivel.zonas.forEach { z ->
                key(z.oferta.id) {
                    val elegida = seleccionada?.id == z.oferta.id
                    val agotada = z.oferta.agotada
                    val forma = RoundedCornerShape(12.dp)
                    Box(
                        Modifier
                            .defaultMinSize(minWidth = 56.dp, minHeight = Alto.Toque)
                            .clip(forma)
                            .background(if (elegida) Marca.Dorado else Color(0xFF1A1A1A))
                            .border(1.dp, if (elegida) Marca.Dorado else MedidasComprador.BordeChip, forma)
                            .selectable(selected = elegida, enabled = !agotada, role = Role.RadioButton, onClick = { onElegir(z.oferta) })
                            .semantics { contentDescription = "Sección ${etiquetaRejilla(z)}" + if (agotada) ", agotada" else "" }
                            .padding(horizontal = Esp.S + Esp.Mini),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            etiquetaRejilla(z),
                            color = if (elegida) Marca.Negro else if (agotada) Marca.Borde else Marca.Tinta,
                            style = Tipo.Cuerpo.seminegrita().tnum(),
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

/** Una zona: lo elegido lleva contorno dorado de 2 dp, palomita y relleno suave; lo agotado no responde. */
@Composable
private fun FilaZona(z: ZonaVista, elegida: Boolean, edadEvento: Int, mostrarNivel: Boolean, onClick: () -> Unit) {
    val o = z.oferta
    val agotada = o.agotada
    val disp = etiquetaDisponibilidad(o)
    val forma = RoundedCornerShape(12.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = Alto.Fila)
            .clip(forma)
            .background(if (elegida) Marca.Dorado.copy(alpha = 0.14f) else if (mostrarNivel) FondoTarjeta else Color(0xFF1A1A1A))
            .border(if (elegida) 2.dp else 1.dp, if (elegida) Marca.Dorado else if (mostrarNivel) MedidasComprador.BordeTarjeta else Color.Transparent, forma)
            .selectable(selected = elegida, enabled = !agotada, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            if (elegida) {
                Box(Modifier.size(24.dp).background(Marca.Dorado, CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Ph.Check, contentDescription = "Elegida", tint = Marca.Negro, modifier = Modifier.size(16.dp))
                }
            } else {
                Box(Modifier.size(22.dp).border(1.5.dp, if (agotada) Marca.Borde else MedidasComprador.BordeChip, CircleShape))
            }
        }
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Column(Modifier.weight(1f)) {
            Text(
                if (mostrarNivel) z.nivel else z.rotulo,
                color = if (agotada) Marca.TintaSuave else Marca.Tinta,
                style = Tipo.Cuerpo.seminegrita(),
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
            )
            val extra = buildList {
                if (z.visibilidadLimitada) add("Visibilidad limitada")
                if (o.minAge != null && o.minAge > edadEvento) add("Mayores de ${o.minAge} años")
            }
            // Cuántos quedan, en cada fila: dos zonas del mismo precio ya no se ven idénticas (capataz r3, M-07).
            textoDisponibles(o)?.let { Text(it, style = Tipo.Etiqueta, color = Marca.TintaSuave) }
            if (extra.isNotEmpty()) Text(extra.joinToString(" · "), style = Tipo.Etiqueta, color = Marca.Aviso)
            if (!agotada && o.buyerTypePrices.isNotEmpty()) {
                Text(resumenPreciosPorTipo(o.buyerTypePrices) { precio(it) }, style = Tipo.Etiqueta, color = Marca.DoradoSuave, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
        }
        Spacer(Modifier.width(Esp.S))
        // El precio no lleva maxLines ni elipsis y se mide antes que el nombre: nunca se corta.
        Column(horizontalAlignment = Alignment.End) {
            Text(
                precio(o.allInPrice),
                style = Tipo.Cuerpo.tnum().negrita(),
                color = if (agotada) Marca.TintaSuave else Marca.DoradoSuave,
            )
            if (disp != null) {
                Insignia(
                    disp,
                    fondo = if (agotada) Marca.Borde else Marca.Aviso.copy(alpha = 0.18f),
                    tinta = if (agotada) Marca.TintaSuave else Marca.Aviso,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
        }
    }
}

/** «Nivel 300 · Zona 301»: lo que se resume en la barra de compra. */
private fun resumenZona(niveles: List<NivelZonas>, o: OfferCard): String {
    val z = niveles.flatMap { it.zonas }.firstOrNull { it.oferta.id == o.id } ?: return o.name
    return if (z.detalle.isBlank()) z.nivel else "${z.nivel} · ${z.rotulo}"
}

/* ── Cantidad, lugar y código ── */

@Composable
private fun SeccionBoletos(
    oferta: OfferCard?,
    cantidad: Int,
    tope: Int,
    onCantidad: (Int) -> Unit,
    mejorLugar: Boolean,
    onModo: (Boolean) -> Unit,
    codigo: String,
    onCodigo: (String) -> Unit,
    pideCodigo: Boolean,
    asientos: List<AsientoElegido> = emptyList(),
    hayAsientosEnMapa: Boolean = false,
    onQuitarAsiento: (AsientoElegido) -> Unit = {},
    onQuitarTodos: () -> Unit = {},
) {
    var verCodigo by remember { mutableStateOf(false) }
    Text(
        "Tus boletos",
        modifier = Modifier.semantics { heading() },
        color = Marca.Tinta,
        style = Tipo.Subtitulo.copy(fontFamily = Fuentes.Titulos, fontWeight = FontWeight.Bold),
    )
    if (asientos.isNotEmpty()) {
        AsientosElegidos(asientos, tope, onQuitarAsiento, onQuitarTodos)
    } else {
    Row(Modifier.fillMaxWidth().padding(top = Esp.S + Esp.Mini), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Cantidad", color = Marca.Tinta, style = Tipo.Cuerpo)
            Text(
                if (cantidad >= tope) "Máximo $tope por compra" else "Hasta $tope por compra",
                color = Marca.TintaSuave,
                style = Tipo.Etiqueta,
            )
        }
        BotonPaso(Ph.Minus, "Quitar un boleto", habilitado = cantidad > 1) { onCantidad(cantidad - 1) }
        Text(
            "$cantidad",
            modifier = Modifier.widthIn(min = Alto.Toque).semantics { contentDescription = "${FormatoEquipo.boletos(cantidad)}" },
            color = Marca.Tinta,
            style = Tipo.Subtitulo.tnum().negrita(),
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        BotonPaso(Ph.Plus, "Agregar un boleto", habilitado = cantidad < tope) { onCantidad(cantidad + 1) }
    }
    if (oferta != null && oferta.buyerTypePrices.isNotEmpty()) {
        Text(
            "Hay precio con descuento para algunos boletos. Eliges cuántos al pagar.",
            style = Tipo.Etiqueta,
            color = Marca.TintaSuave,
            modifier = Modifier.padding(top = Esp.S),
        )
    }
    Spacer(Modifier.height(Esp.M))
    Text("¿Dónde te sientas?", color = Marca.Tinta, style = Tipo.Cuerpo, modifier = Modifier.padding(bottom = Esp.S))
    Segmentado(listOf("Mejor lugar", "Lugar libre en la zona"), if (mejorLugar) 0 else 1, { onModo(it == 0) })
    Text(
        if (mejorLugar) "Te damos los mejores asientos que queden en la zona." else "Entras a la zona y te sientas donde haya lugar.",
        color = Marca.TintaSuave,
        style = Tipo.Etiqueta,
        modifier = Modifier.padding(top = Esp.S),
    )
    if (hayAsientosEnMapa) {
        Text(
            "¿Prefieres elegir tus asientos? Acerca el mapa y tócalos.",
            color = Marca.DoradoSuave,
            style = Tipo.Etiqueta,
            modifier = Modifier.padding(top = Esp.Mini),
        )
    }
    }
    Spacer(Modifier.height(Esp.S))
    if (verCodigo || codigo.isNotBlank() || pideCodigo) {
        // El campo de la base común: Archivo, 56 dp, etiqueta que sube y borde de la piel (no el de Material suelto).
        CampoBT(valor = codigo, onCambio = onCodigo, etiqueta = "Código de preventa")
    } else {
        TextButton(onClick = { verCodigo = true }, modifier = Modifier.heightIn(min = Alto.Toque), contentPadding = PaddingValues(horizontal = 0.dp)) {
            Text("¿Tienes un código de preventa?", color = Marca.DoradoSuave, style = Tipo.Cuerpo)
        }
    }
}

/** Los asientos que el comprador eligió en el mapa: cada uno se quita con un toque (48 dp de alto). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun AsientosElegidos(
    asientos: List<AsientoElegido>,
    tope: Int,
    onQuitar: (AsientoElegido) -> Unit,
    onQuitarTodos: () -> Unit,
) {
    Column(Modifier.fillMaxWidth().padding(top = Esp.S + Esp.Mini)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Tus asientos", color = Marca.Tinta, style = Tipo.Cuerpo)
                Text(
                    "${asientos.first().zona} · ${asientos.size} de $tope",
                    color = Marca.TintaSuave,
                    style = Tipo.Etiqueta.tnum(),
                )
            }
            TextButton(onClick = onQuitarTodos, modifier = Modifier.heightIn(min = Alto.Toque)) {
                Text("Quitar todos", color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita())
            }
        }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            asientos.forEach { a ->
                key(a.id) {
                    val forma = RoundedCornerShape(12.dp)
                    Row(
                        Modifier
                            .heightIn(min = Alto.Toque)
                            .clip(forma)
                            .background(Marca.Dorado.copy(alpha = 0.14f))
                            .border(1.dp, Marca.Dorado, forma)
                            .clickable(role = Role.Button, onClickLabel = "Quitar ${a.descripcion}", onClick = { onQuitar(a) })
                            .padding(start = Esp.S + Esp.Mini, end = Esp.S),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(a.descripcion, color = Marca.Tinta, style = Tipo.Secundario.seminegrita().tnum())
                        Spacer(Modifier.width(Esp.Mini))
                        Icon(Ph.X, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }
}

/** Botón − o + de 44 dp visibles (48 táctiles); apagado cuando ya no hay a dónde ir. */
@Composable
private fun BotonPaso(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, habilitado: Boolean, onClick: () -> Unit) {
    IconButton(onClick = onClick, enabled = habilitado, modifier = Modifier.size(Alto.Toque)) {
        Box(
            Modifier
                .size(44.dp)
                .border(1.5.dp, if (habilitado) Marca.Dorado else Marca.Borde, CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icono, contentDescription = descripcion, tint = if (habilitado) Marca.DoradoSuave else Marca.Borde)
        }
    }
}

/* ── Agotado y reventa ── */

@Composable
private fun AvisoAgotado(onEspera: () -> Unit) {
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(FondoTarjeta).padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Text("Agotado", style = Tipo.Cuerpo.negrita(), color = Marca.Tinta)
        Text("Únete a la lista de espera y te avisamos si se libera un boleto.", color = Marca.TintaSuave, style = Tipo.Secundario)
        Spacer(Modifier.height(Esp.Mini))
        BotonPrimario("Lista de espera", onEspera, Modifier.fillMaxWidth())
    }
}

@Composable
private fun TarjetaReventa(onReventa: () -> Unit) {
    Column(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(14.dp))
            .border(BorderStroke(1.dp, MedidasComprador.BordeTarjeta), RoundedCornerShape(14.dp))
            .padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Text("¿Prefieres un boleto de reventa?", color = Marca.Tinta, style = Tipo.Cuerpo.seminegrita())
        Text("Boletos de otros compradores, verificados, con QR nuevo al comprar.", style = Tipo.Secundario, color = Marca.TintaSuave)
        Spacer(Modifier.height(Esp.Mini))
        BotonSecundario("Ver boletos en reventa", onReventa, Modifier.fillMaxWidth())
    }
}

/* ── Barra de compra fija ── */

/** La barra de compra mientras no hay zona elegida: una sola línea y el botón apagado (capataz r3, B-02 y M-04). */
@Composable
private fun BarraElegirZona() {
    Column(Modifier.fillMaxWidth().background(MedidasComprador.FondoBarra)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(MedidasComprador.BordeBarra))
        Box(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S + Esp.Mini)) {
            BotonPrimario("Elige una zona", {}, Modifier.fillMaxWidth(), enabled = false, cargando = false)
        }
    }
}

/**
 * Siempre a la vista: qué se compra, el desglose (se abre con un toque, antes de pagar) y el único botón
 * principal de la pantalla. Con letra grande el resumen y el enlace del desglose se apilan; y el desglose
 * abierto nunca pasa de la cuarta parte de la pantalla (si no cabe, se desplaza por dentro), para no comerse
 * el 58 % del alto con el teléfono horizontal (capataz r2, C-m9).
 */
@Composable
private fun BarraCompra(
    texto: String,
    resumen: String,
    lineas: List<Pair<String, String>>,
    error: String?,
    habilitado: Boolean,
    cargando: Boolean,
    onComprar: () -> Unit,
    /** Renglones que puede ocupar el resumen (con asientos elegidos va más largo y no se corta). */
    lineasResumen: Int = 2,
) {
    var verDesglose by remember { mutableStateOf(false) }
    val grande = letraGrande()
    // Con letra de 1.6 o más la barra solo trae el enlace del desglose y el botón: el resumen pasa al desglose. Así la barra
    // no se come un tercio de la pantalla y el mapa queda a la vista (MAPA-A4-01 y 08).
    val muyGrande = androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.6f
    val altoPantalla = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp
    val topeDesglose = (altoPantalla * 0.25f).dp.coerceAtLeast(96.dp)
    val enlace: @Composable () -> Unit = {
        Text(if (verDesglose) "Ocultar desglose" else "Ver desglose", color = Marca.DoradoSuave, style = Tipo.Secundario.seminegrita())
        Icon(
            if (verDesglose) Ph.CaretDown else Ph.CaretUp,
            contentDescription = null,
            tint = Marca.DoradoSuave,
            modifier = Modifier.size(20.dp),
        )
    }
    Column(Modifier.fillMaxWidth().background(MedidasComprador.FondoBarra)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(MedidasComprador.BordeBarra))
        Column(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.Mini, bottom = Esp.S + Esp.Mini)) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Alto.Toque)
                    .clickable(role = Role.Button, onClickLabel = if (verDesglose) "Ocultar el desglose" else "Ver el desglose", onClick = { verDesglose = !verDesglose }),
                verticalArrangement = Arrangement.Center,
            ) {
                if (grande) {
                    if (!muyGrande) Text(resumen, color = Marca.Tinta, style = Tipo.Secundario, maxLines = maxOf(3, lineasResumen), overflow = TextOverflow.Ellipsis)
                    Row(Modifier.heightIn(min = Alto.Toque), verticalAlignment = Alignment.CenterVertically) { enlace() }
                } else {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(resumen, color = Marca.Tinta, style = Tipo.Secundario, modifier = Modifier.weight(1f), maxLines = lineasResumen, overflow = TextOverflow.Ellipsis)
                        Spacer(Modifier.width(Esp.S))
                        enlace()
                    }
                }
            }
            AnimatedVisibility(verDesglose) {
                Column(
                    Modifier.padding(bottom = Esp.S).heightIn(max = topeDesglose).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(Esp.Mini),
                ) {
                    if (muyGrande) Text(resumen, color = Marca.Tinta, style = Tipo.Secundario)
                    lineas.forEachIndexed { i, (rotulo, valor) ->
                        val ultima = i == lineas.lastIndex && lineas.size > 1
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                            Text(rotulo, color = if (ultima) Marca.Tinta else Marca.TintaSuave, style = if (ultima) Tipo.Secundario.negrita() else Tipo.Secundario, modifier = Modifier.weight(1f))
                            Text(valor, color = Marca.Tinta, style = (if (ultima) Tipo.Secundario.negrita() else Tipo.Secundario).tnum())
                        }
                    }
                }
            }
            fraseSegura(error, "apartar tus lugares")?.let { Text(it, color = Marca.Peligro, style = Tipo.Secundario, modifier = Modifier.padding(bottom = Esp.S)) }
            BotonPrimario(texto, onComprar, Modifier.fillMaxWidth(), enabled = habilitado, cargando = false)
        }
    }
}

fun mensajeHoldError(e: Throwable): String {
    val api = e as? ApiException
    return when (api?.reason) {
        "CODE_REQUIRED" -> "Este evento pide un código de preventa."
        "CODE_INVALID" -> "Ese código de preventa no es válido."
        else -> api?.message ?: e.message ?: "No se pudo apartar."
    }
}

fun HoldResult.resumen(): String =
    if (seatLabels.isNotEmpty()) seatLabels.joinToString(", ")
    else if (holdIds.size == 1) "1 lugar" else "${holdIds.size} lugares"
