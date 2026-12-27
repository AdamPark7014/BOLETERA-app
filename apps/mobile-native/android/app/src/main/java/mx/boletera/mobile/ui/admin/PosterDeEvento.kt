package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.compose.AsyncImagePainter
import coil3.request.ImageRequest
import coil3.request.crossfade
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comprador.urlImagen
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.v4.V4IconoModulo
import kotlin.math.roundToInt

/** El póster de un evento es vertical: 3 de ancho por 4 de alto (el formato del arte que sube la organización). */
internal const val RELACION_DEL_POSTER = 3f / 4f

/** Cuánto de ancho pide la imagen: dos veces lo que se pinta (pantallas de alta densidad), sin pasarse de lo útil. */
internal fun anchoPedidoDelPoster(anchoPx: Float): Int = (anchoPx * 2f).roundToInt().coerceIn(240, 720)

/** La etiqueta de fecha del póster: «13 DIC», en hora de México o en la zona del recinto (`zona`); null si el evento no tiene fecha. */
internal fun etiquetaDeFechaDelPoster(empieza: String?, zona: String? = null): String? =
    FormatoEquipo.diaYMes(empieza, zona)?.let { (dia, mes) -> "$dia $mes" }

/**
 * El póster del evento en miniatura (3:4) con su fecha como etiqueta abajo. La imagen se carga con la caché de Coil
 * (memoria y disco), con un fundido corto; mientras llega va el boleto de la marca y, si no hay arte o no llega, la inicial
 * del evento sobre el color del módulo: nunca un hueco ni un ícono roto. La fecha se queda siempre, con o sin imagen.
 *
 * El póster es decorativo para TalkBack: el título y la fecha ya los lee la tarjeta que lo contiene.
 */
@Composable
internal fun PosterDeEvento(
    url: String?,
    titulo: String,
    empieza: String?,
    modifier: Modifier = Modifier,
    ancho: Dp = 72.dp,
    color: Color = MoradoEventos,
    /** false en las miniaturas muy chicas, donde la fecha ya va escrita al lado y la etiqueta no cabría. */
    conFecha: Boolean = true,
    /** Zona del recinto (`timezone` del evento): el día de la etiqueta es el de allá. Null = México, como siempre. */
    zona: String? = null,
) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val densidad = LocalDensity.current
    val anchoPx = remember(ancho, densidad) { anchoPedidoDelPoster(with(densidad) { ancho.toPx() }) }
    val final = remember(url, anchoPx) { urlImagen(url, BuildConfig.WEB_BASE_URL, anchoPx) }
    val etiqueta = remember(empieza, zona) { etiquetaDeFechaDelPoster(empieza, zona) }
    val forma = RoundedCornerShape(if (ancho < 56.dp) 10.dp else Radio.Campo)
    var estado by remember(final) { mutableStateOf<AsyncImagePainter.State?>(null) }
    val tinta = colorDeTextoSobreTinte(color, piel.oscura)

    Box(
        modifier
            .width(ancho)
            .aspectRatio(RELACION_DEL_POSTER)
            .clip(forma)
            .background(Brush.verticalGradient(listOf(color.copy(alpha = 0.26f), color.copy(alpha = 0.10f))))
            .border(1.dp, piel.borde, forma)
            .clearAndSetSemantics { },
        contentAlignment = Alignment.Center,
    ) {
        if (estado !is AsyncImagePainter.State.Success) {
            if (final != null && estado !is AsyncImagePainter.State.Error) {
                Icon(Icons.Outlined.ConfirmationNumber, contentDescription = null, tint = tinta.copy(alpha = 0.55f), modifier = Modifier.size(ancho / 2.4f))
            } else {
                V4IconoModulo("eventos", tam = ancho * 0.56f)
            }
        }
        if (final != null) {
            AsyncImage(
                model = remember(final) { ImageRequest.Builder(contexto).data(final).crossfade(180).build() },
                contentDescription = null,
                contentScale = ContentScale.Crop,
                onState = { estado = it },
                modifier = Modifier.fillMaxSize(),
            )
        }
        if (conFecha && etiqueta != null) {
            // Un velo negro abajo: el texto blanco se lee sobre cualquier arte y en los dos temas (el póster no se tiñe).
            Box(
                Modifier
                    .align(Alignment.BottomCenter)
                    .fillMaxWidth()
                    .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.82f))))
                    .padding(start = 4.dp, end = 4.dp, top = 14.dp, bottom = 5.dp),
                contentAlignment = Alignment.Center,
            ) {
                TextoQueSeEncoge(
                    etiqueta,
                    TextStyle(fontFamily = Fuentes.Texto, fontWeight = FontWeight.Bold, fontSize = 14.sp, fontFeatureSettings = "tnum"),
                    Color.White,
                )
            }
        }
    }
}
