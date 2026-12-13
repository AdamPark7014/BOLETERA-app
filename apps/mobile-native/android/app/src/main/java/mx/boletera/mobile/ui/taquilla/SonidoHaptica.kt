package mx.boletera.mobile.ui.taquilla

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.util.concurrent.Executors
import kotlin.math.PI
import kotlin.math.sin

/*
 * Sonido y vibración de la taquilla y la puerta. Los tonos se GENERAN aquí (ondas senoidales y
 * cuadradas armadas en memoria): no hay archivos de audio ni descargas. Cada perfil de equipo
 * tiene sus dos interruptores en el Perfil: sonido y vibración.
 */

/** Los avisos que suenan. Cada uno se distingue sin mirar la pantalla. */
enum class Tono { PASE, RECHAZO, AVISO, COBRO, TOQUE }

/** Un trozo de tono: frecuencia en Hz (0 = silencio), duración en ms y si es cuadrada (más áspera). */
internal data class TrozoDeTono(val hz: Int, val ms: Int, val cuadrada: Boolean = false)

internal const val FRECUENCIA_DE_MUESTREO = 22050

/** Secuencia de cada tono: pase agudo y ascendente, rechazo grave y áspero, aviso medio doble. */
internal fun trozosDe(tono: Tono): List<TrozoDeTono> = when (tono) {
    Tono.PASE -> listOf(TrozoDeTono(1175, 90), TrozoDeTono(1568, 170))
    Tono.RECHAZO -> listOf(
        TrozoDeTono(190, 230, cuadrada = true),
        TrozoDeTono(0, 80),
        TrozoDeTono(150, 360, cuadrada = true),
    )
    Tono.AVISO -> listOf(TrozoDeTono(660, 120), TrozoDeTono(0, 90), TrozoDeTono(660, 120))
    Tono.COBRO -> listOf(TrozoDeTono(880, 80), TrozoDeTono(1320, 200))
    Tono.TOQUE -> listOf(TrozoDeTono(1000, 30))
}

/**
 * Muestras PCM de 16 bits para una secuencia de tonos. Cada trozo entra y sale con una rampa corta
 * (6 ms) para que no truene al empezar ni al terminar.
 */
internal fun generarMuestras(trozos: List<TrozoDeTono>, hzMuestreo: Int = FRECUENCIA_DE_MUESTREO): ShortArray {
    val salida = ArrayList<Short>()
    for (t in trozos) {
        val n = hzMuestreo * t.ms / 1000
        val rampa = (hzMuestreo * 6 / 1000).coerceAtLeast(1)
        for (i in 0 until n) {
            if (t.hz <= 0) {
                salida.add(0)
                continue
            }
            val fase = 2.0 * PI * t.hz * i / hzMuestreo
            var v = sin(fase)
            if (t.cuadrada) v = if (v >= 0) 0.7 else -0.7
            val sube = (i.toDouble() / rampa).coerceAtMost(1.0)
            val baja = ((n - 1 - i).toDouble() / rampa).coerceAtMost(1.0)
            salida.add((v * 0.55 * sube * baja * Short.MAX_VALUE).toInt().toShort())
        }
    }
    return salida.toShortArray()
}

/** Interruptores de sonido y vibración. Se guardan en el teléfono y valen para taquilla y puerta. */
object AjustesDeEquipo {
    var sonido by mutableStateOf(true)
        private set
    var vibracion by mutableStateOf(true)
        private set
    private var cargado = false

    private fun prefs(ctx: Context) =
        ctx.applicationContext.getSharedPreferences("boletera_equipo_ajustes", Context.MODE_PRIVATE)

    fun cargar(ctx: Context) {
        if (cargado) return
        val p = prefs(ctx)
        sonido = p.getBoolean("sonido", true)
        vibracion = p.getBoolean("vibracion", true)
        cargado = true
    }

    fun cambiarSonido(ctx: Context, activo: Boolean) {
        sonido = activo
        prefs(ctx).edit().putBoolean("sonido", activo).apply()
    }

    fun cambiarVibracion(ctx: Context, activo: Boolean) {
        vibracion = activo
        prefs(ctx).edit().putBoolean("vibracion", activo).apply()
    }
}

/** Reproduce los tonos en un hilo aparte (nunca en el de la pantalla) y vibra si la persona lo deja activo. */
object Retroalimentacion {
    private val ejecutor = Executors.newSingleThreadExecutor()

    fun sonar(ctx: Context, tono: Tono) {
        AjustesDeEquipo.cargar(ctx)
        if (!AjustesDeEquipo.sonido) return
        ejecutor.execute { runCatching { tocar(tono) } }
    }

    private fun tocar(tono: Tono) {
        val muestras = generarMuestras(trozosDe(tono))
        val pista = AudioTrack.Builder()
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            .setAudioFormat(
                AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(FRECUENCIA_DE_MUESTREO)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build(),
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(muestras.size * 2)
            .build()
        try {
            pista.write(muestras, 0, muestras.size)
            pista.play()
            // MODE_STATIC no avisa cuándo termina: se espera lo que dura y se libera.
            Thread.sleep(muestras.size * 1000L / FRECUENCIA_DE_MUESTREO + 80)
        } finally {
            runCatching { pista.release() }
        }
    }

    /** Un toque corto al cobrar; un patrón propio por veredicto en la puerta. */
    fun vibrar(ctx: Context, patron: LongArray) {
        AjustesDeEquipo.cargar(ctx)
        if (!AjustesDeEquipo.vibracion) return
        val vibrador = vibradorDe(ctx) ?: return
        runCatching {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrador.vibrate(VibrationEffect.createWaveform(patron, -1))
            } else {
                @Suppress("DEPRECATION")
                vibrador.vibrate(patron, -1)
            }
        }
    }

    /** Venta cobrada: tono de «ping» y un toque largo. */
    fun cobroListo(ctx: Context) {
        sonar(ctx, Tono.COBRO)
        vibrar(ctx, longArrayOf(0, 70, 60, 140))
    }

    /** Algo no salió (sin señal, sin permiso, PIN mal): dos toques cortos. */
    fun fallo(ctx: Context) {
        sonar(ctx, Tono.AVISO)
        vibrar(ctx, longArrayOf(0, 120, 100, 120))
    }

    private fun vibradorDe(ctx: Context): Vibrator? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            ctx.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
}
