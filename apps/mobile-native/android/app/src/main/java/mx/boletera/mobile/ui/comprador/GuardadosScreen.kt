package mx.boletera.mobile.ui.comprador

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Guardado
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.estadoDeGuardado
import mx.boletera.mobile.EstadoGuardados
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.Marca
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.tnum

/** Un guardado se enseña con el mismo cartel y las mismas fechas que el resto de la app. */
fun Guardado.aCard(): EventoCard = EventoCard(
    id = eventId, slug = slug, titulo = titulo, inicio = inicio, recinto = recinto, ciudad = ciudad,
    imagen = imagen, categoria = null, precioDesde = null,
)

/**
 * «Guardados» (Perfil): los eventos con el corazón, de la cuenta. Con la lista a la vista un error no la tapa;
 * vacío invita a guardar; cargando es el esqueleto de las filas; sin señal y sesión vencida dicen lo suyo.
 */
@Composable
fun GuardadosScreen(
    estado: EstadoGuardados,
    ahora: Long,
    onVolver: () -> Unit,
    onAbrir: (Guardado) -> Unit,
    onQuitar: (Guardado) -> Unit,
    onReintentar: () -> Unit,
    onExplorar: () -> Unit,
) {
    Column(Modifier.fillMaxSize().background(Marca.Fondo), horizontalAlignment = Alignment.CenterHorizontally) {
        Column(Modifier.widthIn(max = Adaptable.AnchoForma).fillMaxSize()) {
            BarraTitulo(
                "Guardados",
                subtitulo = estado.items.size.takeIf { estado.cargado && it > 0 }?.let { if (it == 1) "1 evento" else "$it eventos" },
                onVolver = onVolver,
            )
            when {
                !estado.cargado && estado.cargando -> EsqueletoDeGuardados()
                estado.items.isEmpty() && estado.error != null -> Box(Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.M)) {
                    MensajeEstado(
                        titulo = when (estado.causa) {
                            CausaDeFalla.SIN_SENAL -> "Sin señal"
                            CausaDeFalla.SESION -> "Tu sesión venció"
                            else -> "No pudimos cargar tus guardados"
                        },
                        detalle = detalleSinRepetirTitulo(
                            when (estado.causa) {
                                CausaDeFalla.SIN_SENAL -> "Sin señal"
                                CausaDeFalla.SESION -> "Tu sesión venció"
                                else -> "No pudimos cargar tus guardados"
                            },
                            estado.error,
                        ),
                        boton = "Reintentar",
                        onBoton = onReintentar,
                    )
                }
                estado.cargado && estado.items.isEmpty() -> VacioDeGuardados(onExplorar)
                else -> LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = Adaptable.Margen, vertical = Esp.S),
                    verticalArrangement = Arrangement.spacedBy(Esp.S),
                ) {
                    items(estado.items, key = { it.eventId }) { g -> FilaGuardado(g, ahora, onAbrir = { onAbrir(g) }, onQuitar = { onQuitar(g) }) }
                }
            }
        }
    }
}

@Composable
private fun FilaGuardado(g: Guardado, ahora: Long, onAbrir: () -> Unit, onQuitar: () -> Unit) {
    val piel = LocalPiel.current
    val grande = letraGrande()
    val card = remember(g) { g.aCard() }
    val tinta = remember(g.eventId) { tintaDeEvento(null, g.eventId) }
    val aviso = estadoDeGuardado(g, ahora, FormatoEquipo.parseInstante(g.inicio))
    val apagado = aviso != null
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(piel.superficie)
            .border(1.dp, piel.borde, RoundedCornerShape(20.dp))
            .clickable(role = Role.Button, onClickLabel = "Ver ${g.titulo}", onClick = onAbrir)
            .padding(start = Esp.S + Esp.Mini, top = Esp.S + Esp.Mini, bottom = Esp.S + Esp.Mini),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CartelEvento(
            g.imagen, tinta,
            Modifier.size(80.dp).clip(RoundedCornerShape(12.dp)).alpha(if (apagado) 0.55f else 1f),
            anchoPx = 320,
        )
        Spacer(Modifier.size(Esp.S + Esp.Mini))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini / 2)) {
            if (aviso != null) {
                Text(
                    aviso.uppercase(),
                    style = Tipo.Etiqueta.copy(fontWeight = FontWeight.Bold),
                    color = if (g.cancelado) piel.peligro else piel.tintaSuave,
                )
            }
            Text(
                g.titulo,
                color = piel.tinta,
                style = Tipo.Cuerpo.copy(fontWeight = FontWeight.SemiBold),
                maxLines = if (grande) 3 else 2,
                overflow = TextOverflow.Ellipsis,
            )
            val cuando = diaYHora(g.inicio)
            if (cuando.isNotEmpty()) Text(cuando, color = piel.tintaSuave, style = Tipo.Secundario.tnum(), maxLines = 2, overflow = TextOverflow.Ellipsis)
            lugarDeTarjeta(card)?.let { Text(it, color = piel.tintaSuave, style = Tipo.Secundario, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        }
        // El corazón dorado quita el evento de guardados (48 dp táctiles).
        Box(
            Modifier
                .size(56.dp)
                .clickable(role = Role.Button, onClickLabel = "Quitar de guardados", onClick = onQuitar)
                .semantics { contentDescription = "Quitar ${g.titulo} de guardados" },
            contentAlignment = Alignment.Center,
        ) { Icon(Ph.HeartFill, null, tint = piel.acento, modifier = Modifier.size(24.dp)) }
    }
}

@Composable
private fun VacioDeGuardados(onExplorar: () -> Unit) {
    val piel = LocalPiel.current
    Column(
        Modifier.fillMaxSize().padding(horizontal = Adaptable.Margen).padding(bottom = Esp.XXL),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.Center,
    ) {
        Box(Modifier.size(88.dp).background(piel.acento.copy(alpha = 0.14f), CircleShape), contentAlignment = Alignment.Center) {
            Icon(Ph.Heart, null, tint = piel.acento, modifier = Modifier.size(40.dp))
        }
        Spacer(Modifier.height(Esp.L))
        Text("Aún no guardas eventos", style = Tipo.Grande, color = piel.tinta, textAlign = TextAlign.Center)
        Text(
            "Toca el corazón de un evento y lo tendrás aquí, listo para cuando abra la venta.",
            style = Tipo.Cuerpo,
            color = piel.tintaSuave,
            textAlign = TextAlign.Center,
            modifier = Modifier.padding(top = Esp.S),
        )
        Spacer(Modifier.height(Esp.L))
        BotonBT("Ver eventos", onClick = onExplorar, estilo = EstiloBoton.Primario, anchoCompleto = false)
    }
}

@Composable
private fun EsqueletoDeGuardados() {
    Column(
        Modifier.padding(horizontal = Adaptable.Margen, vertical = Esp.S).semantics { contentDescription = "Cargando tus guardados" },
        verticalArrangement = Arrangement.spacedBy(Esp.S),
    ) {
        repeat(3) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                CajaEsqueleto(Modifier.size(80.dp), radio = 12.dp)
                Spacer(Modifier.size(Esp.S + Esp.Mini))
                Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    CajaEsqueleto(Modifier.fillMaxWidth(0.7f).height(16.dp), radio = 5.dp)
                    CajaEsqueleto(Modifier.fillMaxWidth(0.5f).height(12.dp), radio = 5.dp)
                    CajaEsqueleto(Modifier.fillMaxWidth(0.4f).height(12.dp), radio = 5.dp)
                }
            }
        }
    }
}
