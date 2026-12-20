package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.FaseDelShow
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.WalletEvent
import mx.boletera.mobile.data.WalletTicket
import mx.boletera.mobile.data.enModoDiaDelShow
import mx.boletera.mobile.data.faseDelShow
import mx.boletera.mobile.data.intervaloDeLaCuenta
import mx.boletera.mobile.data.lineaDeAcceso
import mx.boletera.mobile.data.textoCuentaRegresiva
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.BtTemas
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.abrirEnCalendario
import mx.boletera.mobile.ui.comun.abrirEnMapa
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum

/**
 * La hora «ahora» que late sola: cada segundo en la última hora antes del evento y cada 20 s antes de eso. Se detiene cuando
 * el evento ya terminó. Un solo reloj por pantalla: el pase y la franja lo comparten.
 */
@Composable
fun rememberAhoraDelShow(inicioMs: Long?): Long {
    var ahora by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(inicioMs) {
        while (true) {
            ahora = System.currentTimeMillis()
            val resto = (inicioMs ?: return@LaunchedEffect) - ahora
            if (faseDelShow(ahora, inicioMs, null) == FaseDelShow.Terminado) return@LaunchedEffect
            delay(intervaloDeLaCuenta(resto))
        }
    }
    return ahora
}

/**
 * Lo que la persona necesita saber del evento de su boleto, en el cuerpo del pase: la cuenta regresiva en vivo, y desde el día
 * de antes (modo día del show) las puertas, su puerta y «Cómo llegar». «Añadir al calendario» y «Cómo llegar» van siempre.
 * Su letra es la del pase (siempre Noche).
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun FranjaDelShow(evento: WalletEvent, boleto: WalletTicket, modifier: Modifier = Modifier, onTitular: (() -> Unit)? = null) {
    val n = BtTemas.Noche
    val contexto = LocalContext.current
    val inicio = remember(evento.startsAt) { FormatoEquipo.parseInstante(evento.startsAt) } ?: return
    val puertas = remember(evento.doorsAt) { FormatoEquipo.parseInstante(evento.doorsAt) }
    val ahora = rememberAhoraDelShow(inicio)
    val fase = faseDelShow(ahora, inicio, puertas)
    if (fase == FaseDelShow.Terminado) return
    val resto = inicio - ahora
    val cuenta = textoCuentaRegresiva(resto) ?: "Ya empezó"
    val acceso = lineaDeAcceso(
        fase,
        puertas?.takeIf { it < inicio }?.let { FormatoEquipo.horaMx(it) },
        FormatoEquipo.horaMx(inicio),
    )
    val modoShow = enModoDiaDelShow(fase)
    val puerta = boleto.gate?.takeIf { it.isNotBlank() }
    val lugar = evento.venue?.takeIf { it.isNotBlank() }

    Column(modifier.fillMaxWidth().padding(top = Esp.S + Esp.Mini), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            // Late cada segundo: a TalkBack se le da un texto que solo cambia por minutos.
            modifier = Modifier.semantics {
                contentDescription = if (resto in 1 until 3_600_000L) "Falta menos de una hora para el evento" else cuenta
            },
        ) {
            Icon(Ph.ClockCountdown, null, tint = n.gold, modifier = Modifier.size(20.dp))
            Spacer(Modifier.size(Esp.S))
            Text(cuenta, color = n.gold, style = BtLetra.BodyStrong.estilo.tnum(), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (acceso != null) Text(acceso, color = n.text2, style = BtLetra.Callout.estilo, maxLines = 3, overflow = TextOverflow.Ellipsis)
        if (modoShow && puerta != null) {
            Text("Entra por la puerta $puerta", color = n.text1, style = BtLetra.BodyStrong.estilo.seminegrita(), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        FlowRow(
            Modifier.padding(top = Esp.S),
            horizontalArrangement = Arrangement.spacedBy(Esp.S),
            verticalArrangement = Arrangement.spacedBy(Esp.S),
        ) {
            // Etiquetas cortas para que las tres quepan en UN renglón y el QR se vea sin bajar; TalkBack lee la acción completa.
            FichaDeAccion("Calendario", Ph.CalendarPlus, "Añadir al calendario") { abrirEnCalendario(contexto, evento.title, lugar, inicio) }
            if (lugar != null) FichaDeAccion("Cómo llegar", Ph.NavigationArrow, "Cómo llegar al lugar") { abrirEnMapa(contexto, lugar) }
            if (onTitular != null) {
                val sinNombre = boleto.holderName.isNullOrBlank()
                FichaDeAccion(if (sinNombre) "Nombre" else "Titular", Ph.IdentificationCard, if (sinNombre) "Poner nombre al boleto" else "Cambiar titular del boleto", onClick = onTitular)
            }
        }
    }
}

/** Botón chico de vidrio con ícono dorado y letra del pase; 48 dp de alto táctil. */
@Composable
private fun FichaDeAccion(texto: String, icono: ImageVector, descripcion: String, onClick: () -> Unit) {
    val n = BtTemas.Noche
    Row(
        Modifier
            .heightIn(min = 48.dp)
            .clip(RoundedCornerShape(50))
            .background(n.glass)
            .border(1.dp, n.hairline, RoundedCornerShape(50))
            .clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = descripcion }
            .padding(horizontal = Esp.S + Esp.Mini, vertical = Esp.S),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(icono, null, tint = n.gold, modifier = Modifier.size(20.dp))
        Spacer(Modifier.size(Esp.S))
        Text(texto, color = n.text1, style = BtLetra.Callout.estilo.seminegrita(), maxLines = 2)
    }
}
