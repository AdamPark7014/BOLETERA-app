package mx.boletera.mobile.ui

import mx.boletera.mobile.ui.v4.V4Segmentado
import androidx.annotation.DrawableRes
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4BotonIcono
import mx.boletera.mobile.ui.v4.V4Campo
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4EventoLogica
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Renglones
import mx.boletera.mobile.ui.v4.equilibrada
import mx.boletera.mobile.ui.v4.V4Tema
import mx.boletera.mobile.ui.v4.v4Sombra
import androidx.activity.compose.BackHandler
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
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
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.fraseSegura
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.diaLargo
import mx.boletera.mobile.ui.comprador.horaDe
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comprador.textoComprar
import mx.boletera.mobile.ui.comprador.textoDisponibles
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.EnfoqueMapa
import mx.boletera.mobile.ui.mapa.MapaUi
import mx.boletera.mobile.ui.mapa.MapaZonas
import mx.boletera.mobile.ui.mapa.ZonaMapa
import mx.boletera.mobile.ui.mapa.resumenDeAsientos

/** Las tres alturas de la hoja del mapa (SISTEMA-V2 §5.3): reposo, media (zona elegida) y alta (todas las zonas). */
internal enum class AlturaHoja { Reposo, Media, Alta }

/** Todo lo que la hoja necesita de la zona elegida; calculado una vez por quien la llama. */
internal class ZonaElegidaHoja(
    val oferta: OfferCard,
    /** «Oro · Sección 121». */
    val nombre: String,
    val color: Color?,
    val tieneAsientos: Boolean,
    val cantidad: Int,
    val tope: Int,
    val total: Double,
    val asientos: List<AsientoElegido>,
)

/**
 * El mapa a pantalla completa (SISTEMA-V2 §5.3). Arriba, el botón de volver en cristal y el evento; en medio, el mapa a
 * sangre con píldoras de precio; abajo, la hoja con UN solo botón dorado. Toda la lógica (zona elegida, cantidad, asientos,
 * compra) es de la ficha; esto solo la pinta.
 */
