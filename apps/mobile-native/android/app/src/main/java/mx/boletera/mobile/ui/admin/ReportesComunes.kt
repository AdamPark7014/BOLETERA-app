package mx.boletera.mobile.ui.admin

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.CAMBIO_SIN_SENTIDO_PCT
import mx.boletera.mobile.data.FilaDeReparto
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrganizacionElegible
import mx.boletera.mobile.data.PeriodoReporte
import mx.boletera.mobile.data.PuntoDeSerie
import mx.boletera.mobile.data.etiquetaDeDia
import mx.boletera.mobile.data.textoDeCambio
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.promotor.ArchivoGuardado
import mx.boletera.mobile.ui.promotor.guardarCsv
import mx.boletera.mobile.ui.v4.V4BarraAdmin

// ───────────────────────── Selectores ─────────────────────────

/**
 * Pastilla con 2 o 3 secciones («Ventas · Liquidaciones · Conciliación»). Con la letra del sistema muy grande los nombres no
 * caben en una sola fila: ahí pasan a chips que se desplazan de lado, como el resto de los filtros.
 */
@Composable
internal fun SelectorDeSecciones(
    opciones: List<String>,
    elegida: Int,
    onElegir: (Int) -> Unit,
    modifier: Modifier = Modifier,
) {
    val piel = LocalPiel.current
    val letraGrande = LocalDensity.current.fontScale > 1.3f
    if (letraGrande) {
        FilaDeChips(modifier) {
            opciones.forEachIndexed { i, texto -> ChipFiltro(texto, activo = i == elegida, onClick = { onElegir(i) }) }
        }
        return
    }
    val forma = RoundedCornerShape(Radio.Chip)
    Row(
        modifier
            .fillMaxWidth()
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .padding(Esp.Mini),
    ) {
        opciones.forEachIndexed { i, texto ->
            val activa = i == elegida
            Box(
                Modifier
                    .weight(1f)
                    .heightIn(min = 44.dp)
                    .clip(RoundedCornerShape(Radio.Chip - Esp.Mini))
                    .background(if (activa) piel.tinta else Color.Transparent)
                    .selectable(selected = activa, role = Role.Tab, onClick = { onElegir(i) })
                    .padding(horizontal = Esp.S),
                contentAlignment = Alignment.Center,
            ) {
                Texto(
                    texto,
                    tam = 14.sp,
                    peso = FontWeight.SemiBold,
                    color = if (activa) piel.fondo else piel.tinta,
                    maxLineas = 1,
                    alineacion = TextAlign.Center,
                )
            }
        }
    }
}

/** El encabezado de la pestaña Órdenes: el título y, si el rol tiene más de una sección, el selector «Órdenes · Reembolsos · Compradores». */
@Composable
internal fun CabeceraDeOrdenes(
    secciones: List<mx.boletera.mobile.data.SeccionDeOrdenes>,
    actual: mx.boletera.mobile.data.SeccionDeOrdenes,
    onElegir: (mx.boletera.mobile.data.SeccionDeOrdenes) -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        V4BarraAdmin(if (secciones.size == 1) actual.etiqueta else "Órdenes", margen = 0.dp)
        if (secciones.size > 1) {
            SelectorDeSecciones(secciones.map { it.etiqueta }, secciones.indexOf(actual).coerceAtLeast(0), onElegir = { onElegir(secciones[it]) })
        }
    }
}

/** «Hoy · 7 días · 30 días»: el periodo de todo Reportes. */
@Composable
internal fun SelectorDePeriodo(periodo: PeriodoReporte, onElegir: (PeriodoReporte) -> Unit, modifier: Modifier = Modifier) {
    FilaDeChips(modifier) {
        PeriodoReporte.entries.forEach { p -> ChipFiltro(p.etiqueta, activo = p == periodo, onClick = { onElegir(p) }) }
    }
}

/**
 * El chip de organización (solo la plataforma): enseña cuál se está mirando y abre la lista para cambiarla.
 * `propiaId` es la organización de quien entra: elegirla equivale a «sin elegir» y no manda nada al API.
 */
