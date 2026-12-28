package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material.icons.outlined.Savings
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.V4FilaDeCifra
import androidx.compose.foundation.border
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow

/** Corte: lo que lleva el turno y el cierre con el efectivo contado. */
@Composable
internal fun CorteScreen(vm: TaquillaViewModel, enLinea: Boolean = true) {
    // Al entrar y cada 30 s mientras se ve: el corte tiene que reflejar las ventas de ahora.
    LaunchedEffect(vm.turno?.sessionId) {
        while (true) {
            vm.cargarResumen()
            delay(30_000)
        }
    }
    when (val r = vm.resumen) {
        CargaPersonal.Cargando -> ConPorRevisar(vm) { EstadoCargando(texto = "Calculando el corte…", onReintentar = vm::cargarResumen) }
        is CargaPersonal.Falla -> ConPorRevisar(vm) { EstadoError(r.error.mensaje, r.error.sinSenal, vm::cargarResumen) }
        is CargaPersonal.Listo -> ResumenDelTurno(vm, r.datos, enLinea)
    }
    if (vm.hojaCierre) (vm.resumen as? CargaPersonal.Listo)?.datos?.let { HojaDeCierre(vm, it) }
    if (vm.hojaRetiro) HojaDeRetiro(vm)
}

/**
 * Sin el resumen del turno (calculando o sin señal) las ventas «por revisar» siguen a la vista: ya están cobradas al cliente y no
 * dependen de que el corte cargue.
 */
@Composable
private fun ConPorRevisar(vm: TaquillaViewModel, estado: @Composable () -> Unit) {
    val hayDeTerminal = vm.cobrosAnotados.isNotEmpty() || vm.sinRegistrarSoloEnServidor.isNotEmpty() ||
        casosDelCorte(vm.devolucionesDelCorte, vm.turno?.sessionId).isNotEmpty() || vm.faltaSegunServidor.isNotEmpty()
    if (vm.porRevisar == 0 && !hayDeTerminal) {
        estado()
        return
    }
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(Modifier.widthIn(max = 720.dp).fillMaxHeight().verticalScroll(rememberScrollState()).padding(16.dp)) {
            SeccionPorRevisar(vm)
            SeccionDeTerminal(vm)
            Spacer(Modifier.height(16.dp))
            Box(Modifier.fillMaxWidth().height(320.dp)) { estado() }
        }
    }
}

