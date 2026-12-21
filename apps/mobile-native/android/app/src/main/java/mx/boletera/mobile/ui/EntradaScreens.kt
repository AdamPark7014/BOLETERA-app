package mx.boletera.mobile.ui

import android.content.Intent
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.autofill.AutofillNode
import androidx.compose.ui.autofill.AutofillType
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalAutofill
import androidx.compose.ui.platform.LocalAutofillTree
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CodigoUi
import mx.boletera.mobile.data.ErrorCodigo
import mx.boletera.mobile.data.ReglasAlta
import mx.boletera.mobile.data.ReglasCodigo
import mx.boletera.mobile.data.SesionVencidaInfo
import mx.boletera.mobile.data.textoDeSesionVencida
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.AvatarBT
import mx.boletera.mobile.ui.comun.colorDeAvatar
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.BotonGoogle
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.CasillaBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.SeparadorO
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.abrirEnNavegador
import mx.boletera.mobile.ui.comun.animacionesActivas
import mx.boletera.mobile.ui.comun.barrasYTeclado
import mx.boletera.mobile.ui.comun.destello
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tecladoVisible
import androidx.compose.ui.text.font.FontFamily

/*
 * Entrada del comprador, v2 (Adam, 20-12-2026): se entra SIN contraseña con un código de 6 dígitos al correo.
 *
 *   Entrar (correo → Continuar)  →  Código (6 dígitos, autollenado, reenviar a los 45 s)  →  la app
 *   Crear cuenta (nombre completo + correo; el celular se pide al primer pago)  →  Código
 *   Contraseña, Google y «¿Olvidaste tu contraseña?» siguen ahí como camino secundario.
 *
 * Cada pantalla tiene UN solo botón relleno (el dorado) y va fijo abajo; todo lo demás es texto o contorno. Con el teclado
 * arriba el encabezado se reduce a la placa; con letra 2.0 se esconde la frase de apoyo y el contenido se desplaza.
 */

private enum class Modo { ENTRAR, CLAVE, CREAR }

