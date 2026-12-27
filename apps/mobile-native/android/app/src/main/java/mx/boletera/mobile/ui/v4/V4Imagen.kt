package mx.boletera.mobile.ui.v4

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.SingletonImageLoader
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.SuccessResult
import coil3.request.allowHardware
import coil3.request.crossfade
import coil3.toBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ArteEvento
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.ui.comprador.urlImagen

/*
 * Imagen del evento: UN solo componente (nunca foto estirada, cara cortada ni texto quemado cortado). Con `artwork` del API pide
 * el recorte de su uso (icon, card, poster, phone…) y lo alinea con el punto focal de ESE recorte; sin `artwork` (eventos viejos o
 * todavía generándose) recorta la imagen de siempre con la cara arriba (`foco`), y si tampoco hay imagen o no baja, pinta un
 * cartel tipográfico con el color del evento.
 */

/** Dónde queda el punto de interés de la foto: 0 = centro; -1 = arriba del todo. Un retrato tiene la cara en el tercio de arriba. */
val V4FocoRetrato = BiasAlignment(0f, -0.62f)

@Composable
fun V4ImagenEvento(
    /** Imagen de siempre (`image`/`bannerImage`): el respaldo cuando el evento no trae `artwork`. */
    url: String?,
    titulo: String,
    modifier: Modifier = Modifier,
    /** `artwork` del API: si trae el recorte de este `uso`, manda sobre `url` y su punto focal sobre `foco`. */
    arte: ArteEvento? = null,
    uso: UsoArte = UsoArte.TARJETA,
    /** Con título, fecha y recinto ya compuestos en la imagen (solo si la pantalla no los escribe). */
    titulado: Boolean = false,
    anchoPx: Int = 900,
    foco: Alignment = V4FocoRetrato,
    /** Pinta el título en el cartel de respaldo (cuando no hay imagen). */
    tituloDeRespaldo: Boolean = true,
    /** Lo que se pinta sin imagen cuando no va el título (un ícono en un cartel chico). */
    respaldo: (@Composable () -> Unit)? = null,
) {
    val contexto = LocalContext.current
    val tinte = LocalV4Tinte.current
    val delArte = remember(arte, uso, titulado, anchoPx) { arte?.url(uso, anchoPx, BuildConfig.API_BASE_URL, titulado) }
    val archivo = remember(arte, uso, titulado) { arte?.archivo(uso, titulado) }
    val legado = remember(url, anchoPx) { urlImagen(url, BuildConfig.WEB_BASE_URL, anchoPx) }
    // Si el recorte nuevo no baja, se intenta con la imagen de siempre; si tampoco, el cartel tipográfico.
    var arteFallo by remember(delArte) { mutableStateOf(false) }
    var legadoFallo by remember(legado) { mutableStateOf(false) }
    val usandoArte = delArte != null && !arteFallo
    val final = if (usandoArte) delArte else legado
    val alineacion: Alignment = if (usandoArte && archivo != null) BiasAlignment(archivo.focalX * 2f - 1f, archivo.focalY * 2f - 1f) else foco
    Box(
        modifier.background(Brush.verticalGradient(listOf(lerp(tinte.evDeep, tinte.ev, 0.35f), tinte.evDeep))),
    ) {
        if (final != null && (usandoArte || !legadoFallo)) {
            AsyncImage(
                model = ImageRequest.Builder(contexto).data(final).crossfade(true).build(),
                contentDescription = null,
                contentScale = ContentScale.Crop,
                alignment = alineacion,
                modifier = Modifier.fillMaxSize(),
                onError = { if (usandoArte) arteFallo = true else legadoFallo = true },
            )
        } else if (tituloDeRespaldo) {
            CartelTipografico(titulo)
        } else if (respaldo != null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { respaldo() }
        }
    }
}

/** Matiz del tema de este evento: el `eventHue` del API si trae `artwork`; si no, el que se lee de la imagen de siempre. */
@Composable
fun rememberMatizDelEvento(arte: ArteEvento?, url: String?): Float? = rememberMatizDeArte(url, respaldo = arte?.matiz?.toFloat())