@Composable
private fun ResumenDelTurno(vm: TaquillaViewModel, r: PosResumen, enLinea: Boolean) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val inicio = r.inicio ?: vm.turno?.inicio
    val duracion = duracionDeTurnoLargo(inicio)
    val largo = duracion != null
    // En tablet el corte no se estira de lado a lado: ancho máximo y centrado; en dos paneles (tableta o teléfono acostado)
    // las cifras y las acciones van a la izquierda y las últimas ventas a la derecha.
    // En dos paneles (tableta o teléfono acostado) cada columna se desplaza por su cuenta bajo la cabecera fija: antes, al bajar la
    // lista de ventas de la derecha, la izquierda se quedaba en blanco (A6-TAQUILLA-28).
    // La tableta VERTICAL no lleva dos paneles: cada uno quedaba de ~300 dp y todo se partía («Total vendido», «Retirar efectivo»,
    // el folio). Ahí va una sola columna a todo el ancho y «Últimas ventas» debajo, como en el teléfono (Adam, 21-12-2026).
    val dosPaneles = disp.corteDosPaneles
    val desplazamiento = rememberScrollState()
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
    Column(
        Modifier
            .widthIn(max = if (dosPaneles) 1100.dp else 720.dp)
            .fillMaxHeight()
            .then(if (dosPaneles) Modifier else Modifier.verticalScroll(desplazamiento))
            .padding(16.dp),
    ) {
        val c = LocalV4.current
        // «Turno desde las 11:22» si es de hoy; con fecha y la duración real si no (ámbar desde las 12 horas). El botón de actualizar
        // ya no ocupa este renglón: vive en la cabecera, a la derecha del título «Corte» (BotonActualizarCorte).
        Box(Modifier.fillMaxWidth()) {
            ConLetraAcotada {
                V4Insignia(
                    etiquetaDeTurno(inicio) + (duracionDeTurno(inicio)?.let { " · lleva $it" } ?: ""),
                    if (largo || !esDeHoyEnMexico(inicio)) V4Tono.Atencion else V4Tono.Ok,
                )
            }
        }
        // Sin señal: se ve el último dato, con su sello (TQ-A4-19).
        if (!enLinea) {
            Spacer(Modifier.height(8.dp))
            Row(
                Modifier.fillMaxWidth().clip(RoundedCornerShape(V4Dim.RSm)).background(c.warnBg).padding(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                V4Icono(V4GlEquipo.CloudSlashBold, c.warn, tam = 22.dp)
                Spacer(Modifier.width(10.dp))
                Text(
                    "Sin señal: es el último dato${vm.resumenCargadoMs?.let { " (de las " + FormatoEquipo.horaMx24(it) + ")" } ?: ""}. Se actualiza al volver la señal.",
                    color = c.tx,
                    style = V4Letra.Strong.copy(fontSize = 15.sp, lineHeight = 21.sp),
                    modifier = Modifier.weight(1f),
                )
            }
        }
        Spacer(Modifier.height(12.dp))

        val cifras: @Composable ColumnScope.() -> Unit = {
            // Lo primero que se lee: las ventas «por revisar» (el servidor no las aceptó y el cliente ya pagó) y, con ellas, el aviso de
            // las que siguen «por enviar». Ninguna deja cerrar el turno como si todo estuviera en orden.
            if (vm.porRevisar > 0) {
                SeccionPorRevisar(vm)
                Spacer(Modifier.height(16.dp))
            }
            SeccionDeTerminal(vm)
            if (vm.pendientes > 0) {
                Texto(VentaSinSenal.textoNoCerrar(vm.pendientes), color = piel.aviso, peso = FontWeight.SemiBold)
                Spacer(Modifier.height(8.dp))
                BotonContorno("Enviar ahora", onClick = { vm.enviarPendientes() }, habilitado = !vm.enviandoPendientes, color = piel.aviso, icono = Ph.ArrowsClockwise)
                Spacer(Modifier.height(16.dp))
            }
            // Lo más importante: cuánto efectivo debe haber en la caja (la tarjeta oscura del diseño, con la cifra en champaña).
            val oscuro = c.oscuro
            val fondoHeroe = if (oscuro) c.card2 else c.ink
            val letraHeroe = if (oscuro) c.tx else c.onInk
            val letraSuave = if (oscuro) c.tx2 else c.onInk.copy(alpha = 0.72f)
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(V4Dim.RXl))
                    .background(fondoHeroe)
                    .padding(horizontal = 20.dp, vertical = 18.dp),
            ) {
                Text("Efectivo que debe haber en caja", color = letraSuave, style = V4Letra.Label.copy(fontSize = 15.sp))
                // La cifra que importa va en champaña y grande; baja de tamaño sola si no cabe (Monto).
                ConLetraAcotada { Monto(dinero(r.efectivoEsperado), tamano = 48.sp, color = V4Oro.C300, modifier = Modifier.fillMaxWidth()) }
                Spacer(Modifier.height(10.dp))
                // Cada renglón separado por un filete, como en el diseño (54).
                val filete = letraSuave.copy(alpha = 0.22f)
                Box(Modifier.fillMaxWidth().height(1.dp).background(filete))
                FilaEnHeroe("Fondo inicial", dinero(r.fondo), letraSuave, letraHeroe)
                Box(Modifier.fillMaxWidth().height(1.dp).background(filete))
                FilaEnHeroe("Ventas en efectivo", dinero(r.efectivo), letraSuave, letraHeroe)
                if (r.efectivoSinBoleto > 0.004) {
                    Box(Modifier.fillMaxWidth().height(1.dp).background(filete))
                    FilaEnHeroe(CobroConTerminal.EFECTIVO_SIN_BOLETO, dinero(r.efectivoSinBoleto), letraSuave, letraHeroe)
                }
                if (r.devueltoEnCaja > 0.004) {
                    Box(Modifier.fillMaxWidth().height(1.dp).background(filete))
                    FilaEnHeroe(CobroConTerminal.DEVUELTO_DEL_CAJON, dinero(r.devueltoEnCaja), letraSuave, letraHeroe)
                }
                if (r.devolucionesSinPin > 0) {
                    Box(Modifier.fillMaxWidth().height(1.dp).background(filete))
                    FilaEnHeroe(CobroConTerminal.DEVOLUCIONES_SIN_PIN, r.devolucionesSinPin.toString(), letraSuave, letraHeroe)
                }
                if (r.retiros > 0.004) {
                    Box(Modifier.fillMaxWidth().height(1.dp).background(filete))
                    FilaEnHeroe("Retiros", "−" + dinero(r.retiros), letraSuave, if (oscuro) c.warn else V4Oro.C300)
                }
            }
            Spacer(Modifier.height(14.dp))
            // Total vendido (diseño 54): la etiqueta a la izquierda y la cifra a la derecha, la barra efectivo/tarjeta, cada método con su
            // punto de color y, abajo, cortesías y ventas por enviar con el ícono de su módulo.
            V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 18.dp, vertical = 16.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Total vendido", color = c.tx2, style = V4Letra.Label.copy(fontSize = 15.sp))
                        Text(
                            if (r.transacciones == 1) "1 venta" else "${r.transacciones} ventas",
                            color = c.tx3,
                            style = V4Letra.Meta.copy(fontSize = 14.sp),
                        )
                    }
                    Spacer(Modifier.width(10.dp))
                    ConLetraAcotada { Monto(dinero(r.ventaTotal), tamano = 32.sp, color = c.tx, alineacion = TextAlign.End, modifier = Modifier.weight(1.4f)) }
                }
                Spacer(Modifier.height(12.dp))
                BarraDeMetodos(r.efectivo, r.tarjeta)
                Spacer(Modifier.height(12.dp))
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    LeyendaDeMetodo("Efectivo", dinero(r.efectivo), c.ok, Modifier.weight(1f))
                    LeyendaDeMetodo("Ventas con tarjeta", dinero(r.tarjeta), c.info, Modifier.weight(1f))
                }
                Spacer(Modifier.height(12.dp))
                V4Linea()
                Spacer(Modifier.height(12.dp))
                // En la columna angosta de la tableta vertical, «Cortesías» y «Por enviar» lado a lado partían la palabra («Cortes / ías»):
                // con menos de 320 dp van uno sobre otro, cada uno a todo el ancho.
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val colorEnviar = if (vm.pendientes > 0) c.warn else c.tx
                    // El mínimo crece con la letra: con la del sistema al doble, en teléfono también se partía.
                    if (maxWidth >= 320.dp * LocalDensity.current.fontScale.coerceAtLeast(1f)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            ConteoConIcono("cortesia", "Cortesías", r.cortesias.toString(), c.tx, Modifier.weight(1f))
                            ConteoConIcono("entregar", "Por enviar", vm.pendientes.toString(), colorEnviar, Modifier.weight(1f))
                        }
                    } else {
                        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            ConteoConIcono("cortesia", "Cortesías", r.cortesias.toString(), c.tx, Modifier.fillMaxWidth())
                            ConteoConIcono("entregar", "Por enviar", vm.pendientes.toString(), colorEnviar, Modifier.fillMaxWidth())
                        }
                    }
                }
            }
            Spacer(Modifier.height(14.dp))
            // Las acciones, DESPUÉS de las cifras (diseño 54): «Cerrar turno» se toca con el total a la vista; «Retirar efectivo» (pide
            // el PIN del gerente) es lo menos común y va en secundario a su izquierda.
            val apiladas = LocalDensity.current.fontScale >= 1.3f
            val retirar: @Composable (Modifier) -> Unit = { m ->
                BotonContorno("Retirar efectivo", onClick = vm::abrirRetiro, modifier = m, alto = AlturaBotonPrincipal, relleno = true)
            }
            val cerrar: @Composable (Modifier) -> Unit = { m ->
                BotonGrande(
                    "Cerrar turno",
                    onClick = vm::abrirCierre,
                    // Con ventas sin enviar o por revisar el efectivo no cuadra con el servidor: primero se envían o se resuelven (T5).
                    habilitado = vm.pendientes == 0 && vm.porRevisar == 0,
                    alto = AlturaBotonPrincipal,
                    modifier = m,
                )
            }
            if (apiladas) {
                cerrar(Modifier.fillMaxWidth())
                Spacer(Modifier.height(10.dp))
                retirar(Modifier.fillMaxWidth())
            } else {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    retirar(Modifier.weight(1f))
                    cerrar(Modifier.weight(1f))
                }
            }
        }
        val ventas: @Composable ColumnScope.() -> Unit = {
            Text("Últimas ventas", color = c.tx, style = V4Letra.Section.copy(fontSize = 20.sp, lineHeight = 26.sp))
            Spacer(Modifier.height(8.dp))
            if (r.recientes.isEmpty()) {
                Text("Todavía no hay ventas en este turno.", color = c.tx2, style = V4Letra.Body)
            } else {
                V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
                    r.recientes.forEachIndexed { i, v ->
                        if (i > 0) V4Linea()
                        FilaDeVentaReciente(vm, v)
                    }
                }
            }
        }
        if (dosPaneles) {
            Row(Modifier.weight(1f).fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), content = cifras)
                Column(Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()), content = ventas)
            }
        } else {
            cifras()
            Spacer(Modifier.height(16.dp))
            ventas()
        }
        Spacer(Modifier.height(12.dp))
    }
    }
}

