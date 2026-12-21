package mx.boletera.mobile.ui.comprador

import android.content.Context
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.mutableIntStateOf
import androidx.core.content.ContextCompat
import mx.boletera.mobile.avisos.BloqueoDeBoletos
import mx.boletera.mobile.avisos.Recordatorios
import mx.boletera.mobile.data.DisponibilidadDelBloqueo
import mx.boletera.mobile.data.textoDelBloqueo
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.app.NotificationManagerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.BtTemas
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.ModoApariencia
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.AcentoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.Legal
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.PlacaMarca
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.abrirEnNavegador
import mx.boletera.mobile.ui.comun.escribirCorreo
import mx.boletera.mobile.ui.comun.seminegrita

/*
 * Ajustes, Acerca de y Licencias del comprador. Ajustes tiene lo que de verdad se puede cambiar en la app: el tema
 * (Automática, Clara, Oscura) y las notificaciones (que viven en el teléfono: se dice cómo están y se abre su pantalla).
 * No hay fila de idioma: la app solo existe en español, y una fila que no cambia nada estorba.
 */

/** Abre los ajustes de notificaciones de esta app (o los de la app, si el teléfono no tiene esa pantalla). */
internal fun abrirAjustesDeNotificacionesDeLaApp(contexto: Context) {
    val intento = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
        .putExtra(Settings.EXTRA_APP_PACKAGE, contexto.packageName)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { contexto.startActivity(intento) }.onFailure {
        runCatching {
            contexto.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS)
                    .setData(Uri.parse("package:${contexto.packageName}"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            )
        }
    }
}

/** ¿Están encendidas las notificaciones de la app? Se vuelve a leer al regresar de los ajustes del teléfono. */
@Composable
private fun notificacionesEncendidas(): Boolean {
    val contexto = LocalContext.current
    val dueno = LocalLifecycleOwner.current
    var encendidas by remember { mutableStateOf(NotificationManagerCompat.from(contexto).areNotificationsEnabled()) }
    DisposableEffect(dueno) {
        val observador = LifecycleEventObserver { _, evento ->
            if (evento == Lifecycle.Event.ON_RESUME) encendidas = NotificationManagerCompat.from(contexto).areNotificationsEnabled()
        }
        dueno.lifecycle.addObserver(observador)
        onDispose { dueno.lifecycle.removeObserver(observador) }
    }
    return encendidas
}

@Composable
fun AjustesScreen(onVolver: () -> Unit) {
    val piel = LocalPiel.current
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
    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            BarraTitulo("Ajustes", onVolver = onVolver)
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XL),
            ) {
                Spacer(Modifier.height(Esp.M))
                Text("TEMA", style = Tipo.Etiqueta, color = piel.tintaSuave, modifier = Modifier.padding(start = Esp.M, bottom = Esp.S))
                Row(horizontalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
                    ModoApariencia.entries.forEach { modo ->
                        TarjetaDeTema(modo, elegido = modo == Apariencia.modoVisible(claroPorOmision = false, automaticoPorOmision = true), modifier = Modifier.weight(1f)) {
                            Apariencia.elegir(contexto, modo)
                        }
                    }
                }
                Text(
                    when (Apariencia.modoVisible(claroPorOmision = false, automaticoPorOmision = true)) {
                        ModoApariencia.AUTOMATICO -> "Sigue el modo claro u oscuro de tu teléfono."
                        ModoApariencia.CLARO -> "Fondo claro, como de día."
                        ModoApariencia.OSCURO -> "Fondo oscuro, para el evento de noche."
                    },
                    style = Tipo.Secundario,
                    color = piel.tintaSuave,
                    modifier = Modifier.padding(start = Esp.M, top = Esp.S),
                )
                Spacer(Modifier.height(Esp.L))
                GrupoBT(
                    titulo = "Avisos",
                    filas = listOf(
                        DatosFila(
                            "Notificaciones", Ph.Bell,
                            subtitulo = if (encendidas) "Encendidas · avisos de tus boletos y eventos" else "Apagadas · actívalas para que te avisemos de tus eventos",
                            colorIcono = if (encendidas) AcentoBT.Verde else AcentoBT.Coral,
                            onClick = { abrirAjustesDeNotificacionesDeLaApp(contexto) },
                        ),
                        DatosFila(
                            "Recordatorios de mis eventos", Ph.CalendarDots,
                            subtitulo = when {
                                !recordatorios -> "Apagados · no te avisamos antes de tus eventos"
                                !puedeAvisar -> "Encendidos, pero el teléfono tiene las notificaciones apagadas"
                                else -> "Un día antes y dos horas antes de cada evento con boleto"
                            },
                            colorIcono = AcentoBT.Azul,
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
                        ),
                    ),
                )
                if (!encendidas) {
                    Text(
                        "Se abre la pantalla de tu teléfono: ahí las enciendes y regresas aquí.",
                        style = Tipo.Etiqueta,
                        color = piel.tintaSuave,
                        modifier = Modifier.padding(start = Esp.M, top = Esp.S),
                    )
                }
                if (disponibilidad != DisponibilidadDelBloqueo.NoSoportado) {
                    Spacer(Modifier.height(Esp.L))
                    GrupoBT(
                        titulo = "Privacidad",
                        filas = listOf(
                            DatosFila(
                                "Abrir mis boletos con huella", Ph.LockFill,
                                subtitulo = textoDelBloqueo(disponibilidad, bloqueo),
                                colorIcono = AcentoBT.Violeta,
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
                            ),
                        ),
                    )
                }
            }
        }
    }
}

