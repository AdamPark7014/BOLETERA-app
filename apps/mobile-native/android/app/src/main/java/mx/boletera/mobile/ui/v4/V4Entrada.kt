package mx.boletera.mobile.ui.v4

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.wrapContentSize
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.AutofillNode
import androidx.compose.ui.autofill.AutofillType
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalAutofill
import androidx.compose.ui.platform.LocalAutofillTree
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.coerceIn
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import kotlinx.coroutines.delay
import mx.boletera.mobile.R
import mx.boletera.mobile.data.CodigoUi
import mx.boletera.mobile.data.ErrorCodigo
import mx.boletera.mobile.data.ReglasAlta
import mx.boletera.mobile.data.ReglasCodigo
import mx.boletera.mobile.data.SesionVencidaInfo
import mx.boletera.mobile.data.textoDeSesionVencida
import mx.boletera.mobile.ui.AuthUi
import mx.boletera.mobile.ui.abrirApp
import mx.boletera.mobile.ui.ahoraCadaSegundo
import mx.boletera.mobile.ui.colorDeCorreo
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.coloresDelBotonDeGoogle
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.abrirLegal
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.comun.tecladoVisible

/*
 * Entrar, Crear cuenta y Confirmar correo, diseño v4 (maquetas 24, 25 y 26). Es la misma entrada de siempre (`EntradaComprador`): sin
 * contraseña, con un código de 6 dígitos al correo; contraseña, Google y «¿Olvidaste tu contraseña?» como camino secundario. Solo
 * cambia la presentación: las reglas (`ReglasAlta`, `ReglasCodigo`), los mensajes del servidor y el estado del ViewModel son los de
 * siempre. Apple no va en Android (la tienda de Apple solo lo exige en iOS).
 *
 *  - Entrar: portada oscura con los carteles de la cartelera real y, encima, la hoja con Google, el correo y «Enviar código».
 *    En horizontal la portada va a la izquierda y el formulario a la derecha. Con el teclado arriba la portada se reduce al logo.
 *  - Crear cuenta y Código: sin portada, «atrás» arriba, el contenido que se desplaza y el botón principal fijo abajo.
 */

private val ANCHO_FORMA = 480.dp
private val PORTADA_NEGRA = V4Paleta.Marfil.ink

private enum class ModoDeEntrada { ENTRAR, CLAVE, CREAR }

/** Entrada del comprador: el estado de cada paso vive en el ViewModel; aquí solo se elige la pantalla. */
@Composable
fun V4EntradaComprador(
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
    /** Direcciones de los carteles de la cartelera (hasta 9) para la portada de Entrar; vacío = portada de marca sin fotos. */
    carteles: List<String> = emptyList(),
) {
    var modoGuardado by rememberSaveable { mutableStateOf(ModoDeEntrada.ENTRAR.name) }
    val modo = ModoDeEntrada.valueOf(modoGuardado)
    var otraCuenta by rememberSaveable { mutableStateOf(false) }
    val vieneVencida = vencida != null && vencida.correo != null && !otraCuenta
    val pendiente = codigo.pendiente

    val enPortada = pendiente == null && olvideEnviado == null && !vieneVencida && modo != ModoDeEntrada.CREAR
    V4Tema(columna = false, barrasClaras = enPortada) {
        when {
            pendiente != null -> {
                BackHandler { onVolverDeCodigo() }
                V4PantallaCodigo(codigo, pendiente.correo, pendiente.enviadoEnMs, pendiente.deAlta, onVerificar, onReenviar, onVolverDeCodigo)
            }
            olvideEnviado != null -> {
                BackHandler { onVolverDeOlvide() }
                V4PantallaOlvideEnviado(olvideEnviado, onReenviar = { onOlvide(olvideEnviado) }, onVolver = onVolverDeOlvide)
            }
            vieneVencida -> V4PantallaSesionVencida(
                ui = ui,
                vencida = vencida!!,
                googleDisponible = googleDisponible,
                onCodigo = { onPedirCodigo(vencida.correo!!) },
                onClave = { otraCuenta = true; modoGuardado = ModoDeEntrada.CLAVE.name },
                onGoogle = onGoogle,
                onOtra = { otraCuenta = true; onOtraCuenta() },
            )
            modo == ModoDeEntrada.CREAR -> {
                BackHandler { modoGuardado = ModoDeEntrada.ENTRAR.name; onLimpiar() }
                V4PantallaCrear(
                    ui = ui,
                    googleDisponible = googleDisponible,
                    onCrear = onCrear,
                    onVolver = { modoGuardado = ModoDeEntrada.ENTRAR.name; onLimpiar() },
                    onGoogle = onGoogle,
                )
            }
            else -> V4PantallaEntrar(
                ui = ui,
                conClave = modo == ModoDeEntrada.CLAVE,
                googleDisponible = googleDisponible,
                correoInicial = vencida?.correo.orEmpty(),
                carteles = carteles,
                onCodigo = onPedirCodigo,
                onClave = onEntrarConClave,
                onOlvide = onOlvide,
                onCambiarModo = { modoGuardado = if (modo == ModoDeEntrada.CLAVE) ModoDeEntrada.ENTRAR.name else ModoDeEntrada.CLAVE.name; onLimpiar() },
                onCrear = { modoGuardado = ModoDeEntrada.CREAR.name; onLimpiar() },
                onGoogle = onGoogle,
            )
        }
    }
}

