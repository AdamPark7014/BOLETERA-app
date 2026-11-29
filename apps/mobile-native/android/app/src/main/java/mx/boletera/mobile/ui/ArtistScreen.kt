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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.ArtistProfile
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.enlaceSeguro
import okhttp3.OkHttpClient
import okhttp3.Request
import java.text.NumberFormat
import java.util.Locale
import java.util.concurrent.TimeUnit

private val mxn = NumberFormat.getCurrencyInstance(Locale("es", "MX"))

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

@Composable
fun ArtistScreen(
    artista: ArtistProfile?,
    cargando: Boolean,
    error: String?,
    onReintentar: () -> Unit,
    onVolver: () -> Unit,
    onAbrirEvento: (CatalogEvent) -> Unit,
) {
    val ctx = LocalContext.current
    var sinApp by remember { mutableStateOf(false) }

    Column(Modifier.fillMaxSize().background(Marca.Fondo).padding(horizontal = 20.dp)) {
        TextButton(onClick = onVolver, modifier = Modifier.heightIn(min = 48.dp)) {
            Text("‹ Volver", color = Marca.TintaSuave)
        }
        when {
            artista == null && cargando -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Marca.Dorado)
            }
            artista == null -> Column {
                Text(error ?: "No pudimos cargar al artista.", color = Marca.Peligro, fontSize = 14.sp)
                TextButton(onClick = onReintentar, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("Reintentar", color = Marca.Dorado)
                }
            }
            else -> LazyColumn(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = PaddingValues(bottom = 88.dp),
            ) {
                item(key = "cabecera") {
                    Column {
                        artista.image?.let { enlaceSeguro(it) }?.let { url ->
                            FotoArtista(url, artista.name)
                            Spacer(Modifier.height(12.dp))
                        }
                        Text(artista.name, fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Marca.Tinta)
                        artista.genre?.let { Text(it, fontSize = 14.sp, color = Marca.DoradoSuave) }
                        artista.bio?.let {
                            Spacer(Modifier.height(10.dp))
                            Text(it, fontSize = 14.sp, color = Marca.Tinta)
                        }
                    }
                }
                val enlaces = listOfNotNull(
                    enlaceSeguro(artista.website)?.let { "Sitio web" to it },
                    enlaceSeguro(artista.instagram)?.let { "Instagram" to it },
                    enlaceSeguro(artista.spotify)?.let { "Spotify" to it },
                )
                if (enlaces.isNotEmpty()) {
                    item(key = "enlaces") {
                        Column {
                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                enlaces.forEach { (etiqueta, url) ->
                                    TextButton(
                                        onClick = { sinApp = !abrirEnlace(ctx, url) },
                                        modifier = Modifier.heightIn(min = 48.dp),
                                    ) { Text(etiqueta, color = Marca.Dorado) }
                                }
                            }
                            if (sinApp) {
                                Text(
                                    "No encontramos una app para abrir ese enlace.",
                                    color = Marca.Aviso,
                                    fontSize = 12.sp,
                                )
                            }
                        }
                    }
                }
                item(key = "titulo-fechas") {
                    Text(
                        "Próximas fechas",
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 18.sp,
                        color = Marca.Tinta,
                        modifier = Modifier.padding(top = 8.dp),
                    )
                }
                if (artista.events.isEmpty()) {
                    item(key = "sin-fechas") {
                        Surface(shape = RoundedCornerShape(14.dp), color = Marca.Carbon, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp)) {
                                Text("Sin fechas por ahora", fontWeight = FontWeight.SemiBold, color = Marca.Tinta)
                                Text(
                                    "Cuando anuncie una fecha, aparecerá aquí.",
                                    fontSize = 13.sp,
                                    color = Marca.TintaSuave,
                                )
                            }
                        }
                    }
                } else {
                    items(artista.events, key = { it.id }) { e ->
                        Surface(
                            shape = RoundedCornerShape(16.dp),
                            color = Marca.Carbon,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { onAbrirEvento(e) },
                        ) {
                            Column(Modifier.padding(16.dp)) {
                                Text(e.title, fontWeight = FontWeight.Bold, fontSize = 17.sp, color = Marca.Tinta)
                                listOfNotNull(e.venueName, e.city).joinToString(" · ").takeIf { it.isNotBlank() }?.let {
                                    Text(it, fontSize = 13.sp, color = Marca.TintaSuave)
                                }
                                e.startsAt?.let {
                                    Text(it.take(16).replace('T', ' '), fontSize = 12.sp, color = Marca.TintaSuave)
                                }
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    if (e.minPriceAllIn > 0) "Desde ${mxn.format(e.minPriceAllIn)}" else "Ver zonas",
                                    color = Marca.Dorado,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 14.sp,
                                )
                            }
                        }
                    }
                    if (artista.truncated) {
                        item(key = "hay-mas") {
                            Text(
                                "Mostramos las primeras ${artista.events.size} fechas.",
                                fontSize = 12.sp,
                                color = Marca.TintaSuave,
                            )
                        }
                    }
                }
                if (error != null) {
                    item(key = "error") { Text(error, color = Marca.Peligro, fontSize = 13.sp) }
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
        modifier = Modifier.fillMaxWidth().height(220.dp).clip(RoundedCornerShape(16.dp)),
    )
}
