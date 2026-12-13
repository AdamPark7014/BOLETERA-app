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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.Remove
import androidx.compose.material.icons.outlined.CalendarMonth
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.LocationOn
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.HoldResult
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.data.eventShareUrl
import mx.boletera.mobile.data.mapsUrl
import mx.boletera.mobile.data.resumenPreciosPorTipo
import mx.boletera.mobile.data.whatsappUrl
import mx.boletera.mobile.ui.comprador.BotonPrimario
import mx.boletera.mobile.ui.comprador.BotonSecundario
import mx.boletera.mobile.ui.comprador.CartelEvento
import mx.boletera.mobile.ui.comprador.Insignia
import mx.boletera.mobile.ui.comprador.MedidasComprador
import mx.boletera.mobile.ui.comprador.NivelZonas
import mx.boletera.mobile.ui.comprador.Segmentado
import mx.boletera.mobile.ui.comprador.Tnum
import mx.boletera.mobile.ui.comprador.ZonaVista
import mx.boletera.mobile.ui.comprador.agruparZonas
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.etiquetaDisponibilidad
import mx.boletera.mobile.ui.comprador.lineasDesglose
import mx.boletera.mobile.ui.comprador.maximoBoletos
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.textoComprar
import mx.boletera.mobile.ui.comprador.tintaDeEvento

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
    onApartar: (offer: OfferCard, qty: Int, accessCode: String, best: Boolean) -> Unit,
    onEspera: (OfferCard) -> Unit,
    onPuntosVenta: () -> Unit = {},
    /** Abre la página del artista (slug). */
    onArtista: (slug: String) -> Unit = {},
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
) {
    val ctx = LocalContext.current
    val niveles = remember(event.offers) { agruparZonas(event.offers) }
    var selected by remember(event.id) {
        mutableStateOf<OfferCard?>(niveles.firstOrNull { !it.agotado }?.zonas?.firstOrNull { !it.oferta.agotada }?.oferta)
    }
    var qty by remember(event.id) { mutableIntStateOf(1) }
    var code by remember { mutableStateOf("") }
    var mejorLugar by remember { mutableStateOf(true) }
    var abiertos by remember(event.id) {
        mutableStateOf(setOf(selected?.let { s -> niveles.firstOrNull { n -> n.zonas.any { it.oferta.id == s.id } }?.nombre }.orEmpty()))
    }
    var busy by remember { mutableStateOf(false) }

    val offer = selected
    val agotado = event.offers.isEmpty() || event.offers.all { it.agotada }
    val tinta = remember(event.id, event.category) { tintaDeEvento(event.category, event.id) }
    val tope = maximoBoletos(offer)
    LaunchedEffect(tope) { if (qty > tope) qty = tope }
    val totalPagar = ((offer?.desglose?.total ?: offer?.allInPrice) ?: 0.0) * qty
    val pideCodigo = error?.contains("código", ignoreCase = true) == true

    val compartir = {
        val cuando = diaYHora(event.startsAt)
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
        )
    }

    val zonas: @Composable ColumnScope.() -> Unit = {
        if (agotado) {
            AvisoAgotado(onEspera = {
                event.offers.firstOrNull()?.let(onEspera) ?: onEspera(OfferCard("", "General", null, 0.0, 0.0, 0, false))
            })
        } else {
            SeccionZonas(
                niveles = niveles,
                seleccionada = offer,
                abiertos = abiertos,
                edadEvento = event.eventMinAge ?: 0,
                onAbrir = { n -> abiertos = if (n in abiertos) abiertos - n else abiertos + n },
                onElegir = { o ->
                    selected = o
                    niveles.firstOrNull { n -> n.zonas.any { it.oferta.id == o.id } }?.let { abiertos = abiertos + it.nombre }
                },
            )
            Spacer(Modifier.height(20.dp))
            SeccionBoletos(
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
        // La reventa es la segunda opción, no compite con el botón de compra: tarjeta con contorno.
        if (event.allowResale) {
            Spacer(Modifier.height(20.dp))
            TarjetaReventa(onReventa)
        }
        Spacer(Modifier.height(16.dp))
    }

    val barra: @Composable () -> Unit = {
        if (!agotado && offer != null) {
            BarraCompra(
                texto = if (cargando) "Apartando…" else textoComprar(qty, totalPagar),
                resumen = "${FormatoEquipo.boletos(qty)} · ${resumenZona(niveles, offer)}",
                lineas = lineasDesglose(offer, qty),
                error = error,
                habilitado = !cargando && !busy,
                cargando = cargando,
                onComprar = {
                    if (busy || cargando) return@BarraCompra
                    busy = true
                    onApartar(offer, qty, code, mejorLugar)
                    busy = false
                },
            )
        }
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(Marca.Fondo)) {
        val horizontal = maxWidth > maxHeight && maxWidth >= 560.dp
        if (horizontal) {
            Row(Modifier.fillMaxSize()) {
                Column(Modifier.weight(0.46f).fillMaxHeight().verticalScroll(rememberScrollState())) {
                    FichaCartel(event, tinta, 220.dp, guardado, onVolver, onGuardar, compartir)
                    Column(Modifier.padding(horizontal = MedidasComprador.MargenH, vertical = 12.dp), content = informacion)
                }
                Column(Modifier.weight(0.54f).fillMaxHeight()) {
                    Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = MedidasComprador.MargenH, vertical = 16.dp), content = zonas)
                    barra()
                }
            }
        } else {
            Column(Modifier.fillMaxSize()) {
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
                    FichaCartel(event, tinta, 260.dp, guardado, onVolver, onGuardar, compartir)
                    Column(Modifier.padding(horizontal = MedidasComprador.MargenH).padding(top = 16.dp, bottom = 8.dp), content = informacion)
                    Column(Modifier.padding(horizontal = MedidasComprador.MargenH), content = zonas)
                }
                barra()
            }
        }
    }
}

