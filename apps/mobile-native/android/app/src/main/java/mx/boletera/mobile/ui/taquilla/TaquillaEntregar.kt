package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.inicialesDe
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Avatar
import mx.boletera.mobile.ui.v4.lugaresDeEntrega
import mx.boletera.mobile.ui.v4.esFilaGeneral
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Estado
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4Segmentado
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.V4Fuentes
import mx.boletera.mobile.ui.v4.v4OrillasDeLista
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.material3.Text

/** Entregar: buscar una orden (folio, correo o nombre) y marcarla como entregada. */
@Composable
internal fun EntregarScreen(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    val puedeBuscar = vm.consulta.trim().length >= 2
    var escaneando by rememberSaveable { mutableStateOf(false) }
    // La orden que se subió a la tarjeta grande (sin elegir, la primera por entregar) y la orden a la que ya se le revisó la
    // identificación: es de UNA orden, al cambiar se vuelve a pedir.
    var elegida by rememberSaveable { mutableStateOf<String?>(null) }
    var revisada by rememberSaveable { mutableStateOf<String?>(null) }
    val lista = rememberLazyListState()
    val alcance = rememberCoroutineScope()
    // Al abrir Entregar, sin nada escrito, sale lo que falta por entregar (si el servidor es anterior, queda el buscador de siempre).
    LaunchedEffect(Unit) { vm.alAbrirEntregar() }

    // En tableta la búsqueda y la lista no se estiran de lado a lado: una columna centrada de 600 dp.
    ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OutlinedTextField(
                value = vm.consulta,
                onValueChange = vm::escribirConsulta,
                modifier = Modifier.weight(1f).heightIn(min = AlturaBoton),
                // Un solo marcador a cualquier escala (A6-TAQUILLA-22): corto para no cortarse con letra 2.0; qué se puede escribir
                // (folio, correo o nombre) lo dice el estado vacío de abajo.
                placeholder = { Texto("Buscar orden", color = piel.tintaSuave, maxLineas = 1) },
                singleLine = true,
                textStyle = TextStyle(color = piel.tinta, fontSize = 18.sp),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = {
                    foco.clearFocus()
                    vm.buscarOrdenes()
                }),
                shape = RoundedCornerShape(50),
                leadingIcon = { V4Icono(V4Gl.LupaRegular, LocalV4.current.tx3, tam = 22.dp) },
                // Diseño 53: el botón vive dentro de la píldora, como círculo gris. Un solo botón en ese lugar: con algo escrito,
                // buscar; con el campo vacío, escanear el boleto con la cámara (T9).
                trailingIcon = {
                    val c = LocalV4.current
                    Box(
                        Modifier
                            .padding(end = 6.dp)
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(if (puedeBuscar) c.ink else c.bg2)
                            .tocable(if (puedeBuscar) "Buscar" else "Escanear boleto") {
                                foco.clearFocus()
                                if (puedeBuscar) vm.buscarOrdenes() else escaneando = true
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        V4Icono(
                            if (puedeBuscar) V4Gl.LupaRegular else V4GlEquipo.ScanBold,
                            if (puedeBuscar) c.onInk else c.tx,
                            tam = 26.dp,
                            descripcion = if (puedeBuscar) "Buscar" else "Escanear boleto",
                        )
                    }
                },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = LocalV4.current.ink.takeIf { !LocalV4.current.oscuro } ?: LocalV4.current.tx,
                    unfocusedBorderColor = piel.borde,
                    cursorColor = piel.tinta,
                    focusedContainerColor = piel.superficie,
                    unfocusedContainerColor = piel.superficie,
                ),
            )
        }

        // Solo lo del evento del turno (lo normal en ventanilla). Dos opciones de verdad, no una palabra en un aviso: «Esta
        // función» y «Todas» (TQ-A4-17).
        val tituloTurno = vm.funcionActual()?.titulo
        if (!tituloTurno.isNullOrBlank()) {
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp)) {
                V4Segmentado(
                    opciones = listOf("Esta función", "Todas"),
                    indice = if (vm.soloFuncionDelTurno) 0 else 1,
                    onElegir = { vm.cambiarFiltroDeEntrega(it == 0) },
                    modifier = Modifier.fillMaxWidth(),
                    alto = 52.dp,
                )
                // «Todas» ya se explica sola; con «Esta función» se dice cuál es.
                if (vm.soloFuncionDelTurno) {
                    Texto(
                        "Órdenes de $tituloTurno",
                        color = piel.tintaSuave,
                        maxLineas = 2,
                        modifier = Modifier.padding(top = 6.dp, start = 4.dp),
                    )
                }
            }
        }

        when (val r = vm.ordenes) {
            // Desplazable: con letra 2.0 o el teléfono acostado el mensaje no se corta por el borde de abajo (TQ-A4-17).
            // Con aire para la barra de gestos: el título ya no queda cortado por ella al acostar el teléfono (A6-TAQUILLA-14).
            null -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
                V4Estado(
                    V4Gl.LupaRegular,
                    "Busca la orden del cliente",
                    "Escribe su folio, su correo o su nombre, o toca la cámara para escanear su boleto.",
                    modulo = "entregar",
                )
            }
            CargaPersonal.Cargando -> EstadoCargando(
                texto = if (vm.verPorEntregar) PorEntregar.CARGANDO else "Buscando…",
                onReintentar = if (vm.verPorEntregar) vm::cargarPorEntregar else vm::buscarOrdenes,
            )
            is CargaPersonal.Falla -> EstadoError(
                r.error.mensaje,
                r.error.sinSenal,
                if (vm.verPorEntregar) vm::cargarPorEntregar else vm::buscarOrdenes,
            )
            is CargaPersonal.Listo -> {
                val visibles = vm.ordenesVisibles(r.datos)
                if (visibles.isEmpty()) {
                    // Desplazable: en horizontal (216 dp libres) el mensaje y el botón no se cortan (TQ-G6).
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
                        V4Estado(
                            V4Gl.LupaRegular,
                            when {
                                r.datos.isNotEmpty() -> "Ninguna es de esta función"
                                vm.verPorEntregar -> PorEntregar.VACIO_TITULO
                                else -> "No encontramos esa orden"
                            },
                            when {
                                r.datos.isNotEmpty() -> "Hay ${r.datos.size} ${if (r.datos.size == 1) "orden" else "órdenes"} de otras funciones."
                                vm.verPorEntregar -> PorEntregar.VACIO_TEXTO
                                else -> "Revisa el folio o el correo, o prueba con el nombre."
                            },
                            modulo = if (r.datos.isEmpty() && !vm.verPorEntregar) "buscar" else "entregar",
                        )
                        if (r.datos.isNotEmpty()) {
                            // La única salida es un botón de verdad, no una palabra en negrita dentro de un aviso.
                            BotonGrande(
                                "Ver ${if (r.datos.size == 1) "la orden" else "las ${r.datos.size} órdenes"}",
                                onClick = { vm.cambiarFiltroDeEntrega(false) },
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                        }
                        Spacer(Modifier.height(16.dp))
                    }
                } else {
                    // La primera por entregar va completa; las demás esperan en «Siguen» y las entregadas quedan al final.
                    val grande = visibles.firstOrNull { it.orderId == elegida } ?: visibles.first()
                    val otras = visibles.filter { it.orderId != grande.orderId }
                    val subir: (PosOrden) -> Unit = { orden ->
                        foco.clearFocus()
                        vm.cancelarEntrega()
                        revisada = null
                        elegida = orden.orderId
                        alcance.launch { lista.animateScrollToItem(0) }
                    }
                    LazyColumn(
                        Modifier.fillMaxSize().v4OrillasDeLista(lista),
                        state = lista,
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (vm.verPorEntregar) {
                            item(key = "encabezado-por-entregar") {
                                val c = LocalV4.current
                                val faltan = PorEntregar.cuantasFaltan(visibles)
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    // «Por entregar · 3» se lee igual: el título y, al lado, el conteo en una insignia.
                                    Text(PorEntregar.TITULO, color = c.tx, style = V4Letra.Section.copy(fontSize = 20.sp, lineHeight = 26.sp), maxLines = 1)
                                    if (faltan > 0) {
                                        Spacer(Modifier.width(10.dp))
                                        Box(
                                            Modifier.clip(CircleShape).background(c.bg2).defaultMinSize(minWidth = 28.dp, minHeight = 28.dp).padding(horizontal = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text("$faltan", color = c.tx2, style = V4Letra.LabelStrong, maxLines = 1)
                                        }
                                    }
                                    Spacer(Modifier.weight(1f))
                                    Box(
                                        Modifier.defaultMinSize(minWidth = 48.dp, minHeight = 48.dp).tocable("Actualizar la lista") { vm.cargarPorEntregar() },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        // Con letra grande la palabra no cabe junto al título y se partía («Actuali / zar»): va el ícono.
                                        if (LocalDensity.current.fontScale >= 1.3f) {
                                            V4Icono(V4GlEquipo.ArrowClockwiseBold, c.goldText, tam = 24.dp)
                                        } else {
                                            Text("Actualizar", color = c.goldText, style = V4Letra.Strong, modifier = Modifier.padding(horizontal = 8.dp))
                                        }
                                    }
                                }
                            }
                        }
                        item(key = "grande") {
                            TarjetaDeOrden(
                                orden = grande,
                                revisada = revisada == grande.orderId,
                                onRevisada = { revisada = if (it) grande.orderId else null },
                                entregando = vm.entregando,
                                error = vm.errorEntrega?.takeIf { vm.ordenPorEntregar?.orderId == grande.orderId },
                                onEntregar = {
                                    if (!vm.entregando && revisada == grande.orderId) {
                                        foco.clearFocus()
                                        // Se queda en la tarjeta grande para que se vea «Entregada» antes de seguir con la próxima.
                                        elegida = grande.orderId
                                        vm.pedirEntrega(grande)
                                        vm.confirmarEntrega()
                                    }
                                },
                                // T4: reenviar los boletos por WhatsApp o correo (no imprime: la impresora no está en este alcance).
                                onEnviar = { vm.pedirEnvio(grande.orderId, grande.folio, compradorDeOrden(grande)) },
                            )
                        }
                        item(key = "siguen") { FilasDeOrdenes("Siguen", otras.filter { !it.entregada }, !vm.entregando, subir) }
                        item(key = "entregadas") { FilasDeOrdenes("Entregadas", otras.filter { it.entregada }, !vm.entregando, subir) }
                        item { Spacer(Modifier.height(12.dp)) }
                    }
                }
            }
        }
    }
    }

    if (escaneando) {
        HojaEscanearOrden(
            onLectura = { texto ->
                escaneando = false
                vm.buscarPorLectura(texto)
            },
            onCerrar = { escaneando = false },
        )
    }
}

