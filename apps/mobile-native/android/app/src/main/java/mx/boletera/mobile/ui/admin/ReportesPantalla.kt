package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminNegocioApi
import mx.boletera.mobile.data.AnaliticaDeEvento
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OcupacionDeZona
import mx.boletera.mobile.data.PeriodoReporte
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.diasDelPeriodo
import mx.boletera.mobile.data.nombreArchivoAnalitica
import mx.boletera.mobile.data.rangoDelPeriodo
import mx.boletera.mobile.data.rellenarDias
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.ReportesV4

/**
 * Pestaña «Reportes» del Admin (M-ADMIN-2): ventas del periodo contra el anterior, por día y por canal, ocupación de cada evento,
 * cupones, y —según el rol— liquidaciones y conciliación. Hoy · 7 días · 30 días arriba; la plataforma (SUPER_ADMIN) también
 * elige la organización. Todo se puede exportar a CSV y compartir.
 */
@Composable
internal fun ReportesPantalla(
    negocio: AdminNegocioApi,
    rol: String?,
    organizacionPropiaId: String?,
    organizacionPropiaNombre: String?,
    alSinSesion: () -> Unit,
    activa: Boolean,
    /** Abierta desde Más: la flecha para volver. null = es una pestaña de la barra. */
    onAtras: (() -> Unit)? = null,
    /** Abrir en «Cuentas» (lo que se paga a promotores) en vez de en el resumen de ventas. */
    enCuentas: Boolean = false,
) {
    // Diseño v4 en `ui/v4/V4AdminReportes.kt`: los datos, los permisos y las exportaciones son los de siempre.
    ReportesV4(negocio, rol, organizacionPropiaId, organizacionPropiaNombre, alSinSesion, activa, onAtras, enCuentas)
}

// ───────────────────────── Analítica de un evento ─────────────────────────

/** Ventas por día, embudo, canal, método de pago, zona y ocupación de un evento; con el CSV del servidor para compartir. */
@Composable
internal fun HojaAnaliticaDeEvento(
    evento: RitmoEvento,
    periodo: PeriodoReporte,
    orgApi: String?,
    negocio: AdminNegocioApi,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val contexto = LocalContext.current
    val alcance = rememberCoroutineScope()
    val piel = LocalPiel.current
    val clave = "${evento.id}|$periodo|$orgApi"
    val analitica = rememberCarga(clave, 0L, alSinSesion, recordar = true) {
        val (desde, hasta) = rangoDelPeriodo(periodo, System.currentTimeMillis())
        negocio.analiticaDeEvento(evento.id, desde, hasta, orgApi)
    }
    val zonas = rememberCarga("zonas|$clave", 0L, alSinSesion, recordar = true) { negocio.ocupacionDeZonas(evento.id, orgApi) }
    val accion = rememberAccionEnHoja(alSinSesion, clave)
    var nota by remember(clave) { mutableStateOf<String?>(null) }

    HojaDeGestion(
        titulo = evento.titulo,
        subtitulo = "Analítica · ${periodo.frase}",
        onCerrar = onCerrar,
        fija = {
            BotonBT(
                "Exportar CSV",
                {
                    nota = null
                    alcance.launch {
                        accion.correr(null) {
                            val ahora = System.currentTimeMillis()
                            val (desde, hasta) = rangoDelPeriodo(periodo, ahora)
                            val bytes = negocio.analiticaCsv(evento.id, desde, hasta, orgApi)
                            nota = guardarYCompartirCsv(contexto, nombreArchivoAnalitica(evento.titulo, ahora), bytes)
                        }
                    }
                },
                estilo = EstiloBoton.Secundario,
                icono = Ph.Export,
                cargando = accion.trabajando,
            )
            MensajesDeAccion(accion)
            nota?.let { Texto(it, tam = 14.sp, color = piel.aviso) }
        },
    ) {
        CargaVista(
            carga = analitica,
            alReintentar = { alcance.launch { analitica.cargar() } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(180.dp), RoundedCornerShape(Radio.Tarjeta)) },
        ) { a -> AnaliticaDeEventoContenido(a, evento, periodo, zonas) }
    }
}