/** Una de las tres opciones de tema: una vista previa chica, el nombre y, si es la elegida, el aro dorado y la palomita. */
@Composable
private fun TarjetaDeTema(modo: ModoApariencia, elegido: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(Radio.Tarjeta)
    Column(
        modifier
            .clip(forma)
            .background(piel.superficie)
            .border(if (elegido) 2.dp else 1.dp, if (elegido) Marca.Dorado else piel.borde, forma)
            .selectable(selected = elegido, role = Role.RadioButton, onClick = onClick)
            .padding(Esp.S + Esp.Mini),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        VistaPreviaDeTema(modo, Modifier.fillMaxWidth().height(72.dp))
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (elegido) {
                Icon(Ph.CheckCircleFill, contentDescription = null, tint = Marca.Dorado, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(Esp.Mini + 2.dp))
            }
            Text(
                when (modo) {
                    ModoApariencia.AUTOMATICO -> "Automática"
                    ModoApariencia.CLARO -> "Clara"
                    ModoApariencia.OSCURO -> "Oscura"
                },
                style = if (elegido) Tipo.Secundario.seminegrita() else Tipo.Secundario,
                color = piel.tinta,
                maxLines = 1,
            )
        }
    }
}

// Las dos pantallitas de la vista previa son los temas de verdad: salen de BtTemas, no de colores escritos a mano.
private val NOCHE_FONDO = BtTemas.Noche.canvas
private val NOCHE_TARJETA = BtTemas.Noche.surface2
private val MARFIL_FONDO = BtTemas.Marfil.canvas
private val MARFIL_TARJETA = BtTemas.Marfil.surface2

/** Una pantallita: fondo, un renglón de título y una tarjeta con su filete dorado. Automática = mitad y mitad. */
@Composable
private fun VistaPreviaDeTema(modo: ModoApariencia, modifier: Modifier) {
    val forma = RoundedCornerShape(12.dp)
    @Composable
    fun Mitad(fondo: Color, tarjeta: Color, tinta: Color, modifier: Modifier) {
        Column(modifier.background(fondo).padding(8.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            Box(Modifier.width(28.dp).height(5.dp).clip(CircleShape).background(tinta))
            Box(Modifier.fillMaxWidth().fillMaxHeight().clip(RoundedCornerShape(6.dp)).background(tarjeta)) {
                Box(Modifier.padding(6.dp).width(14.dp).height(4.dp).clip(CircleShape).background(BtTemas.Noche.gold))
            }
        }
    }
    Row(modifier.clip(forma).border(1.dp, BtTemas.Noche.controlLine.copy(alpha = 0.4f), forma)) {
        when (modo) {
            ModoApariencia.OSCURO -> Mitad(NOCHE_FONDO, NOCHE_TARJETA, BtTemas.Noche.text1, Modifier.weight(1f).fillMaxHeight())
            ModoApariencia.CLARO -> Mitad(MARFIL_FONDO, MARFIL_TARJETA, BtTemas.Marfil.text1, Modifier.weight(1f).fillMaxHeight())
            ModoApariencia.AUTOMATICO -> {
                Mitad(MARFIL_FONDO, MARFIL_TARJETA, BtTemas.Marfil.text1, Modifier.weight(1f).fillMaxHeight())
                Mitad(NOCHE_FONDO, NOCHE_TARJETA, BtTemas.Noche.text1, Modifier.weight(1f).fillMaxHeight())
            }
        }
    }
}

// ───────────────────────── Acerca de y Licencias ─────────────────────────

@Composable
fun AcercaDeScreen(onVolver: () -> Unit, onLicencias: () -> Unit) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            BarraTitulo("Acerca de", onVolver = onVolver)
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XL),
            ) {
                Column(Modifier.fillMaxWidth().padding(vertical = Esp.XL), horizontalAlignment = Alignment.CenterHorizontally) {
                    PlacaMarca(112.dp)
                    Spacer(Modifier.height(Esp.M))
                    Text("Black Ticket", style = Tipo.Subtitulo.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold), color = piel.tinta)
                    Text(
                        "Versión ${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})",
                        style = Tipo.Secundario,
                        color = piel.tintaSuave,
                        modifier = Modifier.padding(top = Esp.Mini),
                    )
                    Text(
                        "Tus boletos, siempre contigo, incluso sin señal.",
                        style = Tipo.Cuerpo,
                        color = piel.tintaSuave,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(top = Esp.M),
                    )
                }
                GrupoBT(
                    filas = listOf(
                        DatosFila("Licencias de código abierto", Ph.FileText, subtitulo = "La letra y los íconos de la app", colorIcono = AcentoBT.Dorado, onClick = onLicencias),
                        DatosFila("Términos de uso", Ph.FileText, colorIcono = AcentoBT.Turquesa, onClick = { abrirEnNavegador(contexto, Legal.url(Legal.RUTA_TERMINOS)) }),
                        DatosFila("Aviso de privacidad", Ph.ShieldCheck, colorIcono = AcentoBT.Verde, onClick = { abrirEnNavegador(contexto, Legal.url(Legal.RUTA_PRIVACIDAD)) }),
                        DatosFila(
                            "Escribir a soporte", Ph.EnvelopeSimple, colorIcono = AcentoBT.Azul,
                            onClick = { escribirCorreo(contexto, BuildConfig.SOPORTE_EMAIL, "Ayuda con Black Ticket", "Hola, necesito ayuda con Black Ticket ${BuildConfig.VERSION_NAME}.\n\n") },
                        ),
                    ),
                )
            }
        }
    }
}