/**
 * Los casos de devolución que el Corte enseña: los que siguen abiertos (por devolver o con el gerente) y los que falta avisar al
 * servidor, de cualquier turno, y los devueltos en este turno.
 */
internal fun casosDelCorte(todos: List<DevolucionPendiente>, sessionId: String?): List<DevolucionPendiente> =
    todos.filter {
        it.devueltoIso == null || it.porAvisar || it.porRegistrar != null || (sessionId != null && it.sessionId == sessionId)
    }

/** «Devuelto · ref. 991», «Lo resuelve el gerente» o «Por devolver». */
internal fun estadoDeDevolucion(d: DevolucionPendiente): String = when {
    d.devueltoIso != null -> "Devuelto" + d.referenciaDevolucion?.let { " · ref. $it" }.orEmpty() +
        d.montoDelCajon?.takeIf { it > 0.004 }?.let { " · del cajón ${dinero(it)}" }.orEmpty() +
        if (d.porAvisar || d.porRegistrar != null) " · falta registrar la devolución" else ""
    d.paraGerente -> "Lo resuelve el gerente"
    else -> "Por devolver"
}

/** Cobros con terminal que no quedaron como venta normal: anotados sin registrar y devoluciones. */
@Composable
private fun SeccionDeTerminal(vm: TaquillaViewModel) {
    val c = LocalV4.current
    val anotados = vm.cobrosAnotados
    val casos = casosDelCorte(vm.devolucionesDelCorte, vm.turno?.sessionId)
    val delServidor = vm.sinRegistrarSoloEnServidor
    val falta = vm.faltaSegunServidor
    val sinRegistrar = vm.porRegistrarSoloEnServidor
    val resumen = (vm.resumen as? CargaPersonal.Listo)?.datos
    // El renglón del API manda; lo de este teléfono que aún no sube solo se cuenta cuando el API no lo trae.
    val delApi = resumen?.takeIf { it.devolucionesPorRegistrar > 0.004 }
    val delTelefono = casos.count { it.porAvisar || it.porRegistrar != null }
    if (anotados.isEmpty() && casos.isEmpty() && delServidor.isEmpty() && falta.isEmpty() && sinRegistrar.isEmpty() &&
        delApi == null
    ) {
        return
    }
    Text("Cobros con terminal", color = c.tx, style = V4Letra.Section.copy(fontSize = 20.sp, lineHeight = 26.sp))
    Spacer(Modifier.height(8.dp))
    if (delApi != null) {
        Texto(
            CobroConTerminal.porRegistrarConImporte(delApi.devolucionesPorRegistrarCuantas, dinero(delApi.devolucionesPorRegistrar)),
            peso = FontWeight.Bold,
        )
        Spacer(Modifier.height(8.dp))
    } else if (delTelefono > 0) {
        Texto(CobroConTerminal.porRegistrar(delTelefono), peso = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
    }
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 16.dp, vertical = 4.dp)) {
        anotados.forEachIndexed { i, cobro ->
            if (i > 0) V4Linea()
            Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
                Texto("${dinero(cobro.total)} · por registrar", peso = FontWeight.Bold)
                if (cobro.efectivo > 0.004) Texto("Tarjeta ${dinero(cobro.tarjeta)} · efectivo ${dinero(cobro.efectivo)}", color = c.tx2)
                Texto(cobro.resumen.lugares, color = c.tx2)
                Texto(CobroConTerminal.referenciaDe(cobro.referencia, cobro.motivo), color = c.tx2)
            }
        }
        // Las que el servidor tiene sin registrar y este teléfono no guarda.
        delServidor.forEachIndexed { i, v ->
            if (i > 0 || anotados.isNotEmpty()) V4Linea()
            Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
                Texto("${v.monto?.let(::dinero) ?: CobroConTerminal.MONTO_POR_CONFIRMAR} · por registrar", peso = FontWeight.Bold)
                Texto(CobroConTerminal.referenciaDe(v.referencia, v.motivo), color = c.tx2)
            }
        }
        casos.forEachIndexed { i, d ->
            if (i > 0 || anotados.isNotEmpty() || delServidor.isNotEmpty()) V4Linea()
            Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
                val cifra = if (d.montoPorConfirmar) CobroConTerminal.MONTO_POR_CONFIRMAR else dinero(d.monto)
                Texto("$cifra · ${estadoDeDevolucion(d)}", peso = FontWeight.Bold)
                d.lugares?.let { Texto(it, color = c.tx2) }
                d.referencia?.let { Texto("Referencia de la terminal: $it", color = c.tx2) }
                d.motivo?.let { Texto(it, color = c.tx2) }
                if (d.paraGerente && d.devueltoIso == null && d.motivo != CobroConTerminal.SIN_COBRO &&
                    d.motivo != CobroConTerminal.REGISTRADA_NO_DEVUELVAS
                ) {
                    Spacer(Modifier.height(8.dp))
                    BotonContorno("Anotar devolución", { vm.retomarDevolucion(d.id) })
                }
                if (vm.faltaAvisarConPin(d)) AvisarAlServidor(vm, d.id)
            }
        }
        falta.forEachIndexed { i, v ->
            if (i > 0 || anotados.isNotEmpty() || delServidor.isNotEmpty() || casos.isNotEmpty()) V4Linea()
            Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
                Texto(CobroConTerminal.todaviaFalta(dinero(v.porDevolver ?: 0.0)), peso = FontWeight.Bold)
                v.referencia?.let { Texto("Referencia de la terminal: $it", color = c.tx2) }
            }
        }
        sinRegistrar.forEachIndexed { i, v ->
            if (i > 0 || anotados.isNotEmpty() || delServidor.isNotEmpty() || casos.isNotEmpty() || falta.isNotEmpty()) V4Linea()
            Column(Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
                Texto(CobroConTerminal.devueltoSinRegistrar(dinero(v.porRegistrar)), peso = FontWeight.Bold)
                v.referencia?.let { Texto("Referencia de la terminal: $it", color = c.tx2) }
                RegistrarEnCaja(vm, v.clientSaleId)
            }
        }
    }
    if (vm.sinRegistrarAlCerrar > 0) {
        Spacer(Modifier.height(8.dp))
        Texto(CobroConTerminal.QUEDA_ANOTADO, color = c.tx2)
    }
    if (anotados.isNotEmpty()) {
        Spacer(Modifier.height(8.dp))
        Texto(CobroConTerminal.SIN_REGISTRAR_NO_SALEN, color = c.tx2)
        Spacer(Modifier.height(8.dp))
        BotonContorno(CobroConTerminal.REINTENTAR_AHORA, { vm.registrarAnotados() })
    }
    Spacer(Modifier.height(16.dp))
}

