package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.data.porVender
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.TituloSeccion
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4CifraQueCabe
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4RenglonDeDato
import mx.boletera.mobile.ui.v4.V4Tarjeta

private const val ZONAS_POR_VENDER = 5

/** «Lo que queda por vender»: el dinero pendiente a precio de lista y las zonas que más tienen, arriba. Agotado = no sale. */
@Composable
internal fun SeccionPorVender(zonas: List<ZonaResumen>, eventoId: String) {
    val p = remember(zonas) { porVender(zonas) }
    if (p.disponibles <= 0) return
    val c = LocalV4.current
    var todas by rememberSaveable(eventoId) { mutableStateOf(false) }
    TituloSeccion("Lo que queda por vender")
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(16.dp)) {
        V4CifraQueCabe(FormatoEquipo.pesos(p.importe, 0), c.tx, estilo = V4Letra.FigL)
        Text(p.detalle, color = c.tx2, style = V4Letra.Body)
        (if (todas) p.zonas else p.zonas.take(ZONAS_POR_VENDER)).forEach { z ->
            Divisor(Modifier.padding(vertical = 12.dp))
            Column(Modifier.semantics(mergeDescendants = true) {}, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                V4RenglonDeDato(z.zona, if (z.disponibles > 0) FormatoEquipo.pesos(z.importe, 0) else "Agotada", fuerte = true)
                Text(
                    "${if (z.disponibles == 1) "Queda" else "Quedan"} ${FormatoEquipo.boletos(z.disponibles)} · ${FormatoEquipo.pctSuave(z.vendidos, z.aforo)} vendido",
                    color = c.tx2,
                    style = V4Letra.Meta,
                )
            }
        }
        if (p.zonas.size > ZONAS_POR_VENDER) {
            Row(Modifier.padding(top = 12.dp)) {
                BotonBT(
                    if (todas) "Ver menos zonas" else "Ver las ${p.zonas.size} zonas",
                    { todas = !todas },
                    estilo = EstiloBoton.Secundario,
                    icono = if (todas) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                )
            }
        }
    }
}
