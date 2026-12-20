package mx.boletera.mobile.avisos

import android.app.Activity
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import androidx.core.content.ContextCompat
import mx.boletera.mobile.data.DisponibilidadDelBloqueo
import mx.boletera.mobile.data.hayQueDesbloquear

/**
 * Pide huella, rostro o el PIN del teléfono antes de enseñar un QR (opcional). Usa el `BiometricPrompt` del sistema (Android 11
 * o más: es donde existe el modo «biometría o PIN» con una sola llamada); en versiones anteriores la opción no se ofrece.
 */
object BloqueoDeBoletos {
    private const val PREFS = "bloqueo"
    private const val K_ACTIVO = "activo"

    /** Cuándo se desbloqueó por última vez, solo en memoria: al cerrar la app se vuelve a pedir. */
    @Volatile private var desbloqueadoEn: Long? = null

    private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

    fun activo(ctx: Context): Boolean = prefs(ctx).getBoolean(K_ACTIVO, false)

    fun fijarActivo(ctx: Context, activo: Boolean) {
        prefs(ctx).edit().putBoolean(K_ACTIVO, activo).apply()
        if (!activo) desbloqueadoEn = null
    }

    fun disponibilidad(ctx: Context): DisponibilidadDelBloqueo {
        if (Build.VERSION.SDK_INT < 30) return DisponibilidadDelBloqueo.NoSoportado
        val m = ctx.getSystemService(BiometricManager::class.java) ?: return DisponibilidadDelBloqueo.NoSoportado
        return when (m.canAuthenticate(AUTENTICADORES)) {
            BiometricManager.BIOMETRIC_SUCCESS -> DisponibilidadDelBloqueo.Listo
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> DisponibilidadDelBloqueo.SinConfigurar
            else -> DisponibilidadDelBloqueo.NoSoportado
        }
    }

    /** ¿Hay que pedir el desbloqueo antes de abrir un boleto ahora? Solo con la opción encendida y el teléfono listo. */
    fun hayQueDesbloquear(ctx: Context, ahora: Long = System.currentTimeMillis()): Boolean =
        hayQueDesbloquear(activo(ctx) && disponibilidad(ctx) == DisponibilidadDelBloqueo.Listo, desbloqueadoEn, ahora)

    fun marcarDesbloqueado(ahora: Long = System.currentTimeMillis()) {
        desbloqueadoEn = ahora
    }

    /** Al cerrar sesión o cambiar de cuenta: lo desbloqueado ya no vale. */
    fun olvidar() {
        desbloqueadoEn = null
    }

    private val AUTENTICADORES: Int
        get() = BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL

    /**
     * Muestra el aviso del sistema. `alFallar` recibe un texto solo si vale la pena decirlo (no si la persona canceló).
     * Sin la versión mínima no hace nada y avisa que se pudo (no se bloquea a quien no puede desbloquear).
     */
    fun pedir(actividad: Activity, titulo: String, subtitulo: String?, alOk: () -> Unit, alFallar: (String?) -> Unit) {
        if (Build.VERSION.SDK_INT < 30) { alOk(); return }
        val ejecutor = ContextCompat.getMainExecutor(actividad)
        val aviso = BiometricPrompt.Builder(actividad)
            .setTitle(titulo)
            .apply { if (!subtitulo.isNullOrBlank()) setSubtitle(subtitulo) }
            .setAllowedAuthenticators(AUTENTICADORES)
            .build()
        aviso.authenticate(
            CancellationSignal(),
            ejecutor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) {
                    marcarDesbloqueado()
                    alOk()
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence?) {
                    val cancelado = errorCode == BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED ||
                        errorCode == BiometricPrompt.BIOMETRIC_ERROR_CANCELED
                    alFallar(if (cancelado) null else errString?.toString())
                }
            },
        )
    }
}
