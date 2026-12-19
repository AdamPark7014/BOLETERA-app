package mx.boletera.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.RadioButtonUnchecked
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material3.AlertDialog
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
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.data.SesionVencidaInfo
import mx.boletera.mobile.data.textoDeSesionVencida
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.BotonGoogle
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.CasillaBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.SeparadorO
import mx.boletera.mobile.ui.comun.TopBarBT
import mx.boletera.mobile.ui.comun.TransformacionCelular
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.abrirEnNavegador
import mx.boletera.mobile.ui.comun.barrasYTeclado
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.soloDigitosCelular
import mx.boletera.mobile.ui.comun.tecladoVisible

/*
 * Entrar y Crear cuenta. Reglas de esta pantalla (capataz r1 y r2):
 *  - Los botones nunca se apagan: al tocarlos sin datos marcan qué falta, con mensaje y borde rojo.
 *  - En teléfono el botón principal va FIJO abajo, fuera del desplazamiento: con teclado, letra 2.0 o poco
 *    alto siempre se ve entero (r2 G-11). En tableta va debajo de los campos y el conjunto se centra.
 *  - Con el teclado abierto se ven el campo activo, su ayuda y el botón, y el encabezado se compacta.
 *  - El mensaje del servidor (error o aviso) ocupa el lugar de la frase de apoyo: no empuja nada.
 *  - Con 600 dp o más el formulario se centra con tope de ancho; en horizontal va en dos columnas:
 *    la marca a la izquierda y el formulario a la derecha (r2 G-10).
 *  - Al abrir la app en frío el teclado NO sube solo: Android le da el primer foco al primer campo y aquí
 *    se le quita hasta que la persona toque algo (r2 G-08).
 *  - Todo va en múltiplos de 8; los márgenes son los de `Esp`.
 *  - Los campos se validan al salir de cada uno, no todos de golpe; Continuar marca un error a la vez.
 *
 * «Continuar con Google» va arriba de los campos, con una raya «o» en medio, y solo aparece si la app trae su
 * ID de cliente de Google y el API lo tiene configurado (`googleDisponible`). Apple NO va en Android: la tienda
 * de Apple solo lo exige en iOS. Con el teclado abierto el botón se esconde para dejar lugar a los campos.
 *
 * Pendiente (decisión de Adam, r2 G-12): verificar el celular por SMS en un tercer paso. La pared de login se
 * queda: la app necesita cuenta, así que aquí no hay «ver eventos sin cuenta».
 */

/** Lo que la pantalla de acceso necesita saber del ViewModel. */
data class AuthUi(
    val busy: Boolean = false,
    val error: String? = null,
    val aviso: String? = null,
    /** Se está entrando con Google (selector abierto o servidor respondiendo): el botón de Google gira. */
    val busyGoogle: Boolean = false,
)

/** El bloque «Continuar con Google» + «o» que va arriba de los campos de Entrar y de Crear cuenta. */
@Composable
private fun BloqueGoogle(ui: AuthUi, onGoogle: () -> Unit) {
    BotonGoogle(onClick = onGoogle, ocupado = ui.busyGoogle, habilitado = !ui.busy)
    Spacer(Modifier.height(Esp.M))
    SeparadorO()
    Spacer(Modifier.height(Esp.M))
}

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

    /**
     * Índice del primer campo con falta en el paso 1 (0 nombre, 1 apellido, 2 correo, 3 celular), o -1 si
     * todo está bien. «Continuar» marca hasta ese campo y no más: un error a la vez, no cuatro de golpe.
     */
    fun primerCampoConFalta(nombre: String, apellido: String, correo: String, celular: String): Int = listOf(
        nombre.isBlank(),
        apellido.isBlank(),
        errorCorreo(correo) != null,
        errorCelular(celular) != null,
    ).indexOf(true)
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
 * Con `intro` vacío y `altoMin` en 0 solo ocupa lugar cuando hay mensaje.
 */
