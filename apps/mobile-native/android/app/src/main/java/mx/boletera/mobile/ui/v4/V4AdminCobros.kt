package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.rememberScrollState
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.BorradorDeCobro
import mx.boletera.mobile.data.CANALES_DE_COBRO
import mx.boletera.mobile.data.CobrosApi
import mx.boletera.mobile.data.ConceptoDeCobro
import mx.boletera.mobile.data.ConceptosLeidos
import mx.boletera.mobile.data.Dinero
import mx.boletera.mobile.data.EscalonEscrito
import mx.boletera.mobile.data.FormaDeCobro
import mx.boletera.mobile.data.GRUPOS_DE_COBROS
import mx.boletera.mobile.data.PAGOS_DE_COBRO
import mx.boletera.mobile.data.ReglaGuardada
import mx.boletera.mobile.data.SimulacionDeCobro
import mx.boletera.mobile.data.TasasLeidas
import mx.boletera.mobile.data.borradorDeCobro
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.cuerpoDeCobro
import mx.boletera.mobile.data.cuerpoDeComisiones
import mx.boletera.mobile.data.cuerpoDeIva
import mx.boletera.mobile.data.cuerpoDeSimulacion
import mx.boletera.mobile.data.esDelComprador
import mx.boletera.mobile.data.excepcionesDe
import mx.boletera.mobile.data.faltasDeCobro
import mx.boletera.mobile.data.faltasDeTasas
import mx.boletera.mobile.data.porcentajeDeTasa
import mx.boletera.mobile.data.puedeCambiarCobros
import mx.boletera.mobile.data.puedeCambiarComisiones
import mx.boletera.mobile.data.quienPaga
import mx.boletera.mobile.data.reglaQueSeCambia
import mx.boletera.mobile.data.soloNumero
import mx.boletera.mobile.data.tasasParaEditar
import mx.boletera.mobile.data.valorDeRegla
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.eventos.FilaConInterruptor
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.barrasYTeclado

/*
 * «Comisiones e IVA»: cuánto paga el comprador y cuánto recibe el promotor (simulador con el mismo cálculo del pago), cada concepto de
 * cobro y las tasas de la organización. Las reglas viven en `data/Cobros.kt`.
 */

private data class CobrosLeidos(val conceptos: ConceptosLeidos, val tasas: TasasLeidas)

private val NUMEROS = KeyboardOptions(keyboardType = KeyboardType.Decimal)

