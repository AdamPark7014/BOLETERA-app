package mx.boletera.mobile.ui.comun

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.ui.BtMov
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.BtTamano
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel

enum class EstiloBoton {
    /** Una acción principal por pantalla: pastilla con el degradado oro (en Marfil, tinta con letra dorada). */
    Primario,

    /** Alternativa: contorno `controlLine`, sin relleno. */
    Secundario,

    /** Acción menor o enlace: solo texto. */
    Texto,
}

/**
 * Botón único de la app (SISTEMA-V2 §3.4): PASTILLA de 52 dp como mínimo, tres estilos. Un solo principal por
 * pantalla. Presionar = escala .97 (80 ms).
 *
 *  - Primario: gold-fill con letra on-gold. Desactivado = contorno apagado con letra `textOff`, jamás un relleno gris.
 *  - Secundario: contorno de 1.5 dp (`controlLine`, 3:1 sobre el fondo).
 *  - Peligro: lavado rojo con letra roja legible, nunca la masa más fuerte de la pantalla.
 *
 * Con `cargando` muestra una ruedita del mismo tamaño y no deja tocar dos veces.
 * Botones que explican qué falta: no lo deshabilites. Déjalo activo y, al tocarlo, marca el campo que falta con un
 * mensaje (así lo piden las reglas de accesibilidad y de fricción).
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
    val bt = LocalBt.current
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(BtRadio.Pill)
    val fuente = remember { MutableInteractionSource() }
    val presionado by fuente.collectIsPressedAsState()
    val escala by animateFloatAsState(if (presionado && habilitado) BtMov.PresionEscala else 1f, tween(BtMov.Press), label = "presion")
    val rojoLegible = if (peligro) peligroLegible(piel.fondo) else piel.tinta
    val colorTexto = when {
        !habilitado -> bt.textOff
        peligro -> rojoLegible
        estilo == EstiloBoton.Primario -> bt.onPrimary
        estilo == EstiloBoton.Secundario -> bt.text1
        else -> if (peligro) rojoLegible else bt.goldText
    }
    var base = (if (anchoCompleto) modifier.fillMaxWidth() else modifier)
        .heightIn(min = BtTamano.Boton)
        .scale(escala)
        .clip(forma)
    base = when {
        !habilitado -> base.border(BorderStroke(1.5.dp, bt.line), forma)
        peligro && estilo == EstiloBoton.Primario ->
            base.background(bt.dangerWash).border(BorderStroke(1.dp, rojoLegible.copy(alpha = 0.32f)), forma)
        estilo == EstiloBoton.Primario -> base.background(bt.primaryFill)
        estilo == EstiloBoton.Secundario ->
            base.border(BorderStroke(1.5.dp, if (peligro) rojoLegible else bt.controlLine), forma)
        else -> base
    }
    Row(
        base
            .clickable(
                interactionSource = fuente,
                indication = null,
                enabled = habilitado && !cargando,
                role = Role.Button,
                onClick = onClick,
            )
            .padding(horizontal = 24.dp, vertical = 8.dp)
            .widthIn(min = BtTamano.TactilMinimo),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (cargando) {
            CircularProgressIndicator(
                modifier = Modifier.size(22.dp).semantics { contentDescription = "Cargando" },
                color = colorTexto,
                strokeWidth = 2.dp,
            )
        } else {
            if (icono != null) {
                Icon(icono, contentDescription = null, tint = colorTexto, modifier = Modifier.size(BtTamano.IconoFila))
                androidx.compose.foundation.layout.Spacer(Modifier.size(Esp.S))
            }
            // Con letra grande el texto baja a un segundo renglón y el botón crece (alto mínimo, no fijo):
            // nunca se corta un precio ni un verbo (capataz r2, G-01).
            Text(
                texto,
                style = Tipo.Cuerpo.seminegrita(),
                color = colorTexto,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center,
            )
        }
    }
}