@Composable
private fun ZonaMensaje(intro: String, ui: AuthUi, compacto: Boolean, altoMin: Dp) {
    val piel = LocalPiel.current
    val mensaje = ui.error ?: ui.aviso
    Box(Modifier.fillMaxWidth().heightIn(min = if (compacto && mensaje == null) 0.dp else altoMin)) {
        Crossfade(targetState = mensaje to (ui.error != null), label = "mensaje") { (texto, esError) ->
            if (texto == null) {
                if (!compacto && intro.isNotEmpty()) Text(intro, style = Tipo.Cuerpo, color = piel.tintaSuave)
            } else {
                BannerBT(texto, esError)
            }
        }
    }
}

/** Degradado de 16 dp en el borde del área que se desplaza: el texto se pierde suave, no con un corte. */
@Composable
private fun BoxScope.Desvanecido(arriba: Boolean) {
    val piel = LocalPiel.current
    Box(
        Modifier
            .align(if (arriba) Alignment.TopCenter else Alignment.BottomCenter)
            .fillMaxWidth()
            .height(Esp.M)
            .background(
                Brush.verticalGradient(
                    if (arriba) listOf(piel.fondo, Color.Transparent) else listOf(Color.Transparent, piel.fondo),
                ),
            ),
    )
}

/**
 * Columna de una pantalla de acceso: el contenido se desplaza y, si `botonFijo`, las acciones (Entrar y
 * el enlace a Crear cuenta) quedan abajo, fuera del desplazamiento. Sin botón fijo las acciones van al
 * final del contenido. Con `centrar` el conjunto queda en medio de la altura disponible.
 */
@Composable
private fun PanelAcceso(
    modifier: Modifier,
    centrar: Boolean,
    botonFijo: Boolean,
    acciones: @Composable () -> Unit,
    /** Cambia cuando aparece o se corrige un error: con botón fijo se baja hasta el final para verlo entero (AUTH-A4-05). */
    claveDeError: Any? = null,
    contenido: @Composable () -> Unit,
) {
    val desplazamiento = rememberScrollState()
    if (botonFijo && claveDeError != null) {
        LaunchedEffect(claveDeError) {
            delay(220)
            desplazamiento.animateScrollTo(desplazamiento.maxValue)
        }
    }
    Column(modifier) {
        Box(
            Modifier.weight(1f).fillMaxWidth(),
            contentAlignment = if (centrar) Alignment.Center else Alignment.TopStart,
        ) {
            Column(Modifier.fillMaxWidth().verticalScroll(desplazamiento)) {
                contenido()
                if (!botonFijo) {
                    Spacer(Modifier.height(Esp.M))
                    acciones()
                    Spacer(Modifier.height(Esp.M))
                } else {
                    // Aire al final para que el degradado de abajo no se coma la última línea (el error de la contraseña).
                    Spacer(Modifier.height(Esp.L))
                }
            }
            if (botonFijo) Desvanecido(arriba = false)
        }
        if (botonFijo) {
            Column(Modifier.padding(top = Esp.S, bottom = Esp.M)) { acciones() }
        }
    }
}

