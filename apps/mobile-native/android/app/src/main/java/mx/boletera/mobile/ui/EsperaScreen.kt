package mx.boletera.mobile.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.FallaEspera
import mx.boletera.mobile.data.WaitlistClaim
import mx.boletera.mobile.data.cantidadDeEspera
import mx.boletera.mobile.data.destinoDeEspera
import mx.boletera.mobile.data.segundosRestantes
import mx.boletera.mobile.data.tiempoRestanteTexto
import mx.boletera.mobile.ui.comprador.Adaptable
import mx.boletera.mobile.ui.comprador.BarraTitulo
import mx.boletera.mobile.ui.comprador.ContenidoCentrado
import mx.boletera.mobile.ui.comprador.EsqueletoFilas
import mx.boletera.mobile.ui.comprador.MensajeEstado
import mx.boletera.mobile.ui.comprador.diaYHora
import mx.boletera.mobile.ui.comprador.precio
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.negrita
import mx.boletera.mobile.ui.comun.tnum

/** Tiempo que queda por debajo del cual el reloj se pone en rojo (igual que la web: 2 minutos). */
private const val AVISO_SEGUNDOS = 120

/**
 * Aviso de la lista de espera («se liberó tu lugar»). Dice qué evento, cuántos boletos y cuánto tiempo hay, y lleva a
 * la ficha del evento con esa zona y esa cantidad ya elegidas: la compra es la de siempre, con «¿Quiénes van?»
 * (adulto, niño, INAPAM…) y el precio de cada tipo que cotiza el API. Estados: cargando, enlace que no existe,
 * turno vencido, sin señal y error con «Reintentar».
 */
@Composable
fun WaitlistClaimScreen(
    claim: WaitlistClaim?,
    cargando: Boolean,
    falla: FallaEspera?,
    onComprar: (destino: String) -> Unit,
    onReintentar: () -> Unit,
    onVerCartelera: () -> Unit,
    onVolver: () -> Unit,
) {
    val piel = LocalPiel.current
    Box(Modifier.fillMaxSize().background(piel.fondo)) {
        ContenidoCentrado(maximo = Adaptable.AnchoForma) {
            Column(Modifier.fillMaxSize()) {
                BarraTitulo(
                    "Lista de espera",
                    onVolver = onVolver,
                    compacto = LocalConfiguration.current.screenHeightDp < 480,
                )
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState())
                        .padding(horizontal = Adaptable.Margen, vertical = Esp.S).padding(bottom = Esp.L),
                    verticalArrangement = Arrangement.spacedBy(Esp.M),
                ) {
                    when {
                        cargando -> EsqueletoFilas(1)
                        falla != null -> FallaDeEspera(falla, onReintentar, onVerCartelera)
                        claim == null -> FallaDeEspera(FallaEspera.NoEncontrada, onReintentar, onVerCartelera)
                        else -> AvisoListo(claim, onComprar, onVerCartelera)
                    }
                }
            }
        }
    }
}

@Composable
private fun FallaDeEspera(falla: FallaEspera, onReintentar: () -> Unit, onVerCartelera: () -> Unit) {
    when (falla) {
        FallaEspera.NoEncontrada -> MensajeEstado(
            titulo = "No encontramos ese enlace",
            detalle = "Puede que ya se haya usado o que el enlace esté mal copiado.",
            boton = "Ver cartelera",
            onBoton = onVerCartelera,
        )
        FallaEspera.Vencida -> MensajeEstado(
            titulo = "Se acabó el tiempo",
            detalle = "Tu turno venció. Si siguen liberándose boletos, pasamos al siguiente de la lista.",
            boton = "Ver cartelera",
            onBoton = onVerCartelera,
        )
        FallaEspera.SinSenal -> MensajeEstado(
            titulo = "Sin señal",
            detalle = "Revisa tu conexión e inténtalo de nuevo.",
            boton = "Reintentar",
            onBoton = onReintentar,
        )
        FallaEspera.Otra -> MensajeEstado(
            titulo = "No pudimos cargar tu lugar",
            detalle = "Inténtalo de nuevo en unos segundos.",
            boton = "Reintentar",
            onBoton = onReintentar,
        )
    }
}

@Composable
private fun AvisoListo(claim: WaitlistClaim, onComprar: (String) -> Unit, onVerCartelera: () -> Unit) {
    val piel = LocalPiel.current
    // El reloj cuenta cada segundo desde la hora que manda el API (no desde que se abrió la pantalla).
    var segundos by remember(claim.expiresAt) { mutableStateOf(segundosRestantes(claim.expiresAt, System.currentTimeMillis())) }
    LaunchedEffect(claim.expiresAt) {
        while (true) {
            segundos = segundosRestantes(claim.expiresAt, System.currentTimeMillis())
            if (segundos == null || segundos == 0) break
            delay(1000)
        }
    }
    val vencido = segundos == 0
    val destino = destinoDeEspera(claim)
    val boletos = cantidadDeEspera(claim.quantity)

    Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
        Text("LISTA DE ESPERA", style = Tipo.Etiqueta, color = piel.tintaSuave)
        Text(claim.eventTitle ?: "Tu lugar liberado", style = Tipo.Titulo, color = piel.tinta, maxLines = 4, overflow = TextOverflow.Ellipsis)
        listOfNotNull(
            diaYHora(claim.eventStartsAt).takeIf { it.isNotEmpty() },
            if (boletos > 1) "$boletos boletos" else "1 boleto",
        ).forEach { Text(it, style = Tipo.Secundario, color = piel.tintaSuave) }
        Text(
            claim.facePrice?.let { "Precio original ${precio(it)}" } ?: "Al precio original del evento",
            style = Tipo.Cuerpo,
            color = piel.tinta,
        )
    }

    // Cuenta atrás: si el API no manda la hora no se inventa un reloj.
    if (segundos != null) {
        val forma = RoundedCornerShape(Radio.Tarjeta)
        Column(
            Modifier.fillMaxWidth().clip(forma).background(piel.superficie).border(1.dp, piel.borde, forma).padding(Esp.M),
            verticalArrangement = Arrangement.spacedBy(Esp.Mini),
        ) {
            Text("Tiempo para comprar", style = Tipo.Etiqueta, color = piel.tintaSuave)
            Text(
                if (vencido) "Se acabó" else tiempoRestanteTexto(segundos ?: 0),
                style = Tipo.Grande.tnum().negrita(),
                color = if (vencido || (segundos ?: 0) < AVISO_SEGUNDOS) piel.peligro else piel.acento,
                modifier = Modifier.semantics { contentDescription = if (vencido) "Se acabó el tiempo" else "Quedan ${tiempoRestanteTexto(segundos ?: 0)}" },
            )
            Text(
                if (vencido) "El tiempo se acabó. El lugar pasó al siguiente." else "Si no compras, el lugar pasa al siguiente de la lista.",
                style = Tipo.Secundario,
                color = piel.tintaSuave,
            )
        }
    }

    if (!vencido) {
        Text(
            "Al pagar eliges quiénes van: adultos, niños u otros tipos de boleto, y ves el precio de cada uno antes de pagar.",
            style = Tipo.Secundario,
            color = piel.tintaSuave,
        )
        if (destino != null) BotonBT("Comprar ahora", { onComprar(destino) })
    } else {
        BotonBT("Ver cartelera", onVerCartelera)
    }
}
