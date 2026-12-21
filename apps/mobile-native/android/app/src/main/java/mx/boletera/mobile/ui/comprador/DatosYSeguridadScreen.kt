package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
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
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.AcentoBT
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita

/*
 * «Datos y seguridad» (Perfil): corregir el nombre y el celular, cambiar la contraseña y salir de todos los aparatos.
 * El correo no se edita aquí (es la llave de la cuenta): se enseña, y para cambiarlo se escribe a soporte.
 */

private val DORADO = AcentoBT.Dorado
private val VERDE = AcentoBT.Verde
private val AZUL = AcentoBT.Azul
private val VIOLETA = AcentoBT.Violeta
private val CORAL = AcentoBT.Coral

@Composable
fun DatosYSeguridadScreen(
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
    val piel = LocalPiel.current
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

    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            BarraTitulo("Datos y seguridad", onVolver = onVolver)
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.XL),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                if (aviso != null) {
                    Row(
                        Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(VERDE.copy(alpha = 0.14f)).padding(Esp.M),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Ph.CheckCircleFill, null, tint = VERDE, modifier = Modifier.size(24.dp))
                        Spacer(Modifier.size(Esp.S))
                        Text(aviso!!, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, modifier = Modifier.weight(1f))
                    }
                }

                Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    Text("TUS DATOS", style = Tipo.Etiqueta, color = piel.tintaSuave, modifier = Modifier.padding(start = Esp.M, top = Esp.S))
                    CampoBT(
                        valor = nombre,
                        onCambio = { nombre = it.take(160); errorNombre = null; aviso = null },
                        etiqueta = "Nombre completo",
                        error = errorNombre,
                        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, keyboardType = KeyboardType.Text),
                    )
                }
                CampoBT(
                    valor = celular,
                    onCambio = { celular = it.filter { c -> c.isDigit() }.take(10); errorCelular = null; aviso = null },
                    etiqueta = "Celular (10 dígitos)",
                    prefijo = "+52",
                    error = errorCelular,
                    ayuda = "Lo usamos solo para avisarte de tus boletos.",
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Phone),
                )
                GrupoBT(
                    filas = listOf(
                        DatosFila("Correo", Ph.EnvelopeSimple, subtitulo = correo, chevron = false, colorIcono = AZUL),
                    ),
                )
                Text(
                    "Para cambiar tu correo, escríbenos",
                    style = Tipo.Secundario.seminegrita(),
                    color = piel.acento,
                    modifier = Modifier
                        .padding(start = Esp.M)
                        .clickable(role = androidx.compose.ui.semantics.Role.Button, onClick = onEscribirASoporte)
                        .padding(vertical = Esp.S),
                )
                errorGuardado?.let { Text(it, style = Tipo.Secundario, color = piel.peligro) }
                BotonBT(
                    "Guardar cambios",
                    estilo = if (hayCambios) EstiloBoton.Primario else EstiloBoton.Secundario,
                    // Sin cambios no hay nada que guardar: el botón queda apagado (no «activo» para una acción que no hace nada).
                    habilitado = hayCambios || guardando,
                    cargando = guardando,
                    onClick = {
                        if (guardando) return@BotonBT
                        errorGuardado = null
                        when (val v = validarPerfil(nombre, celular)) {
                            is ValidacionDePerfil.Error -> {
                                if (v.campo == "nombre") errorNombre = v.mensaje else errorCelular = v.mensaje
                                return@BotonBT
                            }
                            ValidacionDePerfil.Ok -> Unit
                        }
                        if (!hayCambios) {
                            aviso = "Tus datos ya están al día."
                            return@BotonBT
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

                GrupoBT(
                    titulo = "Seguridad",
                    modifier = Modifier.padding(top = Esp.S),
                    filas = listOf(
                        DatosFila(
                            "Contraseña", Ph.Key, subtitulo = "Cambiarla o crear una", colorIcono = VIOLETA,
                            onClick = { aviso = null; verContrasena = true },
                        ),
                        DatosFila(
                            "Cerrar sesión en todos lados", Ph.DeviceMobile,
                            subtitulo = "Sales de este teléfono y de cualquier otro aparato", colorIcono = CORAL, peligro = true,
                            onClick = { errorSalir = null; verSalirDeTodos = true },
                        ),
                    ),
                )
                errorSalir?.let { Text(it, style = Tipo.Secundario, color = piel.peligro) }
                if (celular.isNotBlank() && celularNacional(celular) != null) {
                    Text("Tu celular se guarda como ${celularLegible(celular)}.", style = Tipo.Secundario, color = piel.tintaSuave)
                }
            }
        }
    }

    if (verContrasena) {
        HojaDeContrasena(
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
        ConfirmacionBT(
            titulo = "¿Cerrar sesión en todos lados?",
            mensaje = "Saldrás de este teléfono y de cualquier otro aparato o navegador donde hayas entrado. Tus boletos no se pierden: " +
                "al volver a entrar los ves igual.",
            textoAccion = if (saliendo) "Cerrando…" else "Cerrar en todos lados",
            peligro = true,
            accionHabilitada = !saliendo,
            onConfirmar = {
                if (saliendo) return@ConfirmacionBT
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
            onCancelar = { verSalirDeTodos = false },
        )
    }
}

@Composable
private fun HojaDeContrasena(cuenta: CuentaApi, correo: String?, onCerrar: () -> Unit, onCambiada: (String) -> Unit) {
    val piel = LocalPiel.current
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
        val c = correo ?: return
        if (pidiendoCodigo) return
        pidiendoCodigo = true
        error = null
        alcance.launch {
            runCatching { cuenta.pedirCodigoParaContrasena(c) }
                .onSuccess { pidiendoCodigo = false; codigoPedido = true }
                .onFailure { pidiendoCodigo = false; error = textoDeFalla(it, "mandarte el código") }
        }
    }

    HojaDeFormulario(
        titulo = if (conCodigo) "Crear una contraseña" else "Cambiar contraseña",
        explicacion = if (conCodigo) {
            "Te mandamos un código de 6 dígitos a ${correo ?: "tu correo"}. Con él creas tu contraseña."
        } else {
            "Al cambiarla cerramos tu sesión en los demás aparatos, y este teléfono sigue entrando."
        },
        textoAccion = if (conCodigo) (if (codigoPedido) "Crear contraseña" else "Mandarme el código") else "Cambiar contraseña",
        error = error,
        enviando = enviando,
        onCerrar = onCerrar,
        onEnviar = {
            if (enviando) return@HojaDeFormulario
            if (conCodigo && !codigoPedido) {
                pedirCodigo()
                return@HojaDeFormulario
            }
            val problema = validarContrasenaNueva(actual, nueva, repetida, conCodigo, codigo)
            if (problema != null) {
                error = problema
                return@HojaDeFormulario
            }
            enviando = true
            error = null
            alcance.launch {
                runCatching { cuenta.cambiarContrasena(if (conCodigo) null else actual, nueva, if (conCodigo) codigo else null) }
                    .onSuccess { raw -> enviando = false; onCambiada(raw) }
                    .onFailure { enviando = false; error = textoDeFalla(it, "cambiar tu contraseña") }
            }
        },
    ) {
        if (!conCodigo) {
            CampoBT(
                valor = actual,
                onCambio = { actual = it.take(128); error = null },
                etiqueta = "Contraseña actual",
                secreto = true,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password),
            )
            Spacer(Modifier.height(Esp.S))
        } else if (codigoPedido) {
            CampoBT(
                valor = codigo,
                onCambio = { codigo = it.filter { c -> c.isDigit() }.take(6); error = null },
                etiqueta = "Código de 6 dígitos",
                teclado = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            )
            Spacer(Modifier.height(Esp.S))
        }
        if (!conCodigo || codigoPedido) {
            CampoBT(
                valor = nueva,
                onCambio = { nueva = it.take(128); error = null },
                etiqueta = "Contraseña nueva (8 o más)",
                secreto = true,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password),
            )
            Spacer(Modifier.height(Esp.S))
            CampoBT(
                valor = repetida,
                onCambio = { repetida = it.take(128); error = null },
                etiqueta = "Repite la contraseña nueva",
                secreto = true,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password),
            )
        }
        if (correo != null) {
            Spacer(Modifier.height(Esp.S))
            BotonBT(
                if (conCodigo) "Mejor uso mi contraseña actual" else "No tengo contraseña (entro con código)",
                onClick = { conCodigo = !conCodigo; error = null },
                estilo = EstiloBoton.Texto,
                habilitado = !enviando,
            )
            if (conCodigo && codigoPedido) {
                BotonBT("Mandar otro código", onClick = { pedirCodigo() }, estilo = EstiloBoton.Texto, cargando = pidiendoCodigo)
            }
        }
        Text(
            "Usa 8 caracteres o más. Una frase larga es más segura que una palabra.",
            style = Tipo.Secundario,
            color = piel.tintaSuave,
            modifier = Modifier.padding(top = Esp.S),
        )
    }
}
