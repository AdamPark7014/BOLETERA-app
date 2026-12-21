package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import kotlinx.coroutines.CancellationException
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4HojaAlta

/**
 * Una escritura al API dentro de una hoja: mientras corre no deja tocar dos veces, y si falla dice por qué
 * (un 403 explica que ese rol no puede; un 401 manda a la pantalla de sesión vencida). Nada se esconde.
 */
@Stable
internal class AccionEnHoja(private val alSinSesion: () -> Unit) {
    var trabajando by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var aviso by mutableStateOf<String?>(null)

    /** Corre `trabajo`; devuelve true si salió bien. Con `textoListo` deja ese mensaje en verde. */
    suspend fun correr(textoListo: String? = null, trabajo: suspend () -> Unit): Boolean {
        if (trabajando) return false
        trabajando = true
        error = null
        aviso = null
        return try {
            trabajo()
            aviso = textoListo
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            val fallo = clasificarError(e)
            if (fallo is ErrorEquipo.SinSesion) alSinSesion()
            error = fallo.mensaje
            false
        } finally {
            trabajando = false
        }
    }

    fun limpiar() {
        error = null
        aviso = null
    }
}

@Composable
internal fun rememberAccionEnHoja(alSinSesion: () -> Unit, clave: Any? = null): AccionEnHoja {
    val ultimo by rememberUpdatedState(alSinSesion)
    return remember(clave) { AccionEnHoja { ultimo() } }
}

/** El resultado de la última escritura: en verde si salió, en rojo con el motivo si no. */
@Composable
internal fun MensajesDeAccion(accion: AccionEnHoja, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    accion.aviso?.let { Texto(it, modifier, color = piel.exito, peso = FontWeight.SemiBold) }
    accion.error?.let { Texto(it, modifier, color = piel.peligro, peso = FontWeight.SemiBold) }
}

/**
 * La hoja de una gestión: título de 24, quién es (el evento) en gris y el contenido que se desplaza; al final siempre
 * un «Listo». Una hoja = una decisión.
 *
 * `conCambios`: la hoja es un formulario y la persona ya cambió algo sin guardar. Cerrarla (el botón de abajo, jalarla, tocar fuera
 * o «atrás») pregunta antes de tirar lo escrito, en lugar de perderlo en silencio.
 */
@Composable
internal fun HojaDeGestion(
    titulo: String,
    subtitulo: String?,
    onCerrar: () -> Unit,
    /** El botón de abajo que cierra la hoja. `null` (lo normal): la X de arriba ya cierra y un «Listo» repetido sobra. */
    textoCerrar: String? = null,
    /** Una acción que se queda fija abajo, a la vista aunque el contenido se desplace (compartir el estado de cuenta). */
    fija: (@Composable ColumnScope.() -> Unit)? = null,
    conCambios: Boolean = false,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val hayCambios by rememberUpdatedState(conCambios)
    var preguntando by remember { mutableStateOf(false) }
    if (preguntando) {
        ConfirmacionBT(
            titulo = "¿Descartar los cambios?",
            mensaje = "Lo que cambiaste aquí todavía no se guarda. Si sales ahora, se pierde.",
            textoAccion = "Descartar cambios",
            onConfirmar = { preguntando = false; onCerrar() },
            onCancelar = { preguntando = false },
            peligro = true,
            textoCancelar = "Seguir editando",
        )
    }
    val cerrar = { if (hayCambios) preguntando = true else onCerrar() }
    // El diseño v4 (`V4HojaAlta`): fondo gris con las tarjetas blancas encima, título grande, botón redondo de cerrar y un pie fijo.
    // Cualquier intento de ocultarla (jalar, tocar fuera, «atrás») pasa por `puedeOcultar`: con cambios sin guardar no se oculta, se pregunta.
    V4HojaAlta(
        titulo = titulo,
        subtitulo = subtitulo,
        onCerrar = cerrar,
        puedeOcultar = { if (hayCambios) { preguntando = true; false } else true },
        pie = if (fija == null && textoCerrar == null) null else ({
            fija?.invoke(this)
            if (textoCerrar != null) V4Boton(textoCerrar, cerrar, estilo = V4EstiloBoton.Secundario)
        }),
        contenido = contenido,
    )
}
