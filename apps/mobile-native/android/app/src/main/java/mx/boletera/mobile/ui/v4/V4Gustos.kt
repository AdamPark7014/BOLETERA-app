package mx.boletera.mobile.ui.v4

import androidx.compose.ui.unit.Dp
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.itemsIndexed
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.BiasAlignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.UsoArte
import mx.boletera.mobile.ui.comprador.EventoCard

/*
 * «¿Qué te gusta ver?», «Mis gustos», la fila «Para ti» de Inicio y la hoja «Lo ves porque». Diseño aprobado por Adam el
 * 25-12-2026. Las reglas viven en `V4GustosLogica`; aquí solo se dibujan. Mismos textos y orden que en iPhone.
 */

/* ── ¿Qué te gusta ver? ── */

/** La primera vez (y con «Agregar» desde «Mis gustos»): los gustos que hay en la cartelera, con foto real de uno de sus eventos. */
@Composable
fun V4PrimeraVezScreen(
    gustos: List<Pair<String, EventoCard>>,
    yaElegidos: List<String>,
    onAhoraNo: () -> Unit,
    onListo: (Set<String>) -> Unit,
) {
    var elegidos by rememberSaveable {
        mutableStateOf(gustos.map { it.first }.filter { g -> yaElegidos.any { V4GustosLogica.clave(it) == V4GustosLogica.clave(g) } })
    }
    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        val letra = LocalDensity.current.fontScale
        val columnas = when {
            letra >= 1.5f -> 2
            // Pocos gustos: dos columnas con foto grande, sin hueco a la derecha ni media pantalla vacía.
            v4Forma() == V4Forma.TELEFONO -> if (gustos.size <= 6) 2 else 3
            // Tableta de pie: fotos grandes que llenan la pantalla; en un solo renglón quedaba casi toda vacía.
            v4Forma() == V4Forma.TABLET_V -> if (gustos.size <= 6) 2 else 3
            // Todos en un renglón o en renglones parejos: ninguna tarjeta sola en el segundo.
            gustos.size == 5 -> 5
            gustos.size == 6 -> 3
            else -> 4
        }
        val enTelefono = v4Forma() == V4Forma.TELEFONO
        val altoDeTarjeta = when (v4Forma()) {
            V4Forma.TABLET_V -> 260.dp
            // Acostada van en un renglón: carteles altos, no fichas de teléfono con media pantalla vacía debajo.
            V4Forma.TABLET_H -> if (gustos.size == 5) 340.dp else 220.dp
            else -> 148.dp
        }
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            LazyVerticalGrid(
                GridCells.Fixed(columnas),
                Modifier.weight(1f),
                contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 24.dp, bottom = 24.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                item(key = "titulo", span = { GridItemSpan(maxLineSpan) }) {
                    Text(
                        "¿Qué te gusta ver?",
                        color = c.tx,
                        style = V4Letra.Title.copy(fontSize = 40.sp, lineHeight = 42.sp),
                        modifier = Modifier.padding(start = 4.dp, end = 4.dp, bottom = 10.dp).semantics { heading() },
                    )
                }
                val solaAlFinal = columnas == 2 && gustos.size % 2 == 1
                itemsIndexed(
                    gustos,
                    key = { _, g -> g.first },
                    span = { i, _ -> GridItemSpan(if (solaAlFinal && i == gustos.lastIndex) 2 else 1) },
                ) { _, (nombre, evento) ->
                    V4TarjetaDeGusto(nombre, evento, nombre in elegidos, altoDeTarjeta) {
                        elegidos = if (nombre in elegidos) elegidos - nombre else elegidos + nombre
                    }
                }
            }
            // En tableta la columna no llega a las orillas: una franja de otro tono se vería como un parche.
            if (enTelefono) V4Linea()
            val pie = Modifier.fillMaxWidth().background(if (enTelefono) c.card else c.bg).navigationBarsPadding().padding(horizontal = 16.dp, vertical = 12.dp)
            val seguir = if (elegidos.isEmpty()) "Ver eventos" else "Ver mis eventos · ${elegidos.size}"
            if (letra >= 1.5f && enTelefono) {
                Column(pie, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    V4Boton(seguir, { onListo(elegidos.toSet()) })
                    V4Boton("Ahora no", onAhoraNo, estilo = V4EstiloBoton.Suave)
                }
            } else Row(
                pie,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                V4Boton("Ahora no", onAhoraNo, estilo = V4EstiloBoton.Suave, anchoCompleto = false)
                V4Boton(
                    seguir,
                    { onListo(elegidos.toSet()) },
                    Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun V4TarjetaDeGusto(nombre: String, evento: EventoCard, elegido: Boolean, alto: Dp, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(24.dp)
    Box(
        Modifier
            .fillMaxWidth()
            .height(alto)
            .then(if (elegido) Modifier.border(3.dp, V4Oro.C500, RoundedCornerShape(30.dp)).padding(6.dp) else Modifier)
            .clip(forma)
            .toggleable(value = elegido, role = Role.Checkbox, onValueChange = { onClick() })
            .semantics(mergeDescendants = true) { contentDescription = nombre },
    ) {
        V4ImagenEvento(
            url = evento.imagen,
            titulo = nombre,
            modifier = Modifier.fillMaxSize().clearAndSetSemantics { },
            arte = evento.arte,
            uso = UsoArte.TARJETA,
            anchoPx = 500,
            foco = BiasAlignment(0f, -0.5f),
            tituloDeRespaldo = false,
        )
        Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(82.dp).background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.85f)))))
        mx.boletera.mobile.ui.comun.TextoQueSeEncoge(
            nombre,
            color = Color.White,
            style = V4Letra.Strong.copy(lineHeight = 18.sp),
            modifier = Modifier.align(Alignment.BottomStart).padding(start = 12.dp, end = 8.dp, bottom = 11.dp).clearAndSetSemantics { },
        )
        if (elegido) {
            Box(
                Modifier.align(Alignment.TopEnd).padding(8.dp).size(30.dp).clip(CircleShape).background(V4Oro.C200),
                contentAlignment = Alignment.Center,
            ) { V4Icono(V4Gl.Check, V4Negro, tam = 17.dp) }
        }
    }
}