/**
 * El cartel de un evento sin imagen: filete champaña cerca del borde y el nombre en Archivo ancho, centrado. NUNCA parte una palabra
 * («Conci / erto»): mide el nombre y baja la letra hasta que la palabra más larga quepa y el nombre entero en 4 renglones; si ni a
 * la letra mínima cabe (una miniatura), pone solo las iniciales; si faltan renglones, «…» solo al final (reglas en `V4CartelLogica`).
 */
@Composable
private fun CartelTipografico(titulo: String) {
    val medidor = rememberTextMeasurer()
    val densidad = LocalDensity.current
    val color = Color.White.copy(alpha = 0.94f)
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val chico = minOf(maxWidth, maxHeight) < 72.dp
        val marco = if (chico) 4.dp else 10.dp
        val ladoInterior = if (chico) 3.dp else 14.dp
        val altoInterior = if (chico) 2.dp else 6.dp
        // Lo que de verdad le queda al texto (2 dp de más por el filete): se mide con estas cifras y se pinta con ellas.
        val anchoUtil = (maxWidth - marco * 2 - ladoInterior * 2 - 2.dp).coerceAtLeast(0.dp)
        val altoUtil = (maxHeight - marco * 2 - altoInterior * 2 - 2.dp).coerceAtLeast(0.dp)
        val anchoPx = with(densidad) { anchoUtil.toPx() }.toInt()
        val altoPx = with(densidad) { altoUtil.toPx() }
        val limpio = remember(titulo) { titulo.trim().replace(Regex("\\s+"), " ") }
        fun estilo(tamano: Float) = V4Letra.Section.copy(fontSize = tamano.sp, lineHeight = (tamano * 1.18f).sp)
        val plan = remember(limpio, anchoPx, altoPx, densidad.density, densidad.fontScale) {
            if (anchoPx < 24) {
                V4CartelLogica.Plan.Iniciales(V4CartelLogica.iniciales(limpio))
            } else {
                val limites = Constraints(maxWidth = anchoPx)
                V4CartelLogica.plan(limpio, altoPx) { tamano ->
                    val e = estilo(tamano)
                    val todo = medidor.measure(limpio, e, constraints = limites)
                    // Una palabra más ancha que el cuadro se parte en dos renglones: eso es justo lo que no se permite.
                    val partida = limpio.split(' ').any { medidor.measure(it, e, constraints = limites).lineCount > 1 }
                    V4CartelLogica.Medida(todo.lineCount, todo.size.height.toFloat(), partida)
                }
            }
        }
        Box(
            Modifier
                .fillMaxSize()
                .padding(marco)
                .border(1.dp, V4Oro.C500.copy(alpha = 0.45f), RoundedCornerShape(if (chico) 6.dp else 10.dp)),
            contentAlignment = Alignment.Center,
        ) {
            when (plan) {
                is V4CartelLogica.Plan.Nombre -> Text(
                    limpio,
                    color = color,
                    style = estilo(plan.tamano),
                    textAlign = TextAlign.Center,
                    maxLines = plan.maxRenglones,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.width(anchoUtil),
                )
                is V4CartelLogica.Plan.Iniciales -> if (plan.texto.isNotEmpty()) {
                    // Una o dos letras que llenan la mitad del lado menor: nunca más grandes que 24 dp ni más chicas que 10.
                    val lado = minOf(anchoUtil, altoUtil)
                    val tam = (lado.value * 0.5f).coerceIn(10f, 24f)
                    Text(
                        plan.texto,
                        color = color,
                        style = V4Letra.Section.copy(
                            fontSize = with(densidad) { tam.dp.toSp() },
                            lineHeight = with(densidad) { (tam * 1.2f).dp.toSp() },
                        ),
                        textAlign = TextAlign.Center,
                        maxLines = 1,
                        softWrap = false,
                    )
                }
            }
        }
    }
}

/**
 * Matiz del arte del evento (el `--ev-h` de la maqueta): el matiz dominante de los píxeles que no son piel, blanco ni negro.
 * Cuenta píxeles parejo (no pesa por saturación: una chamarra roja chica no le gana al fondo azul acero de un retrato). Si el
 * arte es casi gris devuelve null y la pantalla usa el champaña de la marca (38). Función pura: se prueba en la JVM.
 */
