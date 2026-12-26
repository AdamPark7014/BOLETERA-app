package mx.boletera.mobile.ui.taquilla

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.CargaPersonal
import mx.boletera.mobile.data.CobroConTerminal
import mx.boletera.mobile.data.CobroEnTerminal
import mx.boletera.mobile.data.EstadoApartado
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Hora12
import mx.boletera.mobile.data.MetodoPago
import mx.boletera.mobile.data.PasoDeCobro
import mx.boletera.mobile.data.ResumenDeCobro
import mx.boletera.mobile.data.aceptaElToqueDeConfirmar
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.anotaToques
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4Fuentes
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono
import org.json.JSONObject
import java.util.Locale
import java.util.TimeZone

/*
 * Cobro con terminal, paso 2 (maqueta aprobada el 26-12-2026): «Cobra $X en la terminal» con la venta congelada (ya guardada
 * en el teléfono) y «Ya cobré» / «No pasó»; si el registro falla, «Reintentar el registro» o «Anotar para el gerente y
 * seguir»; anotada, «Pendiente de registrar». No se cierra con Atrás: la venta queda fija hasta que se conteste.
 */

/** Paso 2 con el cobro abierto: preguntando, registrando o sin registrar. */
@Composable
internal fun PantallaTerminal(vm: TaquillaViewModel, cobro: CobroEnTerminal) {
    val c = LocalV4.current
    // El segundo toque de un doble toque en «Confirmar total» no responde por la cajera.
    val abiertoMs = remember(cobro.clientSaleId) { SystemClock.uptimeMillis() }
    fun conGracia(accion: () -> Unit): () -> Unit = {
        if (aceptaElToqueDeConfirmar(abiertoMs, SystemClock.uptimeMillis())) accion()
    }
    var preguntaNoPaso by rememberSaveable(cobro.clientSaleId) { mutableStateOf(false) }
    var anotar by rememberSaveable(cobro.clientSaleId) { mutableStateOf(false) }
    var conReferencia by rememberSaveable(cobro.clientSaleId) { mutableStateOf(false) }
    BackHandler { }

    val cobrada = cobro.paso == PasoDeCobro.COBRADA
    val registrando = cobrada && vm.registrando
    PantallaDelTerminal(
        vm,
        onVolver = null,
        pie = {
            when {
                !cobrada -> {
                    vm.errorRegistro?.let { ErrorDelTerminal(it) }
                    BotonGrande(CobroConTerminal.YA_COBRE, conGracia(vm::yaCobre), alto = AlturaBotonPrincipal)
                    Spacer(Modifier.height(8.dp))
                    BotonContorno(CobroConTerminal.NO_PASO, conGracia { preguntaNoPaso = true })
                }
                registrando -> BotonGrande(CobroConTerminal.REGISTRANDO, {}, cargando = true, alto = AlturaBotonPrincipal)
                else -> {
                    BotonGrande(CobroConTerminal.REINTENTAR, { vm.reintentarRegistro() }, alto = AlturaBotonPrincipal)
                    if (vm.sePuedeAnotar) {
                        Spacer(Modifier.height(8.dp))
                        BotonContorno(CobroConTerminal.ANOTAR, { anotar = true })
                    }
                }
            }
        },
    ) {
        ChipsDelTerminal(vm, cobro.resumen, pendientes = 0)
        TarjetaDeLaVenta(cobro.resumen)
        Column(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            when {
                !cobrada -> V4IconoModulo(claveDeModulo(cobro.forma), tam = 64.dp)
                registrando -> CircularProgressIndicator(color = LocalPiel.current.acento, strokeWidth = 3.dp, modifier = Modifier.size(48.dp))
                else -> CirculoDeAviso(V4Gl.WifiSlash, c.warnBg, c.goldText)
            }
            Spacer(Modifier.height(12.dp))
            val titulo = when {
                !cobrada -> if (vm.cobroRecuperado) CobroConTerminal.PREGUNTA else CobroConTerminal.COBRA
                registrando -> CobroConTerminal.REGISTRANDO
                else -> CobroConTerminal.SIN_REGISTRAR
            }
            TituloDelTerminal(titulo)
            Monto(dinero(cobro.tarjeta), tamano = 56.sp, color = c.tx, alineacion = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            when {
                !cobrada -> {
                    if (vm.cobroRecuperado) Centrado(CobroConTerminal.PREGUNTA_DETALLE, c.tx)
                    Centrado(
                        if (cobro.forma == MetodoPago.MIXTO) CobroConTerminal.conTarjeta(dinero(cobro.efectivo), dinero(cobro.total))
                        else CobroConTerminal.TOTAL_CONFIRMADO,
                        c.tx2,
                    )
                }
                !registrando -> {
                    Centrado(CobroConTerminal.NO_ENTREGUES, c.tx, FontWeight.Bold)
                    Centrado(CobroConTerminal.NO_PUDIMOS, c.tx2)
                    vm.errorRegistro?.let { Centrado(it, c.bad) }
                }
            }
        }
        if (!cobrada) {
            // La referencia es opcional: si la terminal ya la imprimió, se guarda con la venta.
            if (conReferencia || vm.referenciaTarjeta.isNotBlank()) {
                CampoReferenciaTarjeta(vm)
            } else {
                Box(
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = V4Dim.Tap)
                        .clickable(role = Role.Button) { conReferencia = true },
                    contentAlignment = Alignment.Center,
                ) {
                    Texto("Anotar referencia de la terminal (opcional)", color = c.tx2, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
                }
            }
        }
        BoletosDeLaVenta(cobro.resumen, cobro.total, fija = !cobrada)
    }

    if (preguntaNoPaso && !cobrada) {
        HojaInferior(onCerrar = { preguntaNoPaso = false }) {
            Texto(CobroConTerminal.CONFIRMAR_NO_PASO, tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
            Texto(CobroConTerminal.CONFIRMAR_NO_PASO_DETALLE, color = c.tx2)
            Spacer(Modifier.height(14.dp))
            BotonGrande(
                CobroConTerminal.SI_NO_COBRO,
                onClick = {
                    preguntaNoPaso = false
                    vm.noPaso()
                },
                alto = AlturaBotonPrincipal,
            )
            Spacer(Modifier.height(8.dp))
            BotonContorno(CobroConTerminal.VOLVER, { preguntaNoPaso = false })
            Spacer(Modifier.height(8.dp))
        }
    }
    if (anotar && cobrada) HojaAnotar(vm, cobro, onCerrar = { anotar = false })
}

/** «Anotar para el gerente»: referencia de la terminal o, si no la hay, el motivo. */
@Composable
private fun HojaAnotar(vm: TaquillaViewModel, cobro: CobroEnTerminal, onCerrar: () -> Unit) {
    val c = LocalV4.current
    var referencia by rememberSaveable(cobro.clientSaleId) {
        mutableStateOf(vm.referenciaTarjeta.ifBlank { cobro.referencia.orEmpty() })
    }
    var motivo by rememberSaveable(cobro.clientSaleId) { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    HojaInferior(onCerrar = onCerrar) {
        Texto(CobroConTerminal.ANOTAR_TITULO, tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(top = 8.dp))
        Texto(CobroConTerminal.cobradosEnLaTerminal(dinero(cobro.tarjeta)), color = c.tx2)
        Spacer(Modifier.height(12.dp))
        CampoDeAutorizacion(
            valor = referencia,
            onCambio = {
                referencia = it.filter(Char::isLetterOrDigit).take(12)
                error = null
            },
            etiqueta = CobroConTerminal.CAMPO_REFERENCIA,
            teclado = KeyboardType.Ascii,
        )
        Spacer(Modifier.height(10.dp))
        CampoDeAutorizacion(
            valor = motivo,
            onCambio = {
                motivo = it.take(80)
                error = null
            },
            etiqueta = CobroConTerminal.CAMPO_MOTIVO,
            teclado = KeyboardType.Text,
        )
        Texto(CobroConTerminal.EJEMPLO_MOTIVO, color = c.tx3, modifier = Modifier.padding(top = 4.dp))
        Spacer(Modifier.height(10.dp))
        Texto(CobroConTerminal.SIN_BOLETOS, peso = FontWeight.Bold)
        Texto(CobroConTerminal.SE_REINTENTA, color = c.tx2)
        error?.let { ErrorDelTerminal(it) }
        Spacer(Modifier.height(14.dp))
        BotonGrande(
            CobroConTerminal.ANOTAR_Y_SEGUIR,
            onClick = {
                error = vm.anotarParaElGerente(referencia, motivo)
                if (error == null) onCerrar()
            },
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(8.dp))
        BotonContorno(CobroConTerminal.VOLVER, onCerrar)
        Spacer(Modifier.height(8.dp))
    }
}

/** La recién anotada: la caja ya está libre; se registra sola. */
@Composable
internal fun PantallaPendiente(vm: TaquillaViewModel, cobro: CobroEnTerminal) {
    val c = LocalV4.current
    BackHandler { vm.siguienteVentaTrasAnotar() }
    PantallaDelTerminal(
        vm,
        onVolver = { vm.siguienteVentaTrasAnotar() },
        pie = {
            BotonGrande(CobroConTerminal.SIGUIENTE_VENTA, { vm.siguienteVentaTrasAnotar() }, alto = AlturaBotonPrincipal)
            Spacer(Modifier.height(8.dp))
            BotonContorno(CobroConTerminal.REINTENTAR_AHORA, { vm.registrarAnotados() })
        },
    ) {
        ChipsDelTerminal(vm, cobro.resumen, pendientes = vm.cobrosAnotados.size)
        TarjetaDeLaVenta(cobro.resumen)
        Column(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            CirculoDeAviso(V4Gl.ClockCountdownFill, c.warnBg, c.goldText)
            Spacer(Modifier.height(12.dp))
            TituloDelTerminal(CobroConTerminal.PENDIENTE)
            Monto(dinero(cobro.tarjeta), tamano = 56.sp, color = c.tx, alineacion = TextAlign.Center, modifier = Modifier.fillMaxWidth())
            Centrado(CobroConTerminal.referenciaDe(cobro.referencia, cobro.motivo), c.tx2)
            Centrado("${CobroConTerminal.PENDIENTE_SIN_BOLETOS} ${CobroConTerminal.SALEN_AL_REGISTRAR}", c.tx, FontWeight.Bold)
        }
        val vence = FormatoEquipo.parseInstante(cobro.resumen.venceIso)
        // La hora se dice en la del recinto de la función (sin ese dato, Ciudad de México), no en la del teléfono.
        val zona = remember(cobro.cuerpo, vm.funciones) {
            val evento = runCatching { JSONObject(cobro.cuerpo).optJSONObject("checkoutData")?.optString("eventId") }.getOrNull()
            (vm.funciones as? CargaPersonal.Listo)?.datos?.firstOrNull { it.id == evento }?.zona
        }
        Column(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Vineta(CobroConTerminal.SE_REGISTRA_SOLA)
            if (vence != null && vence > System.currentTimeMillis()) {
                val hora = Hora12.formato24(vence, TimeZone.getTimeZone(zona ?: "America/Mexico_City"))
                Vineta(CobroConTerminal.apartadosHasta(hora))
            }
            Vineta(CobroConTerminal.SI_NO_SE_PUEDE)
            Vineta(CobroConTerminal.QUEDA_ANOTADO)
        }
        BoletosDeLaVenta(cobro.resumen, cobro.total, fija = false)
    }
}

/** «Cobrar» arriba (la flecha apagada mientras la venta esté fija), el contenido que se desplaza y los botones abajo. */
@Composable
private fun PantallaDelTerminal(
    vm: TaquillaViewModel,
    onVolver: (() -> Unit)?,
    pie: @Composable ColumnScope.() -> Unit,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val cuerpo: @Composable () -> Unit = {
        Column(Modifier.fillMaxSize()) {
            BarraDelTerminal(onVolver)
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp)
                    .padding(bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
                content = contenido,
            )
            mx.boletera.mobile.ui.comun.ConLetraAcotada(1.5f) {
                Column(Modifier.fillMaxWidth().background(piel.fondo)) {
                    Linea()
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(vertical = 12.dp), content = pie)
                }
            }
        }
    }
    Box(
        Modifier
            .fillMaxSize()
            .background(piel.fondo)
            // Cubre a Vender y a Cobrar: un toque no pasa a lo que quedó debajo (y cuenta para renovar el apartado).
            .pointerInput(Unit) { detectTapGestures { } }
            .anotaToques(vm::huboActividadDeCobro)
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        if (disp.apaisado) cuerpo() else ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) { cuerpo() }
    }
}