@Composable
private fun AnaliticaDeEventoContenido(a: AnaliticaDeEvento, evento: RitmoEvento, periodo: PeriodoReporte, zonas: Carga<List<OcupacionDeZona>>) {
    val piel = LocalPiel.current
    DosColumnas(
        izquierda = { m -> CifraDeReporte("Ventas", FormatoEquipo.pesos(a.ingresos), m, nota = a.metaIngresos?.let { "Meta ${FormatoEquipo.pesos(it)}" }) },
        derecha = { m ->
            // «Ventas» y «Boletos» son del MISMO periodo. Antes los boletos salían del mayor entre el periodo y el acumulado del
            // evento: con «Hoy» enseñaba los de toda la venta junto al dinero de hoy. El acumulado va como nota.
            val acumulado = "El evento lleva ${FormatoEquipo.entero(evento.vendidos)} de ${FormatoEquipo.entero(evento.capacidad)}"
            CifraDeReporte(
                "Boletos",
                FormatoEquipo.entero(a.boletos),
                m,
                nota = a.metaBoletos?.let { "Meta ${FormatoEquipo.entero(it)} · $acumulado" } ?: acumulado,
            )
        },
    )
    if (!a.hayVentas) {
        Texto("Este evento no tiene ventas en el periodo. Prueba con 30 días.", color = piel.tintaSuave)
    }
    val dias = rellenarDias(a.porDia, diasDelPeriodo(periodo, System.currentTimeMillis()))
    if (dias.size > 1 && a.hayVentas) {
        Carta {
            Texto("Ventas por día", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            BarrasPorDia(dias, color = piel.acento, pista = piel.borde, colorTexto = piel.tintaSuave)
        }
    }
    Carta {
        Texto("Embudo de venta", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
        FilaDato("Visitas a la ficha", FormatoEquipo.entero(a.embudo.visitas))
        FilaDato("Con boletos apartados", FormatoEquipo.entero(a.embudo.apartados))
        FilaDato("Órdenes iniciadas", FormatoEquipo.entero(a.embudo.ordenes))
        FilaDato("Órdenes pagadas", FormatoEquipo.entero(a.embudo.pagadas), fuerte = true)
    }
    if (a.porCanal.isNotEmpty()) {
        Carta {
            Texto("Por canal", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            RepartoConBarras(a.porCanal, piel.acento)
        }
    }
    if (a.porMetodo.isNotEmpty()) {
        Carta {
            Texto("Por método de pago", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            RepartoConBarras(a.porMetodo, piel.acento)
        }
    }
    if (a.porZona.isNotEmpty()) {
        Carta {
            Texto("Ventas por zona", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            RepartoConBarras(a.porZona, piel.acento)
        }
    }
    val ocupacion = (zonas.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    if (ocupacion.isNotEmpty()) {
        Carta {
            Texto("Ocupación por zona", tam = 14.sp, color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(Esp.S))
            Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
                ocupacion.take(12).forEach { z ->
                    Column(verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Texto(z.zona, Modifier.weight(1f).padding(end = Esp.S), peso = FontWeight.Medium, maxLineas = 2)
                            Texto(FormatoEquipo.pctSuave(z.vendidos, z.total), peso = FontWeight.SemiBold, maxLineas = 1, tabular = true)
                        }
                        BarraAvance((z.ocupacionPct / 100.0).toFloat(), mx.boletera.mobile.ui.v4.v4AcentoDelModulo())
                        val extra = if (z.apartados > 0) " · ${FormatoEquipo.entero(z.apartados)} apartados" else ""
                        Texto("${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.total)} vendidos$extra", tam = 12.sp, color = piel.tintaSuave, maxLineas = 2)
                    }
                }
                if (ocupacion.size > 12) Texto("y ${ocupacion.size - 12} zonas más", tam = 12.sp, color = piel.tintaSuave)
            }
        }
    }
}