// ── Piezas comunes ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Pantalla sin portada: «atrás» arriba, el contenido que se desplaza y la acción principal fija abajo, siempre entera. */
@Composable
private fun V4MarcoSimple(
    atras: (() -> Unit)?,
    accion: @Composable ColumnScope.() -> Unit,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = ANCHO_FORMA).fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
            Box(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = V4Dim.Pad), contentAlignment = Alignment.CenterStart) {
                if (atras != null) V4BotonIcono(V4Gl.CaretLeft, "Atrás", atras)
            }
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 4.dp, bottom = 16.dp),
                content = contenido,
            )
            Column(
                Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 12.dp),
                verticalArrangement = Arrangement.spacedBy(4.dp),
                content = accion,
            )
        }
    }
}

/** El mensaje del servidor o del reenvío: lo que pasó, con su glifo, y lo anuncia el lector de pantalla. */
@Composable
private fun V4MensajeDeEntrada(texto: String, esError: Boolean) {
    Box(Modifier.semantics { liveRegion = LiveRegionMode.Polite }) {
        V4AvisoDeTono(texto, if (esError) V4Tono.Error else V4Tono.Ok)
    }
}

/** «¿Primera vez? Crea tu cuenta»: una línea con la acción en champaña. Con letra grande la acción baja entera, sin partirse. */
@Composable
private fun V4PieDeEntrada(pregunta: String, accion: String, onClick: () -> Unit) {
    val c = LocalV4.current
    val texto = buildAnnotatedString {
        withStyle(SpanStyle(color = c.tx2)) { append("$pregunta ") }
        withStyle(SpanStyle(color = c.goldText, fontWeight = FontWeight.SemiBold)) { append(accion.replace(' ', '\u00A0')) }
    }
    Box(
        Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap).clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Text(texto, style = V4Letra.Body, textAlign = TextAlign.Center) }
}

/** Un enlace de texto champaña con zona táctil de 48 dp. */
@Composable
private fun V4Enlace(texto: String, onClick: () -> Unit, modifier: Modifier = Modifier, enGris: Boolean = false) {
    val c = LocalV4.current
    Box(
        modifier.heightIn(min = V4Dim.Tap).clip(RoundedCornerShape(12.dp)).clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { Text(texto, color = if (enGris) c.tx3 else c.goldText, style = V4Letra.LabelStrong, maxLines = 2) }
}

/** La raya con «o» en medio que separa Google del correo. */
@Composable
private fun V4SeparadorO() {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Box(Modifier.weight(1f).height(1.dp).background(c.line2))
        Text("o", color = c.tx3, style = V4Letra.Meta)
        Box(Modifier.weight(1f).height(1.dp).background(c.line2))
    }
}

/**
 * «Continuar con Google»: logo de cuatro colores sin recolorear, texto de una línea y los colores de marca de Google (claro: blanco,
 * contorno #747775, texto #1F1F1F; oscuro: #131314, contorno #8E918F, texto #E3E3E3).
 */
