package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import mx.boletera.mobile.data.Aparato
import mx.boletera.mobile.ui.comprador.letraGrande
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MotorDeMapa
import mx.boletera.mobile.data.ReglasFlujo
import mx.boletera.mobile.data.Zona
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4CampoForm
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.v4.V4HojaModal
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoVector
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.v4Sombra

/** Las pantallas del editor de un recinto. La navegación vive aquí: cada una vuelve a «Mapa» con el botón atrás del sistema. */
internal enum class Sub { Mapa, Chat, Crear, Plantilla, Describir, Plano, Flujo, Bloquear }

/**
 * El editor de un recinto: ver su mapa en 2D, tocar una zona, pedirle cambios a la IA, guardar, publicar y bloquear lugares.
 * `onVer3D` es el punto de integración con el visor 3D (null = todavía no está conectado y la fila no se muestra).
 * `inicio`: por dónde se entró desde la ficha: el plano, directo al 3D (con el mapa ya cargado) o directo a bloquear lugares.
 */
@Composable
fun EditorMapa(
    vm: EditorVM,
    onAtras: () -> Unit,
    onVer3D: ((recintoId: String, nombre: String, mapaJson: String) -> Unit)?,
    onSesionVencida: () -> Unit,
    inicio: InicioDelEditor = InicioDelEditor.MAPA,
) {
    val c = LocalV4.current
    var sub by rememberSaveable { mutableStateOf(Sub.Mapa) }
    var preguntarSalir by remember { mutableStateOf(false) }

    // Al terminar un trabajo largo sin falla (plantilla, descripción, plano) se vuelve al mapa.
    var estabaOcupado by remember { mutableStateOf(false) }
    LaunchedEffect(vm.ocupado) {
        val ocupado = vm.ocupado != null
        if (estabaOcupado && !ocupado && vm.falla == null && (sub == Sub.Plantilla || sub == Sub.Describir || sub == Sub.Plano || sub == Sub.Crear)) {
            if (!vm.sinMapa || vm.propuesta != null) sub = Sub.Mapa
        }
        estabaOcupado = ocupado
    }
    LaunchedEffect(vm.aviso) {
        if (vm.aviso != null) { delay(3800); vm.aviso = null }
    }

    // La entrada desde la ficha («Ver en 3D», «Bloquear lugares»): una sola vez, cuando el mapa ya llegó.
    var inicioHecho by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(vm.carga, inicioHecho) {
        if (inicioHecho || vm.carga !is Carga.Listo) return@LaunchedEffect
        inicioHecho = true
        if (vm.sinMapa) return@LaunchedEffect
        when (inicio) {
            InicioDelEditor.VER_3D -> onVer3D?.invoke(vm.recintoId, vm.nombre, vm.mapaParaVisor())
            InicioDelEditor.BLOQUEAR -> { sub = Sub.Bloquear; vm.abrirBloqueos() }
            InicioDelEditor.MAPA -> Unit
        }
    }

    fun atras() {
        when {
            vm.ocupado != null -> Unit
            vm.modoButacas -> { vm.cerrarBloqueos(); sub = Sub.Mapa }
            sub == Sub.Plantilla || sub == Sub.Describir || sub == Sub.Plano -> sub = Sub.Crear
            sub == Sub.Crear && !vm.sinMapa -> sub = Sub.Mapa
            sub != Sub.Mapa && sub != Sub.Crear -> sub = Sub.Mapa
            vm.historial.sinGuardar -> preguntarSalir = true
            else -> onAtras()
        }
    }
    BackHandler(onBack = ::atras)

    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        when (val carga = vm.carga) {
            is Carga.Cargando -> {
                BarraRec(vm.nombre, onAtras = onAtras)
                CargandoRec("Descargando el mapa del recinto…", carga.leidos, carga.total, Modifier.padding(top = 32.dp))
            }
            is Carga.Fallo -> {
                BarraRec(vm.nombre, onAtras = onAtras)
                ErrorRec(carga.falla, alReintentar = vm::cargar, alSalirDeSesion = onSesionVencida)
            }
            is Carga.Listo -> when {
                sub == Sub.Chat -> EditorIA(vm, onAtras = ::atras)
                sub == Sub.Flujo -> FlujoPublicacion(vm, onAtras = ::atras, onSesionVencida = onSesionVencida)
                sub == Sub.Bloquear -> BloquearButacas(vm, onAtras = ::atras, onSesionVencida = onSesionVencida)
                sub == Sub.Plantilla -> CrearMapaPlantilla(vm, reemplaza = !vm.sinMapa, onAtras = ::atras)
                sub == Sub.Describir -> CrearMapaDescribir(vm, reemplaza = !vm.sinMapa, onAtras = ::atras)
                sub == Sub.Plano -> CrearMapaPlano(vm, onAtras = ::atras, onDescribir = { sub = Sub.Describir })
                sub == Sub.Crear || (vm.sinMapa && vm.ocupado == null) -> CrearMapaMenu(
                    reemplaza = !vm.sinMapa,
                    onPlantilla = { sub = Sub.Plantilla }, onDescribir = { sub = Sub.Describir }, onPlano = { sub = Sub.Plano },
                    onAtras = ::atras, nombre = vm.nombre,
                )
                else -> PantallaMapa(
                    vm = vm,
                    onAtras = ::atras,
                    irA = { sub = it; if (it == Sub.Bloquear) vm.abrirBloqueos() },
                    onVer3D = onVer3D?.let { f -> { f(vm.recintoId, vm.nombre, vm.mapaParaVisor()) } },
                )
            }
        }
    }

    if (preguntarSalir) {
        ConfirmacionBT(
            titulo = "¿Salir sin guardar?",
            mensaje = "Hay cambios en este ${Aparato.nombre} que no están en el servidor. Si sales ahora se pierden.",
            textoAccion = "Salir sin guardar",
            onConfirmar = { preguntarSalir = false; onAtras() },
            onCancelar = { preguntarSalir = false },
            peligro = true,
        ) {
            BotonBT("Guardar y salir", { preguntarSalir = false; vm.guardar { ok -> if (ok) onAtras() } }, estilo = EstiloBoton.Secundario)
        }
    }
    Confirmaciones(vm)
}

