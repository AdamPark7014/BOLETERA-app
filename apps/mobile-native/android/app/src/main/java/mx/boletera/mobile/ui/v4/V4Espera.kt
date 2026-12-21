package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.FallaEspera
import mx.boletera.mobile.data.WaitlistClaim
import mx.boletera.mobile.data.cantidadDeEspera
import mx.boletera.mobile.data.destinoDeEspera
import mx.boletera.mobile.data.segundosRestantes
import mx.boletera.mobile.data.tiempoRestanteTexto
import mx.boletera.mobile.ui.comprador.precio

/*
 * Aviso de la lista de espera v4 (maquetas 88 y 89): «se liberó tu lugar». Dice qué evento, cuántos boletos y a qué precio, y cuánto
 * tiempo hay (anillo y cuenta regresiva desde la hora que manda el API); «Comprar ahora» lleva a la ficha con esa zona y esa cantidad
 * ya elegidas: la compra es la de siempre, con «¿Quiénes van?». Cuando el tiempo se acaba, «Tu tiempo terminó» y la reventa como salida.
 * Estados: cargando, enlace que no existe, turno vencido, sin señal y error con «Reintentar».
 */
@Composable
fun V4EsperaScreen(
    claim: WaitlistClaim?,
    cargando: Boolean,
    falla: FallaEspera?,
    onComprar: (destino: String) -> Unit,
    onReintentar: () -> Unit,
    onVerCartelera: () -> Unit,
    onVolver: () -> Unit,
    /** La reventa del evento como salida cuando el turno se acabó; null si no se sabe de qué evento era. */
    onVerReventa: (() -> Unit)? = null,
) {
    val matiz = rememberMatizDelEvento(null, claim?.eventImage)
    V4Tema(matiz = matiz, ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 8.dp).heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver, Modifier.align(Alignment.CenterStart))
                Text("Lista de espera", color = c.tx, style = V4Letra.Strong, modifier = Modifier.semantics { heading() })
            }
            Column(
                Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).navigationBarsPadding().padding(top = 8.dp, bottom = 24.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                when {
                    cargando -> {
                        V4Esqueleto(Modifier.fillMaxWidth().height(128.dp), radio = V4Dim.RXl)
                        V4Esqueleto(Modifier.fillMaxWidth().height(320.dp), radio = V4Dim.RXl)
                    }
                    falla == FallaEspera.Vencida -> V4TiempoTerminado(null, onVerCartelera, onVerReventa)
                    falla != null -> V4FallaDeEspera(falla, onReintentar, onVerCartelera)
                    claim == null -> V4FallaDeEspera(FallaEspera.NoEncontrada, onReintentar, onVerCartelera)
                    else -> V4AvisoListo(claim, onComprar, onVerCartelera, onVerReventa)
                }
            }
        }
    }
}

@Composable
private fun V4FallaDeEspera(falla: FallaEspera, onReintentar: () -> Unit, onVerCartelera: () -> Unit) {
    when (falla) {
        FallaEspera.NoEncontrada -> V4Estado(
            glifo = V4Gl.WarningCircleFill,
            titulo = "No encontramos ese enlace",
            detalle = "Puede que ya se haya usado o que el enlace esté mal copiado.",
            boton = "Ver cartelera",
            onBoton = onVerCartelera,
            tono = V4Tono.Atencion,
        )
        FallaEspera.SinSenal -> V4Estado(
            glifo = V4Gl.WifiSlash,
            titulo = "Sin señal",
            detalle = "Revisa tu conexión e inténtalo de nuevo.",
            boton = "Reintentar",
            onBoton = onReintentar,
            tono = V4Tono.Atencion,
        )
        else -> V4Estado(
            glifo = V4Gl.WarningCircleFill,
            titulo = "No pudimos cargar tu lugar",
            detalle = "Inténtalo de nuevo en unos segundos.",
            boton = "Reintentar",
            onBoton = onReintentar,
            tono = V4Tono.Error,
        )
    }
}

/** La tarjeta del evento: cartel, «LISTA DE ESPERA», título, cuándo y cuántos boletos a qué precio. */
@Composable
private fun V4TarjetaDelAviso(claim: WaitlistClaim, apagada: Boolean) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val boletos = cantidadDeEspera(claim.quantity)
    val cuando = remember(claim.eventStartsAt) { V4InicioBoletoLogica.fechaYHora(claim.eventStartsAt) }
    val titulo = claim.eventTitle ?: "Tu lugar liberado"
    V4Tarjeta(Modifier.alpha(if (apagada) 0.65f else 1f), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
            V4ImagenEvento(
                url = claim.eventImage,
                titulo = titulo,
                modifier = Modifier.size(width = 88.dp, height = 108.dp).clip(RoundedCornerShape(V4Dim.RMd)),
                anchoPx = 320,
                tituloDeRespaldo = false,
            )
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("LISTA DE ESPERA", color = tinte.ev, style = V4Letra.LabelStrong.copy(fontSize = 12.sp, letterSpacing = 0.8.sp))
                Text(titulo, color = c.tx, style = V4Letra.FigM, maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (cuando.isNotEmpty()) Text(cuando, color = c.tx2, style = V4Letra.Body)
                Text(V4EsperaLogica.lineaDeBoletos(boletos, claim.facePrice?.let { precio(it) }), color = c.tx2, style = V4Letra.Label.copy(fontWeight = FontWeight.Normal))
            }
        }
    }
}