@Composable
internal fun SelectorDeOrganizacion(
    organizaciones: List<OrganizacionElegible>,
    elegidaId: String?,
    propiaId: String?,
    propiaNombre: String?,
    onElegir: (String?) -> Unit,
    modifier: Modifier = Modifier,
    subtituloDeLaHoja: String = "Reportes y dinero de la organización que elijas",
) {
    var abierto by remember { mutableStateOf(false) }
    val actual = organizaciones.firstOrNull { it.id == elegidaId }?.nombre ?: propiaNombre ?: "Mi organización"
    ChipFiltro(actual, activo = elegidaId != null && elegidaId != propiaId, onClick = { abierto = true }, modifier = modifier, desplegable = true)
    if (abierto) {
        HojaDeGestion("Organización", subtituloDeLaHoja, onCerrar = { abierto = false }, textoCerrar = "Cerrar") {
            val lista = organizaciones.ifEmpty { listOf(OrganizacionElegible(propiaId.orEmpty(), propiaNombre ?: "Mi organización", 0)) }
            V4GrupoAdmin(
                filas = lista.map { o ->
                    val marcada = o.id == (elegidaId ?: propiaId)
                    DatosFila(
                        o.nombre,
                        icono = Ph.Buildings,
                        subtitulo = if (o.id == propiaId) "La tuya" else if (o.eventos > 0) cuantos(o.eventos, "evento", "eventos") else null,
                        valor = if (marcada) "Elegida" else null,
                        chevron = false,
                        marcada = marcada,
                        onClick = {
                            onElegir(o.id.takeIf { it != propiaId })
                            abierto = false
                        },
                    )
                },
            )
        }
    }
}

// ───────────────────────── Cifras y gráficas ─────────────────────────

/** «▲ 12 % vs. el periodo anterior» en verde o rojo; «Nuevo» si antes no hubo nada; null si no hay nada que decir. */
@Composable
internal fun TextoDeVariacion(variacionPct: Double?, anterior: Double, valor: Double, modifier: Modifier = Modifier, sobreOscuro: Boolean = false) {
    val piel = LocalPiel.current
    val v = variacionPct
    // Con una base mínima el porcentaje no dice nada («▲ 836 %»): se dice lo que había antes, en tono neutro.
    val sinSentido = v != null && kotlin.math.abs(v) > CAMBIO_SIN_SENTIDO_PCT
    val (texto, color) = when {
        sinSentido -> (textoDeCambio(v, anterior, "mxn") ?: return) to piel.tintaSuave
        v != null -> (FormatoEquipo.variacion(v) ?: return) to (if (v >= 0) piel.exito else piel.peligro)
        valor > 0.0 && anterior <= 0.0 -> "Sin ventas antes: es nuevo" to piel.tintaSuave
        else -> return
    }
    Texto(
        texto + if (v != null && !sinSentido) " vs. el periodo anterior" else "",
        modifier,
        tam = 14.sp,
        peso = FontWeight.SemiBold,
        color = if (sobreOscuro) colorDeTextoSobreTinte(color, true) else color,
        maxLineas = 2,
    )
}

/** Dos tarjetas lado a lado; con letra grande una debajo de la otra para que ninguna cifra se corte. */
@Composable
internal fun DosColumnas(modifier: Modifier = Modifier, izquierda: @Composable (Modifier) -> Unit, derecha: @Composable (Modifier) -> Unit) {
    if (LocalDensity.current.fontScale > 1.3f) {
        Column(modifier, verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            izquierda(Modifier.fillMaxWidth())
            derecha(Modifier.fillMaxWidth())
        }
    } else {
        Row(modifier, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
            izquierda(Modifier.weight(1f))
            derecha(Modifier.weight(1f))
        }
    }
}

