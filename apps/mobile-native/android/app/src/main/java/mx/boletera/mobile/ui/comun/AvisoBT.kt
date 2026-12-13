package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import mx.boletera.mobile.ui.LocalPiel

/**
 * Hoja inferior para dar una noticia que la persona debe ver UNA vez: un título, lo que pasó y un solo botón
 * («Entendido»). No pide decidir nada. Si hay que decidir, es `ConfirmacionBT`.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AvisoBT(
    titulo: String,
    mensaje: String,
    onEntendido: () -> Unit,
    textoBoton: String = "Entendido",
) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    HojaBT(onCerrar = onEntendido, estado = estado) {
        Column(Modifier.fillMaxWidth().padding(horizontal = Esp.Margen).padding(bottom = Esp.M)) {
            Text(titulo, style = Tipo.Subtitulo, color = piel.tinta)
            Spacer(Modifier.height(Esp.S))
            Text(mensaje, style = Tipo.Cuerpo, color = piel.tintaSuave)
            Spacer(Modifier.height(Esp.L))
            BotonBT(
                texto = textoBoton,
                onClick = { alcance.launch { estado.hide() }.invokeOnCompletion { onEntendido() } },
            )
        }
    }
}
