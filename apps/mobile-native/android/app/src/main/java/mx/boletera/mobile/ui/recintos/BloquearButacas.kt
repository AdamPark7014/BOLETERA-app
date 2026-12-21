package mx.boletera.mobile.ui.recintos

import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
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
import androidx.compose.ui.unit.dp
import androidx.compose.foundation.text.KeyboardOptions
import mx.boletera.mobile.data.BloqueoButaca
import mx.boletera.mobile.data.CategoriaBloqueo
import mx.boletera.mobile.data.EventoDelRecinto
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ReglasBloqueo
import mx.boletera.mobile.data.fechaDeVersion
import mx.boletera.mobile.ui.LocalBt
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.HojaBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.Tipo
import mx.boletera.mobile.ui.comun.seminegrita
import mx.boletera.mobile.ui.comun.tnum
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4BarraAdmin

private fun lugares(n: Int): String = if (n == 1) "1 lugar" else "${FormatoEquipo.entero(n)} lugares"

private enum class HojaBloqueo { Bloquear, Liberar }

/**
 * Apartar butacas de un evento (cortesías, producción, incidencias, fallas técnicas) y devolverlas a la venta.
 * Los bloqueos son POR EVENTO y usan las butacas del mapa guardado: por eso exige tener el mapa al día.
 */
