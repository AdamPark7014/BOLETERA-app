package mx.boletera.mobile.ui.visor3d

import android.content.Context
import android.os.Build
import android.os.PowerManager
import android.provider.Settings

/*
 * El estilo 3D nuevo (realista) del visor y la calidad con la que arranca. Es el ÚNICO lugar donde se enciende o se apaga en Android,
 * igual que `Visor3DEstilo` en iPhone y iPad (`Visor3DPuente.swift`). Sin Android en lo que se prueba: `calidad()` es una función
 * pura; lo que lee del teléfono (`estadoDelTelefono`) vive aparte.
 */
object EstiloVisor3D {
    /**
     * Interruptor del estilo realista (gradería, butacas con forma, público, luz y escenario). Para apagarlo en toda la app (comprador,
     * administración, taquilla y promotor) basta cambiarlo a `false`: el visor vuelve a dibujar como siempre. Sin WebGL, con poca
     * memoria o si se pierde el contexto, el visor cae solo al plano 2D (`PuenteVisor3D.tiraElVisor`).
     */
    const val REALISTA: Boolean = true

    /** Lo que el teléfono le pide a las apps pesadas. */
    data class Estado(
        /** Ajustes → Accesibilidad → Quitar animaciones (la escala de animación en 0). */
        val pideMenosMovimiento: Boolean = false,
        /** El teléfono está caliente (estado térmico serio o peor). */
        val estaCaliente: Boolean = false,
        /** Ahorro de batería encendido. */
        val ahorraEnergia: Boolean = false,
    )

    /**
     * La calidad con la que arranca el visor: la más baja que ya trae si el teléfono pide menos movimiento, está caliente o ahorra
     * energía; si no, `base`. El visor además baja solo si ve pocos cuadros por segundo.
     */
    fun calidad(base: CalidadVisor3D = CalidadVisor3D.MEDIA, estado: Estado): CalidadVisor3D =
        if (estado.pideMenosMovimiento || estado.estaCaliente || estado.ahorraEnergia) CalidadVisor3D.BAJA else base
}

/** Lo que pide el teléfono ahora mismo. Nunca tira: si algo no se puede leer, se toma como «sin petición». */
fun estadoDelTelefono(contexto: Context): EstiloVisor3D.Estado {
    val energia = contexto.getSystemService(Context.POWER_SERVICE) as? PowerManager
    val ahorra = try { energia?.isPowerSaveMode == true } catch (_: Exception) { false }
    val caliente = try {
        // El estado térmico existe desde Android 10; antes no hay de dónde leerlo.
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && energia != null &&
            energia.currentThermalStatus >= PowerManager.THERMAL_STATUS_SEVERE
    } catch (_: Exception) { false }
    val sinMovimiento = try {
        Settings.Global.getFloat(contexto.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    } catch (_: Exception) { false }
    return EstiloVisor3D.Estado(pideMenosMovimiento = sinMovimiento, estaCaliente = caliente, ahorraEnergia = ahorra)
}

/** `EstiloVisor3D.calidad` con lo que pide el teléfono ahora mismo. */
fun calidadDelTelefono(contexto: Context, base: CalidadVisor3D = CalidadVisor3D.MEDIA): CalidadVisor3D =
    EstiloVisor3D.calidad(base, estadoDelTelefono(contexto))
