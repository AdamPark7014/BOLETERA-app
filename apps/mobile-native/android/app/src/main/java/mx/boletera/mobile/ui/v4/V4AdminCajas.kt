package mx.boletera.mobile.ui.v4

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.CajaAbierta
import mx.boletera.mobile.data.CajasApi
import mx.boletera.mobile.data.CajasLeidas
import mx.boletera.mobile.data.CorteDeCaja
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ReglasDelCorte
import mx.boletera.mobile.data.ResultadoDeCorte
import mx.boletera.mobile.data.VentaSinRed
import mx.boletera.mobile.data.cajaOlvidada
import mx.boletera.mobile.data.cajasDeSinRed
import mx.boletera.mobile.data.cajasEnPalabras
import mx.boletera.mobile.data.cuerpoDeReglas
import mx.boletera.mobile.data.diaDeCaja
import mx.boletera.mobile.data.horasEscritas
import mx.boletera.mobile.data.momentoDeCaja
import mx.boletera.mobile.data.notaValida
import mx.boletera.mobile.data.puedeCambiarCorteCiego
import mx.boletera.mobile.data.quienYDesde
import mx.boletera.mobile.data.resultadoDe
import mx.boletera.mobile.data.textoDeResultado
import mx.boletera.mobile.data.tiempoAbierta
import mx.boletera.mobile.data.umbralEscrito
import mx.boletera.mobile.data.ventasEnPalabras
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.barrasYTeclado

/*
 * «Cajas»: cuánto llevan las cajas abiertas, las ventas sin red que esperan decisión, los cortes y las reglas para cerrar turno. Se abre
 * desde Más (administración y gerencia) y desde el Perfil de la taquilla (supervisión). Las reglas viven en `data/Cajas.kt`.
 */

private const val MINUTO = 60_000L

