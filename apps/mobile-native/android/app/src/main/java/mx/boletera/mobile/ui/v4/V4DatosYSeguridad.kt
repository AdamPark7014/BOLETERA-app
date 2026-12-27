package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.data.Aparato
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.OffsetMapping
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.TransformedText
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlin.coroutines.cancellation.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.R
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.data.PerfilCuenta
import mx.boletera.mobile.data.ValidacionDePerfil
import mx.boletera.mobile.data.celularNacional
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.validarContrasenaNueva
import mx.boletera.mobile.data.validarPerfil

/** «222 555 0148» mientras se escribe: el campo sigue guardando solo dígitos. */
private val CELULAR_AGRUPADO = VisualTransformation { texto: AnnotatedString ->
    val digitos = texto.text
    TransformedText(
        AnnotatedString(V4DatosLogica.celularAgrupado(digitos)),
        object : OffsetMapping {
            override fun originalToTransformed(offset: Int): Int = V4DatosLogica.posicionAgrupada(digitos, offset)
            override fun transformedToOriginal(offset: Int): Int = V4DatosLogica.posicionSinAgrupar(digitos, offset)
        },
    )
}

/*
 * «Datos y seguridad» (Perfil), láminas 151 y 152: corregir el nombre y el celular, cambiar la contraseña y salir de todos los
 * aparatos. El correo no se edita aquí (es la llave de la cuenta): se enseña con candado, y para cambiarlo se escribe a soporte. Las
 * reglas son las de siempre (`validarPerfil`, `validarContrasenaNueva`); solo cambia cómo se ve.
 */
