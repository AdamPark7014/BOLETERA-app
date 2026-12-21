package mx.boletera.mobile.ui.recintos

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.semantics.Role
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Recinto
import mx.boletera.mobile.data.Silueta
import mx.boletera.mobile.data.filtrarRecintos
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import kotlin.math.max
import kotlin.math.min
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4BarraAdmin

/** La miniatura del mapa de un recinto: su silueta con los colores de sus zonas. Sin silueta, un ícono tranquilo (no un hueco). */
@Composable
fun MiniaturaRecinto(silueta: Silueta?, modifier: Modifier = Modifier, descargando: Boolean = false) {
    val bt = LocalBt.current
    Box(
        modifier.clip(RoundedCornerShape(Radio.Campo)).background(bt.surface3),
        contentAlignment = Alignment.Center,
    ) {
        if (silueta == null || silueta.zonas.isEmpty()) {
            if (descargando) EsqueletoRec(Modifier.fillMaxSize(), RoundedCornerShape(Radio.Campo))
            else Icon(Ph.MapTrifold, null, tint = bt.text3, modifier = Modifier.size(28.dp))
        } else {
            val relleno = bt.surface4
            val borde = bt.controlLine
            Canvas(Modifier.fillMaxSize().padding(8.dp)) {
                val ancho = size.width
                val alto = size.height
                val escala = min(ancho / silueta.ancho.toFloat(), alto / silueta.alto.toFloat())
                val ox = (ancho - silueta.ancho.toFloat() * escala) / 2f
                val oy = (alto - silueta.alto.toFloat() * escala) / 2f
                fun px(x: Double) = ox + (x - silueta.minX).toFloat() * escala
                fun py(y: Double) = oy + (y - silueta.minY).toFloat() * escala
                if (silueta.escenario.size >= 3) {
                    val a = silueta.escenario
                    val x0 = a.minOf { it.x }; val x1 = a.maxOf { it.x }; val y0 = a.minOf { it.y }; val y1 = a.maxOf { it.y }
                    drawRoundRect(relleno, Offset(px(x0), py(y0)), Size(max((x1 - x0).toFloat() * escala, 2f), max((y1 - y0).toFloat() * escala, 2f)), CornerRadius(3f))
                    drawRoundRect(borde, Offset(px(x0), py(y0)), Size(max((x1 - x0).toFloat() * escala, 2f), max((y1 - y0).toFloat() * escala, 2f)), CornerRadius(3f), style = Stroke(1f))
                }
                for (z in silueta.zonas) {
                    if (z.contorno.size < 3) continue
                    val color = colorDeHex(z.color, ZONA_SIN_COLOR)
                    val ruta = Path().apply {
                        moveTo(px(z.contorno[0].x), py(z.contorno[0].y))
                        for (i in 1 until z.contorno.size) lineTo(px(z.contorno[i].x), py(z.contorno[i].y))
                        close()
                    }
                    drawPath(ruta, color.copy(alpha = 0.45f))
                    drawPath(ruta, color.copy(alpha = 0.95f), style = Stroke(1.2f))
                }
            }
        }
    }
}

private fun lugaresTexto(n: Int): String = if (n == 1) "1 lugar" else "${FormatoEquipo.entero(n)} lugares"

@Composable
private fun FilaRecinto(r: Recinto, silueta: Silueta?, descargando: Boolean, onAbrir: () -> Unit) {
    val piel = LocalPiel.current
    val subtitulo = listOfNotNull(r.ciudad.ifBlank { null }, if (r.aforo > 0) lugaresTexto(r.aforo) else null).joinToString(" · ")
    val descripcion = listOfNotNull(
        r.nombre, subtitulo.ifBlank { null }, r.estadoMapa?.let { "Mapa ${it.etiqueta}" } ?: "Sin mapa",
    ).joinToString(". ")
    TarjetaRec(Modifier.semantics(mergeDescendants = true) { contentDescription = descripcion }, onClick = onAbrir) {
        Row(Modifier.padding(Esp.M), horizontalArrangement = Arrangement.spacedBy(Esp.M), verticalAlignment = Alignment.CenterVertically) {
            MiniaturaRecinto(silueta, Modifier.size(width = 96.dp, height = 72.dp), descargando)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini + 2.dp)) {
                Text(r.nombre, style = Tipo.Cuerpo.seminegrita(), color = piel.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (subtitulo.isNotBlank()) Text(subtitulo, style = Tipo.Secundario.tnum(), color = piel.tintaSuave, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Spacer(Modifier.height(2.dp))
                ChipEstado(r.estadoMapa.takeIf { r.tieneMapa }, r.version)
            }
            Icon(Ph.CaretRight, null, tint = piel.tintaSuave, modifier = Modifier.size(20.dp))
        }
    }
}

