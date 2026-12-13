package mx.boletera.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Lo que la pantalla de acceso necesita saber del ViewModel. */
data class AuthUi(
    val busy: Boolean = false,
    val error: String? = null,
    val aviso: String? = null,
)

/** Validación local del alta; el servidor repite cada regla (auth.service validateRegistration). */
object ReglasRegistro {
    fun correoValido(c: String) = Regex("^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$").matches(c.trim())
    fun celularValido(c: String) = c.filter { it.isDigit() }.let { it.length == 10 || (it.length == 12 && it.startsWith("52")) }
    fun contrasenaValida(c: String) = c.length in 8..128
}

@Composable
private fun campoColores() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = Marca.Dorado,
    unfocusedBorderColor = Color(0xFF3A3A3A),
    focusedContainerColor = Color(0xFF141414),
    unfocusedContainerColor = Color(0xFF141414),
    focusedTextColor = Marca.Tinta,
    unfocusedTextColor = Marca.Tinta,
    cursorColor = Marca.Dorado,
    focusedLabelColor = Marca.DoradoSuave,
    unfocusedLabelColor = Marca.TintaSuave,
)

@Composable
private fun Campo(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    modifier: Modifier = Modifier,
    teclado: KeyboardOptions = KeyboardOptions.Default,
    secreto: Boolean = false,
    error: String? = null,
    ayuda: String? = null,
) {
    var ver by remember { mutableStateOf(false) }
    OutlinedTextField(
        value = valor,
        onValueChange = onCambio,
        label = { Text(etiqueta, fontSize = 15.sp) },
        singleLine = true,
        isError = error != null,
        supportingText = (error ?: ayuda)?.let { { Text(it, fontSize = 13.sp) } },
        visualTransformation = if (secreto && !ver) PasswordVisualTransformation() else VisualTransformation.None,
        trailingIcon = if (secreto) {
            {
                IconButton(onClick = { ver = !ver }) {
                    Icon(
                        if (ver) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility,
                        contentDescription = if (ver) "Ocultar contraseña" else "Ver contraseña",
                        tint = Marca.TintaSuave,
                    )
                }
            }
        } else null,
        keyboardOptions = teclado,
        shape = RoundedCornerShape(12.dp),
        colors = campoColores(),
        textStyle = LocalTextStyle.current.copy(fontSize = 16.sp),
        modifier = modifier.fillMaxWidth(),
    )
}

@Composable
private fun BotonPrincipal(texto: String, busy: Boolean, habilitado: Boolean = true, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        enabled = habilitado && !busy,
        modifier = Modifier.fillMaxWidth().height(56.dp),
        shape = RoundedCornerShape(14.dp),
        colors = ButtonDefaults.buttonColors(
            containerColor = Marca.Dorado,
            contentColor = Marca.Negro,
            disabledContainerColor = Color(0xFF3A3328),
            disabledContentColor = Marca.TintaSuave,
        ),
    ) {
        if (busy) {
            CircularProgressIndicator(Modifier.size(22.dp), color = Marca.Negro, strokeWidth = 2.dp)
        } else {
            Text(texto, fontSize = 17.sp, fontWeight = FontWeight.Bold)
        }
    }
}