@Composable
internal fun V4CajasPantalla(
    api: CajasApi,
    rol: String?,
    organizacionId: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val org = organizacionId.orEmpty()
    val carga = rememberCarga("cajas-$org", 0L, alSinSesion) {
        if (org.isEmpty()) throw ApiException(400, "Tu cuenta no tiene una organización asignada.")
        coroutineScope {
            val abiertas = async { api.abiertas(org) }
            val cortes = async { api.cortes(org) }
            val sinRed = async { api.sinRed(org) }
            val reglas = async { api.reglas() }
            CajasLeidas(abiertas.await(), cortes.await(), sinRed.await(), reglas.await())
        }
    }
    var corte by remember { mutableStateOf<CorteDeCaja?>(null) }
    var verSinRed by rememberSaveable { mutableStateOf(false) }
    var editaReglas by rememberSaveable { mutableStateOf(false) }
    var aviso by remember { mutableStateOf<String?>(null) }
    var ahora by remember { mutableLongStateOf(System.currentTimeMillis()) }
    BackHandler(onBack = onCerrar)
    // Las cajas siguen vendiendo mientras se miran: cada minuto se vuelve a leer, sin tapar nada.
    LaunchedEffect(Unit) {
        while (true) {
            delay(MINUTO)
            ahora = System.currentTimeMillis()
            carga.cargar()
        }
    }
    val dato = (carga.estado as? EstadoCarga.Listo)?.dato

    V4Tema(columna = false) {
        val c = LocalV4.current
        BoxWithConstraints(Modifier.fillMaxSize().background(c.bg).pointerInput(Unit) {}.barrasYTeclado()) {
            val dosColumnas = maxWidth >= 840.dp && LocalDensity.current.fontScale < 1.6f
            val ancho = Modifier.widthIn(max = if (dosColumnas) 1080.dp else 704.dp).fillMaxWidth()
            Column(Modifier.fillMaxSize()) {
                V4BarraAdmin("Cajas", onAtras = onCerrar) {
                    V4BotonIcono(V4Gl.ArrowClockwise, "Actualizar", {
                        ahora = System.currentTimeMillis()
                        alcance.launch { carga.cargar(conIndicador = true) }
                    })
                }
                PullTodo(
                    refrescando = carga.refrescando,
                    alJalar = {
                        ahora = System.currentTimeMillis()
                        alcance.launch { carga.cargar(conIndicador = true) }
                    },
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) {
                    Column(
                        Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        aviso?.let {
                            Text(
                                it, color = c.ok, style = V4Letra.Label,
                                modifier = ancho.clip(RoundedCornerShape(V4Dim.RSm)).background(c.okBg)
                                    .padding(horizontal = 14.dp, vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
                            )
                        }
                        when (val e = carga.estado) {
                            EstadoCarga.Cargando -> {
                                V4Esqueleto(ancho.height(98.dp), V4Dim.RXl)
                                repeat(3) { V4Esqueleto(ancho.height(146.dp), V4Dim.RLg) }
                            }
                            is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { carga.cargar() } })
                            is EstadoCarga.Listo -> {
                                e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                val d = e.dato
                                val sinRed: @Composable () -> Unit = { if (d.sinRed.isNotEmpty()) SinRed(d.sinRed) { aviso = null; verSinRed = true } }
                                val resto: @Composable () -> Unit = {
                                    Cortes(d.cortes) { corte = it }
                                    Reglas(d.reglas) { aviso = null; editaReglas = true }
                                }
                                if (dosColumnas) {
                                    Row(ancho, horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                                        Column(Modifier.weight(1.2f), verticalArrangement = Arrangement.spacedBy(12.dp)) { Abiertas(d, ahora) }
                                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(12.dp)) { sinRed(); resto() }
                                    }
                                } else {
                                    Column(ancho, verticalArrangement = Arrangement.spacedBy(12.dp)) { Abiertas(d, ahora, sinRed); resto() }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    corte?.let { HojaDeCorte(it, ahora) { corte = null } }
    if (verSinRed && dato != null) {
        HojaDeSinRed(api, org, dato.sinRed, ahora, alSinSesion, alAtender = { alcance.launch { carga.cargar() } }) { verSinRed = false }
    }
    if (editaReglas && dato != null) {
        HojaDeReglas(api, dato.reglas, puedeCambiarCorteCiego(rol), alSinSesion, {
            aviso = "Reglas guardadas."
            editaReglas = false
            alcance.launch { carga.cargar() }
        }) { editaReglas = false }
    }
}

// ───────────────────────── Cajas abiertas ─────────────────────────

@Composable
private fun Abiertas(d: CajasLeidas, ahora: Long, enMedio: @Composable () -> Unit = {}) {
    if (d.abiertas.isEmpty()) {
        enMedio()
        V4Estado(
            glifo = V4Gl.CheckCircleFill, titulo = "Ninguna caja abierta", detalle = "Cuando alguien abra turno, aquí ves cuánto lleva.", modulo = "taquilla",
        )
        return
    }
    val forma = RoundedCornerShape(V4Dim.RXl)
    Row(
        Modifier.fillMaxWidth().clip(forma).background(V4Negro)
            .then(if (LocalV4.current.oscuro) Modifier.border(1.dp, V4Oro.C700, forma) else Modifier)
            .padding(20.dp).semantics(mergeDescendants = true) {},
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) {
            Text(cajasEnPalabras(d.abiertas.size), color = Color.White.copy(alpha = 0.72f), style = V4Letra.Label)
            V4CifraQueCabe(FormatoEquipo.pesos(d.vendido), V4Oro.C200, estilo = V4Letra.FigL)
        }
        Text(ventasEnPalabras(d.ventas), color = Color.White.copy(alpha = 0.72f), style = V4Letra.Label, modifier = Modifier.padding(bottom = 6.dp))
    }
    enMedio()
    d.abiertas.forEach { TarjetaDeCaja(it, ahora) }
}

@Composable
private fun TarjetaDeCaja(caja: CajaAbierta, ahora: Long) {
    val c = LocalV4.current
    val olvidada = cajaOlvidada(caja.inicio, ahora)
    V4Tarjeta(Modifier.semantics(mergeDescendants = true) {}, relleno = PaddingValues(16.dp)) {
        val insignia: @Composable () -> Unit = { V4Insignia(tiempoAbierta(caja.inicio, ahora), if (olvidada) V4Tono.Atencion else V4Tono.Ok) }
        val letraGrande = LocalDensity.current.fontScale >= 1.3f
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            V4IconoModulo("taquilla", tam = 40.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(caja.caja, color = c.tx, style = V4Letra.Strong)
                Text(quienYDesde(caja, ahora), color = c.tx2, style = V4Letra.Meta)
            }
            if (!letraGrande) insignia()
        }
        if (letraGrande) Box(Modifier.padding(top = 8.dp)) { insignia() }
        if (olvidada) {
            Text("Quizá nadie la cerró.", color = c.warn, style = V4Letra.Label, modifier = Modifier.padding(top = 8.dp))
        }
        val datos = listOf(
            "Vendido" to FormatoEquipo.pesos(caja.vendido), "Ventas" to FormatoEquipo.entero(caja.ventas), "Fondo" to FormatoEquipo.pesos(caja.fondo),
        )
        if (letraGrande) {
            Column(Modifier.padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { datos.forEach { (t, v) -> Dato(t, v) } }
        } else {
            Row(Modifier.padding(top = 14.dp).height(IntrinsicSize.Min)) {
                datos.forEachIndexed { i, (titulo, valor) ->
                    if (i > 0) Box(Modifier.width(1.dp).fillMaxHeight().background(c.line))
                    Column(Modifier.weight(if (i == 0) 1.15f else 1f).padding(start = if (i > 0) 14.dp else 0.dp, end = 6.dp)) {
                        Text(titulo, color = c.tx2, style = V4Letra.Meta)
                        V4CifraQueCabe(valor, c.tx, estilo = V4Letra.FigS)
                    }
                }
            }
        }
    }
}

@Composable
private fun SinRed(lista: List<VentaSinRed>, onAbrir: () -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(onClick = onAbrir, etiquetaDeToque = "Revisar las ventas sin red", relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            V4Icono(V4Gl.WifiSlash, c.warn, tam = 22.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("${ventasEnPalabras(lista.size)} sin red por revisar", color = c.tx, style = V4Letra.Strong)
                cajasDeSinRed(lista).takeIf { it.isNotEmpty() }?.let { Text(it, color = c.tx2, style = V4Letra.Meta) }
            }
            V4Icono(V4Gl.CaretRight, c.tx3, tam = 16.dp)
        }
    }
}

// ───────────────────────── Cortes y reglas ─────────────────────────

private fun tonoDe(c: CorteDeCaja): V4Tono = when (resultadoDe(c)) {
    ResultadoDeCorte.CUADRO -> V4Tono.Ok
    ResultadoDeCorte.FALTAN -> V4Tono.Error
    ResultadoDeCorte.SOBRAN -> V4Tono.Atencion
    ResultadoDeCorte.SIN_CONTEO -> V4Tono.Neutro
}

@Composable
private fun Cortes(lista: List<CorteDeCaja>, onAbrir: (CorteDeCaja) -> Unit) {
    val c = LocalV4.current
    V4SeccionConCuenta("Cortes de caja", null, Modifier.padding(top = 12.dp))
    V4Tarjeta {
        if (lista.isEmpty()) Text("Todavía no hay cortes.", color = c.tx2, style = V4Letra.Body, modifier = Modifier.padding(20.dp))
        lista.forEachIndexed { i, corte ->
            if (i > 0) Box(Modifier.padding(horizontal = 16.dp)) { V4Linea() }
            Row(
                Modifier.fillMaxWidth().clickable(role = Role.Button, onClickLabel = "Ver el corte") { onAbrir(corte) }
                    .heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(corte.caja, color = c.tx, style = V4Letra.Strong)
                    Text(listOf(diaDeCaja(corte.fin), corte.cajero).filter { it.isNotEmpty() }.joinToString(" · "), color = c.tx2, style = V4Letra.Meta)
                }
                V4Insignia(textoDeResultado(corte), tonoDe(corte))
            }
        }
    }
}

@Composable
private fun Reglas(r: ReglasDelCorte, onCambiar: () -> Unit) {
    val c = LocalV4.current
    V4SeccionConCuenta("Reglas del corte", null, Modifier.padding(top = 12.dp))
    V4Tarjeta(onClick = onCambiar, etiquetaDeToque = "Cambiar las reglas") {
        listOf(
            "Pedir PIN si la diferencia pasa de" to FormatoEquipo.pesos(r.umbral),
            "Seguir vendiendo después de la hora" to "${r.horas} h",
            "Corte ciego" to if (r.ciego) "Sí" else "No",
        ).forEachIndexed { i, (titulo, valor) ->
            if (i > 0) Box(Modifier.padding(horizontal = 16.dp)) { V4Linea() }
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp).padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Text(titulo, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                Text(valor, color = c.tx, style = V4Letra.FigS)
                V4Icono(V4Gl.CaretRight, c.tx3, tam = 14.dp)
            }
        }
    }
}

// ───────────────────────── Hojas ─────────────────────────

@Composable
private fun Dato(titulo: String, valor: String, fuerte: Boolean = false) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(titulo, color = if (fuerte) c.tx else c.tx2, style = if (fuerte) V4Letra.Strong else V4Letra.Body, modifier = Modifier.weight(1f))
        Text(valor, color = c.tx, style = V4Letra.Strong, textAlign = TextAlign.End)
    }
}

