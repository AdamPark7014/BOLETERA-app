package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.TipoVendido
import mx.boletera.mobile.data.VentasPorTipo
import mx.boletera.mobile.data.avanceDeTipo
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.BarraAvance
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.TituloSeccion
import mx.boletera.mobile.ui.comun.Esp

/**
 * «Por tipo de comprador» en Ventas: adulto, niño, INAPAM… con su barra, sus boletos y lo que dejó, y el detalle por
 * zona al tocar un renglón. La cuenta la hace el API (`promoter/events/:id/buyer-types`); aquí solo se pinta.
 *
 * Cuándo se ve (la misma regla de la web): con dos tipos o más y con ventas. Con un solo tipo, o sin ventas, no
 * hay nada que comparar y la sección no aparece. Mientras carga no se reserva espacio (es un dato de apoyo y no
 * debe mover lo demás); si falla, dice qué pasó con «Reintentar», salvo que la cuenta no tenga permiso.
 */
@Composable
internal fun SeccionTiposDeComprador(tipos: Carga<VentasPorTipo>, eventoId: String) {
    val scope = rememberCoroutineScope()
    when (val e = tipos.estado) {
        EstadoCarga.Cargando -> Unit
        is EstadoCarga.Fallo -> if (e.error !is ErrorEquipo.SinPermiso) {
            TituloSeccion(TITULO_TIPOS)
            Carta { EstadoError(e.error, { scope.launch { tipos.cargar(conIndicador = true) } }) }
        }
        is EstadoCarga.Listo -> if (e.dato.seMuestra) {
            TituloSeccion(TITULO_TIPOS)
            Carta { ListaDeTipos(e.dato, eventoId) }
        }
    }
}

private const val TITULO_TIPOS = "Por tipo de comprador"

@Composable
private fun ListaDeTipos(datos: VentasPorTipo, eventoId: String) {
    // Un renglón abierto a la vez: cambiar de evento lo cierra.
    var abierto by rememberSaveable(eventoId) { mutableStateOf<String?>(null) }
    datos.tipos.forEachIndexed { i, t ->
        if (i > 0) Divisor()
        FilaDeTipo(
            t = t,
            abierta = abierto == t.tipo,
            alTocar = { abierto = if (abierto == t.tipo) null else t.tipo },
        )
    }
}

@Composable
private fun FilaDeTipo(t: TipoVendido, abierta: Boolean, alTocar: () -> Unit) {
    val piel = LocalPiel.current
    val conDetalle = t.zonas.isNotEmpty()
    Column(
        Modifier
            .fillMaxWidth()
            .then(
                if (conDetalle) {
                    Modifier
                        .clickable(role = Role.Button, onClick = alTocar)
                        .semantics(mergeDescendants = true) { stateDescription = if (abierta) "Abierto" else "Cerrado" }
                } else {
                    Modifier
                },
            )
            .padding(vertical = Esp.S + 4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Texto(t.tipo, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.SemiBold, maxLineas = 2)
            Texto(
                FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(t.porcentaje)),
                peso = FontWeight.Bold,
                tabular = true,
                maxLineas = 1,
            )
            if (conDetalle) {
                Icon(
                    if (abierta) Icons.Filled.KeyboardArrowUp else Icons.Filled.KeyboardArrowDown,
                    contentDescription = null,
                    tint = piel.tintaSuave,
                    modifier = Modifier.padding(start = Esp.Mini).size(24.dp),
                )
            }
        }
        Spacer(Modifier.height(Esp.S))
        BarraAvance(avanceDeTipo(t.porcentaje), VerdePromotor)
        Spacer(Modifier.height(Esp.Mini))
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Texto(FormatoEquipo.boletos(t.boletos), Modifier.weight(1f).padding(end = Esp.S), color = piel.tintaSuave, tam = 14.sp, tabular = true)
            Texto(
                if (t.boletos > 0 && t.ingreso <= 0.0) "Sin cobro" else FormatoEquipo.pesos(t.ingreso),
                color = piel.tintaSuave,
                tam = 14.sp,
                tabular = true,
                maxLineas = 1,
            )
        }
        if (abierta) {
            Spacer(Modifier.height(Esp.S))
            t.zonas.forEach { z ->
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 40.dp).padding(start = Esp.M),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Texto(z.zona, Modifier.weight(1f).padding(end = Esp.S), color = piel.tintaSuave, tam = 14.sp)
                    Texto(FormatoEquipo.entero(z.boletos), tam = 14.sp, tabular = true, maxLineas = 1)
                    Spacer(Modifier.width(Esp.M))
                    Texto(
                        FormatoEquipo.pesos(z.ingreso),
                        tam = 14.sp,
                        tabular = true,
                        maxLineas = 1,
                        color = piel.tintaSuave,
                        modifier = Modifier.widthIn(min = 72.dp),
                        alineacion = androidx.compose.ui.text.style.TextAlign.End,
                    )
                }
            }
        }
    }
}
