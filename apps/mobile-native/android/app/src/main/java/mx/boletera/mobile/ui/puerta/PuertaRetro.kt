package mx.boletera.mobile.ui.puerta

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import mx.boletera.mobile.data.TipoVeredicto
import mx.boletera.mobile.ui.taquilla.AjustesDeEquipo
import mx.boletera.mobile.ui.taquilla.FRECUENCIA_DE_MUESTREO
import mx.boletera.mobile.ui.taquilla.Retroalimentacion
import mx.boletera.mobile.ui.taquilla.TrozoDeTono
import mx.boletera.mobile.ui.taquilla.generarMuestras
import java.util.concurrent.Executors

/*
 * Sonido y vibración de la puerta: cuatro veredictos, cuatro firmas distintas, para reconocerlos sin mirar la pantalla
 * (04-taquilla-puerta §4.4). El tono grave y áspero del rechazo NUNCA suena en un pase.
 *
 *   PASE     dos notas agudas que suben (1175 → 1568 Hz)        · un toque seco de 30 ms
 *   PIDE ID  una sola nota media y larga (880 Hz, 420 ms)       · un toque largo de 220 ms
 *   RECHAZO  dos notas graves y ásperas (190 y 150 Hz, cuadrada) · tres toques de 120 ms con 80 ms de pausa
 *   REPITE   dos pitidos medios cortos (660 Hz)                  · dos pulsos medios
 *
 * Se respetan los interruptores de sonido y vibración del Perfil (`AjustesDeEquipo`).
 */

/** Las notas de cada veredicto. */
internal fun trozosDeVeredicto(tipo: TipoVeredicto): List<TrozoDeTono> = when (tipo) {
    TipoVeredicto.PASE -> listOf(TrozoDeTono(1175, 90), TrozoDeTono(1568, 170))
    TipoVeredicto.PIDE_ID -> listOf(TrozoDeTono(880, 420))
    TipoVeredicto.RECHAZO -> listOf(
        TrozoDeTono(190, 230, cuadrada = true),
        TrozoDeTono(0, 80),
        TrozoDeTono(150, 360, cuadrada = true),
    )
    TipoVeredicto.REPITE -> listOf(TrozoDeTono(660, 120), TrozoDeTono(0, 90), TrozoDeTono(660, 120))
}

/** El patrón de vibración (pausa inicial, toque, pausa, toque…) de cada veredicto, en milisegundos. */
internal fun patronDeVibracion(tipo: TipoVeredicto): LongArray = when (tipo) {
    TipoVeredicto.PASE -> longArrayOf(0, 30)
    TipoVeredicto.PIDE_ID -> longArrayOf(0, 220)
    TipoVeredicto.RECHAZO -> longArrayOf(0, 120, 80, 120, 80, 120)
    TipoVeredicto.REPITE -> longArrayOf(0, 100, 90, 100)
}

object RetroPuerta {
    private val ejecutor = Executors.newSingleThreadExecutor()

    /** Suena y vibra el veredicto. El audio va en un hilo aparte: nunca frena la pantalla. */
    fun dar(ctx: Context, tipo: TipoVeredicto) {
        AjustesDeEquipo.cargar(ctx)
        if (AjustesDeEquipo.sonido) {
            ejecutor.execute { runCatching { tocar(trozosDeVeredicto(tipo)) } }
        }
        Retroalimentacion.vibrar(ctx, patronDeVibracion(tipo))
    }

    private fun tocar(trozos: List<TrozoDeTono>) {
        val muestras = generarMuestras(trozos)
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
}
