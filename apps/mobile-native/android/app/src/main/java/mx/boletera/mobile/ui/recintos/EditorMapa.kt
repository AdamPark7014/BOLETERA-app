package mx.boletera.mobile.ui.recintos

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardOptions
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MotorDeMapa
import mx.boletera.mobile.data.PlantillaMapa
import mx.boletera.mobile.data.ReglasFlujo
import mx.boletera.mobile.data.Zona
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.HojaBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4BarraAdmin

/** Las pantallas del editor de un recinto. La navegación vive aquí: cada una vuelve a «Mapa» con el botón atrás del sistema. */
internal enum class Sub { Mapa, Chat, Crear, Plantilla, Describir, Plano, Flujo, Bloquear }

private fun lugares(n: Int): String = if (n == 1) "1 lugar" else "${FormatoEquipo.entero(n)} lugares"

/**
 * El editor de un recinto: ver su mapa en 2D, tocar una zona, pedirle cambios a la IA, guardar, publicar y bloquear lugares.
 * `onVer3D` es el punto de integración con el visor 3D (null = todavía no está conectado y la fila no se muestra).
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditorMapa(
    vm: EditorVM,
    onAtras: () -> Unit,
    onVer3D: ((recintoId: String, nombre: String, mapaJson: String) -> Unit)?,
    onSesionVencida: () -> Unit,
) {
    val piel = LocalPiel.current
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

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        when (val c = vm.carga) {
            is Carga.Cargando -> {
                V4BarraAdmin(vm.nombre, onAtras = onAtras)
                CargandoRec("Descargando el mapa del recinto…", c.leidos, c.total, Modifier.padding(top = Esp.XL))
            }
            is Carga.Fallo -> {
                V4BarraAdmin(vm.nombre, onAtras = onAtras)
                ErrorRec(c.falla, alReintentar = vm::cargar, alSalirDeSesion = onSesionVencida)
            }
            is Carga.Listo -> when {
                sub == Sub.Chat -> EditorIA(vm, onAtras = ::atras)
                sub == Sub.Flujo -> FlujoPublicacion(vm, onAtras = ::atras, onSesionVencida = onSesionVencida)
                sub == Sub.Bloquear -> BloquearButacas(vm, onAtras = ::atras, onSesionVencida = onSesionVencida)
                sub == Sub.Plantilla -> CrearMapaPlantilla(vm, reemplaza = !vm.sinMapa, onAtras = ::atras)
                sub == Sub.Describir -> CrearMapaDescribir(vm, reemplaza = !vm.sinMapa, onAtras = ::atras)
                sub == Sub.Plano -> CrearMapaPlano(vm, onAtras = ::atras)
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
            mensaje = "Hay cambios en este teléfono que no están en el servidor. Si sales ahora se pierden.",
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
            "La IA propone empezar de cero con la plantilla ${pendiente.op.plantilla.nombre} de ${lugares(pendiente.op.lugares)}. Primero verás cómo queda; no se guarda hasta que lo confirmes.",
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

/* ── La pantalla del mapa ── */

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PantallaMapa(vm: EditorVM, onAtras: () -> Unit, irA: (Sub) -> Unit, onVer3D: (() -> Unit)?) {
    val piel = LocalPiel.current
    val flujo = vm.flujo
    val mapa = vm.mapaVisible
    var hojaMas by remember { mutableStateOf(false) }

    val resumen = buildString {
        flujo?.let { append(ReglasFlujo.resumen(it)); append(" · ") }
        append(lugares(mapa.capacidad))
    }
    val barra: @Composable () -> Unit = {
        V4BarraAdmin(
            titulo = vm.nombre, subtitulo = resumen, onAtras = onAtras,
            acciones = {
                // El 3D estaba en Más › «Ver en 3D» (cinco toques desde la lista): un botón a la vista, con el mapa tal como se ve.
                if (onVer3D != null) BotonIcono(Ph.Package, "Ver en 3D", habilitado = vm.ocupado == null) { onVer3D() }
                BotonIcono(Ph.ArrowUUpLeft, vm.historial.etiquetaDeshacer?.let { "Deshacer: $it" } ?: "Deshacer", habilitado = vm.historial.puedeDeshacer && vm.ocupado == null) { vm.deshacer() }
                Box(Modifier.graphicsLayer { scaleX = -1f }) {
                    BotonIcono(Ph.ArrowUUpLeft, vm.historial.etiquetaRehacer?.let { "Rehacer: $it" } ?: "Rehacer", habilitado = vm.historial.puedeRehacer && vm.ocupado == null) { vm.rehacer() }
                }
            },
        )
    }
    val lienzo: @Composable (Modifier) -> Unit = { m ->
        Box(m) {
            val vista = vm.vista
            if (vista != null) {
                LienzoRecinto(
                    vista = vista, modifier = Modifier.fillMaxSize(), zonaElegida = vm.zonaElegida, reencuadre = vm.reencuadre,
                    onZona = vm::elegirZona,
                )
            }
            Column(
                Modifier.align(Alignment.TopCenter).padding(top = Esp.S, start = Esp.M, end = Esp.M),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(Esp.S),
            ) {
                if (vm.propuesta != null) EtiquetaFlotante("Vista previa: aún no se aplica")
                vm.aviso?.let { EtiquetaFlotante(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, aviso = true) }
            }
            val p = vm.pensando
            if (p != null) {
                Box(Modifier.align(Alignment.BottomCenter).padding(Esp.M).clip(RoundedCornerShape(Radio.Tarjeta)).background(piel.superficie).padding(Esp.M)) {
                    PensandoRec(p.texto, p.desdeMs, alCancelar = vm::cancelarTrabajo)
                }
            }
        }
    }
    DisposicionMapa(
        barra = barra,
        lienzo = { m -> lienzo(m) },
        panel = { PanelInferior(vm, irA, onMas = { hojaMas = true }) },
    )

    if (hojaMas) HojaMas(vm, flujo?.let { ReglasFlujo.resumen(it) }, onVer3D, irA = { hojaMas = false; irA(it) }, onCerrar = { hojaMas = false })
}

