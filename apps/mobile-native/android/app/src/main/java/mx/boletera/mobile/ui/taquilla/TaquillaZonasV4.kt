package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.request.crossfade
import mx.boletera.mobile.BuildConfig
import mx.boletera.mobile.data.MomentoFuncion
import mx.boletera.mobile.data.PosFuncion
import mx.boletera.mobile.data.PosOferta
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.data.momentoDeFuncion
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.comprador.urlImagen
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.mapa.CapaPlano
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.LocalV4Tinte
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.colorDeZonaDeVenta
import mx.boletera.mobile.ui.v4.fraccionDisponible
import mx.boletera.mobile.ui.v4.quedanPocos
import mx.boletera.mobile.ui.v4.v4EstiloPlano

/*
 * Vender en el diseño v4 (21-12-2026): cada zona es una tarjeta con su color (el mismo que tiene en el plano de «Elegir lugar exacto»),
 * el precio grande y una barra de lo que queda; la función lleva la miniatura de su arte. Solo cambia cómo se ve: elegir zona, cambiar
 * la cantidad y todo lo demás lo sigue haciendo el mismo `TaquillaViewModel`.
 */

/** Una zona a la venta: color, nombre, precio grande, barra de disponibles y, a la derecha, «+» o «− N +». */
@Composable
internal fun TarjetaDeZonaV4(
    vm: TaquillaViewModel,
    oferta: PosOferta,
    titulo: String,
    todas: List<PosOferta>,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val estilo = remember(c, tinte) { v4EstiloPlano(c, tinte, CapaPlano.PRECIO) }
    val color = remember(todas, oferta, estilo) { Color(colorDeZonaDeVenta(todas, oferta, estilo)) }
    val elegida = oferta.id == vm.zonaId
    val agotada = oferta.agotada
    val libres = oferta.libres
    val pocos = quedanPocos(oferta)
    val fraccion = remember(oferta) { fraccionDisponible(oferta) }
    val forma = RoundedCornerShape(V4Dim.RLg)
    val estado = when {
        agotada -> "Agotado"
        libres != null -> if (libres == 1) "1 disponible" else "$libres disponibles"
        else -> "Disponible"
    }
    val colorEstado = when {
        agotada -> c.bad
        elegida -> V4Oro.C200
        pocos -> c.warn
        else -> c.tx2
    }
    val colorBarra = when {
        agotada -> c.bad
        elegida -> V4Oro.C300
        pocos -> c.warn
        else -> color
    }
    BoxWithConstraints(modifier.fillMaxWidth()) {
        val angosta = maxWidth < 330.dp
        val controles: @Composable () -> Unit = {
            when {
                agotada -> BotonPaso(mas = true, descripcion = "Zona agotada", onClick = {}, habilitado = false)
                elegida -> ContadorSobreNegro(
                    valor = vm.cantidad,
                    onMenos = { vm.cambiarCantidad(-1) },
                    onMas = { vm.cambiarCantidad(1) },
                    // Con lugar exacto la cantidad es la de asientos: para cambiarla se cambian los asientos.
                    puedeBajar = vm.asientos.isEmpty() && vm.cantidad > 1,
                    puedeSubir = vm.asientos.isEmpty() && vm.zonaActual() != null && vm.cantidad < vm.maximoDeBoletos(),
                )
                else -> BotonPaso(mas = true, descripcion = "Elegir $titulo", onClick = { vm.elegirZona(oferta.id) })
            }
        }
        Column(
            Modifier
                .fillMaxWidth()
                .clip(forma)
                .background(if (elegida) V4Negro else c.card)
                .border(if (elegida) 2.dp else 1.dp, if (elegida) V4Oro.C300 else c.line2, forma)
                .semantics { selected = elegida }
                .clickable(enabled = !agotada, role = Role.RadioButton) { if (elegida) vm.cambiarCantidad(1) else vm.elegirZona(oferta.id) }
                .padding(horizontal = 16.dp, vertical = 14.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    Modifier
                        .size(width = 6.dp, height = 48.dp)
                        .clip(RoundedCornerShape(3.dp))
                        .background(if (agotada) color.copy(alpha = 0.45f) else color),
                )
                Spacer(Modifier.width(12.dp))
                Text(
                    titulo,
                    color = if (agotada) c.tx3 else if (elegida) Color.White else c.tx,
                    style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp),
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(10.dp))
                // El precio con su propio espacio: nunca se aprieta contra lo de al lado.
                ConLetraAcotada(1.3f) {
                    Monto(dinero(oferta.precio), tamano = 28.sp, color = if (agotada) c.tx3 else if (elegida) Color.White else c.tx, alineacion = TextAlign.End)
                }
            }
            // Sin `totalQuantity` del servidor no hay barra: no se inventa un aforo (solo se dice «N disponibles»).
            if (fraccion != null) {
                Spacer(Modifier.height(12.dp))
                Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(50)).background(if (elegida) Color.White.copy(alpha = 0.18f) else c.bg2)) {
                    Box(
                        Modifier
                            .fillMaxWidth(if (agotada) 1f else fraccion)
                            .fillMaxHeight()
                            .clip(RoundedCornerShape(50))
                            .background(if (agotada) colorBarra.copy(alpha = 0.35f) else colorBarra),
                    )
                }
            }
            Spacer(Modifier.height(8.dp))
            if (angosta) {
                Text(
                    estado,
                    color = colorEstado,
                    style = V4Letra.Meta.copy(fontSize = 15.sp),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(6.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { controles() }
            } else {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            estado,
                            color = colorEstado,
                            style = V4Letra.Strong.copy(fontSize = 15.sp),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        oferta.total?.takeIf { it > 0 && libres != null }?.let {
                            Text("de $it", color = if (elegida) Color.White.copy(alpha = 0.72f) else c.tx3, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 1)
                        }
                    }
                    Spacer(Modifier.width(8.dp))
                    controles()
                }
            }
        }
    }
}