/** Entrada del comprador: el estado de cada paso vive en el ViewModel; aquí solo se elige la pantalla. */
@Composable
fun EntradaComprador(
    ui: AuthUi,
    codigo: CodigoUi,
    olvideEnviado: String?,
    vencida: SesionVencidaInfo?,
    googleDisponible: Boolean,
    onPedirCodigo: (correo: String) -> Unit,
    onVerificar: (codigo: String) -> Unit,
    onReenviar: () -> Unit,
    onVolverDeCodigo: () -> Unit,
    onCrear: (nombreCompleto: String, correo: String, preventas: Boolean) -> Unit,
    onEntrarConClave: (correo: String, contrasena: String) -> Unit,
    onOlvide: (correo: String) -> Unit,
    onVolverDeOlvide: () -> Unit,
    onGoogle: () -> Unit,
    onOtraCuenta: () -> Unit,
    onLimpiar: () -> Unit,
) {
    var modoGuardado by rememberSaveable { mutableStateOf(Modo.ENTRAR.name) }
    val modo = Modo.valueOf(modoGuardado)
    var otraCuenta by rememberSaveable { mutableStateOf(false) }
    val vieneVencida = vencida != null && vencida.correo != null && !otraCuenta
    val pendiente = codigo.pendiente

    when {
        pendiente != null -> {
            BackHandler { onVolverDeCodigo() }
            PantallaCodigo(codigo, pendiente.correo, pendiente.enviadoEnMs, pendiente.deAlta, onVerificar, onReenviar, onVolverDeCodigo)
        }
        olvideEnviado != null -> {
            BackHandler { onVolverDeOlvide() }
            PantallaOlvideEnviado(olvideEnviado, onReenviar = { onOlvide(olvideEnviado) }, onVolver = onVolverDeOlvide)
        }
        vieneVencida -> PantallaSesionVencida(
            ui = ui,
            vencida = vencida!!,
            googleDisponible = googleDisponible,
            onCodigo = { onPedirCodigo(vencida.correo!!) },
            onClave = { otraCuenta = true; modoGuardado = Modo.CLAVE.name },
            onGoogle = onGoogle,
            onOtra = { otraCuenta = true; onOtraCuenta() },
        )
        modo == Modo.CREAR -> {
            BackHandler { modoGuardado = Modo.ENTRAR.name; onLimpiar() }
            PantallaCrear(
                ui = ui,
                googleDisponible = googleDisponible,
                onCrear = onCrear,
                onVolver = { modoGuardado = Modo.ENTRAR.name; onLimpiar() },
                onGoogle = onGoogle,
            )
        }
        else -> PantallaEntrar(
            ui = ui,
            conClave = modo == Modo.CLAVE,
            googleDisponible = googleDisponible,
            correoInicial = vencida?.correo.orEmpty(),
            onCodigo = onPedirCodigo,
            onClave = onEntrarConClave,
            onOlvide = onOlvide,
            onCambiarModo = { modoGuardado = if (modo == Modo.CLAVE) Modo.ENTRAR.name else Modo.CLAVE.name; onLimpiar() },
            onCrear = { modoGuardado = Modo.CREAR.name; onLimpiar() },
            onGoogle = onGoogle,
        )
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Arranque de la marca (SISTEMA-V2 «Splash»): negro con un halo dorado muy tenue, la placa entra al 92 → 100 % en 480 ms,
 * un destello la cruza una vez y todo se va en 200 ms. Sin texto ni barra. Un toque lo salta. Con animaciones apagadas
 * en el teléfono no se enseña: la app abre directo.
 */
@Composable
fun SplashMarca(onTerminar: () -> Unit) {
    val animar = animacionesActivas()
    val bt = LocalBt.current
    val escala = remember { Animatable(0.92f) }
    val alfa = remember { Animatable(0f) }
    val barrido = remember { Animatable(0f) }
    val salida = remember { Animatable(1f) }
    LaunchedEffect(Unit) {
        if (!animar) {
            onTerminar()
            return@LaunchedEffect
        }
        coroutineScope {
            launch { escala.animateTo(1f, tween(480, easing = FastOutSlowInEasing)) }
            launch { alfa.animateTo(1f, tween(480)) }
        }
        barrido.animateTo(1f, tween(700))
        delay(120)
        salida.animateTo(0f, tween(200))
        onTerminar()
    }
    BoxWithConstraints(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .alpha(salida.value)
            .clickable(interactionSource = remember { MutableInteractionSource() }, indication = null) { onTerminar() },
    ) {
        Canvas(Modifier.fillMaxSize()) {
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(bt.gold.copy(alpha = 0.08f), Color.Transparent),
                    center = Offset(size.width / 2f, size.height * 0.46f),
                    radius = size.width * 0.8f,
                ),
                radius = size.width * 0.8f,
                center = Offset(size.width / 2f, size.height * 0.46f),
            )
        }
        val anchoPantalla = this.maxWidth
        val altoPantalla = this.maxHeight
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            // El centro de la placa queda al 46 % de la altura: se baja desde arriba la mitad de lo que mide la placa.
            val ancho = anchoPantalla * 0.44f
            val alto = ancho * 0.8f
            PlacaMarca(
                ancho,
                Modifier
                    .padding(top = altoPantalla * 0.46f - alto / 2f)
                    .scale(escala.value)
                    .alpha(alfa.value)
                    .destello({ barrido.value }, color = bt.gold, intensidad = 0.55f),
            )
        }
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Marco común
// ---------------------------------------------------------------------------------------------------------------------

/**
 * El marco de las pantallas de entrada: zona de marca arriba (se reduce con el teclado) y una hoja de 28 dp de esquina con
 * un filo dorado al 20 % arriba. Lo que se desplaza va en `contenido`; el botón principal va fijo abajo en `accion`.
 */
@Composable
private fun MarcoEntrada(
    atras: (() -> Unit)?,
    progreso: Float? = null,
    marca: @Composable ColumnScope.(compacto: Boolean, grande: Boolean) -> Unit,
    accion: @Composable ColumnScope.() -> Unit,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    val compacto = tecladoVisible()
    val grande = letraGrande()
    val forma = RoundedCornerShape(topStart = Radio.Hoja, topEnd = Radio.Hoja)
    // El botón va FIJO abajo solo si, con la letra que trae el teléfono, sobra sitio para los campos (misma regla que
    // `LoginScreen`). Con letra grande o poco alto TODA la página se desplaza: la marca, los campos y el botón; así la barra de
    // abajo ya no se come el campo del correo.
    val alto = LocalConfiguration.current.screenHeightDp.toFloat()
    val escalaLetra = LocalDensity.current.fontScale
    val botonFijo = Adaptable.botonDeFormularioFijo(alto, escalaLetra, conEnlace = true)
    val calorDelEncabezado: @Composable () -> Unit = {
        // Calor del encabezado: un degradado dorado muy tenue que se pierde hacia el fondo.
        Box(
            Modifier
                .fillMaxWidth()
                .height(360.dp)
                .background(Brush.verticalGradient(listOf(bt.goldWash.copy(alpha = if (piel.oscura) 0.42f else 0.9f), Color.Transparent))),
        )
    }
    val cabecera: @Composable ColumnScope.() -> Unit = {
        Row(Modifier.fillMaxWidth().height(Alto.Toque), verticalAlignment = Alignment.CenterVertically) {
            if (atras != null) {
                Box(
                    Modifier
                        .size(Alto.Toque)
                        .clickable(role = Role.Button, onClick = atras)
                        .semantics { contentDescription = "Atrás" },
                    contentAlignment = Alignment.Center,
                ) { Icon(Ph.ArrowLeft, null, tint = piel.tinta, modifier = Modifier.size(24.dp)) }
            }
        }
        if (progreso != null) {
            Box(Modifier.fillMaxWidth().padding(horizontal = Esp.L).height(3.dp).clip(CircleShape).background(piel.borde)) {
                Box(Modifier.fillMaxWidth(progreso).height(3.dp).background(piel.acento))
            }
        }
        Column(Modifier.fillMaxWidth().padding(horizontal = Esp.L), horizontalAlignment = Alignment.CenterHorizontally) {
            marca(compacto, grande)
        }
    }
    Box(Modifier.fillMaxSize().background(piel.fondo)) {
        calorDelEncabezado()
        if (botonFijo) {
            Column(Modifier.fillMaxSize().barrasYTeclado(), horizontalAlignment = Alignment.CenterHorizontally) {
                cabecera()
                Column(
                    Modifier
                        .weight(1f)
                        .widthIn(max = 560.dp)
                        .fillMaxWidth()
                        .padding(top = if (compacto) Esp.S else Esp.M)
                        .clip(forma)
                        .background(piel.superficie.copy(alpha = if (piel.oscura) 0.6f else 0.9f))
                        .border(1.dp, bt.gold.copy(alpha = 0.2f), forma),
                ) {
                    Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Esp.L).padding(top = Esp.L),
                        content = contenido,
                    )
                    Column(Modifier.fillMaxWidth().padding(horizontal = Esp.L).padding(top = Esp.S, bottom = Esp.M), content = accion)
                }
            }
        } else {
            Column(
                Modifier.fillMaxSize().barrasYTeclado().verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                cabecera()
                Column(
                    Modifier
                        .widthIn(max = 560.dp)
                        .fillMaxWidth()
                        .padding(top = if (compacto) Esp.S else Esp.M)
                        .clip(forma)
                        .background(piel.superficie.copy(alpha = if (piel.oscura) 0.6f else 0.9f))
                        .border(1.dp, bt.gold.copy(alpha = 0.2f), forma)
                        .padding(horizontal = Esp.L)
                        .padding(top = Esp.L, bottom = Esp.XL),
                ) {
                    contenido()
                    Spacer(Modifier.height(Esp.M))
                    accion()
                }
            }
        }
    }
}