@Composable
private fun Cuenta(titulo: String, contenido: @Composable () -> Unit) {
    Text(titulo, color = LocalV4.current.tx, style = V4Letra.Section, modifier = Modifier.padding(top = 20.dp, bottom = 10.dp))
    V4Tarjeta(relleno = PaddingValues(16.dp)) { Column(verticalArrangement = Arrangement.spacedBy(12.dp)) { contenido() } }
}

private fun pesosO(v: Double?): String = v?.let { FormatoEquipo.pesos(it) } ?: "Sin dato"

@Composable
private fun HojaDeCorte(corte: CorteDeCaja, ahora: Long, onCerrar: () -> Unit) {
    val turno = listOf(momentoDeCaja(corte.inicio, ahora), momentoDeCaja(corte.fin, ahora)).filter { it.isNotEmpty() }.joinToString(" a ")
    HojaDeGestion(titulo = corte.caja, subtitulo = listOf(corte.cajero, turno).filter { it.isNotEmpty() }.joinToString(" · "), onCerrar = onCerrar) {
        V4Piel {
            Column {
                V4Insignia(textoDeResultado(corte), tonoDe(corte))
                Cuenta("Cuenta del efectivo") {
                    Dato("Fondo", pesosO(corte.fondo))
                    Dato("Efectivo vendido", pesosO(corte.efectivo))
                    Dato("Retiros", corte.retiros?.let { if (it > 0) "−${FormatoEquipo.pesos(it)}" else FormatoEquipo.pesos(it) } ?: "Sin dato")
                    V4Linea()
                    Dato("Debía haber", pesosO(corte.esperado), fuerte = true)
                    Dato("Se contó", pesosO(corte.contado), fuerte = true)
                }
                Cuenta("Vendido") {
                    corte.porMetodo.forEach { (metodo, monto) -> Dato(metodo, FormatoEquipo.pesos(monto)) }
                    if (corte.porMetodo.isNotEmpty()) V4Linea()
                    Dato(corte.operaciones?.let(::ventasEnPalabras) ?: "Total", pesosO(corte.vendido), fuerte = true)
                }
                if (corte.sinRegistrar != null || corte.subieronDespues != null || corte.devueltas != null || corte.motivo != null) {
                    Cuenta("Ventas sin red") {
                        corte.sinRegistrar?.let { (n, monto) -> Dato("Sin registrar al cerrar ($n)", FormatoEquipo.pesos(monto)) }
                        corte.subieronDespues?.let { (n, monto) -> Dato("Subieron después ($n), en efectivo", FormatoEquipo.pesos(monto)) }
                        corte.devueltas?.let { (n, monto) -> Dato("Devueltas o anuladas ($n)", FormatoEquipo.pesos(monto)) }
                        corte.motivo?.let { Text("Motivo del cierre: $it", color = LocalV4.current.tx2, style = V4Letra.Body) }
                    }
                }
            }
        }
    }
}