@Composable
fun V4DatosYSeguridadScreen(
    cuenta: CuentaApi,
    correo: String?,
    nombreInicial: String?,
    celularInicial: String?,
    onVolver: () -> Unit,
    /** Ya se guardó en el servidor: que la app actualice lo que muestra. */
    onPerfilGuardado: (PerfilCuenta) -> Unit,
    /** El servidor devolvió una sesión nueva (cambio de contraseña): hay que guardar sus tokens. */
    onSesionNueva: (String) -> Boolean,
    /** Se cerraron las demás sesiones en el servidor; también esta: salir. */
    onSalirDeTodos: () -> Unit,
    onEscribirASoporte: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    var nombre by rememberSaveable { mutableStateOf(nombreInicial.orEmpty()) }
    var celular by rememberSaveable { mutableStateOf(celularNacional(celularInicial).orEmpty()) }
    var errorNombre by remember { mutableStateOf<String?>(null) }
    var errorCelular by remember { mutableStateOf<String?>(null) }
    var errorGuardado by remember { mutableStateOf<String?>(null) }
    var guardando by remember { mutableStateOf(false) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var verContrasena by rememberSaveable { mutableStateOf(false) }
    var verSalirDeTodos by rememberSaveable { mutableStateOf(false) }
    var saliendo by remember { mutableStateOf(false) }
    var errorSalir by remember { mutableStateOf<String?>(null) }

    // Si el nombre o el celular llegan después (cuenta recién leída), se rellenan sin pisar lo que ya se escribió.
    LaunchedEffect(nombreInicial, celularInicial) {
        if (nombre.isBlank() && !nombreInicial.isNullOrBlank()) nombre = nombreInicial
        if (celular.isBlank()) celular = celularNacional(celularInicial).orEmpty()
    }

    fun guardar() {
        if (guardando) return
        errorGuardado = null
        aviso = null
        when (val v = validarPerfil(nombre, celular)) {
            is ValidacionDePerfil.Error -> {
                if (v.campo == "nombre") errorNombre = v.mensaje else errorCelular = v.mensaje
                return
            }
            ValidacionDePerfil.Ok -> Unit
        }
        val hayCambios = nombre.trim() != nombreInicial.orEmpty().trim() || celular != celularNacional(celularInicial).orEmpty()
        if (!hayCambios) {
            aviso = "Tus datos ya están al día."
            return
        }
        guardando = true
        alcance.launch {
            try {
                val p = cuenta.guardarPerfil(nombre, celular)
                if (p != null) {
                    onPerfilGuardado(p)
                    nombre = p.nombreCompleto
                    celular = celularNacional(p.celular).orEmpty()
                }
                aviso = "Guardamos tus datos."
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorGuardado = textoDeFalla(e, "guardar tus datos")
            } finally {
                guardando = false
            }
        }
    }

    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        BoxWithConstraints(Modifier.fillMaxSize().statusBarsPadding().imePadding()) {
            // Con muy poco alto (teléfono acostado con el teclado) el botón baja con el contenido en vez de tapar los campos.
            val botonFijo = maxHeight >= 420.dp
            val pie: @Composable () -> Unit = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    aviso?.let { V4AvisoDeTono(it, V4Tono.Ok) }
                    errorGuardado?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
                    V4Boton("Guardar cambios", cargando = guardando, onClick = { guardar() })
                }
            }
            Column(Modifier.fillMaxSize()) {
                Column(
                    Modifier.weight(1f).fillMaxWidth().v4Desplazable()
                        .padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 20.dp),
                    verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
                ) {
                    V4PantallaTitulo("Datos y seguridad", "", onVolver)

                    Column {
                        V4RotuloDeSeccion("Tus datos", Modifier.padding(bottom = 12.dp))
                        Column(verticalArrangement = Arrangement.spacedBy(18.dp)) {
                            V4Campo(
                                valor = nombre,
                                onCambio = { nombre = it.take(160); errorNombre = null; aviso = null },
                                etiqueta = "Nombre completo",
                                error = errorNombre,
                                teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, keyboardType = KeyboardType.Text),
                            )
                            V4CorreoFijo(correo, onEscribirASoporte)
                            V4Campo(
                                valor = celular,
                                onCambio = { celular = it.filter { d -> d.isDigit() }.take(10); errorCelular = null; aviso = null },
                                etiqueta = "Celular (+52, 10 dígitos)",
                                error = errorCelular,
                                ayuda = "Lo usamos solo para avisarte de tus boletos.",
                                transformacion = CELULAR_AGRUPADO,
                                teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
                            )
                        }
                    }

                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4RotuloDeSeccion("Seguridad")
                        V4Tarjeta {
                            V4FilaDeSeguridad(
                                icono = R.drawable.ph_lock_fill,
                                titulo = "Contraseña",
                                detalle = "Cambiarla o crear una",
                                modulo = "seguridad",
                                onClick = { aviso = null; verContrasena = true },
                            )
                            V4Linea()
                            V4FilaDeSeguridad(
                                icono = V4Gl.SignOut,
                                titulo = "Cerrar sesión en todos lados",
                                detalle = "Sales de este ${Aparato.nombre} y de cualquier otro aparato",
                                peligro = true,
                                onClick = { errorSalir = null; verSalirDeTodos = true },
                            )
                        }
                        errorSalir?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
                    }

                    if (!botonFijo) pie()
                }
                if (botonFijo) {
                    Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 16.dp)) { pie() }
                }
            }
        }

        if (verContrasena) {
            V4HojaDeContrasena(
                cuenta = cuenta,
                correo = correo,
                onCerrar = { verContrasena = false },
                onCambiada = { raw ->
                    verContrasena = false
                    aviso = if (onSesionNueva(raw)) "Listo: cambiaste tu contraseña. Cerramos tu sesión en los demás aparatos."
                    else "Cambiaste tu contraseña. Vuelve a entrar para seguir."
                },
            )
        }
        if (verSalirDeTodos) {
            V4HojaDeCuenta(onCerrar = { verSalirDeTodos = false }, cerrable = !saliendo) {
                V4TituloDeHoja(
                    "¿Cerrar sesión en todos lados?",
                    "Saldrás de este ${Aparato.nombre} y de cualquier otro aparato o navegador donde hayas entrado. Tus boletos no se pierden: " +
                        "al volver a entrar los ves igual.",
                )
                V4Boton(
                    if (saliendo) "Cerrando…" else "Cerrar en todos lados",
                    estilo = V4EstiloBoton.Peligro,
                    cargando = saliendo,
                    onClick = {
                        if (saliendo) return@V4Boton
                        saliendo = true
                        alcance.launch {
                            runCatching { cuenta.cerrarSesionEnTodosLados() }
                                .onSuccess { saliendo = false; verSalirDeTodos = false; onSalirDeTodos() }
                                .onFailure {
                                    saliendo = false
                                    verSalirDeTodos = false
                                    errorSalir = textoDeFalla(it, "cerrar tus sesiones")
                                }
                        }
                    },
                )
                V4BotonCancelar({ verSalirDeTodos = false }, habilitado = !saliendo)
            }
        }
    }
}

