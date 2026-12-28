package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.ArregloDePublicacion
import mx.boletera.mobile.data.CanalesDeVenta
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.REPARTOS_DE_CANALES
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.v4.V4HojaPublicarEvento

/**
 * Publicar: la lista de lo que revisa el servidor y, en cada punto, el botón que lleva a arreglarlo. El diseño v4 y la lógica de la
 * hoja viven en `ui/v4/V4AdminEditar.kt` (`V4HojaPublicarEvento`); esta puerta se queda con su nombre de siempre.
 */
@Composable
internal fun HojaPublicarEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    alArreglar: (ArregloDePublicacion) -> Unit,
    onCerrar: () -> Unit,
) {
    V4HojaPublicarEvento(api, ev, alSinSesion, alCambiar, alArreglar, onCerrar)
}

// ───────────────────────── Canales de venta ─────────────────────────

/** Cómo se reparten los boletos entre la web y la app, la taquilla y los socios por API. Tiene que sumar 100 %. */
@Composable
internal fun HojaCanalesDeVenta(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val inicial = ev.canales ?: CanalesDeVenta(100, 0, 0)
    var web by remember { mutableStateOf(inicial.web.toString()) }
    var taquilla by remember { mutableStateOf(inicial.taquilla.toString()) }
    var socios by remember { mutableStateOf(inicial.api.toString()) }
    var intento by remember { mutableStateOf(false) }
    val c = CanalesDeVenta(web.toIntOrNull() ?: 0, taquilla.toIntOrNull() ?: 0, socios.toIntOrNull() ?: 0)
    val error = if (intento && !c.suma100) "Tienen que sumar 100 %. Ahora suman ${c.total} %." else null

    HojaDeEdicion(
        titulo = "Canales de venta",
        subtitulo = "Qué parte de los boletos se vende por cada canal",
        accion = accion,
        onCerrar = onCerrar,
        alGuardar = {
            intento = true
            if (c.suma100) alcance.launch { if (accion.correr { api.guardarCanales(ev.id, c) }) alGuardado() }
        },
    ) {
        Texto("Repartos comunes", tam = 14.sp, color = piel.tintaSuave)
        FilaDeChips(envolver = true) {
            REPARTOS_DE_CANALES.forEach { (nombre, r) ->
                ChipFiltro(
                    nombre,
                    activo = c == r,
                    onClick = { web = r.web.toString(); taquilla = r.taquilla.toString(); socios = r.api.toString() },
                )
            }
        }
        for ((valor, alCambiar, etiqueta) in listOf(
            Triple(web, { t: String -> web = t }, "Web y app (%)"),
            Triple(taquilla, { t: String -> taquilla = t }, "Taquilla (%)"),
            Triple(socios, { t: String -> socios = t }, "Socios comerciales (%)"),
        )) {
            CampoBT(
                valor, { alCambiar(it.filter { ch -> ch.isDigit() }.take(3)) }, etiqueta,
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                relleno = false,
            )
        }
        Texto(
            "Suman ${c.total} %",
            peso = FontWeight.SemiBold,
            color = if (c.suma100) piel.exito else if (intento) piel.peligro else piel.tintaSuave,
        )
        error?.let { Texto(it, tam = 14.sp, color = piel.peligro) }
    }
}