/** Las confirmaciones de lo que cambia mucho: rehacer el mapa (con vista previa), publicar, archivar, restaurar. */
@Composable
private fun Confirmaciones(vm: EditorVM) {
    val pendiente = vm.pendiente ?: return
    val flujo = vm.flujo
    when (pendiente) {
        is Pendiente.Reconstruir -> ConfirmacionBT(
            "¿Rehacer todo el mapa?",
            "La IA propone empezar de cero con la plantilla ${pendiente.op.plantilla.nombre} de ${lugaresTexto(pendiente.op.lugares)}. Primero verás cómo queda; no se guarda hasta que lo confirmes.",
            "Ver cómo queda", onConfirmar = vm::confirmarPendiente, onCancelar = { vm.pendiente = null },
        )
        is Pendiente.Paso -> {
            val c = ReglasFlujo.confirmacion(pendiente.paso, flujo ?: return, vm.historial.sinGuardar)
            ConfirmacionBT(c.titulo, c.mensaje, c.textoAccion, onConfirmar = vm::confirmarPendiente, onCancelar = { vm.pendiente = null }, peligro = c.irreversible)
        }
        is Pendiente.Restaurar -> {
            val c = ReglasFlujo.confirmacionRestaurar(pendiente.version)
            ConfirmacionBT(c.titulo, c.mensaje, c.textoAccion, onConfirmar = vm::confirmarPendiente, onCancelar = { vm.pendiente = null }, peligro = true)
        }
    }
}

/* ── La pantalla del mapa (maquetas 131, 132 y 138) ── */