object V4Matiz {
    /** Con menos de esta fracción de píxeles con color, el arte se considera gris. */
    private const val MINIMO_CON_COLOR = 0.05f

    fun dominante(pixeles: IntArray): Float? {
        if (pixeles.isEmpty()) return null
        val cubetas = IntArray(36)
        var conColor = 0
        for (p in pixeles) {
            val r = ((p shr 16) and 0xFF) / 255f
            val g = ((p shr 8) and 0xFF) / 255f
            val b = (p and 0xFF) / 255f
            val maximo = maxOf(r, g, b)
            val minimo = minOf(r, g, b)
            val l = (maximo + minimo) / 2f
            val d = maximo - minimo
            if (d <= 0f) continue
            val s = d / (1f - kotlin.math.abs(2f * l - 1f)).coerceAtLeast(0.0001f)
            if (l < 0.10f || l > 0.93f || s < 0.14f) continue
            val sector = when (maximo) {
                r -> ((g - b) / d) % 6f
                g -> (b - r) / d + 2f
                else -> (r - g) / d + 4f
            }
            var h = sector * 60f
            if (h < 0f) h += 360f
            // Piel: naranja desaturado y de luz media.
            if (h in 5f..45f && s in 0.15f..0.80f && l in 0.25f..0.88f) continue
            cubetas[(h / 10f).toInt().coerceIn(0, 35)]++
            conColor++
        }
        if (conColor < pixeles.size * MINIMO_CON_COLOR) return null
        var mejor = 0
        for (i in 1 until 36) if (cubetas[i] > cubetas[mejor]) mejor = i
        // Promedio con las dos cubetas vecinas (girando la que cae al otro lado del 0°), para no quedarse en el borde de una de 10°.
        val antes = (mejor + 35) % 36
        val despues = (mejor + 1) % 36
        val peso = cubetas[antes] + cubetas[mejor] + cubetas[despues]
        val centro = mejor * 10f + 5f
        val suma = cubetas[antes] * unirAngulo(antes * 10f + 5f, centro) + cubetas[mejor] * centro +
            cubetas[despues] * unirAngulo(despues * 10f + 5f, centro)
        return (((suma / peso) % 360f) + 360f) % 360f
    }

    /** El ángulo `a` expresado cerca de `referencia` (suma o resta una vuelta si hace falta). */
    private fun unirAngulo(a: Float, referencia: Float): Float = when {
        a - referencia > 180f -> a - 360f
        referencia - a > 180f -> a + 360f
        else -> a
    }
}

/**
 * El matiz del arte de este evento, leído de la propia imagen (48 × 48 px, una sola vez por URL; Coil la deja en caché). Mientras
 * llega, o si el arte es gris, devuelve `respaldo`. Cuando el API mande `eventHue`, se pasa como `respaldo` y manda sobre la lectura.
 */
@Composable
fun rememberMatizDeArte(url: String?, respaldo: Float? = null): Float? {
    val contexto = LocalContext.current
    val final = remember(url) { urlImagen(url, BuildConfig.WEB_BASE_URL, 160) }
    var matiz by remember(final, respaldo) { mutableStateOf(respaldo) }
    LaunchedEffect(final, respaldo) {
        if (final == null || respaldo != null) return@LaunchedEffect
        val leido = withContext(Dispatchers.Default) { runCatching { leerMatiz(contexto, final) }.getOrNull() }
        if (leido != null) matiz = leido
    }
    return matiz
}

private suspend fun leerMatiz(contexto: Context, url: String): Float? {
    val peticion = ImageRequest.Builder(contexto).data(url).size(48, 48).allowHardware(false).build()
    val resultado = SingletonImageLoader.get(contexto).execute(peticion)
    val imagen = (resultado as? SuccessResult)?.image ?: return null
    val mapa = imagen.toBitmap()
    val ancho = mapa.width
    val alto = mapa.height
    if (ancho <= 0 || alto <= 0) return null
    val pixeles = IntArray(ancho * alto)
    mapa.getPixels(pixeles, 0, ancho, 0, 0, ancho, alto)
    return V4Matiz.dominante(pixeles)
}
