package mx.boletera.mobile.ui.recintos

import mx.boletera.mobile.ui.v4.v4FondoDeModulo
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.BloqueoButaca
import mx.boletera.mobile.data.CategoriaBloqueo
import mx.boletera.mobile.data.EventoDelRecinto
import mx.boletera.mobile.data.ReglasBloqueo
import mx.boletera.mobile.data.fechaDeEventoDelRecinto
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4CampoForm
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4HojaModal
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Segmentado
import mx.boletera.mobile.ui.v4.v4Desplazable

private enum class HojaBloqueo { Bloquear, Liberar }

/**
 * Apartar butacas de un evento (cortesías, producción, incidencias, fallas técnicas) y devolverlas a la venta.
 * Los bloqueos son POR EVENTO y usan las butacas del mapa guardado: por eso exige tener el mapa al día.
 */
@Composable
internal fun BloquearButacas(vm: EditorVM, onAtras: () -> Unit, onSesionVencida: () -> Unit) {
    val c = LocalV4.current
    val hayCambios = vm.historial.sinGuardar || vm.propuesta != null

    Column(Modifier.fillMaxSize().v4FondoDeModulo(c.bg)) {
        if (hayCambios) {
            BarraRec("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
            VacioRec(
                Ph.Lock, "Primero deja el mapa al día",
                if (vm.propuesta != null) "Hay una propuesta sin aplicar. Los bloqueos usan los lugares del mapa guardado."
                else "Hay cambios sin guardar. Los bloqueos usan los lugares del mapa guardado.",
            ) {
                if (vm.propuesta != null) BotonRec("Descartar la propuesta", vm::descartarPropuesta, anchoCompleto = false)
                else BotonRec("Guardar borrador", { vm.guardar() }, habilitado = !vm.guardando, anchoCompleto = false)
                vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
            }
            return@Column
        }
        when (val e = vm.eventos) {
            is Carga.Cargando -> {
                BarraRec("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
                CargandoRec("Buscando los eventos de este recinto…", modifier = Modifier.padding(top = 32.dp))
            }
            is Carga.Fallo -> {
                BarraRec("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
                ErrorRec(e.falla, alReintentar = vm::abrirBloqueos, alSalirDeSesion = onSesionVencida)
            }
            is Carga.Listo -> {
                val elegido = vm.eventoElegido
                when {
                    e.dato.isEmpty() -> {
                        BarraRec("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
                        VacioRec(
                            Ph.Clock, "Sin eventos vigentes",
                            "Los bloqueos se hacen por evento. Cuando este recinto tenga un evento a la venta podrás apartar lugares aquí.",
                        )
                    }
                    elegido == null -> ElegirEvento(e.dato, vm, onAtras)
                    else -> PantallaBloqueo(vm, elegido, e.dato.size > 1, onAtras)
                }
            }
        }
    }
}

@Composable
private fun ColumnScope.ElegirEvento(eventos: List<EventoDelRecinto>, vm: EditorVM, onAtras: () -> Unit) {
    val c = LocalV4.current
    BarraRec("¿De qué evento?", subtitulo = vm.nombre, onAtras = onAtras)
    Column(
        Modifier.weight(1f).fillMaxWidth().v4Desplazable().padding(horizontal = V4Dim.Pad).padding(bottom = 24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Text("Los lugares se bloquean para un solo evento; los demás no se tocan.", style = V4Letra.Body, color = c.tx2)
        eventos.forEach { ev -> OpcionTarjeta(ev.titulo, fechaDeEventoDelRecinto(ev.empieza, ev.zona), elegida = false) { vm.elegirEvento(ev) } }
    }
}

@Composable
private fun PantallaBloqueo(vm: EditorVM, evento: EventoDelRecinto, puedeCambiar: Boolean, onAtras: () -> Unit) {
    var modo by rememberSaveable { mutableStateOf(0) }
    var hoja by remember { mutableStateOf<HojaBloqueo?>(null) }
    val aLiberar = remember(evento.id) { mutableStateListOf<String>() }
    val bloqueados = remember(vm.bloqueos) { vm.idsBloqueados }
    val ocupado = vm.ocupado != null

    DisposicionMapa(
        barra = {
            BarraRec(
                "Bloquear lugares", subtitulo = evento.titulo, onAtras = onAtras,
                acciones = { if (puedeCambiar) BotonRedondoRec(Ph.Table, "Cambiar de evento", { vm.cambiarEvento() }, habilitado = !ocupado) },
            )
        },
        lienzo = { m ->
            Box(m) {
                vm.vista?.let { vista ->
                    LienzoRecinto(
                        vista = vista, modifier = Modifier.fillMaxSize(), reencuadre = vm.reencuadre, reservaDerecha = 72.dp,
                        modoButacas = true, butacasMarcadas = vm.marcadas.toSet(), butacasBloqueadas = bloqueados,
                        onButaca = { _, id, _ ->
                            when {
                                modo != 0 -> Unit
                                id in bloqueados -> { vm.aviso = "Ese lugar ya está bloqueado. Para devolverlo ve a «Bloqueados»." }
                                else -> vm.alternarButaca(id)
                            }
                        },
                        onAcercarParaElegir = { vm.aviso = "Acerca el mapa para elegir lugares uno por uno." },
                    )
                }
                vm.aviso?.let { EtiquetaFlotante(it, Modifier.align(Alignment.TopCenter).padding(top = 12.dp, start = 12.dp, end = 72.dp), aviso = true) }
            }
        },
        panel = {
            PanelDeAbajo {
                V4Segmentado(
                    opciones = listOf("Bloquear", "Bloqueados (${vm.bloqueos.size})"), indice = modo, onElegir = { modo = it },
                    modifier = Modifier.fillMaxWidth(),
                )
                vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
                vm.pensando?.let { PensandoRec(it.texto, it.desdeMs) }
                if (modo == 0) PanelBloquear(vm, ocupado) { hoja = HojaBloqueo.Bloquear }
                else PanelBloqueados(vm, aLiberar, ocupado) { hoja = HojaBloqueo.Liberar }
            }
        },
    )

    when (hoja) {
        HojaBloqueo.Bloquear -> HojaMotivo(
            titulo = "Bloquear ${lugaresTexto(vm.marcadas.size)}",
            detalle = "Dejan de estar a la venta para «${evento.titulo}» hasta que los devuelvas.",
            accion = "Bloquear ${lugaresTexto(vm.marcadas.size)}", conEtiqueta = true, ocupado = ocupado,
            onConfirmar = { motivo, cat, etiqueta -> vm.bloquear(motivo, cat, etiqueta) { ok -> if (ok) hoja = null } },
            onCerrar = { if (!ocupado) hoja = null },
        )
        HojaBloqueo.Liberar -> HojaMotivo(
            titulo = "Devolver ${lugaresTexto(aLiberar.size)} a la venta",
            detalle = "Vuelven a estar disponibles para «${evento.titulo}».",
            accion = "Devolver a la venta", conEtiqueta = false, ocupado = ocupado,
            onConfirmar = { motivo, cat, _ ->
                val elegidos = vm.bloqueos.filter { it.id in aLiberar }
                vm.liberar(elegidos, motivo, cat) { ok -> if (ok) { aLiberar.clear(); hoja = null } }
            },
            onCerrar = { if (!ocupado) hoja = null },
        )
        null -> Unit
    }
}

@Composable
private fun PanelBloquear(vm: EditorVM, ocupado: Boolean, onBloquear: () -> Unit) {
    val c = LocalV4.current
    val n = vm.marcadas.size
    if (n == 0) {
        Text("Toca en el mapa los lugares que quieres apartar. Acerca el mapa para verlos uno por uno.", style = V4Letra.Body, color = c.tx2)
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Bottom) {
            Text(lugaresTexto(n), style = V4Letra.FigS, color = c.tx)
            Text(if (n == 1) "elegido" else "elegidos", style = V4Letra.Body, color = c.tx2)
        }
    }
    BotonRec("Bloquear lugares", onBloquear, icono = Ph.Prohibit, habilitado = n > 0 && !ocupado)
    if (n > 0) BotonRec("Quitar la selección", { vm.marcadas.clear() }, estilo = V4EstiloBoton.Texto, habilitado = !ocupado)
}

@Composable
private fun PanelBloqueados(vm: EditorVM, aLiberar: MutableList<String>, ocupado: Boolean, onLiberar: () -> Unit) {
    val c = LocalV4.current
    val todos = vm.bloqueos
    if (todos.isEmpty()) {
        Text("Este evento no tiene lugares bloqueados.", style = V4Letra.Body, color = c.tx2)
        return
    }
    Text("Elige los que quieres devolver a la venta.", style = V4Letra.Body, color = c.tx2)
    todos.take(60).forEach { b -> FilaBloqueo(b, b.id in aLiberar) { if (!aLiberar.remove(b.id)) aLiberar.add(b.id) } }
    if (todos.size > 60) Text("y ${todos.size - 60} más. Elige todos para devolverlos juntos.", style = V4Letra.Label, color = c.tx2)
    BotonRec(
        if (aLiberar.size == todos.size) "Quitar todos" else "Elegir todos (${todos.size})",
        { if (aLiberar.size == todos.size) aLiberar.clear() else { aLiberar.clear(); aLiberar.addAll(todos.map { it.id }) } },
        estilo = V4EstiloBoton.Secundario, habilitado = !ocupado,
    )
    BotonRec("Devolver a la venta", onLiberar, habilitado = aLiberar.isNotEmpty() && !ocupado)
}

@Composable
private fun FilaBloqueo(b: BloqueoButaca, elegido: Boolean, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RMd)
    val categoria = CategoriaBloqueo.entries.firstOrNull { it.clave == b.categoria }?.etiqueta ?: b.categoria
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clip(forma)
            .background(c.card2)
            .border(1.dp, c.line2, forma)
            .elegidoRec(elegido, c.oscuro, forma)
            .clickable(role = Role.Checkbox, onClick = onClick)
            .semantics { selected = elegido }
            .padding(horizontal = 14.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(listOfNotNull(b.etiqueta.ifBlank { null }, categoria).joinToString(" · "), style = V4Letra.Strong, color = c.tx)
            if (b.motivo.isNotBlank()) Text(b.motivo, style = V4Letra.Label, color = c.tx2, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        if (elegido) V4Icono(V4Gl.CheckCircleFill, if (c.oscuro) V4Oro.C300 else V4Oro.C600, tam = 24.dp, descripcion = "Elegido")
    }
}

/** La hoja que pide categoría y motivo (mínimo 8 letras, igual que el servidor) antes de bloquear o devolver (maqueta 134). */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun HojaMotivo(
    titulo: String,
    detalle: String,
    accion: String,
    conEtiqueta: Boolean,
    ocupado: Boolean,
    onConfirmar: (motivo: String, categoria: CategoriaBloqueo, etiqueta: String) -> Unit,
    onCerrar: () -> Unit,
) {
    val c = LocalV4.current
    var categoria by rememberSaveable { mutableStateOf(CategoriaBloqueo.CORTESIA.clave) }
    var motivo by rememberSaveable { mutableStateOf("") }
    var etiqueta by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    V4HojaModal(onCerrar = onCerrar) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(top = 4.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(titulo, style = V4Letra.Section, color = c.tx)
                Text(detalle, style = V4Letra.Body, color = c.tx2)
            }
            Text("Categoría", style = V4Letra.LabelStrong, color = c.tx2)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                CategoriaBloqueo.entries.forEach { cat -> ChipOpcion(cat.etiqueta, cat.clave == categoria, { categoria = cat.clave }) }
            }
            CampoLargo(
                valor = motivo, onCambio = { motivo = it.take(300); error = null }, etiqueta = "Motivo (queda en el registro)",
                minAlto = 96.dp, error = error,
            )
            if (conEtiqueta) {
                V4CampoForm(
                    etiqueta, { etiqueta = it.take(60) }, "Nota corta (opcional)",
                    teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                )
            }
            BotonRec(accion, {
                if (!ReglasBloqueo.motivoValido(motivo)) error = "Escribe un motivo de al menos ${ReglasBloqueo.MOTIVO_MINIMO} letras."
                else onConfirmar(motivo.trim(), CategoriaBloqueo.entries.first { it.clave == categoria }, etiqueta)
            }, habilitado = !ocupado)
        }
    }
}