/* ── Mis gustos ── */

/** Cuántos hay de cada fuente, ya con lo que la app tiene; null = todavía no se sabe y no se dice nada. */
data class V4CuantosPorFuente(val compras: Int? = null, val guardados: Int? = null, val siguiendo: Int? = null)

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun V4MisGustosScreen(
    gustos: V4Gustos,
    cuantos: V4CuantosPorFuente,
    hayDeDondeElegir: Boolean,
    onVolver: () -> Unit,
    onEncender: (Boolean) -> Unit,
    onFuente: (V4FuenteDeGusto, Boolean) -> Unit,
    onAgregar: () -> Unit,
    onQuitar: (String) -> Unit,
    onBorrar: () -> Unit,
) {
    val contexto = LocalContext.current
    var preguntaBorrar by rememberSaveable { mutableStateOf(false) }
    V4Tema(ancho = v4AnchoDeLectura()) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize().statusBarsPadding()) {
            Column(
                Modifier.fillMaxSize().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(V4Dim.GapSec),
            ) {
                V4PantallaTitulo("Mis gustos", "", onVolver)
                V4Tarjeta { V4FilaDeGusto("guardados", "Sugerencias para mí", null, gustos.encendidas, onEncender) }
                if (gustos.encendidas) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4Seccion("Se basan en")
                        V4Tarjeta {
                            val filas = listOf(
                                Triple(V4FuenteDeGusto.COMPRAS, "compras" to "Mis compras", cuantos.compras?.let { contados(it, "evento", "eventos") }),
                                Triple(V4FuenteDeGusto.GUARDADOS, "guardados" to "Mis guardados", cuantos.guardados?.let { contados(it, "evento", "eventos") }),
                                Triple(V4FuenteDeGusto.SIGUIENDO, "siguiendo" to "A quién sigo", cuantos.siguiendo?.let { contados(it, "fecha próxima", "fechas próximas") }),
                                Triple(V4FuenteDeGusto.VISTOS, "buscar" to "Lo que veo", "Últimos 90 días"),
                            )
                            filas.forEachIndexed { i, (fuente, nombre, detalle) ->
                                if (i > 0) V4Linea(Modifier.padding(start = 80.dp))
                                V4FilaDeGusto(nombre.first, nombre.second, detalle, fuente !in gustos.apagadas) { onFuente(fuente, it) }
                            }
                        }
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4Seccion(
                            "Más de esto",
                            accion = if (hayDeDondeElegir) "Agregar" else null,
                            glifoAccion = V4Gl.Plus,
                            onAccion = onAgregar,
                            colorAccion = c.goldText,
                        )
                        if (gustos.mas.isEmpty()) Text("Todavía no eliges ninguno.", color = c.tx2, style = V4Letra.Body)
                        else FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            gustos.mas.forEach { g -> V4GustoQueSeQuita(g) { onQuitar(g) } }
                        }
                    }
                    if (gustos.menos.isNotEmpty()) Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        V4Seccion("Menos de esto")
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            gustos.menos.forEach { g -> V4GustoQueSeQuita(g) { onQuitar(g) } }
                        }
                    }
                }
                if (gustos.mas.isNotEmpty() || gustos.menos.isNotEmpty() || gustos.vistos.isNotEmpty()) {
                    V4Boton("Borrar lo que sabe de mí", { preguntaBorrar = true }, estilo = V4EstiloBoton.Peligro)
                }
            }
        }
        if (preguntaBorrar) V4HojaModal(onCerrar = { preguntaBorrar = false }) {
            Text("¿Borrar tus gustos?", color = c.tx, style = V4Letra.Title, modifier = Modifier.semantics { heading() })
            Spacer(Modifier.height(8.dp))
            Text("Tus boletos, guardados y a quién sigues se quedan.", color = c.tx2, style = V4Letra.Body)
            Spacer(Modifier.height(20.dp))
            V4Boton("Borrar", {
                preguntaBorrar = false
                onBorrar()
                Toast.makeText(contexto, "Listo, empezamos de cero", Toast.LENGTH_SHORT).show()
            }, estilo = V4EstiloBoton.Peligro)
            Spacer(Modifier.height(10.dp))
            V4Boton("Cancelar", { preguntaBorrar = false }, estilo = V4EstiloBoton.Suave)
        }
    }
}

