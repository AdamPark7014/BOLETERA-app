package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.sp
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.annotation.DrawableRes

/**
 * Botón en píldora de DOS en una fila (Compartir evento · Ventas en CSV): igual que [V4Boton] pero con menos margen a los lados para
 * que cada texto quepa en un solo renglón a 392 dp (el de V4Boton lleva 24 dp por lado y partía «Compartir evento» en dos). Con
 * letra grande el texto sí baja de renglón en lugar de cortarse. `principal` = negro con champaña; si no, gris tonal.
 */
@Composable
fun V4BotonDeFila(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    principal: Boolean = false,
    @DrawableRes icono: Int? = null,
    cargando: Boolean = false,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val fondo = if (principal) c.ink else c.bg2
    val letra = if (principal) c.onInk else c.tx2
    val filo = if (principal && !c.oscuro) V4Oro.C500.copy(alpha = 0.45f) else androidx.compose.ui.graphics.Color.Transparent
    Row(
        modifier
            .heightIn(min = V4Dim.Boton)
            .then(if (principal) Modifier.v4Sombra(2, forma) else Modifier)
            .clip(forma)
            .background(fondo)
            .then(if (filo != androidx.compose.ui.graphics.Color.Transparent) Modifier.border(1.dp, filo, forma) else Modifier)
            .clickable(enabled = !cargando, role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (cargando) {
            CircularProgressIndicator(Modifier.size(18.dp), color = letra, strokeWidth = 2.dp)
            Spacer(Modifier.width(8.dp))
        } else if (icono != null) {
            V4Icono(icono, letra, tam = 18.dp)
            Spacer(Modifier.width(6.dp))
        }
        Text(texto, color = letra, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
    }
}

/**
 * El título «Perfil» de las pantallas del equipo en la letra de títulos v4 (Archivo ancho, la misma del resto de la app): sustituye
 * al `TopBarBT` de siempre, que usa el Archivo condensado viejo. Con `compacto` (teléfono acostado) cabe en una sola fila de 48 dp.
 */
@Composable
fun V4TituloDePantalla(texto: String, compacto: Boolean, margen: androidx.compose.ui.unit.Dp = 20.dp) {
    val c = LocalV4.current
    Text(
        texto,
        color = c.tx,
        style = if (compacto) V4Letra.Section else V4Letra.Title,
        maxLines = if (compacto) 1 else 2,
        overflow = TextOverflow.Ellipsis,
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = margen)
            .padding(top = if (compacto) 10.dp else 16.dp, bottom = if (compacto) 6.dp else 4.dp)
            .semantics { heading() },
    )
}

/**
 * Barras de una serie corta (los últimos 7 días): cada barra con su cifra arriba (solo si hay algo) y su rótulo abajo; la `resaltada`
 * (hoy) en color pleno y las demás atenuadas. Las barras nacen de una base común y la más alta toma todo el alto disponible.
 */
@Composable
fun V4BarrasPorDia(
    valores: List<Double>,
    cifras: List<String>,
    rotulos: List<String>,
    resaltada: Int,
    color: androidx.compose.ui.graphics.Color,
    modifier: Modifier = Modifier,
    alto: androidx.compose.ui.unit.Dp = 150.dp,
) {
    val c = LocalV4.current
    val maximo = (valores.maxOrNull() ?: 0.0).takeIf { it > 0.0 } ?: 1.0
    val zonaDeBarras = alto - 22.dp - 20.dp
    Row(modifier.fillMaxWidth().height(alto), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        valores.forEachIndexed { i, v ->
            val es = i == resaltada
            Column(Modifier.weight(1f).fillMaxHeight(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Bottom) {
                if (v > 0.0) {
                    Text(
                        cifras.getOrElse(i) { "" },
                        color = if (es) c.tx else c.tx2,
                        style = V4Letra.MetaStrong.copy(fontFeatureSettings = "tnum"),
                        maxLines = 1,
                        softWrap = false,
                    )
                    Spacer(Modifier.height(4.dp))
                }
                Box(
                    Modifier
                        .fillMaxWidth(0.62f)
                        .height(if (v > 0.0) maxOf(6.dp, zonaDeBarras * (v / maximo).toFloat()) else 3.dp)
                        .clip(RoundedCornerShape(topStart = 8.dp, topEnd = 8.dp, bottomStart = 2.dp, bottomEnd = 2.dp))
                        .background(
                            when {
                                v <= 0.0 -> c.line2
                                es -> color
                                else -> color.copy(alpha = 0.42f)
                            },
                        ),
                )
                Spacer(Modifier.height(6.dp))
                Text(
                    rotulos.getOrElse(i) { "" },
                    color = if (es) c.tx else c.tx3,
                    style = if (es) V4Letra.MetaStrong else V4Letra.Meta,
                    maxLines = 1,
                    softWrap = false,
                )
            }
        }
    }
}
