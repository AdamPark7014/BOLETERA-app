package mx.boletera.mobile.ui.comprador

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.ApiClient
import mx.boletera.mobile.data.MembresiaPendiente
import mx.boletera.mobile.data.MembresiaPropia
import mx.boletera.mobile.data.MisMembresias
import mx.boletera.mobile.data.SessionStore
import mx.boletera.mobile.data.etiquetaDeEstadoDeMembresia
import mx.boletera.mobile.data.etiquetaDePeriodoDeMembresia
import mx.boletera.mobile.data.fechaDeVencimiento
import mx.boletera.mobile.data.lineaDeVigencia
import mx.boletera.mobile.data.ofreceRenovar
import mx.boletera.mobile.data.parseMisMembresias
import mx.boletera.mobile.data.resumenDeBeneficios
import mx.boletera.mobile.ui.BtLetra
import mx.boletera.mobile.ui.BtRadio
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.openCustomTab

/*
 * Mis membresías en el Perfil (paridad con /membresias de la web). Lee `GET memberships/mine`: plan, vigencia y beneficios de cada
 * membresía, y un pago pendiente si hay uno. Como el resto de las secciones del Perfil se sostiene sola y no ocupa lugar si la
 * persona no tiene ninguna. Comprar o renovar se hace en la web de la tienda (se abre en una pestaña del navegador), que ya trae el
 * pago; la app no lo calcula: el API dice si se puede renovar.
 */
@Composable
fun SeccionMembresias(modifier: Modifier = Modifier) {
    val bt = LocalBt.current
    val contexto = LocalContext.current
    val api = remember { ApiClient(SessionStore(contexto)) }
    var datos by remember { mutableStateOf<MisMembresias?>(null) }

    LaunchedEffect(Unit) {
        datos = try {
            parseMisMembresias(api.get("memberships/mine"))
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            null
        }
    }

    val d = datos?.takeUnless { it.vacio } ?: return
    val ahora = System.currentTimeMillis()
    val web = BuildConfig.WEB_BASE_URL.trimEnd('/')
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Text("Mis membresías", style = BtLetra.Headline.estilo, color = bt.text1, modifier = Modifier.semantics { heading() })
        d.pendientes.forEach { p -> PagoPendienteDeMembresia(p) { openCustomTab(contexto, "$web/membresias/pago/${p.publicId}") } }
        d.membresias.forEach { m -> TarjetaDeMembresia(m, ahora) { openCustomTab(contexto, "$web/membresias") } }
    }
}

@Composable
private fun PagoPendienteDeMembresia(p: MembresiaPendiente, onTerminar: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Lg)
    Column(
        Modifier.fillMaxWidth().clip(forma).background(bt.goldWash).border(1.dp, bt.gold, forma).padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.Mini),
    ) {
        Text("Falta terminar el pago de ${p.plan}", style = BtLetra.BodyStrong.estilo, color = bt.text1)
        val hasta = fechaDeVencimiento(p.vence)
        if (hasta.isNotEmpty()) Text("Tu lugar queda apartado hasta el $hasta.", style = BtLetra.Callout.estilo, color = bt.text2)
        BotonBT("Terminar el pago", onTerminar, modifier = Modifier.padding(top = Esp.S), estilo = EstiloBoton.Secundario)
    }
}

@Composable
private fun TarjetaDeMembresia(m: MembresiaPropia, ahora: Long, onRenovar: () -> Unit) {
    val bt = LocalBt.current
    val forma = RoundedCornerShape(BtRadio.Lg)
    val color = if (m.activa) bt.goldText else bt.text3
    Column(
        Modifier.fillMaxWidth().clip(forma).background(bt.surface2).border(1.dp, bt.line, forma).padding(Esp.M),
        verticalArrangement = Arrangement.spacedBy(Esp.Mini),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(m.plan, style = BtLetra.BodyStrong.estilo, color = bt.text1, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
            Text(etiquetaDeEstadoDeMembresia(m.estado), style = BtLetra.Caption.estilo, color = color, modifier = Modifier.padding(start = Esp.S))
        }
        val quien = listOf(m.organizacion, etiquetaDePeriodoDeMembresia(m.periodo)).filter { it.isNotBlank() }.joinToString(" · ")
        if (quien.isNotEmpty()) Text(quien, style = BtLetra.Callout.estilo, color = bt.text2, maxLines = 2, overflow = TextOverflow.Ellipsis)
        val vigencia = lineaDeVigencia(m, ahora)
        if (vigencia.isNotEmpty()) Text(vigencia, style = BtLetra.Callout.estilo, color = if (m.activa) bt.text1 else bt.text2)
        val (beneficios, mas) = resumenDeBeneficios(m.beneficios)
        if (beneficios.isNotEmpty()) {
            Text(
                "Incluye " + beneficios.joinToString(", ") + if (mas > 0) " y $mas más." else ".",
                style = BtLetra.Caption.estilo,
                color = bt.text2,
                maxLines = 3,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.padding(top = Esp.Mini),
            )
        }
        if (ofreceRenovar(m)) {
            BotonBT("Renovar", onRenovar, modifier = Modifier.padding(top = Esp.S), estilo = EstiloBoton.Secundario)
        }
    }
}
