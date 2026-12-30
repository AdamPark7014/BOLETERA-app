package mx.boletera.mobile.ui.visor3d

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.Perfil
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.TemaDePerfil
import mx.boletera.mobile.ui.comun.Apariencia
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Tipo
import org.json.JSONObject

/**
 * Pantalla de demostración del visor 3D (SOLO debug; el manifiesto de release no la trae).
 *
 * Abre el Teatro Degollado de demostración (`assets/visor3d-demo/demo-recinto.json`, 579 asientos) para probar en un
 * teléfono o emulador: giro, pellizco, toque de asiento, «Desde tu asiento», capas, respaldo al plano y los gestos dentro
 * de una página con scroll. Se lanza con:
 *
 *     adb shell am start -n mx.boletera.mobile.debug/mx.boletera.mobile.ui.visor3d.Visor3DDemoActivity
 *
 * No toca la ficha ni la compra: esas pantallas pegan el fragmento de `INTEGRAR.md`.
 */
class Visor3DDemoActivity : ComponentActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Apariencia.iniciar(this)
        enableEdgeToEdge()
        val datos = leerDemo()
        setContent {
            TemaDePerfil(Perfil.COMPRADOR) {
                PantallaDemo(datos)
            }
        }
    }

    private fun leerDemo(): DatosVisor3D {
        val texto = assets.open("visor3d-demo/demo-recinto.json").bufferedReader().use { it.readText() }
        val o = JSONObject(texto)
        val zonas = o.getJSONArray("zonasPrecio")
        return DatosVisor3D(
            seatMapJson = o.getJSONObject("seatMap").toString(),
            estadoAsientosJson = o.optJSONObject("interactive")?.optJSONObject("statusBySeat")?.toString(),
            zonasPrecio = (0 until zonas.length()).map { i ->
                val z = zonas.getJSONObject(i)
                ZonaPrecio3D(
                    id = z.getString("id"),
                    zona = z.getString("zona"),
                    nombre = z.optString("nombre").ifBlank { null },
                    precio = z.getDouble("precio"),
                    disponibles = if (z.has("disponibles")) z.getInt("disponibles") else null,
                )
            },
            moneda = o.optString("moneda", "MXN"),
        )
    }
}

@Composable
private fun PantallaDemo(datos: DatosVisor3D) {
    val bt = LocalBt.current
    val control = rememberControlVisor3D()
    var ultimo by remember { mutableStateOf("Toca un asiento…") }
    var viendoPlano by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxSize().background(bt.canvas).safeDrawingPadding()) {
        Text(
            "Visor 3D · demostración",
            style = Tipo.Subtitulo,
            color = bt.text1,
            modifier = Modifier.padding(horizontal = Esp.M, vertical = Esp.S),
        )
        if (viendoPlano) {
            Column(
                Modifier.weight(1f).fillMaxWidth().padding(Esp.M),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Aquí iría el plano 2D de la pantalla dueña.", style = Tipo.Secundario, color = bt.text2)
                BotonBT("Volver al 3D", { viendoPlano = false }, estilo = EstiloBoton.Secundario, anchoCompleto = false)
            }
        } else {
            Visor3D(
                datos = datos,
                control = control,
                alVerPlano = { viendoPlano = true },
                alEvento = { e ->
                    ultimo = when (e) {
                        is EventoVisor3D.AsientoTocado -> "Asiento ${e.etiqueta} (fila ${e.fila}) · ${e.zona} · ${e.precio?.let { "$${it.toInt()}" } ?: "sin precio"} · ${if (e.seleccionado) "elegido" else "quitado"}"
                        is EventoVisor3D.ZonaTocada -> "Pista ${e.nombre}"
                        is EventoVisor3D.Listo -> "Listo: ${e.asientos} asientos, ${e.zonas} zonas, calidad ${e.calidad.clave}, ${e.ms} ms"
                        is EventoVisor3D.PrimerCuadro -> "Primer cuadro con imagen a los ${e.ms} ms"
                        is EventoVisor3D.Calidad -> "Calidad: ${e.calidad.clave}${if (e.automatica) " (bajó sola)" else ""}"
                        is EventoVisor3D.Modo -> "Modo: ${e.modo.clave}"
                        is EventoVisor3D.Error -> "Error ${e.codigo}: ${e.mensaje}"
                        is EventoVisor3D.SinWebGL -> "Sin WebGL: ${e.motivo}"
                        is EventoVisor3D.Puente -> "Puente ${e.version}"
                    }
                },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            )
        }
        Row(Modifier.fillMaxWidth().padding(Esp.M)) {
            Text(ultimo, style = Tipo.Secundario, color = bt.text2)
        }
    }
}
