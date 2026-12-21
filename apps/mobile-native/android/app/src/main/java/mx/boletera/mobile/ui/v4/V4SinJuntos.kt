package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.AVISO_SIN_JUNTOS
import mx.boletera.mobile.data.CatalogEvent
import mx.boletera.mobile.data.SinJuntos

/**
 * «No hay lugares juntos. Estos son los más cercanos.» (paridad con la web, 401d84d8). «Mejor lugar» con varios boletos no manda a
 * pagar en silencio: los lugares quedan apartados mientras la persona decide. «Buscar otra zona» los suelta; «Continuar» sigue al
 * pago si el apartado todavía vale. Cerrar la hoja es lo mismo que buscar otra zona.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun V4SinJuntosHoja(
    event: CatalogEvent,
    sinJuntos: SinJuntos,
    onContinuar: () -> Unit,
    onOtraZona: () -> Unit,
) {
    val matiz = rememberMatizDelEvento(event.arte, event.image)
    V4Piel(matiz = matiz) {
        val c = LocalV4.current
        V4HojaModal(onCerrar = onOtraZona) {
            Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                V4Icono(V4Gl.WarningCircleFill, c.warn, tam = 26.dp)
                Text(
                    AVISO_SIN_JUNTOS,
                    color = c.tx,
                    style = V4Letra.Section,
                    modifier = Modifier.weight(1f).semantics { heading() },
                )
            }
            LugaresMasCercanos(sinJuntos)
            Spacer(Modifier.height(16.dp))
            V4Boton("Continuar", onClick = onContinuar)
            Spacer(Modifier.height(8.dp))
            V4Boton("Buscar otra zona", onClick = onOtraZona, estilo = V4EstiloBoton.Secundario)
        }
    }
}

/** Los lugares más cercanos, uno por pastilla («Platea · Fila C · Asiento 7»); se desplazan si son muchos o la letra es grande. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun androidx.compose.foundation.layout.ColumnScope.LugaresMasCercanos(sinJuntos: SinJuntos) {
    val c = LocalV4.current
    if (sinJuntos.lugares.isEmpty()) return
    Spacer(Modifier.height(14.dp))
    FlowRow(
        modifier = Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        sinJuntos.lugares.forEach { lugar ->
            Box(
                Modifier.clip(RoundedCornerShape(50)).background(c.bg2).padding(horizontal = 14.dp, vertical = 8.dp),
                contentAlignment = Alignment.Center,
            ) { Text(lugar, color = c.tx, style = V4Letra.LabelStrong) }
        }
    }
}
