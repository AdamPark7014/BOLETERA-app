package mx.boletera.mobile.ui.v4

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Calendar
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.ArregloDePublicacion
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.EventoPublicado
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ListaDePublicacion
import mx.boletera.mobile.data.PuntoDePublicacion
import mx.boletera.mobile.data.arregloDelPunto
import mx.boletera.mobile.data.bloqueosDeUnRechazo
import mx.boletera.mobile.data.etiquetaDeEstadoDeEvento
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.eventos.SeccionDeEdicion
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BarrasDeLaVentanaDeHoja
import mx.boletera.mobile.ui.comun.ConfirmacionBT

/*
 * «Editar evento» y «Publicar evento», diseño v4 (maquetas 50, 51 y 52): barra con atrás y título al centro, tarjeta del evento con el
 * resplandor de su color, tarjeta negra de publicación con su anillo «7/9», filas de colores de «Evento», «Venta» y «Más», y la hoja
 * de la lista de comprobación con su botón negro abajo. La lógica, las hojas de cada sección y las llamadas al API son las de siempre
 * (`ui/admin/eventos`); aquí solo está cómo se ve.
 */

// ───────────────────────── Editar evento ─────────────────────────

/** Un renglón de «Editar evento»: tile de color con su glifo, título, una línea de apoyo, el aviso rojo si algo falta y la flecha. */
private class FilaDeEdicion(
    @DrawableRes val glifo: Int,
    val color: Color,
    val titulo: String,
    val detalle: String? = null,
    val aviso: String? = null,
    val peligro: Boolean = false,
    val onClick: () -> Unit,
)

/**
 * La pantalla de edición de un evento (la barra y el cuerpo). Las cargas, la hoja abierta y el guardado siguen en
 * `EditarEventoPantalla`; esta función solo pinta lo que ellas le dan y avisa qué sección se tocó.
 */