@Composable
internal fun PantallaMapa(
    event: CatalogEvent,
    mapaUi: MapaUi,
    zonas: MapaZonas?,
    elegida: ZonaElegidaHoja?,
    enfoque: EnfoqueMapa?,
    maxAsientos: Int,
    asientosElegidos: List<AsientoElegido>,
    onElegirZona: (ZonaMapa) -> Unit,
    onAsientos: (List<AsientoElegido>, ZonaMapa) -> Unit,
    onNecesitaAsientos: () -> Unit,
    onReintentarAsientos: () -> Unit,
    /** Plano 2D o recinto 3D; solo cambia algo si el evento trae mapa (ver `hayVista3D`). */
    en3D: Boolean,
    onEn3D: (Boolean) -> Unit,
    /** El estado vivo de cada asiento para la escena 3D (texto crudo; null si no se pudo leer). */
    onEstados3D: suspend () -> String?,
    onCantidad: (Int) -> Unit,
    onQuitarAsientos: () -> Unit,
    onCerrarZona: () -> Unit,
    onVolver: () -> Unit,
    onVerAsientos: () -> Unit,
    onComprar: (mejorLugar: Boolean) -> Unit,
    cargando: Boolean,
    error: String?,
    codigo: String,
    onCodigo: (String) -> Unit,
    pideCodigo: Boolean,
    /** «6 zonas · de $320 a $2,180». */
    resumenZonas: String,
    /** La lista completa de zonas, para la hoja alta. */
    listaDeZonas: @Composable (alElegir: () -> Unit) -> Unit,
    /** Al abrir el 3D, entrar directo a «Desde tu asiento» con este asiento (el atajo de Elegir lugares v4). */
    verAsientoAlAbrir: String? = null,
    alVerAsientoAbierto: () -> Unit = {},
) = V4Tema(columna = false) {
    val c = LocalV4.current
    var altura by rememberSaveable { mutableStateOf(AlturaHoja.Reposo) }
    // Elegir una zona sube la hoja a media; quitarla la baja a reposo. «Alta» solo la abre la persona.
    val destino = when {
        altura == AlturaHoja.Alta -> AlturaHoja.Alta
        elegida != null -> AlturaHoja.Media
        else -> AlturaHoja.Reposo
    }
    BackHandler { if (altura == AlturaHoja.Alta) altura = AlturaHoja.Reposo else onVolver() }

    // Teléfono acostado (o pantalla ancha y baja): el mapa ocupa casi todo y la hoja pasa a un panel a la derecha. Con la barra de
    // arriba y la hoja de abajo, el mapa se quedaba en una tira de ~200 dp inservible (SISTEMA-V2 §5.3, horizontal).
    val pantalla = LocalConfiguration.current
    // La tableta horizontal también: con la hoja abajo, el recinto en 3D quedaba en una franja de 60 dp.
    val acostado = pantalla.screenWidthDp > pantalla.screenHeightDp && (pantalla.screenHeightDp < 480 || pantalla.screenWidthDp >= 840)
    val con3D = hayVista3D(mapaUi, zonas)
    if (acostado) {
        Row(Modifier.fillMaxSize().background(c.bg)) {
            // El mapa empieza bajo la barra de estado: la hora y los íconos quedan sobre el fondo de la pantalla (legibles en Noche
            // y en Marfil) y no sobre el lienzo oscuro del mapa.
            Box(Modifier.weight(1f).fillMaxHeight().statusBarsPadding()) {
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
                    en3D = en3D,
                    onEn3D = onEn3D,
                    onEstados3D = onEstados3D,
                    modifier = Modifier.fillMaxSize(),
                    aSangre = true,
                    // Con 3D, el segmentado «Plano · 3D» ocupa la esquina de arriba a la izquierda y «Volver» pasa a la derecha;
                    // los botones de zoom bajan debajo de «Volver» (botón + márgenes).
                    controlesArriba = if (con3D) Esp.M else 0.dp,
                    acostado = con3D,
                    pausado = destino == AlturaHoja.Alta,
                    // En 3D el botón de volver vive en el riel de controles (fuera del recinto); en el plano flota abajo.
                    botonVolver = if (con3D && en3D) ({ BotonVolverMapa(onVolver) }) else null,
                    verAsientoAlAbrir = verAsientoAlAbrir,
                    alVerAsientoAbierto = alVerAsientoAbierto,
                )
                if (con3D && !en3D) {
                    // Volver, a la derecha, en cristal: sobre el plano no tapa zonas (el segmentado y los botones de zoom van a la izquierda).
                    Box(Modifier.align(Alignment.TopEnd).padding(Esp.S)) { BotonVolverMapa(onVolver) }
                } else if (!con3D) {
                // Volver y el nombre del evento flotan en cristal sobre el mapa: no le quitan alto.
                Row(
                    Modifier.align(Alignment.TopStart).padding(Esp.S),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    BotonVolverMapa(onVolver)
                    Text(
                        event.title,
                        color = c.tx,
                        style = V4Letra.Strong,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier
                            .widthIn(max = 280.dp)
                            .clip(RoundedCornerShape(BtRadio.Pill))
                            .background(c.card)
                            .border(1.dp, c.line, RoundedCornerShape(BtRadio.Pill))
                            .padding(horizontal = Esp.M, vertical = Esp.S)
                            .semantics { heading() },
                    )
                }
                }
            }
            HojaMapa(
                altura = destino,
                onAltura = { altura = it },
                elegida = elegida,
                resumenZonas = resumenZonas,
                onCantidad = onCantidad,
                onQuitarAsientos = onQuitarAsientos,
                onCerrarZona = { altura = AlturaHoja.Reposo; onCerrarZona() },
                // «Elegir asientos» lleva al plano, acercado a los asientos de la zona (en 3D se eligen tocándolos).
                onVerAsientos = { if (en3D) onEn3D(false); onVerAsientos() },
                onComprar = onComprar,
                cargando = cargando,
                error = error,
                codigo = codigo,
                onCodigo = onCodigo,
                pideCodigo = pideCodigo,
                listaDeZonas = listaDeZonas,
                lateral = true,
            )
        }
        return@V4Tema
    }

    // «Desde tu asiento» trae su propia cabecera: la de «Elegir lugares» se quita para no ver dos encabezados seguidos.
    var mirandoDesdeAsiento by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(c.bg)) {
        if (mirandoDesdeAsiento) {
            Spacer(Modifier.statusBarsPadding())
        } else Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = 12.dp, vertical = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                if (con3D) V4Segmentado(
                    opciones = listOf("Plano", "3D"),
                    indice = if (en3D) 1 else 0,
                    onElegir = { onEn3D(it == 1) },
                    modifier = Modifier.widthIn(max = 260.dp).fillMaxWidth(),
                )
            }
            Spacer(Modifier.size(44.dp))
        }
        // La misma cabecera que el Plano (`V4ElegirLugares`): al cambiar de vista solo cambia el recinto, nada brinca.
        if (!mirandoDesdeAsiento) Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = 10.dp)) {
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
                V4EventoLogica.hora24(event.startsAt, event.timezone).takeIf { it.isNotEmpty() && !letraGrande() },
            ).joinToString(" · ")
            if (sub.isNotEmpty()) {
                Text(sub, color = c.tx3, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
            }
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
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
                en3D = en3D,
                onEn3D = onEn3D,
                onEstados3D = onEstados3D,
                modifier = Modifier.fillMaxSize(),
                aSangre = true,
                pausado = destino == AlturaHoja.Alta,
                verAsientoAlAbrir = verAsientoAlAbrir,
                alVerAsientoAbierto = alVerAsientoAbierto,
                alMirarDesdeAsiento = { mirandoDesdeAsiento = it },
                conSegmentado = false,
            )
            if (destino == AlturaHoja.Alta) {
                // La hoja alta cubre el mapa: un velo para que se note que está detrás y un toque lo baja.
                Box(
                    Modifier.fillMaxSize().background(c.bg.copy(alpha = 0.72f))
                        .clickable(role = Role.Button, onClickLabel = "Cerrar la lista de zonas") { altura = AlturaHoja.Reposo },
                )
            }
        }

        HojaMapa(
            altura = destino,
            onAltura = { altura = it },
            elegida = elegida,
            resumenZonas = resumenZonas,
            onCantidad = onCantidad,
            onQuitarAsientos = onQuitarAsientos,
            onCerrarZona = { altura = AlturaHoja.Reposo; onCerrarZona() },
            onVerAsientos = { if (en3D) onEn3D(false); onVerAsientos() },
            onComprar = onComprar,
            cargando = cargando,
            error = error,
            codigo = codigo,
            onCodigo = onCodigo,
            pideCodigo = pideCodigo,
            listaDeZonas = listaDeZonas,
        )
    }
}

