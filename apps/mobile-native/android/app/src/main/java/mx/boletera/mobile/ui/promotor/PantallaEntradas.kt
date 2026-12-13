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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.Anillo
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.EstadoVacio
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.Texto

/**
 * Entradas: cuántas personas ya pasaron por la puerta y cuántas entraron en la última hora.
 * Es el conteo de boletos escaneados en el acceso (`totals.checkedIn` y `checkedInLastHour`).
 */
@Composable
internal fun EntradasPantalla(resumen: Carga<ResumenEvento>) {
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
                        Esqueleto(Modifier.fillMaxWidth().height(250.dp), RoundedCornerShape(24.dp), oscuro = true)
                        Esqueleto(Modifier.fillMaxWidth().height(96.dp), RoundedCornerShape(20.dp))
                    }
                },
            ) { r -> ContenidoEntradas(r) }
        }
    }
}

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
                color = AzulEntradas,
            )
        }
        return
    }
    val porEntrar = (t.vendidos - t.adentro).coerceAtLeast(0)
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.destacado, RoundedCornerShape(24.dp))
                .padding(vertical = 24.dp, horizontal = 20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Anillo(
                progreso = t.adentro.toFloat() / t.vendidos,
                color = Color(0xFF7CC0F5),
                pista = Color.White.copy(alpha = 0.16f),
                modifier = Modifier.size(176.dp),
                grosor = 14.dp,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Cifra(FormatoEquipo.entero(t.adentro), 48.sp, Color.White)
                    Texto("personas dentro", color = piel.sobreDestacado, tam = 14.sp)
                }
            }
            Spacer(Modifier.height(14.dp))
            Texto(
                "${FormatoEquipo.porcentaje(t.adentro, t.vendidos)} % de los ${FormatoEquipo.entero(t.vendidos)} boletos vendidos",
                color = piel.sobreDestacado,
                tam = 14.sp,
                tabular = true,
            )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Dato("Última hora", "+${FormatoEquipo.entero(t.adentroUltimaHora)}", AzulEntradas, Modifier.weight(1f))
            Dato("Por entrar", FormatoEquipo.entero(porEntrar), piel.tinta, Modifier.weight(1f))
        }
        if (t.adentro == 0) {
            Texto(
                "Todavía no entra nadie. Verás aquí el conteo conforme escaneen los boletos en la puerta.",
                color = piel.tintaSuave,
                tam = 14.sp,
            )
        } else {
            Texto(
                "Cuenta los boletos ya escaneados en la puerta. Se actualiza solo cada 30 segundos.",
                color = piel.tintaSuave,
                tam = 13.sp,
            )
        }
    }
}

@Composable
private fun Dato(etiqueta: String, valor: String, color: Color, modifier: Modifier) {
    val piel = LocalPiel.current
    Carta(modifier = modifier) {
        Texto(etiqueta, color = piel.tintaSuave, tam = 14.sp)
        Cifra(valor, 36.sp, color, peso = FontWeight.Bold)
    }
}
