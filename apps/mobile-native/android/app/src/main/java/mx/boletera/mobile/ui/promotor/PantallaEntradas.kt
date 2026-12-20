package mx.boletera.mobile.ui.promotor

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.runtime.Composable
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.DiaPuerta
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.Anillo
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.EstadoVacio
import mx.boletera.mobile.ui.admin.FilaDato
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.TituloSeccion
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio

/**
 * Entradas: cuántas personas ya pasaron por la puerta y cuántas entraron en la última hora.
 * Es el conteo de boletos escaneados en el acceso (`totals.checkedIn` y `checkedInLastHour`).
 */
@Composable
internal fun EntradasPantalla(
    resumen: Carga<ResumenEvento>,
    encabezado: @Composable () -> Unit = {},
    scroll: androidx.compose.foundation.ScrollState = rememberScrollState(),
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
                .verticalScroll(scroll)
                .padding(horizontal = Esp.Margen)
                .padding(top = Esp.S, bottom = Esp.L),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            encabezado()
            CargaVista(
                carga = resumen,
                alReintentar = { scope.launch { resumen.cargar(conIndicador = true) } },
                esqueleto = {
                    Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
                        Esqueleto(Modifier.fillMaxWidth().height(264.dp), RoundedCornerShape(Radio.Tarjeta), oscuro = true)
                        Esqueleto(Modifier.fillMaxWidth().height(96.dp), RoundedCornerShape(Radio.Tarjeta))
                    }
                },
            ) { r -> ContenidoEntradas(r) }
        }
    }
}

/** El anillo crece con la letra (hasta 1.5×) para que la cifra de dentro no toque el aro (capataz r3, P3-G4). */
internal fun ladoDelAnillo(fontScale: Float): Float = 176f * fontScale.coerceIn(1f, 1.5f)

/**
 * El lado del anillo que de verdad se dibuja: el de [ladoDelAnillo] con tope en dp (200 vertical, 152 acostado). A 2.0 el anillo de
 * 264 dp empujaba «personas dentro» debajo del pliegue y la primera pantalla era un número sin rótulo (A6-PROMOTOR-07).
 */
internal fun ladoDelAnilloAcotado(fontScale: Float, apaisado: Boolean): Float =
    minOf(ladoDelAnillo(fontScale), if (apaisado) 152f else 200f)

/** Tamaño en sp de la cifra del anillo de [lado] dp: 48 como mucho y el que haga falta para que quepa en el 80 % del aro. */
internal fun tamCifraDelAnilloEn(lado: Float, caracteres: Int, fontScale: Float): Float {
    val escala = fontScale.coerceAtLeast(1f)
    return minOf(48f, lado * 0.8f / (0.56f * caracteres.coerceAtLeast(1) * escala))
}

/** Tamaño en sp de la cifra del anillo: 48 como mucho y el que haga falta para que quepa en el 80 % del aro, con la letra del sistema. */
internal fun tamCifraDelAnillo(caracteres: Int, fontScale: Float): Float =
    tamCifraDelAnilloEn(ladoDelAnillo(fontScale), caracteres, fontScale)