/** La píldora de la barra del plano: ver en 3D, deshacer y rehacer. */
@Composable
private fun PildoraDelPlano(vm: EditorVM, onVer3D: (() -> Unit)?) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    val libre = vm.ocupado == null
    Row(
        Modifier.v4Sombra(1, forma).clip(forma).background(c.card).border(1.dp, if (c.oscuro) c.line2 else c.line, forma).padding(horizontal = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        // El 3D estaba en Más › «Ver en 3D» (cinco toques desde la lista): un botón a la vista, con el mapa tal como se ve.
        if (onVer3D != null) BotonRedondoRec(Ph.Package, "Ver en 3D", onVer3D, habilitado = libre, plano = true)
        BotonRedondoRec(
            Ph.ArrowUUpLeft, vm.historial.etiquetaDeshacer?.let { "Deshacer: $it" } ?: "Deshacer",
            { vm.deshacer() }, habilitado = vm.historial.puedeDeshacer && libre, plano = true,
        )
        Box(Modifier.graphicsLayer { scaleX = -1f }) {
            BotonRedondoRec(
                Ph.ArrowUUpLeft, vm.historial.etiquetaRehacer?.let { "Rehacer: $it" } ?: "Rehacer",
                { vm.rehacer() }, habilitado = vm.historial.puedeRehacer && libre, plano = true,
            )
        }
    }
}

@Composable
private fun PantallaMapa(vm: EditorVM, onAtras: () -> Unit, irA: (Sub) -> Unit, onVer3D: (() -> Unit)?) {
    val c = LocalV4.current
    val v = ventana()
    val flujo = vm.flujo
    val mapa = vm.mapaVisible
    var hojaMas by remember { mutableStateOf(false) }
    val dosPaneles = v.dosPaneles || v.altoBajo

    val resumen = buildString {
        flujo?.let { append(ReglasFlujo.resumen(it)); append(" · ") }
        append(lugaresTexto(vm.historial.actual.capacidad)) // el mapa que hay hoy; la propuesta (otro aforo) se ve en la lista de zonas, no aquí
    }
    val barra: @Composable () -> Unit = {
        BarraRec(
            titulo = vm.nombre, subtitulo = resumen, onAtras = onAtras, compacto = v.altoBajo,
            acciones = { PildoraDelPlano(vm, onVer3D) },
        )
    }
    val lienzo: @Composable (Modifier) -> Unit = { m ->
        Box(m) {
            val vista = vm.vista
            if (vista != null) {
                // Lo que flota sobre el mapa (controles a la derecha, «Vista previa» arriba, leyenda abajo) no tapa zonas: el mapa se
                // encuadra en el hueco que queda.
                LienzoRecinto(
                    vista = vista, modifier = Modifier.fillMaxSize(), zonaElegida = vm.zonaElegida, reencuadre = vm.reencuadre,
                    reservaDerecha = 72.dp,
                    reservaArriba = if (vm.propuesta != null) 60.dp else 0.dp,
                    reservaAbajo = if (dosPaneles && mapa.zonas.isNotEmpty() && vm.propuesta == null) 60.dp else 0.dp,
                    onZona = vm::elegirZona,
                )
            }
            Column(
                Modifier.align(Alignment.TopCenter).padding(top = 12.dp, start = 12.dp, end = 72.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                if (vm.propuesta != null) EtiquetaFlotante(if (letraGrande()) "Vista previa" else "Vista previa: aún no se aplica")
                vm.aviso?.let { EtiquetaFlotante(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, aviso = true) }
            }
            if (dosPaneles && mapa.zonas.isNotEmpty() && vm.propuesta == null) {
                LeyendaDeZonas(mapa.zonas, Modifier.align(Alignment.BottomCenter).padding(12.dp))
            }
            val p = vm.pensando
            if (p != null) {
                Box(
                    Modifier.align(Alignment.BottomCenter).padding(12.dp).v4Sombra(2, RoundedCornerShape(V4Dim.RLg))
                        .clip(RoundedCornerShape(V4Dim.RLg)).background(c.card).padding(16.dp),
                ) {
                    PensandoRec(p.texto, p.desdeMs, alCancelar = vm::cancelarTrabajo)
                }
            }
        }
    }
    DisposicionMapa(
        barra = barra,
        lienzo = { m -> lienzo(m) },
        panel = { PanelInferior(vm, enHoja = !dosPaneles) },
        // Los botones van fijos, con propuesta pendiente o sin ella: dentro del panel que se desliza quedaban cortados por el borde.
        pie = vm.propuesta?.let { p -> { BotonesDePropuesta(vm, p) } }
            ?: { PieDelEditor(vm, irA, onMas = { hojaMas = true }) },
    )

    if (hojaMas) HojaMas(vm, flujo?.let { ReglasFlujo.resumen(it) }, onVer3D, irA = { hojaMas = false; irA(it) }, onCerrar = { hojaMas = false })
}

/** La leyenda de colores de la maqueta 138: las zonas con su punto, en una píldora de vidrio al pie del plano. */
@Composable
private fun LeyendaDeZonas(zonas: List<Zona>, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Row(
        modifier.v4Sombra(1, forma).clip(forma).background(c.glass).border(1.dp, c.glassLine, forma)
            .horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        zonas.take(8).forEach { z ->
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                PuntoDeColor(colorDeHex(z.color, ZONA_SIN_COLOR), 10.dp)
                Text(z.nombre, style = V4Letra.Meta, color = c.tx, maxLines = 1)
            }
        }
    }
}