@Composable
private fun V4AvisoListo(claim: WaitlistClaim, onComprar: (String) -> Unit, onVerCartelera: () -> Unit, onVerReventa: (() -> Unit)?) {
    val c = LocalV4.current
    // El reloj cuenta cada segundo desde la hora que manda el API (no desde que se abrió la pantalla).
    var segundos by remember(claim.expiresAt) { mutableStateOf(segundosRestantes(claim.expiresAt, System.currentTimeMillis())) }
    LaunchedEffect(claim.expiresAt) {
        while (true) {
            segundos = segundosRestantes(claim.expiresAt, System.currentTimeMillis())
            if (segundos == null || segundos == 0) break
            delay(1000)
        }
    }
    val actuales = segundos
    if (actuales == 0) {
        V4TiempoTerminado(claim, onVerCartelera, onVerReventa)
        return
    }
    val destino = destinoDeEspera(claim)
    V4TarjetaDelAviso(claim, apagada = false)

    // Cuenta atrás: si el API no manda la hora no se inventa un reloj.
    if (actuales != null) {
        val rojo = V4EsperaLogica.enRojo(actuales)
        val color = if (rojo) c.bad else LocalV4Tinte.current.ev
        val pista = if (rojo) c.badBg else LocalV4Tinte.current.ev.copy(alpha = 0.16f)
        V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(horizontal = 20.dp, vertical = 24.dp)) {
            Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text("Tiempo para comprar", color = c.tx, style = V4Letra.Strong)
                val texto = tiempoRestanteTexto(actuales)
                // El anillo crece con la letra (a 2,0× la cifra de 32 sp no cabe en 172 dp y pisaba el trazo), hasta 280 dp.
                val ladoAnillo = (172f * LocalDensity.current.fontScale.coerceIn(1f, 2f)).coerceAtMost(280f).dp
                Box(
                    Modifier.size(ladoAnillo).semantics { contentDescription = "Quedan $texto" },
                    contentAlignment = Alignment.Center,
                ) {
                    val fraccion = V4EsperaLogica.fraccion(actuales)
                    Canvas(Modifier.fillMaxSize()) {
                        val trazo = 12.dp.toPx()
                        val lado = size.minDimension - trazo
                        val origen = Offset(trazo / 2f, trazo / 2f)
                        drawArc(pista, 0f, 360f, false, origen, Size(lado, lado), style = Stroke(trazo))
                        drawArc(color, -90f, 360f * fraccion, false, origen, Size(lado, lado), style = Stroke(trazo, cap = StrokeCap.Round))
                    }
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(texto, color = if (rojo) c.bad else c.tx, style = V4Letra.FigL)
                        Text("para comprar", color = c.tx2, style = V4Letra.Meta)
                    }
                }
                Text("Si no compras, el lugar pasa al siguiente de la lista.", color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.Center)
            }
        }
    }

    V4Tarjeta(radio = V4Dim.RLg, relleno = PaddingValues(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            V4Icono(V4Gl.UsersThreeFill, LocalV4Tinte.current.ev, tam = 24.dp)
            Text(
                "Al pagar eliges quiénes van: adultos, niños u otros tipos de boleto, y ves el precio de cada uno antes de pagar.",
                color = c.tx2,
                style = V4Letra.Body,
                modifier = Modifier.weight(1f),
            )
        }
    }
    Spacer(Modifier.height(4.dp))
    if (destino != null) V4Boton("Comprar ahora", { onComprar(destino) })
    V4Boton("Ver cartelera", onVerCartelera, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
}

/** El turno se acabó (el reloj llegó a cero o el API dijo que venció): lo dice, el lugar pasó al siguiente y la reventa es la salida. */
@Composable
private fun V4TiempoTerminado(claim: WaitlistClaim?, onVerCartelera: () -> Unit, onVerReventa: (() -> Unit)?) {
    val c = LocalV4.current
    if (claim != null) V4TarjetaDelAviso(claim, apagada = true)
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(horizontal = 20.dp, vertical = 28.dp)) {
        Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(12.dp)) {
            V4PastillaDeGlifo(V4Gl.HourglassHighFill, c.badBg, c.bad, tam = 64.dp)
            Spacer(Modifier.height(4.dp))
            Text("Tu tiempo terminó", color = c.tx, style = V4Letra.Title.copy(fontSize = 28.sp, lineHeight = 32.sp), textAlign = TextAlign.Center, modifier = Modifier.semantics { heading() })
            Text("El lugar pasó al siguiente de la lista.", color = c.tx2, style = V4Letra.Body, textAlign = TextAlign.Center)
        }
    }
    if (onVerReventa != null) V4TarjetaDeReventa(onVerReventa)
    Spacer(Modifier.height(4.dp))
    V4Boton("Ver cartelera", onVerCartelera, estilo = V4EstiloBoton.Texto, alto = V4Dim.Tap)
}
