package mx.boletera.mobile.ui.admin.organizacion

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AbonoAdmin
import mx.boletera.mobile.data.AdminApi
import mx.boletera.mobile.data.EventoLista
import mx.boletera.mobile.data.FormaDeAbono
import mx.boletera.mobile.data.FormaDePlan
import mx.boletera.mobile.data.FormaDeSocio
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.MetricasDeMembresias
import mx.boletera.mobile.data.PeriodoDePlan
import mx.boletera.mobile.data.PlanDeMembresia
import mx.boletera.mobile.data.avisoDeAltaDeSocio
import mx.boletera.mobile.data.avisoDeCambioDeAbono
import mx.boletera.mobile.data.cuerpoDeAbonoEditado
import mx.boletera.mobile.data.etiquetaDePeriodo
import mx.boletera.mobile.data.formaDeAbono
import mx.boletera.mobile.data.porcentajeDeFraccion
import mx.boletera.mobile.data.puedeEditarAbonos
import mx.boletera.mobile.data.validarAbono
import mx.boletera.mobile.data.validarPlan
import mx.boletera.mobile.data.validarSocio
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.BarraAvance
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.CargaVista
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.CifraDeReporte
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.Etiquetita
import mx.boletera.mobile.ui.admin.FilaDato
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.SelectorDeSecciones
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.cuantos
import mx.boletera.mobile.ui.admin.eventos.CampoDeFecha
import mx.boletera.mobile.ui.admin.eventos.CampoDeTextoLargo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.CasillaBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.v4.V4Estado
import mx.boletera.mobile.ui.v4.V4Gl

private sealed interface HojaDeAbonos {
    data object AbonoNuevo : HojaDeAbonos
    data class AbonoUno(val id: String) : HojaDeAbonos
    data object PlanNuevo : HojaDeAbonos
    data object SocioNuevo : HojaDeAbonos
}

/**
 * Abonos y membresías de la organización: los pases de temporada (lista, alta, cambiar, pausar la venta) y los planes de socios
 * (cifras, alta de plan y alta de un socio que ya tiene cuenta). Quien administra escribe; la gerencia de recinto lo lee.
 * Lo que el API no tiene (listar quién compró un abono, pausar o editar un plan, listar socios, vender un abono) no se finge aquí.
 */
