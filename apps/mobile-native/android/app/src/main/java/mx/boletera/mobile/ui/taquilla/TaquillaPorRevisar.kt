package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.AccionPorRevisar
import mx.boletera.mobile.data.FilaPorRevisar
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.VentaSinSenal
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.data.filaPorRevisar
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Fuentes
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono

/*
 * «Por revisar» (Corte): las ventas guardadas sin señal que el servidor NO aceptó. El cliente ya pagó en efectivo, así que ninguna
 * se descarta en silencio: cada una enseña quién, cuánto, a qué hora y qué hacer, y solo se quita con la acción del cajero
 * (devolver el efectivo, confirmar el total nuevo o resolverla con el cliente). Los textos salen de `TaquillaCola.kt` /
 * `TaquillaConflictos.kt` (los mismos del iPhone y la web).
 */

/**
 * La sección de «Por revisar». Vacía no se dibuja. Va ARRIBA del resumen del Corte y con el aviso de «por enviar»: cerrar el turno
 * como «todo en orden» con una venta por revisar no es posible (el botón se apaga y aquí se dice por qué).
 */
@Composable
internal fun SeccionPorRevisar(vm: TaquillaViewModel, modifier: Modifier = Modifier) {
    val ventas = vm.ventasPorRevisar
    if (ventas.isEmpty()) return
    // El gerente pudo resolver alguna desde el panel: se pregunta al abrir la sección.
    LaunchedEffect(Unit) { vm.revisarPorRevisar() }
    val c = LocalV4.current
    val piel = LocalPiel.current
    // La venta cuyo «Ya devolví» / «Ya la resolví» espera su confirmación de una línea.
    var preguntando by remember { mutableStateOf<FilaPorRevisar?>(null) }
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Texto(
                "Por revisar",
                tamano = 22.sp,
                peso = FontWeight.Bold,
                fuente = V4Fuentes.Ancho,
                modifier = Modifier.semantics { heading() },
            )
            V4Insignia(ventas.size.toString(), V4Tono.Error)
        }
        Texto(VentaSinSenal.textoNoCerrarPorRevisar(ventas.size), color = piel.peligro, peso = FontWeight.SemiBold)
        ventas.forEach { v ->
            val fila = remember(v) { filaPorRevisar(v) }
            val reenviando = vm.reenviandoPorRevisar == fila.clientSaleId
            TarjetaPorRevisar(
                fila = fila,
                reenviando = reenviando,
                ocupado = vm.reenviandoPorRevisar != null,
                error = vm.errorPorRevisar?.takeIf { it.first == fila.clientSaleId }?.second,
                onAccion = {
                    when (fila.accion) {
                        // El botón ya dice qué pasa («Confirmar $340.00 y enviar»): no hace falta otra pregunta.
                        AccionPorRevisar.CONFIRMAR_Y_ENVIAR -> vm.confirmarYEnviarPorRevisar(fila.clientSaleId)
                        // «En proceso»: se reenvía la misma venta; nunca pasa por la pregunta que la quita de la lista.
                        AccionPorRevisar.REINTENTAR_AHORA -> vm.reintentarAhora(fila.clientSaleId)
                        else -> preguntando = fila
                    }
                },
            )
        }
    }
    preguntando?.let { fila ->
        // Una línea y dos botones: quitar una venta de la lista no se hace de un toque. La venta sigue en la lista si se cancela.
        HojaInferior(
            onCerrar = { preguntando = null },
            pie = {
                PieDeAccion(
                    textoPrincipal = fila.etiqueta,
                    onPrincipal = {
                        vm.resolverPorRevisar(fila.clientSaleId)
                        preguntando = null
                    },
                    onCancelar = { preguntando = null },
                )
            },
        ) {
            Texto(
                fila.pregunta.orEmpty(),
                tamano = 22.sp,
                peso = FontWeight.Bold,
                fuente = V4Fuentes.Ancho,
                modifier = Modifier.padding(top = 8.dp, bottom = 4.dp).semantics { heading() },
            )
            Texto("${fila.cliente} · ${dinero(fila.monto)}", color = c.tx2)
        }
    }
}

@Composable
private fun TarjetaPorRevisar(
    fila: FilaPorRevisar,
    reenviando: Boolean,
    ocupado: Boolean,
    error: String?,
    onAccion: () -> Unit,
) {
    val c = LocalV4.current
    val piel = LocalPiel.current
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        // Quién, cuánto y a qué hora: con esto el cajero reconoce a la persona sin abrir nada.
        Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Texto(fila.cliente, tamano = 18.sp, peso = FontWeight.Bold, maxLineas = 2)
                val detalle = listOf(FormatoEquipo.horaMx24(fila.horaMs), fila.resumen).filter { it.isNotBlank() }.joinToString(" · ")
                Texto(detalle, color = c.tx2, tamano = 16.sp, maxLineas = 2)
            }
            Monto(dinero(fila.monto), color = c.tx, tamano = 26.sp, alineacion = TextAlign.End)
        }
        Spacer(Modifier.height(12.dp))
        // Qué hacer: la frase del contrato, con su ícono de aviso.
        Row(
            Modifier
                .fillMaxWidth()
                .background(c.warnBg, RoundedCornerShape(V4Dim.RMd))
                .padding(horizontal = 14.dp, vertical = 12.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            V4Icono(V4Gl.WarningFill, c.warn, tam = 22.dp)
            Texto(fila.consejo, color = c.tx, modifier = Modifier.weight(1f))
        }
        // Falla del último intento (sin señal, servidor ocupado): la venta sigue guardada y el mismo botón es «Reintentar».
        if (error != null) {
            Spacer(Modifier.height(10.dp))
            Texto(error, color = piel.peligro, peso = FontWeight.SemiBold)
        }
        Spacer(Modifier.height(12.dp))
        BotonGrande(
            texto = if (error != null && fila.accion == AccionPorRevisar.CONFIRMAR_Y_ENVIAR) "Reintentar: ${fila.etiqueta}" else fila.etiqueta,
            onClick = onAccion,
            habilitado = !ocupado || reenviando,
            cargando = reenviando,
            alto = 56.dp,
        )
    }
}