@Composable
internal fun BarraDelTerminal(onVolver: (() -> Unit)?) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(
            Modifier
                .size(48.dp)
                .alpha(if (onVolver == null) 0.4f else 1f)
                .background(c.card, CircleShape)
                .border(1.dp, c.line2, CircleShape)
                .then(if (onVolver == null) Modifier else Modifier.clickable(role = Role.Button, onClickLabel = "Siguiente venta", onClick = onVolver)),
            contentAlignment = Alignment.Center,
        ) {
            V4Icono(V4Gl.CaretLeft, c.tx, tam = 22.dp, descripcion = if (onVolver == null) "Volver no disponible" else "Volver")
        }
        Spacer(Modifier.width(16.dp))
        mx.boletera.mobile.ui.comun.ConLetraAcotada { Text("Cobrar", color = c.tx, style = V4Letra.Title, maxLines = 1) }
    }
}

/** «Apartado 4:12», «Sin red» y cuántas quedan por registrar. */
@OptIn(androidx.compose.foundation.layout.ExperimentalLayoutApi::class)
@Composable
private fun ChipsDelTerminal(vm: TaquillaViewModel, resumen: ResumenDeCobro, pendientes: Int) {
    var ahora by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            delay(1000)
            ahora = System.currentTimeMillis()
        }
    }
    val vivo = (vm.apartado as? EstadoApartado.Listo)?.apartado?.segundosRestantes(ahora)
    val segundos = vivo?.toInt() ?: FormatoEquipo.parseInstante(resumen.venceIso)?.let { ((it - ahora) / 1000).toInt() }
    val chips = buildList {
        if (pendientes > 0) add("$pendientes por registrar" to V4Tono.Atencion)
        if (pendientes == 0 && segundos != null && segundos > 0) {
            add(String.format(Locale.US, "Apartado %d:%02d", segundos / 60, segundos % 60) to V4Tono.Atencion)
        }
        if (vm.sinConexion) add("Sin red" to V4Tono.Error)
    }
    if (chips.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        chips.forEach { (texto, tono) -> V4Insignia(texto, tono) }
    }
}

