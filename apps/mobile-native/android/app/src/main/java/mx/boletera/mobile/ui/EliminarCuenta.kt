package mx.boletera.mobile.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewModelScope
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.BajaApi
import mx.boletera.mobile.data.BoletoPorPerder
import mx.boletera.mobile.data.EstadoBaja
import mx.boletera.mobile.data.FlujoBaja
import mx.boletera.mobile.data.LimpiezaLocal
import mx.boletera.mobile.data.MetodoReauth
import mx.boletera.mobile.data.PasoBaja
import mx.boletera.mobile.data.RecuerdoSocial
import mx.boletera.mobile.data.ServicioCodigo
import mx.boletera.mobile.data.ResultadoGoogle
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.SocialEnSesion
import mx.boletera.mobile.data.almacenSocialDe
import mx.boletera.mobile.data.fechaCorta
import mx.boletera.mobile.data.googleVisible
import mx.boletera.mobile.data.obtenerPruebaDeGoogle
import mx.boletera.mobile.data.parseConfigSocial
import mx.boletera.mobile.data.parseNonce
import mx.boletera.mobile.data.pedirConfigDeApp
import mx.boletera.mobile.data.pedirTokenDeGoogle
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.FilaBT
import mx.boletera.mobile.ui.comun.HojaBT
import mx.boletera.mobile.ui.comun.Tipo
import org.json.JSONObject
import java.lang.ref.WeakReference
import mx.boletera.mobile.ui.comun.Ph

/*
 * «Eliminar mi cuenta» (DELETE /auth/me). Contrato y reglas en `data/EliminarCuenta.kt`; aquí solo la hoja.
 *
 *  - Pide la contraseña; si la cuenta no tiene (se creó con nombre, correo y código), el código que llega al correo
 *    (`auth/code/request` y luego `{ code }`); o confirmar con Google si entró con Google.
 *  - Si hay boletos de eventos que aún no pasan, los enseña y pide confirmar otra vez.
 *  - Mientras se envía no se puede cerrar la hoja ni tocar dos veces: la baja no se interrumpe a medias.
 *  - La llamada vive en el ViewModel (no en la pantalla): girar el teléfono no la cancela.
 */