@Composable
internal fun V4CobrosPantalla(
    api: CobrosApi,
    rol: String?,
    organizacionId: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val cobros = rememberCarga("cobros-$organizacionId", 0L, alSinSesion) {
        coroutineScope {
            val conceptos = async { api.conceptos() }
            val tasas = async { api.tasas(organizacionId) }
            CobrosLeidos(conceptos.await(), tasas.await())
        }
    }
    var abierto by remember { mutableStateOf<ConceptoDeCobro?>(null) }
    var editaTasas by rememberSaveable { mutableStateOf(false) }
    var aviso by remember { mutableStateOf<String?>(null) }
    // Cada guardado vuelve a pedir la simulación con las reglas nuevas.
    var version by remember { mutableIntStateOf(0) }
    BackHandler(onBack = onCerrar)

    val hecho: (String) -> Unit = { texto ->
        aviso = texto
        abierto = null
        editaTasas = false
        version += 1
        alcance.launch { cobros.cargar() }
    }

    V4Tema(columna = false) {
        val c = LocalV4.current
        // Un `pointerInput` vacío para que los toques no se cuelen a la pantalla que queda debajo.
        Column(Modifier.fillMaxSize().background(c.bg).pointerInput(Unit) {}.barrasYTeclado()) {
            V4BarraAdmin("Comisiones e IVA", onAtras = onCerrar)
            PullTodo(
                refrescando = cobros.refrescando,
                alJalar = { alcance.launch { cobros.cargar(conIndicador = true) } },
                modifier = Modifier.weight(1f).fillMaxWidth(),
            ) {
                BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                    val dosColumnas = maxWidth >= 840.dp && LocalDensity.current.fontScale < 1.6f
                    val rueda = rememberScrollState()
                    Column(
                        Modifier.fillMaxSize().v4Desplazable(rueda).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        val ancho = Modifier.widthIn(max = if (dosColumnas) 1080.dp else 704.dp).fillMaxWidth()
                        aviso?.let {
                            Text(
                                it, color = c.ok, style = V4Letra.Label,
                                modifier = ancho.clip(RoundedCornerShape(V4Dim.RSm)).background(c.okBg)
                                    .padding(horizontal = 14.dp, vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
                            )
                        }
                        when (val e = cobros.estado) {
                            EstadoCarga.Cargando -> {
                                V4Esqueleto(ancho.height(260.dp), V4Dim.RLg)
                                V4Esqueleto(ancho.height(220.dp), V4Dim.RLg)
                            }
                            is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { cobros.cargar() } })
                            is EstadoCarga.Listo -> {
                                e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                val simulador: @Composable (Modifier) -> Unit = { m -> Simulador(api, version, m) }
                                val listas: @Composable (Modifier) -> Unit = { m ->
                                    Column(m, verticalArrangement = Arrangement.spacedBy(28.dp)) {
                                        val cambia = puedeCambiarCobros(rol)
                                        Conceptos(e.dato.conceptos, if (!cambia) null else ({ concepto -> aviso = null; abierto = concepto }))
                                        Tasas(e.dato.tasas, puedeCambiarComisiones(rol), if (!cambia) null else ({ aviso = null; editaTasas = true }))
                                    }
                                }
                                if (dosColumnas) {
                                    Row(ancho, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                                        simulador(Modifier.weight(1f).v4SeQueda(rueda))
                                        listas(Modifier.weight(1.15f))
                                    }
                                } else {
                                    simulador(ancho)
                                    listas(ancho.padding(top = 12.dp))
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    val dato = (cobros.estado as? EstadoCarga.Listo)?.dato
    val concepto = abierto
    if (concepto != null && dato != null) {
        HojaDeCobro(api, concepto, dato.conceptos.reglas, puedeCambiarComisiones(rol), alSinSesion, hecho) { abierto = null }
    }
    if (editaTasas && dato != null) {
        HojaDeTasas(api, dato.tasas, organizacionId, puedeCambiarComisiones(rol), alSinSesion, hecho) { editaTasas = false }
    }
}

// ───────────────────────── Simulador ─────────────────────────

@Composable
private fun Simulador(api: CobrosApi, version: Int, modifier: Modifier) {
    val c = LocalV4.current
    var precio by rememberSaveable { mutableStateOf("500") }
    var canal by rememberSaveable { mutableIntStateOf(0) }
    var pago by rememberSaveable { mutableIntStateOf(0) }
    var resultado by remember { mutableStateOf<SimulacionDeCobro?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    LaunchedEffect(precio, canal, pago, version) {
        // Espera a que deje de teclear: cada letra no es una llamada.
        delay(300)
        try {
            resultado = api.simular(
                cuerpoDeSimulacion(precio.toDoubleOrNull() ?: 0.0, 1, CANALES_DE_COBRO[canal].first, PAGOS_DE_COBRO[pago].first, null),
            )
            error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            error = clasificarError(e).mensaje
        }
    }
    V4Tarjeta(modifier, relleno = PaddingValues(20.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            V4SeccionConCuenta("Simulador", "1 boleto")
            V4Campo(precio, { precio = soloNumero(it).take(9) }, "Precio del boleto", teclado = NUMEROS)
            V4Segmentado(CANALES_DE_COBRO.map { it.second }, canal, { canal = it }, Modifier.fillMaxWidth())
            V4Segmentado(PAGOS_DE_COBRO.map { it.second }, pago, { pago = it }, Modifier.fillMaxWidth())
            error?.let { Text(it, color = c.bad, style = V4Letra.Label) }
            val r = resultado
            if (r == null) {
                if (error == null) V4Esqueleto(Modifier.fillMaxWidth().height(96.dp), V4Dim.RSm)
            } else {
                Column(Modifier.semantics { liveRegion = LiveRegionMode.Polite }, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    r.delComprador.forEach { l -> Renglon(l.nombre, Dinero.pesosAuto(l.monto)) }
                    if (r.iva > 0) Renglon("IVA", Dinero.pesosAuto(r.iva))
                    Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text("Paga el comprador", color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                        Text(Dinero.pesosAuto(r.total), color = c.goldText, style = V4Letra.FigM, maxLines = 1)
                    }
                    Renglon("Recibe el promotor", Dinero.pesosAuto(r.recibeElPromotor))
                    if (r.absorbeElPromotor > 0) Renglon("Absorbe el promotor", Dinero.pesosAuto(r.absorbeElPromotor))
                }
            }
        }
    }
}

@Composable
private fun Renglon(nombre: String, valor: String) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(nombre, color = c.tx2, style = V4Letra.Label, modifier = Modifier.weight(1f))
        Text(valor, color = c.tx, style = V4Letra.LabelStrong.copy(fontFeatureSettings = "tnum"), maxLines = 1)
    }
}

// ───────────────────────── Conceptos ─────────────────────────

@Composable
private fun Conceptos(leidos: ConceptosLeidos, onAbrir: ((ConceptoDeCobro) -> Unit)?) {
    val porClave = leidos.conceptos.associateBy { it.clave }
    GRUPOS_DE_COBROS.forEach { grupo ->
        val filas = grupo.claves.mapNotNull { porClave[it] }
        if (filas.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
                V4SeccionConCuenta(grupo.titulo, null)
                V4Tarjeta {
                    filas.forEachIndexed { i, concepto ->
                        FilaDeValor(
                            titulo = concepto.nombre,
                            detalle = if (concepto.soloPorEvento) null else (listOf(quienPaga(concepto)) + excepcionesDe(concepto, leidos.reglas)).joinToString("\n"),
                            valor = if (concepto.soloPorEvento) "Por evento" else valorDeRegla(concepto.vigente),
                            apagado = concepto.soloPorEvento || concepto.vigente?.sinCargo != false,
                            conLinea = i > 0,
                            onClick = if (concepto.soloPorEvento || onAbrir == null) null else ({ onAbrir(concepto) }),
                        )
                    }
                }
            }
        }
    }
}

/** El nombre a la izquierda y su cifra a la derecha. Con letra grande la cifra baja: ninguna de las dos se corta. */
@Composable
private fun FilaDeValor(titulo: String, detalle: String?, valor: String, apagado: Boolean, conLinea: Boolean, onClick: (() -> Unit)?) {
    val c = LocalV4.current
    // «10 % · mín $15 · máx $250»: la cifra se queda a la derecha y los topes pasan al detalle.
    val piezas = valor.split(" · ", limit = 2)
    // «$150 por orden»: la cifra sola a la derecha y «Por orden» en el detalle; juntas se partían en dos renglones.
    val porOrden = piezas[0].endsWith(" por orden")
    val abajo = listOfNotNull(detalle, "Por orden".takeIf { porOrden }, piezas.getOrNull(1)?.replaceFirstChar { it.uppercase() }).joinToString("\n")
    val apilada = LocalDensity.current.fontScale >= 1.6f
    val cifra: @Composable (Modifier) -> Unit = { m ->
        Text(piezas[0].removeSuffix(" por orden"), color = if (apagado) c.tx3 else c.tx, style = if (apagado) V4Letra.Label else V4Letra.FigS, textAlign = if (apilada) TextAlign.Start else TextAlign.End, modifier = m)
    }
    Column(Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClickLabel = "Cambiar", onClick = onClick) else Modifier)) {
        if (conLinea) Box(Modifier.padding(horizontal = 16.dp).fillMaxWidth().height(1.dp).background(c.line))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 12.dp).semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong)
                if (abajo.isNotEmpty()) Text(abajo, color = c.tx2, style = V4Letra.Meta)
                if (apilada) cifra(Modifier)
            }
            if (!apilada) cifra(Modifier.widthIn(max = 150.dp))
            if (onClick != null) V4Icono(V4Gl.CaretRight, c.tx3, tam = 16.dp)
        }
    }
}

