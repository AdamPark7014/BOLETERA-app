package mx.boletera.mobile.ui.recintos

import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.EstadoMapa
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.ventana
import java.util.Locale

/*
 * Piezas chicas que comparten las pantallas de Recintos. Todo con la piel y los tokens de la app (Noche y Marfil); los únicos
 * colores que no salen de ahí son los de cada zona del mapa, que los pone quien administra el recinto.
 */

/** «3.2 MB» (con punto: el formato de la app para tamaños). */
fun formatoMB(bytes: Long): String = String.format(Locale.US, "%.1f MB", bytes / 1_000_000.0)

/** Tarjeta de superficie con esquina de 20 dp y filete arriba (SISTEMA-V2 §3.3). */
@Composable
fun TarjetaRec(modifier: Modifier = Modifier, onClick: (() -> Unit)? = null, contenido: @Composable ColumnScope.() -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    val base = modifier
        .fillMaxWidth()
        .clip(forma)
        .background(piel.superficie)
        .border(BorderStroke(1.dp, piel.borde), forma)
    Column(if (onClick != null) base.clickable(onClick = onClick) else base, content = contenido)
}

/** «Publicado · v3», «Borrador», «Sin mapa»: el estado del mapa con color de estado, nunca solo con color. */
@Composable
fun ChipEstado(estado: EstadoMapa?, version: Int?, modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val (fondo, letra) = when (estado) {
        EstadoMapa.PUBLICADO -> bt.successWash to bt.success
        EstadoMapa.REVISION -> bt.warnWash to bt.warn
        EstadoMapa.BORRADOR -> bt.surface3 to bt.text1
        EstadoMapa.ARCHIVO -> bt.surface3 to bt.text2
        null -> bt.surface3 to bt.text2
    }
    val texto = when {
        estado == null -> "Sin mapa"
        version != null -> "${estado.etiqueta} · v$version"
        else -> estado.etiqueta
    }
    Box(
        modifier.heightIn(min = 24.dp).clip(RoundedCornerShape(Radio.Chip)).background(fondo).padding(horizontal = Esp.S + 2.dp),
        contentAlignment = Alignment.Center,
    ) { Text(texto, style = Tipo.Etiqueta.seminegrita(), color = letra, maxLines = 1) }
}

@Composable
fun PuntoDeColor(color: Color, tam: androidx.compose.ui.unit.Dp = 12.dp) {
    val bt = LocalBt.current
    Box(Modifier.size(tam).clip(CircleShape).background(color).border(1.dp, bt.controlLine, CircleShape))
}

/** Franja de aviso dentro de una pantalla (error, ayuda). Lleva ícono y texto: el color nunca va solo. */
@Composable
fun AvisoLinea(texto: String, modifier: Modifier = Modifier, peligro: Boolean = false, icono: ImageVector? = null) {
    val bt = LocalBt.current
    val fondo = if (peligro) bt.dangerWash else bt.infoWash
    val tinta = if (peligro) bt.danger else bt.info
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(Radio.Campo)).background(fondo).padding(Esp.M),
        horizontalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
        verticalAlignment = Alignment.Top,
    ) {
        Icon(icono ?: if (peligro) Ph.WarningCircle else Ph.Info, null, tint = tinta, modifier = Modifier.size(22.dp))
        Text(texto, style = Tipo.Secundario, color = LocalPiel.current.tinta, modifier = Modifier.weight(1f))
    }
}

/** Bloque gris que late mientras llega la información (mismo ritmo que el resto de la app). */
@Composable
fun EsqueletoRec(modifier: Modifier = Modifier, forma: androidx.compose.ui.graphics.Shape = RoundedCornerShape(Radio.Tarjeta)) {
    val piel = LocalPiel.current
    val t = rememberInfiniteTransition(label = "esqueleto")
    val alfa by t.animateFloat(0.45f, 1f, infiniteRepeatable(tween(900), RepeatMode.Reverse), label = "alfa")
    Box(modifier.background(piel.borde.copy(alpha = alfa), forma))
}

/**
 * Cargando con la verdad: si se sabe cuánto falta, barra con porcentaje; si no, barra sin porcentaje y los MB que ya llegaron.
 * Nunca una barra inventada que avanza sola.
 */
@Composable
fun CargandoRec(texto: String, leidos: Long = 0, total: Long = -1, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = Esp.L, vertical = Esp.XL),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.M),
    ) {
        val detalle = when {
            total > 0 && leidos > 0 -> "${formatoMB(leidos)} de ${formatoMB(total)}"
            leidos > 0 -> "${formatoMB(leidos)} descargados"
            else -> null
        }
        Text(texto, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, textAlign = TextAlign.Center)
        if (total > 0 && leidos > 0) {
            LinearProgressIndicator(
                progress = { (leidos.toFloat() / total).coerceIn(0f, 1f) },
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                color = piel.acento, trackColor = bt.surface3,
            )
        } else {
            LinearProgressIndicator(
                modifier = Modifier.fillMaxWidth().height(6.dp).clip(RoundedCornerShape(3.dp)),
                color = piel.acento, trackColor = bt.surface3,
            )
        }
        if (detalle != null) Text(detalle, style = Tipo.Secundario, color = piel.tintaSuave)
    }
}

