package mx.boletera.mobile.ui.v4

import mx.boletera.mobile.ui.comun.ConLetraAcotada
import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.clickable
import androidx.compose.material3.Icon
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ResumenEvento
import mx.boletera.mobile.data.RitmoEvento
import mx.boletera.mobile.data.etiquetaEstadoEvento
import mx.boletera.mobile.ui.admin.EtiquetaEvento
import mx.boletera.mobile.ui.admin.EventoVista
import mx.boletera.mobile.ui.admin.TonoEtiqueta
import mx.boletera.mobile.ui.admin.cuantos
import mx.boletera.mobile.ui.admin.etiquetaDeEvento
import mx.boletera.mobile.ui.admin.notaDeDinero
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge

/*
 * El evento por dentro, diseño v4 (maqueta 31-evento-resumen): cabecera de arte con el artista a la derecha y el título a la
 * izquierda (nunca texto sobre la cara), pestañas en pastilla y, en Resumen, la tarjeta oscura con los boletos vendidos, el anillo
 * contra lo que pide la fecha y tres cifras. Las demás pestañas (Zonas, Días, Dinero, Gestionar) siguen con su contenido.
 */

/** Un tile de color con un glifo blanco: el módulo de una cifra o de una fila (verde Disponibles, ámbar Apartados, azul Cobrado…). */
@Composable
internal fun V4TileDeGlifo(@DrawableRes glifo: Int, color: Color, modifier: Modifier = Modifier, tam: Dp = 40.dp) {
    val forma = RoundedCornerShape(tam * 0.28f)
    Box(
        modifier
            .size(tam)
            .clip(forma)
            .background(Brush.verticalGradient(listOf(lerp(color, Color.White, 0.16f), color))),
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(glifo, Color.White, tam = tam * 0.56f)
    }
}

/** Lo mismo que `V4TileDeGlifo` para un ícono vectorial (los `Ph.*` de las filas de ajustes y gestión). */
@Composable
internal fun V4TileDeIcono(icono: ImageVector, color: Color, modifier: Modifier = Modifier, tam: Dp = 40.dp) {
    val forma = RoundedCornerShape(tam * 0.28f)
    Box(
        modifier
            .size(tam)
            .clip(forma)
            .background(Brush.verticalGradient(listOf(lerp(color, Color.White, 0.16f), color))),
        contentAlignment = Alignment.Center,
    ) {
        Icon(icono, contentDescription = null, tint = Color.White, modifier = Modifier.size(tam * 0.56f))
    }
}

/**
 * El color de módulo de una fila de gestión o de ajustes: el mismo color para la misma cosa en todas las pantallas (Cupones siempre
 * orquídea, Exportar siempre pizarra). Una fila que no está en la tabla toma un color fijo según su título, nunca gris.
 */
internal fun v4ColorDeFila(titulo: String): Color {
    val t = titulo.lowercase(java.util.Locale.ROOT)
    return when {
        "editar" in t -> V4Modulos.Azul
        "publicar" in t -> V4Modulos.Esmeralda
        "duplicar" in t -> V4Modulos.Turquesa
        "operación de venta" in t -> V4Modulos.Ambar
        "lista de espera" in t -> V4Modulos.Violeta
        "avísame" in t -> V4Modulos.Magenta
        "meta" in t -> V4Modulos.Esmeralda
        "cupon" in t -> V4Modulos.Orquidea
        "promotor" in t -> V4Modulos.Azul
        "estado de cuenta" in t -> V4Modulos.Turquesa
        "exportar" in t -> V4Modulos.Pizarra
        "celular" in t -> V4Modulos.Azul
        "apariencia" in t -> V4Modulos.Violeta
        "notificaciones" in t -> V4Modulos.Ambar
        "whatsapp" in t -> V4Modulos.Esmeralda
        "soporte" in t -> V4Modulos.Azul
        "términos" in t -> V4Modulos.Pizarra
        "privacidad" in t -> V4Modulos.Turquesa
        "baja" in t -> V4Modulos.Pizarra
        else -> listOf(
            V4Modulos.Azul, V4Modulos.Esmeralda, V4Modulos.Ambar, V4Modulos.Violeta, V4Modulos.Turquesa,
            V4Modulos.Magenta, V4Modulos.Orquidea, V4Modulos.Coral,
        )[((t.hashCode() % 8) + 8) % 8]
    }
}