// ───────────────────────── Tasas ─────────────────────────

@Composable
private fun Tasas(t: TasasLeidas, cambiaComisiones: Boolean, onEditar: (() -> Unit)?) {
    val c = LocalV4.current
    Column(verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4SeccionConCuenta("Tasas", null)
        V4Tarjeta {
            FilaDeValor("IVA de los cargos", null, porcentajeDeTasa(t.iva), false, conLinea = false, onClick = null)
            t.comision?.let { FilaDeValor("Comisión de la organización", "Se descuenta al liquidar", porcentajeDeTasa(it), false, conLinea = true, onClick = null) }
            t.permiteReventa?.let { FilaDeValor("Reventa", null, if (it) "Permitida" else "Apagada", !it, conLinea = true, onClick = null) }
            t.comisionDeReventa?.let { FilaDeValor("Comisión de reventa", null, porcentajeDeTasa(it), false, conLinea = true, onClick = null) }
        }
        if (onEditar != null) V4Boton("Cambiar tasas", onEditar, Modifier.padding(top = 4.dp), estilo = V4EstiloBoton.Secundario)
        if (onEditar != null && !cambiaComisiones && t.comision != null) {
            Text("Las comisiones las fija Black Ticket.", color = c.tx3, style = V4Letra.Meta, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun HojaDeTasas(
    api: CobrosApi,
    tasas: TasasLeidas,
    organizacionId: String?,
    cambiaComisiones: Boolean,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "tasas")
    // Si una de las dos partes ya se guardó y la otra no, el siguiente intento solo manda la que falta.
    var guardadas by remember { mutableStateOf(tasas) }
    var e by remember { mutableStateOf(tasasParaEditar(tasas)) }
    var intento by remember { mutableStateOf(false) }
    val faltas = if (intento) faltasDeTasas(e) else emptyMap()
    val conOrganizacion = organizacionId != null && tasas.comision != null
    HojaDeGestion(
        titulo = "Tasas",
        subtitulo = null,
        onCerrar = onCerrar,
        conCambios = e != tasasParaEditar(guardadas),
        fija = {
            MensajesDeAccion(accion)
            BotonBT(
                "Guardar cambios",
                {
                    intento = true
                    val iva = cuerpoDeIva(guardadas, e)
                    val comisiones = if (conOrganizacion) cuerpoDeComisiones(guardadas, e, cambiaComisiones) else null
                    if (faltasDeTasas(e).isEmpty()) {
                        if (iva == null && comisiones == null) onCerrar()
                        else alcance.launch {
                            val bien = accion.correr {
                                if (iva != null) {
                                    api.guardarIva(iva)
                                    guardadas = guardadas.copy(iva = iva.getDouble("taxRate"))
                                }
                                if (comisiones != null) api.guardarComisiones(organizacionId!!, comisiones)
                            }
                            if (bien) alTerminar("Tasas guardadas.")
                        }
                    }
                },
                cargando = accion.trabajando,
            )
        },
    ) {
        V4Piel {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                CampoDeNumero(e.iva, { e = e.copy(iva = it) }, "IVA de los cargos", "%", error = faltas["iva"])
                if (conOrganizacion && cambiaComisiones) {
                    CampoDeNumero(e.comision, { e = e.copy(comision = it) }, "Comisión de la organización", "%", error = faltas["comision"])
                    CampoDeNumero(e.comisionDeReventa, { e = e.copy(comisionDeReventa = it) }, "Comisión de reventa", "%", error = faltas["reventa"])
                }
            }
        }
        if (conOrganizacion) {
            FilaConInterruptor("Permitir reventa", null, e.permiteReventa, { e = e.copy(permiteReventa = it) }, habilitado = !accion.trabajando)
        }
    }
}

// ───────────────────────── Un concepto ─────────────────────────

@Composable
private fun CampoDeNumero(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    unidad: String,
    modifier: Modifier = Modifier,
    marcador: String? = null,
    error: String? = null,
) {
    val c = LocalV4.current
    V4Campo(
        valor, { onCambio(soloNumero(it).take(9)) }, etiqueta, modifier,
        marcador = marcador, error = error, teclado = NUMEROS,
        fin = { Text(unidad, color = c.tx2, style = V4Letra.Body) },
    )
}

@Composable
private fun HojaDeCobro(
    api: CobrosApi,
    concepto: ConceptoDeCobro,
    reglas: List<ReglaGuardada>,
    esPlataforma: Boolean,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "cobro-${concepto.clave}")
    val inicial = remember(concepto.clave) { borradorDeCobro(concepto.vigente) }
    var b by remember(concepto.clave) { mutableStateOf(inicial) }
    var intento by remember { mutableStateOf(false) }
    var preguntaHeredar by remember { mutableStateOf(false) }
    val faltas = if (intento) faltasDeCobro(b) else emptyMap()
    val existente = reglaQueSeCambia(concepto.clave, b, reglas)
    val cambiar: (BorradorDeCobro) -> Unit = { accion.limpiar(); b = it }

    HojaDeGestion(
        titulo = concepto.nombre,
        subtitulo = "Hoy: " + valorDeRegla(concepto.vigente),
        onCerrar = onCerrar,
        conCambios = b != inicial,
        fija = {
            MensajesDeAccion(accion)
            BotonBT(
                "Guardar cambios",
                {
                    intento = true
                    if (faltasDeCobro(b).isEmpty()) {
                        if (b == inicial) onCerrar()
                        else alcance.launch {
                            if (accion.correr { api.guardar(existente?.id, cuerpoDeCobro(concepto, b)) }) alTerminar("${concepto.nombre}: cambio guardado.")
                        }
                    }
                },
                cargando = accion.trabajando,
            )
            if (existente != null) {
                BotonBT("Volver al valor heredado", { preguntaHeredar = true }, estilo = EstiloBoton.Secundario, habilitado = !accion.trabajando)
            }
        },
    ) {
        V4Piel {
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                if (esPlataforma) {
                    ConEtiqueta("Dónde aplica") {
                        V4Segmentado(listOf("Mi organización", "Toda la plataforma"), if (b.enTodaLaPlataforma) 1 else 0, { cambiar(b.copy(enTodaLaPlataforma = it == 1)) }, Modifier.fillMaxWidth())
                    }
                }
                ConEtiqueta("Canal") {
                    val claves = listOf<String?>(null) + CANALES_DE_COBRO.map { it.first }
                    V4Segmentado(listOf("Todos") + CANALES_DE_COBRO.map { it.second }, claves.indexOf(b.canal).coerceAtLeast(0), { cambiar(b.copy(canal = claves[it])) }, Modifier.fillMaxWidth())
                }
                ConEtiqueta("Cómo se cobra") {
                    V4Segmentado(FormaDeCobro.entries.map { it.etiqueta }, b.forma.ordinal, { i ->
                        val forma = FormaDeCobro.entries[i]
                        val conUno = if (forma == FormaDeCobro.ESCALONES && b.escalones.isEmpty()) listOf(EscalonEscrito("", b.porcentaje, "0")) else b.escalones
                        cambiar(b.copy(forma = forma, escalones = conUno))
                    }, Modifier.fillMaxWidth())
                }
                if (b.forma == FormaDeCobro.ESCALONES) {
                    Escalones(b, faltas["escalones"], !accion.trabajando, cambiar)
                } else {
                    if (b.forma != FormaDeCobro.FIJO) CampoDeNumero(b.porcentaje, { cambiar(b.copy(porcentaje = it)) }, "Porcentaje", "%", error = faltas["porcentaje"])
                    if (b.forma != FormaDeCobro.PORCENTAJE) CampoDeNumero(b.fijo, { cambiar(b.copy(fijo = it)) }, "Monto fijo", "MXN", error = faltas["fijo"])
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        CampoDeNumero(b.minimo, { cambiar(b.copy(minimo = it)) }, "Mínimo", "MXN", Modifier.weight(1f), "Sin mínimo", faltas["minimo"])
                        CampoDeNumero(b.maximo, { cambiar(b.copy(maximo = it)) }, "Máximo", "MXN", Modifier.weight(1f), "Sin tope", faltas["maximo"])
                    }
                }
                CampoDeNumero(b.iva, { cambiar(b.copy(iva = it)) }, "IVA del cargo", "%", error = faltas["iva"])
            }
        }
        if (esDelComprador(concepto)) {
            FilaConInterruptor("Lo absorbe el promotor", null, b.loAbsorbeElPromotor, { cambiar(b.copy(loAbsorbeElPromotor = it)) }, habilitado = !accion.trabajando)
            FilaConInterruptor("El comprador lo elige", null, b.opcional, { cambiar(b.copy(opcional = it)) }, habilitado = !accion.trabajando)
        }
        FilaConInterruptor("Se devuelve si se cancela", null, b.seDevuelve, { cambiar(b.copy(seDevuelve = it)) }, habilitado = !accion.trabajando)
        V4Piel { ConEsteCambio(api, concepto, b) }
    }

    if (preguntaHeredar && existente != null) {
        ConfirmacionBT(
            titulo = "¿Volver al valor heredado?",
            mensaje = "Se apaga esta regla y vuelve a valer la del nivel de arriba.",
            textoAccion = "Volver",
            onConfirmar = {
                preguntaHeredar = false
                alcance.launch { if (accion.correr { api.volverALoHeredado(existente.id) }) alTerminar("${concepto.nombre}: vuelve al valor heredado.") }
            },
            onCancelar = { preguntaHeredar = false },
        )
    }
}

