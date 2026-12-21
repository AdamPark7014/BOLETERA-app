package mx.boletera.mobile.ui.recintos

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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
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
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4BarraAdmin

private val ORDEN = listOf(EstadoMapa.BORRADOR, EstadoMapa.REVISION, EstadoMapa.PUBLICADO, EstadoMapa.ARCHIVO)

/**
 * Borrador → Revisión → Publicado → Archivo. Un solo botón principal con el paso que sigue; lo que no se puede deshacer
 * (publicar, archivar, restaurar) pide confirmar con el botón en rojo. Antes de dar un paso se guarda el borrador.
 */
@Composable
internal fun FlujoPublicacion(vm: EditorVM, onAtras: () -> Unit, onSesionVencida: () -> Unit) {
    val piel = LocalPiel.current
    val f = vm.flujo
    LaunchedEffect(Unit) { if (vm.flujo == null && vm.flujoFalla == null) vm.recargarFlujo() }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        V4BarraAdmin("Publicación", subtitulo = f?.let { ReglasFlujo.resumen(it) } ?: vm.nombre, onAtras = onAtras)
        if (f == null) {
            val falla = vm.flujoFalla
            if (falla != null) ErrorRec(falla, alReintentar = vm::recargarFlujo, alSalirDeSesion = onSesionVencida)
            else CargandoRec("Revisando el estado del mapa…", modifier = Modifier.padding(top = Esp.XL))
            return@Column
        }
        val pasos = ReglasFlujo.pasos(f)
        val ocupado = vm.ocupado != null
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            LineaDeEstados(f.estado)
            TarjetaEstado(f)
            if (vm.historial.sinGuardar && pasos.isNotEmpty()) {
                AvisoLinea("Tienes cambios sin guardar en este teléfono. Se guardan antes de dar el paso.", icono = Ph.Info)
            }
            vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
            vm.pensando?.let { PensandoRec(it.texto, it.desdeMs) }
            Versiones(f, habilitado = !ocupado, onRestaurar = { vm.pendiente = Pendiente.Restaurar(it) })
        }
        if (pasos.isNotEmpty()) {
            Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                pasos.forEachIndexed { i, paso ->
                    BotonBT(
                        ReglasFlujo.textoDelBoton(paso), { vm.pendiente = Pendiente.Paso(paso) },
                        estilo = if (i == 0) EstiloBoton.Primario else EstiloBoton.Secundario,
                        cargando = ocupado && i == 0, habilitado = !ocupado,
                        peligro = paso == PasoFlujo.ARCHIVAR,
                    )
                }
            }
        }
    }
}

/** Los cuatro estados en fila; lo ya recorrido lleva palomita, el actual un punto lleno. No depende solo del color. */
@Composable
private fun LineaDeEstados(actual: EstadoMapa) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    val indice = ORDEN.indexOf(actual)
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.Top) {
        ORDEN.forEachIndexed { i, e ->
            val hecho = i < indice
            val vigente = i == indice
            val estado = when { hecho -> "hecho"; vigente -> "actual"; else -> "pendiente" }
            Column(
                Modifier.weight(1f).semantics(mergeDescendants = true) { contentDescription = "${e.etiqueta}, $estado" },
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(Esp.Mini + 2.dp),
            ) {
                Box(
                    Modifier
                        .size(28.dp)
                        .clip(CircleShape)
                        .background(if (hecho || vigente) piel.acento else bt.surface3)
                        .border(BorderStroke(2.dp, if (hecho || vigente) piel.acento else bt.controlLine), CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    if (hecho) Icon(Ph.Check, null, tint = piel.sobreAcento, modifier = Modifier.size(16.dp))
                    else if (vigente) Box(Modifier.size(8.dp).clip(CircleShape).background(piel.sobreAcento))
                }
                Text(
                    e.etiqueta, style = Tipo.Etiqueta, textAlign = TextAlign.Center,
                    color = if (vigente) piel.tinta else piel.tintaSuave,
                )
            }
        }
    }
}

@Composable
private fun TarjetaEstado(f: FlujoMapa) {
    val piel = LocalPiel.current
    TarjetaRec {
        Column(Modifier.padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.CenterVertically) {
                ChipEstado(f.estado, f.version)
                if (f.ventasBloqueadas) Text("Ventas activas", style = Tipo.Secundario.seminegrita(), color = piel.aviso)
            }
            val datos = listOfNotNull(
                if (f.eventosVinculados > 0) (if (f.eventosVinculados == 1) "1 evento usa este mapa" else "${f.eventosVinculados} eventos usan este mapa") else null,
                if (f.boletosVendidos > 0) "${FormatoEquipo.boletos(f.boletosVendidos)} vendidos" else null,
                fechaDeVersion(f.publicado)?.let { "Publicado: $it" },
                fechaDeVersion(f.enRevisionDesde)?.takeIf { f.estado == EstadoMapa.REVISION }?.let { "En revisión desde: $it" },
            )
            datos.forEach { Text(it, style = Tipo.Secundario.tnum(), color = piel.tintaSuave) }
            ReglasFlujo.explicacion(f)?.let { Text(it, style = Tipo.Cuerpo, color = piel.tinta) }
        }
    }
}

@Composable
private fun Versiones(f: FlujoMapa, habilitado: Boolean, onRestaurar: (VersionMapa) -> Unit) {
    val piel = LocalPiel.current
    Text("Versiones anteriores", style = Tipo.Subtitulo, color = piel.tinta)
    if (f.versiones.isEmpty()) {
        Text("Todavía no hay versiones. Se guarda una cada vez que publicas el mapa.", style = Tipo.Cuerpo, color = piel.tintaSuave)
        return
    }
    val puede = ReglasFlujo.puedeRestaurar(f)
    f.versiones.sortedByDescending { it.version }.forEach { v ->
        TarjetaRec {
            Row(Modifier.padding(Esp.M), horizontalArrangement = Arrangement.spacedBy(Esp.M), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        listOfNotNull("Versión ${v.version}", v.estado?.etiqueta).joinToString(" · "),
                        style = Tipo.Cuerpo.seminegrita(), color = piel.tinta,
                    )
                    fechaDeVersion(v.creada)?.let { Text(it, style = Tipo.Secundario.tnum(), color = piel.tintaSuave) }
                    v.etiqueta?.let { Text(it, style = Tipo.Secundario, color = piel.tintaSuave) }
                }
                if (puede) BotonBT("Restaurar", { onRestaurar(v) }, estilo = EstiloBoton.Secundario, habilitado = habilitado, anchoCompleto = false)
            }
        }
    }
    if (!puede) {
        Text("No se puede restaurar una versión mientras haya boletos vendidos con este mapa.", style = Tipo.Secundario, color = piel.tintaSuave)
    }
}
