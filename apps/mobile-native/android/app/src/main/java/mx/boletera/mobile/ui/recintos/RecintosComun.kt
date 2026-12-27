package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.ui.v4.v4Desplazable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.EstadoMapa
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.v4Sombra
import mx.boletera.mobile.ui.v4.V4IconoVector
import java.util.Locale

/*
 * Piezas chicas que comparten las pantallas de Recintos, en el sistema v4 (Marfil y Noche). Los únicos colores que no salen de los
 * tokens son los de cada zona del mapa, que los pone quien administra el recinto.
 */

/** «3.2 MB» (con punto: el formato de la app para tamaños). */
fun formatoMB(bytes: Long): String = String.format(Locale.US, "%.1f MB", bytes / 1_000_000.0)

/** Tarjeta blanca de una sola capa (Marfil) o elevada (Noche), con esquina de 28 dp como en las maquetas. */
@Composable
fun TarjetaRec(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, contenido: @Composable ColumnScope.() -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RXl)
    val base = modifier
        .fillMaxWidth()
        .v4Sombra(1, forma)
        .clip(forma)
        .background(c.card)
        .border(1.dp, c.line, forma)
    Column(if (onClick != null) base.clickable(role = Role.Button, onClick = onClick) else base, content = contenido)
}

/** «Publicado · v3», «En revisión · v2», «Sin mapa»: el estado del mapa con punto y color de estado, nunca solo con color. */
@Composable
fun ChipEstado(estado: EstadoMapa?, version: Int?, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val (fondo, letra) = when (estado) {
        EstadoMapa.PUBLICADO -> c.okBg to c.ok
        EstadoMapa.REVISION -> c.warnBg to c.warn
        EstadoMapa.BORRADOR -> c.bg2 to c.tx
        EstadoMapa.ARCHIVO, null -> c.bg2 to c.tx3
    }
    val texto = when {
        estado == null -> "Sin mapa"
        version != null -> "${estado.etiqueta} · v$version"
        else -> estado.etiqueta
    }
    Row(
        modifier.heightIn(min = 26.dp).clip(RoundedCornerShape(50)).background(fondo).padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(7.dp).clip(CircleShape).background(letra))
        Text(texto, style = V4Letra.MetaStrong, color = letra, maxLines = 1)
    }
}

@Composable
fun PuntoDeColor(color: Color, tam: Dp = 12.dp) {
    val c = LocalV4.current
    Box(Modifier.size(tam).clip(CircleShape).background(color).border(1.dp, c.line2, CircleShape))
}

/** Franja de aviso dentro de una pantalla (error, ayuda). Lleva ícono y texto: el color nunca va solo. */
@Composable
fun AvisoLinea(texto: String, modifier: Modifier = Modifier, peligro: Boolean = false, icono: ImageVector? = null) {
    val c = LocalV4.current
    val fondo = if (peligro) c.badBg else c.infoBg
    val tinta = if (peligro) c.bad else c.info
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RMd)).background(fondo).padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.Top,
    ) {
        V4IconoVector(icono ?: if (peligro) Ph.WarningCircle else Ph.Info, tinta, tam = 22.dp)
        Text(texto, style = V4Letra.Label, color = c.tx, modifier = Modifier.weight(1f))
    }
}

/** Bloque gris que late mientras llega la información (mismo ritmo que el resto de la app). */
@Composable
fun EsqueletoRec(modifier: Modifier = Modifier, forma: androidx.compose.ui.graphics.Shape = RoundedCornerShape(V4Dim.RXl)) {
    val c = LocalV4.current
    val t = rememberInfiniteTransition(label = "esqueleto")
    val alfa by t.animateFloat(0.55f, 1f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "alfa")
    Box(modifier.alpha(alfa).clip(forma).background(c.bg2))
}

/**
 * Cargando con la verdad: si se sabe cuánto falta, barra con porcentaje; si no, barra sin porcentaje y los MB que ya llegaron.
 * Nunca una barra inventada que avanza sola.
 */
