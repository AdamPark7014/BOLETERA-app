package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.LocalPiel

/**
 * Encabezado único de toda pantalla de la app (en lugar de los cinco «volver» que había).
 *
 * Dos renglones: arriba la flecha de 48 dp (solo si hay a dónde volver) y las acciones a la derecha;
 * abajo el título en Archivo condensado de 28 sp pegado al margen, con un subtítulo opcional de 14 sp.
 * El trazo de la flecha cae exactamente en el margen, así flecha, título y contenido van en la
 * misma línea. Con `compacto = true` (teclado abierto) todo cabe en un solo renglón de 48 dp.
 *
 * No pone el margen de la barra de estado: eso lo hace el Scaffold o `Modifier.barrasDelSistema()`.
 */
@Composable
fun TopBarBT(
    titulo: String,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    onAtras: (() -> Unit)? = null,
    compacto: Boolean = false,
    margen: androidx.compose.ui.unit.Dp = Esp.Margen,
    acciones: @Composable RowScope.() -> Unit = {},
) {
    val piel = LocalPiel.current
    // El ícono de la flecha mide 24 dp dentro de un botón de 48: 12 dp de aire que se restan al margen.
    val sangriaFlecha = 12.dp
    // El trazo de la flecha empieza 4 dp dentro de su ícono: con 16 dp de sangría la punta cae en el margen.
    val sangriaAtras = 16.dp

    if (compacto) {
        Row(
            modifier.fillMaxWidth().height(Alto.Toque).padding(start = margen - (if (onAtras != null) sangriaAtras else sangriaFlecha), end = margen),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (onAtras != null) {
                BotonAtras(onAtras)
            } else {
                Spacer(Modifier.width(sangriaFlecha))
            }
            // Si el título no cabe se encoge hasta 60 % antes de cortarse con «…» (paridad iOS 9891a43).
            TextoQueSeEncoge(
                titulo,
                style = Tipo.Titulo,
                color = piel.tinta,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
            acciones()
        }
        return
    }

    Column(modifier.fillMaxWidth()) {
        if (onAtras != null) {
            Row(
                Modifier.fillMaxWidth().height(Alto.Toque).padding(start = margen - sangriaAtras, end = margen - sangriaFlecha),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                BotonAtras(onAtras)
                Row(verticalAlignment = Alignment.CenterVertically, content = acciones)
            }
        } else {
            Spacer(Modifier.height(Esp.M))
        }
        Row(
            Modifier.fillMaxWidth().padding(horizontal = margen),
            verticalAlignment = Alignment.Top,
        ) {
            Column(Modifier.weight(1f)) {
                Text(
                    titulo,
                    style = Tipo.Titulo,
                    color = piel.tinta,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                if (subtitulo != null) {
                    Text(
                        subtitulo,
                        style = Tipo.Secundario,
                        color = piel.tintaSuave,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = Esp.Mini),
                    )
                }
            }
            if (onAtras == null) {
                Row(
                    Modifier.offset(x = sangriaFlecha),
                    verticalAlignment = Alignment.CenterVertically,
                    content = acciones,
                )
            }
        }
    }
}

@Composable
private fun BotonAtras(onAtras: () -> Unit) {
    val piel = LocalPiel.current
    IconButton(onClick = onAtras, modifier = Modifier.size(Alto.Toque)) {
        Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver", tint = piel.tinta)
    }
}
