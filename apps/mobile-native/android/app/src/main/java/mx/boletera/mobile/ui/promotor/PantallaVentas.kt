package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Download
import androidx.compose.material.icons.outlined.Share
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.PromotorApi
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.eventShareUrl
import mx.boletera.mobile.data.nombreArchivoVentas
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.Anillo
import mx.boletera.mobile.ui.admin.BarraAvance
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.VentasPorDia
import mx.boletera.mobile.ui.compartirTexto

private val VerdeClaro = Color(0xFF6FE0A8)

/**
 * Ventas del evento: avance de venta, ingreso, cada zona, ventas por día y los botones
 * «Ventas en Excel» y «Compartir». Se refresca solo cada 30 s y al jalar.
 */
@Composable
internal fun VentasPantalla(
    resumen: Carga<ResumenEvento>,
    promotor: PromotorApi,
    snackbar: SnackbarHostState,
) {
    val piel = LocalPiel.current
    val scope = rememberCoroutineScope()
    PullTodo(
        refrescando = resumen.refrescando,
        alJalar = { scope.launch { resumen.cargar(conIndicador = true) } },
        modifier = Modifier.fillMaxSize(),
    ) {
        Column(
            Modifier
                .fillMaxSize()
                .background(piel.fondo)
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            CargaVista(
                carga = resumen,
                alReintentar = { scope.launch { resumen.cargar(conIndicador = true) } },
                esqueleto = {
                    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                        Esqueleto(Modifier.fillMaxWidth().height(230.dp), RoundedCornerShape(24.dp), oscuro = true)
                        Esqueleto(Modifier.fillMaxWidth().height(56.dp), RoundedCornerShape(16.dp))
                        Esqueleto(Modifier.fillMaxWidth().height(150.dp), RoundedCornerShape(20.dp))
                    }
                },
            ) { r -> ContenidoVentas(r, promotor, snackbar) }
        }
    }
}

@Composable
private fun ContenidoVentas(r: ResumenEvento, promotor: PromotorApi, snackbar: SnackbarHostState) {
    val piel = LocalPiel.current
    val t = r.totales
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        // Tarjeta verde oscuro: anillo de % vendido, vendidos y aforo, ingreso
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.destacado, RoundedCornerShape(24.dp))
                .padding(20.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Anillo(
                    progreso = if (t.capacidad > 0) t.vendidos.toFloat() / t.capacidad else 0f,
                    color = VerdeClaro,
                    pista = Color.White.copy(alpha = 0.16f),
                    modifier = Modifier.size(116.dp),
                    grosor = 12.dp,
                ) { Cifra("${t.porcentajeVendido} %", 28.sp, Color.White) }
                Spacer(Modifier.width(18.dp))
                Column(Modifier.weight(1f)) {
                    Texto("Vendidos", color = piel.sobreDestacado.copy(alpha = 0.8f), tam = 14.sp)
                    Cifra(FormatoEquipo.entero(t.vendidos), 38.sp, Color.White)
                    Texto(
                        "de ${FormatoEquipo.entero(t.capacidad)} boletos",
                        color = piel.sobreDestacado,
                        tam = 14.sp,
                        tabular = true,
                    )
                    Texto(
                        "Disponibles ${FormatoEquipo.entero(t.disponibles)}",
                        color = piel.sobreDestacado.copy(alpha = 0.8f),
                        tam = 13.sp,
                        tabular = true,
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            Box(Modifier.fillMaxWidth().height(1.dp).background(Color.White.copy(alpha = 0.16f)))
            Spacer(Modifier.height(14.dp))
            Texto("Ingreso de boletos", color = piel.sobreDestacado.copy(alpha = 0.8f), tam = 14.sp)
            Cifra(FormatoEquipo.pesos(t.ingresoBoletos), 34.sp, Color.White)
        }

        AccionesDeVentas(r, promotor, snackbar)

        // Por zona
        Texto("Por zona", peso = FontWeight.SemiBold, tam = 17.sp)
        if (r.zonas.isEmpty()) {
            Carta { Texto("Este evento todavía no tiene zonas a la venta.", color = piel.tintaSuave) }
        } else {
            Carta {
                r.zonas.forEachIndexed { i, z ->
                    if (i > 0) Divisor(Modifier.padding(vertical = 12.dp))
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Texto(z.nombre, peso = FontWeight.SemiBold, tam = 16.sp, maxLineas = 1)
                            Texto(
                                "${FormatoEquipo.pesos(z.precio)} c/u",
                                color = piel.tintaSuave,
                                tam = 13.sp,
                                tabular = true,
                            )
                        }
                        Spacer(Modifier.width(12.dp))
                        Texto(FormatoEquipo.pesos(z.ingreso), peso = FontWeight.Bold, tabular = true, maxLineas = 1)
                    }
                    Spacer(Modifier.height(8.dp))
                    BarraAvance(z.avance, VerdePromotor)
                    Spacer(Modifier.height(4.dp))
                    Texto(
                        "${FormatoEquipo.entero(z.vendidos)} de ${FormatoEquipo.entero(z.capacidad)} · " +
                            "${FormatoEquipo.porcentaje(z.vendidos, z.capacidad)} %",
                        color = piel.tintaSuave,
                        tam = 12.sp,
                        tabular = true,
                    )
                }
            }
        }

        // Por día
        Texto("Ventas por día", peso = FontWeight.SemiBold, tam = 17.sp)
        VentasPorDia(r, VerdePromotor)
        Spacer(Modifier.height(8.dp))
    }
}

