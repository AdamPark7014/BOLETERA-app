package mx.boletera.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.CasillaBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TopBarBT
import mx.boletera.mobile.ui.comun.TransformacionCelular
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.abrirEnNavegador
import mx.boletera.mobile.ui.comun.barrasYTeclado
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.soloDigitosCelular
import mx.boletera.mobile.ui.comun.tecladoVisible

/*
 * Entrar y Crear cuenta. Reglas de esta pantalla (capataz r1, defectos 6 a 22):
 *  - Los botones nunca se apagan: al tocarlos sin datos marcan qué falta, con mensaje y borde rojo.
 *  - Con el teclado abierto se ven el campo activo, su ayuda y el botón (imePadding + bringIntoView),
 *    y el encabezado se compacta.
 *  - El mensaje del servidor (error o aviso) ocupa el lugar de la frase de apoyo: no empuja nada.
 *  - Todo va en múltiplos de 8; los márgenes son los de `Esp`.
 *  - Los campos se validan al salir de cada uno, no todos de golpe.
 *
 * Pendiente (decisión de Adam): «Continuar con Google / Apple». La pared de login se queda: la app
 * necesita cuenta, así que aquí no hay «ver eventos sin cuenta».
 */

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

    /** Mensaje de qué falta en el correo, o `null` si está bien. */
    fun errorCorreo(c: String): String? = when {
        c.isBlank() -> "Escribe tu correo."
        !correoValido(c) -> "Revisa el correo: falta el @ o el dominio."
        else -> null
    }

    fun errorCelular(c: String): String? = when {
        c.isBlank() -> "Escribe tu celular."
        !celularValido(c) -> "El celular lleva 10 dígitos."
        else -> null
    }

    fun errorTexto(c: String, falta: String): String? = if (c.isBlank()) falta else null

    fun errorClaveNueva(c: String): String? = when {
        c.isEmpty() -> "Escribe una contraseña."
        !contrasenaValida(c) -> "Necesita 8 caracteres o más."
        else -> null
    }
}

/** Mensaje del servidor, pintado en la piel. No lleva animación de tamaño: solo cambia de contenido. */
@Composable
private fun BannerBT(texto: String, esError: Boolean) {
    val piel = LocalPiel.current
    val color = if (esError) piel.peligro else piel.exito
    Row(
        Modifier
            .fillMaxWidth()
            .background(color.copy(alpha = 0.14f), RoundedCornerShape(12.dp))
            .border(1.dp, color.copy(alpha = 0.5f), RoundedCornerShape(12.dp))
            .padding(Esp.M - Esp.Mini)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.Top,
    ) {
        Icon(
            if (esError) Icons.Outlined.ErrorOutline else Icons.Outlined.CheckCircle,
            contentDescription = null,
            tint = color,
            modifier = Modifier.size(20.dp),
        )
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Text(texto, style = Tipo.Secundario, color = piel.tinta, modifier = Modifier.weight(1f))
    }
}

/**
 * Zona fija bajo el título: la frase de apoyo o, cuando el servidor contesta, su mensaje.
 * Siempre mide lo mismo (`altoMin`), así un error nunca baja los campos ni el botón.
 */
@Composable
private fun ZonaMensaje(intro: String, ui: AuthUi, compacto: Boolean, altoMin: Dp) {
    val piel = LocalPiel.current
    val mensaje = ui.error ?: ui.aviso
    Box(Modifier.fillMaxWidth().heightIn(min = if (compacto && mensaje == null) 0.dp else altoMin)) {
        Crossfade(targetState = mensaje to (ui.error != null), label = "mensaje") { (texto, esError) ->
            if (texto == null) {
                if (!compacto) Text(intro, style = Tipo.Cuerpo, color = piel.tintaSuave)
            } else {
                BannerBT(texto, esError)
            }
        }
    }
}