@Composable
internal fun V4EditarEventoPantalla(
    evento: Carga<EventoEditable>,
    publicacion: Carga<ListaDePublicacion>,
    onAbrir: (SeccionDeEdicion) -> Unit,
    onAbrirMapa: (() -> Unit)?,
    alCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    V4Tema(columna = false) {
        val c = LocalV4.current
        Column(Modifier.fillMaxSize()) {
            Box(
                Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 8.dp).heightIn(min = 48.dp),
                contentAlignment = Alignment.Center,
            ) {
                V4BotonIcono(V4Gl.CaretLeft, "Volver", alCerrar, Modifier.align(Alignment.CenterStart), tam = 48.dp)
                Text(
                    "Editar evento",
                    color = c.tx,
                    style = V4Letra.Section,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.padding(horizontal = 56.dp).semantics { heading() },
                )
            }
            PullTodo(
                refrescando = evento.refrescando,
                alJalar = { alcance.launch { evento.cargar(conIndicador = true); publicacion.cargar() } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                Column(
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = V4Dim.Pad)
                        .padding(top = 8.dp, bottom = 32.dp),
                    verticalArrangement = Arrangement.spacedBy(20.dp),
                ) {
                    when (val e = evento.estado) {
                        EstadoCarga.Cargando -> {
                            V4Esqueleto(Modifier.fillMaxWidth().height(133.dp), V4Dim.RXl)
                            V4Esqueleto(Modifier.fillMaxWidth().height(200.dp), V4Dim.RXl)
                            V4Esqueleto(Modifier.fillMaxWidth().height(260.dp), V4Dim.RXl)
                        }
                        is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { evento.cargar() } })
                        is EstadoCarga.Listo -> CuerpoDeEdicion(
                            e, publicacion, onAbrir, onAbrirMapa,
                            alReintentarRevision = { alcance.launch { publicacion.cargar() } },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun CuerpoDeEdicion(
    e: EstadoCarga.Listo<EventoEditable>,
    publicacion: Carga<ListaDePublicacion>,
    onAbrir: (SeccionDeEdicion) -> Unit,
    onAbrirMapa: (() -> Unit)?,
    alReintentarRevision: () -> Unit,
) {
    val datos = e.dato
    val lista = (publicacion.estado as? EstadoCarga.Listo)?.dato
    e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
    EncabezadoDelEvento(datos)
    // Los avisos del estado, con las palabras de iPhone.
    when {
        !datos.sePuedeEditar -> V4NotaAdmin(
            if (datos.estado == "CANCELLED") "Este evento está cancelado." else "Este evento ya terminó: solo se puede consultar o duplicar.",
            if (datos.estado == "CANCELLED") V4Tono.Atencion else V4Tono.Info,
        )
        datos.tieneCompras -> V4NotaAdmin("Ya tiene compras: el recinto y el día de inicio no se pueden cambiar.", V4Tono.Atencion)
        !datos.esBorrador -> V4NotaAdmin("Este evento ya está publicado. Lo que cambies aquí lo ve la gente al momento.", V4Tono.Info)
    }
    // La zona guardada en el evento no equivale a la de su recinto: las horas se leen y se guardan en la del evento.
    if (datos.sePuedeEditar) datos.avisoDeZona?.let { V4NotaAdmin(it, V4Tono.Atencion) }
    if (datos.sePuedeEditar) {
        TarjetaDePublicacion(datos, publicacion.estado, alToque = { onAbrir(SeccionDeEdicion.PUBLICAR) }, alReintentar = alReintentarRevision)
        val azul = V4Modulos.Azul
        GrupoDeEdicion(
            "Evento",
            buildList {
                add(FilaDeEdicion(V4AdminGl.DatosRelleno, azul, "Datos", aviso = v4AvisoParaArreglo(ArregloDePublicacion.DATOS, lista)) { onAbrir(SeccionDeEdicion.DATOS) })
                add(FilaDeEdicion(V4AdminGl.RelojRelleno, azul, "Horarios", aviso = v4AvisoParaArreglo(ArregloDePublicacion.HORARIOS, lista)) { onAbrir(SeccionDeEdicion.HORARIOS) })
                add(FilaDeEdicion(V4AdminGl.EscudoRelleno, azul, "Políticas") { onAbrir(SeccionDeEdicion.POLITICAS) })
                add(FilaDeEdicion(V4AdminGl.ImagenRelleno, azul, "Arte del evento", aviso = v4AvisoParaArreglo(ArregloDePublicacion.POSTER, lista)) { onAbrir(SeccionDeEdicion.POSTER) })
                if (onAbrirMapa != null) {
                    add(FilaDeEdicion(V4AdminGl.MapaRelleno, azul, "Mapa del recinto", aviso = v4AvisoParaArreglo(ArregloDePublicacion.MAPA, lista)) { onAbrirMapa() })
                }
            },
        )
        val verde = V4Modulos.Esmeralda
        GrupoDeEdicion(
            "Venta",
            listOf(
                FilaDeEdicion(V4AdminGl.EtiquetaRelleno, verde, "Zonas y precios", aviso = v4AvisoParaArreglo(ArregloDePublicacion.ZONAS, lista)) { onAbrir(SeccionDeEdicion.ZONAS) },
                FilaDeEdicion(V4AdminGl.FasesRelleno, verde, "Fases de venta") { onAbrir(SeccionDeEdicion.FASES) },
                FilaDeEdicion(V4AdminGl.CompradoresRelleno, verde, "Tipos de comprador") { onAbrir(SeccionDeEdicion.TIPOS) },
                FilaDeEdicion(V4AdminGl.CanalesRelleno, verde, "Canales de venta", aviso = v4AvisoParaArreglo(ArregloDePublicacion.CANALES, lista)) { onAbrir(SeccionDeEdicion.CANALES) },
                FilaDeEdicion(V4AdminGl.ArtistaRelleno, verde, "Artistas") { onAbrir(SeccionDeEdicion.ARTISTAS) },
            ),
        )
    }
    GrupoDeEdicion(
        "Más",
        buildList {
            add(FilaDeEdicion(V4AdminGl.CopiarRelleno, V4Modulos.Pizarra, "Duplicar evento") { onAbrir(SeccionDeEdicion.DUPLICAR) })
            if (datos.sePuedeEditar) {
                add(
                    FilaDeEdicion(
                        V4AdminGl.ProhibirNegrita, V4Modulos.Coral, "Cancelar evento",
                        detalle = "Devuelve el dinero de todas las órdenes", peligro = true,
                    ) { onAbrir(SeccionDeEdicion.CANCELAR) },
                )
            }
        },
    )
}

/** El evento que se edita: cartel, estado, título, cuándo y dónde, sobre un resplandor del color de su arte. */
@Composable
private fun EncabezadoDelEvento(ev: EventoEditable) {
    val c = LocalV4.current
    // El año de «hoy» en la zona del evento, no en la del teléfono (la noche del 31 de diciembre cambia de año a otra hora allá).
    val anio = remember(ev.zonaHoraria) { FechaLocal.partes(FechaLocal.ahoraEn(System.currentTimeMillis(), ev.zonaHoraria))?.anio ?: Calendar.getInstance().get(Calendar.YEAR) }
    val cuando = v4FechaDelEncabezado(ev.inicioLocal, anio).ifBlank { "Sin fecha" }
        .let { base -> if (ev.inicioLocal.isBlank()) base else listOfNotNull(base, ev.notaDeZona).joinToString(" · ") }
    val letraGrande = LocalDensity.current.fontScale > 1.3f
    V4ConTinteDeEvento(ev.imagen ?: ev.portada) { tinte ->
        V4Tarjeta(radio = V4Dim.RXl) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .drawBehind {
                        drawRect(
                            Brush.radialGradient(
                                colors = listOf(tinte.evGlow, Color.Transparent),
                                center = Offset(size.width, 0f),
                                radius = 190.dp.toPx(),
                            ),
                        )
                    }
                    .padding(16.dp),
            ) {
                val poster: @Composable () -> Unit = { V4PosterConFecha(ev.imagen ?: ev.portada, ev.titulo, null, ancho = 76.dp, alto = 101.dp) }
                val datos: @Composable (Modifier) -> Unit = { m ->
                    Column(m, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        V4Insignia(etiquetaDeEstadoDeEvento(ev.estado), tonoDeEstadoEvento(ev.estado))
                        Text(
                            ev.titulo,
                            color = c.tx,
                            style = V4Letra.Section.copy(fontSize = 24.sp, lineHeight = 28.sp),
                            maxLines = 3,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.padding(top = 6.dp),
                        )
                        Text(cuando, color = c.tx2, style = V4Letra.Body.copy(fontFeatureSettings = "tnum"))
                        Text(ev.recintoNombre.ifBlank { "Sin recinto" }, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        if (ev.vendidos > 0) {
                            val total = ev.boletos.takeIf { it > 0 } ?: ev.aforo
                            Text(
                                "${FormatoEquipo.entero(ev.vendidos)} vendidos de ${FormatoEquipo.entero(total)}",
                                color = c.tx3,
                                style = V4Letra.Meta.copy(fontFeatureSettings = "tnum"),
                                modifier = Modifier.padding(top = 2.dp),
                            )
                        }
                    }
                }
                if (letraGrande) {
                    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                        poster()
                        datos(Modifier.fillMaxWidth())
                    }
                } else {
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                        poster()
                        datos(Modifier.weight(1f))
                    }
                }
            }
        }
    }
}

/**
 * «Publicación · Faltan 2 cosas para publicar» con su anillo, una línea de apoyo y un botón champaña. Siempre negra (Marfil y Noche).
 * Borrador: «Revisar y publicar». Ya publicado: «Revisión del evento» y «Ver la revisión». «Revisando…» solo mientras la revisión se
 * lee: si falla lo dice y deja reintentar, no se queda girando.
 */
@Composable
private fun TarjetaDePublicacion(ev: EventoEditable, estado: EstadoCarga<ListaDePublicacion>, alToque: () -> Unit, alReintentar: () -> Unit) {
    val lista = (estado as? EstadoCarga.Listo)?.dato
    val fallo = estado as? EstadoCarga.Fallo
    val titular = when {
        lista != null -> v4TitularDeRevision(lista, ev.esBorrador)
        fallo != null -> "No pude revisar lo que falta"
        else -> "Revisando…"
    }
    val apoyo = when {
        fallo != null -> fallo.error.mensaje
        ev.esBorrador -> "Mientras sea borrador, nadie lo ve ni puede comprar."
        else -> null
    }
    val letraGrande = LocalDensity.current.fontScale > 1.3f
    val forma = RoundedCornerShape(V4Dim.RXl)
    val champana = V4Oro.C300
    Column(
        Modifier
            .fillMaxWidth()
            .v4Sombra(2, forma)
            .clip(forma)
            .background(V4Negro)
            .drawBehind {
                drawRect(
                    Brush.radialGradient(
                        colors = listOf(V4Oro.C500.copy(alpha = 0.28f), Color.Transparent),
                        center = Offset(size.width, 0f),
                        radius = 300.dp.toPx(),
                    ),
                )
            }
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        val anillo: @Composable () -> Unit = {
            V4AnilloMeta(
                progreso = lista?.let { v4ParteCumplida(it) } ?: 0f,
                arco = champana,
                pista = Color.White.copy(alpha = 0.14f),
                marca = Color.Transparent,
                descripcion = lista?.let { v4TextoDelAvance(it) } ?: "Revisando",
                tam = 76.dp,
                grosor = 8.dp,
            ) {
                Text(lista?.let { v4TextoDelAnillo(it) } ?: "–", color = Color.White, style = V4Letra.FigS, maxLines = 1)
            }
        }
        val textos: @Composable (Modifier) -> Unit = { m ->
            Column(m, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(if (ev.esBorrador) "Publicación" else "Revisión del evento", color = champana, style = V4Letra.Body)
                Text(titular, color = Color.White, style = V4Letra.Section.copy(fontSize = 22.sp, lineHeight = 27.sp))
            }
        }
        if (letraGrande) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                anillo()
                textos(Modifier.fillMaxWidth())
            }
        } else {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                anillo()
                textos(Modifier.weight(1f))
            }
        }
        if (apoyo != null) Text(apoyo, color = Color.White.copy(alpha = 0.72f), style = V4Letra.Body)
        V4Boton(
            if (ev.esBorrador) "Revisar y publicar" else "Ver la revisión",
            alToque,
            estilo = V4EstiloBoton.Champana,
        )
        if (fallo != null) {
            Text(
                "Volver a revisar",
                color = champana,
                style = V4Letra.Strong,
                textAlign = TextAlign.Center,
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(min = V4Dim.Tap)
                    .clickable(role = Role.Button, onClick = alReintentar)
                    .padding(vertical = 12.dp),
            )
        }
    }
}