private val FondoTarjeta = MedidasComprador.FondoTarjeta

/* ── Cartel con las tres acciones: volver, compartir y guardar ── */

@Composable
private fun FichaCartel(
    event: CatalogEvent,
    tinta: Pair<Color, Color>,
    alto: Dp,
    guardado: Boolean,
    onVolver: () -> Unit,
    onGuardar: () -> Unit,
    onCompartir: () -> Unit,
) {
    Box(Modifier.fillMaxWidth().height(alto)) {
        CartelEvento(event.image, tinta, Modifier.matchParentSize(), anchoPx = 1000)
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(
                    listOf(Color.Black.copy(alpha = 0.5f), Color.Transparent, Color.Black.copy(alpha = 0.92f)),
                ),
            ),
        )
        BotonCartel(Icons.AutoMirrored.Outlined.ArrowBack, "Volver", onVolver, Modifier.align(Alignment.TopStart).padding(8.dp))
        Row(Modifier.align(Alignment.TopEnd).padding(8.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            BotonCartel(Icons.Outlined.Share, "Compartir", onCompartir)
            BotonCartel(
                if (guardado) Icons.Filled.Favorite else Icons.Outlined.FavoriteBorder,
                if (guardado) "Quitar de guardados" else "Guardar el evento",
                onGuardar,
                tinta = if (guardado) Marca.DoradoSuave else Marca.Tinta,
            )
        }
        Text(
            event.title,
            modifier = Modifier.align(Alignment.BottomStart).padding(20.dp).semantics { heading() },
            fontFamily = Fuentes.Titulos,
            fontSize = 30.sp,
            lineHeight = 32.sp,
            fontWeight = FontWeight.Bold,
            color = Marca.Tinta,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** Botón redondo sobre el cartel: 48 dp táctiles, 44 dp visibles con velo oscuro. */
@Composable
private fun BotonCartel(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    descripcion: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    tinta: Color = Marca.Tinta,
) {
    IconButton(onClick = onClick, modifier = modifier.size(48.dp)) {
        Box(Modifier.size(44.dp).background(Color.Black.copy(alpha = 0.55f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(icono, contentDescription = descripcion, tint = tinta)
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
) {
    val ctx = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        val cuando = diaYHora(event.startsAt)
        if (cuando.isNotEmpty()) {
            FilaInfo(
                icono = Icons.Outlined.CalendarMonth,
                titulo = cuando,
                detalle = null,
                accion = "Añadir al calendario",
                onAccion = { agregarAlCalendario(ctx, event) },
            )
        }
        if (event.venueName != null || event.city != null) {
            FilaInfo(
                icono = Icons.Outlined.LocationOn,
                titulo = event.venueName ?: event.city.orEmpty(),
                detalle = listOfNotNull(event.venueAddress, event.city.takeIf { event.venueName != null })
                    .distinct().joinToString(", ").takeIf { it.isNotBlank() },
                accion = "Cómo llegar",
                onAccion = { comoLlegar(ctx, event) },
            )
        }
        // «Con: Artista A, Artista B»: cada nombre abre su página.
        if (event.artists.isNotEmpty()) {
            FlowRow(verticalArrangement = Arrangement.Center, horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Con:", color = Marca.TintaSuave, fontSize = 14.sp, modifier = Modifier.align(Alignment.CenterVertically))
                event.artists.forEachIndexed { i, a ->
                    TextButton(onClick = { onArtista(a.slug) }, modifier = Modifier.heightIn(min = 48.dp)) {
                        Text(
                            if (i < event.artists.lastIndex) "${a.name}," else a.name,
                            color = Marca.DoradoSuave,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }
        }
        event.ageSummary?.let { Text(it, color = Marca.TintaSuave, fontSize = 13.sp, modifier = Modifier.padding(vertical = 4.dp)) }
        event.boxOfficeHours?.let { horas ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Taquilla: $horas", color = Marca.TintaSuave, fontSize = 13.sp, modifier = Modifier.weight(1f, fill = false))
                // Puntos de venta: se enseña solo si existen. Al volver a haber puntos, hayPuntosVenta = true lo regresa.
                if (hayPuntosVenta) TextButton(onClick = onPuntosVenta) { Text("Puntos de venta", color = Marca.DoradoSuave) }
            }
        }
        event.supportWhatsapp?.let { wa ->
            TextButton(
                onClick = {
                    val c = event.startsAt?.take(16)?.replace('T', ' ')
                    abrirEnlace(ctx, whatsappUrl(wa, event.title, c))
                },
                modifier = Modifier.heightIn(min = 48.dp),
                contentPadding = PaddingValues(horizontal = 0.dp),
            ) { Text("Dudas por WhatsApp", color = Marca.DoradoSuave) }
        }
    }
}

@Composable
private fun FilaInfo(
    icono: androidx.compose.ui.graphics.vector.ImageVector,
    titulo: String,
    detalle: String?,
    accion: String,
    onAccion: () -> Unit,
) {
    Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icono, contentDescription = null, tint = Marca.DoradoSuave, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(titulo, color = Marca.Tinta, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, style = Tnum, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (detalle != null) Text(detalle, color = Marca.TintaSuave, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        TextButton(onClick = onAccion, modifier = Modifier.heightIn(min = 48.dp)) {
            Text(accion, color = Marca.DoradoSuave, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

private fun agregarAlCalendario(ctx: Context, event: CatalogEvent) {
    val inicio = FormatoEquipo.parseInstante(event.startsAt) ?: return
    val intent = Intent(Intent.ACTION_INSERT).apply {
        data = CalendarContract.Events.CONTENT_URI
        putExtra(CalendarContract.Events.TITLE, event.title)
        putExtra(CalendarContract.Events.EVENT_LOCATION, listOfNotNull(event.venueName, event.venueAddress, event.city).joinToString(", "))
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

@Composable
private fun SeccionZonas(
    niveles: List<NivelZonas>,
    seleccionada: OfferCard?,
    abiertos: Set<String>,
    edadEvento: Int,
    onAbrir: (String) -> Unit,
    onElegir: (OfferCard) -> Unit,
) {
    Text(
        "Elige tu zona",
        modifier = Modifier.semantics { heading() },
        color = Marca.Tinta,
        fontFamily = Fuentes.Titulos,
        fontSize = 20.sp,
        fontWeight = FontWeight.Bold,
    )
    Text("Los precios ya incluyen cargos e impuestos.", color = Marca.TintaSuave, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp, bottom = 12.dp))
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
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
                            Column(Modifier.padding(start = 8.dp, end = 8.dp, bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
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

@Composable
private fun EncabezadoNivel(nivel: NivelZonas, abierto: Boolean, elegida: ZonaVista?, onClick: () -> Unit) {
    val resumen = when {
        nivel.agotado -> "Agotado"
        elegida != null -> "Elegiste: ${elegida.rotulo}"
        nivel.desde == nivel.hasta -> "${nivel.zonas.count { !it.oferta.agotada }} zonas · ${precio(nivel.desde)}"
        else -> "${nivel.zonas.count { !it.oferta.agotada }} zonas · desde ${precio(nivel.desde)}"
    }
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .clickable(role = Role.Button, onClickLabel = if (abierto) "Cerrar ${nivel.nombre}" else "Ver zonas de ${nivel.nombre}", onClick = onClick)
            .padding(horizontal = 16.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(nivel.nombre, color = Marca.Tinta, fontSize = 16.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(
                resumen,
                color = if (elegida != null) Marca.DoradoSuave else if (nivel.agotado) Marca.Aviso else Marca.TintaSuave,
                fontSize = 13.sp,
                style = Tnum,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Icon(
            if (abierto) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
            contentDescription = null,
            tint = Marca.DoradoSuave,
        )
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
            .heightIn(min = 56.dp)
            .clip(forma)
            .background(if (elegida) Marca.Dorado.copy(alpha = 0.14f) else if (mostrarNivel) FondoTarjeta else Color(0xFF1A1A1A))
            .border(if (elegida) 2.dp else 1.dp, if (elegida) Marca.Dorado else if (mostrarNivel) MedidasComprador.BordeTarjeta else Color.Transparent, forma)
            .selectable(selected = elegida, enabled = !agotada, role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(24.dp), contentAlignment = Alignment.Center) {
            if (elegida) {
                Box(Modifier.size(24.dp).background(Marca.Dorado, CircleShape), contentAlignment = Alignment.Center) {
                    Icon(Icons.Filled.Check, contentDescription = "Elegida", tint = Marca.Negro, modifier = Modifier.size(16.dp))
                }
            } else {
                Box(Modifier.size(22.dp).border(1.5.dp, if (agotada) Marca.Borde else MedidasComprador.BordeChip, CircleShape))
            }
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Text(
                if (mostrarNivel) z.nivel else z.rotulo,
                color = if (agotada) Marca.TintaSuave else Marca.Tinta,
                fontWeight = FontWeight.SemiBold,
                fontSize = 15.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            val extra = buildList {
                if (z.visibilidadLimitada) add("Visibilidad limitada")
                if (o.minAge != null && o.minAge > edadEvento) add("Mayores de ${o.minAge} años")
            }
            if (extra.isNotEmpty()) Text(extra.joinToString(" · "), fontSize = 12.sp, color = Marca.Aviso)
            if (!agotada && o.buyerTypePrices.isNotEmpty()) {
                Text(resumenPreciosPorTipo(o.buyerTypePrices) { precio(it) }, fontSize = 12.sp, color = Marca.DoradoSuave, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        Spacer(Modifier.width(8.dp))
        Column(horizontalAlignment = Alignment.End) {
            Text(
                precio(o.allInPrice),
                style = Tnum,
                color = if (agotada) Marca.TintaSuave else Marca.DoradoSuave,
                fontWeight = FontWeight.Bold,
                fontSize = 16.sp,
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
) {
    var verCodigo by remember { mutableStateOf(false) }
    Text(
        "Tus boletos",
        modifier = Modifier.semantics { heading() },
        color = Marca.Tinta,
        fontFamily = Fuentes.Titulos,
        fontSize = 20.sp,
        fontWeight = FontWeight.Bold,
    )
    Row(Modifier.fillMaxWidth().padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Cantidad", color = Marca.Tinta, fontSize = 15.sp)
            Text(
                if (cantidad >= tope) "Máximo $tope por compra" else "Hasta $tope por compra",
                color = Marca.TintaSuave,
                fontSize = 12.sp,
            )
        }
        BotonPaso(Icons.Filled.Remove, "Quitar un boleto", habilitado = cantidad > 1) { onCantidad(cantidad - 1) }
        Text(
            "$cantidad",
            modifier = Modifier.width(48.dp).semantics { contentDescription = "${FormatoEquipo.boletos(cantidad)}" },
            color = Marca.Tinta,
            fontWeight = FontWeight.Bold,
            fontSize = 20.sp,
            style = Tnum,
            textAlign = androidx.compose.ui.text.style.TextAlign.Center,
        )
        BotonPaso(Icons.Filled.Add, "Agregar un boleto", habilitado = cantidad < tope) { onCantidad(cantidad + 1) }
    }
    if (oferta != null && oferta.buyerTypePrices.isNotEmpty()) {
        Text(
            "Hay precio con descuento para algunos boletos. Eliges cuántos al pagar.",
            fontSize = 12.sp,
            color = Marca.TintaSuave,
            modifier = Modifier.padding(top = 6.dp),
        )
    }
    Spacer(Modifier.height(16.dp))
    Text("¿Dónde te sientas?", color = Marca.Tinta, fontSize = 15.sp, modifier = Modifier.padding(bottom = 8.dp))
    Segmentado(listOf("Mejor lugar", "Lugar libre en la zona"), if (mejorLugar) 0 else 1, { onModo(it == 0) })
    Text(
        if (mejorLugar) "Te damos los mejores asientos que queden en la zona." else "Entras a la zona y te sientas donde haya lugar.",
        color = Marca.TintaSuave,
        fontSize = 12.sp,
        modifier = Modifier.padding(top = 6.dp),
    )
    Spacer(Modifier.height(8.dp))
    if (verCodigo || codigo.isNotBlank() || pideCodigo) {
        OutlinedTextField(
            value = codigo,
            onValueChange = onCodigo,
            label = { Text("Código de preventa") },
            singleLine = true,
            shape = RoundedCornerShape(MedidasComprador.RadioBoton),
            modifier = Modifier.fillMaxWidth().heightIn(min = MedidasComprador.AltoCampo),
            colors = btFieldColors(),
        )
    } else {
        TextButton(onClick = { verCodigo = true }, modifier = Modifier.heightIn(min = 48.dp), contentPadding = PaddingValues(horizontal = 0.dp)) {
            Text("¿Tienes un código de preventa?", color = Marca.DoradoSuave)
        }
    }
}

/** Botón − o + de 44 dp visibles (48 táctiles); apagado cuando ya no hay a dónde ir. */
@Composable
private fun BotonPaso(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, habilitado: Boolean, onClick: () -> Unit) {
    IconButton(onClick = onClick, enabled = habilitado, modifier = Modifier.size(48.dp)) {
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
        Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(FondoTarjeta).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("Agotado", fontWeight = FontWeight.Bold, color = Marca.Tinta, fontSize = 17.sp)
        Text("Únete a la lista de espera y te avisamos si se libera un boleto.", color = Marca.TintaSuave, fontSize = 14.sp)
        Spacer(Modifier.height(4.dp))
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
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text("¿Prefieres un boleto de reventa?", color = Marca.Tinta, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Text("Boletos de otros compradores, verificados, con QR nuevo al comprar.", fontSize = 13.sp, color = Marca.TintaSuave)
        Spacer(Modifier.height(4.dp))
        BotonSecundario("Ver boletos en reventa", onReventa, Modifier.fillMaxWidth())
    }
}

/* ── Barra de compra fija ── */

/**
 * Siempre a la vista: qué se compra, el desglose (se abre con un toque, antes de pagar) y el único botón
 * principal de la pantalla.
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
) {
    var verDesglose by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth().background(MedidasComprador.FondoBarra)) {
        Box(Modifier.fillMaxWidth().height(1.dp).background(MedidasComprador.BordeBarra))
        Column(Modifier.padding(horizontal = MedidasComprador.MargenH).padding(top = 4.dp, bottom = 12.dp)) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 48.dp)
                    .clickable(role = Role.Button, onClickLabel = if (verDesglose) "Ocultar el desglose" else "Ver el desglose", onClick = { verDesglose = !verDesglose }),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(resumen, color = Marca.Tinta, fontSize = 14.sp, modifier = Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(if (verDesglose) "Ocultar desglose" else "Ver desglose", color = Marca.DoradoSuave, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                Icon(
                    if (verDesglose) Icons.Filled.KeyboardArrowDown else Icons.Filled.KeyboardArrowUp,
                    contentDescription = null,
                    tint = Marca.DoradoSuave,
                    modifier = Modifier.size(20.dp),
                )
            }
            AnimatedVisibility(verDesglose) {
                Column(Modifier.padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    lineas.forEachIndexed { i, (rotulo, valor) ->
                        val ultima = i == lineas.lastIndex && lineas.size > 1
                        Row(Modifier.fillMaxWidth()) {
                            Text(rotulo, color = if (ultima) Marca.Tinta else Marca.TintaSuave, fontSize = 13.sp, fontWeight = if (ultima) FontWeight.Bold else FontWeight.Normal, modifier = Modifier.weight(1f))
                            Text(valor, color = Marca.Tinta, fontSize = 13.sp, fontWeight = if (ultima) FontWeight.Bold else FontWeight.Normal, style = Tnum)
                        }
                    }
                }
            }
            error?.let { Text(it, color = Marca.Peligro, fontSize = 13.sp, modifier = Modifier.padding(bottom = 6.dp)) }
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
    else "${holdIds.size} lugar(es)"