/** La placa de la marca, un titular y una línea. Con el teclado arriba queda solo la placa; con letra grande, placa y titular. */
@Composable
private fun ColumnScope.ZonaDeMarca(compacto: Boolean, grande: Boolean, titular: String, linea: String?) {
    val piel = LocalPiel.current
    PlacaMarca(if (compacto) 56.dp else if (grande) 80.dp else 112.dp)
    if (!compacto) {
        Spacer(Modifier.height(Esp.M))
        Text(titular, style = Tipo.Grande, color = piel.tinta, textAlign = TextAlign.Center)
        if (linea != null && !grande) {
            Spacer(Modifier.height(Esp.Mini))
            Text(linea, style = Tipo.Secundario, color = piel.tintaSuave, textAlign = TextAlign.Center)
        }
    }
}

@Composable
private fun MensajeDeEntrada(texto: String, esError: Boolean) {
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
        Icon(if (esError) Ph.WarningCircle else Ph.CheckCircle, null, tint = color, modifier = Modifier.size(20.dp))
        Spacer(Modifier.size(Esp.S + Esp.Mini))
        Text(texto, style = Tipo.Secundario, color = piel.tinta, modifier = Modifier.weight(1f))
    }
}

/** Enlace de una línea: «¿Primera vez? Crea tu cuenta». Con letra grande baja de renglón sin cortarse. */
@Composable
private fun PieDeEntrada(pregunta: String, accion: String, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val texto = buildAnnotatedString {
        withStyle(SpanStyle(color = piel.tintaSuave)) { append("$pregunta ") }
        withStyle(SpanStyle(color = piel.acento, fontWeight = FontWeight.SemiBold)) { append(accion) }
    }
    Box(
        Modifier.fillMaxWidth().heightIn(min = Alto.Toque).clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Text(texto, style = Tipo.Secundario, textAlign = TextAlign.Center) }
}

// ---------------------------------------------------------------------------------------------------------------------
// Entrar
// ---------------------------------------------------------------------------------------------------------------------

