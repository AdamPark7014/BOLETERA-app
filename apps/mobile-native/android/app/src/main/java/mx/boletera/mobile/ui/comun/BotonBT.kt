package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.LocalPiel

enum class EstiloBoton {
    /** Una acción principal por pantalla: fondo de acento. */
    Primario,

    /** Alternativa clara: contorno, sin relleno. */
    Secundario,

    /** Acción menor o enlace: solo texto. */
    Texto,
}

/**
 * Botón único de la app: 56 dp de alto, esquina de 14 dp, tres estilos, colores de la piel.
 * Con `cargando` muestra una ruedita del mismo tamaño y no deja tocar dos veces.
 * `peligro` pinta la acción destructiva (eliminar, salir de verdad) con el rojo de la piel.
 *
 * Botones que explican qué falta: no lo deshabilites. Déjalo activo y, al tocarlo, marca el
 * campo que falta con un mensaje (así lo piden las reglas de accesibilidad y de fricción).
 */
@Composable
fun BotonBT(
    texto: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    estilo: EstiloBoton = EstiloBoton.Primario,
    cargando: Boolean = false,
    habilitado: Boolean = true,
    peligro: Boolean = false,
    icono: ImageVector? = null,
    anchoCompleto: Boolean = true,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Boton)
    val base = (if (anchoCompleto) modifier.fillMaxWidth() else modifier).heightIn(min = Alto.Boton)
    val colorPrincipal = if (peligro) piel.peligro else piel.acento
    // El rojo de las pieles oscuras es claro: ahí el texto va oscuro para que se lea (mejor contraste de los dos).
    val colorSobre = if (peligro) (if (piel.peligro.luminance() > 0.2f) Color(0xFF1A1A1A) else Color.White) else piel.sobreAcento
    val padding = PaddingValues(horizontal = Esp.M, vertical = Esp.S)
    // Texto e ícono destructivos sobre fondo de pantalla: el rojo legible (≥ 4.5:1), igual que en las filas.
    val rojoLegible = if (peligro) peligroLegible(piel.fondo) else piel.tinta

    val contenido: @Composable (Color) -> Unit = { color ->
        if (cargando) {
            CircularProgressIndicator(
                modifier = Modifier.size(22.dp).semantics { contentDescription = "Cargando" },
                color = color,
                strokeWidth = 2.dp,
            )
        } else {
            if (icono != null) {
                Icon(icono, contentDescription = null, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(Esp.S))
            }
            // Con letra grande el texto baja a un segundo renglón y el botón crece (alto mínimo, no fijo):
            // nunca se corta un precio ni un verbo (capataz r2, G-01).
            Text(texto, style = Tipo.Cuerpo.seminegrita(), maxLines = 2, overflow = TextOverflow.Ellipsis, textAlign = androidx.compose.ui.text.style.TextAlign.Center)
        }
    }

    when (estilo) {
        EstiloBoton.Primario -> Button(
            onClick = { if (!cargando) onClick() },
            enabled = habilitado,
            modifier = base,
            shape = forma,
            contentPadding = padding,
            colors = ButtonDefaults.buttonColors(
                containerColor = colorPrincipal,
                contentColor = colorSobre,
                disabledContainerColor = piel.borde,
                disabledContentColor = piel.tintaSuave,
            ),
        ) { contenido(if (habilitado) colorSobre else piel.tintaSuave) }

        EstiloBoton.Secundario -> OutlinedButton(
            onClick = { if (!cargando) onClick() },
            enabled = habilitado,
            modifier = base,
            shape = forma,
            contentPadding = padding,
            border = BorderStroke(1.dp, bordeLegible(if (peligro) rojoLegible else piel.tintaSuave, listOf(piel.fondo, piel.superficie))),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = rojoLegible,
                disabledContentColor = piel.tintaSuave,
            ),
        ) { contenido(rojoLegible) }

        EstiloBoton.Texto -> TextButton(
            onClick = { if (!cargando) onClick() },
            enabled = habilitado,
            modifier = base,
            shape = forma,
            contentPadding = padding,
            colors = ButtonDefaults.textButtonColors(
                contentColor = rojoLegible,
                disabledContentColor = piel.tintaSuave,
            ),
        ) { contenido(rojoLegible) }
    }
}
