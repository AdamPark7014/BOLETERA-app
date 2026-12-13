package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetState
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogWindowProvider
import androidx.core.view.WindowCompat
import kotlinx.coroutines.launch
import mx.boletera.mobile.ui.LocalPiel

/** Alto de la manija de la hoja más el hueco que se deja arriba para que se vea el fondo y las esquinas redondas. */
private const val MANIJA_Y_HUECO_DP = 36f + 24f

/**
 * Cuánto puede medir el contenido de una hoja: toda la pantalla menos la barra de estado, la manija y un hueco.
 * Así una hoja alta nunca llega a la barra de estado (antes la manija quedaba debajo de ella y las esquinas
 * de arriba se perdían).
 */
internal fun alturaMaximaDeHoja(pantallaDp: Float, barraEstadoDp: Float): Float =
    (pantallaDp - barraEstadoDp - MANIJA_Y_HUECO_DP).coerceAtLeast(240f)

/**
 * Fija los íconos de las barras del sistema de la ventana de una hoja según la piel de la app.
 *
 * La hoja abre su PROPIA ventana y ahí los íconos se decidían por el modo del teléfono, no por el de la app:
 * con el teléfono en claro y el Admin en oscuro quedaban íconos negros sobre fondo negro (contraste 1.14:1).
 * Claros sobre piel oscura, oscuros sobre piel clara.
 */
@Composable
fun BarrasDeLaVentanaDeHoja(oscura: Boolean = LocalPiel.current.oscura) {
    val vista = LocalView.current
    if (vista.isInEditMode) return
    SideEffect {
        val ventana = (vista.parent as? DialogWindowProvider)?.window ?: return@SideEffect
        val control = WindowCompat.getInsetsController(ventana, vista)
        control.isAppearanceLightStatusBars = !oscura
        control.isAppearanceLightNavigationBars = !oscura
    }
}

/**
 * La hoja inferior de la app: colores y esquinas de la piel, íconos del sistema legibles, y nunca más alta
 * que la pantalla menos la barra de estado. Las hojas de toda la app salen de aquí.
 * El contenido ya viene con el margen de la barra de navegación de abajo.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HojaBT(
    onCerrar: () -> Unit,
    estado: SheetState,
    modifier: Modifier = Modifier,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    ModalBottomSheet(
        onDismissRequest = onCerrar,
        sheetState = estado,
        modifier = modifier,
        containerColor = piel.superficie,
        contentColor = piel.tinta,
        shape = RoundedCornerShape(topStart = Radio.Hoja, topEnd = Radio.Hoja),
        // El margen de arriba lo da el tope de altura de abajo; el de la barra de navegación, el propio contenido.
        contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
    ) {
        BarrasDeLaVentanaDeHoja(piel.oscura)
        // El alto disponible de la ventana de la hoja es el de toda la pantalla: de ahí sale el tope.
        BoxWithConstraints(Modifier.fillMaxWidth()) {
            val barraEstadoDp = WindowInsets.statusBars.asPaddingValues().calculateTopPadding().value
            val tope = if (maxHeight == Dp.Infinity) Dp.Infinity else alturaMaximaDeHoja(maxHeight.value, barraEstadoDp).dp
            Column(
                Modifier.fillMaxWidth().heightIn(max = tope).navigationBarsPadding(),
                content = contenido,
            )
        }
    }
}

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
    HojaBT(onCerrar = { visible = false; onCancelar() }, estado = estado) {
        Column(
            Modifier.fillMaxWidth().padding(horizontal = Esp.Margen).imePadding().padding(bottom = Esp.M),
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
    HojaBT(onCerrar = { visible = false; onCerrar() }, estado = estado) {
        Column(Modifier.fillMaxWidth().padding(bottom = Esp.M)) {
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