/** «− N +» de la zona elegida, claro sobre su tarjeta negra. Mismos nombres para el lector de pantalla que `ContadorPlano`. */
@Composable
private fun ContadorSobreNegro(valor: Int, onMenos: () -> Unit, onMas: () -> Unit, puedeBajar: Boolean, puedeSubir: Boolean) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        PasoSobreNegro(V4Gl.Minus, "Quitar un boleto", puedeBajar, onMenos)
        Text(valor.toString(), color = Color.White, style = V4Letra.FigS.copy(fontSize = 24.sp), textAlign = TextAlign.Center, maxLines = 1, modifier = Modifier.widthIn(min = 44.dp))
        PasoSobreNegro(V4Gl.Plus, "Agregar un boleto", puedeSubir, onMas, relleno = true)
    }
}

@Composable
private fun PasoSobreNegro(icono: Int, descripcion: String, habilitado: Boolean, onClick: () -> Unit, relleno: Boolean = false) {
    val fondo = if (relleno && habilitado) V4Oro.C200 else Color.White.copy(alpha = 0.14f)
    val tinta = if (relleno && habilitado) V4Negro else Color.White.copy(alpha = if (habilitado) 1f else 0.4f)
    Box(
        Modifier.size(tamanoDePaso()).clip(CircleShape).background(fondo).clickable(enabled = habilitado, role = Role.Button, onClickLabel = descripcion, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) { V4Icono(icono, tinta, tam = 24.dp, descripcion = descripcion) }
}

/**
 * La zona en tableta y teléfono acostado (diseño 94): tarjeta alta con el nombre arriba, el precio enorme en medio, «N disponibles» y la
 * barra al pie, y una banda del color de la zona a la izquierda. La elegida va en negro con filo champaña y una palomita; la
 * cantidad se cambia en el panel «Venta» de al lado, no aquí. Agotada: apagada y sin tocar, pero legible.
 */
@Composable
internal fun TarjetaDeZonaGrande(
    vm: TaquillaViewModel,
    oferta: PosOferta,
    titulo: String,
    todas: List<PosOferta>,
    modifier: Modifier = Modifier,
    /** Teléfono acostado: letras y alto más chicos para que quepan dos filas junto al carrito. */
    compacta: Boolean = false,
    /**
     * Pocas zonas (una sola fila) en tableta: la tarjeta crece y, arriba, lleva el arte del evento para no dejar media pantalla vacía.
     * Con muchas zonas, o en teléfono acostado, no cambia nada.
     */
    alta: Boolean = false,
    /** El arte del evento (`PosFuncion.imagen`); sin él la tarjeta alta solo crece, sin banda. */
    arte: String? = null,
) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val estilo = remember(c, tinte) { v4EstiloPlano(c, tinte, CapaPlano.PRECIO) }
    val color = remember(todas, oferta, estilo) { Color(colorDeZonaDeVenta(todas, oferta, estilo)) }
    val conArte = alta && !compacta && !arte.isNullOrBlank()
    val elegida = oferta.id == vm.zonaId
    val agotada = oferta.agotada
    val libres = oferta.libres
    val pocos = quedanPocos(oferta)
    val fraccion = remember(oferta) { fraccionDisponible(oferta) }
    val forma = RoundedCornerShape(if (compacta) V4Dim.RMd else V4Dim.RLg)
    val estado = when {
        agotada -> "Agotado"
        libres != null -> if (libres == 1) "1 disponible" else "$libres disponibles"
        else -> "Disponible"
    }
    val colorEstado = when {
        agotada -> c.bad
        elegida -> V4Oro.C200
        pocos -> c.warn
        else -> c.tx2
    }
    val fondo = if (elegida) V4Negro else c.card
    Box(
        modifier
            .fillMaxHeight()
            .clip(forma)
            .background(fondo)
            .border(if (elegida) 2.dp else 1.dp, if (elegida) V4Oro.C300 else c.line, forma)
            .semantics { selected = elegida }
            .clickable(enabled = !agotada, role = Role.RadioButton) { vm.elegirZona(oferta.id) },
    ) {
        Column(Modifier.fillMaxWidth()) {
            if (conArte) ArteDeLaZona(arte, color, fondo)
            Box(Modifier.fillMaxWidth()) {
                // La franja de color va de donde termina la foto (o del borde de arriba) al borde de abajo: la forma de la tarjeta la
                // recorta. Con alto fijo y centrada arrancaba a media tarjeta cuando hay foto.
                Row(Modifier.matchParentSize()) {
                    Box(
                        Modifier
                            .width(6.dp)
                            .fillMaxHeight()
                            .background(if (agotada) color.copy(alpha = 0.4f) else color),
                    )
                }
                Column(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = if (compacta) 112.dp else if (alta) 232.dp else 208.dp)
                        .fillMaxHeight()
                        .padding(start = if (compacta) 16.dp else 22.dp, end = if (compacta) 12.dp else 18.dp)
                        .padding(vertical = if (compacta) 10.dp else 18.dp),
                    verticalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(verticalAlignment = Alignment.Top) {
                        Text(
                            titulo,
                            color = if (agotada) c.tx3 else if (elegida) Color.White else c.tx,
                            style = V4Letra.Section.copy(fontSize = if (compacta) 18.sp else 26.sp, lineHeight = if (compacta) 22.sp else 32.sp),
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.weight(1f),
                        )
                        if (elegida) {
                            Spacer(Modifier.width(8.dp))
                            Box(Modifier.size(if (compacta) 26.dp else 36.dp).clip(CircleShape).background(V4Oro.C200), contentAlignment = Alignment.Center) {
                                V4Icono(V4Gl.Check, V4Negro, tam = if (compacta) 16.dp else 22.dp, descripcion = "Zona elegida")
                            }
                        }
                    }
                    Column {
                        ConLetraAcotada(1.3f) {
                            Monto(dinero(oferta.precio), tamano = if (compacta) 26.sp else 44.sp, color = if (agotada) c.tx3 else if (elegida) Color.White else c.tx, alineacion = TextAlign.Start)
                        }
                        Text(
                            estado,
                            color = colorEstado,
                            style = V4Letra.Strong.copy(fontSize = if (compacta) 14.sp else 20.sp, lineHeight = if (compacta) 18.sp else 26.sp),
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    val altoBarra = if (compacta) 6.dp else 10.dp
                    if (fraccion != null) {
                        Box(Modifier.fillMaxWidth().height(altoBarra).clip(RoundedCornerShape(50)).background(if (elegida) Color.White.copy(alpha = 0.18f) else c.bg2)) {
                            Box(
                                Modifier
                                    .fillMaxWidth(if (agotada) 1f else fraccion)
                                    .fillMaxHeight()
                                    .clip(RoundedCornerShape(50))
                                    .background(
                                        when {
                                            agotada -> c.bad.copy(alpha = 0.35f)
                                            elegida -> V4Oro.C300
                                            pocos -> c.warn
                                            else -> color
                                        },
                                    ),
                            )
                        }
                    } else {
                        // Sin total no se pinta la barra, pero se guarda su sitio para que la tarjeta no cambie de forma.
                        Spacer(Modifier.fillMaxWidth().height(altoBarra))
                    }
                }
            }
        }
    }
}

/** Alto de la banda con el arte del evento en la tarjeta alta de zona. */
private val ALTO_ARTE_ZONA = 176.dp

/**
 * El arte del evento arriba de la tarjeta de zona, con un fundido hacia el fondo de la tarjeta para que el nombre y el precio
 * se lean sin una raya dura, y un velo del color de la zona. Mientras llega la imagen (o si no llega) queda un lavado del color de la zona, nunca un hueco.
 * Es decorativa: el nombre de la zona ya lo lee la tarjeta.
 */
@Composable
private fun ArteDeLaZona(url: String?, color: Color, fondo: Color) {
    val contexto = LocalContext.current
    val final = remember(url) { urlImagen(url, BuildConfig.WEB_BASE_URL, 720) }
    Box(
        Modifier
            .fillMaxWidth()
            .height(ALTO_ARTE_ZONA)
            .background(Brush.verticalGradient(listOf(color.copy(alpha = 0.34f), color.copy(alpha = 0.10f))))
            .clearAndSetSemantics { },
    ) {
        if (final != null) {
            AsyncImage(
                model = remember(final) { ImageRequest.Builder(contexto).data(final).crossfade(180).build() },
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        }
        // Un velo del color de la zona: con el mismo arte en dos tarjetas, cada una se distingue por su color.
        Box(Modifier.fillMaxSize().background(color.copy(alpha = 0.22f)))
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(0.45f to Color.Transparent, 1f to fondo)))
    }
}