@Composable
internal fun BloquearButacas(vm: EditorVM, onAtras: () -> Unit, onSesionVencida: () -> Unit) {
    val piel = LocalPiel.current
    val hayCambios = vm.historial.sinGuardar || vm.propuesta != null

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        if (hayCambios) {
            V4BarraAdmin("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
            VacioRec(
                Ph.Lock, "Primero deja el mapa al día",
                if (vm.propuesta != null) "Hay una propuesta sin aplicar. Los bloqueos usan los lugares del mapa guardado."
                else "Hay cambios sin guardar. Los bloqueos usan los lugares del mapa guardado.",
            ) {
                if (vm.propuesta != null) BotonBT("Descartar la propuesta", vm::descartarPropuesta, anchoCompleto = false)
                else BotonBT("Guardar borrador", { vm.guardar() }, cargando = vm.guardando, anchoCompleto = false)
                vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
            }
            return@Column
        }
        when (val e = vm.eventos) {
            is Carga.Cargando -> {
                V4BarraAdmin("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
                CargandoRec("Buscando los eventos de este recinto…", modifier = Modifier.padding(top = Esp.XL))
            }
            is Carga.Fallo -> {
                V4BarraAdmin("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
                ErrorRec(e.falla, alReintentar = vm::abrirBloqueos, alSalirDeSesion = onSesionVencida)
            }
            is Carga.Listo -> {
                val elegido = vm.eventoElegido
                when {
                    e.dato.isEmpty() -> {
                        V4BarraAdmin("Bloquear lugares", subtitulo = vm.nombre, onAtras = onAtras)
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
    val piel = LocalPiel.current
    V4BarraAdmin("¿De qué evento?", subtitulo = vm.nombre, onAtras = onAtras)
    Column(
        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad),
        verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp),
    ) {
        Text("Los lugares se bloquean para un solo evento; los demás no se tocan.", style = Tipo.Cuerpo, color = piel.tintaSuave)
        eventos.forEach { ev -> OpcionTarjeta(ev.titulo, fechaDeVersion(ev.empieza), elegida = false) { vm.elegirEvento(ev) } }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PantallaBloqueo(vm: EditorVM, evento: EventoDelRecinto, puedeCambiar: Boolean, onAtras: () -> Unit) {
    var modo by rememberSaveable { mutableStateOf(0) }
    var hoja by remember { mutableStateOf<HojaBloqueo?>(null) }
    val aLiberar = remember(evento.id) { mutableStateListOf<String>() }
    val bloqueados = remember(vm.bloqueos) { vm.idsBloqueados }
    val ocupado = vm.ocupado != null

    DisposicionMapa(
        barra = {
            V4BarraAdmin(
                "Bloquear lugares", subtitulo = evento.titulo, onAtras = onAtras,
                acciones = { if (puedeCambiar) BotonIcono(Ph.Table, "Cambiar de evento", habilitado = !ocupado) { vm.cambiarEvento() } },
            )
        },
        lienzo = { m ->
            Box(m) {
                vm.vista?.let { vista ->
                    LienzoRecinto(
                        vista = vista, modifier = Modifier.fillMaxSize(), reencuadre = vm.reencuadre,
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
                vm.aviso?.let { EtiquetaFlotante(it, Modifier.align(Alignment.TopCenter).padding(top = Esp.S, start = Esp.M, end = Esp.M), aviso = true) }
            }
        },
        panel = {
            Column(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(bottom = Esp.M), verticalArrangement = Arrangement.spacedBy(Esp.S + 4.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    ChipOpcion("Bloquear", modo == 0, { modo = 0 }, Modifier.weight(1f))
                    ChipOpcion("Bloqueados (${vm.bloqueos.size})", modo == 1, { modo = 1 }, Modifier.weight(1f))
                }
                vm.falla?.let { AvisoLinea(it.mensaje, peligro = true) }
                vm.pensando?.let { PensandoRec(it.texto, it.desdeMs) }
                if (modo == 0) PanelBloquear(vm, ocupado) { hoja = HojaBloqueo.Bloquear }
                else PanelBloqueados(vm, aLiberar, ocupado) { hoja = HojaBloqueo.Liberar }
            }
        },
    )

    when (hoja) {
        HojaBloqueo.Bloquear -> HojaMotivo(
            titulo = "Bloquear ${lugares(vm.marcadas.size)}",
            detalle = "Dejan de estar a la venta para «${evento.titulo}» hasta que los devuelvas.",
            accion = "Bloquear ${lugares(vm.marcadas.size)}", conEtiqueta = true, ocupado = ocupado,
            onConfirmar = { motivo, cat, etiqueta -> vm.bloquear(motivo, cat, etiqueta) { ok -> if (ok) hoja = null } },
            onCerrar = { if (!ocupado) hoja = null },
        )
        HojaBloqueo.Liberar -> HojaMotivo(
            titulo = "Devolver ${lugares(aLiberar.size)} a la venta",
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
    val piel = LocalPiel.current
    val n = vm.marcadas.size
    Text(
        if (n == 0) "Toca en el mapa los lugares que quieres apartar. Acerca el mapa para verlos uno por uno."
        else "${lugares(n)} ${if (n == 1) "elegido" else "elegidos"}",
        style = if (n == 0) Tipo.Cuerpo else Tipo.Cuerpo.seminegrita().tnum(), color = if (n == 0) piel.tintaSuave else piel.tinta,
    )
    BotonBT("Bloquear lugares", onBloquear, icono = Ph.Prohibit, habilitado = n > 0 && !ocupado)
    if (n > 0) BotonBT("Quitar la selección", { vm.marcadas.clear() }, estilo = EstiloBoton.Texto, habilitado = !ocupado)
}

@Composable
private fun PanelBloqueados(vm: EditorVM, aLiberar: MutableList<String>, ocupado: Boolean, onLiberar: () -> Unit) {
    val piel = LocalPiel.current
    val todos = vm.bloqueos
    if (todos.isEmpty()) {
        Text("Este evento no tiene lugares bloqueados.", style = Tipo.Cuerpo, color = piel.tintaSuave)
        return
    }
    Text("Elige los que quieres devolver a la venta.", style = Tipo.Cuerpo, color = piel.tintaSuave)
    todos.take(60).forEach { b -> FilaBloqueo(b, b.id in aLiberar) { if (!aLiberar.remove(b.id)) aLiberar.add(b.id) } }
    if (todos.size > 60) Text("y ${todos.size - 60} más. Elige todos para devolverlos juntos.", style = Tipo.Secundario, color = piel.tintaSuave)
    Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
        BotonBT(
            if (aLiberar.size == todos.size) "Quitar todos" else "Elegir todos (${todos.size})",
            { if (aLiberar.size == todos.size) aLiberar.clear() else { aLiberar.clear(); aLiberar.addAll(todos.map { it.id }) } },
            modifier = Modifier.weight(1f), estilo = EstiloBoton.Secundario, habilitado = !ocupado,
        )
    }
    BotonBT("Devolver a la venta", onLiberar, habilitado = aLiberar.isNotEmpty() && !ocupado)
}

@Composable
private fun FilaBloqueo(b: BloqueoButaca, elegido: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val bt = LocalBt.current
    val forma = RoundedCornerShape(Radio.Campo)
    val categoria = CategoriaBloqueo.entries.firstOrNull { it.clave == b.categoria }?.etiqueta ?: b.categoria
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .clip(forma)
            .background(if (elegido) bt.goldWash else bt.surface3)
            .border(BorderStroke(if (elegido) 2.dp else 0.dp, if (elegido) piel.acento else androidx.compose.ui.graphics.Color.Transparent), forma)
            .clickable(role = Role.Checkbox, onClick = onClick)
            .semantics { selected = elegido }
            .padding(horizontal = Esp.M, vertical = Esp.S),
        horizontalArrangement = Arrangement.spacedBy(Esp.M),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(listOfNotNull(b.etiqueta.ifBlank { null }, categoria).joinToString(" · "), style = Tipo.Cuerpo.seminegrita(), color = piel.tinta)
            if (b.motivo.isNotBlank()) Text(b.motivo, style = Tipo.Secundario, color = piel.tintaSuave, maxLines = 2)
        }
        if (elegido) Icon(Ph.CheckCircleFill, "Elegido", tint = piel.acento, modifier = Modifier.size(24.dp))
    }
}

/** La hoja que pide categoría y motivo (mínimo 8 letras, igual que el servidor) antes de bloquear o devolver. */
@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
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
    val piel = LocalPiel.current
    val estado = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var categoria by rememberSaveable { mutableStateOf(CategoriaBloqueo.CORTESIA.clave) }
    var motivo by rememberSaveable { mutableStateOf("") }
    var etiqueta by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    HojaBT(onCerrar = onCerrar, estado = estado) {
        Column(
            Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(bottom = Esp.M),
            verticalArrangement = Arrangement.spacedBy(Esp.M),
        ) {
            Text(titulo, style = Tipo.Subtitulo, color = piel.tinta)
            Text(detalle, style = Tipo.Cuerpo, color = piel.tintaSuave)
            Text("Categoría", style = Tipo.Secundario, color = piel.tintaSuave)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(Esp.S), verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                CategoriaBloqueo.entries.forEach { c -> ChipOpcion(c.etiqueta, c.clave == categoria, { categoria = c.clave }) }
            }
            CampoLargo(
                valor = motivo, onCambio = { motivo = it.take(300); error = null }, etiqueta = "Motivo (queda en el registro)",
                minAlto = 96.dp, error = error,
            )
            if (conEtiqueta) {
                CampoBT(
                    etiqueta, { etiqueta = it.take(60) }, "Nota corta (opcional)",
                    teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done),
                )
            }
            BotonBT(accion, {
                if (!ReglasBloqueo.motivoValido(motivo)) error = "Escribe un motivo de al menos ${ReglasBloqueo.MOTIVO_MINIMO} letras."
                else onConfirmar(motivo.trim(), CategoriaBloqueo.entries.first { it.clave == categoria }, etiqueta)
            }, cargando = ocupado)
        }
    }
}