/** La pastilla de vidrio que flota sobre el plano («Vista previa…», «Borrador guardado.»). */
@Composable
internal fun EtiquetaFlotante(texto: String, modifier: Modifier = Modifier, aviso: Boolean = false) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    Box(
        modifier.v4Sombra(1, forma).clip(forma).background(if (aviso) c.ink else c.glass).border(1.dp, c.glassLine, forma)
            .padding(horizontal = 16.dp, vertical = 8.dp),
    ) { Text(texto, style = V4Letra.LabelStrong, color = if (aviso) c.onInk else c.tx) }
}

/**
 * Lo de abajo del plano: las zonas, la zona elegida y las acciones. En el teléfono de pie es una hoja que sube desde el pie (maqueta
 * 131); en pantalla ancha, la columna de la derecha (maqueta 138) con las zonas en lista.
 */
@Composable
private fun PanelInferior(vm: EditorVM, enHoja: Boolean) {
    PanelDeAbajo {
        vm.falla?.let { f -> AvisoLinea(f.mensaje, peligro = true) }
        val prop = vm.propuesta
        if (prop != null) {
            TarjetaPropuesta(vm, prop, conBotones = false)
        } else {
            val elegida = vm.zonaElegida?.let { id -> vm.mapaVisible.zonas.firstOrNull { it.id == id } }
            val enLinea = !enHoja && ventana().altoBajo
            if (enHoja) ZonasChips(vm) else ZonasLista(vm, detalleEnLinea = enLinea)
            if (!enLinea) elegida?.let { DetalleZona(vm, it, enTarjeta = !enHoja) }
        }
    }
}

/** «Editar con IA», «Guardar borrador» si hay cambios y los tres puntos: el pie del plano, siempre fijo abajo. */
@Composable
private fun PieDelEditor(vm: EditorVM, irA: (Sub) -> Unit, onMas: () -> Unit) {
    val v = ventana()
    val ocupado = vm.ocupado != null
    val sinGuardar = vm.historial.sinGuardar
    val ia: @Composable (Modifier, V4EstiloBoton) -> Unit = { m, estilo ->
        BotonRec("Editar con IA", { irA(Sub.Chat) }, modifier = m, estilo = estilo, icono = Ph.Sparkle, habilitado = !ocupado)
    }
    val guardar: @Composable (Modifier) -> Unit = { m ->
        BotonRec("Guardar borrador", { vm.guardar() }, modifier = m, habilitado = !ocupado && !vm.guardando)
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
        if (!sinGuardar) {
            ia(Modifier.weight(1f), V4EstiloBoton.Primario)
        } else if (v.letraGrande) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                guardar(Modifier)
                ia(Modifier, V4EstiloBoton.Secundario)
            }
        } else {
            ia(Modifier.weight(1f), V4EstiloBoton.Secundario)
            guardar(Modifier.weight(1f))
        }
        BotonRedondoRec(Ph.DotsThreeVertical, "Más acciones", onMas, tam = 52.dp, tonal = true)
    }
}

/** Una zona como ficha con su color: elegida = filo y baño champaña (maqueta 131). */
@Composable
private fun ZonaFicha(z: Zona, elegida: Boolean, onClick: () -> Unit, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    Row(
        modifier
            .heightIn(min = 52.dp)
            .clip(forma)
            .background(c.bg2)
            .elegidoRec(elegida, c.oscuro, forma)
            .clickable(role = Role.Button, onClickLabel = "Elegir la zona", onClick = onClick)
            .semantics { selected = elegida }
            .padding(horizontal = 14.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        PuntoDeColor(colorDeHex(z.color, ZONA_SIN_COLOR))
        Text(z.nombre, style = V4Letra.LabelStrong, color = c.tx, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 180.dp))
        Text(cifraDeZona(z), style = V4Letra.MetaStrong, color = c.tx2)
    }
}