/** Función y lugares de la venta congelada. */
@Composable
private fun TarjetaDeLaVenta(resumen: ResumenDeCobro) {
    val c = LocalV4.current
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 16.dp, vertical = 12.dp)) {
        if (resumen.funcion.isNotBlank()) Texto(resumen.funcion, color = c.tx2)
        Texto(resumen.lugares, color = c.tx, peso = FontWeight.SemiBold)
    }
}

/** Los boletos de la venta con su cuenta; con la venta fija, el candado lo dice. */
@Composable
private fun BoletosDeLaVenta(resumen: ResumenDeCobro, total: Double, fija: Boolean) {
    val c = LocalV4.current
    V4Tarjeta(Modifier.fillMaxWidth(), radio = V4Dim.RXl, relleno = PaddingValues(16.dp)) {
        Texto(if (resumen.boletos == 1) "1 boleto" else "${resumen.boletos} boletos", tamano = 18.sp, peso = FontWeight.Bold)
        resumen.asientos.forEach { asiento ->
            Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
                Texto(asiento, peso = FontWeight.SemiBold)
                if (resumen.zona.isNotBlank()) Texto(resumen.zona, color = c.tx2)
            }
        }
        if (resumen.asientos.isEmpty() && resumen.zona.isNotBlank()) Texto(resumen.zona, color = c.tx2)
        Spacer(Modifier.height(6.dp))
        Linea()
        FilaMonto("Boletos", dinero(resumen.subtotal))
        FilaMonto("Cargo por servicio", dinero(resumen.cargos))
        if (resumen.impuestos > 0.004) FilaMonto("Impuestos", dinero(resumen.impuestos))
        if (resumen.descuento > 0.004) FilaMonto("Descuento", "-" + dinero(resumen.descuento))
        FilaMonto("Total", dinero(total), grande = true)
        if (fija) {
            Linea()
            Row(Modifier.fillMaxWidth().padding(top = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                V4Icono(V4Gl.LockSimpleFill, c.tx2, tam = 18.dp)
                Spacer(Modifier.width(8.dp))
                Texto(CobroConTerminal.VENTA_FIJA, color = c.tx2, modifier = Modifier.weight(1f))
            }
        }
    }
}

@Composable
private fun CirculoDeAviso(glifo: Int, fondo: Color, tinta: Color) {
    Box(Modifier.size(64.dp).background(fondo, CircleShape), contentAlignment = Alignment.Center) {
        V4Icono(glifo, tinta, tam = 30.dp)
    }
}

@Composable
private fun TituloDelTerminal(texto: String) {
    Texto(
        texto,
        tamano = 20.sp,
        peso = FontWeight.Bold,
        fuente = V4Fuentes.Ancho,
        alineacion = TextAlign.Center,
        modifier = Modifier.fillMaxWidth().semantics { heading() },
    )
}

@Composable
private fun Centrado(texto: String, color: Color, peso: FontWeight = FontWeight.Normal) {
    Texto(texto, color = color, peso = peso, alineacion = TextAlign.Center, modifier = Modifier.fillMaxWidth().padding(top = 4.dp))
}

@Composable
private fun Vineta(texto: String) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp)) {
        Texto("•", color = c.tx2)
        Spacer(Modifier.width(8.dp))
        Texto(texto, color = c.tx2, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun ErrorDelTerminal(texto: String) {
    Texto(texto, color = LocalPiel.current.peligro, modifier = Modifier.padding(vertical = 6.dp))
}