/**
 * Un grupo de filas de gestión o de ajustes con el diseño v4: título de sección en la letra de títulos, una tarjeta blanca y en cada
 * fila un ícono de color en tile redondeado, el título, una línea de apoyo, el valor y la flecha. Recibe las mismas `DatosFila` que
 * el grupo de siempre (`GrupoBT`), así que las pantallas solo cambian el nombre de la pieza.
 */
@Composable
internal fun V4GrupoAdmin(filas: List<DatosFila>, modifier: Modifier = Modifier, titulo: String? = null, heredarPiel: Boolean = false) {
    if (filas.isEmpty()) return
    val grupo: @Composable () -> Unit = {
        Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
            if (titulo != null) V4SeccionConCuenta(titulo, null)
            V4Tarjeta {
                filas.forEachIndexed { i, f -> V4FilaDeGrupo(f, conLinea = i > 0) }
            }
        }
    }
    // `heredarPiel`: dentro de la Puerta (siempre Noche) el grupo toma los colores que ya trae el árbol; sin esto V4Piel resolvía
    // Marfil por la apariencia de la app y salía una tarjeta blanca con título negro sobre negro.
    if (heredarPiel) grupo() else V4Piel { grupo() }
}

@Composable
private fun V4FilaDeGrupo(f: DatosFila, conLinea: Boolean) {
    val c = LocalV4.current
    val color = if (f.peligro) c.bad else f.colorIcono ?: v4ColorDeFila(f.titulo)
    val onClick = f.onClick
    val contexto = LocalContext.current
    // El ícono 3D del módulo si el paquete lo trae; si no, el tile de color con glifo. Lo peligroso se queda rojo y plano.
    val claveV5 = remember(f.titulo, f.peligro) {
        if (f.peligro) null
        else v4ClaveDeModuloDeFila(f.titulo)?.takeIf { contexto.resources.getIdentifier("v5_mod_$it", "drawable", contexto.packageName) != 0 }
    }
    val conIniciales = f.iniciales != null
    val conAdorno = f.icono != null || claveV5 != null || conIniciales
    Column(
        Modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(role = if (f.interruptor != null) Role.Switch else Role.Button, onClick = onClick) else Modifier),
    ) {
        if (conLinea) V4Linea(Modifier.padding(start = if (conAdorno) 74.dp else 16.dp))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            when {
                conIniciales -> {
                    // Una persona: sus iniciales en un círculo del color de su rol (nunca el mismo dibujo para todos).
                    V4AvatarIniciales(f.iniciales.orEmpty(), f.matiz ?: v4MatizDe(f.titulo), tam = 44.dp, modulo = f.moduloDeIniciales)
                    Spacer(Modifier.width(14.dp))
                }
                claveV5 != null -> {
                    V4IconoModulo(claveV5, tam = 48.dp)
                    Spacer(Modifier.width(10.dp))
                }
                f.icono != null -> {
                    // En la misma casilla de 48 que los íconos 3D: antes quedaba 4 dp a la izquierda de ellos.
                    Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) { V4TileDeIcono(f.icono, color) }
                    Spacer(Modifier.width(10.dp))
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(f.titulo, color = if (f.peligro) c.bad else c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (f.subtitulo != null) Text(f.subtitulo, color = c.tx3, style = V4Letra.Meta, maxLines = 4, overflow = TextOverflow.Ellipsis)
            }
            if (f.valor != null) {
                Spacer(Modifier.width(8.dp))
                Text(f.valor, color = c.tx2, style = V4Letra.Label, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 160.dp))
            }
            when {
                f.interruptor != null -> {
                    Spacer(Modifier.width(8.dp))
                    // Solo se dibuja: el toque lo recibe la fila entera.
                    Switch(
                        checked = f.interruptor,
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
                f.marcada -> {
                    Spacer(Modifier.width(8.dp))
                    V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 24.dp, descripcion = "Abierta")
                }
                f.chevron && onClick != null -> {
                    Spacer(Modifier.width(8.dp))
                    V4Icono(V4Gl.CaretRight, c.tx3, tam = 14.dp)
                }
            }
        }
    }
}