/** Un aviso suelto sobre el fondo de la pantalla: ámbar, azul, rojo o verde según el tono. */
@Composable
private fun V4NotaAdmin(texto: String, tono: V4Tono, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val (fondo, letra) = when (tono) {
        V4Tono.Ok -> c.okBg to c.ok
        V4Tono.Atencion -> c.warnBg to c.warn
        V4Tono.Error -> c.badBg to c.bad
        V4Tono.Info -> c.infoBg to c.info
        V4Tono.Neutro -> c.bg2 to c.tx2
    }
    Text(
        texto,
        color = letra,
        style = V4Letra.Label,
        modifier = modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RSm)).background(fondo).padding(horizontal = 14.dp, vertical = 12.dp),
    )
}

/** Un grupo de filas con su título: «Evento», «Venta», «Más». */
@Composable
private fun GrupoDeEdicion(titulo: String, filas: List<FilaDeEdicion>) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        V4SeccionConCuenta(titulo, null)
        V4Tarjeta(radio = V4Dim.RXl) {
            filas.forEachIndexed { i, f ->
                // La línea empieza donde empieza el texto (borde + tile + hueco), como en la maqueta.
                if (i > 0) V4Linea(Modifier.padding(start = 72.dp))
                FilaDeEdicionV4(f)
            }
        }
    }
}