@Composable
private fun HojaDeSinRed(
    api: CajasApi,
    org: String,
    lista: List<VentaSinRed>,
    ahora: Long,
    alSinSesion: () -> Unit,
    alAtender: () -> Unit,
    onCerrar: () -> Unit,
) {
    val accion = rememberAccionEnHoja(alSinSesion, "sin-red")
    val alcance = rememberCoroutineScope()
    var abierta by rememberSaveable { mutableStateOf<String?>(null) }
    var nota by rememberSaveable { mutableStateOf("") }
    // Las que ya se anotaron se quitan aquí mismo, sin esperar a que se vuelva a leer la lista.
    var atendidas by remember { mutableStateOf(emptySet<String>()) }
    val quedan = lista.filter { it.id !in atendidas }
    HojaDeGestion(titulo = "Ventas sin red", subtitulo = "Se cobraron y el servidor no las tiene.", onCerrar = onCerrar, conCambios = nota.isNotBlank()) {
        V4Piel {
            val c = LocalV4.current
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                if (quedan.isEmpty()) Text("Ya no queda ninguna por revisar.", color = c.tx2, style = V4Letra.Body)
                quedan.forEach { v ->
                    V4Tarjeta(relleno = PaddingValues(16.dp)) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Text(v.cliente ?: v.forma, color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                            Text(FormatoEquipo.pesos(v.total), color = c.tx, style = V4Letra.FigS)
                        }
                        listOfNotNull(
                            listOfNotNull(v.forma.takeIf { v.cliente != null }, v.detalle).joinToString(" · ").takeIf { it.isNotEmpty() },
                            listOfNotNull(v.caja, v.cajero, momentoDeCaja(v.creada, ahora).takeIf { it.isNotEmpty() }).joinToString(" · ").takeIf { it.isNotEmpty() },
                        ).forEach { Text(it, color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(top = 4.dp)) }
                        v.razon?.let { Text(it, color = c.warn, style = V4Letra.Label, modifier = Modifier.padding(top = 8.dp)) }
                        if (abierta == v.id) {
                            V4Campo(
                                nota, { nota = it; accion.limpiar() }, "Qué hiciste con ella", Modifier.padding(top = 14.dp),
                                marcador = "Devolví el dinero, la registré aparte…", error = accion.error, unaLinea = false,
                                teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                            )
                            V4Boton(
                                "Guardar",
                                {
                                    alcance.launch {
                                        if (accion.correr { api.atender(org, v.id, nota) }) {
                                            atendidas = atendidas + v.id
                                            abierta = null
                                            nota = ""
                                            alAtender()
                                        }
                                    }
                                },
                                Modifier.padding(top = 12.dp), habilitado = notaValida(nota), cargando = accion.trabajando,
                            )
                        } else {
                            V4Boton(
                                "Ya la atendí", { abierta = v.id; nota = ""; accion.limpiar() }, Modifier.padding(top = 12.dp),
                                estilo = V4EstiloBoton.Secundario, habilitado = !accion.trabajando, alto = 48.dp,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HojaDeReglas(
    api: CajasApi,
    antes: ReglasDelCorte,
    cambiaCiego: Boolean,
    alSinSesion: () -> Unit,
    alTerminar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val accion = rememberAccionEnHoja(alSinSesion, "reglas")
    val alcance = rememberCoroutineScope()
    // Lo que había al abrir: la lectura de cada minuto no cambia lo que se está escribiendo.
    val inicial = remember { antes }
    var umbral by rememberSaveable { mutableStateOf(inicial.umbral.let { if (it == Math.rint(it)) it.toLong().toString() else it.toString() }) }
    var horas by rememberSaveable { mutableStateOf(inicial.horas.toString()) }
    var ciego by rememberSaveable { mutableStateOf(inicial.ciego) }
    val u = umbralEscrito(umbral)
    val h = horasEscritas(horas)
    val cuerpo = if (u != null && h != null) cuerpoDeReglas(inicial, ReglasDelCorte(u, h, ciego)) else null
    HojaDeGestion(
        titulo = "Reglas del corte", subtitulo = "Valen para todas las cajas.", onCerrar = onCerrar, conCambios = cuerpo != null,
        fija = {
            V4Piel {
                accion.error?.let { Text(it, color = LocalV4.current.bad, style = V4Letra.Label, modifier = Modifier.padding(bottom = 10.dp)) }
                V4Boton(
                    "Guardar cambios", { cuerpo?.let { alcance.launch { if (accion.correr { api.guardarReglas(it) }) alTerminar() } } },
                    habilitado = cuerpo != null, cargando = accion.trabajando,
                )
            }
        },
    ) {
        V4Piel {
            val c = LocalV4.current
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                V4Campo(
                    umbral, { umbral = it; accion.limpiar() }, "Pedir PIN si la diferencia pasa de", marcador = "50",
                    error = if (umbral.isNotBlank() && u == null) "Escribe un monto en pesos, por ejemplo 50." else null,
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                )
                V4Campo(
                    horas, { horas = it; accion.limpiar() }, "Horas para seguir vendiendo después de la hora", marcador = "12",
                    error = if (horas.isNotBlank() && h == null) "Escribe de 1 a 168 horas." else null,
                    teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
                )
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp)
                        .toggleable(ciego, enabled = cambiaCiego, role = Role.Switch) { ciego = it; accion.limpiar() },
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("Corte ciego", color = c.tx, style = V4Letra.Strong)
                        Text(
                            if (cambiaCiego) "La caja cuenta sin ver cuánto debería haber." else "Solo un administrador lo cambia.",
                            color = c.tx2, style = V4Letra.Meta,
                        )
                    }
                    Switch(
                        checked = ciego, onCheckedChange = null, enabled = cambiaCiego,
                        colors = SwitchDefaults.colors(
                            checkedTrackColor = c.ok, checkedThumbColor = Color.White, checkedBorderColor = c.ok,
                            uncheckedTrackColor = c.bg2, uncheckedThumbColor = c.tx3, uncheckedBorderColor = c.line2,
                        ),
                    )
                }
            }
        }
    }
}
