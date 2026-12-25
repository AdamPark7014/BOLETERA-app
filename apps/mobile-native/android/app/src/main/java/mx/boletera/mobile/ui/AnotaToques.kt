package mx.boletera.mobile.ui

import androidx.compose.ui.Modifier
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.PointerEventType
import androidx.compose.ui.input.pointer.pointerInput

/**
 * Anota cada toque y cada tecla sin quedarse con ninguno (botones, desplazamiento y campos siguen igual). El pago lo usa para
 * saber si la persona sigue ahí; lo que se escribe con el teclado del sistema se anota aparte, al cambiar el campo.
 */
fun Modifier.anotaToques(alTocar: () -> Unit): Modifier = this
    .pointerInput(Unit) {
        awaitPointerEventScope {
            while (true) {
                if (awaitPointerEvent(PointerEventPass.Initial).type == PointerEventType.Press) alTocar()
            }
        }
    }
    .onPreviewKeyEvent {
        alTocar()
        false
    }
