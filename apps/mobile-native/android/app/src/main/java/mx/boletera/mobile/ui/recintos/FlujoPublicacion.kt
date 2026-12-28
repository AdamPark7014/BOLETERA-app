package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.data.Aparato
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.EstadoMapa
import mx.boletera.mobile.data.FlujoMapa
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.PasoFlujo
import mx.boletera.mobile.data.ReglasFlujo
import mx.boletera.mobile.data.VersionMapa
import mx.boletera.mobile.data.fechaDeVersion
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.v4Desplazable

private val ORDEN = listOf(EstadoMapa.BORRADOR, EstadoMapa.REVISION, EstadoMapa.PUBLICADO, EstadoMapa.ARCHIVO)

/**
 * Borrador → Revisión → Publicado → Archivo. Un solo botón principal con el paso que sigue; lo que no se puede deshacer
 * (publicar, archivar, restaurar) pide confirmar con el botón en rojo. Antes de dar un paso se guarda el borrador.
 */
@Composable
internal fun FlujoPublicacion(vm: EditorVM, onAtras: () -> Unit, onSesionVencida: () -> Unit) {
    val c = LocalV4.current
    val f = vm.flujo
    LaunchedEffect(Unit) { if (vm.flujo == null && vm.flujoFalla == null) vm.recargarFlujo() }

    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        BarraRec("Publicación", subtitulo = f?.let { ReglasFlujo.resumen(it) } ?: vm.nombre, onAtras = onAtras)
        if (f == null) {
            val falla = vm.flujoFalla
            if (falla != null) ErrorRec(falla, alReintentar = vm::recargarFlujo, alSalirDeSesion = onSesionVencida)
            else CargandoRec("Revisando el estado del mapa…", modifier = Modifier.padding(top = 32.dp))
            return@Column
        }
        val pasos = ReglasFlujo.pasos(f)
        val ocupado = vm.ocupado != null
        Column(
            Modifier.weight(1f).fillMaxWidth().v4Desplazable().padding(horizontal = V4Dim.Pad),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            LineaDeEstados(f.estado)
            TarjetaEstado(f)
            if (vm.historial.sinGuardar && pasos.isNotEmpty()) {
                AvisoLinea("Tienes cambios sin guardar en este ${Aparato.nombre}. Se guardan antes de dar el paso.", icono = Ph.Info)
            }
            vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
            vm.pensando?.let { PensandoRec(it.texto, it.desdeMs) }
            Versiones(f, habilitado = !ocupado, onRestaurar = { vm.pendiente = Pendiente.Restaurar(it) })
        }
        if (pasos.isNotEmpty()) {
            Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                pasos.forEachIndexed { i, paso ->
                    BotonRec(
                        if (ocupado && i == 0) "Un momento…" else ReglasFlujo.textoDelBoton(paso), { vm.pendiente = Pendiente.Paso(paso) },
                        estilo = when {
                            paso == PasoFlujo.ARCHIVAR -> V4EstiloBoton.Peligro
                            i == 0 -> V4EstiloBoton.Primario
                            else -> V4EstiloBoton.Secundario
                        },
                        habilitado = !ocupado,
                    )
                }
            }
        }
    }
}

/** Los cuatro estados en fila; lo ya recorrido lleva palomita, el actual un punto lleno. No depende solo del color. */
@Composable
private fun LineaDeEstados(actual: EstadoMapa) {
    val c = LocalV4.current
    val acento = if (c.oscuro) V4Oro.C300 else V4Oro.C500
    val indice = ORDEN.indexOf(actual)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
        ORDEN.forEachIndexed { i, e ->
            val hecho = i < indice
            val vigente = i == indice
            val estado = when { hecho -> "hecho"; vigente -> "actual"; else -> "pendiente" }
            Column(
                Modifier.weight(1f).semantics(mergeDescendants = true) { contentDescription = "${e.etiqueta}, $estado" },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Box(
                    Modifier
                        .size(28.dp)
                        .clip(CircleShape)
                        .background(if (hecho || vigente) acento else c.bg2)
                        .border(BorderStroke(2.dp, if (hecho || vigente) acento else c.line2), CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    if (hecho) Icon(Ph.Check, null, tint = c.ink, modifier = Modifier.size(16.dp))
                    else if (vigente) Box(Modifier.size(8.dp).clip(CircleShape).background(c.ink))
                }
                Text(
                    e.etiqueta, style = if (vigente) V4Letra.LabelStrong else V4Letra.Label, textAlign = TextAlign.Center,
                    color = if (vigente) c.tx else c.tx2,
                )
            }
        }
    }
}

@Composable
private fun TarjetaEstado(f: FlujoMapa) {
    val c = LocalV4.current
    TarjetaRec {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                ChipEstado(f.estado, f.version)
                if (f.ventasBloqueadas) Text("Ventas activas", style = V4Letra.LabelStrong, color = c.warn)
            }
            val datos = listOfNotNull(
                if (f.eventosVinculados > 0) (if (f.eventosVinculados == 1) "1 evento usa este mapa" else "${f.eventosVinculados} eventos usan este mapa") else null,
                if (f.boletosVendidos > 0) "${FormatoEquipo.boletos(f.boletosVendidos)} vendidos" else null,
                fechaDeVersion(f.publicado)?.let { "Publicado: $it" },
                fechaDeVersion(f.enRevisionDesde)?.takeIf { f.estado == EstadoMapa.REVISION }?.let { "En revisión desde: $it" },
            )
            datos.forEach { Text(it, style = V4Letra.Label, color = c.tx2) }
            ReglasFlujo.explicacion(f)?.let { Text(it, style = V4Letra.Body, color = c.tx) }
        }
    }
}

@Composable
private fun Versiones(f: FlujoMapa, habilitado: Boolean, onRestaurar: (VersionMapa) -> Unit) {
    val c = LocalV4.current
    Text("Versiones anteriores", style = V4Letra.Section, color = c.tx)
    if (f.versiones.isEmpty()) {
        Text("Todavía no hay versiones. Se guarda una cada vez que publicas el mapa.", style = V4Letra.Body, color = c.tx2)
        return
    }
    val puede = ReglasFlujo.puedeRestaurar(f)
    f.versiones.sortedByDescending { it.version }.forEach { v ->
        TarjetaRec {
            Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        listOfNotNull("Versión ${v.version}", v.estado?.etiqueta).joinToString(" · "),
                        style = V4Letra.Strong, color = c.tx,
                    )
                    fechaDeVersion(v.creada)?.let { Text(it, style = V4Letra.Label, color = c.tx2) }
                    v.etiqueta?.let { Text(it, style = V4Letra.Label, color = c.tx2) }
                }
                if (puede) BotonRec("Restaurar", { onRestaurar(v) }, estilo = V4EstiloBoton.Secundario, habilitado = habilitado, anchoCompleto = false, alto = 44.dp)
            }
        }
    }
    if (!puede) {
        Text("No se puede restaurar una versión mientras haya boletos vendidos con este mapa.", style = V4Letra.Label, color = c.tx2)
    }
}
