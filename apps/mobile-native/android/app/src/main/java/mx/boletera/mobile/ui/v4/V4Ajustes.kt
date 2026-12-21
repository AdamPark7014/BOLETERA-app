package mx.boletera.mobile.ui.v4

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.avisos.BloqueoDeBoletos
import mx.boletera.mobile.avisos.Recordatorios
import mx.boletera.mobile.data.DisponibilidadDelBloqueo
import mx.boletera.mobile.data.textoDelBloqueo
import mx.boletera.mobile.ui.comprador.letraGrande
import mx.boletera.mobile.ui.comprador.LICENCIAS
import mx.boletera.mobile.ui.comprador.VistaPreviaDeTema
import mx.boletera.mobile.ui.comprador.abrirAjustesDeNotificacionesDeLaApp
import mx.boletera.mobile.ui.comprador.notificacionesEncendidas
import mx.boletera.mobile.ui.comprador.reflujoDeLicencia
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.ModoApariencia
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.abrirEnNavegador
import mx.boletera.mobile.ui.comun.escribirCorreo

/*
 * Ajustes, Acerca de y Licencias del comprador, diseño v4. Lo que se puede cambiar es lo mismo de siempre (tema, notificaciones,
 * recordatorios, abrir los boletos con huella); solo cambia cómo se ve: título con su flecha, secciones separadas 28 dp, filas con
 * el ícono 3D del módulo y el interruptor al final de la fila.
 */

/** Una fila de ajuste: ícono de módulo, título, lo que pasa hoy y, si es un interruptor, el interruptor (el toque lo recibe la fila entera). */
@Composable
private fun V4FilaDeAjuste(
    titulo: String,
    subtitulo: String?,
    modulo: String,
    ultima: Boolean,
    interruptor: Boolean? = null,
    onClick: () -> Unit,
) {
    val c = LocalV4.current
    Column(
        Modifier
            .fillMaxWidth()
            .clickable(role = if (interruptor != null) Role.Switch else Role.Button, onClick = onClick),
    ) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 72.dp).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4IconoModulo(modulo, tam = 48.dp)
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong)
                if (subtitulo != null) Text(subtitulo, color = c.tx2, style = V4Letra.Meta)
            }
            Spacer(Modifier.width(12.dp))
            if (interruptor != null) {
                Switch(
                    checked = interruptor,
                    onCheckedChange = null,
                    colors = SwitchDefaults.colors(
                        checkedTrackColor = c.ok,
                        checkedThumbColor = Color.White,
                        checkedBorderColor = c.ok,
                        uncheckedTrackColor = c.bg2,
                        uncheckedThumbColor = c.tx3,
                        uncheckedBorderColor = c.line2,
                    ),
                )
            } else {
                V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp)
            }
        }
        if (!ultima) V4Linea(Modifier.padding(start = 16.dp + 48.dp + 16.dp, end = 16.dp))
    }
}

@Composable
private fun V4GrupoDeAjustes(titulo: String, contenido: @Composable androidx.compose.foundation.layout.ColumnScope.() -> Unit) {
    val c = LocalV4.current
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(titulo, color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
        V4Tarjeta(contenido = contenido)
    }
}