/** La orden de quien está en la ventanilla: quién es, qué se lleva, la casilla de identificación y el botón, que depende de ella. */
@Composable
private fun TarjetaDeOrden(
    orden: PosOrden,
    revisada: Boolean,
    onRevisada: (Boolean) -> Unit,
    entregando: Boolean,
    error: String?,
    onEntregar: () -> Unit,
    onEnviar: () -> Unit,
) {
    val c = LocalV4.current
    val porEntregar = !orden.entregada && puedeEntregarse(orden)
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            Box(
                Modifier.size(56.dp).clip(CircleShape).background(V4Negro).border(1.5.dp, V4Oro.C300, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Text(inicialesDe(orden.comprador), color = V4Oro.C200, style = V4Letra.FigS.copy(fontSize = 20.sp), maxLines = 1, softWrap = false)
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(orden.comprador, color = c.tx, style = V4Letra.Section.copy(fontSize = 21.sp, lineHeight = 27.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (orden.total > 0) Text("Pagó ${dinero(orden.total)}", color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp), maxLines = 1)
                Folio(orden.folio, Modifier.fillMaxWidth(), color = c.tx2, peso = FontWeight.Normal)
            }
            if (porEntregar) {
                Spacer(Modifier.width(8.dp))
                Box(
                    Modifier.size(52.dp).clip(CircleShape).background(c.bg2).tocable("Reenviar boletos", onClick = onEnviar),
                    contentAlignment = Alignment.Center,
                ) { V4Icono(V4Gl.Export, c.tx, tam = 24.dp, descripcion = "Reenviar boletos") }
            }
        }
        V4Linea(Modifier.padding(vertical = 14.dp))
        LoQueSeEntrega(orden)
        Spacer(Modifier.height(12.dp))
        when {
            orden.entregada -> V4Insignia("Entregada · ${horaCorta(orden.entregadaEn)}".trimEnd(' ', '·'), V4Tono.Ok)
            // Entregar nada es un error silencioso (TQ-G5): sin boletos no hay botón, solo la razón y la salida.
            !porEntregar -> {
                V4Insignia("Sin boletos asignados", V4Tono.Atencion)
                Spacer(Modifier.height(8.dp))
                Text("No hay nada que entregar. Avisa a tu supervisor o a soporte.", color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp))
            }
            else -> {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 52.dp)
                        .toggleable(value = revisada, enabled = !entregando, role = Role.Checkbox, onValueChange = onRevisada),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val forma = RoundedCornerShape(8.dp)
                    Box(
                        Modifier
                            .size(30.dp)
                            .clip(forma)
                            .then(if (revisada) Modifier.background(c.ink) else Modifier.border(2.dp, c.tx2, forma)),
                        contentAlignment = Alignment.Center,
                    ) { if (revisada) V4Icono(V4Gl.Check, c.onInk, tam = 18.dp) }
                    Spacer(Modifier.width(12.dp))
                    Text("Revisé su identificación", color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp))
                }
                error?.let { Text(it, color = c.bad, style = V4Letra.Strong, modifier = Modifier.padding(vertical = 6.dp)) }
                Spacer(Modifier.height(8.dp))
                val n = orden.boletos.size
                BotonGrande(
                    if (n == 1) "Entregar 1 boleto" else "Entregar $n boletos",
                    onEntregar,
                    habilitado = revisada,
                    cargando = entregando && revisada,
                    alto = AlturaBotonPrincipal,
                )
            }
        }
        // T4: reenviar sus boletos (cliente que perdió el correo, o los quiere en su WhatsApp). También las ya entregadas.
        if (!porEntregar && orden.boletos.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            BotonContorno("Reenviar boletos", onEnviar, icono = Ph.Export, alto = 56.dp, relleno = true)
        }
    }
}

