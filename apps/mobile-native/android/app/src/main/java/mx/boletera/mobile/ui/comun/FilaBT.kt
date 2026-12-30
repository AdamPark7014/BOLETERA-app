package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.v4.V4Renglones

/** Datos de una fila de lista; `GrupoBT` las dibuja con su divisor. */
data class DatosFila(
    val titulo: String,
    val icono: ImageVector? = null,
    val subtitulo: String? = null,
    val valor: String? = null,
    /** El valor va debajo del subtítulo, completo, en vez de a la derecha (donde se corta con puntos suspensivos). */
    val valorDebajo: Boolean = false,
    val chevron: Boolean = true,
    val peligro: Boolean = false,
    /** Color del círculo del ícono. `null` = círculo de tinta de la piel. */
    val colorIcono: Color? = null,
    /** Fila elegida o abierta: lleva una palomita a la derecha en lugar del chevron. */
    val marcada: Boolean = false,
    /** Fila con interruptor: `true`/`false` es cómo está; el toque a la fila lo cambia (`onClick`). `null` = fila normal. */
    val interruptor: Boolean? = null,
    val onClick: (() -> Unit)? = null,
    /** Iniciales de una persona: en el grupo v4 van en un círculo de color (`matiz`) en lugar del ícono. */
    val iniciales: String? = null,
    /** Matiz (0 a 360) del círculo de las iniciales. */
    val matiz: Float? = null,
    /** Módulo cuyo color llena el círculo de las iniciales: en el equipo, el del trabajo de cada persona. */
    val moduloDeIniciales: String? = null,
)

/**
 * Fila de lista de 56 dp (o más si lleva subtítulo): ícono en círculo de tinta, título, valor
 * opcional a la derecha, chevron y divisor. Toda la fila es la zona táctil.
 *
 * Sin `onClick` es solo informativa (se ve igual pero sin chevron ni respuesta al toque).
 * El divisor empieza donde empieza el texto, no en el borde: así se lee como lista de iOS y Android.
 */