@Composable
private fun V4BotonGoogle(onClick: () -> Unit, ocupado: Boolean, habilitado: Boolean) {
    val oscuro = LocalV4.current.oscuro
    val (fondo, borde, texto) = coloresDelBotonDeGoogle(oscuro)
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = V4Dim.Boton)
            .clip(RoundedCornerShape(50))
            .background(fondo)
            .border(1.dp, borde, RoundedCornerShape(50))
            .alpha(if (habilitado) 1f else 0.5f)
            .clickable(enabled = habilitado && !ocupado, role = Role.Button, onClick = onClick)
            .semantics { if (ocupado) contentDescription = "Abriendo Google" }
            .padding(horizontal = 16.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        if (ocupado) {
            CircularProgressIndicator(Modifier.size(20.dp), color = texto, strokeWidth = 2.dp)
        } else {
            Image(painterResource(R.drawable.ic_google_g), contentDescription = null, modifier = Modifier.size(20.dp))
        }
        Spacer(Modifier.width(12.dp))
        Text("Continuar con Google", color = texto, style = V4Letra.Strong, maxLines = 2, textAlign = TextAlign.Center)
    }
}

/** Casilla del sistema: 28 dp con esquina de 8, negro (champaña en Noche) con su palomita; la zona táctil es la fila entera. */
@Composable
private fun V4Casilla(marcada: Boolean, onCambio: (Boolean) -> Unit, error: String? = null, contenido: @Composable () -> Unit) {
    val c = LocalV4.current
    Column {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = V4Dim.Tap)
                .clip(RoundedCornerShape(12.dp))
                .clickable(role = Role.Checkbox) { onCambio(!marcada) }
                .padding(vertical = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                Modifier
                    .size(28.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (marcada) c.ink else c.card)
                    .border(if (marcada) 0.dp else 1.5.dp, if (error != null) c.bad else c.line2, RoundedCornerShape(8.dp)),
                contentAlignment = Alignment.Center,
            ) { if (marcada) V4Icono(V4Gl.Check, c.onInk, tam = 18.dp) }
            Box(Modifier.weight(1f)) { contenido() }
        }
        if (error != null) Text(error, color = c.bad, style = V4Letra.Meta, modifier = Modifier.padding(start = 40.dp, top = 2.dp))
    }
}

/** Círculo negro con un glifo champaña: «Confirma tu correo» y «Revisa tu correo». */
@Composable
private fun V4SelloDeEntrada(glifo: Int, tam: Dp = 96.dp) {
    Box(Modifier.size(tam).clip(CircleShape).background(V4Negro), contentAlignment = Alignment.Center) {
        V4Icono(glifo, V4Oro.C300, tam = tam * 0.44f)
    }
}

// ── Entrar ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * La portada de Entrar: negro con los carteles de la cartelera en tres columnas inclinadas, un velo que los apaga hacia abajo (el
 * título va sobre negro casi pleno, nunca sobre una cara) y el logo arriba. Sin carteles queda el negro con un halo champaña.
 */
@Composable
private fun V4Portada(carteles: List<String>, compacta: Boolean, modifier: Modifier, conTitulo: Boolean = true, enPanel: Boolean = false) {
    Box(modifier.background(PORTADA_NEGRA).clipToBounds()) {
        if (carteles.size >= 3 && !compacta) V4Collage(carteles)
        else Box(Modifier.matchParentSize().background(Brush.radialGradient(listOf(V4Oro.C500.copy(alpha = 0.22f), Color.Transparent))))
        Box(
            Modifier.matchParentSize().background(
                Brush.verticalGradient(
                    0f to Color.Black.copy(alpha = 0.60f),
                    0.40f to Color.Black.copy(alpha = 0.50f),
                    0.72f to PORTADA_NEGRA.copy(alpha = 0.90f),
                    1f to PORTADA_NEGRA,
                ),
            ),
        )
        Box(Modifier.align(Alignment.TopStart).statusBarsPadding().padding(start = V4Dim.Pad, top = 12.dp)) {
            PlacaMarca(if (compacta) 48.dp else 64.dp)
        }
        if (conTitulo && !compacta) {
            // Arriba de la forma, el título empieza donde empiezan los campos: en tableta vertical quedaba solo en la orilla.
            val pos = if (enPanel) Modifier.align(Alignment.BottomStart).navigationBarsPadding()
            else Modifier.align(Alignment.BottomCenter).widthIn(max = ANCHO_FORMA).fillMaxWidth()
            Text(
                "Tu lugar\nte espera",
                color = Color.White,
                style = V4Letra.Display,
                modifier = pos.padding(start = V4Dim.Pad, end = V4Dim.Pad, bottom = 52.dp).semantics { heading() },
            )
        }
    }
}

