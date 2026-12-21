package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.selection.toggleable
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.LocalPiel

/**
 * Lo que va en el Perfil de la taquilla y de la puerta, en el espacio `extra` de `PerfilEquipoScreen`:
 * las cifras del turno o de la función (lo que la persona quiere ver de sí misma) y los interruptores
 * de sonido y vibración. Letra de 16 sp o más: se lee de pie.
 */
@Composable
fun ColumnScope.ExtraDePerfilEquipo(
    titulo: String,
    cifras: List<Pair<String, String>>,
    /** Qué dice el interruptor de sonido: cada perfil lo explica con lo suyo (en la puerta no se cobra). */
    detalleDeSonido: String = "Tonos al cobrar y al escanear",
    detalleDeVibracion: String = "Un toque distinto por resultado",
) {
    val piel = LocalPiel.current
    val ctx = LocalContext.current
    LaunchedEffect(Unit) { AjustesDeEquipo.cargar(ctx) }

    Spacer(Modifier.height(16.dp))
    if (cifras.isNotEmpty()) {
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp),
        ) {
            Texto(titulo, tamano = 18.sp, peso = FontWeight.Bold)
            Spacer(Modifier.height(4.dp))
            // Una cifra sin valor es una nota («Aún no escaneas en esta sesión»): una línea suave, sin columna de cifras vacía.
            cifras.forEach { (etiqueta, valor) ->
                if (valor.isEmpty()) {
                    Texto(etiqueta, color = piel.tintaSuave, tamano = 16.sp, modifier = Modifier.padding(vertical = 6.dp))
                } else {
                    FilaMonto(etiqueta, valor)
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }
    Column(
        Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(horizontal = 16.dp, vertical = 8.dp),
    ) {
        Interruptor("Sonido", detalleDeSonido, AjustesDeEquipo.sonido) {
            AjustesDeEquipo.cambiarSonido(ctx, it)
            if (it) Retroalimentacion.sonar(ctx, Tono.TOQUE)
        }
        Interruptor("Vibración", detalleDeVibracion, AjustesDeEquipo.vibracion) {
            AjustesDeEquipo.cambiarVibracion(ctx, it)
            if (it) Retroalimentacion.vibrar(ctx, longArrayOf(0, 60))
        }
    }
}

@Composable
private fun Interruptor(titulo: String, detalle: String, activo: Boolean, onCambio: (Boolean) -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 64.dp)
            .toggleable(value = activo, role = Role.Switch, onValueChange = onCambio)
            .semantics { contentDescription = "$titulo, ${if (activo) "activado" else "apagado"}" },
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
            Texto(titulo, peso = FontWeight.SemiBold, tamano = 18.sp)
            Texto(detalle, color = piel.tintaSuave, maxLineas = 2)
        }
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = activo,
            onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedThumbColor = piel.sobreAcento,
                checkedTrackColor = piel.acento,
                uncheckedThumbColor = piel.tinta,
                uncheckedTrackColor = piel.borde,
                uncheckedBorderColor = piel.tintaSuave,
            ),
        )
    }
}