@Composable
internal fun EtiquetaFlotante(texto: String, modifier: Modifier = Modifier, aviso: Boolean = false) {
    val bt = LocalBt.current
    Box(
        modifier.clip(RoundedCornerShape(Radio.Chip)).background(if (aviso) bt.surface4 else bt.surface3).padding(horizontal = Esp.M, vertical = Esp.S),
    ) { Text(texto, style = Tipo.Secundario, color = bt.text1) }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun PanelInferior(vm: EditorVM, irA: (Sub) -> Unit, onMas: () -> Unit) {
    val piel = LocalPiel.current
    val v = ventana()
    val ocupado = vm.ocupado != null
    Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp)) {
        vm.falla?.let { f ->
            AvisoLinea(f.mensaje, peligro = true)
        }
        val prop = vm.propuesta
        if (prop != null) {
            TarjetaPropuesta(vm, prop)
        } else {
            ZonasChips(vm)
            vm.zonaElegida?.let { id -> vm.mapaVisible.zonas.firstOrNull { it.id == id }?.let { DetalleZona(vm, it) } }
        }
        if (prop == null) {
            val sinGuardar = vm.historial.sinGuardar
            val ia: @Composable (Modifier, EstiloBoton) -> Unit = { m, estilo ->
                BotonBT("Editar con IA", { irA(Sub.Chat) }, modifier = m, estilo = estilo, icono = Ph.Sparkle, habilitado = !ocupado)
            }
            val guardar: @Composable (Modifier) -> Unit = { m ->
                BotonBT("Guardar borrador", { vm.guardar() }, modifier = m, cargando = vm.guardando, habilitado = !ocupado)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.CenterVertically) {
                if (!sinGuardar) {
                    ia(Modifier.weight(1f), EstiloBoton.Primario)
                } else if (v.letraGrande) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                        guardar(Modifier)
                        ia(Modifier, EstiloBoton.Secundario)
                    }
                } else {
                    ia(Modifier.weight(1f), EstiloBoton.Secundario)
                    guardar(Modifier.weight(1f))
                }
                BotonIcono(Ph.DotsThreeVertical, "Más acciones", onClick = onMas)
            }
        }
    }
}