/** Lo que va junto al nombre de una zona: sus lugares; en una de pie, «40 de pie» o, si el dato falta, «De pie» (no un 0 inventado). */
internal fun cifraDeZona(z: Zona): String = when {
    z.conButacas -> FormatoEquipo.entero(z.capacidad)
    z.capacidad > 0 -> "${FormatoEquipo.entero(z.capacidad)} de pie"
    else -> "De pie"
}

/** Las zonas en una fila que se desliza: sirven para elegir una zona sin atinarle al dedo y para quien usa lector de pantalla. */
@Composable
private fun ZonasChips(vm: EditorVM) {
    val zonas = vm.mapaVisible.zonas
    if (zonas.isEmpty()) return
    LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 2.dp)) {
        items(zonas, key = { it.id }) { z ->
            val elegida = z.id == vm.zonaElegida
            ZonaFicha(z, elegida, onClick = { vm.elegirZona(if (elegida) null else z.id) })
        }
    }
}

/** Las zonas en lista, una por renglón (pantalla ancha, maqueta 138). */
@Composable
private fun ZonasLista(vm: EditorVM, detalleEnLinea: Boolean) {
    val zonas = vm.mapaVisible.zonas
    if (zonas.isEmpty()) return
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        zonas.forEach { z ->
            val elegida = z.id == vm.zonaElegida
            ZonaFicha(z, elegida, onClick = { vm.elegirZona(if (elegida) null else z.id) }, modifier = Modifier.fillMaxWidth())
            // Con poco alto (teléfono acostado) las acciones de la zona van pegadas a su fila, sin tener que desplazarse a buscarlas.
            if (elegida && detalleEnLinea) DetalleZona(vm, z, enTarjeta = true, enLinea = true)
        }
    }
}

private val COLORES_ZONA = listOf(
    "#d4af37", "#D8C08A", "#C6A56D", "#B07A4F", "#f08c3c", "#e0627a", "#C9847A",
    "#a678f0", "#9C86B8", "#5b8def", "#8EAFD0", "#3fb58f", "#8EAE96", "#8fa3b8",
)

/** Un botón tonal con su glifo arriba y su rótulo abajo: tres caben en una fila del teléfono sin cortar el texto. */
@Composable
private fun AccionDeZona(
    texto: String, glifo: @Composable (Color) -> Unit, onClick: () -> Unit, modifier: Modifier = Modifier, habilitado: Boolean = true,
    compacta: Boolean = false,
) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    val letra = if (habilitado) c.tx else c.tx3
    Column(
        modifier
            .heightIn(min = if (compacta) 56.dp else 72.dp)
            .clip(forma)
            .background(c.bg2)
            .clickable(enabled = habilitado, role = Role.Button, onClick = onClick)
            .padding(horizontal = 6.dp, vertical = if (compacta) 6.dp else 10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(if (compacta) 2.dp else 6.dp, Alignment.CenterVertically),
    ) {
        glifo(letra)
        Text(texto, style = V4Letra.Meta, color = letra, textAlign = TextAlign.Center, maxLines = 3, overflow = TextOverflow.Ellipsis)
    }
}

