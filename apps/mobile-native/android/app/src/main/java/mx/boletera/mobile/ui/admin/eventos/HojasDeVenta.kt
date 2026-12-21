package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.clickable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.ArtistaDeCatalogo
import mx.boletera.mobile.data.ArtistaDelEvento
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.FaseDeVenta
import mx.boletera.mobile.data.FaseParaGuardar
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MAXIMO_DE_ARTISTAS
import mx.boletera.mobile.data.TIPOS_DE_FASE
import mx.boletera.mobile.data.TipoDeComprador
import mx.boletera.mobile.data.TipoParaGuardar
import mx.boletera.mobile.data.conArtista
import mx.boletera.mobile.data.cuerpoDeFase
import mx.boletera.mobile.data.etiquetaDeEstadoDeFase
import mx.boletera.mobile.data.etiquetaDePapel
import mx.boletera.mobile.data.etiquetaDeTipoDeFase
import mx.boletera.mobile.data.faltasDeFase
import mx.boletera.mobile.data.faltasDeTipo
import mx.boletera.mobile.data.faseParaEditar
import mx.boletera.mobile.data.moverArtista
import mx.boletera.mobile.data.tipoParaEditar
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.Alto
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio

/** Fases de venta, artistas y tipos de comprador: lo que se ajusta de un evento mientras se vende. */

// ───────────────────────── Fases de venta ─────────────────────────

@Composable
internal fun HojaFasesDeVenta(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val fases = rememberCarga("fases-${ev.id}", 0L, alSinSesion) { api.fases(ev.id) }
    // null = ninguna abierta; una fase vacía de id = fase nueva.
    var editando by remember { mutableStateOf<FaseDeVenta?>(null) }
    HojaDeGestion(titulo = "Fases de venta", subtitulo = "Preventa, socios, venta general y puerta", onCerrar = onCerrar, conCambios = editando != null) {
        CargaVista(
            carga = fases,
            alReintentar = { alcance.launch { fases.cargar() } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(96.dp)) },
        ) { datos ->
            val ventana = datos.ventana
            if (ventana != null && !ventana.permitida) AvisoAmbar(ventana.mensaje)
            if (datos.fases.isEmpty()) {
                Texto("Sin fases: todo el evento se vende con las mismas reglas.", color = piel.tintaSuave)
            } else {
                V4GrupoAdmin(
                    filas = datos.fases.map { f ->
                        val cuando = listOf(f.abreIso, f.cierraIso).mapNotNull { FechaLocal.deIsoUtc(it, ev.zonaHoraria) }.joinToString(" → ") { FechaLocal.etiquetaDelDia(it) + " " + FechaLocal.etiquetaDeLaHora(it) }
                        DatosFila(
                            titulo = f.nombre.ifBlank { etiquetaDeTipoDeFase(f.tipo) },
                            icono = Ph.Timer,
                            subtitulo = "${etiquetaDeTipoDeFase(f.tipo)} · ${etiquetaDeEstadoDeFase(f.estado)}" + if (cuando.isNotBlank()) "\n$cuando" else "",
                            valor = f.descuento?.takeIf { it > 0 }?.let { "−${FormatoEquipo.entero(it.toInt())} %" },
                            onClick = { editando = f },
                        )
                    },
                )
            }
            BotonBT(
                "Agregar fase",
                { editando = FaseDeVenta("", "", "PRESALE", "", "", "", "SCHEDULED", null, null, "") },
                estilo = EstiloBoton.Secundario,
                icono = Ph.Plus,
            )
        }
    }
    editando?.let { f ->
        HojaDeUnaFase(
            api = api,
            ev = ev,
            fase = f,
            alSinSesion = alSinSesion,
            alGuardado = { editando = null; alcance.launch { fases.cargar() }; alCambiar() },
            onCerrar = { editando = null },
        )
    }
}