/** La función que se vende: miniatura de su arte (o su inicial), el nombre, cuándo y dónde, y el vaivén si hay más que elegir. */
@Composable
internal fun SelectorDeFuncionV4(funcion: PosFuncion, puedeCambiar: Boolean, compacta: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(
        Modifier.fillMaxWidth(),
        radio = V4Dim.RLg,
        onClick = if (puedeCambiar) onClick else null,
        etiquetaDeToque = "Cambiar de función",
        relleno = PaddingValues(horizontal = 12.dp, vertical = if (compacta) 8.dp else 12.dp),
    ) {
        Row(Modifier.heightIn(min = if (compacta) 48.dp else 64.dp), verticalAlignment = Alignment.CenterVertically) {
            PosterDeEvento(funcion.imagen, funcion.titulo, funcion.inicio, ancho = if (compacta) 40.dp else 52.dp, color = V4Oro.C400, conFecha = false, zona = funcion.zona)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(
                    funcion.titulo,
                    color = c.tx,
                    style = V4Letra.Strong.copy(fontSize = if (compacta) 17.sp else 19.sp, lineHeight = 24.sp),
                    maxLines = if (compacta && puedeCambiar) 1 else 2,
                    overflow = TextOverflow.Ellipsis,
                )
                val detalle = detalleDeFuncion(funcion)
                if (detalle.isNotBlank()) {
                    Text(detalle, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp), maxLines = if (compacta) 1 else 2, overflow = TextOverflow.Ellipsis)
                }
            }
            if (puedeCambiar) {
                Spacer(Modifier.width(8.dp))
                V4Icono(V4Gl.CaretDown, c.tx2, tam = 22.dp, descripcion = "Cambiar de función")
            }
        }
    }
}

/** Una función de la lista «¿Qué función vendes?»: miniatura del arte, momento, nombre, fecha y, si es la actual, la marca. */
@Composable
internal fun FilaDeFuncionV4(funcion: PosFuncion, activa: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    val momento = momentoDeFuncion(funcion.inicio, zona = funcion.zona)
    val detalle = detalleDeFuncion(funcion)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(V4Dim.RMd))
            .clickable(role = Role.Button, onClick = onClick)
            .heightIn(min = 72.dp)
            .padding(vertical = 8.dp, horizontal = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PosterDeEvento(funcion.imagen, funcion.titulo, funcion.inicio, ancho = 52.dp, color = V4Oro.C400, conFecha = false, zona = funcion.zona)
        Spacer(Modifier.width(14.dp))
        Column(Modifier.weight(1f)) {
            momento.etiqueta?.let {
                V4Insignia(it, if (momento == MomentoFuncion.EN_CURSO) V4Tono.Ok else V4Tono.Atencion)
                Spacer(Modifier.height(4.dp))
            }
            Text(funcion.titulo, color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
            if (detalle.isNotBlank()) Text(detalle, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Spacer(Modifier.width(8.dp))
        if (activa) V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 28.dp, descripcion = "Función elegida")
    }
}