/** El correo, apagado y con candado; debajo, cómo se cambia (ese renglón abre el correo a soporte). */
@Composable
private fun V4CorreoFijo(correo: String?, onEscribirASoporte: () -> Unit) {
    val c = LocalV4.current
    Column {
        Column(Modifier.semantics(mergeDescendants = true) {}) {
            Text("Correo", color = c.tx2, style = V4Letra.LabelStrong, modifier = Modifier.padding(bottom = 8.dp))
            Row(
                Modifier.fillMaxWidth().heightIn(min = V4Dim.Boton).clip(RoundedCornerShape(V4Dim.RMd)).background(c.bg2)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(correo ?: "Sin correo", color = c.tx2, style = V4Letra.Body, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(12.dp))
                V4Icono(R.drawable.ph_lock, c.tx2, tam = 18.dp, descripcion = "No se puede editar")
            }
        }
        Box(
            Modifier.fillMaxWidth().heightIn(min = V4Dim.Tap)
                .clickable(role = Role.Button, onClickLabel = "Escribir a soporte", onClick = onEscribirASoporte),
            contentAlignment = Alignment.CenterStart,
        ) {
            Text(
                buildAnnotatedString {
                    append("Para cambiar tu correo, ")
                    withStyle(SpanStyle(textDecoration = TextDecoration.Underline)) { append("escríbenos") }
                    append(".")
                },
                color = c.tx3,
                style = V4Letra.Meta,
            )
        }
    }
}

/** Una fila de «Seguridad»: su glifo en un cuadro gris, título, frase y la flecha. */
@Composable
private fun V4FilaDeSeguridad(
    @DrawableRes icono: Int,
    titulo: String,
    detalle: String,
    onClick: () -> Unit,
    peligro: Boolean = false,
    /** Clave del ícono 3D; sin ella, el glifo en su cuadro. */
    modulo: String? = null,
) {
    val c = LocalV4.current
    Row(
        Modifier.fillMaxWidth().clickable(role = Role.Button, onClick = onClick).heightIn(min = 72.dp)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (modulo != null) V4IconoModulo(modulo, tam = 40.dp)
        else Box(Modifier.size(40.dp).clip(RoundedCornerShape(V4Dim.RSm)).background(if (peligro) c.badBg else c.bg2), contentAlignment = Alignment.Center) {
            V4Icono(icono, if (peligro) c.bad else c.tx2, tam = 22.dp)
        }
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(titulo, color = if (peligro) c.bad else c.tx, style = V4Letra.Strong)
            Text(detalle, color = c.tx3, style = V4Letra.Meta)
        }
        Spacer(Modifier.width(12.dp))
        V4Icono(V4Gl.CaretRight, c.tx, tam = 16.dp)
    }
}

/** Título y explicación de una hoja. */
@Composable
private fun V4TituloDeHoja(titulo: String, explicacion: String) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(titulo, color = c.tx, style = V4Letra.Title.copy(fontSize = 24.sp, lineHeight = 28.sp), modifier = Modifier.semantics { heading() })
        Text(explicacion, color = c.tx3, style = V4Letra.Body)
    }
}

