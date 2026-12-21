package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio

/**
 * El arte del evento (póster 3:4 y portada): se ve cómo está hoy y se puede rehacer. El servidor arma el arte con el título,
 * la fecha y el recinto (o con el cartel o la foto que se suba); nunca dibuja la cara de un artista.
 * Un arte nuevo es otro archivo, así que la vista previa se actualiza sola al terminar.
 */
@Composable
internal fun HojaDePoster(
    api: AdminEventosApi,
    eventoId: String,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val evento = rememberCarga("poster-$eventoId", 0L, alSinSesion) { api.evento(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var leyendoFoto by remember { mutableStateOf(false) }
    var elegida by remember { mutableStateOf<FotoElegida?>(null) }
    var comoCartel by remember { mutableStateOf(true) }
    var avisos by remember { mutableStateOf(emptyList<String>()) }

    val ocupado = accion.trabajando || leyendoFoto
    val ev: EventoEditable? = (evento.estado as? EstadoCarga.Listo)?.dato

    fun rehacer(cartel: FotoElegida?, comoFoto: Boolean) {
        alcance.launch {
            avisos = emptyList()
            val bien = accion.correr("Listo: el arte nuevo ya está.") {
                val r = if (cartel == null) api.rehacerPoster(eventoId)
                else if (comoFoto) api.rehacerPoster(eventoId, foto = cartel.imagen)
                else api.rehacerPoster(eventoId, cartel = cartel.imagen)
                avisos = r.avisos
            }
            if (bien) {
                elegida = null
                evento.cargar()
                alCambiar()
            }
        }
    }

    val elegirFoto = rememberSelectorDeFoto(
        alEmpezar = { leyendoFoto = true; accion.limpiar() },
        alElegir = { foto ->
            leyendoFoto = false
            if (foto == null) avisos = listOf("No pude leer esa imagen. Prueba con otra (JPG, PNG o WebP).") else elegida = foto
        },
    )

    HojaDeGestion(titulo = "Arte del evento", subtitulo = ev?.titulo, onCerrar = onCerrar) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.M), verticalAlignment = Alignment.Top) {
            PosterDeEvento(url = ev?.imagen, titulo = ev?.titulo.orEmpty(), empieza = ev?.inicioIso, ancho = 120.dp, zona = ev?.zonaHoraria)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                Texto("Así se ve hoy", peso = FontWeight.SemiBold)
                Texto(
                    if (ev?.imagen.isNullOrBlank()) "Todavía no tiene arte: sin él, la gente ve solo la inicial del evento."
                    else "Este es el cartel que se ve en la tienda y en la lista de eventos.",
                    tam = 14.sp,
                    color = piel.tintaSuave,
                )
            }
        }

        val foto = elegida
        if (foto != null) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.M), verticalAlignment = Alignment.CenterVertically) {
                foto.miniatura?.let {
                    Image(it, contentDescription = "Tu imagen", contentScale = ContentScale.Crop, modifier = Modifier.size(72.dp).clip(RoundedCornerShape(Radio.Campo)))
                }
                Column(Modifier.weight(1f)) {
                    Texto("Imagen lista", peso = FontWeight.SemiBold)
                    Texto("Elige cómo usarla.", tam = 14.sp, color = piel.tintaSuave)
                }
                BotonBT("Quitar", { elegida = null }, estilo = EstiloBoton.Texto, anchoCompleto = false)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                ChipsDeUso(comoCartel) { comoCartel = it }
            }
            BotonBT(
                if (comoCartel) "Usar como cartel" else "Armar el arte con esta foto",
                { rehacer(foto, comoFoto = !comoCartel) },
                cargando = accion.trabajando,
                icono = Ph.Sparkle,
            )
        } else {
            BotonBT(
                if (ev?.imagen.isNullOrBlank()) "Armar el arte" else "Rehacer el arte",
                { rehacer(null, comoFoto = false) },
                cargando = accion.trabajando,
                habilitado = !leyendoFoto,
                icono = Ph.Sparkle,
            )
            Texto("Se arma con el título, la fecha y el recinto del evento.", tam = 14.sp, color = piel.tintaSuave)
            BotonBT(
                if (leyendoFoto) "Preparando la imagen…" else "Usar mi cartel o una foto",
                elegirFoto,
                estilo = EstiloBoton.Secundario,
                habilitado = !ocupado,
                icono = Ph.CloudArrowUp,
            )
        }
        avisos.forEach { AvisoAmbar(it) }
        MensajesDeAccion(accion)
    }
}

@Composable
private fun ChipsDeUso(comoCartel: Boolean, onCambio: (Boolean) -> Unit) {
    FilaDeChips(envolver = true) {
        ChipFiltro("Es el cartel (se usa tal cual)", activo = comoCartel, onClick = { onCambio(true) })
        ChipFiltro("Es una foto de fondo", activo = !comoCartel, onClick = { onCambio(false) })
    }
}