@Composable
fun V4AjustesScreen(onVolver: () -> Unit) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    val actividad = androidx.activity.compose.LocalActivity.current
    val encendidas = notificacionesEncendidas()
    // Un número que sube para releer lo que depende del teléfono (permiso concedido, bloqueo configurado).
    var refresco by remember { mutableIntStateOf(0) }
    var recordatorios by remember { mutableStateOf(Recordatorios.activos(contexto)) }
    var bloqueo by remember { mutableStateOf(BloqueoDeBoletos.activo(contexto)) }
    val disponibilidad = remember(refresco, encendidas) { BloqueoDeBoletos.disponibilidad(contexto) }
    val puedeAvisar = remember(refresco, encendidas) { Recordatorios.puedeAvisar(contexto) }
    val pedirPermiso = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { concedido ->
        refresco += 1
        if (!concedido) {
            Toast.makeText(contexto, "Sin el permiso no podemos avisarte. Lo activas en los ajustes de tu teléfono.", Toast.LENGTH_LONG).show()
        }
    }
    // Al volver de los ajustes del teléfono (donde se puso un PIN o se dio el permiso) se vuelve a leer.
    val dueno = LocalLifecycleOwner.current
    DisposableEffect(dueno) {
        val o = LifecycleEventObserver { _, e -> if (e == Lifecycle.Event.ON_RESUME) refresco += 1 }
        dueno.lifecycle.addObserver(o)
        onDispose { dueno.lifecycle.removeObserver(o) }
    }
    val modoActual = Apariencia.modoVisible(claroPorOmision = false, automaticoPorOmision = true)

    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            V4PantallaTitulo("Ajustes", "", onVolver, Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp))
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Tema", color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                    if (letraGrande()) {
                        // Con letra grande «Automática» no cabe en un tercio del ancho: las tres opciones van una debajo de otra.
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            ModoApariencia.entries.forEach { modo ->
                                V4TarjetaDeTema(modo, elegido = modo == modoActual, modifier = Modifier.fillMaxWidth(), alLado = true) { Apariencia.elegir(contexto, modo) }
                            }
                        }
                    } else {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            ModoApariencia.entries.forEach { modo ->
                                V4TarjetaDeTema(modo, elegido = modo == modoActual, modifier = Modifier.weight(1f)) { Apariencia.elegir(contexto, modo) }
                            }
                        }
                    }
                    Text(
                        when (modoActual) {
                            ModoApariencia.AUTOMATICO -> "Sigue el modo claro u oscuro de tu teléfono."
                            ModoApariencia.CLARO -> "Fondo claro, como de día."
                            ModoApariencia.OSCURO -> "Fondo oscuro, para el evento de noche."
                        },
                        color = c.tx2,
                        style = V4Letra.Meta,
                    )
                }

                V4GrupoDeAjustes("Avisos") {
                    V4FilaDeAjuste(
                        "Notificaciones",
                        if (encendidas) "Encendidas · avisos de tus boletos y eventos" else "Apagadas · actívalas para que te avisemos de tus eventos",
                        "recordatorios",
                        ultima = false,
                        onClick = { abrirAjustesDeNotificacionesDeLaApp(contexto) },
                    )
                    V4FilaDeAjuste(
                        "Recordatorios de mis eventos",
                        when {
                            !recordatorios -> "Apagados · no te avisamos antes de tus eventos"
                            !puedeAvisar -> "Encendidos, pero el teléfono tiene las notificaciones apagadas"
                            else -> "Un día antes y dos horas antes de cada evento con boleto"
                        },
                        "calendario",
                        ultima = true,
                        interruptor = recordatorios,
                        onClick = {
                            val nuevo = !recordatorios
                            recordatorios = nuevo
                            Recordatorios.fijarActivos(contexto, nuevo)
                            if (nuevo && Build.VERSION.SDK_INT >= 33 &&
                                ContextCompat.checkSelfPermission(contexto, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                            ) {
                                pedirPermiso.launch(Manifest.permission.POST_NOTIFICATIONS)
                            }
                        },
                    )
                }
                if (!encendidas) {
                    Text(
                        "Se abre la pantalla de tu teléfono: ahí las enciendes y regresas aquí.",
                        color = c.tx2,
                        style = V4Letra.Meta,
                        modifier = Modifier.padding(top = 0.dp),
                    )
                }

                if (disponibilidad != DisponibilidadDelBloqueo.NoSoportado) {
                    V4GrupoDeAjustes("Privacidad") {
                        V4FilaDeAjuste(
                            "Abrir mis boletos con huella",
                            textoDelBloqueo(disponibilidad, bloqueo),
                            "seguridad",
                            ultima = true,
                            interruptor = if (disponibilidad == DisponibilidadDelBloqueo.Listo) bloqueo else null,
                            onClick = {
                                val a = actividad
                                when {
                                    disponibilidad == DisponibilidadDelBloqueo.SinConfigurar ->
                                        runCatching { contexto.startActivity(Intent(Settings.ACTION_SECURITY_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
                                    a != null -> {
                                        // Encender o apagar pide el desbloqueo: quien tenga el teléfono prestado no lo quita.
                                        val nuevo = !bloqueo
                                        BloqueoDeBoletos.pedir(
                                            a, if (nuevo) "Proteger mis boletos" else "Quitar la protección", "Confirma que eres tú",
                                            alOk = { BloqueoDeBoletos.fijarActivo(contexto, nuevo); bloqueo = nuevo; if (nuevo) BloqueoDeBoletos.marcarDesbloqueado() },
                                            alFallar = { texto -> if (texto != null) Toast.makeText(contexto, texto, Toast.LENGTH_SHORT).show() },
                                        )
                                    }
                                }
                            },
                        )
                    }
                }
            }
        }
    }
}