/** «Registrar devolución» de una venta que solo el API tiene pendiente. */
@Composable
private fun RegistrarEnCaja(vm: TaquillaViewModel, clientSaleId: String) {
    FormaDeRegistrar(vm, clientSaleId) { motivo, pin -> vm.registrarEnCaja(clientSaleId, motivo, pin) }
}

/** Lo ya devuelto que falta registrar: motivo y PIN de gerente, sin volver a entregar dinero. */
@Composable
private fun AvisarAlServidor(vm: TaquillaViewModel, id: String) {
    FormaDeRegistrar(vm, id) { motivo, pin -> vm.avisarConPin(id, motivo, pin) }
}

@Composable
private fun FormaDeRegistrar(vm: TaquillaViewModel, id: String, registrar: (String, String) -> Unit) {
    var abierto by rememberSaveable(id) { mutableStateOf(false) }
    var motivo by rememberSaveable(id) { mutableStateOf("") }
    // El PIN solo vive mientras el campo está a la vista.
    var pin by remember(id) { mutableStateOf("") }
    Spacer(Modifier.height(8.dp))
    if (!abierto) {
        BotonContorno(CobroConTerminal.REGISTRAR_DEVOLUCION, { abierto = true })
        return
    }
    Texto(CobroConTerminal.FALTA_REGISTRAR_DETALLE, color = LocalV4.current.tx2)
    Spacer(Modifier.height(8.dp))
    CampoDeAutorizacion(valor = motivo, onCambio = { motivo = it.take(80) }, etiqueta = "Motivo", teclado = KeyboardType.Text)
    Spacer(Modifier.height(8.dp))
    CampoDeAutorizacion(
        valor = pin,
        onCambio = { pin = it.filter(Char::isDigit).take(8) },
        etiqueta = "PIN de gerente",
        teclado = KeyboardType.NumberPassword,
        oculto = true,
    )
    vm.errorDevolver?.let { Texto(it, color = LocalV4.current.bad, peso = FontWeight.SemiBold) }
    Spacer(Modifier.height(8.dp))
    BotonContorno(CobroConTerminal.REGISTRAR_DEVOLUCION, { registrar(motivo, pin) })
}