/** Lleva la baja por encima de giros de pantalla. Una por cuenta (la clave lleva el id de la persona). */
class BajaCuentaViewModel(
    private val contexto: Context,
    private val session: SessionStore,
    private val api: ApiClient,
) : ViewModel() {

    /** Lo último que dijo el servidor de `social`; sin dato, Google sale (ver `googleVisible`). */
    private val recuerdoSocial = RecuerdoSocial(almacenSocialDe(contexto))

    private fun googleAhora() = googleVisible(BuildConfig.GOOGLE_WEB_CLIENT_ID, recuerdoSocial.leer(), SocialEnSesion.googleOculto)

    private val _googleDisponible = MutableStateFlow(googleAhora())

    /** ¿Se ofrece «Confirmar con Google»? Cambia si llega la respuesta de `app/config` o el servidor contesta 503. */
    val googleDisponible: StateFlow<Boolean> = _googleDisponible

    private val flujo = FlujoBaja(
        servicio = BajaApi(api),
        metodoInicial = when {
            session.entroConGoogle() -> MetodoReauth.GOOGLE
            session.entroConCodigo() -> MetodoReauth.CODIGO
            else -> MetodoReauth.CONTRASENA
        },
        googleDisponible = _googleDisponible.value,
        alGoogleNoDisponible = {
            SocialEnSesion.googleOculto = true
            _googleDisponible.value = false
        },
        correo = session.userEmail(),
        // Sin sesión: el código se pide por el correo de la cuenta, igual que al entrar.
        servicioCodigo = ServicioCodigo { correo -> api.post("auth/code/request", JSONObject().put("email", correo), auth = false) },
    )
    val estado: StateFlow<EstadoBaja> = flujo.estado

    private val _limpia = MutableStateFlow(false)

    /** Ya se eliminó en el servidor Y ya se borró todo lo del teléfono: toca salir. */
    val limpia: StateFlow<Boolean> = _limpia

    private var trabajo: Job? = null

    /** Con la hoja abierta, pregunta de nuevo qué atiende el servidor. Sin respuesta se queda lo que ya había. */
    fun refrescarSocial() {
        viewModelScope.launch {
            try {
                val c = parseConfigSocial(api.pedirConfigDeApp(BuildConfig.VERSION_NAME)) ?: return@launch
                recuerdoSocial.guardar(c)
                val ahora = googleAhora()
                _googleDisponible.value = ahora
                flujo.actualizarGoogleDisponible(ahora)
            } catch (e: kotlinx.coroutines.CancellationException) {
                throw e
            } catch (_: Exception) {
                // Sin señal o error del servidor: no cambia nada.
            }
        }
    }

    fun escribirContrasena(texto: String) = flujo.escribirContrasena(texto)
    fun escribirCodigo(texto: String) = flujo.escribirCodigo(texto)
    fun escribirCorreo(texto: String) = flujo.escribirCorreo(texto)
    fun usarOtroCorreo() = flujo.usarOtroCorreo()
    fun cambiarMetodo(m: MetodoReauth) = flujo.cambiarMetodo(m)
    fun reiniciar() {
        flujo.reiniciar()
        _limpia.value = false
    }

    /**
     * `pedirToken` abre el selector de Google con el nonce que se le da; solo se usa si la cuenta confirma con
     * Google. Cada confirmación pide su propio nonce al servidor: el de una llamada anterior ya se gastó.
     */
    fun confirmar(pedirToken: suspend (nonce: String) -> ResultadoGoogle) {
        if (trabajo?.isActive == true) return
        trabajo = viewModelScope.launch {
            flujo.confirmar {
                obtenerPruebaDeGoogle(
                    // 503 aquí es «Google no está configurado», no saturación: sin cuatro reintentos de 2 s.
                    pedirNonce = { parseNonce(api.post("auth/social/nonce", null, auth = false, reintentar503 = false)) },
                    pedirToken = pedirToken,
                )
            }
            if (flujo.estado.value.paso == PasoBaja.ELIMINADA && !_limpia.value) {
                // La cuenta ya no existe: ni una cancelación interrumpe el borrado del teléfono.
                withContext(Dispatchers.IO + NonCancellable) { LimpiezaLocal.alEliminarCuenta(contexto, session) }
                _limpia.value = true
            }
        }
    }

    /** «Mandarme el código»: lo manda al correo de la cuenta. Un trámite a la vez (el doble toque no manda dos). */
    fun pedirCodigo() {
        if (trabajo?.isActive == true) return
        trabajo = viewModelScope.launch { flujo.pedirCodigo() }
    }

    class Factory(private val contexto: Context) : ViewModelProvider.Factory {
        @Suppress("UNCHECKED_CAST")
        override fun <T : ViewModel> create(modelClass: Class<T>): T {
            val app = contexto.applicationContext
            val session = SessionStore(app)
            return BajaCuentaViewModel(app, session, ApiClient(session)) as T
        }
    }
}