@Composable
private fun PantallaEntrar(
    ui: AuthUi,
    conClave: Boolean,
    googleDisponible: Boolean,
    correoInicial: String,
    onCodigo: (String) -> Unit,
    onClave: (String, String) -> Unit,
    onOlvide: (String) -> Unit,
    onCambiarModo: () -> Unit,
    onCrear: () -> Unit,
    onGoogle: () -> Unit,
) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    val compacto = tecladoVisible()
    var correo by rememberSaveable { mutableStateOf(correoInicial) }
    var clave by rememberSaveable { mutableStateOf("") }
    var toco by rememberSaveable { mutableStateOf(false) }
    var tocoClave by rememberSaveable { mutableStateOf(false) }
    // El mensaje del servidor es del intento anterior: en cuanto se corrige algo deja de verse.
    var oculto by remember { mutableStateOf<AuthUi?>(null) }
    val visible = if (oculto == ui) ui.copy(error = null, aviso = null) else ui
    val enfocarCorreo = remember { FocusRequester() }
    val enfocarClave = remember { FocusRequester() }
    val errCorreo = if (toco) ReglasAlta.errorCorreo(correo) else null
    val errClave = if (tocoClave && clave.isEmpty()) "Escribe tu contraseña." else null

    fun intentar() {
        toco = true
        tocoClave = true
        oculto = null
        when {
            ReglasAlta.errorCorreo(correo) != null -> enfocarCorreo.requestFocus()
            conClave && clave.isEmpty() -> enfocarClave.requestFocus()
            else -> {
                foco.clearFocus()
                if (conClave) onClave(correo.trim(), clave) else onCodigo(correo.trim())
            }
        }
    }

    MarcoEntrada(
        atras = null,
        marca = { c, g -> ZonaDeMarca(c, g, "Tu lugar te espera", "Entra para ver y mostrar tus boletos") },
        accion = {
            BotonBT(if (conClave) "Entrar" else "Continuar", onClick = { intentar() }, cargando = ui.busy)
            if (!compacto) PieDeEntrada("¿Primera vez?", "Crea tu cuenta", onCrear)
        },
    ) {
        val mensaje = visible.error ?: visible.aviso
        if (mensaje != null) {
            MensajeDeEntrada(mensaje, esError = visible.error != null)
            Spacer(Modifier.height(Esp.M))
        }
        CampoBT(
            correo,
            { correo = it; oculto = ui },
            "Correo",
            error = errCorreo,
            teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = if (conClave) ImeAction.Next else ImeAction.Done),
            acciones = KeyboardActions(onDone = { intentar() }),
            enfoque = enfocarCorreo,
            alPerderEnfoque = { toco = true },
        )
        if (conClave) {
            Spacer(Modifier.height(Esp.M))
            CampoBT(
                clave,
                { clave = it; oculto = ui },
                "Contraseña",
                error = errClave,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { intentar() }),
                secreto = true,
                enfoque = enfocarClave,
                alPerderEnfoque = { tocoClave = true },
            )
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                TextButton(
                    onClick = {
                        oculto = null
                        toco = true
                        if (ReglasAlta.errorCorreo(correo) == null) { foco.clearFocus(); onOlvide(correo.trim()) } else enfocarCorreo.requestFocus()
                    },
                    modifier = Modifier.heightIn(min = Alto.Toque),
                ) { Text("¿Olvidaste tu contraseña?", style = Tipo.Secundario.seminegrita(), color = piel.acento) }
            }
        } else {
            Spacer(Modifier.height(Esp.S))
            Text("Te mandamos un código de 6 dígitos. Sin contraseña.", style = Tipo.Secundario, color = piel.tintaSuave)
        }
        Spacer(Modifier.height(Esp.S))
        BotonBT(
            if (conClave) "Mejor entro con un código" else "Entrar con contraseña",
            onClick = { oculto = null; onCambiarModo() },
            estilo = EstiloBoton.Texto,
        )
        if (googleDisponible) {
            Spacer(Modifier.height(Esp.S))
            SeparadorO()
            Spacer(Modifier.height(Esp.M))
            BotonGoogle(onClick = { foco.clearFocus(); oculto = null; onGoogle() }, ocupado = ui.busyGoogle, habilitado = !ui.busy)
        }
        Spacer(Modifier.height(Esp.L))
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Crear cuenta
// ---------------------------------------------------------------------------------------------------------------------

