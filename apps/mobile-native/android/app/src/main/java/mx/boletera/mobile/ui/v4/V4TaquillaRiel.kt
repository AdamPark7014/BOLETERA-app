package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.R
import mx.boletera.mobile.ui.comun.ConLetraAcotada

/**
 * Riel lateral flotante del equipo (diseños 94 y 95 del v4): una tarjeta de vidrio con el logo de Black Ticket arriba y las
 * pestañas debajo; la activa es la cápsula `ink` (negra en Marfil, champaña en Noche) con glifo y letra `onInk`. Es la misma pieza
 * para Taquilla y Puerta en teléfono acostado y tabletas; en teléfono vertical sigue la barra inferior flotante (`V4BarraInferior`).
 *
 * El riel pinta sus propios márgenes de barra de estado y de navegación, así que quien lo usa lo pone pegado al borde, fuera de
 * cualquier cabecera. Con alto escaso (teléfono acostado) se compacta; si aun así no cabe, se desplaza.
 */
@Composable
fun V4RielFlotante(
    pestanas: List<V4Pestana>,
    actual: String,
    onIr: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val compacto = LocalConfiguration.current.screenHeightDp < 480
    val forma = RoundedCornerShape(if (compacto) 30.dp else 36.dp)
    ConLetraAcotada {
        Box(
            modifier
                .fillMaxHeight()
                .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Start))
                .statusBarsPadding()
                .navigationBarsPadding()
                .padding(start = 10.dp, end = 6.dp, top = 8.dp, bottom = 8.dp),
        ) {
            Column(
                Modifier
                    .fillMaxHeight()
                    .width(if (compacto) 80.dp else 92.dp)
                    .v4Sombra(2, forma)
                    .clip(forma)
                    .background(c.card)
                    .border(1.dp, if (c.oscuro) c.line2 else c.glassLine, forma)
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 6.dp, vertical = if (compacto) 8.dp else 14.dp)
                    .selectableGroup(),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(if (compacto) 4.dp else 8.dp),
            ) {
                // El mismo logo del ícono de la app (render de frente): el aire que trae el PNG lo deja en ~60 % del cuadro.
                Image(
                    painterResource(R.mipmap.ic_launcher_foreground),
                    contentDescription = "Black Ticket",
                    modifier = Modifier.size(if (compacto) 60.dp else 76.dp),
                )
                Spacer(Modifier.height(if (compacto) 2.dp else 10.dp))
                pestanas.forEach { p ->
                    val activa = p.ruta == actual
                    val letra = if (activa) (if (p.modulo != null) Color.White else c.onInk) else c.tx3
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = if (compacto) 52.dp else 66.dp)
                            .clip(RoundedCornerShape(22.dp))
                            .then(if (activa && p.modulo != null) Modifier.background(v4Degradado(p.modulo)) else Modifier.background(if (activa) c.ink else Color.Transparent))
                            .selectable(selected = activa, role = Role.Tab, onClick = { onIr(p.ruta) })
                            .semantics { contentDescription = p.etiqueta }
                            .padding(vertical = 6.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) {
                        V4Icono(if (activa) p.glifoActivo else p.glifo, letra, tam = if (compacto) 24.dp else 26.dp)
                        Spacer(Modifier.height(2.dp))
                        Text(p.etiqueta, color = letra, style = V4Letra.Tab.copy(fontSize = 12.sp), maxLines = 1, softWrap = false)
                    }
                }
            }
        }
    }
}