/** El botón de volver, de 48 dp de zona táctil. */
@Composable
private fun BotonVolverMapa(onVolver: () -> Unit) {
    V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
}

/** La hoja inferior: radio 28, asa de 36×4 (se arrastra o se toca para cambiar de altura), zona de gestos de 48 dp. */
@Composable
private fun HojaMapa(
    altura: AlturaHoja,
    onAltura: (AlturaHoja) -> Unit,
    elegida: ZonaElegidaHoja?,
    resumenZonas: String,
    onCantidad: (Int) -> Unit,
    onQuitarAsientos: () -> Unit,
    onCerrarZona: () -> Unit,
    onVerAsientos: () -> Unit,
    onComprar: (Boolean) -> Unit,
    cargando: Boolean,
    error: String?,
    codigo: String,
    onCodigo: (String) -> Unit,
    pideCodigo: Boolean,
    listaDeZonas: @Composable (alElegir: () -> Unit) -> Unit,
    /** Teléfono acostado: panel a la derecha, a todo el alto y sin asa (la lista de zonas se abre dentro del mismo panel). */
    lateral: Boolean = false,
) {
    val c = LocalV4.current
    val forma = if (lateral) RoundedCornerShape(topStart = V4Dim.R2xl, bottomStart = V4Dim.R2xl) else RoundedCornerShape(topStart = V4Dim.R2xl, topEnd = V4Dim.R2xl)
    val altoPantalla = LocalConfiguration.current.screenHeightDp.dp
    val grande = letraGrande()
    val subir = { onAltura(if (altura == AlturaHoja.Reposo || altura == AlturaHoja.Media) AlturaHoja.Alta else altura) }
    val bajar = { onAltura(if (altura == AlturaHoja.Alta) AlturaHoja.Reposo else altura) }
    Column(
        Modifier
            .then(if (lateral) Modifier.width(340.dp).fillMaxHeight() else Modifier.fillMaxWidth())
            // Con letra grande la hoja no pasa de la mitad: el mapa se sigue viendo y el botón dorado queda fijo abajo.
            .then(
                when {
                    lateral -> Modifier
                    altura == AlturaHoja.Alta -> Modifier.heightIn(max = altoPantalla * 0.9f)
                    grande -> Modifier.heightIn(max = altoPantalla * 0.6f)
                    else -> Modifier
                },
            )
            .v4Sombra(3, forma)
            .clip(forma)
            .background(c.card)
            .then(if (c.oscuro) Modifier.border(1.dp, c.line2, forma) else Modifier)
            .then(if (lateral) Modifier.statusBarsPadding().padding(top = Esp.S) else Modifier.animateContentSize()),
    ) {
        // El asa: 36×4 visible, 48 dp de zona táctil. Arrastrar arriba abre la lista; abajo, la cierra. Un toque alterna.
        // En el panel lateral no hay asa: «Ver todas las zonas» abre la lista dentro del panel.
        if (!lateral) Box(
            Modifier
                .fillMaxWidth()
                .height(Alto.Toque - 8.dp)
                .pointerInput(altura) {
                    var acumulado = 0f
                    detectVerticalDragGestures(
                        onDragStart = { acumulado = 0f },
                        onVerticalDrag = { _, dy -> acumulado += dy },
                        onDragEnd = { if (acumulado < -40f) subir() else if (acumulado > 40f) bajar() },
                    )
                }
                .clickable(
                    role = Role.Button,
                    onClickLabel = if (altura == AlturaHoja.Alta) "Ver menos" else "Ver todas las zonas",
                ) { if (altura == AlturaHoja.Alta) bajar() else subir() },
            contentAlignment = Alignment.Center,
        ) {
            Box(Modifier.size(width = 56.dp, height = 4.dp).clip(CircleShape).background(c.line2))
        }

        when {
            altura == AlturaHoja.Alta -> Column(
                Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())
                    .padding(horizontal = Adaptable.Margen).padding(bottom = Esp.L).navigationBarsPadding(),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Zonas", color = c.tx, style = V4Letra.Section, modifier = Modifier.weight(1f).semantics { heading() })
                    IconoCerrar("Cerrar la lista de zonas") { bajar() }
                }
                listaDeZonas { bajar() }
            }
            elegida == null -> HojaReposo(resumenZonas, onVerZonas = subir, lateral = lateral, modifier = if (lateral) Modifier.weight(1f) else Modifier)
            else -> HojaMedia(
                modifier = if (lateral) Modifier.weight(1f) else Modifier,
                z = elegida,
                grande = grande,
                onCantidad = onCantidad,
                onQuitarAsientos = onQuitarAsientos,
                onCerrar = onCerrarZona,
                onVerAsientos = onVerAsientos,
                onComprar = onComprar,
                cargando = cargando,
                error = error,
                codigo = codigo,
                onCodigo = onCodigo,
                pideCodigo = pideCodigo,
            )
        }
    }
}