@Composable
internal fun AbonosPantalla(
    admin: AdminApi,
    rol: String?,
    orgId: String,
    propiaId: String?,
    orgNombre: String?,
    selector: (@Composable () -> Unit)?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val api = admin.organizacion
    val alcance = rememberCoroutineScope()
    val puedeEditar = puedeEditarAbonos(rol)
    var seccion by rememberSaveable { mutableIntStateOf(0) }
    var hoja by remember { mutableStateOf<HojaDeAbonos?>(null) }
    val abonos = rememberCarga("abonos-$orgId", 0L, alSinSesion, recordar = true) { api.abonos(orgId) }
    val planes = rememberCarga("planes-$orgId", 0L, alSinSesion, activa = seccion == 1, recordar = true) { api.planes(orgId) }
    val metricas = rememberCarga("metricas-$orgId", 0L, alSinSesion, activa = seccion == 1, recordar = true) { api.metricasDeMembresias(orgId) }
    // Las funciones que se pueden meter a un abono son los eventos de TU organización: con otra elegida no se ofrecen.
    val enLaPropia = orgId == propiaId
    val eventos = rememberCarga("eventos-para-abonos", 0L, alSinSesion, activa = enLaPropia && puedeEditar) { admin.eventos() }

    PantallaDeOrganizacion(
        titulo = "Abonos y membresías",
        subtitulo = orgNombre,
        onAtras = onCerrar,
        pie = if (puedeEditar) ({
            if (seccion == 0) {
                BotonBT("Crear abono", { hoja = HojaDeAbonos.AbonoNuevo }, icono = Ph.Plus)
            } else if (androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp < 480) {
                // Teléfono acostado: los dos en un renglón, que apilados tapaban la lista.
                Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    BotonBT("Dar de alta a un socio", { hoja = HojaDeAbonos.SocioNuevo }, Modifier.weight(1f), estilo = EstiloBoton.Secundario, icono = Ph.UserCheck)
                    BotonBT("Crear plan", { hoja = HojaDeAbonos.PlanNuevo }, Modifier.weight(1f), icono = Ph.Plus)
                }
            } else {
                BotonBT("Crear plan", { hoja = HojaDeAbonos.PlanNuevo }, icono = Ph.Plus)
                BotonBT("Dar de alta a un socio", { hoja = HojaDeAbonos.SocioNuevo }, estilo = EstiloBoton.Secundario, icono = Ph.UserCheck)
            }
        }) else null,
    ) {
        selector?.invoke()
        SelectorDeSecciones(listOf("Abonos", "Membresías"), seccion, onElegir = { seccion = it })
        if (seccion == 0) {
            when (val e = abonos.estado) {
                EstadoCarga.Cargando -> Esqueleto(Modifier.fillMaxWidth().height(200.dp), RoundedCornerShape(Radio.Tarjeta))
                is EstadoCarga.Fallo -> EstadoError(e.error, alReintentar = { alcance.launch { abonos.cargar() } })
                is EstadoCarga.Listo -> ListaDeAbonos(e.dato, onAbrir = { hoja = HojaDeAbonos.AbonoUno(it) })
            }
        } else {
            SeccionDeMembresias(metricas.estado, planes.estado, onReintentar = { alcance.launch { planes.cargar(); metricas.cargar() } })
        }
        Spacer(Modifier.height(Esp.S))
    }

    val lista = (abonos.estado as? EstadoCarga.Listo)?.dato.orEmpty()
    val opcionesDeFunciones: List<EventoLista>? = if (enLaPropia) (eventos.estado as? EstadoCarga.Listo)?.dato else null
    when (val h = hoja) {
        null -> Unit
        HojaDeAbonos.AbonoNuevo -> HojaDeAbono(api, orgId, null, lista, opcionesDeFunciones, enLaPropia, alSinSesion, { alcance.launch { abonos.cargar() } }) { hoja = null }
        is HojaDeAbonos.AbonoUno -> {
            val a = lista.firstOrNull { it.id == h.id }
            if (a != null) HojaDeAbono(api, orgId, a, lista, opcionesDeFunciones, enLaPropia, alSinSesion, { alcance.launch { abonos.cargar() } }) { hoja = null } else hoja = null
        }
        HojaDeAbonos.PlanNuevo -> HojaDePlan(
            api, orgId, (planes.estado as? EstadoCarga.Listo)?.dato.orEmpty(), alSinSesion,
            { alcance.launch { planes.cargar(); metricas.cargar() } },
        ) { hoja = null }
        HojaDeAbonos.SocioNuevo -> HojaDeSocio(
            api, orgId, (planes.estado as? EstadoCarga.Listo)?.dato.orEmpty(), alSinSesion,
            { alcance.launch { planes.cargar(); metricas.cargar() } },
        ) { hoja = null }
    }
}

// ───────────────────────── Abonos ─────────────────────────

@Composable
private fun ListaDeAbonos(lista: List<AbonoAdmin>, onAbrir: (String) -> Unit) {
    val piel = LocalPiel.current
    if (lista.isEmpty()) {
        V4Estado(glifo = V4Gl.Ticket, titulo = "Todavía no hay abonos", detalle = "Un abono vende la temporada completa en un solo pase.", modulo = "abonos")
        return
    }
    lista.forEach { a ->
        Carta(Modifier.clickable(role = Role.Button, onClickLabel = "Abrir el abono ${a.nombre}") { onAbrir(a.id) }) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                Texto(a.nombre, Modifier.weight(1f), peso = FontWeight.SemiBold, maxLineas = 4)
                Etiquetita(a.estado, if (a.activo && !a.agotado) piel.exito else piel.tintaSuave)
            }
            Texto(
                "${a.temporada} · ${FormatoEquipo.pesos(a.precio)}" + if (a.funciones.isNotEmpty()) " · ${cuantos(a.funciones.size, "función", "funciones")}" else "",
                tam = 14.sp,
                color = piel.tintaSuave,
                maxLineas = 2,
            )
            if (a.cupo > 0) {
                Spacer(Modifier.height(Esp.S))
                BarraAvance(a.avance, mx.boletera.mobile.ui.v4.v4AcentoDelModulo())
                Spacer(Modifier.height(Esp.Mini))
                Texto("${FormatoEquipo.entero(a.vendidos)} de ${FormatoEquipo.entero(a.cupo)} vendidos", tam = 14.sp, color = piel.tintaSuave, tabular = true)
            }
        }
    }
}

