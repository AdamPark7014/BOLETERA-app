package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.HojaBT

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
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun HojaDeGestion(
    titulo: String,
    subtitulo: String?,
    onCerrar: () -> Unit,
    textoCerrar: String = "Listo",
    /** Una acción que se queda fija abajo, a la vista aunque el contenido se desplace (compartir el estado de cuenta). */
    fija: (@Composable ColumnScope.() -> Unit)? = null,
    conCambios: Boolean = false,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val hayCambios by rememberUpdatedState(conCambios)
    var preguntando by remember { mutableStateOf(false) }
    // Cualquier intento de ocultarla (jalar, tocar fuera, «atrás») pasa por aquí: con cambios sin guardar no se oculta, se pregunta.
    val estado = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { nuevo ->
            if (nuevo == SheetValue.Hidden && hayCambios) {
                preguntando = true
                false
            } else {
                true
            }
        },
    )
    val alcance = rememberCoroutineScope()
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
    HojaBT(onCerrar = onCerrar, estado = estado) {
        Column(Modifier.padding(horizontal = Esp.Margen)) {
            Cifra(titulo, 24.sp, piel.tinta, maxLineas = 2, peso = FontWeight.SemiBold)
            if (!subtitulo.isNullOrBlank()) Texto(subtitulo, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
        }
        Spacer(Modifier.height(Esp.M))
        Column(
            Modifier
                .weight(1f, fill = false)
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Esp.Margen),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
            content = contenido,
        )
        Spacer(Modifier.height(Esp.S))
        if (fija != null) {
            Column(Modifier.padding(horizontal = Esp.Margen).padding(bottom = Esp.S), content = fija)
        }
        BotonBT(
            textoCerrar,
            { if (hayCambios) preguntando = true else alcance.launch { estado.hide() }.invokeOnCompletion { onCerrar() } },
            Modifier.padding(horizontal = Esp.Margen).padding(bottom = Esp.M),
            estilo = EstiloBoton.Secundario,
        )
    }
}