@Composable
private fun V4Collage(carteles: List<String>) {
    val contexto = LocalContext.current
    BoxWithConstraints(Modifier.fillMaxSize().clipToBounds()) {
        val tile = maxWidth / 2.7f
        // Más ancho y alto que la portada a propósito: `unbounded` deja que las columnas midan lo que miden y la portada las recorta.
        Row(
            Modifier
                .wrapContentSize(Alignment.TopStart, unbounded = true)
                .offset(x = -(tile * 0.3f), y = -(tile * 0.25f))
                .graphicsLayer { rotationZ = -8f }
                .alpha(0.9f),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            repeat(4) { col ->
                Column(Modifier.offset(y = if (col % 2 == 1) tile * 0.5f else 0.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    repeat(3) { fila ->
                        val url = carteles[(col * 3 + fila) % carteles.size]
                        AsyncImage(
                            model = ImageRequest.Builder(contexto).data(url).crossfade(true).build(),
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.size(width = tile, height = tile * 1.3f).clip(RoundedCornerShape(20.dp)),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun V4PantallaEntrar(
    ui: AuthUi,
    conClave: Boolean,
    googleDisponible: Boolean,
    correoInicial: String,
    carteles: List<String>,
    onCodigo: (String) -> Unit,
    onClave: (String, String) -> Unit,
    onOlvide: (String) -> Unit,
    onCambiarModo: () -> Unit,
    onCrear: () -> Unit,
    onGoogle: () -> Unit,
) {
    val c = LocalV4.current
    val foco = LocalFocusManager.current
    val teclado = tecladoVisible()
    val configuracion = LocalConfiguration.current
    val horizontal = configuracion.screenWidthDp > configuracion.screenHeightDp && configuracion.screenWidthDp >= 560
    var correo by rememberSaveable { mutableStateOf(correoInicial) }
    var clave by rememberSaveable { mutableStateOf("") }
    var verClave by rememberSaveable { mutableStateOf(false) }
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

    val bajito = LocalConfiguration.current.screenHeightDp < 480
    val formulario: @Composable ColumnScope.() -> Unit = {
        val mensaje = visible.error ?: visible.aviso
        if (mensaje != null) {
            V4MensajeDeEntrada(mensaje, esError = visible.error != null)
            Spacer(Modifier.height(16.dp))
        }
        if (googleDisponible && !teclado) {
            V4BotonGoogle(onClick = { foco.clearFocus(); oculto = null; onGoogle() }, ocupado = ui.busyGoogle, habilitado = !ui.busy)
            Spacer(Modifier.height(16.dp))
            V4SeparadorO()
            Spacer(Modifier.height(16.dp))
        }
        // Acostado la frase sobra: los campos ya dicen «Correo» y «Contraseña», y así «Entrar» queda a la vista.
        if (!(bajito && conClave)) Text(
            if (conClave) "Escribe tu correo y tu contraseña." else "Escribe tu correo y te mandamos un código para entrar.",
            color = c.tx2,
            style = V4Letra.Body,
        )
        if (!(bajito && conClave)) Spacer(Modifier.height(16.dp))
        V4Campo(
            valor = correo,
            onCambio = { correo = it; oculto = ui },
            etiqueta = "Correo",
            marcador = "tucorreo@ejemplo.com",
            error = errCorreo,
            teclado = KeyboardOptions(keyboardType = KeyboardType.Email, capitalization = KeyboardCapitalization.None, imeAction = if (conClave) ImeAction.Next else ImeAction.Done),
            acciones = KeyboardActions(onDone = { intentar() }),
            enfoque = enfocarCorreo,
            alPerderEnfoque = { toco = true },
        )
        if (conClave) {
            Spacer(Modifier.height(if (bajito) 10.dp else 16.dp))
            V4Campo(
                valor = clave,
                onCambio = { clave = it; oculto = ui },
                etiqueta = "Contraseña",
                error = errClave,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { intentar() }),
                transformacion = if (verClave) VisualTransformation.None else PasswordVisualTransformation(),
                enfoque = enfocarClave,
                alPerderEnfoque = { tocoClave = true },
                fin = {
                    Box(
                        Modifier
                            .size(44.dp)
                            .clip(CircleShape)
                            .clickable(role = Role.Button) { verClave = !verClave }
                            .semantics { contentDescription = if (verClave) "Ocultar contraseña" else "Mostrar contraseña" },
                        contentAlignment = Alignment.Center,
                    ) { V4Icono(if (verClave) V4Gl.EyeSlash else V4Gl.Eye, c.tx2, tam = 22.dp) }
                },
            )
            val alOlvidar: () -> Unit = {
                oculto = null
                toco = true
                if (ReglasAlta.errorCorreo(correo) == null) { foco.clearFocus(); onOlvide(correo.trim()) } else enfocarCorreo.requestFocus()
            }
            if (letraGrande() || (horizontal && !bajito)) {
                // Letra grande o forma angosta de la tableta: un enlace por renglón, a todo el ancho y sin tocarse (en dos columnas se pegaban uno con otro).
                Column(Modifier.fillMaxWidth()) {
                    V4Enlace("Mejor entro con un código", { oculto = null; onCambiarModo() }, Modifier.fillMaxWidth())
                    V4Enlace("¿Olvidaste tu contraseña?", alOlvidar, Modifier.fillMaxWidth())
                }
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    V4Enlace("Mejor entro con un código", { oculto = null; onCambiarModo() }, Modifier.weight(1f, fill = false))
                    V4Enlace("¿Olvidaste tu contraseña?", alOlvidar, Modifier.weight(1f, fill = false))
                }
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                V4Enlace("Entrar con contraseña", { oculto = null; onCambiarModo() })
            }
        }
        Spacer(Modifier.height(if (bajito && conClave) 2.dp else 8.dp))
        V4Boton(if (conClave) "Entrar" else "Enviar código", onClick = { intentar() }, cargando = ui.busy)
        if (!teclado) V4PieDeEntrada("¿Primera vez?", "Crea tu cuenta", onCrear)
        // Aire bajo el último renglón: con letra grande «Crea tu cuenta» no se queda pegado a la barra de gestos.
        if (letraGrande()) Spacer(Modifier.height(16.dp))
    }

    if (horizontal) {
        Row(Modifier.fillMaxSize().background(c.bg)) {
            V4Portada(carteles, compacta = false, modifier = Modifier.weight(0.9f).fillMaxHeight(), enPanel = true)
            Box(Modifier.weight(1.1f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                Column(
                    Modifier
                        .widthIn(max = 440.dp)
                        .fillMaxHeight()
                        .statusBarsPadding()
                        .navigationBarsPadding()
                        .imePadding()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 24.dp, vertical = if (bajito) 4.dp else 16.dp),
                    verticalArrangement = Arrangement.Center,
                    content = formulario,
                )
            }
        }
    } else {
        BoxWithConstraints(Modifier.fillMaxSize().background(c.bg)) {
            val alto = if (teclado) 120.dp else (maxHeight * 0.40f).coerceIn(220.dp, 400.dp)
            V4Portada(carteles, compacta = teclado, modifier = Modifier.fillMaxWidth().height(alto))
            Box(Modifier.fillMaxSize().padding(top = alto - 32.dp), contentAlignment = Alignment.TopCenter) {
                Column(
                    Modifier
                        .widthIn(max = ANCHO_FORMA)
                        .fillMaxSize()
                        .clip(RoundedCornerShape(topStart = V4Dim.R2xl, topEnd = V4Dim.R2xl))
                        .background(c.bg)
                        .navigationBarsPadding()
                        .imePadding()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = V4Dim.Pad)
                        .padding(top = 24.dp, bottom = 12.dp),
                    content = formulario,
                )
            }
        }
    }
}

// ── Crear cuenta ───────────────────────────────────────────────────────────────────────────────────────────────────────────

@Composable
private fun V4PantallaCrear(
    ui: AuthUi,
    googleDisponible: Boolean,
    onCrear: (String, String, Boolean) -> Unit,
    onVolver: () -> Unit,
    onGoogle: () -> Unit,
) {
    val c = LocalV4.current
    val foco = LocalFocusManager.current
    val contexto = LocalContext.current
    val teclado = tecladoVisible()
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

    val textoTerminos = remember(c) {
        val enlace = TextLinkStyles(SpanStyle(color = c.tx, fontWeight = FontWeight.SemiBold))
        buildAnnotatedString {
            append("Acepto los ")
            withLink(LinkAnnotation.Clickable("terminos", enlace) { abrirLegal(contexto, Legal.RUTA_TERMINOS) }) { append("términos") }
            append(" y el ")
            withLink(LinkAnnotation.Clickable("privacidad", enlace) { abrirLegal(contexto, Legal.RUTA_PRIVACIDAD) }) { append("aviso de privacidad") }
            append(".")
        }
    }

    V4MarcoSimple(
        atras = onVolver,
        accion = {
            V4Boton("Crear cuenta", onClick = { intentar() }, cargando = ui.busy)
            if (!teclado) V4PieDeEntrada("¿Ya tienes cuenta?", "Entra", onVolver)
        },
    ) {
        Text("Crea tu cuenta", color = c.tx, style = V4Letra.Title, modifier = Modifier.semantics { heading() })
        Spacer(Modifier.height(12.dp))
        Text("Solo tu nombre y tu correo. Te mandamos un código para confirmarlo.", color = c.tx2, style = V4Letra.Body)
        Spacer(Modifier.height(24.dp))
        val mensaje = visible.error ?: visible.aviso
        if (mensaje != null) {
            V4MensajeDeEntrada(mensaje, esError = visible.error != null)
            Spacer(Modifier.height(16.dp))
        }
        V4Campo(
            valor = nombre,
            onCambio = { nombre = it; oculto = ui },
            etiqueta = "Nombre completo",
            error = errNombre,
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, keyboardType = KeyboardType.Text, imeAction = ImeAction.Next),
            enfoque = enfocarNombre,
            alPerderEnfoque = { tocoNombre = true },
        )
        Spacer(Modifier.height(16.dp))
        V4Campo(
            valor = correo,
            onCambio = { correo = it; oculto = ui },
            etiqueta = "Correo",
            error = errCorreo,
            ayuda = "Ahí te llega el código, tus boletos y tus recibos.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Email, capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Done),
            acciones = KeyboardActions(onDone = { intentar() }),
            enfoque = enfocarCorreo,
            alPerderEnfoque = { tocoCorreo = true },
        )
        Spacer(Modifier.height(16.dp))
        V4Casilla(terminos, { terminos = it; oculto = ui }, error = errTerminos) { Text(textoTerminos, color = c.tx2, style = V4Letra.Body) }
        V4Casilla(preventas, { preventas = it }) { Text("Avísame de preventas de mis artistas.", color = c.tx2, style = V4Letra.Body) }
        if (googleDisponible) {
            Spacer(Modifier.height(16.dp))
            V4SeparadorO()
            Spacer(Modifier.height(16.dp))
            V4BotonGoogle(onClick = { foco.clearFocus(); onGoogle() }, ocupado = ui.busyGoogle, habilitado = !ui.busy)
        }
        Spacer(Modifier.height(16.dp))
    }
}

// ── Confirmar correo ───────────────────────────────────────────────────────────────────────────────────────────────────────

@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun V4PantallaCodigo(
    codigo: CodigoUi,
    correo: String,
    enviadoEnMs: Long,
    deAlta: Boolean,
    onVerificar: (String) -> Unit,
    onReenviar: () -> Unit,
    onCambiarCorreo: () -> Unit,
    /** Ya con sesión, confirmando su correo: no hay correo que cambiar. */
    confirmando: Boolean = false,
) {
    val c = LocalV4.current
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

    V4MarcoSimple(
        atras = onCambiarCorreo,
        accion = {
            V4Boton(
                "Confirmar",
                onClick = { enviado = valor; onVerificar(valor) },
                habilitado = ReglasCodigo.completo(valor),
                cargando = codigo.verificando,
            )
        },
    ) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            V4SelloDeEntrada(V4Gl.EnvelopeSimpleFill)
            Spacer(Modifier.height(24.dp))
            Text(
                if (deAlta || confirmando) "Confirma tu correo" else "Revisa tu correo",
                color = c.tx,
                style = V4Letra.Title,
                textAlign = TextAlign.Center,
                modifier = Modifier.semantics { heading() },
            )
            Spacer(Modifier.height(12.dp))
            val frase = buildAnnotatedString {
                append(
                    if (confirmando) "Te mandamos un código para confirmar tu correo y ver tus compras y boletos recibidos. Llega a "
                    else "Te mandamos un código de 6 dígitos a ",
                )
                withStyle(SpanStyle(color = c.tx, fontWeight = FontWeight.SemiBold)) { append(correo) }
                append(". Escríbelo aquí.")
            }
            Text(frase, color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.Center)
        }
        Spacer(Modifier.height(28.dp))
        V4CajasDeCodigo(valor = valor, onCambio = { valor = ReglasCodigo.soloDigitos(it) }, enfoque = enfoque, error = rojo, habilitado = !codigo.verificando)
        Spacer(Modifier.height(16.dp))

        // Una sola zona de mensajes bajo las casillas: error, aviso de reenvío o, si no hay nada, cuánto vive el código.
        val vigencia = ReglasCodigo.segundosDeVigencia(enviadoEnMs + ReglasCodigo.VIGENCIA_S * 1000L, ahora)
        // El mensaje del intento anterior se queda hasta que la persona empieza a escribir el siguiente código.
        val verError = error != null && (valor.isEmpty() || valor.length == ReglasCodigo.LONGITUD)
        when {
            verError -> V4MensajeDeEntrada(error!!.mensaje, esError = true)
            codigo.aviso != null -> V4MensajeDeEntrada(codigo.aviso, esError = false)
            else -> {
                val minutos = ReglasCodigo.minutosDeVigencia(vigencia)
                Text(
                    if (vigencia > 0) "Vence en $minutos ${if (minutos == 1) "minuto" else "minutos"}. Si no llega, revisa tu carpeta de spam." else "El código venció. Pide uno nuevo.",
                    color = c.tx3,
                    style = V4Letra.Meta,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            V4Enlace(if (confirmando) "Ahora no" else "Cambiar correo", onCambiarCorreo, Modifier.weight(1f, fill = false))
            val textoReenviar = when {
                codigo.reenviando -> "Enviando…"
                espera > 0 -> "Reenviar código en ${ReglasCodigo.cuenta(espera)}"
                else -> "Reenviar código"
            }
            V4Enlace(textoReenviar, { if (espera == 0 && !codigo.reenviando) onReenviar() }, Modifier.weight(1f, fill = false), enGris = espera > 0 || codigo.reenviando)
        }
        Spacer(Modifier.height(8.dp))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (puedePegar && valor.isEmpty()) {
                V4Boton(
                    "Pegar código",
                    onClick = { ReglasCodigo.codigoEn(portapapeles.getText()?.text)?.let { valor = it } },
                    modifier = Modifier.weight(1f),
                    estilo = V4EstiloBoton.Suave,
                    icono = V4Gl.CopyFill,
                    alto = V4Dim.Tap,
                )
            }
            V4Boton(
                "Abrir correo",
                onClick = { abrirApp(contexto) },
                modifier = Modifier.weight(1f),
                estilo = V4EstiloBoton.Suave,
                icono = V4Gl.EnvelopeSimpleFill,
                alto = V4Dim.Tap,
            )
        }
    }
}

/** Seis casillas con un solo campo escondido detrás: el teclado numérico, el pegado y el autollenado funcionan como en un campo normal. */
@OptIn(ExperimentalComposeUiApi::class)
@Composable
private fun V4CajasDeCodigo(valor: String, onCambio: (String) -> Unit, enfoque: FocusRequester, error: Boolean, habilitado: Boolean) {
    val c = LocalV4.current
    val escalaLetra = LocalDensity.current.fontScale
    // Autollenado de Android (SMS o código copiado): el campo escondido se anuncia como «código de un solo uso».
    val autollenar = LocalAutofill.current
    val arbol = LocalAutofillTree.current
    val nodo = remember(onCambio) { AutofillNode(autofillTypes = listOf(AutofillType.SmsOtpCode), onFill = { onCambio(it) }) }
    remember(nodo) { arbol += nodo; nodo }
    // El dígito crece con la letra del teléfono hasta 1.3×: con 2.0 se saldría de su casilla.
    val tamano = (28f * minOf(escalaLetra, 1.3f) / escalaLetra).sp
    BoxWithConstraints(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
        val hueco = 8.dp
        val ancho = minOf((maxWidth - hueco * 5) / 6, 56.dp)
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
                            error -> c.bad
                            activa -> c.goldText
                            else -> c.line2
                        }
                        Box(
                            Modifier
                                .size(width = ancho, height = 68.dp)
                                .clip(RoundedCornerShape(V4Dim.RMd))
                                .background(c.card)
                                .border(if (activa || error) 2.dp else 1.dp, borde, RoundedCornerShape(V4Dim.RMd)),
                            contentAlignment = Alignment.Center,
                        ) {
                            if (digito != null) {
                                Text(digito.toString(), style = V4Letra.FigL.copy(fontSize = tamano), color = if (error) c.bad else c.tx)
                            }
                        }
                    }
                }
            },
        )
    }
}

