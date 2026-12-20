package mx.boletera.mobile.ui.comprador

import android.app.Activity
import android.os.Build
import android.view.WindowManager
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import java.util.function.Consumer
import kotlinx.coroutines.delay
import mx.boletera.mobile.crypto.RotatingTicketCode
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph

/** Qué le pasó a la pantalla del boleto: nada, alguien la está grabando o se tomó una captura. */
enum class AvisoDeCaptura { Ninguno, Grabando, Capturada }

/** Lo que se le dice a la persona (sin tecnicismos): la verdad del QR es que cambia solo, así que una copia no sirve. */
fun textoDeCaptura(a: AvisoDeCaptura): String? = when (a) {
    AvisoDeCaptura.Ninguno -> null
    AvisoDeCaptura.Grabando -> "Se está grabando la pantalla. Tu código cambia cada ${RotatingTicketCode.ROTATION_SECONDS} s, pero no lo muestres ni lo compartas."
    AvisoDeCaptura.Capturada -> "Capturaste la pantalla. Una captura no sirve para entrar: el código cambia solo. No la compartas."
}

/**
 * Escucha, mientras el boleto está en pantalla, si algo graba (Android 15) o captura (Android 14) la pantalla. En versiones
 * anteriores no hay forma de saberlo y simplemente no avisa. La captura se avisa unos segundos; la grabación, mientras dure.
 */
@Composable
fun rememberAvisoDeCaptura(): AvisoDeCaptura {
    val actividad = LocalActivity.current
    var grabando by remember { mutableStateOf(false) }
    var capturada by remember { mutableStateOf(0) }
    var mostrarCaptura by remember { mutableStateOf(false) }

    DisposableEffect(actividad) {
        val a: Activity = actividad ?: return@DisposableEffect onDispose { }
        val ejecutor = ContextCompat.getMainExecutor(a)
        var quitarGrabacion: (() -> Unit)? = null
        var quitarCaptura: (() -> Unit)? = null
        if (Build.VERSION.SDK_INT >= 35) {
            runCatching {
                val oyente = Consumer<Int> { estado -> grabando = estado == WindowManager.SCREEN_RECORDING_STATE_VISIBLE }
                val inicial = a.windowManager.addScreenRecordingCallback(ejecutor, oyente)
                grabando = inicial == WindowManager.SCREEN_RECORDING_STATE_VISIBLE
                quitarGrabacion = { a.windowManager.removeScreenRecordingCallback(oyente) }
            }
        }
        if (Build.VERSION.SDK_INT >= 34) {
            runCatching {
                val oyente = Activity.ScreenCaptureCallback { capturada += 1 }
                a.registerScreenCaptureCallback(ejecutor, oyente)
                quitarCaptura = { a.unregisterScreenCaptureCallback(oyente) }
            }
        }
        onDispose {
            runCatching { quitarGrabacion?.invoke() }
            runCatching { quitarCaptura?.invoke() }
        }
    }
    LaunchedEffect(capturada) {
        if (capturada == 0) return@LaunchedEffect
        mostrarCaptura = true
        delay(8_000)
        mostrarCaptura = false
    }
    return when {
        grabando -> AvisoDeCaptura.Grabando
        mostrarCaptura -> AvisoDeCaptura.Capturada
        else -> AvisoDeCaptura.Ninguno
    }
}

/** El aviso: una tarjeta ámbar con escudo, se anuncia sola a TalkBack. Sin aviso no ocupa lugar. */
@Composable
fun CartelDeCaptura(aviso: AvisoDeCaptura, modifier: Modifier = Modifier) {
    val texto = textoDeCaptura(aviso) ?: return
    val bt = LocalBt.current
    Row(
        modifier
            .fillMaxWidth()
            .padding(horizontal = Adaptable.Margen, vertical = Esp.Mini)
            .clip(RoundedCornerShape(16.dp))
            .background(bt.warnWash)
            .border(1.dp, bt.warn.copy(alpha = 0.5f), RoundedCornerShape(16.dp))
            .padding(Esp.M)
            .semantics { liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Ph.ShieldCheck, null, tint = bt.warn, modifier = Modifier.size(24.dp))
        Spacer(Modifier.size(Esp.S + Esp.Mini))
        Text(texto, color = bt.text1, style = BtLetra.Callout.estilo)
    }
}