/** Entrar: la misma puerta para compradores, promotores y todo el equipo. */
@Composable
fun LoginScreen(
    ui: AuthUi,
    onEntrar: (correo: String, contrasena: String) -> Unit,
    onOlvide: (correo: String) -> Unit,
    onCrearCuenta: () -> Unit,
) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    val compacto = tecladoVisible()
    var correo by rememberSaveable { mutableStateOf("") }
    var contrasena by rememberSaveable { mutableStateOf("") }
    var tocoCorreo by rememberSaveable { mutableStateOf(false) }
    var tocoClave by rememberSaveable { mutableStateOf(false) }
    var avisoOlvide by remember { mutableStateOf<String?>(null) }
    // El mensaje del servidor es del intento anterior: en cuanto la persona corrige algo deja de verse.
    var uiOculto by remember { mutableStateOf<AuthUi?>(null) }
    val uiVisible = if (uiOculto == ui) ui.copy(error = null, aviso = null) else ui
    val enfocarCorreo = remember { FocusRequester() }
    val enfocarClave = remember { FocusRequester() }

    val errCorreo = avisoOlvide ?: if (tocoCorreo) ReglasRegistro.errorCorreo(correo) else null
    val errClave = if (tocoClave) ReglasRegistro.errorTexto(contrasena, "Escribe tu contraseña.") else null

    fun intentar() {
        tocoCorreo = true
        tocoClave = true
        avisoOlvide = null
        uiOculto = null
        when {
            ReglasRegistro.errorCorreo(correo) != null -> enfocarCorreo.requestFocus()
            contrasena.isEmpty() -> enfocarClave.requestFocus()
            else -> {
                foco.clearFocus()
                onEntrar(correo.trim(), contrasena)
            }
        }
    }

    Box(Modifier.fillMaxSize().background(piel.fondo)) {
        Box(
            Modifier
                .fillMaxWidth()
                .height(600.dp)
                .background(
                    // El brillo se apaga en negro antes del borde de la caja: sin línea visible.
                    Brush.radialGradient(
                        0f to Color(0xFF3A2F22),
                        0.55f to Color(0xFF120F0B),
                        1f to piel.fondo,
                        center = Offset(760f, 0f),
                        radius = 1200f,
                    ),
                ),
        )
        BoxWithConstraints(Modifier.fillMaxSize().barrasYTeclado()) {
            val altoDisponible = maxHeight
            Column(
                Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Esp.MargenForma),
            ) {
                // Columna con alto mínimo = pantalla: el pie baja hasta abajo cuando sobra lugar y,
                // si no sobra, simplemente se desplaza con todo lo demás.
                Column(Modifier.fillMaxWidth().heightIn(min = altoDisponible)) {
                    Spacer(Modifier.height(if (compacto) Esp.M else Esp.XXL))
                    if (!compacto) {
                        LogoB()
                        Spacer(Modifier.height(Esp.L))
                    }
                    Text(
                        if (compacto) "Tu lugar te espera" else "Tu lugar\nte espera",
                        style = if (compacto) Tipo.Titulo else Tipo.Display,
                        color = piel.tinta,
                    )
                    Spacer(Modifier.height(Esp.S))
                    ZonaMensaje("Entra para ver y mostrar tus boletos.", uiVisible, compacto, altoMin = Esp.XXL + Esp.L)
                    Spacer(Modifier.height(Esp.M))
                    CampoBT(
                        correo,
                        { correo = it; avisoOlvide = null; uiOculto = ui },
                        "Correo",
                        error = errCorreo,
                        teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                        enfoque = enfocarCorreo,
                        alPerderEnfoque = { tocoCorreo = true },
                    )
                    Spacer(Modifier.height(Esp.M))
                    CampoBT(
                        contrasena,
                        { contrasena = it; uiOculto = ui },
                        "Contraseña",
                        error = errClave,
                        teclado = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                        acciones = KeyboardActions(onDone = { intentar() }),
                        secreto = true,
                        enfoque = enfocarClave,
                        alPerderEnfoque = { tocoClave = true },
                    )
                    TextButton(
                        onClick = {
                            val falta = ReglasRegistro.errorCorreo(correo)
                            if (falta != null) {
                                tocoCorreo = true
                                uiOculto = ui
                                avisoOlvide = "Escribe tu correo y vuelve a tocar «¿Olvidaste tu contraseña?»."
                                enfocarCorreo.requestFocus()
                            } else {
                                foco.clearFocus()
                                uiOculto = null
                                onOlvide(correo)
                            }
                        },
                        // Sin sangría lateral: el texto termina justo en el borde derecho de los campos.
                        contentPadding = PaddingValues(horizontal = 0.dp),
                        modifier = Modifier.align(Alignment.End).heightIn(min = Alto.Toque),
                    ) {
                        Text("¿Olvidaste tu contraseña?", style = Tipo.Secundario.seminegrita(), color = piel.acento)
                    }
                    Spacer(Modifier.height(Esp.S))
                    BotonBT("Entrar", onClick = { intentar() }, cargando = ui.busy)

                    Spacer(Modifier.height(Esp.L))
                    Spacer(Modifier.weight(1f))
                    Row(
                        Modifier.fillMaxWidth().heightIn(min = Alto.Toque),
                        horizontalArrangement = Arrangement.Center,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text("¿Primera vez? ", style = Tipo.Secundario, color = piel.tintaSuave)
                        Box(
                            Modifier
                                .heightIn(min = Alto.Toque)
                                .clickable(role = Role.Button, onClick = onCrearCuenta)
                                .padding(horizontal = Esp.Mini),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text("Crea tu cuenta", style = Tipo.Secundario.seminegrita(), color = piel.acento)
                        }
                    }
                    Spacer(Modifier.height(Esp.M))
                }
            }
        }
    }
}