private fun contados(n: Int, uno: String, varios: String): String = if (n == 1) "1 $uno" else "$n $varios"

@Composable
private fun V4FilaDeGusto(modulo: String, titulo: String, detalle: String?, encendido: Boolean, onCambio: (Boolean) -> Unit) {
    val c = LocalV4.current
    Row(
        Modifier
            .fillMaxWidth()
            .toggleable(value = encendido, role = Role.Switch, onValueChange = onCambio)
            .heightIn(min = 72.dp)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4IconoModulo(modulo, tam = 48.dp)
        Spacer(Modifier.width(16.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(titulo, color = c.tx, style = V4Letra.Strong)
            if (detalle != null) Text(detalle, color = c.tx2, style = V4Letra.Meta)
        }
        Spacer(Modifier.width(12.dp))
        Switch(
            checked = encendido,
            onCheckedChange = null,
            colors = SwitchDefaults.colors(
                checkedTrackColor = c.ok,
                checkedThumbColor = Color.White,
                checkedBorderColor = c.ok,
                uncheckedTrackColor = c.bg2,
                uncheckedThumbColor = c.tx3,
                uncheckedBorderColor = c.line2,
            ),
        )
    }
}

@Composable
private fun V4GustoQueSeQuita(nombre: String, onQuitar: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(
        Modifier
            .heightIn(min = V4Dim.Tap)
            .clip(forma)
            .background(c.card)
            .border(1.dp, c.line2, forma)
            .v4Pulsable(onQuitar, "Quitar $nombre")
            .semantics(mergeDescendants = true) { contentDescription = "Quitar $nombre" }
            .padding(start = 18.dp, end = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Text(nombre, color = c.tx, style = V4Letra.LabelStrong, maxLines = 1)
        V4Icono(V4Gl.X, c.tx3, tam = 15.dp)
    }
}

/* ── «Para ti» en Inicio ── */

@Composable
internal fun V4SeccionParaTi(
    lista: List<V4ParaTi>,
    guardados: Set<String>,
    onAbrir: (EventoCard) -> Unit,
    onGuardar: (EventoCard) -> Unit,
    onMisGustos: () -> Unit,
    onOpciones: (V4ParaTi) -> Unit,
) {
    Column {
        V4Seccion(
            "Para ti",
            Modifier.padding(horizontal = V4Dim.Pad),
            accion = "Mis gustos",
            glifoAccion = V4Gl.SlidersHorizontalFill,
            onAccion = onMisGustos,
            colorAccion = LocalV4.current.goldText,
        )
        Spacer(Modifier.height(V4Dim.TituloAContenido))
        LazyRow(contentPadding = PaddingValues(horizontal = V4Dim.Pad), horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            items(lista, key = { it.evento.id }) { r ->
                V4TarjetaDeCartel(
                    r.evento, r.evento.id in guardados, { onAbrir(r.evento) }, { onGuardar(r.evento) }, Modifier.width(224.dp),
                    motivo = r.porque,
                    onOpciones = { onOpciones(r) },
                )
            }
        }
    }
}

/** «Lo ves porque»: los motivos reales y dos botones, más o menos como este. */
@Composable
internal fun V4HojaPorQue(r: V4ParaTi, onMas: () -> Unit, onMenos: () -> Unit, onCerrar: () -> Unit) {
    val contexto = LocalContext.current
    V4HojaModal(onCerrar = onCerrar) {
        val c = LocalV4.current
        Column(Modifier.weight(1f, fill = false).v4Desplazable(fondo = c.card)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                V4ImagenEvento(
                    url = r.evento.imagen,
                    titulo = r.evento.titulo,
                    modifier = Modifier.size(width = 72.dp, height = 90.dp).clip(RoundedCornerShape(18.dp)).clearAndSetSemantics { },
                    arte = r.evento.arte,
                    uso = UsoArte.TARJETA,
                    anchoPx = 300,
                    tituloDeRespaldo = false,
                )
                Spacer(Modifier.width(16.dp))
                Column(Modifier.weight(1f)) {
                    Text("Lo ves porque", color = c.tx2, style = V4Letra.Meta)
                    Text(r.evento.titulo, color = c.tx, style = V4Letra.Section, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                }
            }
            Spacer(Modifier.height(8.dp))
            r.razones.forEachIndexed { i, razon ->
                if (i > 0) V4Linea(Modifier.padding(start = 60.dp))
                Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    V4IconoModulo(razon.modulo, tam = 44.dp)
                    Spacer(Modifier.width(16.dp))
                    Text(razon.texto, color = c.tx, style = V4Letra.Strong)
                }
            }
        }
        Spacer(Modifier.height(16.dp))
        V4Boton("Más como este", {
            onMas()
            onCerrar()
            Toast.makeText(contexto, "Verás más de ${r.gusto}", Toast.LENGTH_SHORT).show()
        }, icono = V4Gl.Plus)
        Spacer(Modifier.height(10.dp))
        V4Boton("Menos como este", {
            onMenos()
            onCerrar()
            Toast.makeText(contexto, "Verás menos de ${r.gusto}", Toast.LENGTH_SHORT).show()
        }, estilo = V4EstiloBoton.Suave)
    }
}
