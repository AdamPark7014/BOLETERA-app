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
 * Lo que sigue de Ajustes, Acerca de y Licencias del comprador (las pantallas viven en `ui/v4/V4Ajustes.kt`). Ajustes tiene lo que de verdad se puede cambiar en la app: el tema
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
internal fun notificacionesEncendidas(): Boolean {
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

// Las dos pantallitas de la vista previa son los temas de verdad: salen de BtTemas, no de colores escritos a mano.
private val NOCHE_FONDO = BtTemas.Noche.canvas
private val NOCHE_TARJETA = BtTemas.Noche.surface2
private val MARFIL_FONDO = BtTemas.Marfil.canvas
private val MARFIL_TARJETA = BtTemas.Marfil.surface2

/** Una pantallita: fondo, un renglón de título y una tarjeta con su filete dorado. Automática = mitad y mitad. */
@Composable
internal fun VistaPreviaDeTema(modo: ModoApariencia, modifier: Modifier) {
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

// ───────────────────────── Licencias (datos) ─────────────────────────

/** Las licencias que viajan dentro de la app: se leen de los archivos de `apps/mobile-native/licencias`, empacados como assets. */
internal data class Licencia(val nombre: String, val detalle: String, val archivo: String)

internal val LICENCIAS = listOf(
    Licencia("Archivo y Archivo Condensed", "Letra de la marca · Licencia OFL 1.1", "licencias/Archivo-OFL.txt"),
    Licencia("Phosphor Icons", "Íconos · Licencia MIT", "licencias/Phosphor-LICENSE.txt"),
)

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