/** La función y sus lugares. Si todos son de la misma fila, los asientos van en cuadros para cotejarlos de un vistazo. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun LoQueSeEntrega(orden: PosOrden) {
    val c = LocalV4.current
    val juntos = asientosJuntos(orden.boletos.map { it.lugar })
    Row(verticalAlignment = Alignment.Top) {
        if (LocalDensity.current.fontScale < 1.3f) {
            V4IconoModulo("boletos", tam = 48.dp)
            Spacer(Modifier.width(12.dp))
        }
        Column(Modifier.weight(1f)) {
            Text(orden.funcion, color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 3, overflow = TextOverflow.Ellipsis)
            if (juntos != null) {
                Text(juntos.first, color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp))
            } else {
                lugaresDeEntrega(orden.boletos).forEach { Text(it.texto, color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp)) }
            }
        }
    }
    if (juntos != null) {
        val forma = RoundedCornerShape(14.dp)
        FlowRow(
            Modifier.fillMaxWidth().padding(top = 12.dp).clearAndSetSemantics { contentDescription = "Asientos ${juntos.second.joinToString(", ")}" },
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            juntos.second.forEach { asiento ->
                Box(
                    Modifier.defaultMinSize(minWidth = 48.dp, minHeight = 48.dp).clip(forma).background(V4Negro).border(1.dp, V4Oro.C300.copy(alpha = 0.5f), forma).padding(horizontal = 8.dp),
                    contentAlignment = Alignment.Center,
                ) { Text(asiento, color = V4Oro.C200, style = V4Letra.FigS.copy(fontSize = 18.sp), maxLines = 1) }
            }
        }
    }
}

/** Las que esperan (o las ya entregadas), una por renglón; tocar una la sube a la tarjeta grande. */
@Composable
private fun FilasDeOrdenes(titulo: String, ordenes: List<PosOrden>, activas: Boolean, onElegir: (PosOrden) -> Unit) {
    if (ordenes.isEmpty()) return
    val c = LocalV4.current
    Column(Modifier.padding(top = 8.dp)) {
        Text(titulo, color = c.tx, style = V4Letra.Section, modifier = Modifier.padding(start = 4.dp, bottom = 10.dp))
        V4Tarjeta(Modifier.fillMaxWidth()) {
            ordenes.forEachIndexed { i, orden ->
                if (i > 0) V4Linea(Modifier.padding(start = 76.dp))
                val n = orden.boletos.size
                Row(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 72.dp)
                        .clickable(enabled = activas, role = Role.Button) { onElegir(orden) }
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    V4Avatar(inicialesDe(orden.comprador), tam = 46.dp)
                    Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f)) {
                        Text(orden.comprador, color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text("${if (n == 1) "1 boleto" else "$n boletos"}, ${orden.funcion}", color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    }
                    Spacer(Modifier.width(8.dp))
                    V4Icono(V4Gl.CaretRight, c.tx2, tam = 18.dp)
                }
            }
        }
    }
}

private val LUGAR_CON_ASIENTO = Regex("^(.+)-([^-\\s]+)-([^-\\s]+)$")

/**
 * Los asientos cuando todos son de la misma fila: «Luneta, fila E» y 27, 28. Null si hay entrada general, filas mezcladas, un lugar
 * que no trae sus tres partes o más de 8 boletos: entonces van en renglones.
 */
internal fun asientosJuntos(lugares: List<String>): Pair<String, List<String>>? {
    if (lugares.isEmpty() || lugares.size > 8) return null
    val partes = lugares.map { LUGAR_CON_ASIENTO.matchEntire(it.trim())?.destructured?.toList() ?: return null }
    if (partes.any { (zona, fila, _) -> esFilaGeneral(zona, fila) }) return null
    val (zona, fila) = partes.first()
    if (partes.any { it[0] != zona || it[1] != fila }) return null
    return "${zona.trim()}, fila $fila" to partes.map { it[2] }
}