/** Las licencias que viajan dentro de la app: se leen de los archivos de `apps/mobile-native/licencias`, empacados como assets. */
private data class Licencia(val nombre: String, val detalle: String, val archivo: String)

private val LICENCIAS = listOf(
    Licencia("Archivo y Archivo Condensed", "Letra de la marca · Licencia OFL 1.1", "licencias/Archivo-OFL.txt"),
    Licencia("Phosphor Icons", "Íconos · Licencia MIT", "licencias/Phosphor-LICENSE.txt"),
)

@Composable
fun LicenciasScreen(onVolver: () -> Unit) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    var abierta by remember { mutableStateOf<Int?>(null) }
    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            BarraTitulo("Licencias", onVolver = { if (abierta != null) abierta = null else onVolver() })
            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XL)) {
                val i = abierta
                if (i == null) {
                    Text(
                        "Black Ticket usa estas obras de terceros. Sus licencias exigen conservar el aviso, y aquí está completo.",
                        style = Tipo.Cuerpo,
                        color = piel.tintaSuave,
                        modifier = Modifier.padding(vertical = Esp.M),
                    )
                    GrupoBT(
                        filas = LICENCIAS.mapIndexed { n, l ->
                            DatosFila(l.nombre, if (n == 0) Ph.FileText else Ph.Sparkle, subtitulo = l.detalle, colorIcono = if (n == 0) AcentoBT.Dorado else AcentoBT.Violeta, onClick = { abierta = n })
                        },
                    )
                } else {
                    val l = LICENCIAS[i]
                    val texto by produceState<String?>(null, l.archivo) {
                        value = withContext(Dispatchers.IO) {
                            runCatching { contexto.assets.open(l.archivo).bufferedReader().use { it.readText() } }.getOrNull()
                        } ?: ""
                    }
                    Text(l.nombre, style = Tipo.Subtitulo.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Bold), color = piel.tinta, modifier = Modifier.padding(top = Esp.M))
                    Text(l.detalle, style = Tipo.Secundario, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.Mini, bottom = Esp.M))
                    Text(
                        texto?.let { if (it.isBlank()) "No se pudo leer el texto de la licencia. Escríbenos a ${BuildConfig.SOPORTE_EMAIL}." else reflujoDeLicencia(it) } ?: "Cargando…",
                        style = Tipo.Secundario.copy(fontSize = 13.sp, lineHeight = 20.sp),
                        color = piel.tinta,
                    )
                }
            }
        }
    }
}

/**
 * Los `.txt` de las licencias vienen cortados a ~78 columnas, y en un teléfono eso se parte feo. Une los renglones de un mismo
 * párrafo (los que no empiezan con sangría) y acorta las rayas de adorno; los párrafos con lista o sangría se dejan como están.
 */
internal fun reflujoDeLicencia(texto: String): String =
    texto.replace("\r\n", "\n").trim().split(Regex("\n{2,}")).joinToString("\n\n") { bloque ->
        val lineas = bloque.split("\n")
        val conSangria = lineas.any { it.startsWith(" ") || it.startsWith("\t") }
        val adorno = lineas.size == 1 && Regex("^[-=_*\\s]{10,}$").matches(lineas[0])
        when {
            adorno -> "────────────────────"
            conSangria -> bloque.replace(Regex("-{12,}"), "────────────────")
            else -> lineas.joinToString(" ") { it.trim() }.replace(Regex("-{12,}"), "────────────────").replace(Regex(" {2,}"), " ")
        }
    }
