package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.ui.v4.v4Acento
import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.ui.v4.sinPuntoAlInicio
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.Recinto
import mx.boletera.mobile.data.Silueta
import mx.boletera.mobile.data.filtrarRecintos
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4Boton
import mx.boletera.mobile.ui.v4.V4BotonIcono
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4IconoVector
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4PieDeCrear
import mx.boletera.mobile.ui.v4.V4CampoForm
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.v4OrillasDeLista
import mx.boletera.mobile.ui.v4.v4Sombra
import kotlin.math.max
import kotlin.math.min

/**
 * La miniatura del mapa de un recinto: su silueta con los colores de sus zonas, en un cuadro gris claro. Sin mapa, un glifo
 * en el color de Recintos (no un hueco); mientras baja, un esqueleto.
 */
@Composable
fun MiniaturaRecinto(silueta: Silueta?, modifier: Modifier = Modifier, descargando: Boolean = false) {
    val c = LocalV4.current
    val acento = v4Acento("recintos", c.oscuro)
    Box(
        modifier.clip(RoundedCornerShape(V4Dim.RMd)).background(if (silueta == null && !descargando) acento.copy(alpha = 0.14f) else c.bg2),
        contentAlignment = Alignment.Center,
    ) {
        if (silueta == null || silueta.zonas.isEmpty()) {
            if (descargando) EsqueletoRec(Modifier.fillMaxSize(), RoundedCornerShape(V4Dim.RMd))
            else V4IconoVector(Ph.MapTrifold, acento, tam = 28.dp)
        } else {
            val relleno = c.line2
            val borde = c.tx3
            Canvas(Modifier.fillMaxSize().padding(10.dp)) {
                val ancho = size.width
                val alto = size.height
                val escala = min(ancho / silueta.ancho.toFloat(), alto / silueta.alto.toFloat())
                val ox = (ancho - silueta.ancho.toFloat() * escala) / 2f
                val oy = (alto - silueta.alto.toFloat() * escala) / 2f
                fun px(x: Double) = ox + (x - silueta.minX).toFloat() * escala
                fun py(y: Double) = oy + (y - silueta.minY).toFloat() * escala
                if (silueta.escenario.size >= 3) {
                    val a = silueta.escenario
                    val x0 = a.minOf { it.x }; val x1 = a.maxOf { it.x }; val y0 = a.minOf { it.y }; val y1 = a.maxOf { it.y }
                    val tam = Size(max((x1 - x0).toFloat() * escala, 2f), max((y1 - y0).toFloat() * escala, 2f))
                    drawRoundRect(relleno, Offset(px(x0), py(y0)), tam, CornerRadius(3f))
                    drawRoundRect(borde, Offset(px(x0), py(y0)), tam, CornerRadius(3f), style = Stroke(1f))
                }
                for (z in silueta.zonas) {
                    if (z.contorno.size < 3) continue
                    val color = colorDeHex(z.color, ZONA_SIN_COLOR)
                    val ruta = Path().apply {
                        moveTo(px(z.contorno[0].x), py(z.contorno[0].y))
                        for (i in 1 until z.contorno.size) lineTo(px(z.contorno[i].x), py(z.contorno[i].y))
                        close()
                    }
                    drawPath(ruta, color.copy(alpha = 0.5f))
                    drawPath(ruta, color.copy(alpha = 0.95f), style = Stroke(1.2f))
                }
            }
        }
    }
}

internal fun lugaresTexto(n: Int): String = if (n == 1) "1 lugar" else "${FormatoEquipo.entero(n)} lugares"

