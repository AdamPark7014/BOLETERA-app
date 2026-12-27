package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.comun.inicialesDe

/** Una tarjeta de «Más»: su ícono 3D (`v5_mod_<icono>`), su nombre y, si lo hay, un dato real. */
internal class ModuloDeMas(val icono: String, val nombre: String, val dato: String? = null, val onClick: () -> Unit)

/**
 * «Más»: quién eres, los módulos que no caben en la barra (solo los que tu rol puede abrir) y tu cuenta. Los ajustes, el cambio de
 * modo, lo legal y cerrar sesión están en «Tu cuenta».
 */
@Composable
internal fun MasV4(
    nombre: String?,
    correo: String?,
    cargo: String,
    organizacion: String?,
    modulos: List<ModuloDeMas>,
    onComprar: () -> Unit,
    onCuenta: () -> Unit,
) {
    V4Tema(columna = false) {
        val c = LocalV4.current
        val ancho = LocalConfiguration.current.screenWidthDp
        val columnas = when {
            LocalDensity.current.fontScale > 1.5f -> 1
            ancho >= 600 -> 3
            else -> 2
        }
        Column(
            Modifier.fillMaxSize().v4Desplazable().padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Row(Modifier.fillMaxWidth().padding(start = 4.dp, end = 4.dp, bottom = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                V4CirculoDeCuenta(inicialesDe(nombre, correo))
                Spacer(Modifier.width(14.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        nombre?.takeIf { it.isNotBlank() } ?: "Tu cuenta",
                        color = c.tx, style = V4Letra.Title.copy(fontSize = 28.sp, lineHeight = 32.sp),
                        maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() },
                    )
                    val linea = listOfNotNull(cargo.takeIf { it.isNotBlank() }, organizacion?.takeIf { it.isNotBlank() }).joinToString(" · ")
                    if (linea.isNotEmpty()) Text(linea, color = c.tx2, style = V4Letra.Label, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
            modulos.chunked(columnas).forEach { fila ->
                // En dos columnas, el último que queda solo ocupa todo el ancho: no deja un hueco a su lado. Con letra muy grande van todos
                // así, uno por renglón, con el ícono al lado: apilados cabían cuatro módulos por pantalla.
                if (columnas <= 2 && fila.size == 1) {
                    val m = fila.first()
                    V4Tarjeta(Modifier.fillMaxWidth(), onClick = m.onClick, relleno = PaddingValues(16.dp)) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            V4IconoModulo(m.icono, tam = 52.dp)
                            Spacer(Modifier.width(14.dp))
                            Column(Modifier.weight(1f)) {
                                Text(m.nombre, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                if (m.dato != null) Text(m.dato, color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                    return@forEach
                }
                Row(Modifier.fillMaxWidth().height(IntrinsicSize.Min), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    fila.forEach { m ->
                        V4Tarjeta(Modifier.weight(1f).fillMaxHeight(), onClick = m.onClick, relleno = PaddingValues(16.dp)) {
                            V4IconoModulo(m.icono, tam = 52.dp)
                            Spacer(Modifier.height(12.dp))
                            Text(m.nombre, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            if (m.dato != null) Text(m.dato, color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    repeat(columnas - fila.size) { Spacer(Modifier.weight(1f)) }
                }
            }
            V4Tarjeta(Modifier.padding(top = 4.dp)) {
                val flecha: @Composable () -> Unit = { V4Icono(V4Gl.CaretRight, c.tx3, tam = 16.dp) }
                V4Fila(titulo = "Tu cuenta y ajustes", onClick = onCuenta, fin = { flecha() })
                V4Fila(titulo = "Comprar boletos", onClick = onComprar, conLinea = true, fin = { flecha() })
            }
        }
    }
}

/** Las iniciales de la cuenta, en negro con filo dorado: igual en Más y en «Tu cuenta». */
@Composable
internal fun V4CirculoDeCuenta(iniciales: String) {
    // Las iniciales no crecen con la letra del teléfono: el círculo mide lo mismo.
    val letra = (21f / LocalDensity.current.fontScale).sp
    Box(
        Modifier.size(62.dp).background(V4Negro, CircleShape).border(1.5.dp, V4Oro.C500, CircleShape).clearAndSetSemantics {},
        contentAlignment = Alignment.Center,
    ) {
        Text(iniciales, color = V4Oro.C300, style = V4Letra.FigM.copy(fontSize = letra), maxLines = 1)
    }
}