/** Una cifra con su etiqueta y, si hay, cuánto cambió. */
@Composable
internal fun CifraDeReporte(etiqueta: String, valor: String, modifier: Modifier = Modifier, nota: String? = null) {
    val piel = LocalPiel.current
    Carta(modifier, relleno = androidx.compose.foundation.layout.PaddingValues(Esp.M)) {
        Texto(etiqueta, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
        Cifra(valor, 26.sp, piel.tinta)
        if (nota != null) Texto(nota, tam = 12.sp, color = piel.tintaSuave, maxLineas = 2)
    }
}

/**
 * Las ventas de cada día del periodo en barras, con el primero y el último día debajo y el día más fuerte. Un día sin ventas es una
 * barra baja y tenue, no un hueco. El resumen para el lector de pantalla dice el total y el mejor día.
 */
@Composable
internal fun BarrasPorDia(
    puntos: List<PuntoDeSerie>,
    color: Color,
    pista: Color,
    colorTexto: Color,
    modifier: Modifier = Modifier,
) {
    if (puntos.isEmpty()) return
    val total = puntos.sumOf { it.valor }
    val mejor = puntos.maxByOrNull { it.valor }
    val resumen = "Ventas por día, de ${etiquetaDeDia(puntos.first().cubeta)} a ${etiquetaDeDia(puntos.last().cubeta)}. " +
        "Total ${FormatoEquipo.pesos(total)}" + (mejor?.takeIf { it.valor > 0.0 }?.let { ". Mejor día ${etiquetaDeDia(it.cubeta)}, ${FormatoEquipo.pesos(it.valor)}" } ?: "")
    Column(modifier.semantics(mergeDescendants = true) { contentDescription = resumen }, verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        MiniBarras(puntos.map { it.valor }, color, pista, Modifier.height(88.dp), destacarUltima = puntos.size > 1)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Texto(etiquetaDeDia(puntos.first().cubeta), tam = 12.sp, color = colorTexto)
            if (puntos.size > 2 && mejor != null && mejor.valor > 0.0) {
                Texto("Mejor: ${etiquetaDeDia(mejor.cubeta)} · ${FormatoEquipo.pesos(mejor.valor)}", tam = 12.sp, color = colorTexto, maxLineas = 1)
            }
            if (puntos.size > 1) Texto(etiquetaDeDia(puntos.last().cubeta), tam = 12.sp, color = colorTexto)
        }
    }
}

/** Un reparto (por canal, zona o método): etiqueta, importe, barra con su parte del total y el porcentaje. */
@Composable
internal fun RepartoConBarras(filas: List<FilaDeReparto>, color: Color, modifier: Modifier = Modifier, maxFilas: Int = 8) {
    val piel = LocalPiel.current
    Column(modifier, verticalArrangement = Arrangement.spacedBy(Esp.M)) {
        filas.take(maxFilas).forEach { f ->
            Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Texto(f.etiqueta, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.Medium, maxLineas = 2)
                    Texto(FormatoEquipo.pesos(f.valor), peso = FontWeight.SemiBold, maxLineas = 1, tabular = true)
                }
                BarraAvance((f.porcentaje / 100.0).toFloat(), color)
                val detalle = buildList {
                    val pct = Math.round(f.porcentaje).toInt()
                    add(if (f.valor > 0.0 && pct == 0) "<1 %" else FormatoEquipo.pctTexto(pct))
                    if (f.ordenes > 0) add(cuantos(f.ordenes, "orden", "órdenes"))
                    if (f.boletos > 0) add(FormatoEquipo.boletos(f.boletos))
                }.joinToString(" · ")
                Texto(detalle, tam = 12.sp, color = piel.tintaSuave, maxLineas = 1)
            }
        }
        if (filas.size > maxFilas) Texto("y ${filas.size - maxFilas} más en el archivo CSV", tam = 12.sp, color = piel.tintaSuave)
    }
}

// ───────────────────────── Compartir archivos ─────────────────────────

/** El CSV con BOM para que Excel lea bien los acentos. */
internal fun bytesDeCsv(csv: String): ByteArray = ("\uFEFF" + csv).toByteArray(Charsets.UTF_8)

/**
 * Guarda un CSV hecho en el teléfono y abre «Compartir» (WhatsApp, correo, Drive, Hojas de cálculo). Devuelve un aviso si no hay a
 * dónde mandarlo (el archivo queda guardado y se dice dónde); un fallo del disco sube como excepción para que lo explique la hoja.
 */
internal suspend fun guardarYCompartirCsv(contexto: Context, nombre: String, bytes: ByteArray): String? {
    val archivo = guardarCsv(contexto, nombre, bytes)
    return if (abrirCompartir(contexto, archivo)) null else "No hay una app para mandar el archivo. Quedó en ${archivo.dondeQuedo}."
}

private fun abrirCompartir(contexto: Context, archivo: ArchivoGuardado): Boolean = try {
    val enviar = Intent(Intent.ACTION_SEND)
        .setType("text/csv")
        .putExtra(Intent.EXTRA_STREAM, archivo.uri)
        .putExtra(Intent.EXTRA_SUBJECT, archivo.nombre)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    enviar.clipData = ClipData.newRawUri(archivo.nombre, archivo.uri)
    contexto.startActivity(Intent.createChooser(enviar, "Compartir archivo").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    true
} catch (_: ActivityNotFoundException) {
    false
}
