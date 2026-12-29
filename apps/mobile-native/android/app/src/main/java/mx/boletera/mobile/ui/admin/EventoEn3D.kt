package mx.boletera.mobile.ui.admin

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.BuyerApi
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BotonIcono
import mx.boletera.mobile.ui.v4.V4Estado
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Renglones
import mx.boletera.mobile.ui.v4.V4Tema
import mx.boletera.mobile.ui.visor3d.DatosVisor3D
import mx.boletera.mobile.ui.visor3d.Visor3D
import mx.boletera.mobile.ui.visor3d.calidadDelTelefono

private sealed interface FaseDelMapa {
    data object Cargando : FaseDelMapa
    data object SinMapa : FaseDelMapa
    data object Fallo : FaseDelMapa
    data class Listo(val datos: DatosVisor3D) : FaseDelMapa
}

/**
 * El mapa en 3D de un evento, a pantalla completa, desde su Resumen en el Admin. Es el mismo visor del comprador, con los asientos ya
 * vendidos si el servidor los da (sin ellos el 3D abre igual). Aquí solo se recorre la sala: no vende ni aparta.
 */
@Composable
internal fun EventoEn3D(api: ApiClient, eventoId: String, titulo: String, lugar: String, onCerrar: () -> Unit) {
    val contexto = LocalContext.current
    var intento by remember { mutableIntStateOf(0) }
    var fase by remember(eventoId) { mutableStateOf<FaseDelMapa>(FaseDelMapa.Cargando) }
    LaunchedEffect(eventoId, intento) {
        fase = FaseDelMapa.Cargando
        fase = try {
            coroutineScope {
                val estados = async { BuyerApi(api, SessionStore(contexto)).estadosParaVisor3D(eventoId) }
                val mapa = api.get("inventory/${java.net.URLEncoder.encode(eventoId, "UTF-8")}/map", auth = false)
                if (mapa.isBlank()) FaseDelMapa.SinMapa
                else FaseDelMapa.Listo(
                    DatosVisor3D(
                        seatMapJson = mapa, calidad = calidadDelTelefono(contexto), interactiveJson = estados.await(), tituloEnPantalla = titulo,
                    ),
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: ApiException) {
            if (e.code == 404) FaseDelMapa.SinMapa else FaseDelMapa.Fallo
        } catch (e: Exception) {
            FaseDelMapa.Fallo
        }
    }
    BackHandler(onBack = onCerrar)
    V4Tema(columna = false) {
        val c = LocalV4.current
        // El `pointerInput` vacío evita que los toques se cuelen a la ficha que queda debajo.
        Column(Modifier.fillMaxSize().background(c.bg).pointerInput(Unit) {}.statusBarsPadding().navigationBarsPadding()) {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver al evento", onCerrar, tam = 48.dp)
                Column(Modifier.weight(1f)) {
                    Text(
                        titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.semantics { heading() },
                    )
                    if (lugar.isNotBlank()) V4Renglones(lugar, color = c.tx2, style = V4Letra.Meta)
                }
            }
            Box(Modifier.fillMaxWidth().weight(1f), contentAlignment = Alignment.Center) {
                when (val f = fase) {
                    FaseDelMapa.Cargando -> CircularProgressIndicator(color = c.tx)
                    FaseDelMapa.SinMapa -> V4Estado(
                        V4Gl.MapTrifoldFill, "Este evento no tiene mapa en 3D", "Se vende por zona y cantidad, o el mapa todavía no se publica.",
                    )
                    FaseDelMapa.Fallo -> V4Estado(
                        V4Gl.CubeFill, "No pudimos abrir el 3D", "Revisa tu conexión e inténtalo de nuevo.", boton = "Reintentar", onBoton = { intento++ },
                    )
                    is FaseDelMapa.Listo -> Visor3D(datos = f.datos, modifier = Modifier.fillMaxSize())
                }
            }
        }
    }
}