@Composable
private fun DetalleZona(vm: EditorVM, z: Zona, enTarjeta: Boolean, enLinea: Boolean = false) {
    val c = LocalV4.current
    var renombrar by remember(z.id) { mutableStateOf(false) }
    var colores by remember(z.id) { mutableStateOf(false) }
    var ajustes by remember(z.id) { mutableStateOf(false) }
    val libre = vm.ocupado == null
    val contenido: @Composable () -> Unit = {
        Column(verticalArrangement = Arrangement.spacedBy(if (enLinea) 8.dp else 10.dp)) {
            // En línea (pantalla baja) el nombre ya está en la fila de arriba: solo se dice lo que falta.
            if (!enLinea) Text(z.nombre, style = V4Letra.Section, color = c.tx, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                (if (z.conButacas) "Con butacas · ${lugaresTexto(z.capacidad)}" else if (z.capacidad > 0) "De pie · ${lugaresTexto(z.capacidad)}" else "De pie") +
                    (z.nivelPrecio?.let { " · Nivel $it" } ?: "") + if (z.bloqueada) " · Protegida de la IA" else "",
                style = V4Letra.Label, color = c.tx2,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AccionDeZona("Cambiar nombre", { t -> V4Icono(V4Gl.Pencil, t, tam = 22.dp) }, { renombrar = true }, Modifier.weight(1f), libre, compacta = enLinea)
                AccionDeZona("Color", { t -> V4IconoVector(Ph.Palette, t, tam = 22.dp) }, { colores = true }, Modifier.weight(1f), libre, compacta = enLinea)
                AccionDeZona(if (letraGrande()) "Nivel" else "Nivel y protección", { t -> V4IconoVector(Ph.CurrencyCircleDollar, t, tam = 22.dp) }, { ajustes = true }, Modifier.weight(1f), libre, compacta = enLinea)
            }
        }
    }
    if (enTarjeta) TarjetaRec { Column(Modifier.padding(if (enLinea) 12.dp else 16.dp)) { contenido() } } else contenido()
    if (ajustes) HojaAjustesZona(vm, z.id, onCerrar = { ajustes = false })
    if (renombrar) HojaNombreZona(z.nombre, onGuardar = { vm.renombrarZona(z.id, it); renombrar = false }, onCerrar = { renombrar = false })
    if (colores) HojaColorZona(z.color, onElegir = { vm.recolorearZona(z.id, it); colores = false }, onCerrar = { colores = false })
}

/**
 * «Nivel de precio» y «Proteger de la IA» de una zona (igual que la hoja de zona de iOS). Cada cambio se aplica al momento y entra al
 * historial: «Deshacer» del mapa lo revierte. La hoja lee la zona del mapa en pantalla, así que siempre muestra cómo quedó.
 */
@Composable
private fun HojaAjustesZona(vm: EditorVM, zonaId: String, onCerrar: () -> Unit) {
    val c = LocalV4.current
    val z = vm.mapaVisible.zonas.firstOrNull { it.id == zonaId }
    V4HojaModal(onCerrar = onCerrar) {
        Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            if (z == null) {
                Text("Esa zona ya no existe", style = V4Letra.Section, color = c.tx)
                Text("Se quitó o se cambió. Cierra esta hoja y elige otra.", style = V4Letra.Body, color = c.tx2)
            } else {
                Column {
                    Text("Nivel y protección", style = V4Letra.Section, color = c.tx)
                    Text(z.nombre, style = V4Letra.Label, color = c.tx2, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Nivel de precio", style = V4Letra.Strong, color = c.tx)
                    Text(TEXTO_NIVEL_DE_PRECIO, style = V4Letra.Label, color = c.tx2)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (n in MotorDeMapa.NIVELES_PRECIO) {
                            val elegido = z.nivelPrecio == n
                            ChipOpcion(
                                texto = "$n", elegido = elegido,
                                onClick = { vm.nivelDePrecioZona(z.id, if (elegido) null else n) },
                                modifier = Modifier.weight(1f).semantics { contentDescription = "Nivel $n" + if (n == 1) ", el más caro" else "" },
                            )
                        }
                    }
                }
                V4GrupoAdmin(
                    listOf(
                        DatosFila(
                            "Proteger de la IA", Ph.Lock, subtitulo = TEXTO_PROTEGER_DE_LA_IA,
                            chevron = false, interruptor = z.bloqueada, onClick = { vm.protegerZona(z.id, !z.bloqueada) },
                        ),
                    ),
                )
            }
            // «Listo» solo cierra la hoja: el nivel y la protección quedan en el borrador, no en el servidor. Antes no lo decía.
            if (z != null && vm.historial.sinGuardar) {
                Text(TEXTO_AJUSTES_SIN_GUARDAR, style = V4Letra.Label, color = c.tx2)
                BotonRec("Guardar borrador", { vm.guardar { ok -> if (ok) onCerrar() } }, habilitado = !vm.guardando)
                BotonRec("Listo, guardo después", onCerrar, estilo = V4EstiloBoton.Secundario, habilitado = !vm.guardando)
            } else {
                BotonRec("Listo", onCerrar)
            }
        }
    }
}

