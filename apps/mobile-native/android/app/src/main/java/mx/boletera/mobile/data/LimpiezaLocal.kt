package mx.boletera.mobile.data

import android.content.Context
import java.io.File

/**
 * Lo que la app guarda en el teléfono y cuándo se borra.
 *
 * Las listas de la puerta (y sus claves de firma) viven en `noBackupFilesDir`: Android no las incluye en copias de
 * seguridad ni en la transferencia a un teléfono nuevo. Esa carpeta es `puerta-sinred/<usuario>/<función>`.
 */
object LimpiezaLocal {

    /** Raíz de las listas de la puerta. */
    fun raizPuerta(contexto: Context): File = BorradoPuerta.raiz(contexto.noBackupFilesDir)

    /**
     * Al abrir la app o la puerta y al reanudar: quita las claves vencidas de cualquier usuario y las listas que
     * se quedaron sin su `meta.json`. También recoge la carpeta que versiones de prueba dejaban en `filesDir`
     * (se mueve a la nueva si esta no existe; si no, se borra).
     */
    fun barrerPuerta(contexto: Context, ahoraMs: Long = System.currentTimeMillis()) {
        runCatching {
            val vieja = File(contexto.filesDir, BorradoPuerta.CARPETA)
            if (vieja.exists()) {
                val nueva = raizPuerta(contexto)
                if (nueva.exists() || !vieja.renameTo(nueva)) vieja.deleteRecursively()
            }
        }
        runCatching { BorradoPuerta.barrerVencidas(raizPuerta(contexto), ahoraMs) }
    }

    /**
     * La cuenta ya se eliminó en el servidor (`DELETE /auth/me` dio 200): sale de este teléfono TODO lo de esa
     * persona. Cada paso es independiente: si uno falla, los demás se hacen igual y los tokens se borran al final
     * pase lo que pase.
     */
    fun alEliminarCuenta(contexto: Context, session: SessionStore) {
        val app = contexto.applicationContext
        val usuario = session.userId()
        try {
            // Puerta: lista, claves, cola, registro y la función que tenía elegida.
            runCatching { BorradoPuerta.eliminarCuenta(raizPuerta(app), usuario) }
            runCatching { File(app.filesDir, BorradoPuerta.CARPETA).deleteRecursively() }
            runCatching { if (usuario != null) PuertaLocal(app).olvidar(usuario) }
            // Taquilla: el turno de esta cuenta (la terminal es del teléfono, no de la persona).
            runCatching { if (usuario != null) TaquillaLocal(app).borrarTurno(usuario) }
            // Cartera guardada (boletos con su clave de QR) y lista «mine».
            runCatching { WalletRepository(app).borrarTodo() }
            // PDF de boletos y CSV de ventas que se habían generado.
            runCatching { File(app.cacheDir, "pdfs").deleteRecursively() }
            runCatching { File(app.cacheDir, "exportes").deleteRecursively() }
            // Búsquedas recientes, eventos guardados y ciudad del comprador.
            runCatching { app.getSharedPreferences("boletera_comprador", Context.MODE_PRIVATE).edit().clear().apply() }
        } finally {
            // Los tokens, lo último: aunque algo de arriba haya fallado, esta cuenta ya no entra.
            session.borrarTodoPorBaja()
        }
    }
}
