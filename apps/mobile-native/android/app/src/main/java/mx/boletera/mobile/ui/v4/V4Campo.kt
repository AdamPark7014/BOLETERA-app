package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp

/**
 * Campo de texto del sistema v4: la etiqueta arriba (siempre a la vista, nunca un texto que desaparece), el campo de 56 dp con
 * borde fino, y al enfocarlo el borde toma el color del evento. Con `error` el borde y el aviso van en rojo.
 * Es el campo de «Código de preventa», de los datos de pago y de la entrada.
 */
@Composable
fun V4Campo(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    modifier: Modifier = Modifier,
    marcador: String? = null,
    error: String? = null,
    habilitado: Boolean = true,
    unaLinea: Boolean = true,
    teclado: KeyboardOptions = KeyboardOptions.Default,
    acciones: KeyboardActions = KeyboardActions.Default,
    transformacion: VisualTransformation = VisualTransformation.None,
    fin: (@Composable () -> Unit)? = null,
    /** Para llevar el foco al campo desde fuera (el primero con falta, al tocar el botón). */
    enfoque: FocusRequester? = null,
    /** Se llama al salir del campo: quien llama marca «ya lo tocó» y recién entonces enseña el error. */
    alPerderEnfoque: (() -> Unit)? = null,
    /** Frase de apoyo bajo el campo; con un error, el error la reemplaza. */
    ayuda: String? = null,
) {
    val c = LocalV4.current
    var enfocado by remember { mutableStateOf(false) }
    val forma = RoundedCornerShape(V4Dim.RMd)
    Column(modifier) {
        Text(etiqueta, color = c.tx2, style = V4Letra.LabelStrong, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(bottom = 8.dp))
        BasicTextField(
            value = valor,
            onValueChange = onCambio,
            enabled = habilitado,
            singleLine = unaLinea,
            textStyle = V4Letra.Body.copy(color = if (habilitado) c.tx else c.tx3),
            cursorBrush = SolidColor(c.goldText),
            keyboardOptions = teclado,
            keyboardActions = acciones,
            visualTransformation = transformacion,
            modifier = Modifier
                .fillMaxWidth()
                .then(if (enfoque != null) Modifier.focusRequester(enfoque) else Modifier)
                .onFocusChanged {
                    if (enfocado && !it.isFocused) alPerderEnfoque?.invoke()
                    enfocado = it.isFocused
                },
            decorationBox = { interno ->
                val borde = when {
                    error != null -> c.bad
                    enfocado -> c.goldText
                    else -> c.line2
                }
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = V4Dim.Boton)
                        .clip(forma)
                        .background(c.card)
                        .border(if (error != null || enfocado) 2.dp else 1.dp, borde, forma)
                        // Con un botón adentro (el ojo de 44 dp) el campo mide lo mismo que los demás.
                        .padding(horizontal = 16.dp, vertical = if (fin != null) 4.dp else 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.weight(1f)) {
                        if (valor.isEmpty() && marcador != null) Text(marcador, color = c.tx3, style = V4Letra.Body, maxLines = 1)
                        interno()
                    }
                    fin?.invoke()
                }
            },
        )
        if (error != null) Text(error, color = c.bad, style = V4Letra.Meta, modifier = Modifier.padding(top = 6.dp))
        else if (ayuda != null) Text(ayuda, color = c.tx3, style = V4Letra.Meta, modifier = Modifier.padding(top = 6.dp))
    }
}