@Composable
private fun ConEtiqueta(etiqueta: String, contenido: @Composable () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(etiqueta, color = LocalV4.current.tx2, style = V4Letra.LabelStrong)
        contenido()
    }
}

@Composable
private fun Escalones(b: BorradorDeCobro, error: String?, habilitado: Boolean, cambiar: (BorradorDeCobro) -> Unit) {
    val c = LocalV4.current
    b.escalones.forEachIndexed { i, e ->
        val poner: (EscalonEscrito) -> Unit = { nuevo -> cambiar(b.copy(escalones = b.escalones.toMutableList().also { it[i] = nuevo })) }
        V4Tarjeta(relleno = PaddingValues(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Escalón ${i + 1}", color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                    if (b.escalones.size > 1) {
                        V4BotonIcono(V4Gl.X, "Quitar el escalón ${i + 1}", { cambiar(b.copy(escalones = b.escalones.filterIndexed { j, _ -> j != i })) }, tam = 48.dp)
                    }
                }
                CampoDeNumero(e.hasta, { poner(e.copy(hasta = it)) }, "Boletos de hasta", "MXN", marcador = "Sin tope")
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    CampoDeNumero(e.porcentaje, { poner(e.copy(porcentaje = it)) }, "Porcentaje", "%", Modifier.weight(1f))
                    CampoDeNumero(e.fijo, { poner(e.copy(fijo = it)) }, "Fijo", "MXN", Modifier.weight(1f))
                }
            }
        }
    }
    error?.let { Text(it, color = c.bad, style = V4Letra.Label) }
    BotonBT("Agregar escalón", { cambiar(b.copy(escalones = b.escalones + EscalonEscrito("", "10", "0"))) }, estilo = EstiloBoton.Secundario, habilitado = habilitado)
}