@Composable
private fun HojaDeAbono(
    api: mx.boletera.mobile.data.AdminOrganizacionApi,
    orgId: String,
    abono: AbonoAdmin?,
    existentes: List<AbonoAdmin>,
    opcionesDeFunciones: List<EventoLista>?,
    puedeElegirFunciones: Boolean,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, abono?.id ?: "nuevo")
    var editando by remember(abono?.id) { mutableStateOf(abono == null) }
    val fInicial = remember(abono) { abono?.let { formaDeAbono(it) } ?: FormaDeAbono() }
    var f by remember(abono) { mutableStateOf(fInicial) }
    var intentado by remember(abono?.id) { mutableStateOf(false) }
    var confirma by remember(abono?.id) { mutableStateOf<String?>(null) }
    val errores = validarAbono(f, existentes, abono)
    val cuerpoEditado = if (abono != null) cuerpoDeAbonoEditado(abono, f) else null

    val guardar: () -> Unit = {
        alcance.launch {
            val bien = accion.correr(if (abono == null) "Abono creado." else "Abono guardado.") {
                if (abono == null) api.crearAbono(orgId, f) else api.editarAbono(orgId, abono, f)
            }
            if (bien) {
                alCambiar()
                if (abono == null) onCerrar() else editando = false
            }
        }
    }

    HojaDeGestion(
        titulo = abono?.nombre ?: "Nuevo abono",
        subtitulo = abono?.let { "${it.temporada} · ${it.estado}" },
        onCerrar = onCerrar,
        conCambios = editando && f != fInicial,
        fija = if (editando) ({
            MensajesDeAccion(accion)
            BotonBT(
                if (abono == null) "Crear abono" else "Guardar cambios",
                {
                    intentado = true
                    if (errores.isEmpty()) {
                        if (abono != null && cuerpoEditado == null) {
                            editando = false
                        } else {
                            val aviso = if (abono != null && cuerpoEditado != null) avisoDeCambioDeAbono(abono, cuerpoEditado) else null
                            if (aviso != null) confirma = aviso else guardar()
                        }
                    }
                },
                habilitado = !accion.trabajando,
                cargando = accion.trabajando,
            )
        }) else null,
    ) {
        if (editando) {
            CampoBT(f.nombre, { f = f.copy(nombre = it) }, "Nombre", error = errores["nombre"].takeIf { intentado }, relleno = false)
            CampoBT(f.temporada, { f = f.copy(temporada = it) }, "Temporada", error = errores["temporada"].takeIf { intentado }, relleno = false)
            CampoDeTextoLargo(f.descripcion, { f = f.copy(descripcion = it) }, "Descripción (opcional)", error = errores["descripcion"], lineasMinimas = 3, lineasMaximas = 6, maximoDeLetras = 1000)
            CampoBT(
                f.precio, { f = f.copy(precio = it) }, "Precio (pesos)",
                error = errores["precio"].takeIf { intentado },
                teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                relleno = false,
            )
            CampoBT(
                f.cupo, { f = f.copy(cupo = it) }, "Cuántos abonos se venden",
                error = errores["cupo"].takeIf { intentado },
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
                relleno = false,
            )
            CampoDeFecha("Empieza", f.empieza, { f = f.copy(empieza = it) }, error = errores["empieza"].takeIf { intentado })
            CampoDeFecha("Termina", f.termina, { f = f.copy(termina = it) }, error = errores["termina"].takeIf { intentado }, ayuda = "Hora de Ciudad de México.")
            if (puedeElegirFunciones) {
                SelectorDeFunciones(f, abono, opcionesDeFunciones) { f = it }
            } else {
                Texto("Las funciones del abono se eligen desde la organización dueña: aquí no se muestran sus eventos.", tam = 14.sp, color = piel.tintaSuave)
            }
            if (abono != null) BotonBT("Cancelar", { f = formaDeAbono(abono); editando = false; accion.limpiar() }, estilo = EstiloBoton.Texto)
        } else if (abono != null) {
            Carta {
                FilaDato("Precio", FormatoEquipo.pesos(abono.precio), fuerte = true)
                FilaDato("Vendidos", "${FormatoEquipo.entero(abono.vendidos)} de ${FormatoEquipo.entero(abono.cupo)}")
                FilaDato("Disponibles", FormatoEquipo.entero(abono.disponibles))
                abono.empieza?.let { FilaDato("Desde", FormatoEquipo.fechaEvento24(it)) }
                abono.termina?.let { FilaDato("Hasta", FormatoEquipo.fechaEvento24(it)) }
            }
            if (abono.descripcion.isNotBlank()) Texto(abono.descripcion, tam = 14.sp, color = piel.tintaSuave)
            if (abono.funciones.isNotEmpty()) {
                Texto("Funciones", tam = 14.sp, color = piel.tintaSuave)
                abono.funciones.forEach { fu ->
                    Texto(fu.titulo.ifBlank { "Evento" } + (fu.empieza?.let { " · ${FormatoEquipo.fechaEvento24(it)}" } ?: ""), maxLineas = 2)
                }
            } else {
                Texto("Todavía no tiene funciones: agrégalas al editarlo.", tam = 14.sp, color = piel.tintaSuave)
            }
            MensajesDeAccion(accion)
            BotonBT("Editar abono", { accion.limpiar(); editando = true }, estilo = EstiloBoton.Secundario, icono = Ph.SlidersHorizontal, habilitado = !accion.trabajando)
            BotonBT(
                if (abono.activo) "Pausar la venta" else "Reanudar la venta",
                {
                    alcance.launch {
                        if (accion.correr(if (abono.activo) "Venta pausada." else "Venta reanudada.") { api.ponerAbonoActivo(orgId, abono.id, !abono.activo) }) alCambiar()
                    }
                },
                estilo = EstiloBoton.Texto,
                habilitado = !accion.trabajando,
            )
        }
    }

    confirma?.let { aviso ->
        ConfirmacionBT(
            titulo = "¿Guardar el cambio?",
            mensaje = aviso,
            textoAccion = "Sí, guardar",
            onConfirmar = { confirma = null; guardar() },
            onCancelar = { confirma = null },
        )
    }
}