/**
 * Fila de lista con el ícono de módulo a color a la izquierda: la imagen del módulo si el paquete de íconos ya la trae
 * (`v5_mod_<clave>`), y si no un tile de color con el glifo blanco (nunca el cuadro gris de respaldo).
 */
@Composable
internal fun V4FilaConTile(
    titulo: String,
    claveDeModulo: String,
    @DrawableRes glifo: Int,
    color: Color,
    modifier: Modifier = Modifier,
    subtitulo: String? = null,
    onClick: (() -> Unit)? = null,
    conLinea: Boolean = false,
    fin: (@Composable RowScope.() -> Unit)? = null,
) {
    val c = LocalV4.current
    val contexto = LocalContext.current
    val hayImagen = remember(claveDeModulo) { contexto.resources.getIdentifier("v5_mod_$claveDeModulo", "drawable", contexto.packageName) != 0 }
    Column(
        modifier
            .fillMaxWidth()
            .then(if (onClick != null) Modifier.clickable(role = Role.Button, onClick = onClick) else Modifier),
    ) {
        if (conLinea) V4Linea(Modifier.padding(start = 74.dp))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // La imagen del módulo ocupa ~83 % de su lienzo: a 48 dp se ve de 40, igual que el tile de color.
            if (hayImagen) {
                V4IconoModulo(claveDeModulo, tam = 48.dp)
                Spacer(Modifier.width(10.dp))
            } else {
                Box(Modifier.size(48.dp), contentAlignment = Alignment.Center) { V4TileDeGlifo(glifo, color) }
                Spacer(Modifier.width(10.dp))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (subtitulo != null) Text(subtitulo, color = c.tx3, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
            if (fin != null) {
                Spacer(Modifier.width(12.dp))
                fin()
            }
        }
    }
}

/** Píldora de estado sobre una foto o una tarjeta oscura: punto y palabra del tono, fondo sólido (foto) o translúcido (tarjeta). */
@Composable
internal fun V4PildoraSobreOscuro(texto: String, tono: V4Tono, solida: Boolean, modifier: Modifier = Modifier) {
    // Los tonos de la paleta Noche (la píldora siempre va sobre una foto o una tarjeta oscura): sólida con letra negra o translúcida.
    val n = V4Paleta.Noche
    val (fondo, letra) = when (tono) {
        V4Tono.Ok -> if (solida) n.ok to V4Negro else n.okBg to n.ok
        V4Tono.Info -> if (solida) n.info to V4Negro else n.infoBg to n.info
        V4Tono.Atencion -> if (solida) n.warn to V4Negro else n.warnBg to n.warn
        V4Tono.Error -> if (solida) n.bad to V4Negro else n.badBg to n.bad
        V4Tono.Neutro -> if (solida) Color.White.copy(alpha = 0.22f) to Color.White else Color.White.copy(alpha = 0.12f) to Color.White.copy(alpha = 0.85f)
    }
    Row(
        modifier.clip(RoundedCornerShape(50)).background(fondo).padding(horizontal = 14.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(8.dp).clip(CircleShape).background(letra))
        Spacer(Modifier.width(8.dp))
        Text(texto, color = letra, style = V4Letra.LabelStrong, maxLines = 2)
    }
}

internal fun tonoDeEstadoEvento(estado: String): V4Tono = when (estado) {
    "LIVE", "SCHEDULED" -> V4Tono.Ok
    "CANCELLED" -> V4Tono.Error
    "RESCHEDULED" -> V4Tono.Atencion
    else -> V4Tono.Neutro
}

/**
 * La cabecera de arte: la foto del evento a la derecha con la cara libre, un fondo oscuro que la funde con la columna del texto a
 * la izquierda (volver, estado, título, cuándo y dónde). Con letra enorme el texto crece hacia abajo y la foto se queda de fondo.
 */
@Composable
internal fun V4CabeceraDeEvento(
    titulo: String,
    cuando: String,
    lugar: String,
    imagen: String?,
    estado: String?,
    mostrarVolver: Boolean,
    volverA: String,
    onVolver: () -> Unit,
    modifier: Modifier = Modifier,
    /** Quien la usa pinta el botón de volver fijo encima: aquí solo se le guarda el lugar. */
    volverFijo: Boolean = false,
    /**
     * A sangre: la foto sube hasta el borde de arriba, por debajo de la barra de estado, y solo las esquinas de abajo van redondas
     * (maqueta 31). Falso en el panel de una tableta, donde la cabecera es una tarjeta con aire alrededor.
     */
    sangrado: Boolean = false,
) {
    val forma = if (sangrado) RoundedCornerShape(bottomStart = V4Dim.R2xl, bottomEnd = V4Dim.R2xl) else RoundedCornerShape(30.dp)
    val fondo = V4Negro
    // Teléfono acostado (menos de 480 dp de alto): la cabecera de 250 dp se comía toda la pantalla y no dejaba ver el contenido; ahí
    // se vuelve una franja baja con volver a la izquierda y el texto a su lado.
    val bajo = LocalConfiguration.current.screenHeightDp < 480
    Box(modifier.fillMaxWidth().clip(forma).background(fondo)) {
        Box(Modifier.matchParentSize()) {
            V4ImagenEvento(
                imagen, titulo,
                Modifier.align(Alignment.CenterEnd).fillMaxHeight().fillMaxWidth(0.64f),
                anchoPx = 900, tituloDeRespaldo = false,
            )
            // El fondo se funde con la foto de izquierda a derecha: el texto vive sobre el oscuro y la cara queda limpia.
            Box(
                Modifier.matchParentSize().background(
                    Brush.horizontalGradient(0f to fondo, 0.38f to fondo, 0.50f to fondo.copy(alpha = 0.80f), 0.64f to fondo.copy(alpha = 0.42f), 0.84f to Color.Transparent),
                ),
            )
            // Un velo abajo para que la fecha y la sede se lean aunque la foto sea clara.
            Box(
                Modifier.matchParentSize().background(
                    Brush.verticalGradient(0.50f to Color.Transparent, 1f to fondo.copy(alpha = 0.78f)),
                ),
            )
        }
        if (bajo) {
            Row(
                Modifier
                    .fillMaxWidth()
                    .then(if (sangrado) Modifier.statusBarsPadding() else Modifier)
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (mostrarVolver && volverFijo) Spacer(Modifier.width(48.dp))
                else if (mostrarVolver) V4BotonIcono(V4Gl.CaretLeft, "Volver a $volverA", onVolver, sobreArte = true, tam = 48.dp)
                Column(Modifier.widthIn(max = 420.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (estado != null) V4PildoraSobreOscuro(etiquetaEstadoEvento(estado), tonoDeEstadoEvento(estado), solida = true)
                    Text(
                        titulo,
                        color = Color.White,
                        style = V4Letra.Title.copy(fontSize = 26.sp, lineHeight = 30.sp),
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.semantics { heading() },
                    )
                    val detalle = v4SinPartirTramos(listOf(cuando, lugar).filter { it.isNotBlank() }.joinToString(" · "))
                    if (detalle.isNotBlank()) Text(detalle, color = Color.White.copy(alpha = 0.88f), style = V4Letra.Label, maxLines = 2)
                }
            }
        } else Column(
            Modifier
                .fillMaxWidth()
                .then(if (sangrado) Modifier.statusBarsPadding() else Modifier)
                .heightIn(min = 250.dp)
                .padding(horizontal = 20.dp, vertical = 14.dp),
            verticalArrangement = Arrangement.SpaceBetween,
        ) {
            if (mostrarVolver && volverFijo) {
                Spacer(Modifier.height(48.dp))
            } else if (mostrarVolver) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver a $volverA", onVolver, sobreArte = true, tam = 48.dp)
            } else {
                Spacer(Modifier.height(1.dp))
            }
            // En la tarjeta de una tableta (sin sangrar) la columna del texto es más ancha: fecha y recinto caben cada uno en su renglón.
            Column(Modifier.widthIn(max = if (sangrado) 230.dp else 320.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                if (estado != null) V4PildoraSobreOscuro(etiquetaEstadoEvento(estado), tonoDeEstadoEvento(estado), solida = true)
                Text(
                    titulo,
                    color = Color.White,
                    style = V4Letra.Title.copy(fontSize = 30.sp, lineHeight = 34.sp),
                    maxLines = 4,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                if (cuando.isNotBlank()) Text(v4SinPartirTramos(cuando), color = Color.White.copy(alpha = 0.92f), style = V4Letra.LabelStrong, maxLines = 3)
                if (lugar.isNotBlank()) Text(v4SinPartirTramos(lugar), color = Color.White.copy(alpha = 0.78f), style = V4Letra.Label, maxLines = 3)
            }
        }
    }
}

/**
 * Las pestañas del evento en pastilla, en una fila que corre de lado: Resumen · Zonas · Días · Dinero · Gestionar. La fila se
 * desplaza sola a la elegida (dejando asomar la anterior) y un velo en la orilla avisa que hay más a ese lado: ninguna se queda cortada
 * sin que se note que se puede deslizar.
 */
@Composable
internal fun V4PestanasDeEvento(etiquetas: List<String>, activa: Int, onElegir: (Int) -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val estado = rememberLazyListState()
    val asomaPx = with(LocalDensity.current) { 56.dp.roundToPx() }
    LaunchedEffect(activa, etiquetas.size) {
        // La elegida con la anterior asomando; en la primera, al inicio; en la última, la fila llega a su fin y se ve completa.
        estado.animateScrollToItem(activa.coerceIn(0, (etiquetas.size - 1).coerceAtLeast(0)), if (activa > 0) -asomaPx else 0)
    }
    Box(modifier.fillMaxWidth()) {
        LazyRow(
            Modifier.fillMaxWidth(),
            state = estado,
            contentPadding = PaddingValues(horizontal = V4Dim.Pad),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            itemsIndexed(etiquetas) { i, e ->
                V4ChipFiltro(e, activo = i == activa, onClick = { onElegir(i) })
            }
        }
        if (estado.canScrollForward) {
            Box(
                Modifier
                    .align(Alignment.CenterEnd)
                    .width(36.dp)
                    .height(48.dp)
                    .background(Brush.horizontalGradient(listOf(Color.Transparent, c.bg))),
            )
        }
        if (estado.canScrollBackward) {
            Box(
                Modifier
                    .align(Alignment.CenterStart)
                    .width(24.dp)
                    .height(48.dp)
                    .background(Brush.horizontalGradient(listOf(c.bg, Color.Transparent))),
            )
        }
    }
}

/**
 * La barra a la que se pliega la cabecera al desplazar: el nombre del evento y la flecha de volver sobre el fondo de la pantalla,
 * debajo de la barra de estado. `fraccion` va de 0 (cabecera a la vista) a 1 (cabecera ya arriba, barra completa).
 */
@Composable
internal fun V4BarraPlegadaDeEvento(
    titulo: String,
    fraccion: Float,
    mostrarVolver: Boolean,
    modifier: Modifier = Modifier,
) {
    if (fraccion <= 0.02f) return
    val c = LocalV4.current
    Column(
        modifier
            .fillMaxWidth()
            .background(c.bg.copy(alpha = fraccion))
            .statusBarsPadding(),
    ) {
        Row(Modifier.fillMaxWidth().height(56.dp).padding(horizontal = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            // El botón de volver va fijo encima (DetalleEvento): aquí solo su lugar.
            if (mostrarVolver) Spacer(Modifier.width(52.dp))
            Text(
                titulo,
                color = c.tx.copy(alpha = fraccion),
                style = V4Letra.Section,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(start = if (mostrarVolver) 4.dp else 12.dp, end = 16.dp).semantics { heading() },
            )
        }
        V4Linea(Modifier.graphicsLayer { alpha = fraccion })
    }
}

/**
 * La pestaña Resumen: la tarjeta oscura de boletos vendidos (cifra, anillo, ritmo esperado y «Ver N ventas»), tres cifras
 * (Disponibles, Apartados si hay, Ya entraron) y lo cobrado por órdenes si hay órdenes. Las reglas de cada cifra son las de siempre.
 */
@Composable
internal fun V4ResumenDeEvento(r: ResumenEvento, ritmo: RitmoEvento?, onVerOrdenes: (() -> Unit)?, onVer3D: (() -> Unit)? = null) {
    val c = LocalV4.current
    val tx = r.totales
    val letraEnorme = LocalDensity.current.fontScale >= 1.25f
    val ev = remember(r, ritmo) {
        EventoVista(r.id, r.titulo, r.imagen, r.empieza, r.estado, r.lugar, tx.vendidos, tx.capacidad, ritmo, r.zona)
    }
    val etiqueta = etiquetaDeEvento(ev)?.takeIf { it.texto != etiquetaEstadoEvento(r.estado) }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        TarjetaDeBoletos(r, ev, etiqueta, letraEnorme, onVerOrdenes)
        if (onVer3D != null) TarjetaDelMapa3D(r.lugar, onVer3D)
        val tiles = buildList {
            add(Triple("Disponibles", FormatoEquipo.entero(tx.disponibles), "boletos"))
            if (tx.retenidos > 0) add(Triple("Apartados", FormatoEquipo.entero(tx.retenidos), "a_atorados"))
            add(Triple("Ya entraron", FormatoEquipo.entero(tx.adentro), "puerta"))
        }
        if (letraEnorme) {
            tiles.forEach { (nombre, cifra, modulo) ->
                V4Tarjeta(relleno = PaddingValues(14.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        V4IconoModulo(modulo, tam = 48.dp)
                        Spacer(Modifier.width(12.dp))
                        Column(Modifier.weight(1f)) {
                            Text(nombre, color = c.tx2, style = V4Letra.Label)
                            Text(cifra, color = c.tx, style = V4Letra.FigM, maxLines = 1)
                        }
                    }
                }
            }
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                tiles.forEach { (nombre, cifra, modulo) ->
                    V4Tarjeta(Modifier.weight(1f), relleno = PaddingValues(14.dp)) {
                        V4IconoModulo(modulo, tam = 48.dp)
                        Spacer(Modifier.height(8.dp))
                        Text(nombre, color = c.tx2, style = V4Letra.Label, maxLines = 2)
                        TextoQueSeEncoge(cifra, V4Letra.FigM, c.tx)
                    }
                }
            }
        }
        // Sin órdenes no hay cifra que poner en «Cobrado»: solo la frase de abajo, una vez.
        if (tx.ordenes > 0) {
            V4Tarjeta(relleno = PaddingValues(horizontal = 16.dp, vertical = 16.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    V4IconoModulo("liquidaciones", tam = 56.dp)
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text("Cobrado por órdenes", color = c.tx2, style = V4Letra.Label)
                        TextoQueSeEncoge(v4Pesos(tx.ingresoBoletos), V4Letra.FigL, c.tx)
                    }
                }
            }
        }
        notaDeDinero(r)?.let { Text(it, color = c.tx3, style = V4Letra.Meta, modifier = Modifier.padding(horizontal = 4.dp)) }
    }
}

/** «Mapa en 3D» en el color de Recintos: la sala del evento a un toque, sin buscarla en «Gestionar». */
@Composable
private fun TarjetaDelMapa3D(lugar: String, onAbrir: () -> Unit) {
    V4SobreColor("recintos") {
        val s = LocalV4.current
        V4Tarjeta(Modifier.fillMaxWidth(), onClick = onAbrir, etiquetaDeToque = "Abrir el mapa en 3D", relleno = PaddingValues(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                V4IconoModulo("recintos", tam = 56.dp)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text("Mapa en 3D", color = s.tx, style = V4Letra.FigS.copy(fontSize = 18.sp, lineHeight = 22.sp))
                    if (lugar.isNotBlank()) Text(lugar, color = s.tx2, style = V4Letra.Meta, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                Spacer(Modifier.width(8.dp))
                V4Icono(V4Gl.CaretRight, s.tx, tam = 18.dp)
            }
        }
    }
}

@Composable
private fun TarjetaDeBoletos(
    r: ResumenEvento,
    ev: EventoVista,
    etiqueta: EtiquetaEvento?,
    letraEnorme: Boolean,
    onVerOrdenes: (() -> Unit)?,
) {
    val t = r.totales
    val forma = RoundedCornerShape(V4Dim.RXl)
    val negro = V4Negro
    val champana = V4Oro.C300
    val atrasada = ev.ritmo?.takeIf { it.enAlerta && ev.ritmoDice && it.puntosDeAtraso > 0 }
    val porcentaje = t.porcentajeVendido
    Column(
        Modifier
            .fillMaxWidth()
            .v4Sombra(2, forma)
            .clip(forma)
            .background(negro)
            .drawBehind {
                drawRect(
                    Brush.radialGradient(
                        listOf(V4Oro.C600.copy(alpha = 0.32f), Color.Transparent),
                        center = Offset(size.width, 0f),
                        radius = size.width * 0.95f,
                    ),
                )
            }
            .border(1.dp, champana.copy(alpha = 0.22f), forma)
            .padding(22.dp),
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text("Boletos vendidos", color = champana, style = V4Letra.LabelStrong.copy(fontSize = 15.sp), modifier = Modifier.weight(1f), maxLines = 2)
            if (etiqueta != null) {
                Spacer(Modifier.width(8.dp))
                V4PildoraSobreOscuro(etiqueta.texto, v4TonoDeEtiqueta(etiqueta), solida = false)
            }
        }
        Spacer(Modifier.height(14.dp))
        val anillo: @Composable () -> Unit = {
            V4AnilloMeta(
                progreso = ev.avance,
                arco = champana,
                pista = Color.White.copy(alpha = 0.12f),
                marca = Color.White,
                descripcion = v4DescripcionDeAnillo(porcentaje, "vendido", ev.esperadoPct),
                tam = 112.dp,
                grosor = 12.dp,
                esperado = ev.esperado,
            ) {
                // El aro mide lo mismo con cualquier letra: lo de adentro se acota para no pisarlo (TalkBack lee la descripción).
                ConLetraAcotada(1.15f) { Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Row(verticalAlignment = Alignment.Bottom) {
                        Text("$porcentaje", color = Color.White, style = V4Letra.FigL.copy(fontSize = 30.sp, lineHeight = 34.sp), maxLines = 1)
                        Text(" %", color = Color.White.copy(alpha = 0.8f), style = V4Letra.LabelStrong, modifier = Modifier.padding(bottom = 4.dp), maxLines = 1)
                    }
                    Text("vendido", color = Color.White.copy(alpha = 0.7f), style = V4Letra.Meta, maxLines = 1)
                } }
            }
        }
        val cifra: @Composable (Modifier) -> Unit = { m ->
            Column(m) {
                TextoQueSeEncoge(FormatoEquipo.entero(t.vendidos), V4Letra.FigXl.copy(fontSize = 58.sp, lineHeight = 62.sp), Color.White)
                Text("de ${FormatoEquipo.entero(t.capacidad)} del aforo", color = Color.White.copy(alpha = 0.72f), style = V4Letra.Body)
            }
        }
        if (letraEnorme) {
            cifra(Modifier.fillMaxWidth())
            Spacer(Modifier.height(16.dp))
            Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) { anillo() }
        } else {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                cifra(Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                anillo()
            }
        }
        if (ev.ritmoDice && ev.esperadoPct != null) {
            Spacer(Modifier.height(16.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(width = 3.dp, height = 18.dp).clip(RoundedCornerShape(2.dp)).background(Color.White))
                Spacer(Modifier.width(12.dp))
                Text(
                    "Esperado por la fecha: ${FormatoEquipo.pctTexto(ev.esperadoPct!!)}",
                    color = Color.White.copy(alpha = 0.86f),
                    style = V4Letra.Label.copy(fontFeatureSettings = "tnum"),
                )
            }
        }
        // «Al corriente» ya lo dice la etiqueta de arriba: la frase solo habla cuando hay atraso que explicar.
        if (atrasada != null) {
            Text(
                "Va ${atrasada.puntosDeAtraso} puntos abajo del ritmo esperado por la fecha.",
                color = Color.White,
                style = V4Letra.Label,
                modifier = Modifier.padding(top = 8.dp),
            )
        }
        // El camino a las órdenes de este evento va junto al avance: no hay que bajar hasta el final.
        if (t.ordenes > 0 && onVerOrdenes != null) {
            Spacer(Modifier.height(18.dp))
            V4Boton("Ver ${cuantos(t.ordenes, "venta", "ventas")}", onVerOrdenes, estilo = V4EstiloBoton.Champana)
        }
    }
}
