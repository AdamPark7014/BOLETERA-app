package mx.boletera.mobile.ui

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.CiudadPuntos
import mx.boletera.mobile.data.mapsUrl

/** Abre un enlace (mapa, WhatsApp, teléfono) sin tronar si no hay app que lo reciba. */
fun abrirEnlace(context: Context, url: String): Boolean = try {
    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
} catch (_: ActivityNotFoundException) {
    false
}

/** Hoja de compartir del sistema con el texto y el enlace del evento. */
fun compartirTexto(context: Context, titulo: String, texto: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_SUBJECT, titulo)
        putExtra(Intent.EXTRA_TEXT, texto)
    }
    context.startActivity(Intent.createChooser(send, "Compartir").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

@Composable
fun PointsOfSaleScreen(
    ciudades: List<CiudadPuntos>,
    cargando: Boolean,
    error: String?,
    onReintentar: () -> Unit,
    onVolver: () -> Unit,
) {
    val ctx = LocalContext.current
    Column(Modifier.fillMaxSize().background(Marca.Fondo).padding(horizontal = 20.dp)) {
        TextButton(onClick = onVolver) { Text("‹ Volver", color = Marca.TintaSuave) }
        Text("Puntos de venta", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = Marca.Tinta)
        Text(
            "Taquillas donde puedes comprar en persona, en efectivo o con tarjeta.",
            color = Marca.TintaSuave,
            fontSize = 14.sp,
        )
        Spacer(Modifier.height(12.dp))
        when {
            cargando -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = Marca.Dorado)
            }
            error != null -> Column {
                Text(error, color = Marca.Peligro, fontSize = 14.sp)
                TextButton(onClick = onReintentar) { Text("Reintentar", color = Marca.Dorado) }
            }
            ciudades.isEmpty() -> Text(
                "Por ahora la venta es solo en línea. Cuando un recinto abra su taquilla, aparecerá aquí con su horario.",
                color = Marca.TintaSuave,
                fontSize = 14.sp,
            )
            else -> LazyColumn(
                verticalArrangement = Arrangement.spacedBy(12.dp),
                contentPadding = PaddingValues(bottom = 88.dp),
            ) {
                ciudades.forEach { grupo ->
                    item(key = "c-${grupo.ciudad}") {
                        Text(
                            grupo.ciudad,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 18.sp,
                            color = Marca.Tinta,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                    items(grupo.puntos, key = { "p-${it.slug}" }) { p ->
                        Surface(shape = RoundedCornerShape(16.dp), color = Marca.Carbon, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp)) {
                                Text(p.nombre, fontWeight = FontWeight.Bold, fontSize = 16.sp, color = Marca.Tinta)
                                if (p.direccion.isNotBlank()) Text(p.direccion, fontSize = 13.sp, color = Marca.TintaSuave)
                                Spacer(Modifier.height(8.dp))
                                Text("TAQUILLA", fontSize = 11.sp, color = Marca.TintaSuave, letterSpacing = 1.sp)
                                Text(p.horario, fontSize = 14.sp, color = Marca.Tinta)
                                if (p.siguientes.isNotEmpty()) {
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        (if (p.proximos == 1) "Próximo: " else "${p.proximos} eventos próximos: ") +
                                            p.siguientes.joinToString(" · "),
                                        fontSize = 13.sp,
                                        color = Marca.TintaSuave,
                                    )
                                }
                                Row {
                                    TextButton(onClick = {
                                        abrirEnlace(ctx, mapsUrl(p.direccion, p.nombre, p.ciudad))
                                    }) { Text("Cómo llegar", color = Marca.Dorado) }
                                    p.telefono?.let { tel ->
                                        TextButton(onClick = {
                                            abrirEnlace(ctx, "tel:${tel.filter { it.isDigit() || it == '+' }}")
                                        }) { Text("Llamar", color = Marca.Dorado) }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
