package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.ui.LocalPiel

/**
 * Hoja inferior de confirmación: es el diálogo estándar de la app (nada de AlertDialog al centro).
 * Título, explicación, un botón de acción (rojo si es `peligro`) y «Cancelar».
 * `contenido` deja poner algo entre la explicación y los botones (por ejemplo, un campo para escribir ELIMINAR).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConfirmacionBT(
    titulo: String,
    mensaje: String,
    textoAccion: String,
    onConfirmar: () -> Unit,
    onCancelar: () -> Unit,
    peligro: Boolean = false,
    accionHabilitada: Boolean = true,
    textoCancelar: String = "Cancelar",
    contenido: @Composable () -> Unit = {},
) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    // Al ocultar la hoja con `hide()` su ventana sigue viva (transparente, con foco y con los íconos de la
    // barra de estado de un diálogo) hasta que sale de la composición: se quita aquí, sin depender de quien llama.
    var visible by remember { mutableStateOf(true) }
    if (!visible) return
    ModalBottomSheet(
        onDismissRequest = { visible = false; onCancelar() },
        sheetState = estado,
        containerColor = piel.superficie,
        contentColor = piel.tinta,
        shape = RoundedCornerShape(topStart = Radio.Hoja, topEnd = Radio.Hoja),
    ) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = Esp.Margen).navigationBarsPadding().imePadding().padding(bottom = Esp.M),
        ) {
            Text(titulo, style = Tipo.Subtitulo, color = piel.tinta)
            Spacer(Modifier.height(Esp.S))
            Text(mensaje, style = Tipo.Cuerpo, color = piel.tintaSuave)
            Spacer(Modifier.height(Esp.M))
            contenido()
            Spacer(Modifier.height(Esp.M))
            BotonBT(
                texto = textoAccion,
                onClick = {
                    alcance.launch { estado.hide() }.invokeOnCompletion { visible = false; onConfirmar() }
                },
                peligro = peligro,
                habilitado = accionHabilitada,
            )
            Spacer(Modifier.height(Esp.S))
            BotonBT(
                texto = textoCancelar,
                onClick = { alcance.launch { estado.hide() }.invokeOnCompletion { visible = false; onCancelar() } },
                estilo = EstiloBoton.Texto,
            )
        }
    }
}

/** Opción de una hoja de elección. */
data class OpcionHoja(val titulo: String, val detalle: String? = null, val elegida: Boolean = false, val clave: String = titulo)

/** Hoja inferior para escoger una opción entre pocas (apariencia, orden, filtro). */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EleccionBT(
    titulo: String,
    opciones: List<OpcionHoja>,
    onElegir: (OpcionHoja) -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    var visible by remember { mutableStateOf(true) } // ver el comentario de ConfirmacionBT
    if (!visible) return
    ModalBottomSheet(
        onDismissRequest = { visible = false; onCerrar() },
        sheetState = estado,
        containerColor = piel.superficie,
        contentColor = piel.tinta,
        shape = RoundedCornerShape(topStart = Radio.Hoja, topEnd = Radio.Hoja),
    ) {
        Column(Modifier.fillMaxWidth().navigationBarsPadding().padding(bottom = Esp.M)) {
            Text(
                titulo,
                style = Tipo.Subtitulo,
                color = piel.tinta,
                modifier = Modifier.padding(horizontal = Esp.Margen).padding(bottom = Esp.S),
            )
            opciones.forEach { op ->
                Row(
                    Modifier
                        .fillMaxWidth()
                        .selectable(selected = op.elegida, role = Role.RadioButton) {
                            alcance.launch { estado.hide() }.invokeOnCompletion { visible = false; onElegir(op); onCerrar() }
                        }
                        .padding(horizontal = Esp.Margen)
                        .padding(vertical = Esp.S),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f).padding(vertical = Esp.Mini)) {
                        Text(op.titulo, style = Tipo.Cuerpo, color = piel.tinta)
                        if (op.detalle != null) Text(op.detalle, style = Tipo.Secundario, color = piel.tintaSuave)
                    }
                    if (op.elegida) {
                        Icon(Icons.Filled.Check, contentDescription = "Elegida", tint = piel.acento, modifier = Modifier.size(24.dp))
                    }
                }
            }
        }
    }
}