@Composable
fun FilaBT(
    titulo: String,
    modifier: Modifier = Modifier,
    icono: ImageVector? = null,
    subtitulo: String? = null,
    valor: String? = null,
    valorDebajo: Boolean = false,
    chevron: Boolean = true,
    peligro: Boolean = false,
    divisor: Boolean = true,
    colorIcono: Color? = null,
    marcada: Boolean = false,
    interruptor: Boolean? = null,
    onClick: (() -> Unit)? = null,
) {
    val piel = LocalPiel.current
    // Un solo componente destructivo, con contraste ≥ 4.5:1 sobre la tarjeta en las cinco pieles (PU-G6).
    val rojo = if (peligro) peligroLegible() else piel.tinta
    val colorTexto = rojo
    val sangriaIcono = if (icono != null) 36.dp + Esp.M else 0.dp
    Box(modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = if (subtitulo != null || (valor != null && valorDebajo)) 72.dp else Alto.Fila)
                .then(
                    if (onClick != null) Modifier.clickable(role = if (interruptor != null) Role.Switch else Role.Button, onClick = onClick) else Modifier,
                )
                // Con letra grande el texto crece: más aire arriba y abajo, no pegado al borde de la tarjeta (P3-M10).
                .padding(horizontal = Esp.M, vertical = if (LocalDensity.current.fontScale > 1.15f) Esp.M else Esp.S),
            // Con letra grande el texto ocupa varios renglones: el ícono se alinea con el primero y no queda flotando al centro.
            verticalAlignment = if (LocalDensity.current.fontScale > 1.15f && subtitulo != null) Alignment.Top else Alignment.CenterVertically,
        ) {
            if (icono != null) {
                Box(
                    Modifier
                        .size(36.dp)
                        .background(colorIcono ?: rojo.copy(alpha = 0.10f), CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Icon(
                        icono,
                        contentDescription = null,
                        tint = when {
                            colorIcono != null -> Color.White
                            peligro -> rojo
                            else -> piel.tinta
                        },
                        modifier = Modifier.size(20.dp),
                    )
                }
                Spacer(Modifier.width(Esp.M))
            }
            Column(Modifier.weight(1f)) {
                Text(titulo, style = Tipo.Cuerpo, color = colorTexto, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (subtitulo != null && " · " in subtitulo) {
                    // Datos cortos: si no caben, uno debajo del otro, sin dejar el punto colgando.
                    V4Renglones(subtitulo, color = piel.tintaSuave, style = Tipo.Secundario)
                } else if (subtitulo != null) {
                    Text(subtitulo, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = if (LocalDensity.current.fontScale > 1.15f) 5 else 3, overflow = TextOverflow.Ellipsis)
                }
                if (valor != null && valorDebajo) {
                    Text(valor, style = Tipo.Secundario, color = piel.tinta, maxLines = 3, overflow = TextOverflow.Ellipsis)
                }
            }
            if (valor != null && !valorDebajo) {
                Spacer(Modifier.width(Esp.S))
                Text(
                    valor,
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    // Sin peso: con peso, el espacio que el valor no usa quedaba vacío y la flecha se corría a la izquierda.
                    modifier = Modifier.widthIn(max = 160.dp),
                )
            }
            if (interruptor != null) {
                Spacer(Modifier.width(Esp.S))
                // El interruptor solo se dibuja: el toque lo recibe la fila entera (zona táctil de 56 dp, un solo foco para TalkBack).
                Switch(
                    checked = interruptor,
                    onCheckedChange = null,
                    colors = SwitchDefaults.colors(
                        // Encendido es verde en toda la app, no el acento de cada perfil.
                        checkedTrackColor = mx.boletera.mobile.ui.v4.LocalV4.current.ok,
                        checkedThumbColor = Color.White,
                        checkedBorderColor = mx.boletera.mobile.ui.v4.LocalV4.current.ok,
                        uncheckedTrackColor = piel.fondo,
                        uncheckedThumbColor = piel.tintaSuave,
                        uncheckedBorderColor = piel.tintaSuave,
                    ),
                )
            } else if (marcada) {
                Spacer(Modifier.width(Esp.S))
                Icon(
                    Ph.Check,
                    contentDescription = "Abierta",
                    tint = piel.tinta,
                    modifier = Modifier.size(24.dp),
                )
            } else if (chevron && onClick != null) {
                Spacer(Modifier.width(Esp.S))
                Icon(
                    Ph.CaretRight,
                    contentDescription = null,
                    tint = piel.tintaSuave,
                    modifier = Modifier.size(24.dp),
                )
            }
        }
        if (divisor) {
            HorizontalDivider(
                modifier = Modifier.align(Alignment.BottomStart).padding(start = Esp.M + sangriaIcono),
                thickness = 1.dp,
                color = piel.borde,
            )
        }
    }
}

/**
 * Grupo de filas dentro de una tarjeta, con encabezado de 12 sp encima.
 * Dibuja el divisor entre filas y lo quita en la última.
 */
@Composable
fun GrupoBT(
    filas: List<DatosFila>,
    modifier: Modifier = Modifier,
    titulo: String? = null,
) {
    if (filas.isEmpty()) return
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Column(modifier.fillMaxWidth()) {
        if (titulo != null) {
            Text(
                titulo.uppercase(),
                style = Tipo.Etiqueta,
                color = piel.tintaSuave,
                modifier = Modifier.padding(start = Esp.M, bottom = Esp.S),
            )
        }
        Column(
            Modifier
                .fillMaxWidth()
                .clip(forma)
                .background(piel.superficie)
                .border(BorderStroke(1.dp, piel.borde), forma),
        ) {
            filas.forEachIndexed { i, f ->
                FilaBT(
                    titulo = f.titulo,
                    icono = f.icono,
                    subtitulo = f.subtitulo,
                    valor = f.valor,
                    valorDebajo = f.valorDebajo,
                    chevron = f.chevron,
                    peligro = f.peligro,
                    colorIcono = f.colorIcono,
                    marcada = f.marcada,
                    interruptor = f.interruptor,
                    divisor = i < filas.lastIndex,
                    onClick = f.onClick,
                )
            }
        }
    }
}
