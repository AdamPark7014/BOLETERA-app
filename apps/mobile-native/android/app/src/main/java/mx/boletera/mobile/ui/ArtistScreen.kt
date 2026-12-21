package mx.boletera.mobile.ui

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.ArtistProfile
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.enlaceSeguro
import mx.boletera.mobile.data.fraseSegura
import mx.boletera.mobile.data.TipoSeguido
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.BotonSeguir
import mx.boletera.mobile.ui.comprador.ChipBT
import mx.boletera.mobile.ui.comprador.EsqueletoFilas
import mx.boletera.mobile.ui.comprador.FilaEvento
import mx.boletera.mobile.ui.comprador.MensajeEstado
import mx.boletera.mobile.ui.comprador.aCard
import mx.boletera.mobile.ui.comun.Esp
import okhttp3.OkHttpClient
import okhttp3.Request
import java.util.concurrent.TimeUnit


/** Un solo cliente para las fotos: sin librería de imágenes, pocas fotos y chicas. */
private val clienteImagenes: OkHttpClient by lazy {
    OkHttpClient.Builder()
        .connectTimeout(8, TimeUnit.SECONDS)
        .readTimeout(12, TimeUnit.SECONDS)
        .build()
}

/**
 * Descarga una foto y la baja de tamaño antes de decodificarla.
 * Devuelve null si falla; la pantalla se ve igual sin foto.
 */
private suspend fun descargarFoto(url: String, anchoMaximo: Int): Bitmap? = withContext(Dispatchers.IO) {
    runCatching {
        clienteImagenes.newCall(Request.Builder().url(url).get().build()).execute().use { res ->
            if (!res.isSuccessful) return@use null
            val bytes = res.body?.bytes() ?: return@use null
            val medidas = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, medidas)
            var muestreo = 1
            while (medidas.outWidth / (muestreo * 2) >= anchoMaximo) muestreo *= 2
            BitmapFactory.decodeByteArray(
                bytes, 0, bytes.size,
                BitmapFactory.Options().apply { inSampleSize = muestreo },
            )
        }
    }.getOrNull()
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ArtistScreen(
    artista: ArtistProfile?,
    cargando: Boolean,
    error: String?,
    onReintentar: () -> Unit,
    onVolver: () -> Unit,
    onAbrirEvento: (CatalogEvent) -> Unit,
) {
    val bt = LocalBt.current
    val ctx = LocalContext.current
    var sinApp by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(Marca.Fondo)) {
        BarraTitulo(titulo = artista?.name ?: "Artista", onVolver = onVolver)
        when {
            artista == null && cargando -> EsqueletoFilas(cuantas = 3, modifier = Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.M))
            artista == null -> Box(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.M)) {
                MensajeEstado(
                    titulo = "No pudimos cargar al artista",
                    detalle = fraseSegura(error, "cargar al artista") ?: "Revisa tu conexión e inténtalo de nuevo.",
                    boton = "Reintentar",
                    onBoton = onReintentar,
                )
            }
            else -> LazyColumn(
                Modifier.fillMaxSize(),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
                contentPadding = PaddingValues(start = Adaptable.Margen, end = Adaptable.Margen, top = Esp.S, bottom = Esp.XL),
            ) {
                item(key = "cabecera") {
                    Column(verticalArrangement = Arrangement.spacedBy(Esp.S + Esp.Mini)) {
                        artista.image?.let { enlaceSeguro(it) }?.let { url -> FotoArtista(url, artista.name) }
                        Text(
                            artista.name,
                            color = bt.text1,
                            style = BtLetra.Title.estilo,
                            modifier = Modifier.semantics { heading() },
                        )
                        artista.genre?.let { Text(it, style = BtLetra.Callout.estilo, color = bt.goldText) }
                        // Seguir al artista: te avisamos de sus fechas nuevas (`me/follows`). Sin el id del API no se puede.
                        BotonSeguir(TipoSeguido.ARTISTA, artista.id, artista.name)
                        artista.bio?.let { Text(it, style = BtLetra.Body.estilo, color = bt.text2) }
                    }
                }
                val enlaces = listOfNotNull(
                    enlaceSeguro(artista.website)?.let { "Sitio web" to it },
                    enlaceSeguro(artista.instagram)?.let { "Instagram" to it },
                    enlaceSeguro(artista.spotify)?.let { "Spotify" to it },
                )
                if (enlaces.isNotEmpty()) {
                    item(key = "enlaces") {
                        Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                                enlaces.forEach { (etiqueta, url) ->
                                    ChipBT(etiqueta, activo = false, onClick = { sinApp = !abrirEnlace(ctx, url) })
                                }
                            }
                            if (sinApp) {
                                Text("No encontramos una app para abrir ese enlace.", color = bt.warn, style = BtLetra.Caption.estilo)
                            }
                        }
                    }
                }
                item(key = "titulo-fechas") {
                    Text(
                        "Próximas fechas",
                        style = BtLetra.Headline.estilo,
                        color = bt.text1,
                        modifier = Modifier.padding(top = Esp.S).semantics { heading() },
                    )
                }
                if (artista.events.isEmpty()) {
                    item(key = "sin-fechas") {
                        MensajeEstado(
                            titulo = "Sin fechas por ahora",
                            detalle = if (artista.id != null) "Si lo sigues, te avisamos cuando anuncie una fecha." else "Cuando anuncie una fecha, aparecerá aquí.",
                        )
                    }
                } else {
                    items(artista.events, key = { it.id }) { e -> FilaEvento(e.aCard(), onClick = { onAbrirEvento(e) }) }
                    if (artista.truncated) {
                        item(key = "hay-mas") {
                            Text("Mostramos las primeras ${artista.events.size} fechas.", style = BtLetra.Caption.estilo, color = bt.text2)
                        }
                    }
                }
                if (error != null) {
                    item(key = "error") { Text(fraseSegura(error, "cargar todo").orEmpty(), color = bt.danger, style = BtLetra.Callout.estilo) }
                }
            }
        }
    }
}

@Composable
private fun FotoArtista(url: String, nombre: String) {
    val foto by produceState<Bitmap?>(initialValue = null, url) { value = descargarFoto(url, 1080) }
    val imagen = foto ?: return
    Image(
        bitmap = imagen.asImageBitmap(),
        contentDescription = "Foto de $nombre",
        contentScale = ContentScale.Crop,
        modifier = Modifier.fillMaxWidth().height(220.dp).clip(RoundedCornerShape(BtRadio.Md)),
    )
}