@Composable
private fun V4HojaDeContrasena(cuenta: CuentaApi, correo: String?, onCerrar: () -> Unit, onCambiada: (String) -> Unit) {
    val c = LocalV4.current
    val alcance = rememberCoroutineScope()
    var conCodigo by rememberSaveable { mutableStateOf(false) }
    var actual by rememberSaveable { mutableStateOf("") }
    var nueva by rememberSaveable { mutableStateOf("") }
    var repetida by rememberSaveable { mutableStateOf("") }
    var codigo by rememberSaveable { mutableStateOf("") }
    var codigoPedido by rememberSaveable { mutableStateOf(false) }
    var pidiendoCodigo by remember { mutableStateOf(false) }
    var enviando by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }

    fun pedirCodigo() {
        val destino = correo ?: return
        if (pidiendoCodigo) return
        pidiendoCodigo = true
        error = null
        alcance.launch {
            runCatching { cuenta.pedirCodigoParaContrasena(destino) }
                .onSuccess { pidiendoCodigo = false; codigoPedido = true }
                .onFailure { pidiendoCodigo = false; error = textoDeFalla(it, "mandarte el código") }
        }
    }

    V4HojaDeCuenta(onCerrar = onCerrar, cerrable = !enviando) {
        V4TituloDeHoja(
            if (conCodigo) "Crear una contraseña" else "Cambiar contraseña",
            if (conCodigo) {
                "Te mandamos un código de 6 dígitos a ${correo ?: "tu correo"}. Con él creas tu contraseña."
            } else {
                "Al cambiarla cerramos tu sesión en los demás aparatos, y este ${Aparato.nombre} sigue entrando."
            },
        )
        if (!conCodigo) {
            V4Campo(
                valor = actual,
                onCambio = { actual = it.take(128); error = null },
                etiqueta = "Contraseña actual",
                transformacion = PasswordVisualTransformation(),
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password),
            )
        } else if (codigoPedido) {
            V4Campo(
                valor = codigo,
                onCambio = { codigo = it.filter { d -> d.isDigit() }.take(6); error = null },
                etiqueta = "Código de 6 dígitos",
                teclado = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            )
        }
        if (!conCodigo || codigoPedido) {
            V4Campo(
                valor = nueva,
                onCambio = { nueva = it.take(128); error = null },
                etiqueta = "Contraseña nueva (8 o más)",
                transformacion = PasswordVisualTransformation(),
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password),
                ayuda = "Usa 8 caracteres o más. Una frase larga es más segura que una palabra.",
            )
            V4Campo(
                valor = repetida,
                onCambio = { repetida = it.take(128); error = null },
                etiqueta = "Repite la contraseña nueva",
                transformacion = PasswordVisualTransformation(),
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password),
            )
        }
        error?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
        V4Boton(
            if (conCodigo) (if (codigoPedido) "Crear contraseña" else "Mandarme el código") else "Cambiar contraseña",
            cargando = enviando || (conCodigo && !codigoPedido && pidiendoCodigo),
            onClick = {
                if (enviando) return@V4Boton
                if (conCodigo && !codigoPedido) {
                    pedirCodigo()
                    return@V4Boton
                }
                val problema = validarContrasenaNueva(actual, nueva, repetida, conCodigo, codigo)
                if (problema != null) {
                    error = problema
                    return@V4Boton
                }
                enviando = true
                error = null
                alcance.launch {
                    runCatching { cuenta.cambiarContrasena(if (conCodigo) null else actual, nueva, if (conCodigo) codigo else null) }
                        .onSuccess { raw -> enviando = false; onCambiada(raw) }
                        .onFailure { enviando = false; error = textoDeFalla(it, "cambiar tu contraseña") }
                }
            },
        )
        V4BotonCancelar(onCerrar, habilitado = !enviando)
        // Quien entra con código no tiene contraseña actual: la crea con un código a su correo.
        if (correo != null) {
            V4Boton(
                if (conCodigo) "Mejor uso mi contraseña actual" else "No tengo contraseña (entro con código)",
                onClick = { conCodigo = !conCodigo; error = null },
                estilo = V4EstiloBoton.Texto,
                habilitado = !enviando,
                alto = V4Dim.Tap,
            )
            if (conCodigo && codigoPedido) {
                V4Boton("Mandar otro código", onClick = { pedirCodigo() }, estilo = V4EstiloBoton.Texto, cargando = pidiendoCodigo, alto = V4Dim.Tap)
            }
        }
    }
}