/** «Actualizar el corte»: el círculo de 48 dp que va en la cabecera, a la derecha del título (no en un renglón propio). */
@Composable
internal fun BotonActualizarCorte(vm: TaquillaViewModel) {
    val c = LocalV4.current
    Box(
        Modifier
            .size(48.dp)
            .clip(CircleShape)
            .background(c.card)
            .border(1.dp, c.line2, CircleShape)
            .tocable("Actualizar el corte", true, vm::cargarResumen),
        contentAlignment = Alignment.Center,
    ) {
        V4Icono(V4GlEquipo.ArrowClockwiseBold, c.tx, tam = 22.dp, descripcion = "Actualizar")
    }
}

/**
 * Una venta del turno: folio y detalle a la izquierda y el importe a la derecha. Con letra grande el importe baja
 * debajo del folio en vez de encimarlo (TQ-A4-18). El folio nunca se corta: parte en dos líneas si hace falta.
 */
@Composable
private fun FilaDeVentaReciente(vm: TaquillaViewModel, v: PosVentaReciente) {
    val c = LocalV4.current
    // Diseño 54: «2 boletos» arriba y «21:36 · Efectivo» debajo, con el ícono del método; el folio queda en una línea chica.
    // Con la zona del API: «2 × Platea baja»; con varias, «3 boletos» y los nombres en el detalle; sin ella, como siempre.
    val titulo = tituloDeVentaReciente(v)
    val metodo = etiquetaDeMetodoDeVenta(v, vm.mixtoDe(v.orderId))
    val detalle = listOfNotNull(
        zonasDeVenta(v),
        milisDeIso(v.creada)?.let { FormatoEquipo.horaMx24(it) },
        metodo,
        vm.referenciaDe(v.orderId)?.let { "ref. $it" },
    ).joinToString(" · ")
    val claveMetodo = when {
        v.cortesia -> "cortesia"
        v.metodo == "CARD" -> "tarjeta"
        else -> if (metodo?.contains("Mixto") == true) "mixto" else "efectivo"
    }
    // T3/T4: tocar una venta abre qué hacer con ella (reenviar sus boletos o anularla con el PIN del gerente).
    val alTocar = Modifier
        .fillMaxWidth()
        .heightIn(min = 56.dp)
        .clickable(role = Role.Button, onClickLabel = "Ver la venta ${v.folio}") { vm.elegirVenta(v) }
        .padding(vertical = 10.dp)
    if (LocalDensity.current.fontScale > 1.3f) {
        Column(alTocar) {
            Text(titulo, color = c.tx, style = V4Letra.Strong)
            Text(detalle, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp))
            Folio(v.folio, Modifier.fillMaxWidth(), tamano = 13.sp, color = c.tx3, peso = FontWeight.Normal)
            Monto(dinero(v.total), tamano = 22.sp)
        }
    } else {
        Row(alTocar, verticalAlignment = Alignment.CenterVertically) {
            mx.boletera.mobile.ui.v4.V4IconoModulo(claveMetodo, tam = 44.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(titulo, color = c.tx, style = V4Letra.Strong, maxLines = 1, overflow = TextOverflow.Ellipsis)
                // Sin tope de renglones: con letra grande se perdía lo cobrado con tarjeta de una venta mixta («$100 ef. + $900…»).
                Text(detalle, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp))
                Folio(v.folio, Modifier.fillMaxWidth(), tamano = 13.sp, color = c.tx3, peso = FontWeight.Normal)
            }
            Spacer(Modifier.width(10.dp))
            Monto(dinero(v.total), tamano = 22.sp)
        }
    }
}