@Composable
private fun FilaDeEdicionV4(f: FilaDeEdicion) {
    val c = LocalV4.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 68.dp)
            .clickable(role = Role.Button, onClick = f.onClick)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        V4TileDeGlifo(f.glifo, f.color, tam = 44.dp)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(f.titulo, color = if (f.peligro) c.bad else c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 23.sp))
            if (!f.detalle.isNullOrBlank()) Text(f.detalle, color = c.tx3, style = V4Letra.Meta)
            if (!f.aviso.isNullOrBlank()) {
                Row(verticalAlignment = Alignment.Top) {
                    Box(Modifier.padding(top = 6.dp).size(6.dp).clip(CircleShape).background(c.bad))
                    Spacer(Modifier.width(6.dp))
                    Text(f.aviso, color = c.bad, style = V4Letra.Meta)
                }
            }
        }
        Spacer(Modifier.width(8.dp))
        V4Icono(V4Gl.CaretRight, c.tx3, tam = 18.dp)
    }
}

// ───────────────────────── Hoja de pantalla alta ─────────────────────────

/**
 * La hoja v4 de pantalla alta: título grande con el nombre del evento debajo, el botón redondo de cerrar, el contenido que se desplaza
 * y, abajo, un pie fijo que se funde con el fondo. El fondo es el de la pantalla (las tarjetas blancas van encima).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun V4HojaAlta(
    titulo: String,
    subtitulo: String?,
    onCerrar: () -> Unit,
    pie: (@Composable ColumnScope.() -> Unit)? = null,
    /** Falso mientras haya algo sin guardar: jalar la hoja, tocar fuera o «atrás» no la cierra (quien llama pregunta antes). */
    puedeOcultar: () -> Boolean = { true },
    contenido: @Composable ColumnScope.() -> Unit,
) {
    V4Piel {
        val c = LocalV4.current
        val ultimoPuede by rememberUpdatedState(puedeOcultar)
        val estado = rememberModalBottomSheetState(
            skipPartiallyExpanded = true,
            confirmValueChange = { nuevo -> nuevo != SheetValue.Hidden || ultimoPuede() },
        )
        ModalBottomSheet(
            onDismissRequest = onCerrar,
            sheetState = estado,
            containerColor = c.bg,
            contentColor = c.tx,
            scrimColor = c.scrim,
            shape = RoundedCornerShape(topStart = V4Dim.R2xl, topEnd = V4Dim.R2xl),
            dragHandle = {
                Box(Modifier.padding(top = 10.dp, bottom = 6.dp).size(width = 56.dp, height = 4.dp).clip(CircleShape).background(c.line2))
            },
            contentWindowInsets = { WindowInsets(0, 0, 0, 0) },
        ) {
            BarrasDeLaVentanaDeHoja(oscura = c.oscuro)
            // La hoja nunca sube bajo la barra de estado: su alto tope deja libre la barra y un respiro (antes el título se encimaba a la hora).
            BoxWithConstraints(Modifier.fillMaxWidth()) {
            val barra = with(LocalDensity.current) { WindowInsets.statusBars.getTop(this).toDp() }.coerceAtLeast(24.dp)
            val tope = (maxHeight - barra - 28.dp).coerceAtLeast(240.dp)
            Column(Modifier.fillMaxWidth().heightIn(max = tope)) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 8.dp),
                    verticalAlignment = Alignment.Top,
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(titulo, color = c.tx, style = V4Letra.Title, maxLines = 2, modifier = Modifier.semantics { heading() })
                        if (!subtitulo.isNullOrBlank()) Text(subtitulo, color = c.tx2, style = V4Letra.Body, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Spacer(Modifier.width(12.dp))
                    V4BotonIcono(V4Gl.X, "Cerrar", onCerrar, tam = 48.dp)
                }
                Column(
                    Modifier
                        .weight(1f, fill = false)
                        .fillMaxWidth()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = V4Dim.Pad)
                        .padding(top = 8.dp, bottom = if (pie == null) 24.dp else 12.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                    content = contenido,
                )
                if (pie != null) {
                    Column(
                        Modifier
                            .fillMaxWidth()
                            .background(Brush.verticalGradient(listOf(c.bg.copy(alpha = 0f), c.bg, c.bg)))
                            .navigationBarsPadding()
                            .padding(horizontal = V4Dim.Pad)
                            .padding(top = 16.dp, bottom = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        content = pie,
                    )
                } else {
                    Spacer(Modifier.navigationBarsPadding())
                }
            }
            }
        }
    }
}