@Composable
private fun LogoB() {
    val piel = LocalPiel.current
    Box(
        Modifier.size(56.dp).background(piel.acento, RoundedCornerShape(Radio.Campo)),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            "B",
            fontFamily = Fuentes.Titulos,
            fontSize = 34.sp,
            color = piel.sobreAcento,
            fontWeight = FontWeight.Black,
        )
    }
}

/**
 * Crear cuenta en dos pasos, como las boleteras grandes: primero quién eres y cómo
 * te contactamos (correo y celular), luego contraseña y aceptar términos.
 * La barra de arriba y el botón de abajo quedan fijos; solo los campos se desplazan.
 */
@Composable
fun RegistroScreen(
    ui: AuthUi,
    onCrear: (nombre: String, apellido: String, correo: String, celular: String, contrasena: String, preventas: Boolean) -> Unit,
    onVolver: () -> Unit,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val foco = LocalFocusManager.current
    val compacto = tecladoVisible()
    var paso by rememberSaveable { mutableIntStateOf(1) }
    var nombre by rememberSaveable { mutableStateOf("") }
    var apellido by rememberSaveable { mutableStateOf("") }
    var correo by rememberSaveable { mutableStateOf("") }
    var celular by rememberSaveable { mutableStateOf("") } // solo dígitos; el campo los muestra 3-3-4
    var contrasena by rememberSaveable { mutableStateOf("") }
    var terminos by rememberSaveable { mutableStateOf(false) }
    var preventas by rememberSaveable { mutableStateOf(false) }
    var tocoNombre by rememberSaveable { mutableStateOf(false) }
    var tocoApellido by rememberSaveable { mutableStateOf(false) }
    var tocoCorreo by rememberSaveable { mutableStateOf(false) }
    var tocoCelular by rememberSaveable { mutableStateOf(false) }
    var tocoClave by rememberSaveable { mutableStateOf(false) }
    var intentoTerminos by rememberSaveable { mutableStateOf(false) }
    val enfocarNombre = remember { FocusRequester() }
    val enfocarApellido = remember { FocusRequester() }
    val enfocarCorreo = remember { FocusRequester() }
    val enfocarCelular = remember { FocusRequester() }
    val enfocarClave = remember { FocusRequester() }

    val errNombre = if (tocoNombre) ReglasRegistro.errorTexto(nombre, "Escribe tu nombre.") else null
    val errApellido = if (tocoApellido) ReglasRegistro.errorTexto(apellido, "Escribe tu apellido.") else null
    val errCorreo = if (tocoCorreo) ReglasRegistro.errorCorreo(correo) else null
    val errCelular = if (tocoCelular) ReglasRegistro.errorCelular(celular) else null
    val errClave = if (tocoClave) ReglasRegistro.errorClaveNueva(contrasena) else null
    val errTerminos = if (intentoTerminos && !terminos) "Acepta los términos para crear tu cuenta." else null

    // El error del servidor habla de lo que se envió: en cuanto la persona cambia algo, deja de verse.
    val firmaActual = listOf(nombre, apellido, correo, celular, contrasena, terminos.toString(), preventas.toString())
    var firmaDelError by remember { mutableStateOf<List<String>?>(null) }
    LaunchedEffect(ui.error, ui.aviso) { firmaDelError = firmaActual }
    val uiVisible = if ((ui.error != null || ui.aviso != null) && firmaDelError != firmaActual) ui.copy(error = null, aviso = null) else ui

    BackHandler(enabled = paso == 2) { paso = 1 }

    fun continuar() {
        tocoNombre = true; tocoApellido = true; tocoCorreo = true; tocoCelular = true
        when {
            nombre.isBlank() -> enfocarNombre.requestFocus()
            apellido.isBlank() -> enfocarApellido.requestFocus()
            ReglasRegistro.errorCorreo(correo) != null -> enfocarCorreo.requestFocus()
            ReglasRegistro.errorCelular(celular) != null -> enfocarCelular.requestFocus()
            else -> {
                foco.clearFocus()
                paso = 2
            }
        }
    }

    fun crear() {
        tocoClave = true
        intentoTerminos = true
        when {
            !ReglasRegistro.contrasenaValida(contrasena) -> enfocarClave.requestFocus()
            !terminos -> foco.clearFocus()
            else -> {
                foco.clearFocus()
                onCrear(nombre.trim(), apellido.trim(), correo.trim(), celular, contrasena, preventas)
            }
        }
    }

    Column(Modifier.fillMaxSize().background(piel.fondo).barrasYTeclado()) {
        TopBarBT(
            titulo = if (paso == 1) "Crea tu cuenta" else "Protege tu cuenta",
            subtitulo = "Paso $paso de 2",
            onAtras = { if (paso == 2) paso = 1 else onVolver() },
            compacto = compacto,
            margen = Esp.MargenForma,
        )
        Row(
            Modifier.fillMaxWidth().padding(horizontal = Esp.MargenForma, vertical = Esp.S),
            horizontalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            repeat(2) { i ->
                Box(
                    Modifier
                        .weight(1f)
                        .height(4.dp)
                        .background(if (i < paso) piel.acento else piel.borde, RoundedCornerShape(2.dp)),
                )
            }
        }
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Esp.MargenForma),
        ) {
            Spacer(Modifier.height(Esp.S))
            ZonaMensaje(
                intro = if (paso == 1) "Tus boletos quedan en tu perfil y los ves en cualquier teléfono."
                else "Con esta contraseña entras desde cualquier teléfono.",
                ui = uiVisible,
                compacto = compacto,
                altoMin = Esp.XXL + Esp.M,
            )
            Spacer(Modifier.height(Esp.M))
            if (paso == 1) {
                Row(horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                    CampoBT(
                        nombre, { nombre = it }, "Nombre", Modifier.weight(1f),
                        error = errNombre,
                        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                        enfoque = enfocarNombre,
                        alPerderEnfoque = { tocoNombre = true },
                    )
                    CampoBT(
                        apellido, { apellido = it }, "Apellido", Modifier.weight(1f),
                        error = errApellido,
                        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Next),
                        enfoque = enfocarApellido,
                        alPerderEnfoque = { tocoApellido = true },
                    )
                }
                Spacer(Modifier.height(Esp.M))
                CampoBT(
                    correo, { correo = it }, "Correo",
                    error = errCorreo,
                    ayuda = "Ahí te llegan tus boletos y recibos.",
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Next),
                    enfoque = enfocarCorreo,
                    alPerderEnfoque = { tocoCorreo = true },
                )
                Spacer(Modifier.height(Esp.M))
                Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    // +52 fijo, con el mismo borde y esquina que los campos: se lee como parte del campo.
                    Box(
                        Modifier
                            .height(Alto.Campo)
                            .background(piel.superficie, RoundedCornerShape(Radio.Campo))
                            .border(1.dp, piel.tintaSuave.copy(alpha = 0.4f), RoundedCornerShape(Radio.Campo))
                            .padding(horizontal = Esp.M),
                        contentAlignment = Alignment.Center,
                    ) { Text("+52", style = Tipo.Cuerpo.seminegrita(), color = piel.tinta) }
                    CampoBT(
                        celular, { celular = soloDigitosCelular(it) }, "Celular", Modifier.weight(1f),
                        error = errCelular,
                        ayuda = "Para avisarte de cambios en tu evento.",
                        teclado = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
                        acciones = KeyboardActions(onDone = { foco.clearFocus() }),
                        transformacion = TransformacionCelular,
                        enfoque = enfocarCelular,
                        alPerderEnfoque = { tocoCelular = true },
                    )
                }
            } else {
                CampoBT(
                    contrasena, { contrasena = it }, "Contraseña",
                    error = errClave,
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    acciones = KeyboardActions(onDone = { foco.clearFocus() }),
                    secreto = true,
                    enfoque = enfocarClave,
                    alPerderEnfoque = { tocoClave = true },
                )
                val cumple = ReglasRegistro.contrasenaValida(contrasena)
                Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = Esp.M, top = Esp.S)) {
                    Icon(
                        if (cumple) Icons.Outlined.CheckCircle else Icons.Outlined.RadioButtonUnchecked,
                        contentDescription = null,
                        tint = if (cumple) piel.exito else piel.tintaSuave,
                        modifier = Modifier.size(16.dp),
                    )
                    Spacer(Modifier.width(Esp.S))
                    Text(
                        "8 caracteres o más",
                        style = Tipo.Secundario,
                        color = if (cumple) piel.exito else piel.tintaSuave,
                    )
                }
                Spacer(Modifier.height(Esp.L))
                val enlace = TextLinkStyles(
                    SpanStyle(color = piel.acento, fontWeight = FontWeight.SemiBold, textDecoration = TextDecoration.Underline),
                )
                val textoTerminos = remember(piel) {
                    buildAnnotatedString {
                        append("Acepto los ")
                        withLink(
                            LinkAnnotation.Clickable("terminos", enlace) {
                                abrirEnNavegador(contexto, Legal.url(Legal.RUTA_TERMINOS))
                            },
                        ) { append("términos") }
                        append(" y el ")
                        withLink(
                            LinkAnnotation.Clickable("privacidad", enlace) {
                                abrirEnNavegador(contexto, Legal.url(Legal.RUTA_PRIVACIDAD))
                            },
                        ) { append("aviso de privacidad") }
                        append(".")
                    }
                }
                CasillaBT(terminos, { terminos = it }, textoTerminos, error = errTerminos)
                CasillaBT(preventas, { preventas = it }, "Avísame de preventas de mis artistas.")
            }
            Spacer(Modifier.height(Esp.M))
        }
        Box(Modifier.padding(horizontal = Esp.MargenForma).padding(top = Esp.S, bottom = Esp.M)) {
            if (paso == 1) {
                BotonBT("Continuar", onClick = { continuar() })
            } else {
                BotonBT("Crear cuenta", onClick = { crear() }, cargando = ui.busy)
            }
        }
    }
}
