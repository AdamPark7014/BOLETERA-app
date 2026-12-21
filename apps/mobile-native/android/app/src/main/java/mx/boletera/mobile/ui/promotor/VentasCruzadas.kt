package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.DimensionDeMatriz
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FilaDeMatriz
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MatrizDeVentas
import mx.boletera.mobile.data.TablaDeMatriz
import mx.boletera.mobile.data.UnidadDeMatriz
import mx.boletera.mobile.data.ZonaResumen
import mx.boletera.mobile.data.etiquetaDeDiaDeMatriz
import mx.boletera.mobile.data.tablaDeMatriz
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
import mx.boletera.mobile.ui.v4.V4Segmentado

/**
 * «Ventas por zona» en Ventas: cada zona contra canal, tipo de comprador o día, en boletos o en dinero. Es la misma tabla que la web
 * del promotor, hecha para el teléfono: una tarjeta por zona (lo que sumó, cuánto del aforo lleva y su reparto en renglones) en
 * lugar de una tabla ancha que obligaría a deslizar de lado. La cuenta la hace el API (`promoter/events/:id/sales-matrix`).
 *
 * Cuándo se ve: con ventas. Mientras carga no se reserva espacio (es un dato de apoyo) y si falla dice qué pasó con «Reintentar»,
 * salvo que la cuenta no tenga permiso.
 */
@Composable
internal fun SeccionPorZona(
    matriz: Carga<MatrizDeVentas>,
    zonas: List<ZonaResumen>,
    eventoId: String,
    /** La lista simple de zonas (la de siempre): es lo que se ve mientras carga el cruce, si no hay ventas o si no hay permiso. */
    listaSimple: @Composable () -> Unit,
) {
    val scope = rememberCoroutineScope()
    // Una sola sección con un solo título: el cruce reemplaza a la lista (la repite con más detalle), no se pone debajo de ella.
    TituloSeccion(TITULO_POR_ZONA)
    when (val e = matriz.estado) {
        EstadoCarga.Cargando -> listaSimple()
        is EstadoCarga.Fallo -> {
            listaSimple()
            if (e.error !is ErrorEquipo.SinPermiso) {
                Carta { EstadoError(e.error, { scope.launch { matriz.cargar(conIndicador = true) } }) }
            }
        }
        is EstadoCarga.Listo -> if (e.dato.seMuestra) Carta { CruceDeZonas(e.dato, zonas, eventoId) } else listaSimple()
    }
}

private const val TITULO_POR_ZONA = "Por zona"

@Composable
private fun CruceDeZonas(matriz: MatrizDeVentas, zonas: List<ZonaResumen>, eventoId: String) {
    val piel = LocalPiel.current
    // Cambiar de evento vuelve a Canal y Boletos.
    var dimension by rememberSaveable(eventoId) { mutableStateOf(DimensionDeMatriz.CANAL) }
    var unidad by rememberSaveable(eventoId) { mutableStateOf(UnidadDeMatriz.BOLETOS) }
    val tabla = remember(matriz, dimension, unidad, zonas) { tablaDeMatriz(matriz, dimension, unidad, zonas) }
    val conVentas = tabla.filas.count { it.total > 0.0 }

    Texto(
        "${FormatoEquipo.boletos(tabla.boletos)} · ${FormatoEquipo.pesos(tabla.ingreso, 0)} en $conVentas de ${tabla.filas.size} zonas",
        tam = 14.sp,
        color = piel.tintaSuave,
        tabular = true,
        maxLineas = 3,
    )
    Spacer(Modifier.height(Esp.S))
    // Por qué se cruza (canal, tipo o día) y en qué unidad (boletos o dinero): dos selectores v4, cada uno de todo el ancho.
    val dimensiones = DimensionDeMatriz.entries
    V4Segmentado(
        opciones = dimensiones.map { it.titulo },
        indice = dimensiones.indexOf(dimension),
        onElegir = { dimension = dimensiones[it] },
        modifier = Modifier.fillMaxWidth(),
        alto = 44.dp,
    )
    Spacer(Modifier.height(Esp.S))
    val unidades = UnidadDeMatriz.entries
    V4Segmentado(
        opciones = unidades.map { it.titulo },
        indice = unidades.indexOf(unidad),
        onElegir = { unidad = unidades[it] },
        modifier = Modifier.fillMaxWidth(),
        alto = 44.dp,
    )
    Spacer(Modifier.height(Esp.S))
    Texto(textoDeLaDimension(tabla, dimension), tam = 14.sp, color = piel.tintaSuave, maxLineas = 3)

    tabla.filas.forEach { fila ->
        Divisor()
        TarjetaDeZona(fila, tabla, unidad)
    }
    if (tabla.columnas.size > 1) {
        Divisor()
        TotalesPorColumna(tabla, unidad, dimension)
    }
}