@Composable
private fun HojaDeUnaFase(
    api: AdminEventosApi,
    ev: EventoEditable,
    fase: FaseDeVenta,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, fase.id)
    val esNueva = fase.id.isBlank()
    var f by remember {
        mutableStateOf(
            if (esNueva) {
                val ahora = FechaLocal.ahoraEn(System.currentTimeMillis(), ev.zonaHoraria)
                FaseParaGuardar("", "PRESALE", "", ahora, FechaLocal.sumarDias(ahora, 2).orEmpty(), "", "", "")
            } else {
                faseParaEditar(fase, ev.zonaHoraria)
            },
        )
    }
    var intento by remember { mutableStateOf(false) }
    var quitar by remember { mutableStateOf(false) }
    val faltas = faltasDeFase(f, ev.inicioLocal)
    fun error(k: String) = if (intento) faltas[k] else null
    HojaDeEdicion(
        titulo = if (esNueva) "Fase nueva" else fase.nombre.ifBlank { "Fase" },
        subtitulo = "Hora de ${ev.recintoNombre.ifBlank { "el recinto" }}",
        accion = accion,
        onCerrar = onCerrar,
        textoGuardar = if (esNueva) "Crear fase" else "Guardar cambios",
        alGuardar = {
            intento = true
            if (faltas.isEmpty()) {
                val cuerpo = cuerpoDeFase(f, ev.zonaHoraria)
                alcance.launch {
                    val bien = accion.correr { if (esNueva) api.crearFase(ev.id, cuerpo) else api.cambiarFase(ev.id, fase.id, cuerpo) }
                    if (bien) alGuardado()
                }
            }
        },
    ) {
        Texto("Tipo", tam = 14.sp, color = piel.tintaSuave)
        FilaDeChips(envolver = true) {
            TIPOS_DE_FASE.forEach { (clave, etiqueta) -> ChipFiltro(etiqueta, activo = f.tipo == clave, onClick = { f = f.copy(tipo = clave) }) }
        }
        CampoBT(f.nombre, { f = f.copy(nombre = it) }, "Nombre (Preventa Banamex, Socios…)", error = error("nombre"), relleno = false)
        CampoDeFecha("Abre", f.abre, { f = f.copy(abre = it) }, error = error("abre"), zonaHoraria = ev.zonaHoraria)
        CampoDeFecha("Cierra", f.cierra, { f = f.copy(cierra = it) }, error = error("cierra"), zonaHoraria = ev.zonaHoraria)
        CampoBT(f.codigo, { f = f.copy(codigo = it.uppercase().take(40)) }, "Código de acceso (opcional)", ayuda = "Si lo pones, solo quien lo tenga puede comprar en esta fase.", relleno = false)
        CampoBT(
            f.descuentoPct, { f = f.copy(descuentoPct = it) }, "Descuento % (opcional)",
            error = error("descuento"),
            teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Next),
            relleno = false,
        )
        CampoBT(
            f.maximoPorOrden, { f = f.copy(maximoPorOrden = it.filter { c -> c.isDigit() }.take(3)) }, "Máximo de boletos por compra (opcional)",
            error = error("maximo"),
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
            relleno = false,
        )
        if (!esNueva) {
            BotonBT("Quitar esta fase", { quitar = true }, estilo = EstiloBoton.Secundario, peligro = true, icono = Ph.Trash)
        }
    }
    if (quitar) {
        ConfirmacionBT(
            titulo = "¿Quitar la fase «${fase.nombre}»?",
            mensaje = "Las compras que ya se hicieron no cambian. Desde ahora esa fase deja de existir.",
            textoAccion = "Quitar fase",
            onConfirmar = {
                quitar = false
                alcance.launch { if (accion.correr { api.quitarFase(ev.id, fase.id) }) alGuardado() }
            },
            onCancelar = { quitar = false },
            peligro = true,
        )
    }
}

// ───────────────────────── Artistas ─────────────────────────