/** La lista de recintos del administrador: miniatura, aforo y estado del mapa, y «Nuevo recinto» como única acción principal. */
@Composable
fun ListaRecintos(
    vm: RecintosVM,
    onAbrir: (Recinto) -> Unit,
    onCrear: () -> Unit,
    onCerrar: (() -> Unit)?,
    onSesionVencida: () -> Unit,
) {
    val piel = LocalPiel.current
    val estado = vm.lista
    val todos = (estado as? Carga.Listo)?.dato.orEmpty()
    val filtrados = remember(todos, vm.consulta) { filtrarRecintos(todos, vm.consulta) }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        V4BarraAdmin(
            titulo = "Recintos y mapas",
            subtitulo = if (estado is Carga.Listo) "${todos.size} ${if (todos.size == 1) "recinto" else "recintos"}" else null,
            onAtras = onCerrar,
            acciones = {
                if (estado is Carga.Listo) {
                    BotonIcono(Ph.ArrowClockwise, "Actualizar la lista") { vm.cargar() }
                }
            },
        )
        vm.aviso?.let {
            AvisoLinea(it, Modifier.padding(horizontal = V4Dim.Pad).padding(bottom = Esp.S), peligro = true)
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when (estado) {
                is Carga.Cargando -> Column(Modifier.padding(horizontal = V4Dim.Pad), verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp)) {
                    repeat(3) { EsqueletoRec(Modifier.fillMaxWidth().height(104.dp)) }
                    Text("Cargando tus recintos…", style = Tipo.Secundario, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.S))
                }
                is Carga.Fallo -> ErrorRec(estado.falla, alReintentar = { vm.cargar() }, alSalirDeSesion = onSesionVencida)
                is Carga.Listo -> if (todos.isEmpty()) {
                    VacioRec(Ph.Buildings, "Aún no hay recintos", "Crea el primero y arma su mapa: con una plantilla, describiéndolo o con la foto de un plano.")
                } else {
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = V4Dim.Pad, vertical = Esp.S),
                        verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
                    ) {
                        if (todos.size > 4) item("buscar") {
                            CampoBT(
                                valor = vm.consulta, onCambio = { vm.consulta = it }, etiqueta = "Buscar por nombre o ciudad",
                                iconoInicial = Ph.MagnifyingGlass, modifier = Modifier.padding(bottom = Esp.S),
                            )
                        }
                        if (filtrados.isEmpty()) item("sin") {
                            VacioRec(Ph.MagnifyingGlass, "Sin resultados", "No hay recintos que digan «${vm.consulta.trim()}». Revisa el nombre o la ciudad.")
                        }
                        items(filtrados, key = { it.id }) { r ->
                            FilaRecinto(r, vm.siluetas[r.id], descargando = vm.bajando == r.id, onAbrir = { onAbrir(r) })
                        }
                        item("pie") { Spacer(Modifier.height(Esp.XL)) }
                    }
                }
            }
        }
        Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = Esp.M)) {
            BotonBT("Nuevo recinto", onCrear, icono = Ph.Plus, habilitado = true)
        }
    }
}

/** Botón de ícono de 48 dp (cumple el área de toque), con su descripción para el lector de pantalla. */
@Composable
fun BotonIcono(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, habilitado: Boolean = true, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    Box(
        Modifier
            .size(48.dp)
            .clip(RoundedCornerShape(24.dp))
            .clickable(enabled = habilitado, onClickLabel = descripcion, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) { Icon(icono, null, tint = if (habilitado) piel.tinta else bt.textOff, modifier = Modifier.size(24.dp)) }
}