/** Un método de pago de «Total vendido»: su punto de color (el mismo de la barra), el nombre y lo que sumó. */
@Composable
private fun LeyendaDeMetodo(etiqueta: String, valor: String, punto: androidx.compose.ui.graphics.Color, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Row(modifier, verticalAlignment = Alignment.Top) {
        Box(Modifier.padding(top = 6.dp).size(12.dp).clip(RoundedCornerShape(4.dp)).background(punto))
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(etiqueta, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
            ConLetraAcotada { Monto(valor, tamano = 20.sp, color = c.tx, modifier = Modifier.fillMaxWidth()) }
        }
    }
}

/** «Cortesías 4»: el ícono de su módulo, el nombre y la cuenta a la derecha. */
@Composable
private fun ConteoConIcono(modulo: String, etiqueta: String, valor: String, colorValor: androidx.compose.ui.graphics.Color, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    Row(modifier, verticalAlignment = Alignment.CenterVertically) {
        mx.boletera.mobile.ui.v4.V4IconoModulo(modulo, tam = 40.dp)
        Spacer(Modifier.width(8.dp))
        Text(etiqueta, color = c.tx2, style = V4Letra.Body.copy(fontSize = 15.sp), modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.width(6.dp))
        Text(valor, color = colorValor, style = V4Letra.FigM.copy(fontFeatureSettings = "tnum"), maxLines = 1)
    }
}