@Composable
private fun SelectorDeFunciones(f: FormaDeAbono, abono: AbonoAdmin?, opciones: List<EventoLista>?, onCambio: (FormaDeAbono) -> Unit) {
    val piel = LocalPiel.current
    Texto("Funciones del abono", tam = 14.sp, color = piel.tintaSuave)
    if (opciones == null) {
        Esqueleto(Modifier.fillMaxWidth().height(56.dp), RoundedCornerShape(Radio.Campo))
        return
    }
    // Los eventos que siguen: los de ahora más los que el abono ya traía (para poder quitarlos aunque ya pasaron).
    val ya = abono?.funciones.orEmpty().associate { it.eventoId to it.titulo }
    val vigentes = opciones.filter { !it.terminado }.associate { it.id to it.titulo }
    val todos = (vigentes + ya.filterKeys { it !in vigentes }).entries.toList()
    if (todos.isEmpty()) {
        Texto("No hay eventos para agregar: crea primero el evento.", tam = 14.sp, color = piel.tintaSuave)
        return
    }
    todos.forEach { (id, titulo) ->
        CasillaBT(
            marcada = id in f.eventos,
            onCambio = { marcada -> onCambio(f.copy(eventos = if (marcada) f.eventos + id else f.eventos - id)) },
            texto = titulo.ifBlank { "Evento" },
        )
    }
    Texto("Sin funciones el abono se vende, pero no da entrada a nada todavía.", tam = 14.sp, color = piel.tintaSuave)
}

// ───────────────────────── Membresías ─────────────────────────