/** Una fila de la lista (maquetas 122 y 137): miniatura, nombre, «Ciudad · N lugares», estado del mapa. `elegida` = el de la ficha abierta. */
@Composable
private fun FilaRecinto(r: Recinto, silueta: Silueta?, descargando: Boolean, elegida: Boolean, onAbrir: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val v = ventana()
    val ancha = v.dosPaneles || v.telefonoApaisado
    val forma = RoundedCornerShape(V4Dim.RXl)
    val subtitulo = listOfNotNull(r.ciudad.ifBlank { null }, if (r.aforo > 0) lugaresTexto(r.aforo) else null).joinToString(" · ")
    val descripcion = listOfNotNull(
        r.nombre, subtitulo.ifBlank { null }, r.estadoMapa?.let { "Mapa ${it.etiqueta}" } ?: "Sin mapa",
    ).joinToString(". ")
    Row(
        modifier
            .fillMaxWidth()
            .v4Sombra(1, forma)
            .clip(forma)
            .background(c.card)
            .border(1.dp, c.line, forma)
            .elegidoRec(elegida, c.oscuro, forma)
            .clickable(role = Role.Button, onClick = onAbrir)
            .semantics(mergeDescendants = true) { contentDescription = descripcion }
            .padding(14.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        MiniaturaRecinto(silueta, Modifier.size(76.dp), descargando)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(r.nombre, style = V4Letra.Strong.copy(fontSize = 17.sp), color = c.tx, maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (subtitulo.isNotBlank()) Text(subtitulo.sinPuntoAlInicio(), style = V4Letra.Label, color = c.tx2, maxLines = 4, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(2.dp))
            ChipEstado(r.estadoMapa.takeIf { r.tieneMapa }, r.version)
        }
        if (!ancha) V4Icono(V4Gl.CaretRight, c.tx3, tam = 20.dp)
    }
}

/** El aviso de «Sin señal» de la maqueta 130: tarjeta ámbar con la frase y lo que sigue a la vista. */
@Composable
internal fun AvisoSinSenal(mensaje: String, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Row(
        modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RXl)).background(c.warnBg).padding(horizontal = 18.dp, vertical = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.Top,
    ) {
        V4Icono(V4Gl.WifiSlash, c.warn, tam = 22.dp, modifier = Modifier.padding(top = 1.dp))
        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(mensaje, style = V4Letra.Strong, color = c.warn)
            Text("Lo que ya viste sigue aquí. Cuando vuelva la señal, intenta otra vez.", style = V4Letra.Label, color = c.warn)
        }
    }
}

/**
 * La lista de recintos del administrador y la ficha del que se toca. Teléfono: lista → ficha (dos pantallas). Tableta y teléfono
 * acostado: una sola, con la lista a la izquierda y la ficha del recinto elegido a la derecha (maqueta 137).
 *
 * @param fichaId el recinto de la ficha abierta (en pantalla ancha, si no hay, el primero).
 */
@Composable
fun ListaRecintos(
    vm: RecintosVM,
    fichaId: String?,
    onFicha: (String?) -> Unit,
    onEditar: (Recinto, InicioDelEditor) -> Unit,
    onCrear: () -> Unit,
    onCerrar: (() -> Unit)?,
    onSesionVencida: () -> Unit,
    con3D: Boolean,
) {
    val c = LocalV4.current
    val v = ventana()
    val ancha = v.dosPaneles || v.telefonoApaisado
    val estado = vm.lista
    val todos = (estado as? Carga.Listo)?.dato.orEmpty()
    val abierto = todos.firstOrNull { it.id == fichaId }
    val elegido = abierto ?: if (ancha) todos.firstOrNull() else null

    if (!ancha && abierto != null) {
        FichaPantalla(
            vm = vm, r = abierto, onAtras = { onFicha(null) }, onEditar = { inicio -> onEditar(abierto, inicio) },
            con3D = con3D, conBloqueo = false,
        )
        return
    }

    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        val acciones: @Composable androidx.compose.foundation.layout.RowScope.() -> Unit = {
            if (estado is Carga.Listo) V4BotonIcono(V4Gl.ArrowClockwise, "Actualizar la lista", { vm.cargar() })
            if (ancha) {
                Spacer(Modifier.width(12.dp))
                V4Boton("Nuevo recinto", onCrear, icono = V4Gl.Plus, anchoCompleto = false, alto = 44.dp)
            }
        }
        BarraRec(
            titulo = "Recintos y mapas",
            subtitulo = if (estado is Carga.Listo) "${todos.size} ${if (todos.size == 1) "recinto" else "recintos"}" else null,
            onAtras = onCerrar,
            compacto = v.altoBajo,
            acciones = acciones,
        )
        if (ancha && elegido != null) {
            Row(Modifier.weight(1f).fillMaxWidth()) {
                Box(Modifier.width(if (v.dosPaneles) 400.dp else 330.dp).fillMaxHeight()) {
                    CuerpoDeLista(vm, estado, todos, elegido.id, { onFicha(it.id) }, onSesionVencida)
                }
                Box(Modifier.weight(1f).fillMaxHeight()) {
                    FichaDeRecinto(
                        vm = vm, r = elegido, onEditar = { inicio -> onEditar(elegido, inicio) },
                        con3D = con3D, conBloqueo = true, conTitulo = true, modifier = Modifier.fillMaxSize(),
                    )
                }
            }
        } else {
            Box(Modifier.weight(1f).fillMaxWidth()) {
                CuerpoDeLista(vm, estado, todos, null, { onFicha(it.id) }, onSesionVencida)
            }
            if (!ancha) {
                V4PieDeCrear {
                    if (vm.avisoSinSenal) V4Boton("Reintentar", { vm.cargar() }, icono = V4Gl.ArrowClockwise)
                    else V4Boton("Nuevo recinto", onCrear, icono = V4Gl.Plus)
                }
            }
        }
    }
}