/** «¿Primera vez? Crea tu cuenta» como un solo texto: con letra grande baja de renglón sin cortarse. */
@Composable
private fun EnlaceCrearCuenta(onClick: () -> Unit) {
    val piel = LocalPiel.current
    val texto = buildAnnotatedString {
        withStyle(SpanStyle(color = piel.tintaSuave)) { append("¿Primera vez? ") }
        withStyle(SpanStyle(color = piel.acento, fontWeight = FontWeight.SemiBold)) { append("Crea tu cuenta") }
    }
    Box(
        Modifier.fillMaxWidth().heightIn(min = Alto.Toque).clickable(role = Role.Button, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Text(texto, style = Tipo.Secundario, textAlign = TextAlign.Center)
    }
}

/** Entrar: la misma puerta para compradores, promotores y todo el equipo. */
@Composable
fun LoginScreen(
    ui: AuthUi,
    onEntrar: (correo: String, contrasena: String) -> Unit,
    onOlvide: (correo: String) -> Unit,
    onCrearCuenta: () -> Unit,
    /** Hay ID de cliente de Google y el API lo acepta: se muestra «Continuar con Google». */
    googleDisponible: Boolean = false,
    onGoogle: () -> Unit = {},
    /**
     * La sesión de una persona del equipo venció (taquilla, puerta, promotor, admin): la pantalla lo dice («Tu sesión
     * venció»), trae su correo, no ofrece «Crea tu cuenta» y avisa que su turno o su cola siguen en el teléfono. Sin
     * esto es la pantalla de siempre del comprador.
     */
    vencida: SesionVencidaInfo? = null,
) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    val teclado = LocalSoftwareKeyboardController.current
    val compacto = tecladoVisible()
    val grande = letraGrande()
    var correo by rememberSaveable { mutableStateOf(vencida?.correo.orEmpty()) }
    val apoyo = if (vencida == null) "Entra para ver y mostrar tus boletos." else textoDeSesionVencida(vencida.perfil)
    var contrasena by rememberSaveable { mutableStateOf("") }
    var tocoCorreo by rememberSaveable { mutableStateOf(false) }
    var tocoClave by rememberSaveable { mutableStateOf(false) }
    var avisoOlvide by remember { mutableStateOf<String?>(null) }
    // El mensaje del servidor es del intento anterior: en cuanto la persona corrige algo deja de verse.
    var uiOculto by remember { mutableStateOf<AuthUi?>(null) }
    val uiVisible = if (uiOculto == ui) ui.copy(error = null, aviso = null) else ui
    val enfocarCorreo = remember { FocusRequester() }
    val enfocarClave = remember { FocusRequester() }

    // Forma de la pantalla por su tamaño real (no por el espacio que deja el teclado, que haría saltar el diseño).
    val configuracion = LocalConfiguration.current
    val anchoPantalla = configuracion.screenWidthDp.toFloat()
    val altoPantalla = configuracion.screenHeightDp.toFloat()
    val dosColumnas = Adaptable.dosPaneles(anchoPantalla, altoPantalla)
    val tableta = minOf(anchoPantalla, altoPantalla) >= Adaptable.CORTE_MEDIA
    // El botón va fijo solo si, con la letra que trae el teléfono, sobra sitio para los campos; si no, fluye con ellos
    // y nada queda tapado ni a medias (capataz r3, C-01).
    val escalaLetra = LocalDensity.current.fontScale
    val botonFijo = !tableta && !(dosColumnas && compacto) &&
        Adaptable.botonDeFormularioFijo(altoPantalla, escalaLetra, conEnlace = vencida == null)
    var verOlvide by rememberSaveable { mutableStateOf(false) }

    // Arranque en frío (r2 G-08): Android entrega el primer foco al primer campo y sube el teclado sin que
    // nadie lo pida. Se quita el foco al abrir y otra vez poco después, salvo que la persona ya haya tocado algo.
    var interactuo by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        if (!interactuo) {
            foco.clearFocus()
            teclado?.hide()
            delay(350)
            if (!interactuo) {
                foco.clearFocus()
                teclado?.hide()
            }
        }
    }

    val errCorreo = if (tocoCorreo) ReglasRegistro.errorCorreo(correo) else null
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

    // El encabezado ocupa poco: la placa de la marca y un título de una línea. Antes se comía ~40 % de la altura y dejaba
    // la contraseña a medias en la primera vista (C-01). Solo en tableta el título es el grande.
    val tituloGrande = tableta && !grande && !compacto && vencida == null
    val marca: @Composable () -> Unit = {
        if (!compacto) {
            PlacaMarca(if (tituloGrande) 96.dp else 72.dp)
            Spacer(Modifier.height(if (tituloGrande) Esp.L else Esp.M))
        }
        Text(
            when {
                vencida != null -> "Tu sesión venció"
                tituloGrande -> "Tu lugar\nte espera"
                else -> "Tu lugar te espera"
            },
            style = if (tituloGrande) Tipo.Display else Tipo.Titulo,
            color = piel.tinta,
        )
    }

    // El equipo que entra con contraseña no ve el botón de Google; el que entró con Google, sí.
    val verGoogle = googleDisponible && !compacto && (vencida == null || vencida.conGoogle || vencida.perfil == Perfil.COMPRADOR)
    val google: @Composable () -> Unit = {
        BloqueGoogle(ui) { foco.clearFocus(); uiOculto = null; avisoOlvide = null; onGoogle() }
    }

    val campos: @Composable () -> Unit = {
        // En dos columnas (teléfono acostado, tableta horizontal) Google va en la columna de la marca: los campos y el botón
        // «Entrar» caben juntos en los ~390 dp de alto y ya no queda una rendija pegada al borde (AUTH-A4-03).
        if (verGoogle && !dosColumnas) google()
        CampoBT(
            correo,
            { correo = it; avisoOlvide = null; uiOculto = ui },
            "Correo",
            // El aviso de «¿Olvidaste?» es informativo: va como ayuda neutra, no como error en rojo (r2 A-m5).
            error = if (avisoOlvide != null) null else errCorreo,
            ayuda = avisoOlvide,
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
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(
                onClick = {
                    uiOculto = null
                    // Con el correo ya escrito y bueno se manda directo; si no, un cuadro lo pide aquí mismo (C-m4):
                    // antes eran dos toques y un mensaje de error para algo que debe abrir y pedir el correo.
                    if (ReglasRegistro.errorCorreo(correo) == null) {
                        foco.clearFocus()
                        onOlvide(correo)
                    } else {
                        verOlvide = true
                    }
                },
                // Sin sangría lateral: el texto termina justo en el borde derecho de los campos.
                contentPadding = PaddingValues(horizontal = 0.dp),
                modifier = Modifier.heightIn(min = Alto.Toque),
            ) {
                Text("¿Olvidaste tu contraseña?", style = Tipo.Secundario.seminegrita(), color = piel.acento)
            }
        }
    }

    val puedeCrearCuenta = vencida == null || vencida.perfil == Perfil.COMPRADOR
    val acciones: @Composable () -> Unit = {
        BotonBT("Entrar", onClick = { intentar() }, cargando = ui.busy)
        // Con el teclado arriba y el botón fijo, el enlace se esconde: ya no hay lugar y la persona está escribiendo.
        // Una persona del equipo con la sesión vencida ya tiene cuenta: no se le ofrece crear otra.
        if (!dosColumnas && !(compacto && botonFijo) && puedeCrearCuenta) {
            Spacer(Modifier.height(Esp.S))
            EnlaceCrearCuenta(onCrearCuenta)
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(piel.fondo)
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                    interactuo = true
                }
            },
    ) {
        // Primer foco de la pantalla: de 1 dp, sin voz de TalkBack. Recibe el foco inicial en lugar del campo Correo.
        Box(Modifier.size(1.dp).focusable().clearAndSetSemantics { })
        Box(Modifier.fillMaxSize().barrasYTeclado()) {
            if (dosColumnas) {
                // Horizontal: la marca a la izquierda, el formulario a la derecha, centrado y con tope de ancho.
                ContenidoCentrado {
                    Row(
                        Modifier.fillMaxSize().padding(horizontal = Esp.MargenForma),
                        horizontalArrangement = Arrangement.spacedBy(Esp.XL),
                    ) {
                        Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.CenterStart) {
                            Column(Modifier.verticalScroll(rememberScrollState())) {
                                marca()
                                Spacer(Modifier.height(Esp.S))
                                Text(apoyo, style = Tipo.Cuerpo, color = piel.tintaSuave)
                                if (verGoogle) {
                                    Spacer(Modifier.height(Esp.L))
                                    Column(Modifier.widthIn(max = Adaptable.AnchoFormaPanel)) { google() }
                                }
                                // «Crea tu cuenta» también se queda en esta columna: libera altura en la de los campos.
                                if (!compacto && puedeCrearCuenta) {
                                    Spacer(Modifier.height(Esp.S))
                                    Column(Modifier.widthIn(max = Adaptable.AnchoFormaPanel)) { EnlaceCrearCuenta(onCrearCuenta) }
                                }
                            }
                        }
                        Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                            PanelAcceso(
                                Modifier.widthIn(max = Adaptable.AnchoFormaPanel).fillMaxHeight(),
                                centrar = true,
                                botonFijo = botonFijo,
                                acciones = acciones,
                            ) {
                                Spacer(Modifier.height(Esp.S))
                                // El mensaje del servidor va junto a los campos, no en la columna de la marca.
                                ZonaMensaje("", uiVisible, compacto = false, altoMin = 0.dp)
                                Spacer(Modifier.height(Esp.S))
                                campos()
                            }
                        }
                    }
                }
            } else {
                // Teléfono vertical: columna de la pantalla. Tableta vertical: la misma, centrada y con tope de ancho.
                ContenidoCentrado(maximo = if (tableta) Adaptable.AnchoFormaTableta else Adaptable.AnchoForma) {
                    PanelAcceso(
                        Modifier.fillMaxSize().padding(horizontal = Esp.MargenForma),
                        centrar = tableta,
                        botonFijo = botonFijo,
                        acciones = acciones,
                        claveDeError = if (errCorreo != null || errClave != null || uiVisible.error != null) {
                            listOf(errCorreo, errClave, uiVisible.error)
                        } else null,
                    ) {
                        Spacer(Modifier.height(if (compacto) Esp.M else if (tableta) Esp.L else Esp.XL))
                        marca()
                        Spacer(Modifier.height(Esp.S))
                        ZonaMensaje(apoyo, uiVisible, compacto, altoMin = Esp.XXL + Esp.L)
                        Spacer(Modifier.height(Esp.M))
                        campos()
                    }
                }
            }
        }
    }

    if (verOlvide) {
        DialogoOlvide(
            correoInicial = correo,
            onEnviar = { c ->
                verOlvide = false
                correo = c
                foco.clearFocus()
                onOlvide(c)
            },
            onCancelar = { verOlvide = false },
        )
    }
}