/** Una de las tres opciones de tema: una vista previa chica, el nombre y, si es la elegida, el aro negro y la palomita. */
@Composable
private fun V4TarjetaDeTema(modo: ModoApariencia, elegido: Boolean, modifier: Modifier, alLado: Boolean = false, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    if (alLado) {
        Row(
            modifier
                .clip(forma)
                .background(c.card)
                .border(if (elegido) 2.dp else 1.dp, if (elegido) c.ink else c.line2, forma)
                .selectable(selected = elegido, role = Role.RadioButton, onClick = onClick)
                .padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            VistaPreviaDeTema(modo, Modifier.width(96.dp).height(64.dp))
            if (elegido) V4Icono(V4Gl.CheckCircleFill, c.ink, tam = 20.dp)
            Text(
                when (modo) {
                    ModoApariencia.AUTOMATICO -> "Automática"
                    ModoApariencia.CLARO -> "Clara"
                    ModoApariencia.OSCURO -> "Oscura"
                },
                color = c.tx,
                style = if (elegido) V4Letra.LabelStrong else V4Letra.Label,
                modifier = Modifier.weight(1f),
            )
        }
        return
    }
    Column(
        modifier
            .clip(forma)
            .background(c.card)
            .border(if (elegido) 2.dp else 1.dp, if (elegido) c.ink else c.line2, forma)
            .selectable(selected = elegido, role = Role.RadioButton, onClick = onClick)
            .padding(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        VistaPreviaDeTema(modo, Modifier.fillMaxWidth().height(72.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (elegido) {
                V4Icono(V4Gl.CheckCircleFill, c.ink, tam = 16.dp)
                Spacer(Modifier.width(6.dp))
            }
            Text(
                when (modo) {
                    ModoApariencia.AUTOMATICO -> "Automática"
                    ModoApariencia.CLARO -> "Clara"
                    ModoApariencia.OSCURO -> "Oscura"
                },
                color = c.tx,
                style = if (elegido) V4Letra.LabelStrong else V4Letra.Label,
                maxLines = 1,
            )
        }
    }
}

/* ── Acerca de y Licencias ── */

@Composable
fun V4AcercaDeScreen(onVolver: () -> Unit, onLicencias: () -> Unit) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            V4PantallaTitulo("Acerca de", "", onVolver, Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp))
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
            ) {
                Column(Modifier.fillMaxWidth().padding(top = 16.dp), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    PlacaMarca(112.dp)
                    Spacer(Modifier.height(8.dp))
                    Text("Black Ticket", color = c.tx, style = V4Letra.Title)
                    Text("Versión ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})", color = c.tx3, style = V4Letra.Meta)
                    Text("Tus boletos, siempre contigo, incluso sin señal.", color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.Center)
                }
                V4Tarjeta {
                    V4FilaDeTexto("Licencias de código abierto", "La letra y los íconos de la app", conLinea = false, onClick = onLicencias)
                    V4FilaDeTexto("Términos de uso", null, conLinea = true) { abrirEnNavegador(contexto, Legal.url(Legal.RUTA_TERMINOS)) }
                    V4FilaDeTexto("Aviso de privacidad", null, conLinea = true) { abrirEnNavegador(contexto, Legal.url(Legal.RUTA_PRIVACIDAD)) }
                    V4FilaDeTexto("Escribir a soporte", "Te respondemos por correo", conLinea = true) {
                        escribirCorreo(contexto, BuildConfig.SOPORTE_EMAIL, "Ayuda con Black Ticket", "Hola, necesito ayuda con Black Ticket ${BuildConfig.VERSION_NAME}.\n\n")
                    }
                }
            }
        }
    }
}

/** Una fila de texto con flecha, sin ícono: la usan Acerca de y la lista de Licencias. */
@Composable
private fun V4FilaDeTexto(titulo: String, subtitulo: String?, conLinea: Boolean, onClick: () -> Unit) {
    V4Fila(
        titulo = titulo,
        subtitulo = subtitulo,
        onClick = onClick,
        conLinea = conLinea,
        fin = { V4Icono(V4Gl.CaretRight, LocalV4.current.tx3, tam = 18.dp) },
    )
}

@Composable
fun V4LicenciasScreen(onVolver: () -> Unit) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    var abierta by remember { mutableStateOf<Int?>(null) }
    BackHandler(enabled = abierta != null) { abierta = null }
    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            V4PantallaTitulo("Licencias", "", { if (abierta != null) abierta = null else onVolver() }, Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp))
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                val i = abierta
                if (i == null) {
                    Text(
                        "Black Ticket usa estas obras de terceros. Sus licencias exigen conservar el aviso, y aquí está completo.",
                        color = c.tx2,
                        style = V4Letra.Body,
                    )
                    V4Tarjeta {
                        LICENCIAS.forEachIndexed { n, l ->
                            V4FilaDeTexto(l.nombre, l.detalle, conLinea = n > 0) { abierta = n }
                        }
                    }
                } else {
                    val l = LICENCIAS[i]
                    val texto by produceState<String?>(null, l.archivo) {
                        value = withContext(Dispatchers.IO) {
                            runCatching { contexto.assets.open(l.archivo).bufferedReader().use { it.readText() } }.getOrNull()
                        } ?: ""
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(l.nombre, color = c.tx, style = V4Letra.Section, modifier = Modifier.semantics { heading() })
                        Text(l.detalle, color = c.tx2, style = V4Letra.Meta)
                    }
                    V4Tarjeta(relleno = androidx.compose.foundation.layout.PaddingValues(16.dp)) {
                        Text(
                            texto?.let { if (it.isBlank()) "No se pudo leer el texto de la licencia. Escríbenos a ${BuildConfig.SOPORTE_EMAIL}." else reflujoDeLicencia(it) } ?: "Cargando…",
                            color = c.tx,
                            style = V4Letra.Meta.copy(fontSize = 13.sp, lineHeight = 20.sp),
                        )
                    }
                }
            }
        }
    }
}