/**
 * La hoja de baja. `onEliminada` se llama cuando todo terminó (servidor y teléfono): quien la abre cierra la
 * sesión (`onSalir`), y la app vuelve a Entrar con «Tu cuenta se eliminó.».
 * `onSoporte` abre el correo a soporte: es la salida cuando esta app no puede confirmar la identidad.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EliminarCuentaHoja(
    onCerrar: () -> Unit,
    onEliminada: () -> Unit,
    onSoporte: () -> Unit,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val usuario = remember { SessionStore(contexto.applicationContext).userId().orEmpty() }
    val vm: BajaCuentaViewModel = viewModel(key = "baja-cuenta-$usuario", factory = BajaCuentaViewModel.Factory(contexto))
    val e by vm.estado.collectAsState()
    val limpia by vm.limpia.collectAsState()
    val googleOk by vm.googleDisponible.collectAsState()
    LaunchedEffect(Unit) { vm.refrescarSocial() }
    val alcance = rememberCoroutineScope()
    // Mientras se envía, la hoja no se cierra ni con un deslizón ni con «atrás».
    val estado = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { valor -> !(valor == SheetValue.Hidden && vm.estado.value.enviando) },
    )
    // El selector de Google necesita la Activity; se le da por referencia débil para no retenerla.
    val actividad = remember { WeakReference(contexto) }

    fun cerrar() {
        if (vm.estado.value.enviando) return
        alcance.launch { estado.hide() }.invokeOnCompletion { vm.reiniciar(); onCerrar() }
    }

    fun confirmar() {
        vm.confirmar { nonce ->
            val c = actividad.get()
            if (c == null) {
                ResultadoGoogle.Falla("Se cerró la pantalla. Vuelve a intentarlo.")
            } else {
                pedirTokenDeGoogle(c, BuildConfig.GOOGLE_WEB_CLIENT_ID.trim(), nonce)
            }
        }
    }

    LaunchedEffect(limpia) {
        if (limpia) {
            vm.reiniciar()
            onEliminada()
        }
    }
    // La sesión venció (401): se sale a Entrar; no hay nada que eliminar con una sesión que ya no sirve.
    // (El estado se reinicia antes: el ViewModel sigue vivo y la próxima vez no debe abrir ya «vencida».)
    LaunchedEffect(e.sesionVencida) {
        if (e.sesionVencida) {
            vm.reiniciar()
            onEliminada()
        }
    }

    HojaBT(onCerrar = { if (!vm.estado.value.enviando) { vm.reiniciar(); onCerrar() } }, estado = estado) {
        Column(
            Modifier
                .fillMaxWidth()
                .imePadding()
                .padding(horizontal = Esp.Margen)
                .padding(bottom = Esp.M),
        ) {
            when (e.paso) {
                PasoBaja.CONFIRMAR_BOLETOS -> PasoDeBoletos(
                    e = e,
                    onConfirmar = ::confirmar,
                    onCancelar = ::cerrar,
                    onCodigo = vm::escribirCodigo,
                    onPedirCodigo = vm::pedirCodigo,
                    onCorreo = vm::escribirCorreo,
                    onOtroCorreo = vm::usarOtroCorreo,
                )
                else -> PasoDeCredencial(
                    e = e,
                    onContrasena = vm::escribirContrasena,
                    onCodigo = vm::escribirCodigo,
                    onPedirCodigo = vm::pedirCodigo,
                    onCorreo = vm::escribirCorreo,
                    onOtroCorreo = vm::usarOtroCorreo,
                    onConfirmar = ::confirmar,
                    onCancelar = ::cerrar,
                    onSoporte = onSoporte,
                    onCambiarMetodo = vm::cambiarMetodo,
                    googleDisponible = googleOk,
                )
            }
        }
    }
}

/**
 * Primer paso de la baja (SISTEMA-V2): qué se pierde, dicho en tres renglones con su ícono. El botón dorado es «Conservar
 * mi cuenta» (lo seguro es lo principal); «Eliminar mi cuenta» es solo contorno rojo y lleva al segundo paso, donde la
 * persona confirma que es ella. El relleno rojo solo existe en el último botón.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EliminarCuentaAviso(onConservar: () -> Unit, onContinuar: () -> Unit) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    HojaBT(onCerrar = onConservar, estado = estado) {
        Column(Modifier.fillMaxWidth().padding(horizontal = Esp.Margen).padding(bottom = Esp.M, top = Esp.S)) {
            Text(
                "¿Eliminar tu cuenta?",
                style = Tipo.Subtitulo.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold),
                color = piel.tinta,
            )
            Spacer(Modifier.height(Esp.M))
            ConsecuenciaDeBaja(Ph.Ticket, "Pierdes tus boletos y abonos")
            ConsecuenciaDeBaja(Ph.Tag, "Tus ventas activas se cancelan")
            ConsecuenciaDeBaja(Ph.WarningCircle, "No se puede deshacer")
            Spacer(Modifier.height(Esp.L))
            BotonBT("Conservar mi cuenta", onClick = onConservar)
            Spacer(Modifier.height(Esp.S))
            BotonBT("Eliminar mi cuenta", onClick = onContinuar, estilo = EstiloBoton.Secundario, peligro = true)
        }
    }
}

@Composable
private fun ConsecuenciaDeBaja(icono: androidx.compose.ui.graphics.vector.ImageVector, texto: String) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth().padding(vertical = Esp.S), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier.size(40.dp).background(piel.peligro.copy(alpha = 0.14f), androidx.compose.foundation.shape.CircleShape),
            contentAlignment = Alignment.Center,
        ) {
            Icon(icono, contentDescription = null, tint = piel.peligro, modifier = Modifier.size(22.dp))
        }
        Spacer(Modifier.width(Esp.M))
        Text(texto, style = Tipo.Cuerpo, color = piel.tinta, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun PasoDeCredencial(
    e: EstadoBaja,
    onContrasena: (String) -> Unit,
    onCodigo: (String) -> Unit,
    onPedirCodigo: () -> Unit,
    onCorreo: (String) -> Unit,
    onOtroCorreo: () -> Unit,
    onConfirmar: () -> Unit,
    onCancelar: () -> Unit,
    onSoporte: () -> Unit,
    onCambiarMetodo: (MetodoReauth) -> Unit,
    googleDisponible: Boolean,
) {
    val piel = LocalPiel.current
    Text(
        "Confirma que eres tú",
        style = Tipo.Subtitulo.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold),
        color = piel.tinta,
    )
    Spacer(Modifier.height(Esp.S))
    Text(
        "Es el último paso: al eliminar tu cuenta pierdes tus boletos, tu historial y tus datos.",
        style = Tipo.Cuerpo,
        color = piel.tintaSuave,
    )
    Spacer(Modifier.height(Esp.M))
    when {
        e.soloSoporte -> Unit
        e.metodo == MetodoReauth.CONTRASENA -> {
            Text("Para eliminarla, confirma que eres tú.", style = Tipo.Cuerpo, color = piel.tinta)
            Spacer(Modifier.height(Esp.S))
            CampoBT(
                valor = e.contrasena,
                onCambio = onContrasena,
                etiqueta = "Contraseña",
                error = e.errorContrasena,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { onConfirmar() }),
                secreto = true,
                habilitado = !e.enviando,
            )
        }
        e.metodo == MetodoReauth.CODIGO -> BloqueDeCodigo(e, onCodigo, onPedirCodigo, onConfirmar, onCorreo, onOtroCorreo)
        else -> Text(
            "Tu cuenta entra con Google. Te pediremos confirmar con tu cuenta de Google.",
            style = Tipo.Cuerpo,
            color = piel.tinta,
        )
    }
    Mensaje(e.mensaje)

    Spacer(Modifier.height(Esp.L))
    if (e.soloSoporte) {
        BotonBT("Escribir a soporte", onClick = onSoporte)
    } else if (e.metodo == MetodoReauth.CODIGO && !e.codigoEnviado) {
        // Primero se pide el código: lo seguro es lo principal (dorado); lo que borra sale hasta tenerlo.
        BotonBT("Mandarme el código", onClick = onPedirCodigo, cargando = e.pidiendoCodigo)
    } else {
        BotonBT(
            texto = if (e.metodo == MetodoReauth.GOOGLE) "Confirmar con Google y eliminar" else "Eliminar mi cuenta",
            onClick = onConfirmar,
            peligro = true,
            cargando = e.enviando,
        )
    }
    // Otra forma de confirmar: la contraseña, el código al correo o Google (solo las que esta cuenta y esta versión tienen).
    if (!e.enviando && !e.pidiendoCodigo) {
        val otras = buildList {
            if (e.metodo != MetodoReauth.CONTRASENA) add(MetodoReauth.CONTRASENA to "Usar mi contraseña")
            if (e.metodo != MetodoReauth.CODIGO && e.codigoOfrecido) add(MetodoReauth.CODIGO to "Confirmar con un código al correo")
            if (e.metodo != MetodoReauth.GOOGLE && googleDisponible) add(MetodoReauth.GOOGLE to "Confirmar con Google")
        }
        otras.forEach { (metodo, texto) ->
            Spacer(Modifier.height(Esp.S))
            BotonBT(texto, onClick = { onCambiarMetodo(metodo) }, estilo = EstiloBoton.Texto)
        }
    }
    Spacer(Modifier.height(Esp.S))
    BotonBT("Conservar mi cuenta", onClick = onCancelar, estilo = EstiloBoton.Texto, habilitado = !e.enviando)
}

@Composable
private fun ColumnScope.PasoDeBoletos(
    e: EstadoBaja,
    onConfirmar: () -> Unit,
    onCancelar: () -> Unit,
    onCodigo: (String) -> Unit,
    onPedirCodigo: () -> Unit,
    onCorreo: (String) -> Unit,
    onOtroCorreo: () -> Unit,
) {
    val piel = LocalPiel.current
    val total = e.totalBoletos
    Text("Vas a perder tus boletos", style = Tipo.Subtitulo, color = piel.tinta)
    Spacer(Modifier.height(Esp.S))
    Text(
        if (total == 1) "Tienes 1 boleto de un evento que aún no pasa. Si eliminas tu cuenta, lo pierdes."
        else "Tienes $total boletos de eventos que aún no pasan. Si eliminas tu cuenta, los pierdes.",
        style = Tipo.Cuerpo,
        color = piel.tintaSuave,
    )
    Spacer(Modifier.height(Esp.M))
    // La lista se desplaza dentro de la hoja: con muchos boletos los botones siguen a la vista.
    Column(
        Modifier
            .fillMaxWidth()
            .weight(1f, fill = false)
            .border(1.dp, piel.borde, RoundedCornerShape(16.dp))
            .verticalScroll(rememberScrollState()),
    ) {
        e.boletos.forEachIndexed { i, b ->
            FilaBT(
                titulo = b.evento,
                icono = Ph.Ticket,
                subtitulo = detalleDeBoleto(b),
                chevron = false,
                divisor = i < e.boletos.lastIndex,
            )
        }
    }
    val faltan = total - e.boletos.size
    if (faltan > 0) {
        Spacer(Modifier.height(Esp.S))
        Text(if (faltan == 1) "Y 1 boleto más." else "Y $faltan boletos más.", style = Tipo.Secundario, color = piel.tintaSuave)
    }
    // Con código, el anterior ya se gastó al revisar los boletos: se pide y se escribe uno nuevo antes de confirmar.
    if (e.metodo == MetodoReauth.CODIGO) {
        Spacer(Modifier.height(Esp.M))
        BloqueDeCodigo(e, onCodigo, onPedirCodigo, onConfirmar, onCorreo, onOtroCorreo)
    }
    Mensaje(e.mensaje, e.errorContrasena)
    Spacer(Modifier.height(Esp.L))
    if (e.metodo == MetodoReauth.CODIGO && !e.codigoEnviado) {
        BotonBT("Mandarme un código nuevo", onClick = onPedirCodigo, cargando = e.pidiendoCodigo)
    } else {
        BotonBT(
            texto = if (e.metodo == MetodoReauth.GOOGLE) "Confirmar con Google y eliminar" else "Eliminar y perder mis boletos",
            onClick = onConfirmar,
            peligro = true,
            cargando = e.enviando,
        )
    }
    Spacer(Modifier.height(Esp.S))
    BotonBT("Conservar mi cuenta", onClick = onCancelar, estilo = EstiloBoton.Texto, habilitado = !e.enviando)
}

/**
 * Cuenta sin contraseña: el código de 6 dígitos que llega al correo. Antes de pedirlo solo se explica; después aparece el
 * campo, que acepta solo dígitos, y «Mandarme otro código» (el código sirve una vez y vence).
 */