@Composable
private fun SeccionDeMembresias(
    metricas: EstadoCarga<MetricasDeMembresias>,
    planes: EstadoCarga<List<PlanDeMembresia>>,
    onReintentar: () -> Unit,
) {
    val piel = LocalPiel.current
    when (planes) {
        EstadoCarga.Cargando -> Esqueleto(Modifier.fillMaxWidth().height(200.dp), RoundedCornerShape(Radio.Tarjeta))
        is EstadoCarga.Fallo -> EstadoError(planes.error, alReintentar = onReintentar)
        is EstadoCarga.Listo -> {
            (metricas as? EstadoCarga.Listo)?.dato?.let { m ->
                Carta {
                    if (androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.6f) {
                        // Letra al doble: una cifra por renglón; a dos columnas se partía «Renovación».
                        Column(verticalArrangement = Arrangement.spacedBy(Esp.S)) {
                            CifraDeReporte("Socios activos", FormatoEquipo.entero(m.activos), Modifier.fillMaxWidth())
                            CifraDeReporte("Renovación", porcentajeDeFraccion(m.renovacion), Modifier.fillMaxWidth())
                            CifraDeReporte("Ingresos 12 meses", FormatoEquipo.pesos(m.ingresos12m), Modifier.fillMaxWidth())
                            CifraDeReporte("Al mes", FormatoEquipo.pesos(m.mensual), Modifier.fillMaxWidth())
                        }
                        return@Carta
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                        CifraDeReporte("Socios activos", FormatoEquipo.entero(m.activos), Modifier.weight(1f))
                        CifraDeReporte("Renovación", porcentajeDeFraccion(m.renovacion), Modifier.weight(1f))
                    }
                    Spacer(Modifier.height(Esp.M))
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
                        CifraDeReporte("Ingresos 12 meses", FormatoEquipo.pesos(m.ingresos12m), Modifier.weight(1f))
                        CifraDeReporte("Al mes", FormatoEquipo.pesos(m.mensual), Modifier.weight(1f))
                    }
                }
            }
            if (planes.dato.isEmpty()) {
                V4Estado(glifo = V4Gl.Ticket, titulo = "Todavía no hay planes", detalle = "Un plan junta a tus socios y sus beneficios.", modulo = "abonos")
            }
            planes.dato.forEach { p ->
                Carta {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                        Texto(p.nombre, Modifier.weight(1f), peso = FontWeight.SemiBold, maxLineas = 2)
                        Etiquetita(if (!p.activo) "Inactivo" else if (p.lleno) "Lleno" else "Abierto", if (p.activo && !p.lleno) piel.exito else piel.tintaSuave)
                    }
                    Texto(
                        "${FormatoEquipo.pesos(p.precio)} · ${etiquetaDePeriodo(p.periodo).lowercase()}" + if (p.nivel.isNotBlank()) " · ${p.nivel}" else "",
                        tam = 14.sp,
                        color = piel.tintaSuave,
                        maxLineas = 2,
                    )
                    Texto(
                        cuantos(p.socios, "socio", "socios") + (p.cupo?.let { " de ${FormatoEquipo.entero(it)}" } ?: "") +
                            (if (p.beneficios > 0) " · ${cuantos(p.beneficios, "beneficio", "beneficios")}" else ""),
                        tam = 14.sp,
                        color = piel.tintaSuave,
                        maxLineas = 2,
                    )
                }
            }
        }
    }
}