/** Un renglón de la tarjeta oscura de caja: «Fondo inicial … $1,000.00» en letra clara. */
@Composable
private fun FilaEnHeroe(etiqueta: String, valor: String, colorEtiqueta: androidx.compose.ui.graphics.Color, colorValor: androidx.compose.ui.graphics.Color) {
    Row(Modifier.fillMaxWidth().heightIn(min = 36.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(etiqueta, color = colorEtiqueta, style = V4Letra.Body.copy(fontSize = 16.sp), modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.width(10.dp))
        Text(valor, color = colorValor, style = V4Letra.Strong.copy(fontFeatureSettings = "tnum"), maxLines = 1, softWrap = false)
    }
}

/**
 * La barra de «Total vendido»: efectivo en verde y tarjeta en azul, cada uno en proporción a lo que vendió. Es adorno que además
 * dice algo (la proporción); los importes exactos van en las filas de abajo, así que no lleva texto propio.
 */
@Composable
private fun BarraDeMetodos(efectivo: Double, tarjeta: Double) {
    val c = LocalV4.current
    val e = maxOf(0.0, efectivo)
    val t = maxOf(0.0, tarjeta)
    val suma = e + t
    Row(Modifier.fillMaxWidth().height(10.dp).clip(RoundedCornerShape(50)).background(c.bg2)) {
        if (suma > 0.004) {
            if (e > 0.004) Box(Modifier.weight(e.toFloat()).fillMaxHeight().background(c.ok))
            if (e > 0.004 && t > 0.004) Spacer(Modifier.width(2.dp))
            if (t > 0.004) Box(Modifier.weight(t.toFloat()).fillMaxHeight().background(c.info))
        }
    }
}

/**
 * El total contado por billetes, escrito como si se hubiera tecleado («1250» o «1250.5»): al pasar de «Contar por billetes» a
 * «Teclear el total» la cifra se conserva y el cierre da el mismo resultado de un modo y del otro.
 */
internal fun textoDeMontoContado(monto: Double): String =
    java.math.BigDecimal.valueOf(redondear2(monto)).setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString()

/** Cierre: cuenta el efectivo (en un total o por billetes y monedas), ve la diferencia y, si es grande, el PIN del gerente. */
@Composable
private fun HojaDeCierre(vm: TaquillaViewModel, r: PosResumen) {
    val piel = LocalPiel.current
    var contadoTexto by rememberSaveable { mutableStateOf("") }
    // El PIN de gerente no entra al estado guardado de Android.
    var pin by remember { mutableStateOf("") }
    var porBilletes by rememberSaveable { mutableStateOf(false) }
    val conteo = remember { mutableStateMapOf<Double, Int>() }
    val contado = if (porBilletes) totalDeDenominaciones(conteo).takeIf { conteo.values.any { it > 0 } } else montoDeTexto(contadoTexto)
    val diferencia = if (contado == null) 0.0 else redondear2(contado - r.efectivoEsperado)
    val pidePin = contado != null && vm.cierreNecesitaPin(contado)
    val listo = contado != null && (!pidePin || pin.isNotBlank())

    val disp = rememberDisposicion()
    HojaInferior(
        onCerrar = vm::cancelarCierre,
        // Al primer dígito salen «Faltan» y el PIN: sin el ancla empujaban el teclado y el siguiente toque caía en otra tecla.
        anclaAbajo = if (disp.apaisado) null else porBilletes,
        // «Cerrar turno» y «Cancelar» siempre a la vista, también con el teléfono acostado o con el PIN pedido (TQ-A4-06, 13).
        pie = {
            // Con letra grande el teclado queda debajo del desplazamiento: la cifra que se va tecleando (y si cuadra) viaja en el
            // pie, junto a los botones, para verla mientras se teclea (A6-TAQUILLA-06).
            if (disp.letraGrande && !disp.apaisado) {
                CifraVivaEnPie(
                    etiqueta = "Contado",
                    valor = if (porBilletes) dinero(contado ?: 0.0) else montoTecleado(contadoTexto),
                    detalle = when {
                        // El renglón se reserva desde el principio: si apareciera al teclear, movería el teclado.
                        contado == null -> " " to piel.tintaSuave
                        Math.abs(diferencia) < 0.005 -> "Cuadra" to piel.exito
                        diferencia > 0 -> "Sobran ${dinero(diferencia)}" to piel.aviso
                        else -> "Faltan ${dinero(-diferencia)}" to piel.peligro
                    },
                )
            }
            PieDeAccion(
                textoPrincipal = "Cerrar turno",
                onPrincipal = { contado?.let { vm.cerrarTurno(it, if (pidePin) pin else "") } },
                onCancelar = vm::cancelarCierre,
                habilitado = listo,
                cargando = vm.cerrando,
                error = vm.errorCierre,
            )
        },
    ) {
        val c = LocalV4.current
        val resumen: @Composable ColumnScope.() -> Unit = {
            Text("Cerrar turno", color = c.tx, style = V4Letra.Section, modifier = Modifier.padding(vertical = 8.dp))
            V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 18.dp, vertical = 14.dp)) {
                V4FilaDeCifra("Debe haber en caja", dinero(r.efectivoEsperado))
                V4Linea(Modifier.padding(vertical = 6.dp))
                // Lo contado, en el bronce de la marca y grande, a la derecha de su rótulo (diseño 79): es lo que se va moviendo mientras se cuenta.
                ConLetraAcotada {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom) {
                        Text(
                            "Efectivo contado",
                            color = c.tx2,
                            style = V4Letra.Body.copy(fontSize = 17.sp),
                            modifier = Modifier.padding(end = 10.dp, bottom = 8.dp),
                        )
                        Monto(
                            if (porBilletes) dinero(contado ?: 0.0) else montoTecleado(contadoTexto),
                            tamano = 44.sp,
                            color = c.goldText,
                            alineacion = TextAlign.End,
                            modifier = Modifier.weight(1f),
                        )
                    }
                }
            }
            // Diseño 79: el conteo por billetes y la diferencia van FUERA de la tarjeta de la cifra, y el PIN de gerente debajo de ellos.
            Spacer(Modifier.height(10.dp))
            BotonContorno(
                if (porBilletes) "Teclear el total" else "Contar por billetes y monedas",
                onClick = {
                    // Del conteo por billetes al total tecleado: lo contado pasa tal cual (no se pierde al cambiar de modo).
                    if (porBilletes) contado?.let { contadoTexto = textoDeMontoContado(it) }
                    porBilletes = !porBilletes
                },
                alto = 56.dp,
            )
            if (contado != null) {
                Spacer(Modifier.height(6.dp))
                // «Cuadra», «Sobran» o «Faltan»: la palabra y el color dicen lo mismo, y la cifra va aparte.
                Box(Modifier.padding(horizontal = 6.dp)) {
                    when {
                        Math.abs(diferencia) < 0.005 -> FilaDeDiferencia("Diferencia", "Cuadra", c.ok)
                        diferencia > 0 -> FilaDeDiferencia("Sobran", dinero(diferencia), c.warn)
                        else -> FilaDeDiferencia("Faltan", dinero(-diferencia), c.bad)
                    }
                }
            }
            // Cobros de la terminal sin registrar: el corte los recibe, pero cerrar pide el PIN del gerente.
            val cuantos = vm.sinRegistrarAlCerrar
            if (cuantos > 0) {
                Spacer(Modifier.height(10.dp))
                Text(
                    CobroConTerminal.avisoDeCierre(cuantos),
                    color = c.warn,
                    style = V4Letra.Body.copy(fontSize = 17.sp, lineHeight = 24.sp),
                    modifier = Modifier.padding(horizontal = 6.dp),
                )
            }
            if (pidePin) {
                if (cuantos == 0) {
                    Text(
                        "Con esta diferencia el cierre pide el PIN de tu gerente.",
                        color = c.warn,
                        style = V4Letra.Body.copy(fontSize = 17.sp, lineHeight = 24.sp),
                        modifier = Modifier.padding(horizontal = 6.dp),
                    )
                }
                Spacer(Modifier.height(14.dp))
                CampoPin(pin) { pin = it }
            }
        }
        val conteoUi: @Composable ColumnScope.() -> Unit = {
            if (porBilletes) {
                // Diseño 68: la lista va directo sobre el fondo, con un filete entre filas y botones cuadrados.
                Column(Modifier.fillMaxWidth()) {
                    DENOMINACIONES.forEachIndexed { i, valor ->
                        val n = conteo[valor] ?: 0
                        V4Linea()
                        Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                            Monto(billete(valor), tamano = 24.sp, color = c.tx, modifier = Modifier.weight(1f))
                            Contador(
                                valor = n,
                                onMenos = { conteo[valor] = maxOf(0, n - 1) },
                                onMas = { conteo[valor] = n + 1 },
                                puedeBajar = n > 0,
                                puedeSubir = n < 999,
                                compacto = true,
                                color = c.goldText,
                                cuadrado = true,
                                modifier = Modifier.width(190.dp),
                            )
                        }
                    }
                }
            } else {
                TecladoNumerico(onTecla = { contadoTexto = teclear(contadoTexto, it) }, alturaTecla = 56.dp)
            }
        }
        DosColumnasSiApaisado(disp.apaisado, resumen, conteoUi)
    }
}

