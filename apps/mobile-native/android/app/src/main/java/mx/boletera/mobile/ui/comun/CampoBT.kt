package mx.boletera.mobile.ui.comun

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.border
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.error as errorSemantico
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.ui.LocalPiel

/**
 * Campo de texto único de la app: 56 dp de alto y esquina de 14 dp.
 *
 *  - `relleno = true` (por omisión): etiqueta flotante DENTRO del campo (la etiqueta sube y se achica,
 *    nunca corta el borde, así no queda el parche del color del fondo que dejaba el campo de contorno).
 *  - `relleno = false`: etiqueta fija ARRIBA del campo, para formularios largos de la gerencia.
 *
 * El borde es de la piel: tenue en reposo, de acento con el foco y rojo con error. Ayuda y error van
 * debajo, en 14 sp, y cuentan como parte del campo: al enfocar, el campo y su texto suben sobre el
 * teclado (`bringIntoView`). Pensado para vivir en una columna con `verticalScroll` y `imePadding`.
 *
 * `alPerderEnfoque` se llama al salir del campo después de haberlo tocado: ahí se valida.
 */
@OptIn(ExperimentalFoundationApi::class)
@Composable
fun CampoBT(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    modifier: Modifier = Modifier,
    error: String? = null,
    ayuda: String? = null,
    teclado: KeyboardOptions = KeyboardOptions.Default,
    acciones: KeyboardActions = KeyboardActions.Default,
    secreto: Boolean = false,
    transformacion: VisualTransformation = VisualTransformation.None,
    relleno: Boolean = true,
    enfoque: FocusRequester? = null,
    alPerderEnfoque: (() -> Unit)? = null,
    habilitado: Boolean = true,
    /** Ícono al inicio del campo (la lupa del buscador). */
    iconoInicial: ImageVector? = null,
    /** Texto fijo al inicio, dentro del campo: la lada «+52» del celular (capataz r3, C-m2). */
    prefijo: String? = null,
) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Campo)
    val interaccion = remember { MutableInteractionSource() }
    val enfocado by interaccion.collectIsFocusedAsState()
    val requester = remember { BringIntoViewRequester() }
    val alcance = rememberCoroutineScope()
    var yaTuvoEnfoque by remember { mutableStateOf(false) }
    var verClave by remember { mutableStateOf(false) }

    // Un error que aparece en un campo que no tiene el foco (validar al continuar, respuesta del servidor) se trae a la
    // vista: ya no queda bajo el botón ni fuera del área que se desplaza (capataz r3, C-01 y C-04).
    LaunchedEffect(error) {
        if (error != null) {
            delay(120)
            requester.bringIntoView()
        }
    }

    val colorBorde = when {
        error != null -> piel.peligro
        enfocado -> piel.acento
        else -> piel.tintaSuave.copy(alpha = 0.4f)
    }
    val grosor = if (error != null || enfocado) 2.dp else 1.dp
    val visual = if (secreto && !verClave) PasswordVisualTransformation() else transformacion

    val alCambiarEnfoque = Modifier
        .then(if (enfoque != null) Modifier.focusRequester(enfoque) else Modifier)
        .onFocusChanged { estado ->
            if (estado.isFocused) {
                yaTuvoEnfoque = true
                // Espera a que el teclado termine de subir y entonces trae el campo (y su texto) a la vista.
                alcance.launch {
                    delay(280)
                    requester.bringIntoView()
                }
            } else if (yaTuvoEnfoque) {
                yaTuvoEnfoque = false
                alPerderEnfoque?.invoke()
            }
        }

    val iconoClave: (@Composable () -> Unit)? = if (secreto) {
        {
            IconButton(onClick = { verClave = !verClave }) {
                Icon(
                    if (verClave) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                    contentDescription = if (verClave) "Ocultar contraseña" else "Ver contraseña",
                    tint = piel.tintaSuave,
                )
            }
        }
    } else null

    Column(modifier.fillMaxWidth().bringIntoViewRequester(requester)) {
        if (relleno) {
            TextField(
                value = valor,
                onValueChange = onCambio,
                enabled = habilitado,
                label = { Text(etiqueta, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                singleLine = true,
                isError = error != null,
                visualTransformation = visual,
                leadingIcon = when {
                    prefijo != null -> {
                        { Text(prefijo, style = Tipo.Cuerpo, color = piel.tintaSuave) }
                    }
                    iconoInicial != null -> {
                        { Icon(iconoInicial, contentDescription = null, tint = piel.tintaSuave) }
                    }
                    else -> null
                },
                trailingIcon = iconoClave,
                keyboardOptions = teclado,
                keyboardActions = acciones,
                shape = forma,
                textStyle = Tipo.Cuerpo,
                interactionSource = interaccion,
                colors = TextFieldDefaults.colors(
                    focusedContainerColor = piel.superficie,
                    unfocusedContainerColor = piel.superficie,
                    errorContainerColor = piel.superficie,
                    disabledContainerColor = piel.superficie,
                    focusedIndicatorColor = Color.Transparent,
                    unfocusedIndicatorColor = Color.Transparent,
                    errorIndicatorColor = Color.Transparent,
                    disabledIndicatorColor = Color.Transparent,
                    focusedTextColor = piel.tinta,
                    unfocusedTextColor = piel.tinta,
                    errorTextColor = piel.tinta,
                    disabledTextColor = piel.tinta.copy(alpha = 0.6f),
                    disabledLabelColor = piel.tintaSuave,
                    disabledTrailingIconColor = piel.tintaSuave,
                    cursorColor = piel.acento,
                    errorCursorColor = piel.peligro,
                    focusedLabelColor = piel.tintaSuave,
                    unfocusedLabelColor = piel.tintaSuave,
                    errorLabelColor = piel.peligro,
                    focusedLeadingIconColor = piel.tintaSuave,
                    unfocusedLeadingIconColor = piel.tintaSuave,
                    errorLeadingIconColor = piel.tintaSuave,
                    focusedTrailingIconColor = piel.tintaSuave,
                    unfocusedTrailingIconColor = piel.tintaSuave,
                    errorTrailingIconColor = piel.tintaSuave,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = Alto.Campo)
                    .border(BorderStroke(grosor, colorBorde), forma)
                    .semantics { if (error != null) errorSemantico(error) }
                    .then(alCambiarEnfoque),
            )
        } else {
            Text(
                etiqueta,
                style = Tipo.Secundario,
                color = if (error != null) piel.peligro else piel.tintaSuave,
                modifier = Modifier.padding(bottom = Esp.Mini),
            )
            OutlinedTextField(
                value = valor,
                onValueChange = onCambio,
                enabled = habilitado,
                singleLine = true,
                isError = error != null,
                visualTransformation = visual,
                trailingIcon = iconoClave,
                keyboardOptions = teclado,
                keyboardActions = acciones,
                shape = forma,
                textStyle = Tipo.Cuerpo,
                interactionSource = interaccion,
                colors = OutlinedTextFieldDefaults.colors(
                    focusedContainerColor = piel.superficie,
                    unfocusedContainerColor = piel.superficie,
                    errorContainerColor = piel.superficie,
                    focusedBorderColor = piel.acento,
                    unfocusedBorderColor = piel.tintaSuave.copy(alpha = 0.4f),
                    errorBorderColor = piel.peligro,
                    focusedTextColor = piel.tinta,
                    unfocusedTextColor = piel.tinta,
                    errorTextColor = piel.tinta,
                    disabledTextColor = piel.tinta.copy(alpha = 0.6f),
                    disabledLabelColor = piel.tintaSuave,
                    disabledTrailingIconColor = piel.tintaSuave,
                    cursorColor = piel.acento,
                    errorCursorColor = piel.peligro,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = Alto.Campo)
                    .semantics { if (error != null) errorSemantico(error) }
                    .then(alCambiarEnfoque),
            )
        }
        val textoAbajo = error ?: ayuda
        if (textoAbajo != null) {
            Row(
                Modifier.padding(start = Esp.M, top = Esp.Mini, end = Esp.S),
                verticalAlignment = Alignment.Top,
            ) {
                if (error != null) {
                    Icon(
                        Icons.Outlined.ErrorOutline,
                        contentDescription = null,
                        tint = piel.peligro,
                        modifier = Modifier.padding(top = 2.dp).size(16.dp),
                    )
                    Spacer(Modifier.width(Esp.Mini))
                }
                Text(
                    textoAbajo,
                    style = Tipo.Secundario,
                    color = if (error != null) piel.peligro else piel.tintaSuave,
                )
            }
        }
    }
}

/* ── Celular de México: 10 dígitos, escrito «555 123 4567» ── */

/** Deja solo los dígitos del celular: quita el +52 si se pegó entero y corta a 10. */
fun soloDigitosCelular(texto: String): String {
    val d = texto.filter { it.isDigit() }
    val sinLada = if (d.length == 12 && d.startsWith("52")) d.drop(2) else d
    return sinLada.take(10)
}

/** «5551234567» → «555 123 4567». Lo que ya se escribió se muestra agrupado mientras se escribe. */
fun formatearCelular(digitos: String): String {
    val sb = StringBuilder()
    digitos.forEachIndexed { i, c ->
        if (i == 3 || i == 6) sb.append(' ')
        sb.append(c)
    }
    return sb.toString()
}

/** El valor del campo son solo dígitos; esta transformación los muestra en grupos de 3-3-4. */
object TransformacionCelular : VisualTransformation {
    override fun filter(text: AnnotatedString): TransformedText {
        val d = text.text
        val salida = formatearCelular(d)
        val mapa = object : OffsetMapping {
            override fun originalToTransformed(offset: Int): Int =
                when {
                    offset <= 3 -> offset
                    offset <= 6 -> offset + 1
                    else -> offset + 2
                }.coerceAtMost(salida.length)

            override fun transformedToOriginal(offset: Int): Int =
                when {
                    offset <= 3 -> offset
                    offset <= 7 -> offset - 1
                    else -> offset - 2
                }.coerceIn(0, d.length)
        }
        return TransformedText(AnnotatedString(salida), mapa)
    }
}
