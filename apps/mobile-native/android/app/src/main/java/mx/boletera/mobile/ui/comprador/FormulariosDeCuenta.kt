package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.causaDeFalla
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Piel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.HojaBT
import mx.boletera.mobile.ui.comun.Tipo

/** Lo que cualquier pantalla de «Mi cuenta» sabe de una carga: viene, llegó o falló (y por qué, para decirlo bien). */
data class Carga<T>(
    val datos: T? = null,
    val cargando: Boolean = true,
    val error: String? = null,
    val causa: CausaDeFalla? = null,
) {
    val cargada: Boolean get() = datos != null
}

fun <T> Carga<T>.conError(e: Throwable, queSeIntentaba: String): Carga<T> =
    copy(cargando = false, error = textoDeFalla(e, queSeIntentaba), causa = causaDeFalla(e))

/**
 * Hoja inferior con un formulario corto (factura, cuenta para el reembolso, código de transferencia…): título, una explicación,
 * los campos que pone quien llama, el error (si hay) y UN botón. El botón nunca se deshabilita: al tocarlo sin estar completo,
 * quien llama marca el campo que falta (`onEnviar` decide).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun HojaDeFormulario(
    titulo: String,
    textoAccion: String,
    onEnviar: () -> Unit,
    onCerrar: () -> Unit,
    modifier: Modifier = Modifier,
    explicacion: String? = null,
    error: String? = null,
    enviando: Boolean = false,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    HojaBT(onCerrar = onCerrar, estado = estado, modifier = modifier) {
        Column(
            Modifier
                .fillMaxWidth()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Esp.Margen)
                .padding(bottom = Esp.M),
        ) {
            Text(titulo, style = Tipo.Subtitulo, color = piel.tinta, modifier = Modifier.semantics { heading() })
            if (explicacion != null) {
                Spacer(Modifier.height(Esp.S))
                Text(explicacion, style = Tipo.Cuerpo, color = piel.tintaSuave)
            }
            Spacer(Modifier.height(Esp.M))
            contenido()
            if (error != null) {
                Spacer(Modifier.height(Esp.S))
                Text(error, style = Tipo.Secundario, color = piel.peligro)
            }
            Spacer(Modifier.height(Esp.M))
            BotonBT(textoAccion, onClick = onEnviar, cargando = enviando)
            Spacer(Modifier.height(Esp.S))
            BotonBT(
                "Cancelar",
                onClick = { alcance.launch { estado.hide() }.invokeOnCompletion { onCerrar() } },
                estilo = EstiloBoton.Texto,
                habilitado = !enviando,
            )
        }
    }
}

/**
 * Un color de acento (verde, azul, dorado…) para ESCRIBIR con él: se acerca a la tinta del tema para que la letra chica
 * llegue a 4.5:1 tanto en Noche (más claro) como en Marfil (más oscuro). Para círculos e íconos se usa el color tal cual.
 */
fun Color.comoTexto(piel: Piel): Color = lerp(this, piel.tinta, 0.45f)