@Composable
private fun BloqueDeCodigo(
    e: EstadoBaja,
    onCodigo: (String) -> Unit,
    onPedirCodigo: () -> Unit,
    onConfirmar: () -> Unit,
    onCorreo: (String) -> Unit,
    onOtroCorreo: () -> Unit,
) {
    val piel = LocalPiel.current
    val destino = e.correoDelCodigo
    if (!e.codigoEnviado) {
        if (e.faltaCorreo) {
            // Esta sesión no sabe el correo: se pide en lugar de mandar a soporte.
            Text(
                "Escribe el correo con el que creaste tu cuenta y te mandamos un código de 6 dígitos para confirmar que eres tú.",
                style = Tipo.Cuerpo,
                color = piel.tinta,
            )
            Spacer(Modifier.height(Esp.S))
            CampoBT(
                valor = e.correo,
                onCambio = onCorreo,
                etiqueta = "Correo de tu cuenta",
                error = e.errorCorreo,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Email, imeAction = ImeAction.Done),
                acciones = KeyboardActions(onDone = { onPedirCodigo() }),
                habilitado = !e.pidiendoCodigo,
            )
        } else {
            Text(
                if (destino != null) "Te mandamos un código de 6 dígitos a $destino para confirmar que eres tú."
                else "Te mandamos un código de 6 dígitos a tu correo para confirmar que eres tú.",
                style = Tipo.Cuerpo,
                color = piel.tinta,
            )
        }
        e.errorCodigo?.let {
            Spacer(Modifier.height(Esp.S))
            Text(it, style = Tipo.Secundario, color = piel.peligro)
        }
        return
    }
    Text(
        if (destino != null) "Escribe el código que enviamos a $destino." else "Escribe el código que enviamos a tu correo.",
        style = Tipo.Cuerpo,
        color = piel.tinta,
    )
    Spacer(Modifier.height(Esp.S))
    CampoBT(
        valor = e.codigo,
        onCambio = onCodigo,
        etiqueta = "Código de 6 dígitos",
        error = e.errorCodigo,
        teclado = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, imeAction = ImeAction.Done),
        acciones = KeyboardActions(onDone = { onConfirmar() }),
        habilitado = !e.enviando,
    )
    Spacer(Modifier.height(Esp.Mini))
    BotonBT(
        "Mandarme otro código",
        onClick = onPedirCodigo,
        estilo = EstiloBoton.Texto,
        cargando = e.pidiendoCodigo,
        habilitado = !e.enviando,
    )
    if (e.faltaCorreo) {
        BotonBT("Usar otro correo", onClick = onOtroCorreo, estilo = EstiloBoton.Texto, habilitado = !e.enviando && !e.pidiendoCodigo)
    }
}

/** «sáb 14 mar · 20:00 · Sección A · Fila 3 · Asiento 12». */
internal fun detalleDeBoleto(b: BoletoPorPerder): String =
    listOfNotNull(fechaCorta(b.iniciaIso).takeIf { it.isNotBlank() }, b.lugar).joinToString(" · ")

/** El mensaje de arriba de los botones: en la piel, con ícono, y lo leen los lectores de pantalla. */
@Composable
private fun Mensaje(texto: String?, extra: String? = null) {
    val t = texto ?: extra ?: return
    val piel = LocalPiel.current
    Spacer(Modifier.height(Esp.M))
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.peligro.copy(alpha = 0.12f), RoundedCornerShape(12.dp))
            .border(1.dp, piel.peligro.copy(alpha = 0.5f), RoundedCornerShape(12.dp))
            .padding(Esp.M - Esp.Mini)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.Top,
    ) {
        Icon(Ph.WarningCircle, contentDescription = null, tint = piel.peligro, modifier = Modifier.size(20.dp))
        Spacer(Modifier.width(Esp.S + Esp.Mini))
        Text(t, style = Tipo.Secundario, color = piel.tinta, modifier = Modifier.weight(1f))
    }
}