@Composable
internal fun HojaArtistasDelEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val actuales = rememberCarga("artistas-${ev.id}", 0L, alSinSesion) { api.artistasDelEvento(ev.id) }
    val catalogo = rememberCarga("catalogo-artistas", 0L, alSinSesion) { api.catalogoDeArtistas() }
    var lista by remember { mutableStateOf<List<ArtistaDelEvento>?>(null) }
    var busqueda by remember { mutableStateOf("") }
    val estado = actuales.estado
    LaunchedEffect(estado) { if (lista == null && estado is EstadoCarga.Listo) lista = estado.dato }

    HojaDeEdicion(
        titulo = "Artistas",
        subtitulo = "El primero es el estelar; el orden es el del cartel",
        accion = accion,
        onCerrar = onCerrar,
        alGuardar = {
            val actual = lista
            if (actual != null) alcance.launch { if (accion.correr { api.fijarArtistas(ev.id, actual) }) alGuardado() }
        },
    ) {
        val actual = lista
        when {
            estado is EstadoCarga.Fallo -> AvisoAmbar(estado.error.mensaje)
            actual == null -> Esqueleto(Modifier.fillMaxWidth().height(96.dp))
            else -> {
                if (actual.isEmpty()) Texto("Todavía no hay artistas en este evento.", color = piel.tintaSuave)
                actual.forEachIndexed { i, a ->
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            Modifier.weight(1f).clickable(role = Role.Button) {
                                lista = actual.toMutableList().also { it[i] = a.copy(papel = if (a.papel == "HEADLINER") "SUPPORT" else "HEADLINER") }
                            },
                        ) {
                            Column(Modifier.padding(vertical = Esp.S)) {
                                Texto(a.nombre, peso = FontWeight.SemiBold, maxLineas = 2)
                                Texto("${etiquetaDePapel(a.papel)} · toca para cambiar", tam = 14.sp, color = piel.tintaSuave)
                            }
                        }
                        BotonDeFlecha(Ph.CaretUp, "Subir a ${a.nombre}", habilitado = i > 0) { lista = moverArtista(actual, i, -1) }
                        BotonDeFlecha(Ph.CaretDown, "Bajar a ${a.nombre}", habilitado = i < actual.lastIndex) { lista = moverArtista(actual, i, 1) }
                        BotonDeFlecha(Ph.X, "Quitar a ${a.nombre}", habilitado = true) { lista = actual.toMutableList().also { it.removeAt(i) } }
                    }
                }
                if (actual.size >= MAXIMO_DE_ARTISTAS) {
                    AvisoAmbar("Ya son $MAXIMO_DE_ARTISTAS artistas: ese es el máximo.")
                } else {
                    CampoBT(busqueda, { busqueda = it }, "Buscar artista para agregar", relleno = false, iconoInicial = Ph.MagnifyingGlass)
                    val disponibles = (catalogo.estado as? EstadoCarga.Listo)?.dato.orEmpty()
                        .filter { c -> actual.none { it.artistaId == c.id } }
                        .filter { busqueda.isBlank() || it.nombre.contains(busqueda.trim(), ignoreCase = true) }
                        .take(6)
                    if (catalogo.estado is EstadoCarga.Fallo) AvisoAmbar("No pude cargar el catálogo de artistas.")
                    if (disponibles.isNotEmpty()) {
                        V4GrupoAdmin(
                            filas = disponibles.map { c: ArtistaDeCatalogo ->
                                DatosFila(c.nombre, Ph.MusicNote, c.genero.ifBlank { null }, chevron = false, onClick = { lista = conArtista(actual, c); busqueda = "" })
                            },
                        )
                    } else if (busqueda.isNotBlank() && catalogo.estado is EstadoCarga.Listo) {
                        Texto("Ese artista no está en el catálogo. Los artistas nuevos se dan de alta en el panel web.", tam = 14.sp, color = piel.tintaSuave)
                    }
                }
            }
        }
    }
}

@Composable
private fun BotonDeFlecha(icono: ImageVector, descripcion: String, habilitado: Boolean, alToque: () -> Unit) {
    val piel = LocalPiel.current
    Box(
        Modifier
            .size(Alto.Toque)
            .clickable(enabled = habilitado, role = Role.Button, onClick = alToque)
            .semantics { contentDescription = descripcion },
        contentAlignment = Alignment.Center,
    ) {
        Icon(
            icono,
            contentDescription = null,
            tint = if (habilitado) piel.tinta else piel.tintaSuave.copy(alpha = 0.35f),
            modifier = Modifier.size(22.dp),
        )
    }
}

// ───────────────────────── Tipos de comprador ─────────────────────────

@Composable
internal fun HojaTiposDeComprador(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val tipos = rememberCarga("tipos-${ev.id}", 0L, alSinSesion) { api.tiposDeComprador(ev.id) }
    var editando by remember { mutableStateOf<TipoDeComprador?>(null) }
    HojaDeGestion(titulo = "Tipos de comprador", subtitulo = "Niño, INAPAM, estudiante…", onCerrar = onCerrar, conCambios = editando != null) {
        CargaVista(
            carga = tipos,
            alReintentar = { alcance.launch { tipos.cargar() } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(96.dp)) },
        ) { lista ->
            if (lista.isEmpty()) {
                Texto("Sin tipos: todos pagan el precio de la zona. Un tipo da un descuento a quien lo elige y lo muestra en la puerta.", color = piel.tintaSuave)
            } else {
                V4GrupoAdmin(
                    filas = lista.map { t ->
                        DatosFila(
                            titulo = t.nombre,
                            icono = Ph.IdentificationCard,
                            subtitulo = (if (t.activo) "Activo" else "En pausa") + " · ${FormatoEquipo.entero(t.vendidos)} vendidos",
                            valor = "−${t.descuento} %",
                            onClick = { editando = t },
                        )
                    },
                )
            }
            BotonBT(
                "Agregar tipo",
                { editando = TipoDeComprador("", "", 10, emptyList(), null, false, "", true, 0, false) },
                estilo = EstiloBoton.Secundario,
                icono = Ph.Plus,
            )
        }
    }
    editando?.let { t ->
        HojaDeUnTipo(
            api = api,
            ev = ev,
            tipo = t,
            alSinSesion = alSinSesion,
            alGuardado = { editando = null; alcance.launch { tipos.cargar() }; alCambiar() },
            onCerrar = { editando = null },
        )
    }
}