@Composable
private fun IconoCerrar(descripcion: String, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier.size(Alto.Toque).clip(CircleShape).clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { V4Icono(V4Gl.X, c.tx2, tam = 18.dp, descripcion = descripcion) }
}

/** Sin zona elegida: dice qué hacer y cuánto cuestan las zonas (≈ 132 dp). */
@Composable
private fun HojaReposo(resumenZonas: String, onVerZonas: () -> Unit, modifier: Modifier = Modifier, lateral: Boolean = false) {
    val c = LocalV4.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen).padding(bottom = Esp.M).navigationBarsPadding(),
        verticalArrangement = if (lateral) Arrangement.spacedBy(Esp.Mini, Alignment.CenterVertically) else Arrangement.spacedBy(Esp.Mini),
    ) {
        Text("Elige tu lugar en el mapa", color = c.tx, style = V4Letra.Section.equilibrada(), modifier = Modifier.semantics { heading() })
        if (resumenZonas.isNotEmpty()) V4Renglones(resumenZonas, color = c.tx2, style = V4Letra.Body)
        Row(
            Modifier
                .heightIn(min = Alto.Toque)
                .clip(RoundedCornerShape(BtRadio.Pill))
                .clickable(role = Role.Button, onClickLabel = "Ver todas las zonas", onClick = onVerZonas)
                .padding(end = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Ver todas las zonas", color = c.goldText, style = V4Letra.Strong)
            V4Icono(V4Gl.CaretUp, c.goldText, tam = 18.dp)
        }
    }
}