// ── Olvidé mi contraseña: enviado ──────────────────────────────────────────────────────────────────────────────────────────

@Composable
private fun V4PantallaOlvideEnviado(correo: String, onReenviar: () -> Unit, onVolver: () -> Unit) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    val ahora = ahoraCadaSegundo()
    var enviadoEn by remember { androidx.compose.runtime.mutableLongStateOf(System.currentTimeMillis()) }
    val faltan = ((30_000L - (ahora - enviadoEn)) / 1000.0).let { if (it <= 0) 0 else kotlin.math.ceil(it).toInt() }
    V4MarcoSimple(
        atras = onVolver,
        accion = { V4Boton("Abrir correo", onClick = { abrirApp(contexto) }, icono = V4Gl.EnvelopeSimpleFill) },
    ) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            V4SelloDeEntrada(V4Gl.EnvelopeSimpleFill)
            Spacer(Modifier.height(24.dp))
            Text("Revisa tu correo", color = c.tx, style = V4Letra.Title, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(12.dp))
            val frase = buildAnnotatedString {
                append("Si ")
                withStyle(SpanStyle(color = c.tx, fontWeight = FontWeight.SemiBold)) { append(correo) }
                append(" tiene cuenta, te mandamos un enlace para crear otra contraseña.")
            }
            Text(frase, color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.Center)
        }
        Spacer(Modifier.height(24.dp))
        V4Boton(
            if (faltan > 0) "Reenviar en ${ReglasCodigo.cuenta(faltan)}" else "Reenviar enlace",
            onClick = { if (faltan == 0) { enviadoEn = System.currentTimeMillis(); onReenviar() } },
            estilo = V4EstiloBoton.Secundario,
        )
        V4Boton("Volver a entrar", onClick = onVolver, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
    }
}

