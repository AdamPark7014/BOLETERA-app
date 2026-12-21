package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.CuentaApi
import mx.boletera.mobile.data.PerfilCuenta
import mx.boletera.mobile.data.ValidacionDePerfil
import mx.boletera.mobile.data.celularLegible
import mx.boletera.mobile.data.celularNacional
import mx.boletera.mobile.data.textoDeFalla
import mx.boletera.mobile.data.validarContrasenaNueva
import mx.boletera.mobile.data.validarPerfil

/*
 * «Datos y seguridad» (Perfil), diseño v4: corregir el nombre y el celular, cambiar la contraseña y salir de todos los aparatos.
 * El correo no se edita aquí (es la llave de la cuenta): se enseña, y para cambiarlo se escribe a soporte. Las reglas son las de
 * siempre (`validarPerfil`, `validarContrasenaNueva`); solo cambia cómo se ve.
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
    val c = LocalV4.current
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

    val hayCambios = nombre.trim() != nombreInicial.orEmpty().trim() || celular != celularNacional(celularInicial).orEmpty()

    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            V4PantallaTitulo("Datos y seguridad", "", onVolver, Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp))
            Column(
                Modifier.fillMaxSize().imePadding().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
            ) {
                aviso?.let { V4AvisoDeTono(it, V4Tono.Ok) }

                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text("Tus datos", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                    V4Campo(
                        valor = nombre,
                        onCambio = { nombre = it.take(160); errorNombre = null; aviso = null },
                        etiqueta = "Nombre completo",
                        error = errorNombre,
                        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, keyboardType = KeyboardType.Text),
                    )
                    V4Campo(
                        valor = celular,
                        onCambio = { celular = it.filter { d -> d.isDigit() }.take(10); errorCelular = null; aviso = null },
                        etiqueta = "Celular (+52, 10 dígitos)",
                        error = errorCelular,
                        ayuda = if (celular.isNotBlank() && celularNacional(celular) != null) {
                            "Se guarda como ${celularLegible(celular)}. Lo usamos solo para avisarte de tus boletos."
                        } else {
                            "Lo usamos solo para avisarte de tus boletos."
                        },
                        teclado = KeyboardOptions(keyboardType = KeyboardType.Phone),
                    )
                    // El correo es la llave de la cuenta: se enseña, no se edita.
                    V4Tarjeta {
                        V4Fila(
                            titulo = "Correo",
                            subtitulo = correo,
                            fin = { Text("No editable", color = c.tx3, style = V4Letra.Meta) },
                        )
                    }
                    Text(
                        "Para cambiar tu correo, escríbenos",
                        color = c.goldText,
                        style = V4Letra.LabelStrong,
                        modifier = Modifier
                            .heightIn(min = V4Dim.Tap)
                            .clickable(role = Role.Button, onClick = onEscribirASoporte)
                            .padding(vertical = 12.dp),
                    )
                    errorGuardado?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
                    V4Boton(
                        "Guardar cambios",
                        estilo = if (hayCambios) V4EstiloBoton.Primario else V4EstiloBoton.Suave,
                        // Sin cambios no hay nada que guardar: el botón queda apagado (no «activo» para una acción que no hace nada).
                        habilitado = hayCambios || guardando,
                        cargando = guardando,
                        onClick = {
                            if (guardando) return@V4Boton
                            errorGuardado = null
                            when (val v = validarPerfil(nombre, celular)) {
                                is ValidacionDePerfil.Error -> {
                                    if (v.campo == "nombre") errorNombre = v.mensaje else errorCelular = v.mensaje
                                    return@V4Boton
                                }
                                ValidacionDePerfil.Ok -> Unit
                            }
                            if (!hayCambios) {
                                aviso = "Tus datos ya están al día."
                                return@V4Boton
                            }
                            guardando = true
                            alcance.launch {
                                runCatching { cuenta.guardarPerfil(nombre, celular) }
                                    .onSuccess { p ->
                                        guardando = false
                                        if (p != null) {
                                            onPerfilGuardado(p)
                                            nombre = p.nombreCompleto
                                            celular = celularNacional(p.celular).orEmpty()
                                        }
                                        aviso = "Guardamos tus datos."
                                    }
                                    .onFailure { guardando = false; errorGuardado = textoDeFalla(it, "guardar tus datos") }
                            }
                        },
                    )
                }

                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Seguridad", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                    V4Tarjeta {
                        V4Fila(
                            titulo = "Contraseña",
                            subtitulo = "Cambiarla o crear una",
                            modulo = "seguridad",
                            tamIcono = 48.dp,
                            onClick = { aviso = null; verContrasena = true },
                            fin = { V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp) },
                        )
                        V4Fila(
                            titulo = "Cerrar sesión en todos lados",
                            subtitulo = "Sales de este teléfono y de cualquier otro aparato",
                            modulo = "otros",
                            tamIcono = 48.dp,
                            conLinea = true,
                            onClick = { errorSalir = null; verSalirDeTodos = true },
                            fin = { V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp) },
                        )
                    }
                    errorSalir?.let { Text(it, color = c.bad, style = V4Letra.Meta, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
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
            V4HojaModal(onCerrar = { if (!saliendo) verSalirDeTodos = false }, cerrable = !saliendo) {
                Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("¿Cerrar sesión en todos lados?", color = c.tx, style = V4Letra.Title, modifier = Modifier.semantics { heading() })
                    Text(
                        "Saldrás de este teléfono y de cualquier otro aparato o navegador donde hayas entrado. Tus boletos no se pierden: " +
                            "al volver a entrar los ves igual.",
                        color = c.tx2,
                        style = V4Letra.Body,
                    )
                    Spacer(Modifier.padding(top = 4.dp))
                    V4Boton(
                        if (saliendo) "Cerrando…" else "Cerrar en todos lados",
                        estilo = V4EstiloBoton.Peligro,
                        habilitado = !saliendo,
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
                    V4Boton("Cancelar", estilo = V4EstiloBoton.Suave, habilitado = !saliendo, onClick = { verSalirDeTodos = false })
                }
            }
        }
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

    V4HojaModal(onCerrar = { if (!enviando) onCerrar() }, cerrable = !enviando) {
        Column(
            Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    if (conCodigo) "Crear una contraseña" else "Cambiar contraseña",
                    color = c.tx,
                    style = V4Letra.Title,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    if (conCodigo) {
                        "Te mandamos un código de 6 dígitos a ${correo ?: "tu correo"}. Con él creas tu contraseña."
                    } else {
                        "Al cambiarla cerramos tu sesión en los demás aparatos, y este teléfono sigue entrando."
                    },
                    color = c.tx2,
                    style = V4Letra.Body,
                )
            }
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
                cargando = enviando,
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
            if (correo != null) {
                V4Boton(
                    if (conCodigo) "Mejor uso mi contraseña actual" else "No tengo contraseña (entro con código)",
                    onClick = { conCodigo = !conCodigo; error = null },
                    estilo = V4EstiloBoton.Texto,
                    habilitado = !enviando,
                )
                if (conCodigo && codigoPedido) {
                    V4Boton("Mandar otro código", onClick = { pedirCodigo() }, estilo = V4EstiloBoton.Texto, cargando = pidiendoCodigo)
                }
            }
        }
    }
}
