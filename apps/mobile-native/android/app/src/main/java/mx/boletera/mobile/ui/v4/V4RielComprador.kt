package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.R
import mx.boletera.mobile.ui.comun.ConLetraAcotada

/**
 * Riel lateral del comprador (SISTEMA.md «Armazón»): una tarjeta flotante con el logo arriba y Inicio · Buscar · Boletos · Perfil
 * debajo; la activa es la cápsula `ink` y «Boletos» lleva el globo rojo con los eventos de las próximas horas. 88 dp de ancho en
 * tableta y 72 en teléfono acostado, donde además se aparta de la muesca de la cámara (el hueco no se dibuja). Pinta sus propios
 * márgenes de barra de estado y de navegación; quien lo usa lo pone pegado al borde izquierdo. Con poco alto se desplaza.
 */
@Composable
fun V4RielDelComprador(
    pestanas: List<V4Pestana>,
    actual: String,
    onIr: (String) -> Unit,
    modifier: Modifier = Modifier,
    /** Las iniciales de quien tiene la sesión: el círculo de abajo (solo en tableta) lleva al Perfil. Null = sin círculo. */
    iniciales: String? = null,
) {
    V4Piel {
        val c = LocalV4.current
        val compacto = v4Forma() == V4Forma.TELEFONO_H
        val forma = RoundedCornerShape(if (compacto) 26.dp else 32.dp)
        val desplazamiento = rememberScrollState()
        ConLetraAcotada {
            Box(
                modifier
                    .fillMaxHeight()
                    .background(c.bg)
                    .windowInsetsPadding(WindowInsets.displayCutout.only(WindowInsetsSides.Start))
                    .statusBarsPadding()
                    .navigationBarsPadding()
                    .padding(start = if (compacto) 10.dp else 16.dp, end = 6.dp, top = if (compacto) 8.dp else 14.dp, bottom = if (compacto) 8.dp else 14.dp),
            ) {
                Column(
                    Modifier
                        .fillMaxHeight()
                        .width(if (compacto) 72.dp else 88.dp)
                        .v4Sombra(2, forma)
                        .clip(forma)
                        .background(c.card)
                        .border(1.dp, if (c.oscuro) c.line2 else c.glassLine, forma)
                        .then(if (compacto) Modifier.verticalScroll(desplazamiento) else Modifier)
                        .padding(horizontal = 6.dp, vertical = if (compacto) 8.dp else 14.dp)
                        .selectableGroup(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(if (compacto) 4.dp else 8.dp),
                ) {
                    // El mismo logo del ícono de la app (render de frente).
                    Image(
                        painterResource(R.mipmap.ic_launcher_foreground),
                        contentDescription = "Black Ticket",
                        modifier = Modifier.size(if (compacto) 56.dp else 72.dp),
                    )
                    Spacer(Modifier.height(if (compacto) 0.dp else 10.dp))
                    pestanas.forEach { p ->
                        val activa = p.ruta == actual
                        val letra = if (activa) c.onInk else c.tx3
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .heightIn(min = if (compacto) 58.dp else 72.dp)
                                .clip(RoundedCornerShape(22.dp))
                                .background(if (activa) c.ink else Color.Transparent)
                                .selectable(selected = activa, role = Role.Tab, onClick = { onIr(p.ruta) })
                                .semantics {
                                    contentDescription = if (p.insignia > 0) "${p.etiqueta}, tienes ${p.insignia} boletos pronto" else p.etiqueta
                                }
                                .padding(vertical = 6.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center,
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                V4Icono(if (activa) p.glifoActivo else p.glifo, letra, tam = 26.dp)
                                if (p.insignia > 0) {
                                    Box(
                                        Modifier
                                            .align(Alignment.TopEnd)
                                            .offset(x = 12.dp, y = (-6).dp)
                                            .defaultMinSize(minWidth = 18.dp, minHeight = 18.dp)
                                            .clip(CircleShape)
                                            .background(c.bad)
                                            .border(2.dp, if (activa) c.ink else c.card, CircleShape)
                                            .padding(horizontal = 4.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(
                                            if (p.insignia > 9) "9+" else p.insignia.toString(),
                                            color = Color.White,
                                            style = V4Letra.Tab,
                                            textAlign = TextAlign.Center,
                                            maxLines = 1,
                                        )
                                    }
                                }
                            }
                            Spacer(Modifier.height(2.dp))
                            Text(p.etiqueta, color = letra, style = V4Letra.Tab.copy(fontSize = if (compacto) 11.sp else 12.sp), maxLines = 1, softWrap = false)
                        }
                    }
                    if (!compacto && !iniciales.isNullOrBlank()) {
                        Spacer(Modifier.weight(1f))
                        val perfilActivo = actual == "perfil"
                        Box(
                            Modifier
                                .size(48.dp)
                                .clip(CircleShape)
                                .background(c.bg2)
                                .border(if (perfilActivo) 2.dp else 1.dp, if (perfilActivo) c.ink else c.line2, CircleShape)
                                .clickable(role = Role.Button, onClickLabel = "Abrir el perfil") { onIr("perfil") }
                                .semantics { contentDescription = "Perfil de $iniciales" },
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(iniciales, color = c.tx, style = V4Letra.LabelStrong, maxLines = 1)
                        }
                    }
                }
            }
        }
    }
}