// ───────────────────────── Publicar evento ─────────────────────────

/**
 * Publicar: la lista de lo que revisa el servidor (recinto, mapa, ventana de venta, zonas, pagos, reembolso, imágenes, canales, cupo),
 * lo que bloquea primero y, en cada punto, el botón que lleva a arreglarlo. «Publicar evento» siempre se puede tocar: si falta algo,
 * dice cuánto y no esconde el motivo. Antes de publicar de verdad se pide una confirmación.
 */
@Composable
internal fun V4HojaPublicarEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    alArreglar: (ArregloDePublicacion) -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val lista = rememberCarga("publicar-${ev.id}", 0L, alSinSesion) { api.listaDePublicacion(ev.id) }
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val accionAforo = rememberAccionEnHoja(alSinSesion, "aforo-${ev.id}")
    var publicado by remember { mutableStateOf<EventoPublicado?>(null) }
    var bloqueos by remember { mutableStateOf(emptyList<String>()) }
    var confirmar by remember { mutableStateOf(false) }
    var esperaRevision by remember { mutableStateOf(false) }
    val datos = (lista.estado as? EstadoCarga.Listo)?.dato

    fun publicar() {
        alcance.launch {
            bloqueos = emptyList()
            val bien = accion.correr {
                try {
                    publicado = api.publicar(ev.id)
                } catch (e: ApiException) {
                    bloqueos = bloqueosDeUnRechazo(e.body)
                    throw e
                }
            }
            lista.cargar()
            if (bien) alCambiar()
        }
    }

    val hecho = publicado
    val pie: (@Composable ColumnScope.() -> Unit)? = when {
        hecho != null -> {
            { V4Boton("Listo", onCerrar) }
        }
        ev.esBorrador -> {
            {
                val c = LocalV4.current
                val falta = when {
                    datos != null -> v4FaltaParaPublicar(datos)
                    lista.estado is EstadoCarga.Fallo -> "No pude revisar el evento. Reintenta arriba para poder publicar."
                    esperaRevision -> v4FaltaParaPublicar(null)
                    else -> null
                }
                if (falta != null && !accion.trabajando) Text(falta, color = c.bad, style = V4Letra.Strong)
                MensajesDeAccionV4(accion)
                bloqueos.forEach { Text("• $it", color = c.bad, style = V4Letra.Label) }
                V4Boton(
                    "Publicar evento",
                    {
                        when {
                            datos == null -> esperaRevision = true
                            datos.listo -> confirmar = true
                            else -> Unit
                        }
                    },
                    icono = V4AdminGl.Difundir,
                    cargando = accion.trabajando,
                )
            }
        }
        else -> null
    }

    V4HojaAlta(
        titulo = if (publicado != null || !ev.esBorrador) "Publicación" else "Publicar evento",
        subtitulo = ev.titulo,
        onCerrar = onCerrar,
        pie = pie,
    ) {
        if (hecho != null) {
            TarjetaDePublicado(hecho)
        } else if (!ev.esBorrador) {
            V4NotaAdmin(
                when (ev.estado) {
                    "CANCELLED" -> "Este evento está cancelado: ya no se publica."
                    "COMPLETED" -> "Este evento ya terminó."
                    else -> "Este evento ya está publicado. Esta es la revisión de ahora."
                },
                V4Tono.Info,
            )
        }
        when (val e = lista.estado) {
            EstadoCarga.Cargando -> {
                V4Esqueleto(Modifier.fillMaxWidth().height(110.dp), V4Dim.RXl)
                V4Esqueleto(Modifier.fillMaxWidth().height(260.dp), V4Dim.RXl)
            }
            is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { lista.cargar() } })
            is EstadoCarga.Listo -> {
                val l = e.dato
                e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                ResumenDeRevision(l, ev.esBorrador)
                MensajesDeAccionV4(accionAforo)
                V4Tarjeta(radio = V4Dim.RXl) {
                    l.ordenados.forEachIndexed { i, p ->
                        if (i > 0) V4Linea(Modifier.padding(horizontal = 16.dp))
                        PuntoDeRevision(
                            p,
                            trabajando = accionAforo.trabajando,
                            alArreglar = { arreglo ->
                                if (arreglo == ArregloDePublicacion.IGUALAR_AFORO) {
                                    alcance.launch {
                                        if (accionAforo.correr("Cupo igualado al mapa.") { api.igualarAforo(ev.id) }) {
                                            lista.cargar()
                                            alCambiar()
                                        }
                                    }
                                } else {
                                    alArreglar(arreglo)
                                }
                            },
                        )
                    }
                }
            }
        }
    }

    if (confirmar) {
        ConfirmacionBT(
            titulo = "¿Publicar «${ev.titulo}»?",
            mensaje = "Desde este momento la gente lo ve y puede comprar. Lo que cambies después se aplica a la venta en vivo.",
            textoAccion = "Publicar ahora",
            onConfirmar = { confirmar = false; publicar() },
            onCancelar = { confirmar = false },
        )
    }
}