/** Las filas de la lista con sus estados: cargando, error, vacío, sin señal con la lista guardada y búsqueda. */
@Composable
private fun CuerpoDeLista(
    vm: RecintosVM,
    estado: Carga<List<Recinto>>,
    todos: List<Recinto>,
    elegidoId: String?,
    onAbrir: (Recinto) -> Unit,
    onSesionVencida: () -> Unit,
) {
    val c = LocalV4.current
    val filtrados = remember(todos, vm.consulta) { filtrarRecintos(todos, vm.consulta) }
    val atenuada = vm.avisoSinSenal
    Column(Modifier.fillMaxSize()) {
        val aviso = vm.aviso
        if (aviso != null) {
            if (vm.avisoSinSenal) AvisoSinSenal(aviso, Modifier.padding(horizontal = V4Dim.Pad).padding(bottom = 12.dp))
            else AvisoLinea(aviso, Modifier.padding(horizontal = V4Dim.Pad).padding(bottom = 12.dp), peligro = true)
        }
        Box(Modifier.weight(1f).fillMaxWidth()) {
            when (estado) {
                is Carga.Cargando -> Column(Modifier.padding(horizontal = V4Dim.Pad), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    repeat(3) { EsqueletoRec(Modifier.fillMaxWidth().height(104.dp)) }
                    Text("Cargando tus recintos…", style = V4Letra.Label, color = c.tx2, modifier = Modifier.padding(top = 8.dp))
                }
                is Carga.Fallo -> ErrorRec(estado.falla, alReintentar = { vm.cargar() }, alSalirDeSesion = onSesionVencida)
                is Carga.Listo -> if (todos.isEmpty()) {
                    VacioRec(Ph.Buildings, "Aún no hay recintos", "Crea el primero y arma su mapa: con una plantilla, describiéndolo o con la foto de un plano.")
                } else {
                    val lista = rememberLazyListState()
                    LazyColumn(
                        Modifier.fillMaxSize().alpha(if (atenuada) 0.6f else 1f).v4OrillasDeLista(lista),
                        state = lista,
                        contentPadding = PaddingValues(horizontal = V4Dim.Pad, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (todos.size > 4) item("buscar") {
                            V4CampoForm(
                                valor = vm.consulta, onCambio = { vm.consulta = it }, etiqueta = "Buscar",
                                marcador = "Nombre o ciudad", modifier = Modifier.padding(bottom = 4.dp),
                            )
                        }
                        if (filtrados.isEmpty()) item("sin") {
                            VacioRec(Ph.MagnifyingGlass, "Sin resultados", "No hay recintos que digan «${vm.consulta.trim()}». Revisa el nombre o la ciudad.")
                        }
                        items(filtrados, key = { it.id }) { r ->
                            FilaRecinto(r, vm.siluetas[r.id], descargando = vm.bajando == r.id, elegida = r.id == elegidoId, onAbrir = { onAbrir(r) })
                        }
                        item("pie") { Spacer(Modifier.height(24.dp)) }
                    }
                }
            }
        }
    }
}

/** Botón de ícono de 48 dp (cumple el área de toque), con su descripción para el lector de pantalla. */
@Composable
fun BotonIcono(icono: androidx.compose.ui.graphics.vector.ImageVector, descripcion: String, habilitado: Boolean = true, onClick: () -> Unit) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(48.dp)
            .clip(RoundedCornerShape(24.dp))
            .clickable(enabled = habilitado, onClickLabel = descripcion, role = Role.Button, onClick = onClick)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) { Icon(icono, null, tint = if (habilitado) c.tx else c.tx3, modifier = Modifier.size(24.dp)) }
}
