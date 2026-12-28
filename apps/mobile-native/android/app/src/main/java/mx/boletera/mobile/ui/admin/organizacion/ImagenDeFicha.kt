package mx.boletera.mobile.ui.admin.organizacion

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminOrganizacionApi
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.eventos.rememberSelectorDeFoto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph

/** La foto de un artista o el logo desde la galería: se reduce, se sube y su ruta queda en la ficha (falta guardar). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ImagenDeFicha(
    valor: String,
    uso: String,
    textoElegir: String,
    api: AdminOrganizacionApi,
    accion: AccionEnHoja,
    onCambio: (String) -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val elegir = rememberSelectorDeFoto(conTransparencia = uso == "logo", alEmpezar = {}) { foto ->
        alcance.launch {
            accion.correr {
                val lista = foto ?: throw ApiException(400, "No pudimos abrir esa imagen. Elige otra.")
                onCambio(api.subirImagen(uso, lista.imagen))
            }
        }
    }
    FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
        BotonBT(
            if (valor.isBlank()) textoElegir else "Cambiar imagen", elegir, estilo = EstiloBoton.Secundario,
            cargando = accion.trabajando, habilitado = !accion.trabajando, icono = Ph.Camera, anchoCompleto = false,
        )
        if (valor.isNotBlank()) {
            BotonBT("Quitar", { onCambio("") }, estilo = EstiloBoton.Texto, habilitado = !accion.trabajando, anchoCompleto = false)
        }
    }
}

/** Una imagen subida aquí se ve, no se lee: el campo del enlace solo sale para las que viven en otro sitio. */
internal fun esImagenSubida(valor: String): Boolean = valor.trim().startsWith("/media/")