/** «Ventas en Excel» (baja el CSV a Descargas) y «Compartir» (el enlace público del evento). */
@Composable
private fun AccionesDeVentas(r: ResumenEvento, promotor: PromotorApi, snackbar: SnackbarHostState) {
    val piel = LocalPiel.current
    val contexto = LocalContext.current
    val scope = rememberCoroutineScope()
    var bajando by remember(r.id) { mutableStateOf(false) }

    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
        Button(
            onClick = {
                if (bajando) return@Button
                bajando = true
                scope.launch {
                    try {
                        val bytes = promotor.ventasCsv(r.id)
                        val archivo = guardarCsvEnDescargas(
                            contexto,
                            nombreArchivoVentas(r.slug ?: r.titulo, System.currentTimeMillis()),
                            bytes,
                        )
                        val abrir = archivo.uri
                        val res = snackbar.showSnackbar(
                            message = "Listo: ${archivo.nombre} quedó en ${archivo.dondeQuedo}.",
                            actionLabel = if (abrir != null) "Abrir" else null,
                            duration = SnackbarDuration.Long,
                        )
                        if (res == SnackbarResult.ActionPerformed && abrir != null && !abrirCsv(contexto, abrir)) {
                            snackbar.showSnackbar("No hay una app para abrir hojas de cálculo. Búscalo en Descargas.")
                        }
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Throwable) {
                        val error = clasificarError(e)
                        snackbar.showSnackbar(
                            if (error is ErrorEquipo.SinSenal) "Sin señal. No se pudo bajar el archivo."
                            else error.mensaje,
                        )
                    } finally {
                        bajando = false
                    }
                }
            },
            modifier = Modifier.weight(1f).heightIn(min = 56.dp),
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.buttonColors(containerColor = piel.acento, contentColor = piel.sobreAcento),
        ) {
            if (bajando) {
                CircularProgressIndicator(Modifier.size(20.dp), color = piel.sobreAcento, strokeWidth = 2.dp)
            } else {
                Icon(Icons.Outlined.Download, contentDescription = null)
            }
            Spacer(Modifier.width(8.dp))
            Text("Ventas en Excel", fontSize = 15.sp, fontFamily = Fuentes.Texto, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
        OutlinedButton(
            onClick = {
                val slug = r.slug
                val cuando = FormatoEquipo.fechaEvento(r.empieza)
                val texto = listOf(r.titulo, cuando, r.lugar).filter { it.isNotBlank() }.joinToString(" · ") +
                    (if (slug != null) "\n" + eventShareUrl(BuildConfig.WEB_BASE_URL, slug) else "")
                compartirTexto(contexto, r.titulo, texto)
            },
            modifier = Modifier.heightIn(min = 56.dp),
            shape = RoundedCornerShape(16.dp),
            colors = ButtonDefaults.outlinedButtonColors(contentColor = piel.tinta),
        ) {
            Icon(Icons.Outlined.Share, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text("Compartir", fontSize = 15.sp, fontFamily = Fuentes.Texto, fontWeight = FontWeight.SemiBold, maxLines = 1)
        }
    }
}