@Composable
private fun Aviso(texto: String?, color: Color) {
    if (texto == null) return
    Text(
        texto,
        color = color,
        fontSize = 15.sp,
        modifier = Modifier
            .fillMaxWidth()
            .background(color.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
            .padding(12.dp),
    )
}

/** Entrar: la misma puerta para compradores, promotores y todo el equipo. */
@Composable
fun LoginScreen(
    ui: AuthUi,
    onEntrar: (correo: String, contrasena: String) -> Unit,
    onOlvide: (correo: String) -> Unit,
    onCrearCuenta: () -> Unit,
) {
    var correo by rememberSaveable { mutableStateOf("") }
    var contrasena by rememberSaveable { mutableStateOf("") }
    val puede = ReglasRegistro.correoValido(correo) && contrasena.isNotEmpty()

    Box(Modifier.fillMaxSize().background(Marca.Negro)) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(600.dp)
                .background(
                    // El brillo se apaga en negro antes del borde de la caja: sin línea visible.
                    Brush.radialGradient(
                        0f to Color(0xFF3A2F22),
                        0.55f to Color(0xFF120F0B),
                        1f to Marca.Negro,
                        center = Offset(760f, 0f),
                        radius = 1200f,
                    ),
                ),
        )
        Column(
            Modifier
                .fillMaxSize()
                .statusBarsPadding()
                .navigationBarsPadding()
                .imePadding()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 28.dp),
        ) {
            Spacer(Modifier.height(48.dp))
            Box(
                Modifier.size(56.dp).background(Marca.Dorado, RoundedCornerShape(14.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Text("B", fontFamily = Fuentes.Titulos, fontSize = 34.sp, color = Marca.Negro, fontWeight = FontWeight.Black)
            }
            Spacer(Modifier.height(20.dp))
            Text(
                "Tu lugar\nte espera",
                fontFamily = Fuentes.Titulos,
                fontSize = 50.sp,
                lineHeight = 48.sp,
                fontWeight = FontWeight.Black,
                color = Marca.Tinta,
            )
            Spacer(Modifier.height(12.dp))
            Text(
                "Entra con tu cuenta. Compradores, promotores y equipo usan la misma app.",
                color = Marca.TintaSuave,
                fontSize = 16.sp,
                lineHeight = 23.sp,
            )
            Spacer(Modifier.height(28.dp))
            Campo(
                correo, { correo = it }, "Correo",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
            )
            Spacer(Modifier.height(10.dp))
            Campo(
                contrasena, { contrasena = it }, "Contraseña",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                secreto = true,
            )
            TextButton(
                onClick = { onOlvide(correo) },
                modifier = Modifier.align(Alignment.End).heightIn(min = 48.dp),
            ) { Text("¿Olvidaste tu contraseña?", color = Marca.DoradoSuave, fontSize = 15.sp) }
            Aviso(ui.error, Marca.Peligro)
            Aviso(ui.aviso, Marca.Exito)
            if (ui.error != null || ui.aviso != null) Spacer(Modifier.height(12.dp))
            BotonPrincipal("Entrar", ui.busy, puede) { onEntrar(correo.trim(), contrasena) }
            Spacer(Modifier.height(40.dp))
            Row(
                Modifier.fillMaxWidth().heightIn(min = 48.dp),
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("¿Primera vez? ", color = Marca.TintaSuave, fontSize = 15.sp)
                Text(
                    "Crea tu cuenta",
                    color = Marca.DoradoSuave,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier
                        .clickable(role = Role.Button, onClick = onCrearCuenta)
                        .padding(vertical = 12.dp, horizontal = 4.dp),
                )
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

/**
 * Crear cuenta en dos pasos, como las boleteras grandes: primero quién eres y cómo
 * te contactamos (correo y celular), luego contraseña y aceptar términos.
 */
@Composable
fun RegistroScreen(
    ui: AuthUi,
    onCrear: (nombre: String, apellido: String, correo: String, celular: String, contrasena: String, preventas: Boolean) -> Unit,
    onVolver: () -> Unit,
) {
    var paso by rememberSaveable { mutableIntStateOf(1) }
    var nombre by rememberSaveable { mutableStateOf("") }
    var apellido by rememberSaveable { mutableStateOf("") }
    var correo by rememberSaveable { mutableStateOf("") }
    var celular by rememberSaveable { mutableStateOf("") }
    var contrasena by rememberSaveable { mutableStateOf("") }
    var terminos by rememberSaveable { mutableStateOf(false) }
    var preventas by rememberSaveable { mutableStateOf(false) }
    var intento by rememberSaveable { mutableStateOf(false) }

    val errCorreo = if (intento && !ReglasRegistro.correoValido(correo)) "Escribe un correo válido." else null
    val errCel = if (intento && !ReglasRegistro.celularValido(celular)) "El celular lleva 10 dígitos." else null
    val errNombre = if (intento && nombre.isBlank()) "Escribe tu nombre." else null
    val errApellido = if (intento && apellido.isBlank()) "Escribe tu apellido." else null

    Column(
        Modifier
            .fillMaxSize()
            .background(Marca.Negro)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        Row(
            Modifier.fillMaxWidth().padding(start = 8.dp, end = 28.dp, top = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            IconButton(onClick = { if (paso == 2) paso = 1 else onVolver() }, modifier = Modifier.size(48.dp)) {
                Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Volver", tint = Marca.Tinta)
            }
            Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                repeat(2) { i ->
                    Box(
                        Modifier
                            .weight(1f)
                            .height(4.dp)
                            .background(if (i < paso) Marca.Dorado else Marca.Borde, RoundedCornerShape(2.dp)),
                    )
                }
            }
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 28.dp),
        ) {
            Spacer(Modifier.height(16.dp))
            Text(
                "PASO $paso DE 2",
                color = Marca.DoradoSuave,
                fontSize = 13.sp,
                letterSpacing = 1.5.sp,
                fontWeight = FontWeight.SemiBold,
            )
            Text(
                if (paso == 1) "Crea tu cuenta" else "Protege tu cuenta",
                fontFamily = Fuentes.Titulos,
                fontSize = 42.sp,
                fontWeight = FontWeight.Black,
                color = Marca.Tinta,
            )
            Text(
                if (paso == 1) "Tus boletos quedan en tu perfil y los ves en cualquier teléfono."
                else "Con esta contraseña entras desde cualquier teléfono.",
                color = Marca.TintaSuave,
                fontSize = 15.sp,
                lineHeight = 22.sp,
            )
            Spacer(Modifier.height(20.dp))
            if (paso == 1) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Campo(
                        nombre, { nombre = it }, "Nombre", Modifier.weight(1f),
                        KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                        error = errNombre,
                    )
                    Campo(
                        apellido, { apellido = it }, "Apellido", Modifier.weight(1f),
                        KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                        error = errApellido,
                    )
                }
                Spacer(Modifier.height(6.dp))
                Campo(
                    correo, { correo = it }, "Correo",
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    error = errCorreo,
                    ayuda = "Ahí te llegan tus boletos y recibos.",
                )
                Spacer(Modifier.height(6.dp))
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Box(
                        Modifier
                            .padding(top = 8.dp)
                            .height(56.dp)
                            .background(Color(0xFF141414), RoundedCornerShape(12.dp))
                            .padding(horizontal = 14.dp),
                        contentAlignment = Alignment.Center,
                    ) { Text("+52", color = Marca.Tinta, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
                    Campo(
                        celular, { v -> celular = v.filter { it.isDigit() || it == ' ' }.take(14) }, "Celular",
                        Modifier.weight(1f),
                        KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
                        error = errCel,
                        ayuda = "Para avisarte de cambios en tu evento.",
                    )
                }
            } else {
                Campo(
                    contrasena, { contrasena = it }, "Contraseña",
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    secreto = true,
                )
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(top = 2.dp)) {
                    Icon(
                        Icons.Outlined.CheckCircle,
                        contentDescription = null,
                        tint = if (ReglasRegistro.contrasenaValida(contrasena)) Marca.Exito else Marca.TintaSuave,
                        modifier = Modifier.size(16.dp),
                    )
                    Spacer(Modifier.width(6.dp))
                    Text(
                        "8 caracteres o más",
                        fontSize = 14.sp,
                        color = if (ReglasRegistro.contrasenaValida(contrasena)) Marca.Exito else Marca.TintaSuave,
                    )
                }
                Spacer(Modifier.height(18.dp))
                Casilla(terminos, { terminos = it }, "Acepto los términos y el aviso de privacidad.")
                Casilla(preventas, { preventas = it }, "Avísame de preventas de mis artistas.")
            }
            Spacer(Modifier.height(16.dp))
            Aviso(ui.error, Marca.Peligro)
        }
        Column(Modifier.padding(horizontal = 28.dp, vertical = 16.dp)) {
            if (paso == 1) {
                BotonPrincipal("Continuar", busy = false) {
                    intento = true
                    if (nombre.isNotBlank() && apellido.isNotBlank() &&
                        ReglasRegistro.correoValido(correo) && ReglasRegistro.celularValido(celular)
                    ) {
                        paso = 2
                    }
                }
            } else {
                BotonPrincipal(
                    "Crear cuenta",
                    ui.busy,
                    habilitado = terminos && ReglasRegistro.contrasenaValida(contrasena),
                ) { onCrear(nombre.trim(), apellido.trim(), correo.trim(), celular, contrasena, preventas) }
            }
        }
    }
}

@Composable
private fun Casilla(marcada: Boolean, onCambio: (Boolean) -> Unit, texto: String) {
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 52.dp)
            .clickable(role = Role.Checkbox) { onCambio(!marcada) },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Checkbox(
            checked = marcada,
            onCheckedChange = onCambio,
            colors = CheckboxDefaults.colors(
                checkedColor = Marca.Dorado,
                uncheckedColor = Marca.TintaSuave,
                checkmarkColor = Marca.Negro,
            ),
        )
        Text(texto, color = Marca.TintaSuave, fontSize = 15.sp, lineHeight = 21.sp)
    }
}