internal val TEXTO_AJUSTES_SIN_GUARDAR: String get() = "Estos cambios quedan en el borrador de este ${Aparato.nombre}. Guárdalos para que no se pierdan."
internal const val TEXTO_NIVEL_DE_PRECIO = "El 1 es la zona más cara. Sirve para sugerir precios cuando armas un evento."
internal const val TEXTO_PROTEGER_DE_LA_IA = "La IA no podrá cambiar esta zona (solo su color)."

@Composable
private fun HojaNombreZona(actual: String, onGuardar: (String) -> Unit, onCerrar: () -> Unit) {
    val c = LocalV4.current
    var nombre by remember { mutableStateOf(actual) }
    var error by remember { mutableStateOf<String?>(null) }
    V4HojaModal(onCerrar = onCerrar) {
        Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text("Nombre de la zona", style = V4Letra.Section, color = c.tx)
            V4CampoForm(
                valor = nombre, onCambio = { nombre = it.take(60); error = null }, etiqueta = "Nombre", error = error,
                teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
            )
            BotonRec("Guardar nombre", {
                if (nombre.trim().isEmpty()) error = "Escribe un nombre." else onGuardar(nombre)
            })
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HojaColorZona(actual: String, onElegir: (String) -> Unit, onCerrar: () -> Unit) {
    val c = LocalV4.current
    V4HojaModal(onCerrar = onCerrar) {
        Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Text("Color de la zona", style = V4Letra.Section, color = c.tx)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                COLORES_ZONA.forEachIndexed { i, hex ->
                    val elegido = hex.equals(actual, ignoreCase = true)
                    Box(
                        Modifier
                            .size(52.dp)
                            .clip(CircleShape)
                            .background(colorDeHex(hex, Color.Gray))
                            .border(if (elegido) 3.dp else 1.dp, if (elegido) c.tx else c.line2, CircleShape)
                            .clickable(role = Role.RadioButton, onClickLabel = "Usar este color") { onElegir(hex) }
                            .semantics { selected = elegido; contentDescription = "Color ${i + 1} de ${COLORES_ZONA.size}" },
                        contentAlignment = Alignment.Center,
                    ) { if (elegido) Icon(Ph.Check, null, tint = c.card, modifier = Modifier.size(22.dp)) }
                }
            }
        }
    }
}

/** Las zonas de una propuesta con su color y sus lugares (maqueta 128). */
@Composable
private fun ZonasDeLaPropuesta(zonas: List<Zona>) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        zonas.take(8).forEach { z ->
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                PuntoDeColor(colorDeHex(z.color, ZONA_SIN_COLOR), 12.dp)
                Text(z.nombre, style = V4Letra.Body, color = c.tx, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Text(cifraDeZona(z), style = V4Letra.FigS.copy(fontSize = 16.sp), color = c.tx)
            }
        }
        if (zonas.size > 8) Text("y ${zonas.size - 8} más", style = V4Letra.Label, color = c.tx2)
    }
}

