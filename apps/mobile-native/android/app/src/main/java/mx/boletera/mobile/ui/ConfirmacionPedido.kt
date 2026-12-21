package mx.boletera.mobile.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.PaymentAction
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.tnum

/**
 * El pedido ya se creó (SISTEMA-V2 §5.5): una sola idea por pantalla. Con tarjeta se abre el banco y aquí se espera; con
 * SPEI u OXXO se enseña la referencia para copiar. El botón dorado único es «Ir a mis boletos»: ahí aparecen en cuanto el
 * banco confirma el pago (la app no calcula ni adivina el pago; lo dice la API). Sin formulario: el pedido ya no se edita.
 */
@Composable
internal fun ConfirmacionDePedido(
    eventTitle: String,
    eventDetail: String,
    seatSummary: String,
    total: Double,
    accion: PaymentAction,
    onAbrirBanco: (String) -> Unit,
    onCopiar: (String) -> Unit,
    onIrBoletos: () -> Unit,
    onVolver: () -> Unit,
) {
    val bt = LocalBt.current
    val conBanco = !accion.redirectUrl.isNullOrBlank()
    // El pedido ya existe y el formulario no se edita: «atrás» (gesto o botón) lleva a Mis boletos, no a la ficha con lugares ya apartados.
    BackHandler(onBack = onIrBoletos)
    Box(Modifier.fillMaxSize().background(bt.canvas)) {
        ContenidoCentrado(maximo = Adaptable.AnchoForma) {
            Column(Modifier.fillMaxSize().statusBarsPadding()) {
                Row(Modifier.fillMaxWidth().padding(horizontal = Esp.S, vertical = Esp.S), verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(Alto.Toque).clip(CircleShape).background(bt.glass).border(1.dp, bt.hairline, CircleShape)
                            .clickable(role = Role.Button, onClickLabel = "Ir a mis boletos", onClick = onIrBoletos),
                        contentAlignment = Alignment.Center,
                    ) { Icon(Ph.ArrowLeft, contentDescription = "Ir a mis boletos", tint = bt.text1, modifier = Modifier.size(22.dp)) }
                }
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = Adaptable.Margen),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    Spacer(Modifier.height(Esp.M))
                    Box(
                        Modifier.size(72.dp).clip(CircleShape).background(bt.goldWash).border(1.5.dp, bt.gold, CircleShape),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(if (conBanco) Ph.Bank else Ph.Receipt, contentDescription = null, tint = bt.gold, modifier = Modifier.size(34.dp))
                    }
                    Text(
                        if (conBanco) "Termina el pago en tu banco" else "Pedido creado",
                        color = bt.text1,
                        style = BtLetra.Display.estilo,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(top = Esp.S).semantics { heading() },
                    )
                    Text(
                        if (conBanco) "Te abrimos el banco. Cuando termines, tus boletos aparecen en Mis boletos."
                        else "Paga con la referencia de abajo. En cuanto se acredite, tus boletos aparecen en Mis boletos.",
                        color = bt.text2,
                        style = BtLetra.Body.estilo,
                        textAlign = TextAlign.Center,
                    )

                    // Qué se compró: evento, fecha y lugar, boletos y total.
                    Column(
                        Modifier.fillMaxWidth().padding(top = Esp.M).clip(RoundedCornerShape(BtRadio.Lg)).background(bt.surface2)
                            .border(1.dp, bt.line, RoundedCornerShape(BtRadio.Lg)).padding(Esp.M),
                        verticalArrangement = Arrangement.spacedBy(Esp.Mini),
                    ) {
                        Text(eventTitle, color = bt.text1, style = BtLetra.Headline.estilo)
                        if (eventDetail.isNotBlank()) Text(eventDetail, color = bt.text2, style = BtLetra.Callout.estilo)
                        if (seatSummary.isNotBlank()) Text(seatSummary, color = bt.text2, style = BtLetra.Callout.estilo)
                        Row(Modifier.padding(top = Esp.S), verticalAlignment = Alignment.CenterVertically) {
                            Text("Total", color = bt.text2, style = BtLetra.Callout.estilo, modifier = Modifier.weight(1f))
                            Text(precio(total), color = bt.text1, style = BtLetra.Figure.estilo)
                        }
                    }

                    if (!accion.reference.isNullOrBlank() || !accion.clabe.isNullOrBlank()) {
                        Column(
                            Modifier.fillMaxWidth().clip(RoundedCornerShape(BtRadio.Lg)).background(bt.surface2)
                                .border(1.dp, bt.line, RoundedCornerShape(BtRadio.Lg)).padding(Esp.M),
                            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
                        ) {
                            Text("Referencia de pago", color = bt.text1, style = BtLetra.Headline.estilo)
                            accion.reference?.let { DatoCopiable("Referencia", it, onCopiar) }
                            accion.clabe?.let { DatoCopiable("CLABE", it, onCopiar) }
                            accion.concept?.let { Text("Concepto: $it", color = bt.text2, style = BtLetra.Caption.estilo) }
                        }
                    }
                    if (conBanco) {
                        BotonBT("Abrir de nuevo el banco", { onAbrirBanco(accion.redirectUrl.orEmpty()) }, estilo = EstiloBoton.Texto)
                    }
                    Spacer(Modifier.height(Esp.M))
                }
                Box(Modifier.fillMaxWidth().background(bt.glass)) {
                    Column {
                        Box(Modifier.fillMaxWidth().height(1.dp).background(bt.hairline))
                        Box(Modifier.padding(horizontal = Adaptable.Margen).padding(top = Esp.S, bottom = Esp.S + Esp.Mini)) {
                            BotonBT("Ir a mis boletos", onIrBoletos)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DatoCopiable(rotulo: String, valor: String, onCopiar: (String) -> Unit) {
    val bt = LocalBt.current
    Row(Modifier.fillMaxWidth().heightIn(min = Alto.Toque), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(rotulo, color = bt.text2, style = BtLetra.Caption.estilo)
            Text(valor, color = bt.goldText, style = BtLetra.BodyStrong.estilo.tnum())
        }
        Spacer(Modifier.width(Esp.S))
        Row(
            Modifier.heightIn(min = Alto.Toque).clip(RoundedCornerShape(BtRadio.Pill))
                .clickable(role = Role.Button, onClickLabel = "Copiar $rotulo") { onCopiar(valor) }.padding(horizontal = Esp.S),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Ph.Copy, contentDescription = null, tint = bt.text1, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(6.dp))
            Text("Copiar", color = bt.text1, style = BtLetra.BodyStrong.estilo)
        }
    }
}