/** Con zona elegida: dónde, cuánto, cuántos y el único botón dorado. */
@Composable
private fun HojaMedia(
    modifier: Modifier = Modifier,
    z: ZonaElegidaHoja,
    grande: Boolean,
    onCantidad: (Int) -> Unit,
    onQuitarAsientos: () -> Unit,
    onCerrar: () -> Unit,
    onVerAsientos: () -> Unit,
    onComprar: (Boolean) -> Unit,
    cargando: Boolean,
    error: String?,
    codigo: String,
    onCodigo: (String) -> Unit,
    pideCodigo: Boolean,
) {
    val c = LocalV4.current
    val porAsiento = z.asientos.isNotEmpty()
    val cantidad = if (porAsiento) z.asientos.size else z.cantidad
    val eligeAsientos = z.tieneAsientos && !porAsiento
    // Sin asientos que elegir y con letra normal, el contador y el botón dorado van en UNA fila: la hoja baja ~90 dp y el recinto
    // (plano o 3D) se ve más grande.
    val compacto = !grande && !eligeAsientos && !porAsiento
    Column(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Adaptable.Margen)
            .padding(bottom = Esp.M)
            .navigationBarsPadding(),
    ) {
      // La información se desplaza si no cabe (letra grande); el botón dorado de abajo no se mueve nunca.
      Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (z.color != null) {
                Box(Modifier.size(14.dp).clip(RoundedCornerShape(4.dp)).background(z.color))
                Spacer(Modifier.width(Esp.S))
            }
            Text(
                z.nombre,
                color = c.tx,
                style = V4Letra.Section,
                maxLines = if (grande) 3 else 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            IconoCerrar("Quitar la zona elegida", onCerrar)
        }
        Text(
            precio(z.total / cantidad.coerceAtLeast(1)) + " c/u",
            color = c.tx,
            style = V4Letra.FigL,
        )
        val resto = listOfNotNull(textoDisponibles(z.oferta), "incluye cargos e impuestos".takeUnless { grande }).joinToString(" · ")
        Text(resto, color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(top = 2.dp))

        Spacer(Modifier.height(Esp.S + Esp.Mini))
        if (porAsiento) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    resumenDeAsientos(z.asientos),
                    color = c.tx,
                    style = V4Letra.Body,
                    maxLines = 3,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Row(
                    Modifier
                        .heightIn(min = Alto.Toque)
                        .clip(RoundedCornerShape(BtRadio.Pill))
                        .clickable(role = Role.Button, onClickLabel = "Quitar los asientos elegidos", onClick = onQuitarAsientos)
                        .padding(horizontal = Esp.S),
                    verticalAlignment = Alignment.CenterVertically,
                ) { Text("Quitar", color = c.goldText, style = V4Letra.Strong) }
            }
        } else if (compacto) {
            Text(
                if (cantidad >= z.tope) "Máximo ${z.tope} por compra" else "Hasta ${z.tope} por compra",
                color = c.tx2,
                style = V4Letra.Meta,
            )
        } else {
            Stepper(cantidad = z.cantidad, tope = z.tope, onCantidad = onCantidad)
        }

        if (pideCodigo || codigo.isNotBlank()) {
            Spacer(Modifier.height(Esp.S))
            V4Campo(codigo, onCodigo, "Código de preventa")
        }
        fraseSegura(error, "apartar tus lugares")?.let { Text(it, color = c.bad, style = V4Letra.Body, modifier = Modifier.padding(top = Esp.S)) }
      }

        Spacer(Modifier.height(Esp.M))
        val textoOro = when {
            cargando -> "Apartando…"
            eligeAsientos -> "Elegir asientos"
            grande -> "Comprar · " + precio(z.total)
            else -> textoComprar(cantidad, z.total)
        }
        if (compacto) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                PastillaStepper(cantidad = z.cantidad, tope = z.tope, onCantidad = onCantidad)
                V4Boton(
                    if (cargando) "Apartando…" else "Comprar · " + precio(z.total),
                    onClick = { onComprar(true) },
                    modifier = Modifier.weight(1f),
                    habilitado = !cargando,
                    cargando = false,
                )
            }
        } else V4Boton(
            textoOro,
            onClick = { if (eligeAsientos) onVerAsientos() else onComprar(true) },
            habilitado = !cargando,
            cargando = false,
        )
        if (eligeAsientos) {
            // La compra sin elegir asiento: el sistema da los mejores que queden en la zona. Texto, no otro botón dorado.
            V4Boton(
                if (z.cantidad == 1) "Mejor lugar disponible" else "Mejor lugar disponible · ${z.cantidad} juntos",
                onClick = { onComprar(true) },
                estilo = V4EstiloBoton.Texto,
                habilitado = !cargando,
            )
        }
    }
}