/** El resultado de la última escritura de la hoja: en verde si salió, en rojo con el motivo si no. */
@Composable
private fun MensajesDeAccionV4(accion: AccionEnHoja) {
    val c = LocalV4.current
    accion.aviso?.let { Text(it, color = c.ok, style = V4Letra.LabelStrong) }
    accion.error?.let { Text(it, color = c.bad, style = V4Letra.LabelStrong) }
}

@Composable
private fun TarjetaDePublicado(hecho: EventoPublicado) {
    val c = LocalV4.current
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            V4Icono(V4Gl.CheckCircleFill, c.ok, tam = 32.dp)
            Spacer(Modifier.width(12.dp))
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Evento publicado", color = c.tx, style = V4Letra.Section)
                Text(v4TextoDePublicado(hecho.butacas, hecho.secciones), color = c.tx2, style = V4Letra.Body)
            }
        }
    }
}

/** «Faltan 2 cosas para publicar» en el color de lo que pasa, su barra y «7 de 9 puntos en orden». */
@Composable
private fun ResumenDeRevision(l: ListaDePublicacion, borrador: Boolean) {
    val c = LocalV4.current
    val color = when {
        l.bloqueos > 0 -> c.bad
        l.avisos > 0 -> c.warn
        else -> c.ok
    }
    V4Tarjeta(radio = V4Dim.RXl, relleno = PaddingValues(20.dp)) {
        Text(v4TitularDeRevision(l, borrador), color = color, style = V4Letra.Section)
        Spacer(Modifier.height(12.dp))
        Box(Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(50)).background(c.bg2)) {
            Box(Modifier.fillMaxWidth(v4ParteCumplida(l)).height(8.dp).clip(RoundedCornerShape(50)).background(color))
        }
        Spacer(Modifier.height(12.dp))
        Text(v4TextoDelAvance(l), color = c.tx2, style = V4Letra.Body)
    }
}