@Composable
private fun ContenidoEntradas(r: ResumenEvento) {
    val piel = LocalPiel.current
    val t = r.totales
    if (t.vendidos == 0) {
        Carta {
            EstadoVacio(
                icono = Icons.Outlined.ConfirmationNumber,
                titulo = "Todavía no hay boletos vendidos",
                frase = "Cuando se venda el primero, aquí verás cuántas personas van entrando.",
                color = VerdePromotor,
            )
        }
        return
    }
    val porEntrar = (t.vendidos - t.adentro).coerceAtLeast(0)
    val fontScale = LocalDensity.current.fontScale
    // Acostado (menos de 480 dp de alto) el anillo va a la izquierda y las cifras a la derecha: la primera pantalla ya trae el rótulo.
    val apaisado = LocalConfiguration.current.screenHeightDp < 480
    Column(verticalArrangement = Arrangement.spacedBy(Esp.M)) {
        val anillo: @Composable () -> Unit = {
            val lado = ladoDelAnilloAcotado(fontScale, apaisado)
            Anillo(
                progreso = t.adentro.toFloat() / t.vendidos,
                color = MentaPromotor,
                pista = Color.White.copy(alpha = 0.16f),
                modifier = Modifier.size(lado.dp),
                grosor = 14.dp,
            ) {
                // Dentro del anillo solo la cifra; la etiqueta va debajo, centrada, y con letra grande ya no se encima
                // sobre el trazo (capataz r3, P3-G4). La cifra se encoge para no tocar el aro con cinco dígitos.
                val cifra = FormatoEquipo.entero(t.adentro)
                Cifra(cifra, tamCifraDelAnilloEn(lado, cifra.length, fontScale).sp, Color.White, maxLineas = 1)
            }
        }
        val alineacion = if (apaisado) androidx.compose.ui.text.style.TextAlign.Start else androidx.compose.ui.text.style.TextAlign.Center
        val rotulos: @Composable () -> Unit = {
            Texto(
                "personas dentro",
                color = piel.sobreDestacado,
                tam = 14.sp,
                alineacion = alineacion,
                modifier = Modifier.fillMaxWidth(),
                maxLineas = 2,
            )
            Spacer(Modifier.height(Esp.Mini))
            Texto(
                "${FormatoEquipo.pctSuave(t.adentro, t.vendidos).replace(' ', '\u00A0')} de los ${FormatoEquipo.entero(t.vendidos)} boletos vendidos",
                color = piel.sobreDestacado,
                tam = 14.sp,
                tabular = true,
                alineacion = alineacion,
                modifier = Modifier.fillMaxWidth(),
                maxLineas = 3,
            )
        }
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.destacado, RoundedCornerShape(Radio.Tarjeta))
                .padding(vertical = Esp.L, horizontal = Esp.L),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            if (apaisado) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.L)) {
                    anillo()
                    Column(Modifier.weight(1f)) { rotulos() }
                }
            } else {
                anillo()
                Spacer(Modifier.height(Esp.S + Esp.Mini))
                rotulos()
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S + 4.dp)) {
            // El color es del tipo de dato, no del valor: con 0 entradas en la hora no es una buena noticia (PR-A4-18).
            Dato(
                "Última hora",
                if (t.adentroUltimaHora > 0) "+${FormatoEquipo.entero(t.adentroUltimaHora)}" else "0",
                if (t.adentroUltimaHora > 0) VerdePromotor else piel.tintaSuave,
                Modifier.weight(1f),
            )
            Dato("Por entrar", FormatoEquipo.entero(porEntrar), piel.tinta, Modifier.weight(1f))
        }
        if (t.adentro == 0) {
            Texto("Todavía no entra nadie.", color = piel.tintaSuave, tam = 14.sp)
        }
        // Un evento de varias fechas se lee día por día; sin lecturas todavía, la sección no aparece.
        if (r.puerta.isNotEmpty()) PuertaPorDia(r.puerta)
    }
}

/**
 * «Puerta por día»: por cada fecha, cuántos entraron, cuántos salieron y cuántos quedan adentro (entradas menos
 * salidas, nunca menos de cero; el reingreso cuenta como entrada). Las cifras las cuenta el API (`door`).
 * Con letra grande los tres datos se apilan en renglones para que ninguna etiqueta se corte.
 */
@Composable
private fun PuertaPorDia(puerta: List<DiaPuerta>) {
    val piel = LocalPiel.current
    // Desde 1.15× tres columnas de ~90 dp ya no dan para cinco cifras: se apilan.
    val apilado = LocalDensity.current.fontScale >= 1.15f
    TituloSeccion("Puerta por día")
    Carta {
        puerta.forEachIndexed { i, d ->
            if (i > 0) Divisor(Modifier.padding(vertical = Esp.S + 4.dp))
            Texto(FormatoEquipo.diaCorto(d.dia), peso = FontWeight.SemiBold, maxLineas = 1)
            Spacer(Modifier.height(Esp.S))
            if (apilado) {
                FilaDato("Entraron", FormatoEquipo.entero(d.entradas))
                FilaDato("Salieron", FormatoEquipo.entero(d.salidas))
                FilaDato("Adentro", FormatoEquipo.entero(d.adentro), fuerte = true, colorValor = VerdePromotor)
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    CifraDePuerta("Entraron", d.entradas, piel.tinta, Modifier.weight(1f))
                    CifraDePuerta("Salieron", d.salidas, piel.tinta, Modifier.weight(1f))
                    CifraDePuerta("Adentro", d.adentro, VerdePromotor, Modifier.weight(1f))
                }
            }
        }
    }
}

@Composable
private fun CifraDePuerta(etiqueta: String, valor: Int, color: Color, modifier: Modifier) {
    Column(modifier) {
        Cifra(FormatoEquipo.entero(valor), 24.sp, color)
        Texto(etiqueta, color = LocalPiel.current.tintaSuave, tam = 14.sp, maxLineas = 1)
    }
}

@Composable
private fun Dato(etiqueta: String, valor: String, color: Color, modifier: Modifier) {
    val piel = LocalPiel.current
    Carta(modifier = modifier) {
        Texto(etiqueta, color = piel.tintaSuave, tam = 14.sp)
        Cifra(valor, 28.sp, color, peso = FontWeight.Bold)
    }
}