/** − 2 + en una pastilla: dos botones de 48 dp y el número entre ellos. */
@Composable
private fun Stepper(cantidad: Int, tope: Int, onCantidad: (Int) -> Unit) {
    val c = LocalV4.current
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Boletos", color = c.tx, style = V4Letra.Strong)
            Text(
                if (cantidad >= tope) "Máximo $tope por compra" else "Hasta $tope por compra",
                color = c.tx2,
                style = V4Letra.Meta,
            )
        }
        PastillaStepper(cantidad, tope, onCantidad)
    }
}

/** − 2 +: la pastilla sola, para ir al lado del botón dorado. */
@Composable
private fun PastillaStepper(cantidad: Int, tope: Int, onCantidad: (Int) -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(
        Modifier.clip(forma).background(c.bg2),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PasoStepper(V4Gl.Minus, "Quitar un boleto", cantidad > 1) { onCantidad(cantidad - 1) }
        Text(
            "$cantidad",
            modifier = Modifier.widthIn(min = 36.dp).semantics { contentDescription = FormatoEquipo.boletos(cantidad) },
            color = c.tx,
            style = V4Letra.FigS,
            textAlign = TextAlign.Center,
        )
        PasoStepper(V4Gl.Plus, "Agregar un boleto", cantidad < tope) { onCantidad(cantidad + 1) }
    }
}

@Composable
private fun PasoStepper(@DrawableRes icono: Int, descripcion: String, habilitado: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(Alto.Toque)
            .clip(CircleShape)
            .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(icono, if (habilitado) c.tx else c.tx3.copy(alpha = 0.5f), tam = 20.dp, descripcion = descripcion)
    }
}