/** Qué se está cruzando, con palabras: con una sola columna dice que todo cayó ahí (no se pinta una columna que repite el total). */
private fun textoDeLaDimension(tabla: TablaDeMatriz, dimension: DimensionDeMatriz): String {
    val unica = tabla.unica
    return when {
        unica == null -> when (dimension) {
            DimensionDeMatriz.CANAL -> "Cada zona por canal de venta."
            DimensionDeMatriz.TIPO -> "Cada zona por tipo de comprador."
            DimensionDeMatriz.DIA -> "Cada zona por día, los últimos ${mx.boletera.mobile.data.DIAS_DE_LA_MATRIZ} con ventas."
        }
        dimension == DimensionDeMatriz.CANAL -> "Todo se vendió por ${unica.etiqueta}."
        dimension == DimensionDeMatriz.TIPO -> "Un solo tipo de comprador: ${unica.etiqueta}."
        else -> "Todo se vendió el ${etiquetaDeDiaDeMatriz(unica.clave, largo = true)}."
    }
}

@Composable
private fun TarjetaDeZona(fila: FilaDeMatriz, tabla: TablaDeMatriz, unidad: UnidadDeMatriz) {
    val piel = LocalPiel.current
    val avance = if (fila.aforo > 0) (fila.vendidos.toFloat() / fila.aforo).coerceIn(0f, 1f) else 0f
    Column(Modifier.fillMaxWidth().padding(vertical = Esp.S)) {
        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
            Texto(fila.zona, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.SemiBold, maxLineas = 2)
            Texto(
                if (fila.total > 0.0) textoDeValor(fila.total, unidad) else "Sin ventas",
                peso = FontWeight.Bold,
                tabular = true,
                maxLineas = 1,
                color = if (fila.total > 0.0) piel.tinta else piel.tintaSuave,
            )
        }
        if (fila.aforo > 0) {
            Spacer(Modifier.height(Esp.S))
            BarraAvance(avance, VerdePromotor)
            Spacer(Modifier.height(Esp.Mini))
            Texto(
                "${FormatoEquipo.entero(fila.vendidos)} de ${FormatoEquipo.entero(fila.aforo)} · ${FormatoEquipo.pctSuave(fila.vendidos, fila.aforo)} del aforo",
                tam = 14.sp,
                color = piel.tintaSuave,
                tabular = true,
                maxLineas = 2,
            )
        }
        // El reparto, solo con lo que vendió (un renglón de ceros no dice nada) y solo si hay más de una columna.
        if (tabla.unica == null) {
            tabla.columnas.forEachIndexed { i, columna ->
                val v = fila.porColumna.getOrNull(i) ?: 0.0
                if (v > 0.0) {
                    Row(Modifier.fillMaxWidth().padding(top = Esp.Mini), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                        Texto(columna.etiqueta, Modifier.weight(1f).padding(end = Esp.S), tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
                        Texto(textoDeValor(v, unidad), tam = 14.sp, tabular = true, maxLineas = 1)
                    }
                }
            }
        }
    }
}

/** Lo que sumó cada canal, tipo o día en todo el evento, con su parte del total. */
@Composable
private fun TotalesPorColumna(tabla: TablaDeMatriz, unidad: UnidadDeMatriz, dimension: DimensionDeMatriz) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxWidth().padding(top = Esp.S)) {
        Texto("En total, por ${dimension.descripcion}", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
        tabla.columnas.forEach { c ->
            Row(Modifier.fillMaxWidth().padding(top = Esp.Mini), verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                Texto(c.etiqueta, Modifier.weight(1f).padding(end = Esp.S), maxLineas = 2)
                Texto(textoDeValor(c.total, unidad), tabular = true, maxLineas = 1, peso = FontWeight.SemiBold)
                if (tabla.total > 0.0) {
                    Texto(
                        " · ${FormatoEquipo.pctTexto(FormatoEquipo.porcentaje(c.total * 100.0 / tabla.total))}",
                        color = piel.tintaSuave,
                        tabular = true,
                        maxLineas = 1,
                    )
                }
            }
        }
    }
}

private fun textoDeValor(v: Double, unidad: UnidadDeMatriz): String =
    if (unidad == UnidadDeMatriz.BOLETOS) FormatoEquipo.entero(Math.round(v).toInt()) else FormatoEquipo.pesos(v, 0)