/** Las zonas como fichas con su color: sirven para elegir una zona sin atinarle al dedo y para quien usa lector de pantalla. */
@Composable
private fun ZonasChips(vm: EditorVM) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    val zonas = vm.mapaVisible.zonas
    if (zonas.isEmpty()) return
    LazyRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), contentPadding = androidx.compose.foundation.layout.PaddingValues(vertical = 2.dp)) {
        items(zonas, key = { it.id }) { z ->
            val elegida = z.id == vm.zonaElegida
            val forma = RoundedCornerShape(Radio.Chip)
            Row(
                Modifier
                    .heightIn(min = 48.dp)
                    .clip(forma)
                    .background(if (elegida) bt.goldWash else bt.surface3)
                    .border(BorderStroke(if (elegida) 2.dp else 0.dp, if (elegida) piel.acento else Color.Transparent), forma)
                    .clickable(role = Role.Button, onClickLabel = "Elegir la zona") { vm.elegirZona(if (elegida) null else z.id) }
                    .semantics { selected = elegida }
                    .padding(horizontal = Esp.M),
                horizontalArrangement = Arrangement.spacedBy(Esp.S),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PuntoDeColor(colorDeHex(z.color, ZONA_SIN_COLOR))
                Text(z.nombre, style = Tipo.Secundario.seminegrita(), color = piel.tinta, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(FormatoEquipo.entero(z.capacidad), style = Tipo.Etiqueta.tnum(), color = piel.tintaSuave)
            }
        }
    }
}

private val COLORES_ZONA = listOf(
    "#d4af37", "#D8C08A", "#C6A56D", "#B07A4F", "#f08c3c", "#e0627a", "#C9847A",
    "#a678f0", "#9C86B8", "#5b8def", "#8EAFD0", "#3fb58f", "#8EAE96", "#8fa3b8",
)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun DetalleZona(vm: EditorVM, z: Zona) {
    val piel = LocalPiel.current
    var renombrar by remember(z.id) { mutableStateOf(false) }
    var colores by remember(z.id) { mutableStateOf(false) }
    var ajustes by remember(z.id) { mutableStateOf(false) }
    TarjetaRec {
        Column(Modifier.padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            Text(z.nombre, style = Tipo.Subtitulo, color = piel.tinta, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                "${if (z.conButacas) "Con butacas" else "De pie"} · ${lugares(z.capacidad)}" +
                    (z.nivelPrecio?.let { " · Nivel $it" } ?: "") + if (z.bloqueada) " · Protegida de la IA" else "",
                style = Tipo.Secundario.tnum(), color = piel.tintaSuave,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                BotonBT("Cambiar nombre", { renombrar = true }, modifier = Modifier.weight(1f), estilo = EstiloBoton.Secundario, habilitado = vm.ocupado == null)
                BotonBT("Color", { colores = true }, modifier = Modifier.weight(1f), estilo = EstiloBoton.Secundario, icono = Ph.Palette, habilitado = vm.ocupado == null)
            }
            BotonBT("Nivel de precio y protección", { ajustes = true }, estilo = EstiloBoton.Secundario, icono = Ph.CurrencyCircleDollar, habilitado = vm.ocupado == null)
        }
    }
    if (ajustes) HojaAjustesZona(vm, z.id, onCerrar = { ajustes = false })
    if (renombrar) HojaNombreZona(z.nombre, onGuardar = { vm.renombrarZona(z.id, it); renombrar = false }, onCerrar = { renombrar = false })
    if (colores) HojaColorZona(z.color, onElegir = { vm.recolorearZona(z.id, it); colores = false }, onCerrar = { colores = false })
}