/** La propuesta pendiente (de la IA o de un plano): qué cambia, qué no se pudo y dos botones claros. */
@Composable
internal fun TarjetaPropuesta(vm: EditorVM, p: Propuesta, conBotones: Boolean = true) {
    val c = LocalV4.current
    val ahora = vm.historial.actual.capacidad
    val propuesta = p.mapa.capacidad
    Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
        val titulo = when (p) {
            is Propuesta.Plano -> "Esto leí del plano"
            is Propuesta.Nuevo -> p.titulo
            is Propuesta.Edicion -> "Propuesta de la IA"
        }
        Text(titulo, style = V4Letra.Section, color = c.tx)
        val deHoy: @Composable () -> Unit = {
            if (ahora > 0) Column {
                Text("Ahora", style = V4Letra.Meta, color = c.tx2)
                Text(lugaresTexto(ahora), style = V4Letra.FigS, color = c.tx)
            }
        }
        val propuesto: @Composable () -> Unit = {
            Column {
                Text("Propuesta", style = V4Letra.Meta, color = c.tx2)
                Text(lugaresTexto(propuesta), style = V4Letra.FigL, color = c.goldText)
            }
        }
        // Con letra grande no caben lado a lado: «800 lugares» se partía y las dos cifras quedaban a distinta altura.
        if (letraGrande()) {
            propuesto()
            deHoy()
        } else {
            Row(horizontalArrangement = Arrangement.spacedBy(28.dp), verticalAlignment = Alignment.Bottom) {
                deHoy()
                propuesto()
            }
        }
        when (p) {
            is Propuesta.Edicion -> {
                p.hecho.take(8).forEach { LineaConIcono(Ph.CheckCircle, it, c.ok) }
                if (p.hecho.size > 8) Text("y ${p.hecho.size - 8} más", style = V4Letra.Label, color = c.tx2)
                p.omitido.take(4).forEach { LineaConIcono(Ph.WarningCircle, it, c.warn) }
            }
            else -> ZonasDeLaPropuesta(p.mapa.zonas)
        }
        if (p is Propuesta.Nuevo) {
            Text(
                "Así se vería. Todavía no es tu mapa" + if (p.reemplaza) {
                    ": al usarlo reemplaza el de hoy y se guarda; «Deshacer» devuelve el de hoy."
                } else {
                    ": al usarlo se guarda como el borrador del recinto."
                },
                style = V4Letra.Label, color = c.tx2,
            )
        }
        if (conBotones) BotonesDePropuesta(vm, p)
    }
}

/** «Descartar» y usar la propuesta. */
@Composable
private fun BotonesDePropuesta(vm: EditorVM, p: Propuesta) {
    val usar = when (p) { is Propuesta.Plano -> "Usar este mapa"; is Propuesta.Nuevo -> "Usar y guardar"; is Propuesta.Edicion -> "Aplicar al mapa" }
    if (androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.3f) {
        // Con letra grande no caben lado a lado sin quedar de distinta altura: uno sobre otro, el principal primero.
        Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
            BotonRec(usar, vm::aplicarPropuesta, modifier = Modifier.fillMaxWidth())
            BotonRec("Descartar", vm::descartarPropuesta, modifier = Modifier.fillMaxWidth(), estilo = V4EstiloBoton.Secundario)
        }
        return
    }
    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        BotonRec("Descartar", vm::descartarPropuesta, modifier = Modifier.weight(1f), estilo = V4EstiloBoton.Secundario)
        BotonRec(usar, vm::aplicarPropuesta, modifier = Modifier.weight(1f))
    }
}

@Composable
internal fun LineaConIcono(icono: ImageVector, texto: String, color: Color) {
    val c = LocalV4.current
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
        V4IconoVector(icono, color, tam = 20.dp, modifier = Modifier.padding(top = 2.dp))
        Text(texto, style = V4Letra.Label, color = c.tx, modifier = Modifier.weight(1f))
    }
}

/** «Más acciones»: publicación, bloquear lugares, ver en 3D y armar otro mapa. */
@Composable
private fun HojaMas(vm: EditorVM, resumenFlujo: String?, onVer3D: (() -> Unit)?, irA: (Sub) -> Unit, onCerrar: () -> Unit) {
    V4HojaModal(onCerrar = onCerrar) {
        Column(Modifier.fillMaxWidth().padding(top = 4.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            val filas = buildList {
                add(DatosFila("Publicación", Ph.CloudCheck, resumenFlujo ?: "Borrador, revisión, publicado y archivo", onClick = { irA(Sub.Flujo) }))
                add(DatosFila("Bloquear lugares", Ph.Prohibit, "Aparta butacas de un evento", onClick = { irA(Sub.Bloquear) }))
                if (onVer3D != null) add(DatosFila("Ver en 3D", Ph.Package, "Recorre la sala en tres dimensiones", onClick = { onCerrar(); onVer3D() }))
                add(DatosFila("Armar otro mapa", Ph.MapTrifold, "Plantilla, descripción o plano", onClick = { irA(Sub.Crear) }))
            }
            V4GrupoAdmin(filas)
            if (vm.historial.sinGuardar) {
                BotonRec("Guardar borrador", { onCerrar(); vm.guardar() }, estilo = V4EstiloBoton.Secundario)
            }
        }
    }
}