@Composable
fun CargandoRec(texto: String, leidos: Long = 0, total: Long = -1, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        val detalle = when {
            total > 0 && leidos > 0 -> "${formatoMB(leidos)} de ${formatoMB(total)}"
            leidos > 0 -> "${formatoMB(leidos)} descargados"
            else -> null
        }
        Text(texto, style = V4Letra.Strong, color = c.tx, textAlign = TextAlign.Center)
        if (total > 0 && leidos > 0) {
            LinearProgressIndicator(
                progress = { (leidos.toFloat() / total).coerceIn(0f, 1f) },
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                color = V4Oro.C500, trackColor = c.bg2,
            )
        } else {
            LinearProgressIndicator(
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                color = V4Oro.C500, trackColor = c.bg2,
            )
        }
        if (detalle != null) Text(detalle, style = V4Letra.Label, color = c.tx2)
    }
}

/**
 * «La IA está pensando» sin mentir: dice qué hace y cuántos segundos lleva; no hay porcentaje porque el servidor no lo sabe.
 * `alCancelar` deja salir de una espera larga.
 */
@Composable
fun PensandoRec(texto: String, desdeMs: Long, modifier: Modifier = Modifier, alCancelar: (() -> Unit)? = null) {
    val c = LocalV4.current
    var segundos by remember { mutableLongStateOf(0L) }
    LaunchedEffect(desdeMs) {
        while (true) {
            segundos = ((System.currentTimeMillis() - desdeMs) / 1000L).coerceAtLeast(0)
            delay(500)
        }
    }
    Column(
        modifier.fillMaxWidth().semantics { contentDescription = "$texto Van $segundos segundos." },
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            V4IconoVector(Ph.Sparkle, V4Oro.C500, tam = 20.dp)
            Text(texto, style = V4Letra.Body, color = c.tx, modifier = Modifier.weight(1f))
            Text("$segundos s", style = V4Letra.MetaStrong, color = c.tx2)
        }
        LinearProgressIndicator(
            modifier = Modifier.fillMaxWidth().height(5.dp).clip(RoundedCornerShape(3.dp)),
            color = V4Oro.C500, trackColor = c.bg2,
        )
        if (alCancelar != null) {
            V4Boton("Cancelar", alCancelar, estilo = V4EstiloBoton.Texto, anchoCompleto = false)
        }
    }
}

@Composable
fun VacioRec(
    icono: ImageVector,
    titulo: String,
    frase: String,
    modifier: Modifier = Modifier,
    acciones: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val c = LocalV4.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 32.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(
            Modifier.size(64.dp).background(c.bg2, RoundedCornerShape(V4Dim.RLg)),
            contentAlignment = Alignment.Center,
        ) { V4IconoVector(icono, c.goldText, tam = 30.dp) }
        Text(titulo, style = V4Letra.Section, color = c.tx, textAlign = TextAlign.Center)
        Text(frase, style = V4Letra.Body, color = c.tx2, textAlign = TextAlign.Center)
        if (acciones != null) {
            Spacer(Modifier.height(4.dp))
            acciones()
        }
    }
}

/** Error con su frase y qué hacer: «Reintentar», o «Volver a entrar» si la sesión venció (no hay nada que reintentar). */
@Composable
fun ErrorRec(falla: Falla, alReintentar: (() -> Unit)?, alSalirDeSesion: () -> Unit, modifier: Modifier = Modifier) {
    val icono = when (falla.tipo) {
        TipoFalla.SIN_SENAL -> Ph.WifiSlash
        TipoFalla.SESION, TipoFalla.PERMISO -> Ph.Lock
        TipoFalla.OTRA -> Ph.WarningCircle
    }
    VacioRec(icono, titulo = falla.mensaje, frase = when (falla.tipo) {
        TipoFalla.SIN_SENAL -> "Lo que ya viste sigue aquí. Cuando vuelva la señal, intenta otra vez."
        TipoFalla.SESION -> "Entra de nuevo para seguir editando tus recintos."
        TipoFalla.PERMISO -> "Si crees que es un error, avisa a quien administra tu cuenta."
        TipoFalla.OTRA -> "No se perdió nada de lo que ya estaba guardado."
    }, modifier = modifier) {
        when {
            falla.tipo == TipoFalla.SESION -> V4Boton("Volver a entrar", alSalirDeSesion, anchoCompleto = false)
            falla.tipo != TipoFalla.PERMISO && alReintentar != null -> V4Boton("Reintentar", alReintentar, anchoCompleto = false)
        }
    }
}