/**
 * «La IA está pensando» sin mentir: dice qué hace y cuántos segundos lleva; no hay porcentaje porque el servidor no lo sabe.
 * `alCancelar` deja salir de una espera larga.
 */
@Composable
fun PensandoRec(texto: String, desdeMs: Long, modifier: Modifier = Modifier, alCancelar: (() -> Unit)? = null) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    var segundos by remember { mutableLongStateOf(0L) }
    LaunchedEffect(desdeMs) {
        while (true) {
            segundos = ((System.currentTimeMillis() - desdeMs) / 1000L).coerceAtLeast(0)
            delay(500)
        }
    }
    Column(
        modifier.fillMaxWidth().semantics { contentDescription = "$texto Van $segundos segundos." },
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S + 4.dp)) {
            Icon(Ph.Sparkle, null, tint = piel.acento, modifier = Modifier.size(20.dp))
            Text(texto, style = Tipo.Cuerpo, color = piel.tinta, modifier = Modifier.weight(1f))
            Text("${segundos} s", style = Tipo.Secundario, color = piel.tintaSuave)
        }
        LinearProgressIndicator(
            modifier = Modifier.fillMaxWidth().height(4.dp).clip(RoundedCornerShape(2.dp)),
            color = piel.acento, trackColor = bt.surface3,
        )
        if (alCancelar != null) {
            BotonBT("Cancelar", alCancelar, estilo = EstiloBoton.Texto, anchoCompleto = false)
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
    val piel = LocalPiel.current
    Column(
        modifier.fillMaxWidth().padding(horizontal = Esp.L, vertical = Esp.XL),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
    ) {
        Box(
            Modifier.size(64.dp).background(piel.acento.copy(alpha = 0.12f), RoundedCornerShape(Radio.Tarjeta)),
            contentAlignment = Alignment.Center,
        ) { Icon(icono, null, tint = piel.acento, modifier = Modifier.size(32.dp)) }
        Text(titulo, style = Tipo.Subtitulo, color = piel.tinta, textAlign = TextAlign.Center)
        Text(frase, style = Tipo.Cuerpo, color = piel.tintaSuave, textAlign = TextAlign.Center)
        if (acciones != null) {
            Spacer(Modifier.height(Esp.Mini))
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
            falla.tipo == TipoFalla.SESION -> BotonBT("Volver a entrar", alSalirDeSesion, anchoCompleto = false)
            falla.tipo != TipoFalla.PERMISO && alReintentar != null -> BotonBT("Reintentar", alReintentar, anchoCompleto = false)
        }
    }
}

/** Una opción chica a elegir (categoría, modo): 48 dp de alto, con borde de acento cuando está elegida. */
@Composable
fun ChipOpcion(texto: String, elegido: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Chip)
    Box(
        modifier
            .heightIn(min = 48.dp)
            .clip(forma)
            .background(if (elegido) bt.goldWash else bt.surface3)
            .border(BorderStroke(if (elegido) 2.dp else 0.dp, if (elegido) piel.acento else Color.Transparent), forma)
            .clickable(role = Role.RadioButton, onClick = onClick)
            .semantics { selected = elegido }
            .padding(horizontal = Esp.M),
        contentAlignment = Alignment.Center,
    ) { Text(texto, style = Tipo.Secundario.seminegrita(), color = piel.tinta, maxLines = 2) }
}

/**
 * El mapa y su panel. Teléfono de pie: mapa arriba y panel abajo. Tableta acostada o teléfono acostado: mapa a la izquierda y el panel
 * (con su barra de título) a la derecha, para que ninguno se aplaste.
 */
@Composable
internal fun DisposicionMapa(
    barra: @Composable () -> Unit,
    lienzo: @Composable (Modifier) -> Unit,
    panel: @Composable ColumnScope.() -> Unit,
    modifier: Modifier = Modifier,
) {
    val v = ventana()
    if (v.dosPaneles || v.altoBajo) {
        Row(modifier.fillMaxSize()) {
            lienzo(Modifier.weight(1f).fillMaxHeight())
            Column(Modifier.width(if (v.dosPaneles) 380.dp else 340.dp).fillMaxHeight()) {
                barra()
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), content = panel)
            }
        }
    } else {
        Column(modifier.fillMaxSize()) {
            barra()
            lienzo(Modifier.weight(1f).fillMaxWidth().heightIn(min = 180.dp))
            Column(Modifier.fillMaxWidth().heightIn(max = 360.dp).verticalScroll(rememberScrollState()), content = panel)
        }
    }
}