/** «¿Olvidaste tu contraseña?» sin correo escrito: pide el correo en un cuadro y manda el enlace (C-m4). */
@Composable
private fun DialogoOlvide(correoInicial: String, onEnviar: (String) -> Unit, onCancelar: () -> Unit) {
    val piel = LocalPiel.current
    var correo by rememberSaveable { mutableStateOf(correoInicial) }
    var intento by rememberSaveable { mutableStateOf(false) }
    val error = if (intento) ReglasRegistro.errorCorreo(correo) else null
    AlertDialog(
        onDismissRequest = onCancelar,
        containerColor = piel.superficie,
        titleContentColor = piel.tinta,
        textContentColor = piel.tintaSuave,
        title = { Text("Recupera tu contraseña", style = Tipo.Titulo.copy(fontSize = 22.sp, lineHeight = 26.sp)) },
        text = {
            Column {
                Text("Escribe el correo de tu cuenta y te mandamos el enlace.", style = Tipo.Cuerpo, color = piel.tintaSuave)
                Spacer(Modifier.height(Esp.M))
                CampoBT(
                    correo,
                    { correo = it },
                    "Correo",
                    error = error,
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done),
                    acciones = KeyboardActions(onDone = {
                        intento = true
                        if (ReglasRegistro.errorCorreo(correo) == null) onEnviar(correo.trim())
                    }),
                )
            }
        },
        confirmButton = {
            TextButton(
                onClick = {
                    intento = true
                    if (ReglasRegistro.errorCorreo(correo) == null) onEnviar(correo.trim())
                },
                modifier = Modifier.heightIn(min = Alto.Toque),
            ) { Text("Enviar enlace", style = Tipo.Cuerpo.seminegrita(), color = piel.acento) }
        },
        dismissButton = {
            TextButton(onClick = onCancelar, modifier = Modifier.heightIn(min = Alto.Toque)) {
                Text("Cancelar", style = Tipo.Cuerpo, color = piel.tintaSuave)
            }
        },
    )
}