// ── Sesión vencida ─────────────────────────────────────────────────────────────────────────────────────────────────────────

@Composable
private fun V4PantallaSesionVencida(
    ui: AuthUi,
    vencida: SesionVencidaInfo,
    googleDisponible: Boolean,
    onCodigo: () -> Unit,
    onClave: () -> Unit,
    onGoogle: () -> Unit,
    onOtra: () -> Unit,
) {
    val c = LocalV4.current
    val correo = vencida.correo.orEmpty()
    val conGoogle = vencida.conGoogle && googleDisponible
    V4MarcoSimple(
        atras = null,
        accion = {
            if (conGoogle) V4BotonGoogle(onClick = onGoogle, ocupado = ui.busyGoogle, habilitado = !ui.busy)
            else V4Boton("Enviar código a mi correo", onClick = onCodigo, cargando = ui.busy)
        },
    ) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
            Spacer(Modifier.height(8.dp))
            Box(Modifier.size(88.dp).clip(CircleShape).background(colorDeCorreo(correo)), contentAlignment = Alignment.Center) {
                Text(inicialesDe(correo.substringBefore('@'), null), color = Color.White, style = V4Letra.FigL)
            }
            Spacer(Modifier.height(12.dp))
            Text(correo, color = c.tx2, style = V4Letra.Body, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(16.dp))
            Text("Tu sesión venció", color = c.tx, style = V4Letra.Title, textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(12.dp))
            Text(textoDeSesionVencida(vencida.perfil), color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.Center)
        }
        Spacer(Modifier.height(24.dp))
        ui.error?.let {
            V4MensajeDeEntrada(it, esError = true)
            Spacer(Modifier.height(16.dp))
        }
        if (conGoogle) V4Boton("Enviar código a mi correo", onClick = onCodigo, estilo = V4EstiloBoton.Secundario, cargando = ui.busy)
        V4Boton("Entrar con contraseña", onClick = onClave, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
        V4Boton("Usar otra cuenta", onClick = onOtra, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
    }
}

/**
 * Confirmar el correo ya con sesión: la misma pantalla del código, encima de la app y sin salir de la cuenta. Sin código
 * pendiente (se está pidiendo, o falló) dice qué pasa y deja cerrar.
 */
@Composable
fun V4ConfirmarCorreo(
    codigo: CodigoUi,
    error: String?,
    onVerificar: (codigo: String) -> Unit,
    onReenviar: () -> Unit,
    onCerrar: () -> Unit,
) {
    V4Tema(columna = false, barrasClaras = false) {
        BackHandler { onCerrar() }
        val pendiente = codigo.pendiente
        if (pendiente != null) {
            V4PantallaCodigo(codigo, pendiente.correo, pendiente.enviadoEnMs, false, onVerificar, onReenviar, onCerrar, confirmando = true)
        } else {
            V4MarcoSimple(atras = onCerrar, accion = { V4Boton("Cerrar", onClick = onCerrar) }) {
                V4MensajeDeEntrada(error ?: "Mandando tu código…", esError = error != null)
            }
        }
    }
}