/** Una opción chica a elegir (categoría, modo): 48 dp de alto; elegida = negro con letra champaña. */
@Composable
fun ChipOpcion(texto: String, elegido: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Box(
        modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .background(if (elegido) c.ink else c.card)
            .border(1.dp, if (elegido) c.ink else c.line2, forma)
            .clickable(role = Role.RadioButton, onClick = onClick)
            .semantics { selected = elegido }
            .padding(horizontal = 18.dp),
        contentAlignment = Alignment.Center,
    ) { Text(texto, style = V4Letra.LabelStrong, color = if (elegido) c.onInk else c.tx, maxLines = 2, overflow = TextOverflow.Ellipsis) }
}

/** La barra de las pantallas de Recintos: la de siempre con 16 dp entre el título y la primera tarjeta (en teclado o pantalla baja, sin aire). */
@Composable
internal fun BarraRec(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    onAtras: (() -> Unit)? = null,
    compacto: Boolean = false,
    acciones: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {},
) = V4BarraAdmin(titulo, modifier, subtitulo = subtitulo, onAtras = onAtras, compacto = compacto, aire = if (compacto) 0.dp else 12.dp, acciones = acciones)

/**
 * El mapa y su panel. Teléfono de pie: mapa arriba (en su tarjeta redonda) y panel abajo. Tableta acostada o teléfono acostado: mapa a la
 * izquierda y el panel (con su barra de título) a la derecha, para que ninguno se aplaste.
 */
@Composable
internal fun DisposicionMapa(
    barra: @Composable () -> Unit,
    lienzo: @Composable (Modifier) -> Unit,
    panel: @Composable ColumnScope.() -> Unit,
    modifier: Modifier = Modifier,
    pie: (@Composable ColumnScope.() -> Unit)? = null,
) {
    val v = ventana()
    val c = LocalV4.current
    val tarjeta = Modifier.clip(RoundedCornerShape(V4Dim.RXl)).background(c.card).border(1.dp, c.line, RoundedCornerShape(V4Dim.RXl))
    if (v.dosPaneles || v.altoBajo) {
        Row(modifier.fillMaxSize().padding(start = V4Dim.Pad, bottom = 12.dp)) {
            lienzo(Modifier.weight(1f).fillMaxHeight().then(tarjeta))
            Column(Modifier.width(if (v.dosPaneles) 400.dp else 350.dp).fillMaxHeight()) {
                barra()
                Column(Modifier.weight(1f).v4Desplazable(), content = panel)
                // Pantalla ancha: lo principal queda fijo abajo de la columna (maqueta 138); en teléfono de pie va dentro de la hoja.
                if (pie != null) Column(Modifier.fillMaxWidth().padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 10.dp, bottom = 6.dp), content = pie)
            }
        }
    } else {
        Column(modifier.fillMaxSize()) {
            barra()
            lienzo(Modifier.weight(1f).fillMaxWidth().heightIn(min = 180.dp).padding(horizontal = V4Dim.Pad).then(tarjeta))
            Column(Modifier.fillMaxWidth().heightIn(max = if (pie != null) 320.dp else 380.dp).v4Desplazable(fondo = c.card), content = panel)
            if (pie != null) Column(Modifier.fillMaxWidth().background(c.card).padding(start = V4Dim.Pad, end = V4Dim.Pad, top = 8.dp, bottom = 12.dp), content = pie)
        }
    }
}