@Composable
private fun HojaDeUnTipo(
    api: AdminEventosApi,
    ev: EventoEditable,
    tipo: TipoDeComprador,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, tipo.id)
    val esNuevo = tipo.id.isBlank()
    var t by remember { mutableStateOf(if (esNuevo) TipoParaGuardar("", "10", emptyList(), "", false, "", true) else tipoParaEditar(tipo)) }
    var intento by remember { mutableStateOf(false) }
    var quitar by remember { mutableStateOf(false) }
    val faltas = faltasDeTipo(t)
    fun error(k: String) = if (intento) faltas[k] else null
    HojaDeEdicion(
        titulo = if (esNuevo) "Tipo nuevo" else tipo.nombre,
        subtitulo = if (esNuevo) null else "${FormatoEquipo.entero(tipo.vendidos)} vendidos",
        accion = accion,
        onCerrar = onCerrar,
        textoGuardar = if (esNuevo) "Crear tipo" else "Guardar cambios",
        alGuardar = {
            intento = true
            if (faltas.isEmpty()) {
                alcance.launch {
                    val bien = accion.correr { if (esNuevo) api.crearTipo(ev.id, t) else api.cambiarTipo(ev.id, tipo.id, t) }
                    if (bien) alGuardado()
                }
            }
        },
    ) {
        CampoBT(t.nombre, { t = t.copy(nombre = it) }, "Nombre (Niño, INAPAM…)", error = error("nombre"), relleno = false)
        CampoBT(
            t.descuentoPct, { t = t.copy(descuentoPct = it.filter { c -> c.isDigit() }.take(3)) }, "Descuento (%)",
            error = error("descuento"),
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
            relleno = false,
        )
        if (ev.zonas.isNotEmpty()) {
            Texto("Zonas donde aplica (ninguna marcada = todas)", tam = 14.sp, color = piel.tintaSuave)
            FilaDeChips(envolver = true) {
                ev.zonas.forEach { z ->
                    val marcada = z.id in t.zonas
                    ChipFiltro(z.nombre, activo = marcada, onClick = { t = t.copy(zonas = if (marcada) t.zonas - z.id else t.zonas + z.id) })
                }
            }
        }
        CampoBT(
            t.maximoPorCompra, { t = t.copy(maximoPorCompra = it.filter { c -> c.isDigit() }.take(2)) }, "Máximo por compra (opcional)",
            error = error("maximo"),
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
            relleno = false,
        )
        CampoBT(t.notaDePuerta, { t = t.copy(notaDePuerta = it.take(120)) }, "Qué piden en la puerta (opcional)", error = error("nota"), ayuda = "Por ejemplo: credencial vigente.", relleno = false)
        FilaConInterruptor("Solo con un boleto general", "Quien lo elige también compra uno sin descuento", t.soloConGeneral, { t = t.copy(soloConGeneral = it) })
        FilaConInterruptor("Activo", if (t.activo) "Se ofrece al comprar" else "En pausa: no se ofrece", t.activo, { t = t.copy(activo = it) })
        if (!esNuevo) {
            BotonBT("Quitar este tipo", { quitar = true }, estilo = EstiloBoton.Secundario, peligro = true, icono = Ph.Trash)
            if (tipo.tieneOrdenes) Texto("Ya tiene compras: si el servidor no deja quitarlo, ponlo «En pausa».", tam = 14.sp, color = piel.tintaSuave)
        }
    }
    if (quitar) {
        ConfirmacionBT(
            titulo = "¿Quitar «${tipo.nombre}»?",
            mensaje = "Deja de ofrecerse al comprar. Los boletos ya vendidos con este tipo no cambian.",
            textoAccion = "Quitar tipo",
            onConfirmar = {
                quitar = false
                alcance.launch { if (accion.correr { api.borrarTipo(ev.id, tipo.id) }) alGuardado() }
            },
            onCancelar = { quitar = false },
            peligro = true,
        )
    }
}
