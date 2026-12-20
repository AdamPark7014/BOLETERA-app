package mx.boletera.mobile.ui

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
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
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
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.EnfoqueMapa
import mx.boletera.mobile.ui.mapa.MapaSeccion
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
) {
    val bt = LocalBt.current
    var altura by rememberSaveable { mutableStateOf(AlturaHoja.Reposo) }
    // Elegir una zona sube la hoja a media; quitarla la baja a reposo. «Alta» solo la abre la persona.
    val destino = when {
        altura == AlturaHoja.Alta -> AlturaHoja.Alta
        elegida != null -> AlturaHoja.Media
        else -> AlturaHoja.Reposo
    }
    BackHandler { if (altura == AlturaHoja.Alta) altura = AlturaHoja.Reposo else onVolver() }

    Column(Modifier.fillMaxSize().background(bt.canvas)) {
        Row(
            Modifier.fillMaxWidth().statusBarsPadding().padding(horizontal = Esp.S, vertical = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(Alto.Toque)
                    .clip(CircleShape)
                    .background(bt.glass)
                    .border(1.dp, bt.hairline, CircleShape)
                    .clickable(role = Role.Button, onClickLabel = "Volver al evento", onClick = onVolver),
                contentAlignment = Alignment.Center,
            ) { Icon(Ph.ArrowLeft, contentDescription = "Volver", tint = bt.text1, modifier = Modifier.size(22.dp)) }
            Column(Modifier.weight(1f).padding(horizontal = Esp.S), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(
                    event.title,
                    color = bt.text1,
                    style = BtLetra.BodyStrong.estilo,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.semantics { heading() },
                )
                val sub = listOfNotNull(
                    diaLargo(event.startsAt).takeIf { it.isNotEmpty() },
                    horaDe(event.startsAt).takeIf { it.isNotEmpty() && !letraGrande() },
                    event.venueName.takeUnless { letraGrande() }, // con letra grande solo el día: lo demás ya está en la ficha y así no se corta
                ).joinToString(" · ")
                if (sub.isNotEmpty()) Text(sub, color = bt.text2, style = BtLetra.Caption.estilo, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
            }
            // Mismo ancho que el botón de volver para que el título quede centrado de verdad.
            Spacer(Modifier.size(Alto.Toque))
        }

        Box(Modifier.weight(1f).fillMaxWidth()) {
            MapaSeccion(
                ui = mapaUi,
                zonas = zonas,
                ofertaElegidaId = elegida?.oferta?.id,
                asientosElegidos = asientosElegidos,
                enfoque = enfoque,
                maxAsientos = maxAsientos,
                onElegirZona = onElegirZona,
                onAsientos = onAsientos,
                onNecesitaAsientos = onNecesitaAsientos,
                onReintentarAsientos = onReintentarAsientos,
                modifier = Modifier.fillMaxSize(),
                aSangre = true,
            )
            if (destino == AlturaHoja.Alta) {
                // La hoja alta cubre el mapa: un velo para que se note que está detrás y un toque lo baja.
                Box(
                    Modifier.fillMaxSize().background(bt.scrim)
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
            onVerAsientos = onVerAsientos,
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
) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(topStart = BtRadio.Xl, topEnd = BtRadio.Xl)
    val altoPantalla = LocalConfiguration.current.screenHeightDp.dp
    val grande = letraGrande()
    val subir = { onAltura(if (altura == AlturaHoja.Reposo || altura == AlturaHoja.Media) AlturaHoja.Alta else altura) }
    val bajar = { onAltura(if (altura == AlturaHoja.Alta) AlturaHoja.Reposo else altura) }
    Column(
        Modifier
            .fillMaxWidth()
            // Con letra grande la hoja no pasa de la mitad: el mapa se sigue viendo y el botón dorado queda fijo abajo.
            .then(
                when {
                    altura == AlturaHoja.Alta -> Modifier.heightIn(max = altoPantalla * 0.9f)
                    grande -> Modifier.heightIn(max = altoPantalla * 0.6f)
                    else -> Modifier
                },
            )
            .clip(forma)
            .background(bt.surface2)
            .border(1.dp, bt.hairline, forma)
            .animateContentSize(),
    ) {
        // El asa: 36×4 visible, 48 dp de zona táctil. Arrastrar arriba abre la lista; abajo, la cierra. Un toque alterna.
        Box(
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
            Box(Modifier.size(BtTamano.AsaHojaAncho, BtTamano.AsaHojaAlto).clip(CircleShape).background(bt.controlLine))
        }

        when {
            altura == AlturaHoja.Alta -> Column(
                Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())
                    .padding(horizontal = Adaptable.Margen).padding(bottom = Esp.L).navigationBarsPadding(),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Zonas", color = bt.text1, style = BtLetra.Headline.estilo, modifier = Modifier.weight(1f).semantics { heading() })
                    IconoCerrar("Cerrar la lista de zonas") { bajar() }
                }
                listaDeZonas { bajar() }
            }
            elegida == null -> HojaReposo(resumenZonas, onVerZonas = subir)
            else -> HojaMedia(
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
    val bt = LocalBt.current
    Box(
        Modifier.size(Alto.Toque).clip(CircleShape).clickable(role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Icon(Ph.X, contentDescription = descripcion, tint = bt.text2, modifier = Modifier.size(22.dp)) }
}

/** Sin zona elegida: dice qué hacer y cuánto cuestan las zonas (≈ 132 dp). */
@Composable
private fun HojaReposo(resumenZonas: String, onVerZonas: () -> Unit) {
    val bt = LocalBt.current
    Column(
        Modifier.fillMaxWidth().padding(horizontal = Adaptable.Margen).padding(bottom = Esp.M).navigationBarsPadding(),
        verticalArrangement = Arrangement.spacedBy(Esp.Mini),
    ) {
        Text("Elige tu lugar en el mapa", color = bt.text1, style = BtLetra.Subhead.estilo, modifier = Modifier.semantics { heading() })
        if (resumenZonas.isNotEmpty()) Text(resumenZonas, color = bt.text2, style = BtLetra.Callout.estilo)
        Row(
            Modifier
                .heightIn(min = Alto.Toque)
                .clip(RoundedCornerShape(BtRadio.Pill))
                .clickable(role = Role.Button, onClickLabel = "Ver todas las zonas", onClick = onVerZonas)
                .padding(end = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text("Ver todas las zonas", color = bt.goldText, style = BtLetra.BodyStrong.estilo)
            Icon(Ph.CaretUp, contentDescription = null, tint = bt.goldText, modifier = Modifier.size(18.dp))
        }
    }
}

/** Con zona elegida: dónde, cuánto, cuántos y el único botón dorado. */
@Composable
private fun HojaMedia(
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
    val bt = LocalBt.current
    val porAsiento = z.asientos.isNotEmpty()
    val cantidad = if (porAsiento) z.asientos.size else z.cantidad
    val eligeAsientos = z.tieneAsientos && !porAsiento
    Column(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = Adaptable.Margen)
            .padding(bottom = Esp.M)
            .navigationBarsPadding(),
    ) {
      // La información se desplaza si no cabe (letra grande); el botón dorado de abajo no se mueve nunca.
      Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (z.color != null) {
                Box(Modifier.size(10.dp).clip(CircleShape).background(z.color))
                Spacer(Modifier.width(Esp.S))
            }
            Text(
                z.nombre,
                color = bt.text1,
                style = BtLetra.Subhead.estilo,
                maxLines = if (grande) 3 else 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            IconoCerrar("Quitar la zona elegida", onCerrar)
        }
        Text(
            precio(z.total / cantidad.coerceAtLeast(1)) + " c/u",
            color = bt.text1,
            style = BtLetra.Figure.estilo,
        )
        val resto = listOfNotNull(textoDisponibles(z.oferta), "incluye cargos e impuestos".takeUnless { grande }).joinToString(" · ")
        Text(resto, color = bt.text2, style = BtLetra.Caption.estilo, modifier = Modifier.padding(top = 2.dp))

        Spacer(Modifier.height(Esp.S + Esp.Mini))
        if (porAsiento) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    resumenDeAsientos(z.asientos),
                    color = bt.text1,
                    style = BtLetra.Callout.estilo,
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
                ) { Text("Quitar", color = bt.goldText, style = BtLetra.BodyStrong.estilo) }
            }
        } else {
            Stepper(cantidad = z.cantidad, tope = z.tope, onCantidad = onCantidad)
        }

        if (pideCodigo || codigo.isNotBlank()) {
            Spacer(Modifier.height(Esp.S))
            CampoBT(valor = codigo, onCambio = onCodigo, etiqueta = "Código de preventa")
        }
        error?.let { Text(it, color = bt.danger, style = BtLetra.Callout.estilo, modifier = Modifier.padding(top = Esp.S)) }
      }

        Spacer(Modifier.height(Esp.M))
        val textoOro = when {
            cargando -> "Apartando…"
            eligeAsientos -> "Elegir asientos"
            grande -> "Comprar · " + precio(z.total)
            else -> textoComprar(cantidad, z.total)
        }
        BotonBT(
            textoOro,
            onClick = { if (eligeAsientos) onVerAsientos() else onComprar(true) },
            habilitado = !cargando,
            cargando = false,
        )
        if (eligeAsientos) {
            // La compra sin elegir asiento: el sistema da los mejores que queden en la zona. Texto, no otro botón dorado.
            BotonBT(
                if (z.cantidad == 1) "Mejor lugar disponible" else "Mejor lugar disponible · ${z.cantidad} juntos",
                onClick = { onComprar(true) },
                estilo = EstiloBoton.Texto,
                habilitado = !cargando,
            )
        }
    }
}

/** − 2 + en una pastilla: dos botones de 48 dp y el número entre ellos. */
@Composable
private fun Stepper(cantidad: Int, tope: Int, onCantidad: (Int) -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Boletos", color = bt.text1, style = BtLetra.Body.estilo)
            Text(
                if (cantidad >= tope) "Máximo $tope por compra" else "Hasta $tope por compra",
                color = bt.text2,
                style = BtLetra.Caption.estilo,
            )
        }
        Row(
            Modifier.clip(forma).background(bt.surface4).border(1.dp, bt.line, forma),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            PasoStepper(Ph.Minus, "Quitar un boleto", cantidad > 1) { onCantidad(cantidad - 1) }
            Text(
                "$cantidad",
                modifier = Modifier.widthIn(min = 36.dp).semantics { contentDescription = FormatoEquipo.boletos(cantidad) },
                color = bt.text1,
                style = BtLetra.Figure.estilo,
                textAlign = TextAlign.Center,
            )
            PasoStepper(Ph.Plus, "Agregar un boleto", cantidad < tope) { onCantidad(cantidad + 1) }
        }
    }
}

@Composable
private fun PasoStepper(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, habilitado: Boolean, onClick: () -> Unit) {
    val bt = LocalBt.current
    Box(
        Modifier
            .size(Alto.Toque)
            .clip(CircleShape)
            .clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icono, contentDescription = descripcion, tint = if (habilitado) bt.text1 else bt.textOff, modifier = Modifier.size(22.dp))
    }
}