@Composable
private fun PantallaCrear(
    ui: AuthUi,
    googleDisponible: Boolean,
    onCrear: (String, String, Boolean) -> Unit,
    onVolver: () -> Unit,
    onGoogle: () -> Unit,
) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    val contexto = LocalContext.current
    val compacto = tecladoVisible()
    var nombre by rememberSaveable { mutableStateOf("") }
    var correo by rememberSaveable { mutableStateOf("") }
    var terminos by rememberSaveable { mutableStateOf(false) }
    var preventas by rememberSaveable { mutableStateOf(false) }
    var intento by rememberSaveable { mutableStateOf(false) }
    var tocoNombre by rememberSaveable { mutableStateOf(false) }
    var tocoCorreo by rememberSaveable { mutableStateOf(false) }
    var oculto by remember { mutableStateOf<AuthUi?>(null) }
    val visible = if (oculto == ui) ui.copy(error = null, aviso = null) else ui
    val enfocarNombre = remember { FocusRequester() }
    val enfocarCorreo = remember { FocusRequester() }
    val errNombre = if (tocoNombre || intento) ReglasAlta.errorNombre(nombre) else null
    val errCorreo = if (tocoCorreo || intento) ReglasAlta.errorCorreo(correo) else null
    val errTerminos = if (intento && !terminos) ReglasAlta.ERROR_TERMINOS else null

    fun intentar() {
        intento = true
        oculto = null
        when {
            ReglasAlta.errorNombre(nombre) != null -> enfocarNombre.requestFocus()
            ReglasAlta.errorCorreo(correo) != null -> enfocarCorreo.requestFocus()
            !terminos -> foco.clearFocus()
            else -> { foco.clearFocus(); onCrear(nombre, correo.trim(), preventas) }
        }
    }

    val textoTerminos = remember(piel) {
        val enlace = TextLinkStyles(SpanStyle(color = piel.acento, fontWeight = FontWeight.SemiBold))
        buildAnnotatedString {
            append("Acepto los ")
            withLink(LinkAnnotation.Clickable("terminos", enlace) { abrirEnNavegador(contexto, Legal.url(Legal.RUTA_TERMINOS)) }) { append("términos") }
            append(" y el ")
            withLink(LinkAnnotation.Clickable("privacidad", enlace) { abrirEnNavegador(contexto, Legal.url(Legal.RUTA_PRIVACIDAD)) }) { append("aviso de privacidad") }
            append(".")
        }
    }

    MarcoEntrada(
        atras = onVolver,
        progreso = 0.5f,
        marca = { c, g ->
            Spacer(Modifier.height(Esp.S))
            Text(
                "Crea tu cuenta",
                style = if (c || g) Tipo.Grande else Tipo.Titulo,
                color = piel.tinta,
                modifier = Modifier.fillMaxWidth().semantics { },
            )
            if (!c && !g) {
                Spacer(Modifier.height(Esp.Mini))
                Text(
                    "Tu nombre y tu correo. Te mandamos un código para entrar, sin contraseña.",
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        },
        accion = {
            BotonBT("Crear cuenta", onClick = { intentar() }, cargando = ui.busy)
            if (!compacto) PieDeEntrada("¿Ya tienes cuenta?", "Entra", onVolver)
        },
    ) {
        val mensaje = visible.error ?: visible.aviso
        if (mensaje != null) {
            MensajeDeEntrada(mensaje, esError = visible.error != null)
            Spacer(Modifier.height(Esp.M))
        }
        CampoBT(
            nombre,
            { nombre = it; oculto = ui },
            "Nombre completo",
            error = errNombre,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, keyboardType = KeyboardType.Text, imeAction = ImeAction.Next),
            enfoque = enfocarNombre,
            alPerderEnfoque = { tocoNombre = true },
        )
        Spacer(Modifier.height(Esp.M))
        CampoBT(
            correo,
            { correo = it; oculto = ui },
            "Correo",
            error = errCorreo,
            teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done),
            acciones = KeyboardActions(onDone = { intentar() }),
            enfoque = enfocarCorreo,
            alPerderEnfoque = { tocoCorreo = true },
        )
        Spacer(Modifier.height(Esp.M))
        CasillaBT(terminos, { terminos = it; oculto = ui }, textoTerminos, error = errTerminos)
        CasillaBT(preventas, { preventas = it }, "Avísame de preventas de mis artistas.")
        if (googleDisponible) {
            Spacer(Modifier.height(Esp.M))
            SeparadorO()
            Spacer(Modifier.height(Esp.M))
            BotonGoogle(onClick = { foco.clearFocus(); onGoogle() }, ocupado = ui.busyGoogle, habilitado = !ui.busy)
        }
        Spacer(Modifier.height(Esp.L))
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Código
// ---------------------------------------------------------------------------------------------------------------------

/** Reloj de la pantalla: se relee cada segundo para las cuentas regresivas. */
@Composable
internal fun ahoraCadaSegundo(): Long {
    val ahora by produceState(System.currentTimeMillis()) {
        while (true) {
            value = System.currentTimeMillis()
            delay(1000)
        }
    }
    return ahora
}

/** Abre la app de correo (no un destinatario): el usuario va a leer el código. */
internal fun abrirApp(contexto: android.content.Context) {
    val intent = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_EMAIL)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { contexto.startActivity(intent) }
}

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun PantallaCodigo(
    codigo: CodigoUi,
    correo: String,
    enviadoEnMs: Long,
    deAlta: Boolean,
    onVerificar: (String) -> Unit,
    onReenviar: () -> Unit,
    onCambiarCorreo: () -> Unit,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val portapapeles = LocalClipboardManager.current
    val ahora = ahoraCadaSegundo()
    val espera = ReglasCodigo.segundosParaReenviar(enviadoEnMs, ahora)
    var valor by rememberSaveable { mutableStateOf("") }
    var enviado by rememberSaveable { mutableStateOf("") }
    val enfoque = remember { FocusRequester() }
    val error = codigo.error
    val rojo = error != null && error !is ErrorCodigo.Incompleto && valor.length == ReglasCodigo.LONGITUD

    // Al llegar a 6 dígitos (escritos, pegados o autollenados) se manda solo; el mismo código no se manda dos veces.
    LaunchedEffect(valor, codigo.verificando) {
        if (ReglasCodigo.completo(valor) && !codigo.verificando && valor != enviado) {
            enviado = valor
            onVerificar(valor)
        }
    }
    // Un código nuevo (reenvío) limpia lo escrito.
    LaunchedEffect(enviadoEnMs) { valor = ""; enviado = "" }
    LaunchedEffect(Unit) { delay(250); runCatching { enfoque.requestFocus() } }
    // Si el servidor dijo que ese código ya no sirve o no coincide, se ve en rojo un instante y se vacía para escribir otro.
    LaunchedEffect(error) {
        if (error?.pideCodigoNuevo == true) { valor = ""; enviado = "" }
        else if (error is ErrorCodigo.Incorrecto) { delay(450); valor = ""; enviado = "" }
    }

    val puedePegar = remember(ahora / 3000) { portapapeles.hasText() }

    MarcoEntrada(
        atras = onCambiarCorreo,
        progreso = if (deAlta) 1f else null,
        marca = { c, g ->
            Spacer(Modifier.height(Esp.S))
            if (!c && !g) HaloIcono(Ph.EnvelopeSimple, 72.dp)
            if (!c && !g) Spacer(Modifier.height(Esp.M))
            Text(
                if (deAlta) "Confirma tu correo" else "Revisa tu correo",
                style = if (c || g) Tipo.Grande else Tipo.Titulo,
                color = piel.tinta,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        },
        accion = {
            BotonBT("Entrar", onClick = { enviado = valor; onVerificar(valor) }, cargando = codigo.verificando)
        },
    ) {
        val frase = buildAnnotatedString {
            append("Te mandamos un código de 6 dígitos a ")
            withStyle(SpanStyle(color = piel.tinta, fontWeight = FontWeight.SemiBold)) { append(correo) }
            append(".")
        }
        Text(frase, style = Tipo.Cuerpo, color = piel.tintaSuave, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(Esp.L))

        CajasDeCodigo(
            valor = valor,
            onCambio = { valor = ReglasCodigo.soloDigitos(it) },
            enfoque = enfoque,
            error = rojo,
            habilitado = !codigo.verificando,
        )
        Spacer(Modifier.height(Esp.M))

        // Una sola zona de mensajes bajo las casillas: error, aviso de reenvío o, si no hay nada, cuánto vive el código.
        val vigencia = ReglasCodigo.segundosDeVigencia(enviadoEnMs + ReglasCodigo.VIGENCIA_S * 1000L, ahora)
        // El mensaje del intento anterior se queda hasta que la persona empieza a escribir el siguiente código.
        val verError = error != null && (valor.isEmpty() || valor.length == ReglasCodigo.LONGITUD)
        when {
            verError -> MensajeDeEntrada(error!!.mensaje, esError = true)
            codigo.aviso != null -> MensajeDeEntrada(codigo.aviso, esError = false)
            else -> Text(
                if (vigencia > 0) "El código vence en ${ReglasCodigo.minutosDeVigencia(vigencia)} min." else "El código venció. Pide uno nuevo.",
                style = Tipo.Secundario,
                color = piel.tintaSuave,
                textAlign = TextAlign.Center,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        Spacer(Modifier.height(Esp.M))

        if (puedePegar && valor.isEmpty()) {
            BotonBT(
                "Pegar código",
                onClick = {
                    val c = ReglasCodigo.codigoEn(portapapeles.getText()?.text)
                    if (c != null) valor = c
                },
                estilo = EstiloBoton.Secundario,
                icono = Ph.Copy,
            )
            Spacer(Modifier.height(Esp.S))
        }
        BotonBT("Abrir correo", onClick = { abrirApp(contexto) }, estilo = EstiloBoton.Secundario, icono = Ph.EnvelopeSimple)
        Spacer(Modifier.height(Esp.S))
        val destacar = error?.pideCodigoNuevo == true
        BotonBT(
            when {
                codigo.reenviando -> "Enviando…"
                espera > 0 -> "Reenviar en ${ReglasCodigo.cuenta(espera)}"
                else -> "Reenviar código"
            },
            onClick = { if (espera == 0) onReenviar() },
            estilo = if (destacar && espera == 0) EstiloBoton.Primario else EstiloBoton.Texto,
            cargando = codigo.reenviando,
        )
        BotonBT("Cambiar correo", onClick = onCambiarCorreo, estilo = EstiloBoton.Texto)
        Spacer(Modifier.height(Esp.S))
        Text(
            "¿No llega? Revisa «Spam» o «Promociones».",
            style = Tipo.Etiqueta,
            color = piel.tintaSuave,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Esp.L))
    }
}

/** Seis casillas con un solo campo escondido detrás: el teclado numérico, el pegado y el autollenado funcionan como en un campo normal. */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun CajasDeCodigo(
    valor: String,
    onCambio: (String) -> Unit,
    enfoque: FocusRequester,
    error: Boolean,
    habilitado: Boolean,
) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    val escalaLetra = LocalDensity.current.fontScale
    // Autollenado de Android (SMS o código copiado): el campo escondido se anuncia como «código de un solo uso».
    val autollenar = LocalAutofill.current
    val arbol = LocalAutofillTree.current
    val nodo = remember(onCambio) { AutofillNode(autofillTypes = listOf(AutofillType.SmsOtpCode), onFill = { onCambio(it) }) }
    remember(nodo) { arbol += nodo; nodo }
    // El dígito crece con la letra del teléfono hasta 1.3×: con 2.0 se saldría de su casilla.
    val tamano = (26f * minOf(escalaLetra, 1.3f) / escalaLetra).sp
    BoxWithConstraints(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        val hueco = Esp.S
        val ancho = minOf(((maxWidth - hueco * 5) / 6), 52.dp)
        BasicTextField(
            value = valor,
            onValueChange = onCambio,
            // Solo lectura (no «deshabilitado») mientras se verifica: así el campo no pierde el foco ni baja el teclado.
            readOnly = !habilitado,
            singleLine = true,
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
            modifier = Modifier
                .focusRequester(enfoque)
                .onGloballyPositioned { nodo.boundingBox = it.boundsInWindow() }
                .onFocusChanged { f ->
                    if (f.isFocused) autollenar?.requestAutofillForNode(nodo) else autollenar?.cancelAutofillForNode(nodo)
                }
                .semantics { contentDescription = "Código de 6 dígitos" },
            textStyle = TextStyle(color = Color.Transparent, fontSize = 1.sp),
            cursorBrush = Brush.linearGradient(listOf(Color.Transparent, Color.Transparent)),
            decorationBox = {
                Row(horizontalArrangement = Arrangement.spacedBy(hueco)) {
                    repeat(ReglasCodigo.LONGITUD) { i ->
                        val digito = valor.getOrNull(i)
                        val activa = i == minOf(valor.length, ReglasCodigo.LONGITUD - 1) && habilitado
                        val borde = when {
                            error -> piel.peligro
                            activa -> piel.acento
                            digito != null -> bt.controlLine
                            else -> piel.borde
                        }
                        Box(
                            Modifier
                                .size(width = ancho, height = 60.dp)
                                .background(if (piel.oscura) bt.surface1 else piel.fondo, RoundedCornerShape(Radio.Campo))
                                .border(if (activa || error) 2.dp else 1.dp, borde, RoundedCornerShape(Radio.Campo)),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (digito != null) {
                                Text(
                                    digito.toString(),
                                    style = Tipo.Grande.copy(fontSize = tamano, fontFamily = FontFamily.Default, fontWeight = FontWeight.Bold),
                                    color = if (error) piel.peligro else piel.tinta,
                                )
                            }
                        }
                    }
                }
            },
        )
    }
}

/** Ícono sobre un halo dorado: «Revisa tu correo» y los estados vacíos de la entrada. */
@Composable
internal fun HaloIcono(icono: androidx.compose.ui.graphics.vector.ImageVector, tamano: Dp) {
    val bt = LocalBt.current
    Box(contentAlignment = Alignment.Center) {
        Box(Modifier.size(tamano * 1.9f).background(Brush.radialGradient(listOf(bt.gold.copy(alpha = 0.22f), Color.Transparent)), CircleShape))
        Icon(icono, null, tint = bt.gold, modifier = Modifier.size(tamano))
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Olvidé mi contraseña: enviado
// ---------------------------------------------------------------------------------------------------------------------

@Composable
private fun PantallaOlvideEnviado(correo: String, onReenviar: () -> Unit, onVolver: () -> Unit) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val ahora = ahoraCadaSegundo()
    var enviadoEn by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val faltan = ((30_000L - (ahora - enviadoEn)) / 1000.0).let { if (it <= 0) 0 else kotlin.math.ceil(it).toInt() }
    MarcoEntrada(
        atras = onVolver,
        marca = { c, g ->
            Spacer(Modifier.height(Esp.S))
            if (!c && !g) HaloIcono(Ph.EnvelopeSimple, 72.dp)
            if (!c && !g) Spacer(Modifier.height(Esp.M))
            Text("Revisa tu correo", style = if (c || g) Tipo.Grande else Tipo.Titulo, color = piel.tinta, textAlign = TextAlign.Center)
        },
        accion = { BotonBT("Abrir correo", onClick = { abrirApp(contexto) }, icono = Ph.EnvelopeSimple) },
    ) {
        val frase = buildAnnotatedString {
            append("Si ")
            withStyle(SpanStyle(color = piel.tinta, fontWeight = FontWeight.SemiBold)) { append(correo) }
            append(" tiene cuenta, te mandamos un enlace para crear otra contraseña.")
        }
        Text(frase, style = Tipo.Cuerpo, color = piel.tintaSuave, textAlign = TextAlign.Center, modifier = Modifier.fillMaxWidth())
        Spacer(Modifier.height(Esp.L))
        BotonBT(
            if (faltan > 0) "Reenviar en ${ReglasCodigo.cuenta(faltan)}" else "Reenviar enlace",
            onClick = { if (faltan == 0) { enviadoEn = System.currentTimeMillis(); onReenviar() } },
            estilo = EstiloBoton.Secundario,
        )
        Spacer(Modifier.height(Esp.S))
        BotonBT("Volver a entrar", onClick = onVolver, estilo = EstiloBoton.Texto)
        Spacer(Modifier.height(Esp.L))
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Sesión vencida
// ---------------------------------------------------------------------------------------------------------------------

@Composable
private fun PantallaSesionVencida(
    ui: AuthUi,
    vencida: SesionVencidaInfo,
    googleDisponible: Boolean,
    onCodigo: () -> Unit,
    onClave: () -> Unit,
    onGoogle: () -> Unit,
    onOtra: () -> Unit,
) {
    val piel = LocalPiel.current
    val correo = vencida.correo.orEmpty()
    val conGoogle = vencida.conGoogle && googleDisponible
    MarcoEntrada(
        atras = null,
        marca = { c, g ->
            Spacer(Modifier.height(Esp.M))
            AvatarBT(inicialesDe(correo.substringBefore('@'), null), colorDeCorreo(correo), tamano = if (c || g) 56.dp else 80.dp, tamanoLetra = if (c || g) 20.sp else 28.sp)
            Spacer(Modifier.height(Esp.S))
            Text(correo, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 1, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Spacer(Modifier.height(Esp.Mini))
            Text("Tu sesión venció", style = if (c || g) Tipo.Grande else Tipo.Titulo, color = piel.tinta, textAlign = TextAlign.Center)
        },
        accion = {
            if (conGoogle) {
                BotonGoogle(onClick = onGoogle, ocupado = ui.busyGoogle, habilitado = !ui.busy)
            } else {
                BotonBT("Enviar código a mi correo", onClick = onCodigo, cargando = ui.busy)
            }
        },
    ) {
        if (ui.error != null) {
            MensajeDeEntrada(ui.error, esError = true)
            Spacer(Modifier.height(Esp.M))
        }
        Text(
            textoDeSesionVencida(vencida.perfil),
            style = Tipo.Cuerpo,
            color = piel.tintaSuave,
            textAlign = TextAlign.Center,
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(Esp.L))
        if (conGoogle) BotonBT("Enviar código a mi correo", onClick = onCodigo, estilo = EstiloBoton.Secundario, cargando = ui.busy)
        BotonBT("Entrar con contraseña", onClick = onClave, estilo = EstiloBoton.Texto)
        BotonBT("Usar otra cuenta", onClick = onOtra, estilo = EstiloBoton.Texto)
        Spacer(Modifier.height(Esp.L))
    }
}

/** Color estable por correo para el avatar de la sesión vencida (los mismos tonos del perfil). */
internal fun colorDeCorreo(correo: String): Color = colorDeAvatar(correo.lowercase().hashCode())