/**
 * Crear cuenta en dos pasos, como las boleteras grandes: primero quién eres y cómo
 * te contactamos (correo y celular), luego contraseña y aceptar términos.
 * La barra de arriba y el botón de abajo quedan fijos; solo los campos se desplazan.
 * Con 600 dp o más el formulario se centra con tope de ancho.
 */
@Composable
fun RegistroScreen(
    ui: AuthUi,
    onCrear: (nombre: String, apellido: String, correo: String, celular: String, contrasena: String, preventas: Boolean) -> Unit,
    onVolver: () -> Unit,
    /** Hay ID de cliente de Google y el API lo acepta: el paso 1 muestra «Continuar con Google». */
    googleDisponible: Boolean = false,
    onGoogle: () -> Unit = {},
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val foco = LocalFocusManager.current
    val compacto = tecladoVisible()
    // Teléfono horizontal (poco alto): la barra y la frase de apoyo se compactan para dejar lugar a los campos.
    val altoBajo = LocalConfiguration.current.screenHeightDp < 480
    val compactoVista = compacto || altoBajo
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
    // Con la contraseña corta no se repite el mensaje: ya lo dice la lista de requisitos, que se pone en rojo (r2 A-m4).
    val errClave = if (tocoClave && contrasena.isEmpty()) ReglasRegistro.errorClaveNueva(contrasena) else null
    val errTerminos = if (intentoTerminos && !terminos) "Acepta los términos para crear tu cuenta." else null

    // El error del servidor habla de lo que se envió: en cuanto la persona cambia algo, deja de verse.
    val firmaActual = listOf(nombre, apellido, correo, celular, contrasena, terminos.toString(), preventas.toString())
    var firmaDelError by remember { mutableStateOf<List<String>?>(null) }
    LaunchedEffect(ui.error, ui.aviso) { firmaDelError = firmaActual }
    val uiVisible = if ((ui.error != null || ui.aviso != null) && firmaDelError != firmaActual) ui.copy(error = null, aviso = null) else ui

    BackHandler(enabled = paso == 2) { paso = 1 }

    fun continuar() {
        val primero = ReglasRegistro.primerCampoConFalta(nombre, apellido, correo, celular)
        if (primero < 0) {
            foco.clearFocus()
            paso = 2
            return
        }
        // Se marca hasta el primer campo con falta (los de antes están bien): un error a la vez.
        tocoNombre = true
        if (primero >= 1) tocoApellido = true
        if (primero >= 2) tocoCorreo = true
        if (primero >= 3) tocoCelular = true
        when (primero) {
            0 -> enfocarNombre.requestFocus()
            1 -> enfocarApellido.requestFocus()
            2 -> enfocarCorreo.requestFocus()
            else -> enfocarCelular.requestFocus()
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

    // En teléfono vertical el botón va fijo abajo si sobra sitio para los campos; si no (letra grande, poca altura) fluye con
    // ellos. Acostado el formulario va en dos columnas y el botón fluye al final de los campos (C-03, C-04).
    val configuracion = LocalConfiguration.current
    val dosColumnas = Adaptable.dosPaneles(configuracion.screenWidthDp.toFloat(), configuracion.screenHeightDp.toFloat())
    val escalaLetra = LocalDensity.current.fontScale
    // Tableta vertical: el botón va pegado a los campos (no a 270 px de ellos, AUTH-A4-07) y el conjunto se centra.
    val tableta = minOf(configuracion.screenWidthDp, configuracion.screenHeightDp) >= Adaptable.CORTE_MEDIA.toInt()
    val botonFijo = !dosColumnas && !tableta &&
        Adaptable.botonDeFormularioFijo(configuracion.screenHeightDp.toFloat(), escalaLetra, conEnlace = false)
    // Con letra grande la frase de apoyo no gasta el primer pantallazo: queda el aviso del servidor si lo hay.
    val sinIntro = compactoVista || escalaLetra > 1.15f

    val progreso: @Composable () -> Unit = {
        Column(Modifier.fillMaxWidth()) {
            if (!compactoVista) {
                Text("Paso $paso de 2", style = Tipo.Secundario, color = piel.tintaSuave)
                Spacer(Modifier.height(Esp.S))
            }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                repeat(2) { i ->
                    Box(
                        Modifier
                            .weight(1f)
                            .height(4.dp)
                            .background(if (i < paso) piel.acento else piel.borde, RoundedCornerShape(2.dp)),
                    )
                }
            }
        }
    }

    val formulario: @Composable () -> Unit = {
        ZonaMensaje(
            intro = if (paso == 1) "Tus boletos quedan en tu perfil y los ves en cualquier teléfono."
            else "Con esta contraseña entras desde cualquier teléfono.",
            ui = uiVisible,
            compacto = sinIntro,
            altoMin = Esp.XXL + Esp.M,
        )
        Spacer(Modifier.height(Esp.M))
        if (paso == 1) {
            if (googleDisponible && !compactoVista) {
                BloqueGoogle(ui) { foco.clearFocus(); onGoogle() }
            }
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
            CampoBT(
                celular, { celular = soloDigitosCelular(it) }, "Celular",
                error = errCelular,
                ayuda = "Para avisarte de cambios en tu evento.",
                // La lada va DENTRO del campo (alineado con los demás), no fuera sangrando el formulario (C-m2).
                prefijo = "+52",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Phone, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { foco.clearFocus() }),
                transformacion = TransformacionCelular,
                enfoque = enfocarCelular,
                alPerderEnfoque = { tocoCelular = true },
            )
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
            val corta = tocoClave && contrasena.isNotEmpty() && !cumple
            val colorRequisito = when {
                cumple -> piel.exito
                corta -> piel.peligro
                else -> piel.tintaSuave
            }
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(start = Esp.M, top = Esp.S)) {
                Icon(
                    when {
                        cumple -> Icons.Outlined.CheckCircle
                        corta -> Icons.Outlined.ErrorOutline
                        else -> Icons.Outlined.RadioButtonUnchecked
                    },
                    contentDescription = null,
                    tint = colorRequisito,
                    modifier = Modifier.size(16.dp),
                )
                Spacer(Modifier.width(Esp.S))
                Text("8 caracteres o más", style = Tipo.Secundario, color = colorRequisito)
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
    }

    val boton: @Composable () -> Unit = {
        if (paso == 1) {
            BotonBT("Continuar", onClick = { continuar() })
        } else {
            BotonBT("Crear cuenta", onClick = { crear() }, cargando = ui.busy)
        }
    }

    Box(Modifier.fillMaxSize().background(piel.fondo).barrasYTeclado()) {
        ContenidoCentrado(maximo = if (dosColumnas) Adaptable.AnchoForma * 2 else if (tableta) Adaptable.AnchoFormaTableta else Adaptable.AnchoForma) {
            Column(Modifier.fillMaxSize()) {
                TopBarBT(
                    titulo = if (paso == 1) "Crea tu cuenta" else "Protege tu cuenta",
                    onAtras = { if (paso == 2) paso = 1 else onVolver() },
                    compacto = compactoVista,
                    margen = Esp.MargenForma,
                )
                if (dosColumnas) {
                    // Horizontal: la marca y el avance a la izquierda; el formulario, en una columna de 480 dp como máximo, a la
                    // derecha, con el botón al final de los campos (no encima de ellos).
                    Row(
                        Modifier.weight(1f).fillMaxWidth().padding(horizontal = Esp.MargenForma),
                        horizontalArrangement = Arrangement.spacedBy(Esp.XL),
                    ) {
                        Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.Center) {
                            PlacaMarca(72.dp)
                            Spacer(Modifier.height(Esp.M))
                            progreso()
                        }
                        Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.TopCenter) {
                            Column(
                                Modifier
                                    .widthIn(max = Adaptable.AnchoFormaPanel)
                                    .fillMaxWidth()
                                    .verticalScroll(rememberScrollState()),
                            ) {
                                formulario()
                                Spacer(Modifier.height(Esp.M))
                                boton()
                                Spacer(Modifier.height(Esp.L))
                            }
                        }
                    }
                } else {
                    // «Paso 1 de 2» va aquí, con aire propio, y no pegado al título (r2 A-m6).
                    Column(Modifier.fillMaxWidth().padding(horizontal = Esp.MargenForma, vertical = Esp.S)) { progreso() }
                    Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = if (tableta) Alignment.Center else Alignment.TopStart) {
                        Column(
                            (if (tableta) Modifier.fillMaxWidth() else Modifier.fillMaxSize())
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = Esp.MargenForma),
                        ) {
                            Spacer(Modifier.height(Esp.M))
                            formulario()
                            Spacer(Modifier.height(Esp.M))
                            if (!botonFijo) {
                                boton()
                            }
                            // Aire al final: con botón fijo el degradado de abajo no se come el último mensaje.
                            Spacer(Modifier.height(Esp.L))
                        }
                        Desvanecido(arriba = true)
                        if (botonFijo) Desvanecido(arriba = false)
                    }
                    if (botonFijo) {
                        Box(Modifier.padding(horizontal = Esp.MargenForma).padding(top = Esp.S, bottom = Esp.M)) { boton() }
                    }
                }
            }
        }
    }
}