/**
 * «Nivel de precio» y «Proteger de la IA» de una zona (igual que la hoja de zona de iOS). Cada cambio se aplica al momento y entra al
 * historial: «Deshacer» del mapa lo revierte. La hoja lee la zona del mapa en pantalla, así que siempre muestra cómo quedó.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HojaAjustesZona(vm: EditorVM, zonaId: String, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    val z = vm.mapaVisible.zonas.firstOrNull { it.id == zonaId }
    HojaBT(onCerrar = onCerrar, estado = estado) {
        Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
            if (z == null) {
                Text("Esa zona ya no existe", style = Tipo.Subtitulo, color = piel.tinta)
                Text("Se quitó o se cambió. Cierra esta hoja y elige otra.", style = Tipo.Secundario, color = piel.tintaSuave)
            } else {
                Column {
                    Text("Nivel y protección", style = Tipo.Subtitulo, color = piel.tinta)
                    Text(z.nombre, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                    Text("Nivel de precio", style = Tipo.Cuerpo.seminegrita(), color = piel.tinta)
                    Text(TEXTO_NIVEL_DE_PRECIO, style = Tipo.Secundario, color = piel.tintaSuave)
                    Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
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
                GrupoBT(
                    listOf(
                        DatosFila(
                            "Proteger de la IA", Ph.Lock, subtitulo = TEXTO_PROTEGER_DE_LA_IA,
                            chevron = false, interruptor = z.bloqueada, onClick = { vm.protegerZona(z.id, !z.bloqueada) },
                        ),
                    ),
                )
            }
            // «Listo» solo cierra la hoja: el nivel y la protección quedan en el borrador, no en el servidor. Antes no lo decía.
            val cerrar: () -> Unit = { alcance.launch { estado.hide() }.invokeOnCompletion { onCerrar() } }
            if (z != null && vm.historial.sinGuardar) {
                Text(TEXTO_AJUSTES_SIN_GUARDAR, style = Tipo.Secundario, color = piel.tintaSuave)
                BotonBT("Guardar borrador", { vm.guardar { ok -> if (ok) cerrar() } }, cargando = vm.guardando)
                BotonBT("Listo, guardo después", cerrar, estilo = EstiloBoton.Secundario, habilitado = !vm.guardando)
            } else {
                BotonBT("Listo", cerrar)
            }
        }
    }
}

internal const val TEXTO_AJUSTES_SIN_GUARDAR = "Estos cambios quedan en el borrador de este teléfono. Guárdalos para que no se pierdan."
internal const val TEXTO_NIVEL_DE_PRECIO = "El 1 es la zona más cara. Sirve para sugerir precios cuando armas un evento."
internal const val TEXTO_PROTEGER_DE_LA_IA = "La IA no podrá cambiar esta zona (solo su color)."

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HojaNombreZona(actual: String, onGuardar: (String) -> Unit, onCerrar: () -> Unit) {
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    var nombre by remember { mutableStateOf(actual) }
    var error by remember { mutableStateOf<String?>(null) }
    HojaBT(onCerrar = onCerrar, estado = estado) {
        Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
            Text("Nombre de la zona", style = Tipo.Subtitulo, color = LocalPiel.current.tinta)
            CampoBT(
                nombre, { nombre = it.take(60); error = null }, "Nombre", error = error,
                teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
            )
            BotonBT("Guardar nombre", {
                if (nombre.trim().isEmpty()) error = "Escribe un nombre."
                else alcance.launch { estado.hide() }.invokeOnCompletion { onGuardar(nombre) }
            })
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun HojaColorZona(actual: String, onElegir: (String) -> Unit, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val alcance = rememberCoroutineScope()
    HojaBT(onCerrar = onCerrar, estado = estado) {
        Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.M)) {
            Text("Color de la zona", style = Tipo.Subtitulo, color = piel.tinta)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                COLORES_ZONA.forEachIndexed { i, hex ->
                    val elegido = hex.equals(actual, ignoreCase = true)
                    Box(
                        Modifier
                            .size(52.dp)
                            .clip(CircleShape)
                            .background(colorDeHex(hex, Color.Gray))
                            .border(BorderStroke(if (elegido) 3.dp else 1.dp, if (elegido) piel.tinta else LocalBt.current.controlLine), CircleShape)
                            .clickable(role = Role.RadioButton, onClickLabel = "Usar este color") {
                                alcance.launch { estado.hide() }.invokeOnCompletion { onElegir(hex) }
                            }
                            .semantics { selected = elegido; contentDescription = "Color ${i + 1} de ${COLORES_ZONA.size}" },
                        contentAlignment = Alignment.Center,
                    ) { if (elegido) Icon(Ph.Check, null, tint = piel.fondo, modifier = Modifier.size(22.dp)) }
                }
            }
        }
    }
}

/** La propuesta pendiente (de la IA o de un plano): qué cambia, qué no se pudo y dos botones claros. */
@Composable
internal fun TarjetaPropuesta(vm: EditorVM, p: Propuesta) {
    val piel = LocalPiel.current
    val ahora = vm.historial.actual.capacidad
    val propuesta = p.mapa.capacidad
    TarjetaRec {
        Column(Modifier.padding(Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp)) {
            val titulo = when (p) {
                is Propuesta.Plano -> "Esto leí del plano"
                is Propuesta.Nuevo -> p.titulo
                is Propuesta.Edicion -> "Propuesta de la IA"
            }
            Text(titulo, style = Tipo.Subtitulo, color = piel.tinta)
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.L)) {
                if (ahora > 0) Column {
                    Text("Ahora", style = Tipo.Etiqueta, color = piel.tintaSuave)
                    Text(lugares(ahora), style = Tipo.Cuerpo.seminegrita().tnum(), color = piel.tinta)
                }
                Column {
                    Text("Propuesta", style = Tipo.Etiqueta, color = piel.tintaSuave)
                    Text(lugares(propuesta), style = Tipo.Cuerpo.seminegrita().tnum(), color = piel.acento)
                }
            }
            val lineas: List<String> = when (p) { is Propuesta.Edicion -> p.hecho; is Propuesta.Plano -> p.zonasLeidas; is Propuesta.Nuevo -> p.zonas }
            lineas.take(8).forEach { LineaConIcono(Ph.CheckCircle, it, piel.exito) }
            if (lineas.size > 8) Text("y ${lineas.size - 8} más", style = Tipo.Secundario, color = piel.tintaSuave)
            if (p is Propuesta.Edicion) p.omitido.take(4).forEach { LineaConIcono(Ph.WarningCircle, it, piel.aviso) }
            if (p is Propuesta.Nuevo) {
                Text(
                    "Así se vería. Todavía no es tu mapa" + if (p.reemplaza) {
                        ": al usarlo reemplaza el de hoy y se guarda; «Deshacer» devuelve el de hoy."
                    } else {
                        ": al usarlo se guarda como el borrador del recinto."
                    },
                    style = Tipo.Secundario, color = piel.tintaSuave,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                BotonBT("Descartar", vm::descartarPropuesta, modifier = Modifier.weight(1f), estilo = EstiloBoton.Secundario)
                BotonBT(
                    when (p) { is Propuesta.Plano -> "Usar este mapa"; is Propuesta.Nuevo -> "Usar y guardar"; is Propuesta.Edicion -> "Aplicar al mapa" },
                    vm::aplicarPropuesta, modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
internal fun LineaConIcono(icono: androidx.compose.ui.graphics.vector.ImageVector, texto: String, color: Color) {
    Row(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalAlignment = Alignment.Top) {
        Icon(icono, null, tint = color, modifier = Modifier.size(20.dp).padding(top = 2.dp))
        Text(texto, style = Tipo.Secundario, color = LocalPiel.current.tinta, modifier = Modifier.weight(1f))
    }
}

/** «Más acciones»: publicación, bloquear lugares, ver en 3D y armar otro mapa. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HojaMas(vm: EditorVM, resumenFlujo: String?, onVer3D: (() -> Unit)?, irA: (Sub) -> Unit, onCerrar: () -> Unit) {
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    HojaBT(onCerrar = onCerrar, estado = estado) {
        Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
            val filas = buildList {
                add(DatosFila("Publicación", Ph.CloudCheck, "Borrador, revisión, publicado y archivo", valor = resumenFlujo, valorDebajo = true, onClick = { irA(Sub.Flujo) }))
                add(DatosFila("Bloquear lugares", Ph.Prohibit, "Aparta butacas de un evento", onClick = { irA(Sub.Bloquear) }))
                if (onVer3D != null) add(DatosFila("Ver en 3D", Ph.Package, "Recorre la sala en tres dimensiones", onClick = { onCerrar(); onVer3D() }))
                add(DatosFila("Armar otro mapa", Ph.MapTrifold, "Plantilla, descripción o plano", onClick = { irA(Sub.Crear) }))
            }
            GrupoBT(filas)
            if (vm.historial.sinGuardar) {
                BotonBT("Guardar borrador", { onCerrar(); vm.guardar() }, estilo = EstiloBoton.Secundario)
            }
        }
    }
}
