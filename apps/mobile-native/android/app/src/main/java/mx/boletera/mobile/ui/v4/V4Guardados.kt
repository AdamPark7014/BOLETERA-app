package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.EstadoGuardados
import mx.boletera.mobile.data.CausaDeFalla
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Guardado
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.data.detalleSinRepetirTitulo
import mx.boletera.mobile.data.estadoDeGuardado
import mx.boletera.mobile.ui.comprador.aCard
import mx.boletera.mobile.ui.comprador.lugarDeTarjeta

/**
 * «Guardados» (Perfil), diseño v4: los eventos con el corazón, de la cuenta, en tarjetas con su cartel. Con la lista a la vista un
 * error no la tapa; vacío invita a guardar; cargando es el esqueleto de las filas; sin señal y sesión vencida dicen lo suyo. Las
 * reglas son las de siempre (`estadoDeGuardado`: Cancelado y Ya pasó se apagan); solo cambia cómo se ve. Hora en 24 h.
 */
@Composable
fun V4GuardadosScreen(
    estado: EstadoGuardados,
    ahora: Long,
    onVolver: () -> Unit,
    onAbrir: (Guardado) -> Unit,
    onQuitar: (Guardado) -> Unit,
    onReintentar: () -> Unit,
    onExplorar: () -> Unit,
) {
    V4Tema(ancho = v4AnchoDeLectura()) {
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            val subtitulo = estado.items.size.takeIf { estado.cargado && it > 0 }?.let { if (it == 1) "1 evento" else "$it eventos" }.orEmpty()
            V4PantallaTitulo("Guardados", subtitulo, onVolver, Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp))
            when {
                !estado.cargado && estado.cargando -> V4EsqueletoDeGuardados()
                estado.items.isEmpty() && estado.error != null -> {
                    val titulo = when (estado.causa) {
                        CausaDeFalla.SIN_SENAL -> "Sin señal"
                        CausaDeFalla.SESION -> "Tu sesión venció"
                        else -> "No pudimos cargar tus guardados"
                    }
                    V4Estado(
                        glifo = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
                        titulo = titulo,
                        detalle = detalleSinRepetirTitulo(titulo, estado.error),
                        boton = "Reintentar",
                        onBoton = onReintentar,
                        tono = if (estado.causa == CausaDeFalla.SIN_SENAL) V4Tono.Atencion else V4Tono.Error,
                    )
                }
                estado.cargado && estado.items.isEmpty() -> V4Estado(
                    glifo = V4Gl.Heart,
                    titulo = "Aún no guardas eventos",
                    detalle = "Toca el corazón de un evento y lo tendrás aquí, listo para cuando abra la venta.",
                    boton = "Ver eventos",
                    onBoton = onExplorar,
                )
                else -> LazyColumn(
                    Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(start = V4Dim.Pad, end = V4Dim.Pad, top = 8.dp, bottom = 28.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    items(estado.items, key = { it.eventId }) { g -> V4FilaDeGuardado(g, ahora, onAbrir = { onAbrir(g) }, onQuitar = { onQuitar(g) }) }
                }
            }
        }
    }
}

@Composable
private fun V4FilaDeGuardado(g: Guardado, ahora: Long, onAbrir: () -> Unit, onQuitar: () -> Unit) {
    val c = LocalV4.current
    val card = remember(g) { g.aCard() }
    val aviso = estadoDeGuardado(g, ahora, FormatoEquipo.parseInstante(g.inicio))
    val apagado = aviso != null
    val cuando = V4InicioBoletoLogica.fechaYHoraEn(g.inicio, g.timezone)
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, onClick = onAbrir, etiquetaDeToque = "Ver ${g.titulo}") {
        Row(Modifier.fillMaxWidth().padding(start = 12.dp, top = 12.dp, bottom = 12.dp), verticalAlignment = Alignment.CenterVertically) {
            V4ImagenEvento(
                url = g.imagen,
                titulo = g.titulo,
                modifier = Modifier.size(80.dp, 96.dp).clip(RoundedCornerShape(V4Dim.RMd)).alpha(if (apagado) 0.55f else 1f),
                uso = UsoArte.TARJETA,
                anchoPx = 320,
                tituloDeRespaldo = false,
            )
            Spacer(Modifier.width(14.dp))
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                if (aviso != null) {
                    V4Insignia(aviso, if (g.cancelado) V4Tono.Error else V4Tono.Neutro)
                    Spacer(Modifier.height(4.dp))
                }
                Text(g.titulo, color = c.tx, style = V4Letra.Strong, maxLines = 3, overflow = TextOverflow.Ellipsis)
                if (cuando.isNotEmpty()) Text(cuando, color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                lugarDeTarjeta(card)?.let { Text(it, color = c.tx3, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis) }
            }
            // El corazón lleno quita el evento de guardados (zona táctil de 56 dp).
            Box(
                Modifier
                    .size(56.dp)
                    .clip(CircleShape)
                    .clickable(role = Role.Button, onClickLabel = "Quitar de guardados", onClick = onQuitar)
                    .semantics { contentDescription = "Quitar ${g.titulo} de guardados" },
                contentAlignment = Alignment.Center,
            ) { V4Icono(V4Gl.HeartFill, c.bad, tam = 24.dp) }
        }
    }
}

@Composable
private fun V4EsqueletoDeGuardados() {
    Column(
        Modifier.padding(horizontal = V4Dim.Pad, vertical = 8.dp).semantics { contentDescription = "Cargando tus guardados" },
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        repeat(3) {
            V4Esqueleto(Modifier.fillMaxWidth().height(120.dp), radio = V4Dim.RXl)
        }
    }
}