/** «Diferencia … Cuadra» (verde), «Sobran … $50.00» (ámbar) o «Faltan … $50.00» (rojo), en Archivo para que se lea de lejos. */
@Composable
private fun FilaDeDiferencia(etiqueta: String, valor: String, color: androidx.compose.ui.graphics.Color) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(etiqueta, color = c.tx2, style = V4Letra.Strong, modifier = Modifier.weight(1f))
        Spacer(Modifier.width(10.dp))
        Text(valor, color = color, style = V4Letra.FigM, maxLines = 1, softWrap = false)
    }
}

/** Una línea fija sobre los botones del pie: «Contado ........ $1,250.00» y, debajo, «Cuadra» / «Faltan $50.00». */
@Composable
private fun CifraVivaEnPie(etiqueta: String, valor: String, detalle: Pair<String, androidx.compose.ui.graphics.Color>?) {
    val piel = LocalPiel.current
    Row(Modifier.fillMaxWidth().padding(bottom = if (detalle == null) 8.dp else 2.dp), verticalAlignment = Alignment.CenterVertically) {
        Texto(etiqueta, color = piel.tintaSuave, modifier = Modifier.weight(1f), maxLineas = 1)
        Monto(valor, tamano = 30.sp, color = piel.tinta)
    }
    if (detalle != null) {
        Texto(detalle.first, color = detalle.second, peso = FontWeight.SemiBold, alineacion = TextAlign.End, modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp), maxLineas = 1)
    }
}

/** El PIN del gerente (diseño 79): el rótulo arriba y un campo blanco con filo dorado donde cada dígito es un punto grande. */
@Composable
private fun CampoPin(pin: String, onCambio: (String) -> Unit) {
    val c = LocalV4.current
    Text("PIN de gerente", color = c.tx2, style = V4Letra.LabelStrong, modifier = Modifier.padding(start = 6.dp, bottom = 6.dp))
    OutlinedTextField(
        value = pin,
        onValueChange = { onCambio(it.filter(Char::isDigit).take(8)) },
        modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
        singleLine = true,
        visualTransformation = PasswordVisualTransformation(),
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
        textStyle = TextStyle(color = c.tx, fontSize = 30.sp, letterSpacing = 10.sp),
        shape = RoundedCornerShape(V4Dim.RMd),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = c.goldText,
            unfocusedBorderColor = c.goldText.copy(alpha = 0.6f),
            focusedContainerColor = c.card,
            unfocusedContainerColor = c.card,
            cursorColor = c.goldText,
        ),
    )
}

/** Retiro de efectivo a media jornada (por ejemplo, llevar billetes grandes a resguardo). Siempre con PIN. */
@Composable
private fun HojaDeRetiro(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    var montoTexto by rememberSaveable { mutableStateOf("") }
    var nota by rememberSaveable { mutableStateOf("") }
    var pin by rememberSaveable { mutableStateOf("") }
    val monto = montoDeTexto(montoTexto)
    val esperado = (vm.resumen as? CargaPersonal.Listo)?.datos?.efectivoEsperado
    val excede = errorDeRetiro(monto, esperado)
    val listo = monto != null && monto > 0 && pin.isNotBlank() && excede == null

    val disp = rememberDisposicion()
    HojaInferior(
        onCerrar = vm::cancelarRetiro,
        pie = {
            if (disp.letraGrande && !disp.apaisado) {
                CifraVivaEnPie(etiqueta = "Retirar", valor = montoTecleado(montoTexto), detalle = null)
            }
            PieDeAccion(
                textoPrincipal = "Registrar retiro",
                onPrincipal = { monto?.let { vm.retirar(it, nota, pin) } },
                onCancelar = vm::cancelarRetiro,
                habilitado = listo,
                cargando = vm.retirando,
                error = excede ?: vm.errorRetiro,
            )
        },
    ) {
        val datos: @Composable ColumnScope.() -> Unit = {
            Texto("Retirar efectivo", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            Texto("Queda en el corte del turno y baja el efectivo que debe haber en caja.", color = piel.tintaSuave)
            Spacer(Modifier.height(8.dp))
            FilaMonto("Monto a retirar", montoTecleado(montoTexto), grande = true)
            if (!disp.apaisado) TecladoNumerico(onTecla = { montoTexto = teclear(montoTexto, it) }, alturaTecla = 56.dp)
            Spacer(Modifier.height(10.dp))
            CampoDeAutorizacion(nota, { nota = it.take(80) }, "Nota (opcional)", KeyboardType.Text)
            Spacer(Modifier.height(10.dp))
            CampoPin(pin) { pin = it }
        }
        if (disp.apaisado) {
            // Acostado: datos a la izquierda y el teclado entero a la derecha, sin tapar el PIN ni los botones.
            DosColumnasSiApaisado(
                true,
                datos,
                { TecladoNumerico(onTecla = { montoTexto = teclear(montoTexto, it) }, alturaTecla = 56.dp) },
            )
        } else {
            datos()
        }
    }
}