@Composable
private fun HojaDePlan(
    api: mx.boletera.mobile.data.AdminOrganizacionApi,
    orgId: String,
    existentes: List<PlanDeMembresia>,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "plan")
    var f by remember { mutableStateOf(FormaDePlan()) }
    var intentado by remember { mutableStateOf(false) }
    val errores = validarPlan(f, existentes)

    HojaDeGestion(
        titulo = "Nuevo plan",
        subtitulo = null,
        onCerrar = onCerrar,
        fija = {
            MensajesDeAccion(accion)
            BotonBT(
                "Crear plan",
                {
                    intentado = true
                    if (errores.isEmpty()) {
                        alcance.launch {
                            if (accion.correr("Plan creado.") { api.crearPlan(orgId, f) }) {
                                alCambiar()
                                onCerrar()
                            }
                        }
                    }
                },
                habilitado = !accion.trabajando,
                cargando = accion.trabajando,
            )
        },
    ) {
        CampoBT(f.nombre, { f = f.copy(nombre = it) }, "Nombre del plan", error = errores["nombre"].takeIf { intentado }, relleno = false)
        CampoBT(f.nivel, { f = f.copy(nivel = it) }, "Nivel (opcional)", error = errores["nivel"], relleno = false)
        CampoBT(
            f.precio, { f = f.copy(precio = it) }, "Precio (pesos)",
            error = errores["precio"].takeIf { intentado },
            teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
            relleno = false,
        )
        Texto("Cada cuánto se paga", tam = 14.sp, color = LocalPiel.current.tintaSuave)
        FilaDeChips(envolver = true) {
            PeriodoDePlan.entries.forEach { p -> ChipFiltro(p.etiqueta, activo = f.periodo == p, onClick = { f = f.copy(periodo = p) }) }
        }
        CampoDeTextoLargo(f.descripcion, { f = f.copy(descripcion = it) }, "Descripción (opcional)", error = errores["descripcion"], lineasMinimas = 3, lineasMaximas = 6, maximoDeLetras = 1000)
        CampoBT(
            f.cupo, { f = f.copy(cupo = it) }, "Cupo de socios (opcional)",
            error = errores["cupo"].takeIf { intentado },
            ayuda = "Vacío: sin tope.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
            relleno = false,
        )
    }
}

@Composable
private fun HojaDeSocio(
    api: mx.boletera.mobile.data.AdminOrganizacionApi,
    orgId: String,
    planes: List<PlanDeMembresia>,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "socio")
    val disponibles = remember(planes) { planes.filter { it.activo && !it.lleno } }
    var f by remember { mutableStateOf(FormaDeSocio(planId = disponibles.singleOrNull()?.id.orEmpty())) }
    var intentado by remember { mutableStateOf(false) }
    var confirma by remember { mutableStateOf(false) }
    val plan = planes.firstOrNull { it.id == f.planId }
    val errores = validarSocio(f, plan)

    HojaDeGestion(
        titulo = "Dar de alta a un socio",
        subtitulo = "Solo para quien ya tiene cuenta en Black Ticket",
        onCerrar = onCerrar,
        fija = {
            MensajesDeAccion(accion)
            BotonBT(
                "Revisar y dar de alta",
                {
                    intentado = true
                    if (errores.isEmpty()) confirma = true
                },
                habilitado = !accion.trabajando,
                cargando = accion.trabajando,
            )
        },
    ) {
        if (planes.isEmpty()) {
            AvisoAmbar("Todavía no hay planes. Crea uno primero.")
        } else if (disponibles.isEmpty()) {
            AvisoAmbar("Todos los planes están llenos o inactivos.")
        }
        Texto("Plan", tam = 14.sp, color = piel.tintaSuave)
        FilaDeChips(envolver = true) {
            disponibles.forEach { p -> ChipFiltro("${p.nombre} · ${FormatoEquipo.pesos(p.precio)}", activo = f.planId == p.id, onClick = { f = f.copy(planId = p.id) }) }
        }
        errores["plan"]?.takeIf { intentado }?.let { Texto(it, tam = 14.sp, color = piel.peligro) }
        CampoBT(
            f.correo, { f = f.copy(correo = it) }, "Correo de su cuenta",
            error = errores["correo"].takeIf { intentado },
            teclado = KeyboardOptions(keyboardType = KeyboardType.Email),
            relleno = false,
        )
        if (plan != null) Texto(avisoDeAltaDeSocio(plan), tam = 14.sp, color = piel.tintaSuave)
    }

    if (confirma && plan != null) {
        ConfirmacionBT(
            titulo = "¿Registrar el alta de ${f.correo.trim()}?",
            mensaje = avisoDeAltaDeSocio(plan) + " No hay botón para deshacerlo desde la app.",
            textoAccion = "Sí, registrar el alta",
            peligro = true,
            onConfirmar = {
                confirma = false
                alcance.launch {
                    if (accion.correr("Socio dado de alta.") { api.darDeAltaSocio(orgId, f) }) {
                        alCambiar()
                        onCerrar()
                    }
                }
            },
            onCancelar = { confirma = false },
        )
    }
}