private val PRECIOS_DE_MUESTRA = listOf(150.0, 500.0, 1500.0)

/** Cuánto pagaría el comprador con el cambio sin guardar, en tres precios típicos. */
@Composable
private fun ConEsteCambio(api: CobrosApi, concepto: ConceptoDeCobro, b: BorradorDeCobro) {
    var totales by remember { mutableStateOf<List<Double>?>(null) }
    LaunchedEffect(b) {
        delay(350)
        if (faltasDeCobro(b).isNotEmpty()) {
            totales = null
            return@LaunchedEffect
        }
        totales = try {
            coroutineScope {
                PRECIOS_DE_MUESTRA.map { precio ->
                    async { api.simular(cuerpoDeSimulacion(precio, 1, b.canal ?: "WEB", "CARD", cuerpoDeCobro(concepto, b))).total }
                }.awaitAll()
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Throwable) {
            // Es una ayuda: si no se pudo calcular, no se enseña.
            null
        }
    }
    val lista = totales ?: return
    ConEtiqueta("Con este cambio, el comprador paga") {
        V4Tarjeta(relleno = PaddingValues(16.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                PRECIOS_DE_MUESTRA.forEachIndexed { i, precio -> Renglon("Boleto de ${Dinero.pesosAuto(precio)}", Dinero.pesosAuto(lista[i])) }
            }
        }
    }
}
