package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.OfferCard
import mx.boletera.mobile.ui.mapa.AsientoElegido
import mx.boletera.mobile.ui.mapa.MapaZonas
import mx.boletera.mobile.ui.mapa.nombreDeNegocio

/** Los lugares libres y accesibles de todas las secciones de la zona elegida, en orden de fila y número. */
internal fun lugaresAccesiblesDeZona(zonas: MapaZonas, oferta: OfferCard, estados: Map<String, EstadoAsiento>): List<AsientoElegido> =
    zonas.zonas
        .filter { it.ofertaId == oferta.id }
        .flatMap { z ->
            val a = z.seccion.asientos
            if (a == null) {
                emptyList()
            } else {
                val nombre = nombreDeNegocio(z)
                a.indicesAccesiblesLibres(estados).map { i ->
                    AsientoElegido(a.ids[i], oferta.id, nombre, a.filas[i], a.numeros[i], a.palcos[i], a.xs[i], a.ys[i])
                }
            }
        }
        .sortedWith(compareBy({ it.palco }, { it.fila }, { it.numero.toIntOrNull() ?: Int.MAX_VALUE }, { it.numero }))

/** Qué se sabe de los lugares accesibles de la zona: todavía se leen, no hay señal o ya hay lista (que puede venir vacía). */
internal enum class FaseAccesibles { CARGANDO, SIN_SENAL, LISTA }

/**
 * «Necesito un lugar accesible» (paridad con la web, 401d84d8): la lista de los lugares libres de la zona marcados como accesibles,
 * para elegirlos sin buscarlos en el plano. Solo se ofrece lo que está libre ahora; si la zona no tiene, se dice y se sugiere otra.
 * `elegidos` son los asientos que ya había en la selección: arrancan marcados.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun V4HojaLugaresAccesibles(
    zona: String,
    fase: FaseAccesibles,
    lugares: List<AsientoElegido>,
    elegidos: List<AsientoElegido>,
    tope: Int,
    onConfirmar: (List<AsientoElegido>) -> Unit,
    onCerrar: () -> Unit,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    var marcados by remember { mutableStateOf(elegidos.map { it.id }.toSet()) }
    V4HojaModal(onCerrar = onCerrar) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            V4Icono(V4Gl.Wheelchair, tinte.ev, tam = 26.dp)
            Text(
                "Lugares accesibles",
                color = c.tx,
                style = V4Letra.Section,
                modifier = Modifier.weight(1f).semantics { heading() },
            )
        }
        Text(
            if (zona.isBlank()) "Libres ahora, marcados como accesibles." else "$zona · libres ahora, marcados como accesibles.",
            color = c.tx3,
            style = V4Letra.Body,
            modifier = Modifier.padding(top = 4.dp),
        )
        Spacer(Modifier.height(14.dp))
        when {
            fase == FaseAccesibles.CARGANDO -> Text("Buscando lugares libres…", color = c.tx2, style = V4Letra.Body)
            fase == FaseAccesibles.SIN_SENAL -> Text(
                "No pudimos leer qué lugares están libres. Revisa tu conexión y vuelve a abrir esta lista.",
                color = c.bad,
                style = V4Letra.Body,
            )
            lugares.isEmpty() -> Text(
                "Esta zona no tiene lugares accesibles libres. Prueba con otra zona.",
                color = c.tx2,
                style = V4Letra.Body,
            )
            else -> {
                Text(
                    "Elige hasta $tope. Llevas ${marcados.size}.",
                    color = c.tx2,
                    style = V4Letra.Meta,
                    modifier = Modifier.padding(bottom = 8.dp),
                )
                FlowRow(
                    modifier = Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    lugares.forEach { l ->
                        val activo = l.id in marcados
                        val forma = RoundedCornerShape(50)
                        Box(
                            Modifier
                                .heightIn(min = 48.dp)
                                .clip(forma)
                                .background(if (activo) tinte.ev else c.bg2)
                                .then(if (activo) Modifier else Modifier.border(1.dp, c.line2, forma))
                                .clickable(role = Role.Checkbox, onClickLabel = if (activo) "Quitar ${l.descripcion}" else "Elegir ${l.descripcion}") {
                                    marcados = when {
                                        activo -> marcados - l.id
                                        marcados.size < tope -> marcados + l.id
                                        else -> marcados
                                    }
                                }
                                .padding(horizontal = 16.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                l.descripcion,
                                color = if (activo) c.card else c.tx,
                                style = V4Letra.LabelStrong,
                            )
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(16.dp))
        if (fase == FaseAccesibles.LISTA && lugares.isNotEmpty()) {
            V4Boton(
                texto = if (marcados.isEmpty()) "Elige un lugar" else if (marcados.size == 1) "Elegir este lugar" else "Elegir estos ${marcados.size} lugares",
                onClick = { onConfirmar(lugares.filter { it.id in marcados }) },
                habilitado = marcados.isNotEmpty(),
            )
            Spacer(Modifier.height(8.dp))
        }
        V4Boton("Cerrar", onClick = onCerrar, estilo = V4EstiloBoton.Secundario)
    }
}