/** Un punto de la lista: octágono rojo, triángulo ámbar o círculo verde; lo que dice el servidor y, si hay cómo arreglarlo, su botón. */
@Composable
private fun PuntoDeRevision(p: PuntoDePublicacion, trabajando: Boolean, alArreglar: (ArregloDePublicacion) -> Unit) {
    val c = LocalV4.current
    val arreglo = arregloDelPunto(p)
    val (glifo, color) = when {
        p.bloquea -> V4AdminGl.OctagonoRelleno to c.bad
        p.avisa -> V4AdminGl.AvisoRelleno to c.warn
        else -> V4Gl.CheckCircleFill to c.ok
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 16.dp, horizontal = 4.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        V4Icono(glifo, color, Modifier.padding(start = 12.dp, top = 1.dp), tam = 28.dp, descripcion = if (p.bloquea) "Falta" else if (p.avisa) "Aviso" else "En orden")
        Column(Modifier.weight(1f).padding(end = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(p.titulo, color = c.tx, style = V4Letra.Section.copy(fontSize = 18.sp, lineHeight = 23.sp))
            if (p.mensaje.isNotBlank()) Text(p.mensaje, color = c.tx2, style = V4Letra.Body)
            if (p.detalle.isNotBlank()) Text(p.detalle, color = c.tx2, style = V4Letra.Body)
            if ((p.bloquea || p.avisa) && arreglo != ArregloDePublicacion.NINGUNO) {
                V4Boton(
                    v4TextoDelArreglo(arreglo, p),
                    { alArreglar(arreglo) },
                    modifier = Modifier.padding(top = 8.dp),
                    estilo = V4EstiloBoton.Suave,
                    habilitado = !trabajando,
                    anchoCompleto = false,
                    alto = 48.dp,
                )
            }
        }
    }
}
