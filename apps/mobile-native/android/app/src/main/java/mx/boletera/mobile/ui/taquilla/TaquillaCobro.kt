package mx.boletera.mobile.ui.taquilla

import android.os.SystemClock
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudUpload
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.focus.onFocusEvent
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.admin.PosterDeEvento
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
import mx.boletera.mobile.ui.v4.v4Desplazable

/** Lo que hace el botón fijo de abajo de la hoja de cobro, según el método. */
internal class AccionDeCobro(val texto: String, val habilitada: Boolean, val onClick: () -> Unit)

/**
 * Cobrar (rediseño 20-12-2026, pantalla 10): una PÁGINA, no una hoja. Flecha y «Cobrar» arriba; el método (Efectivo, Tarjeta, Mixto)
 * en la misma pantalla; «Total a cobrar» en grande; en efectivo «¿Con cuánto paga?» con billetes sugeridos y el CAMBIO grande y en
 * verde ANTES de confirmar; abajo, fija, UNA pastilla «Confirmar cobro $X». Cancelar es la flecha (o Atrás): no hay un segundo botón.
 *
 * Sigue valiendo todo lo de antes: cada venta nueva parte de Efectivo (TQ-B2); con tarjeta o mixto la cifra de la terminal no se
 * enseña hasta que el servidor la calcula para esta venta y forma de pago (TQ-A4-01/02) y el botón dice por qué está apagado;
 * lugares apartados con su cuenta regresiva (T8); cortesía con PIN. Teléfono acostado (TQ-A4-05): dos columnas y el pie en una
 * fila, para que las fichas y el cambio no queden bajo el botón.
 *
 * Tarjeta y mixto (25-12-2026) van en dos pasos: aquí solo «Confirmar total» (aparta, ensaya y asegura los lugares; la
 * terminal no se toca). «Cobra $X en la terminal» es otra pantalla (`PantallaTerminal`), con la venta ya guardada.
 */
@Composable
internal fun PantallaDeCobro(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val cot = vm.cotizacion as? Cotizacion.Lista ?: return
    val total = cot.total
    val venta = vm.ventaActual() ?: return
    var recibidoTexto by rememberSaveable { mutableStateOf("") }
    var otroMonto by rememberSaveable { mutableStateOf(false) }
    var otroMixto by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(recibidoTexto) { vm.huboActividadDeCobro() }
    val cambio = calcularCambio(total, recibidoTexto)
    val faltaMixto = vm.faltaParaCobrar()
    val confirmado = vm.totalConfirmado
    val textoEspera = if (vm.verificando) TotalConfirmado.BOTON_CONFIRMANDO else TotalConfirmado.BOTON_SIN_CONFIRMAR
    val sinSenalEstimado = cot.estimado
    // T8: con los lugares ocupados por otro aparato, o mientras se apartan, el botón dice por qué no cobra.
    val apartadoActual = vm.apartado
    // Tarjeta y mixto: paso 1, «Confirmar total». Sin red no se cobra con terminal.
    val conTerminal = !venta.cortesia && venta.metodo != MetodoPago.EFECTIVO
    val sinRed = CobroConTerminal.sinRed(venta.metodo, venta.cortesia, vm.sinConexion)
    val aviso = vm.avisoDeCobro
    val cambioElTotal = aviso?.first == TotalConfirmado.tituloDeCambio(total)
    val accionDelMetodo = when {
        apartadoActual is EstadoApartado.Ocupado -> AccionDeCobro("Lugares ocupados", false) {}
        apartadoActual == EstadoApartado.Apartando -> AccionDeCobro("Apartando lugares…", false) {}
        venta.cortesia -> AccionDeCobro("Registrar cortesía", true) { vm.confirmarCobro("") }
        sinRed -> AccionDeCobro(CobroConTerminal.CONFIRMAR, false) {}
        !confirmado -> AccionDeCobro(textoEspera, false) {}
        // Un solo texto a cualquier tamaño de letra (A6-TAQUILLA-05): «Confirmar cobro $450.00» cabe en dos renglones a 2.0.
        venta.metodo == MetodoPago.EFECTIVO && sinSenalEstimado ->
            AccionDeCobro("Confirmar cobro ${dinero(total)} · sin señal", cambio.suficiente) { vm.confirmarCobro(recibidoTexto) }
        venta.metodo == MetodoPago.EFECTIVO -> AccionDeCobro("Confirmar cobro ${dinero(total)}", cambio.suficiente) { vm.confirmarCobro(recibidoTexto) }
        else -> AccionDeCobro(
            if (cambioElTotal) "${CobroConTerminal.CONFIRMAR} ${dinero(total)}" else CobroConTerminal.CONFIRMAR,
            !vm.abriendoTerminal && (venta.metodo != MetodoPago.MIXTO || faltaMixto == null),
        ) { vm.abrirTerminal() }
    }
    // Al abrir Cobrar se ignoran los toques un instante: el segundo toque de un doble toque en «Cobrar» no confirma la venta.
    val abiertoMs = remember { SystemClock.uptimeMillis() }
    val accion = AccionDeCobro(accionDelMetodo.texto, accionDelMetodo.habilitada) {
        if (aceptaElToqueDeConfirmar(abiertoMs, SystemClock.uptimeMillis())) accionDelMetodo.onClick()
    }
    val enCurso = vm.cobrando

    // El cambio (o lo que falta) es la cifra que el cajero necesita al cobrar en efectivo: vive en el pie fijo, encima del botón,
    // para que a letra 2.0 no quede a medias detrás de él (A6-TAQUILLA-05).
    val filaCambio: (@Composable () -> Unit)? = if (venta.metodo == MetodoPago.EFECTIVO && !venta.cortesia) {
        {
            if (cambio.suficiente) TarjetaDeCambio("Cambio", dinero(cambio.cambio), dinero(cambio.recibido), piel.exito)
            else TarjetaDeCambio("Faltan", dinero(cambio.falta), dinero(cambio.recibido), piel.peligro)
        }
    } else null

    // Atrás (gesto o botón) cancela el cobro, igual que la flecha; no se puede mientras se registra.
    BackHandler(enabled = !enCurso) { vm.cerrarCobro() }
    // Mientras se confirma (o con un cobro sin respuesta) las fichas de la venta no responden: se ven apagadas.
    val fija = conTerminal && vm.ventaBloqueada()

    // Lo que falta del mixto va en el pie fijo: al final del contenido quedaba debajo de la barra del botón.
    val avisoMixto = faltaMixto.takeIf { venta.metodo == MetodoPago.MIXTO && !venta.cortesia }

    val cuerpo: @Composable () -> Unit = {
        PaginaDeCobro(
            encabezado = { BarraDeCobrar(vm, apaisado = disp.apaisado, conSelector = !venta.cortesia) },
            contenido = {
                when {
                    sinRed -> BannerDeCobro(CobroConTerminal.SIN_CONEXION, CobroConTerminal.SIN_CONEXION_DETALLE, error = true)
                    aviso != null -> BannerDeCobro(aviso.first, aviso.second)
                }
                // T8: lugares apartados con su cuenta regresiva (o por qué no se pudo apartar).
                LineaDeApartado(vm)
                when {
                    venta.cortesia -> {
                        Texto("Cortesía", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
                        FilaMonto("Valor de los boletos", dinero(total), grande = true)
                        FilaMonto("Se cobra", dinero(0.0), color = piel.exito, grande = true)
                        Texto("Motivo: ${venta.motivoCortesia}. Queda registrada con tu nombre y el PIN del gerente.", color = piel.tintaSuave)
                    }
                    venta.metodo == MetodoPago.EFECTIVO -> {
                        val izquierda: @Composable ColumnScope.() -> Unit = {
                            EncabezadoDelTotal(vm, cot, mostrarTotal = true)
                        }
                        val derecha: @Composable ColumnScope.() -> Unit = {
                            Texto("¿Con cuánto paga?", tamano = 20.sp, peso = FontWeight.Bold, fuente = V4Fuentes.Ancho, modifier = Modifier.padding(bottom = 8.dp))
                            val fichas = opcionesEfectivoRapido(total).map { monto ->
                                val esExacto = Math.abs(monto - total) < 0.005
                                val recibidoActual = if (recibidoTexto.isBlank()) total else (montoDeTexto(recibidoTexto) ?: -1.0)
                                Ficha(if (esExacto) "Exacto" else billete(monto), Math.abs(recibidoActual - monto) < 0.005) {
                                    recibidoTexto = if (esExacto) "" else monto.toString().removeSuffix(".0")
                                    otroMonto = false
                                }
                            } + Ficha("Otro monto", otroMonto) { otroMonto = !otroMonto }
                            FilasDeFichas(fichas)
                            if (otroMonto) {
                                Spacer(Modifier.height(4.dp))
                                TecladoNumerico(onTecla = { recibidoTexto = teclear(recibidoTexto, it) })
                            }
                        }
                        DosColumnasSiApaisado(disp.apaisado, izquierda, derecha)
                    }
                    venta.metodo == MetodoPago.MIXTO -> {
                        val tarjeta = vm.parteEnTarjeta(total)
                        val izquierda: @Composable ColumnScope.() -> Unit = {
                            // Sin otro espacio: el encabezado ya deja 14 y así las fichas no terminan pegadas a la raya del pie.
                            EncabezadoDelTotal(vm, cot, mostrarTotal = confirmado)
                            Texto("¿Cuánto paga en efectivo? El resto va a la tarjeta.", color = piel.tintaSuave)
                            Spacer(Modifier.height(6.dp))
                            FilaMonto("Efectivo", montoTecleado(vm.efectivoMixtoTexto), grande = true)
                            FilaMonto(
                                "Tarjeta (el resto)",
                                if (confirmado && tarjeta != null) dinero(maxOf(0.0, tarjeta)) else "…",
                                color = piel.tinta,
                                grande = true,
                            )
                        }
                        val derecha: @Composable ColumnScope.() -> Unit = {
                            // Atajos de efectivo y «Otro monto»: el teclado solo se abre si hace falta (TQ-G3).
                            val actual = montoDeTexto(vm.efectivoMixtoTexto)
                            Column(if (fija) Modifier.alpha(0.4f) else Modifier) {
                            val fichas = opcionesEfectivoMixto(total).map { monto ->
                                Ficha(billete(monto), actual != null && Math.abs(actual - monto) < 0.005) {
                                    vm.cambiarEfectivoMixto(monto.toString().removeSuffix(".0"))
                                    otroMixto = false
                                }
                            } + Ficha("Otro monto", otroMixto) { otroMixto = !otroMixto }
                            FilasDeFichas(fichas)
                            if (otroMixto) {
                                Spacer(Modifier.height(4.dp))
                                TecladoNumerico(onTecla = { vm.cambiarEfectivoMixto(teclear(vm.efectivoMixtoTexto, it)) })
                            }
                            }
                            Spacer(Modifier.height(8.dp))
                            InfoDeTerminal(sinRed)
                        }
                        DosColumnasSiApaisado(disp.apaisado, izquierda, derecha)
                    }
                    else -> {
                        val izquierda: @Composable ColumnScope.() -> Unit = {
                            EncabezadoDelTotal(vm, cot, mostrarTotal = confirmado)
                        }
                        val derecha: @Composable ColumnScope.() -> Unit = { InfoDeTerminal(sinRed) }
                        DosColumnasSiApaisado(disp.apaisado, izquierda, derecha)
                    }
                }
                // T2: si ya se capturaron datos del comprador, se ven aquí para confirmarlos (se piden desde Vender).
                if (!vm.comprador.vacio) {
                    Spacer(Modifier.height(16.dp))
                    FilaDeComprador(vm)
                }
            },
            pie = {
                PieDeCobro(
                    accion,
                    cargando = vm.cobrando || vm.abriendoTerminal,
                    error = vm.errorCobro,
                    filaCambio = filaCambio,
                    aviso = avisoMixto,
                    apaisado = disp.apaisado,
                )
            },
        )
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(piel.fondo)
            // La página cubre a Vender: un toque no pasa a lo que quedó debajo.
            .pointerInput(Unit) { detectTapGestures { } }
            .statusBarsPadding()
            .navigationBarsPadding()
            .imePadding(),
    ) {
        if (disp.apaisado) cuerpo() else ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) { cuerpo() }
    }
}

/**
 * La página de cobro: encabezado, contenido que se desplaza y pie fijo. El pie mide lo que necesita (botón, aviso, cambio)
 * y el contenido se queda con el resto: nada del pie puede quedar tapado.
 */
@Composable
internal fun PaginaDeCobro(
    encabezado: @Composable () -> Unit,
    contenido: @Composable ColumnScope.() -> Unit,
    pie: @Composable () -> Unit,
) {
    Column(Modifier.fillMaxSize()) {
        encabezado()
        Column(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .v4Desplazable()
                .padding(horizontal = 16.dp)
                .padding(bottom = 16.dp),
            content = contenido,
        )
        pie()
    }
}

/**
 * Flecha redonda (cancela el cobro), «Cobrar» en Archivo y el chip verde de la caja (diseño v4); debajo, las tres teclas de método
 * Efectivo | Tarjeta | Mixto (acostado, una cápsula en la misma fila).
 */
@Composable
private fun BarraDeCobrar(vm: TaquillaViewModel, apaisado: Boolean, conSelector: Boolean) {
    val c = LocalV4.current
    val chip = chipDeTurno(vm.turno?.inicio)
    // Sin red con tarjeta o mixto el chip lo dice (maqueta: «Sin red»).
    val sinRed = CobroConTerminal.sinRed(vm.metodo, vm.cortesia != null, vm.sinConexion)
    val metodoFijo = if (vm.abriendoTerminal) Modifier.alpha(0.4f) else Modifier
    val flecha: @Composable () -> Unit = {
        Box(
            Modifier
                .size(48.dp)
                .background(c.card, CircleShape)
                .border(1.dp, c.line2, CircleShape)
                .clickable(enabled = !vm.cobrando, role = Role.Button, onClickLabel = "Volver a la venta", onClick = vm::cerrarCobro),
            contentAlignment = Alignment.Center,
        ) {
            V4Icono(V4Gl.CaretLeft, c.tx, tam = 22.dp, descripcion = "Volver a la venta")
        }
    }
    if (apaisado) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            flecha()
            Spacer(Modifier.width(12.dp))
            Text("Cobrar", color = c.tx, style = V4Letra.Section.copy(fontSize = 22.sp, lineHeight = 26.sp), maxLines = 1)
            if (conSelector) {
                Spacer(Modifier.width(16.dp))
                SelectorDeMetodo(vm, fichas = false, modifier = Modifier.weight(1f).then(metodoFijo))
            }
        }
        return
    }
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 12.dp, bottom = 12.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            flecha()
            Spacer(Modifier.width(16.dp))
            mx.boletera.mobile.ui.comun.ConLetraAcotada {
                Text("Cobrar", color = c.tx, style = V4Letra.Title, maxLines = 1)
            }
            Spacer(Modifier.weight(1f))
            mx.boletera.mobile.ui.comun.ConLetraAcotada {
                if (sinRed) V4Insignia("Sin red", V4Tono.Error) else V4Insignia(chip, V4Tono.Ok)
            }
        }
        if (conSelector) {
            Spacer(Modifier.height(16.dp))
            SelectorDeMetodo(vm, fichas = true, modifier = metodoFijo)
        }
    }
}

/**
 * «Total a cobrar», la cifra grande, «2 boletos · Oro · Clásico Regio» y, si el servidor ya calculó el total, la marca de que está
 * calculado (no «confirmado»: una cotización no es la orden, TaquillaRonda7Test). Los estados raros (sin señal, calculando, error, otro
 * total) salen de `EstadoDelTotal`.
 */
@Composable
private fun EncabezadoDelTotal(vm: TaquillaViewModel, cot: Cotizacion.Lista, mostrarTotal: Boolean) {
    val piel = LocalPiel.current
    val c = LocalV4.current
    // Tarjeta del evento (diseño v4): qué se está vendiendo, en una línea que se lee de un vistazo antes de cobrar.
    val funcion = vm.funcionActual()
    val evento = funcion?.titulo?.takeIf { it.isNotBlank() }
    val resumen = resumenDelPie(vm.cantidad, vm.zonaActual()?.nombre)
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(14.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            // El cartel del evento (diseño 08), el mismo de «Elegir función»; sin función, el ícono de boletos.
            if (funcion != null) {
                PosterDeEvento(funcion.imagen, funcion.titulo, funcion.inicio, ancho = 48.dp, color = mx.boletera.mobile.ui.v4.V4Oro.C400, conFecha = false, zona = funcion.zona)
            } else {
                V4IconoModulo("boletos", tam = 44.dp)
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                if (evento != null) {
                    Text(evento, color = c.tx, style = V4Letra.Strong, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                }
                Text(resumen, color = c.tx2, style = V4Letra.Meta, maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            }
        }
    }
    Spacer(Modifier.height(12.dp))
    // «Total a cobrar»: la cifra grande en su propia tarjeta. Si el servidor ya la calculó, lleva la marca verde de calculado (no
    // «confirmado»: una cotización no es la orden, TaquillaRonda7Test). Los estados raros salen de `EstadoDelTotal`.
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 18.dp, vertical = 14.dp)) {
        Text("Total a cobrar", color = c.tx2, style = V4Letra.Label.copy(fontSize = 15.sp))
        mx.boletera.mobile.ui.comun.ConLetraAcotada {
            Monto(
                if (mostrarTotal) dinero(cot.total) else "…",
                tamano = 56.sp,
                color = c.tx,
                modifier = Modifier.fillMaxWidth(),
            )
        }
        // Lo que costaría con cada forma de pago, cuando no cuestan igual.
        val porForma = if (mostrarTotal && vm.cortesia == null) textoPorForma(cot.porForma, cot.ahorros) else null
        if (porForma != null) Text(porForma, color = c.tx2, style = V4Letra.Meta)
        // «Total calculado por el servidor» se quitó (Adam, 21-12-2026): es jerga. Si la orden fija otra cifra, `EstadoDelTotal` lo dice.
        EstadoDelTotal(vm)
    }
    // Un poco menos de aire aquí: con las fichas de billetes sugeridos (dos filas) todo cabe sin desplazar en un teléfono de 900 dp.
    Spacer(Modifier.height(14.dp))
}

/** Aviso del cobro con terminal: ámbar («El total cambió», «No pasó») o rojo (sin red). */
@Composable
internal fun BannerDeCobro(titulo: String, detalle: String, error: Boolean = false) {
    val c = LocalV4.current
    Column(
        Modifier
            .fillMaxWidth()
            .padding(bottom = 10.dp)
            .background(if (error) c.badBg else c.warnBg, RoundedCornerShape(V4Dim.RLg))
            .padding(horizontal = 16.dp, vertical = 12.dp),
    ) {
        Texto(titulo, color = if (error) c.bad else c.goldText, peso = FontWeight.Bold)
        Spacer(Modifier.height(2.dp))
        Texto(detalle, color = c.tx)
    }
}

/** «Cobro con terminal bancaria»: en este paso todavía no se pasa la tarjeta. */
@Composable
private fun InfoDeTerminal(sinRed: Boolean) {
    val c = LocalV4.current
    Column(
        Modifier
            .fillMaxWidth()
            .padding(top = 6.dp)
            .background(c.bg2, RoundedCornerShape(V4Dim.RLg))
            .padding(horizontal = 16.dp, vertical = 14.dp),
    ) {
        Texto(CobroConTerminal.TITULO_TERMINAL, color = c.tx, peso = FontWeight.Bold)
        Spacer(Modifier.height(4.dp))
        Texto(
            if (sinRed) CobroConTerminal.SIN_CONFIRMAR_NO_SE_USA else CobroConTerminal.ANTES_DE_LA_TERMINAL,
            color = c.tx2,
        )
    }
}

/** La cifra clave del efectivo, grande y teñida de su color: «Cambio $317.20» (verde) o «Faltan $30.00» (rojo), con lo recibido. */
@Composable
private fun TarjetaDeCambio(titulo: String, monto: String, recibido: String, color: androidx.compose.ui.graphics.Color) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    val fondo = if (color == c.bad || color == LocalPiel.current.peligro) c.badBg else c.okBg
    // Con letra grande el «Recibido» baja a su renglón y la cifra no se corta.
    val apilada = LocalDensity.current.fontScale >= 1.3f
    Column(
        Modifier
            .fillMaxWidth()
            .background(fondo, forma)
            .padding(horizontal = 20.dp, vertical = 14.dp),
    ) {
        if (apilada) {
            Text(titulo, color = color, style = V4Letra.Strong.copy(fontSize = 18.sp), maxLines = 1)
            Text("Recibido $recibido", color = c.tx2, style = V4Letra.Meta, maxLines = 1)
        } else {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text(titulo, color = color, style = V4Letra.Strong.copy(fontSize = 18.sp), maxLines = 1, modifier = Modifier.weight(1f))
                Text("Recibido $recibido", color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp), maxLines = 1)
            }
        }
        Monto(monto, color = color, tamano = 44.sp, modifier = Modifier.fillMaxWidth())
    }
}

/** Teléfono acostado: lo del lado izquierdo y lo del derecho van lado a lado; si no, una columna. */
@Composable
internal fun DosColumnasSiApaisado(
    apaisado: Boolean,
    izquierda: @Composable ColumnScope.() -> Unit,
    derecha: @Composable ColumnScope.() -> Unit,
) {
    if (apaisado) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(20.dp)) {
            Column(Modifier.weight(1f), content = izquierda)
            Column(Modifier.weight(1f), content = derecha)
        }
    } else {
        Column(Modifier.fillMaxWidth()) {
            izquierda()
            Spacer(Modifier.height(6.dp))
            derecha()
        }
    }
}

/**
 * Qué pasa con el total: confirmándose con el servidor (con su progreso), sin poder confirmarse (con «Reintentar») o
 * confirmado (y, si cambió, cuánto cobrar). Nunca una cifra de terminal sin confirmar.
 */
@Composable
private fun EstadoDelTotal(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val estimado = (vm.cotizacion as? Cotizacion.Lista)?.estimado == true
    when {
        // Sin señal en efectivo se cobra con un total estimado: se dice, y se dice que el servidor lo confirma al enviar.
        estimado -> Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Texto("Sin señal · reintentando…", color = piel.aviso, peso = FontWeight.SemiBold)
            Texto(VentaSinSenal.TOTAL_ESTIMADO + " " + VentaSinSenal.SE_ENVIA_SOLA, color = piel.tintaSuave)
        }
        vm.verificando && vm.totalTarda && !vm.abriendoTerminal -> Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Texto(TotalConfirmado.TARDA, color = piel.aviso, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            BotonContorno("Reintentar", vm::reintentarTotal)
        }
        vm.verificando -> Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            CircularProgressIndicator(color = piel.acento, strokeWidth = 3.dp, modifier = Modifier.size(22.dp))
            Spacer(Modifier.width(10.dp))
            Texto(TotalConfirmado.CONFIRMANDO, color = piel.tintaSuave, modifier = Modifier.weight(1f))
        }
        vm.errorVerificacion != null -> Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
            Texto(vm.errorVerificacion.orEmpty(), color = piel.peligro, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            BotonContorno("Reintentar", vm::reintentarTotal)
        }
        vm.avisoDeTotal != null -> Texto(
            vm.avisoDeTotal.orEmpty(),
            color = piel.aviso,
            peso = FontWeight.SemiBold,
            modifier = Modifier.padding(vertical = 6.dp),
        )
        // «Total calculado por el servidor…» se quitó: era jerga. Si la orden fija otra cifra, `avisoDeTotal` (arriba) dice cuánto ajustar.
    }
}

/**
 * Pie fijo de la página de cobro: el cambio (efectivo), lo que falta (mixto), el error si lo hay y UNA pastilla «Confirmar cobro $X»
 * con su paloma. Teléfono acostado: el cambio y el botón lado a lado, para no gastar alto.
 */
@Composable
internal fun PieDeCobro(
    accion: AccionDeCobro,
    cargando: Boolean,
    error: String?,
    filaCambio: (@Composable () -> Unit)? = null,
    aviso: String? = null,
    apaisado: Boolean,
) {
    val piel = LocalPiel.current
    // Botones del pie: la letra se acota a 1.5 para que «Confirmar cobro $450.00» no pase a tres renglones ni se corte.
    mx.boletera.mobile.ui.comun.ConLetraAcotada(1.5f) {
        Column(Modifier.fillMaxWidth().background(piel.fondo)) {
            Linea()
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 12.dp, bottom = 12.dp)) {
                val boton: @Composable (Modifier) -> Unit = { m ->
                    BotonGrande(
                        accion.texto,
                        accion.onClick,
                        modifier = m,
                        habilitado = accion.habilitada,
                        cargando = cargando,
                        alto = AlturaBotonPrincipal,
                        icono = Icons.Outlined.CheckCircle,
                    )
                }
                ErrorDeCobro(error)
                aviso?.let { Texto(it, color = piel.aviso, peso = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 8.dp)) }
                if (apaisado && filaCambio != null) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) { filaCambio() }
                        boton(Modifier.weight(1f))
                    }
                } else {
                    if (filaCambio != null) {
                        filaCambio()
                        Spacer(Modifier.height(12.dp))
                    }
                    boton(Modifier)
                }
            }
        }
    }
}

/** Las fichas llenan todo el ancho, de dos en dos (no dejan un hueco a la derecha): «Exacto», los billetes y «Otro monto». */
@Composable
private fun FilasDeFichas(fichas: List<Ficha>) {
    fichas.chunked(2).forEach { fila ->
        Row(Modifier.fillMaxWidth().padding(bottom = 10.dp), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            fila.forEach { f -> FichaDeBillete(f.texto, f.elegida, Modifier.weight(1f), f.accion) }
            repeat(2 - fila.size) { Spacer(Modifier.weight(1f)) }
        }
    }
}

private class Ficha(val texto: String, val elegida: Boolean, val accion: () -> Unit)

@Composable
private fun ErrorDeCobro(error: String?) {
    val piel = LocalPiel.current
    error?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(vertical = 6.dp)) }
}

/**
 * Últimos 4 dígitos o número de autorización de la terminal. Opcional. El API de cobro todavía no tiene un campo para
 * guardarlo, así que queda solo en este teléfono (se ve en el comprobante de aquí y en el Corte).
 */
@OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
@Composable
internal fun CampoReferenciaTarjeta(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    // Al tocar el campo se desplaza hasta quedar a la vista, sobre el pie fijo y el teclado (TQ-A4-14).
    val aVista = remember { androidx.compose.foundation.relocation.BringIntoViewRequester() }
    val alcance = rememberCoroutineScope()
    OutlinedTextField(
        value = vm.referenciaTarjeta,
        onValueChange = { vm.referenciaTarjeta = it.filter { c -> c.isLetterOrDigit() }.take(12) },
        modifier = Modifier
            .fillMaxWidth()
            .heightIn(min = AlturaBoton)
            .padding(top = 6.dp)
            .bringIntoViewRequester(aVista)
            .onFocusEvent { if (it.isFocused) alcance.launch { aVista.bringIntoView() } },
        label = { Texto("Referencia de la terminal (opcional)", color = piel.tintaSuave, tamano = 16.sp) },
        placeholder = { Texto("Últimos 4 o autorización", color = piel.tintaSuave) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
        textStyle = TextStyle(color = piel.tinta, fontSize = 20.sp),
        shape = RoundedCornerShape(16.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = piel.acento,
            unfocusedBorderColor = piel.borde,
            cursorColor = piel.acento,
        ),
    )
}

@Composable
private fun FichaDeBillete(texto: String, elegida: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(50)
    // Ficha del diseño v4: la elegida es negra con letra champaña (en Noche, champaña con letra negra); el resto, blanca con filo.
    Box(
        modifier
            .heightIn(min = AlturaBoton)
            .clip(forma)
            .background(if (elegida) c.ink else c.card)
            .border(1.dp, if (elegida) c.ink else c.line2, forma)
            .semantics { selected = elegida }
            .clickable(role = Role.RadioButton, onClick = onClick)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        // Los billetes («$500», «Exacto», «Otro monto») no pasan de 1.3: en la mitad del ancho no caben a 2.0 y se cortaban (TQ-A4-11).
        mx.boletera.mobile.ui.comun.ConLetraAcotada {
            Text(
                texto,
                color = if (elegida) c.onInk else c.tx,
                style = V4Letra.Strong.copy(fontSize = 18.sp, fontFamily = V4Fuentes.Ancho),
                textAlign = TextAlign.Center,
                maxLines = 1,
            )
        }
    }
}

/**
 * PIN del gerente para una cortesía (con motivo) o un código de descuento (con el código). El PIN se comprueba en el
 * servidor antes de aplicarlo: nunca se guarda en el teléfono.
 */
@Composable
internal fun HojaAutorizar(vm: TaquillaViewModel, tipo: TipoAutorizacion) {
    val piel = LocalPiel.current
    var pin by rememberSaveable { mutableStateOf("") }
    var texto by rememberSaveable { mutableStateOf("") }

    HojaInferior(onCerrar = vm::cancelarAutorizacion) {
        Texto(
            if (tipo == TipoAutorizacion.CORTESIA) "Cortesía" else "Código de descuento",
            tamano = 22.sp,
            peso = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        Texto(
            if (tipo == TipoAutorizacion.CORTESIA) "Los boletos salen sin cobro. Pide el PIN del gerente y un motivo."
            else "Pide el PIN del gerente y escribe el código.",
            color = piel.tintaSuave,
        )
        Spacer(Modifier.height(12.dp))
        CampoDeAutorizacion(
            valor = texto,
            onCambio = { texto = if (tipo == TipoAutorizacion.CODIGO) it.uppercase().take(24) else it.take(60) },
            etiqueta = if (tipo == TipoAutorizacion.CORTESIA) "Motivo (ej. invitado del cliente)" else "Código",
            teclado = KeyboardType.Ascii,
        )
        Spacer(Modifier.height(10.dp))
        CampoDeAutorizacion(
            valor = pin,
            onCambio = { pin = it.filter(Char::isDigit).take(8) },
            etiqueta = "PIN de gerente",
            teclado = KeyboardType.NumberPassword,
            oculto = true,
        )
        vm.errorAutorizar?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 10.dp)) }
        Spacer(Modifier.height(14.dp))
        BotonGrande(
            if (tipo == TipoAutorizacion.CORTESIA) "Autorizar cortesía" else "Aplicar código",
            onClick = {
                if (tipo == TipoAutorizacion.CORTESIA) vm.autorizarCortesia(pin, texto) else vm.autorizarCodigo(pin, texto)
            },
            cargando = vm.verificandoPin,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(10.dp))
        BotonContorno("Cancelar", vm::cancelarAutorizacion, habilitado = !vm.verificandoPin)
    }
}

@Composable
internal fun CampoDeAutorizacion(
    valor: String,
    onCambio: (String) -> Unit,
    etiqueta: String,
    teclado: KeyboardType,
    oculto: Boolean = false,
    ejemplo: String? = null,
) {
    val piel = LocalPiel.current
    OutlinedTextField(
        value = valor,
        onValueChange = onCambio,
        modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
        label = { Texto(etiqueta, color = piel.tintaSuave, tamano = 16.sp) },
        placeholder = ejemplo?.let { { Texto(it, color = piel.tintaSuave, tamano = 16.sp) } },
        singleLine = true,
        visualTransformation = if (oculto) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        keyboardOptions = KeyboardOptions(keyboardType = teclado),
        textStyle = TextStyle(color = piel.tinta, fontSize = 20.sp),
        shape = RoundedCornerShape(16.dp),
        colors = OutlinedTextFieldDefaults.colors(
            focusedBorderColor = piel.acento,
            unfocusedBorderColor = piel.borde,
            cursorColor = piel.acento,
        ),
    )
}

/**
 * Éxito de la venta, UN solo componente para efectivo, tarjeta, mixto y cortesía (TQ-B1). Lo primero que se lee, bajo
 * «COBRADO», es lo que el cajero necesita hacer ahora: en efectivo, el cambio a entregar en grande y en verde; en
 * tarjeta, el total cobrado. El folio y el resto del detalle van debajo, y «Nueva venta» queda fija abajo sin tapar nada.
 */
@Composable
internal fun VentaCobradaScreen(
    exito: ExitoVenta,
    onNueva: () -> Unit,
    onEntregar: (() -> Unit)? = null,
    /** T1: mandar los boletos al cliente (WhatsApp, correo u otra app). Null si la venta aún no llega al servidor. */
    onEnviar: (() -> Unit)? = null,
    /** T3: anular esta venta con el PIN del gerente. Null si aún no hay orden. */
    onAnular: (() -> Unit)? = null,
    /** T5: ventas guardadas sin señal que esperan enviarse (con esta incluida). */
    pendientes: Int = 0,
) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val cobro = exito.cobro
    val hero = heroDeExito(exito.metodo, exito.cortesia, exito.cambio, cobro.total)
    // Las cifras grandes ya son enormes: con la letra del teléfono al 200 % no crecen más (no caben en una línea).
    val escala = LocalDensity.current.fontScale.coerceAtLeast(1f)
    fun cifra(sp: Float) = (sp / escala).sp
    val encabezado: @Composable ColumnScope.() -> Unit = {
        // Si la terminal del banco quedó con otra cifra que la orden, eso se lee ANTES que el total (A6-TAQUILLA-03).
        if (exito.incidente && exito.aviso != null) {
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(bottom = 12.dp)
                    .background(piel.aviso.copy(alpha = 0.16f), RoundedCornerShape(16.dp))
                    .border(2.dp, piel.aviso, RoundedCornerShape(16.dp))
                    .padding(14.dp),
            ) {
                Texto("Revisa la terminal", peso = FontWeight.Bold, tamano = 20.sp, color = piel.aviso)
                Texto(exito.aviso, peso = FontWeight.SemiBold)
            }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.Center) {
            val tono = if (exito.sinEnviar) piel.aviso else piel.exito
            val icono = if (exito.sinEnviar) Icons.Outlined.CloudUpload else Icons.Outlined.CheckCircle
            Icon(icono, contentDescription = null, tint = tono, modifier = Modifier.size(if (disp.apaisado) 40.dp else 56.dp))
            Spacer(Modifier.width(12.dp))
            Monto(VentaSinSenal.encabezado(exito.sinEnviar, exito.cortesia), tamano = cifra(if (disp.apaisado) 32f else 40f), color = tono)
        }
        Spacer(Modifier.height(if (disp.apaisado) 8.dp else 16.dp))
        Texto(hero.etiqueta, color = piel.tintaSuave, alineacion = TextAlign.Center, tamano = 20.sp, peso = FontWeight.SemiBold)
        Monto(
            dinero(hero.monto),
            tamano = cifra(if (hero.esCambio) (if (disp.apaisado) 64f else 80f) else 56f),
            color = if (hero.esCambio) piel.exito else piel.tinta,
            alineacion = TextAlign.Center,
        )
        if (exito.sinEnviar) {
            Spacer(Modifier.height(10.dp))
            Pastilla(VentaSinSenal.textoPendientes(maxOf(1, pendientes)) + " · sin señal", piel.aviso, conPunto = true)
        }
    }
    val detalle: @Composable ColumnScope.() -> Unit = {
        exito.aviso?.takeIf { !exito.incidente }?.let {
            Texto(
                it,
                color = piel.aviso,
                peso = FontWeight.SemiBold,
                alineacion = TextAlign.Center,
                modifier = Modifier.padding(bottom = 12.dp),
            )
        }
        Column(
            Modifier.fillMaxWidth().background(piel.superficie, RoundedCornerShape(20.dp)).padding(16.dp),
        ) {
            // El total solo aparte cuando la cifra grande de arriba es OTRA (el cambio, o la cortesía): si no, saldría dos veces.
            if (hero.esCambio || exito.cortesia) FilaMonto("Total", dinero(cobro.total), grande = true)
            if (cobro.boletos > 0) FilaMonto("Boletos", cobro.boletos.toString())
            FilaMonto("Pago", if (exito.cortesia) "Cortesía" else exito.metodo.etiqueta)
            if (exito.metodo == MetodoPago.MIXTO && exito.efectivoMixto != null && !exito.cortesia) {
                FilaMonto("En efectivo", dinero(exito.efectivoMixto))
                FilaMonto("Con tarjeta", dinero(maxOf(0.0, redondear2(cobro.total - exito.efectivoMixto))))
            } else if (exito.metodo == MetodoPago.EFECTIVO && exito.recibido != null) {
                FilaMonto("Recibido", dinero(exito.recibido))
            }
            exito.referencia?.let { FilaMonto("Referencia", it) }
            Spacer(Modifier.height(6.dp))
            if (exito.sinEnviar) {
                // Todavía no hay orden en el servidor: ni folio ni recibo. Se dice qué sigue, sin alarmar.
                Texto(VentaSinSenal.GUARDADA_DETALLE + " El total final lo fija el servidor al recibirla.", color = piel.tintaSuave)
            } else {
                Texto("Folio", color = piel.tintaSuave)
                // Monoespaciado y en una línea: la O y el 0 se distinguen y el folio nuevo (ORD-XXXX-XXXX-XXXX) no se parte.
                Folio(cobro.folio, Modifier.fillMaxWidth().padding(top = 2.dp), tamano = cifra(26f), peso = FontWeight.Bold)
            }
        }
    }

    if (disp.dosPaneles) {
        Row(Modifier.fillMaxSize().padding(20.dp), horizontalArrangement = Arrangement.spacedBy(24.dp)) {
            Column(
                Modifier.weight(1f).fillMaxHeight().verticalScroll(rememberScrollState()),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.Center,
                content = encabezado,
            )
            Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.SpaceBetween) {
                Column(Modifier.weight(1f).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.Center, content = detalle)
                Spacer(Modifier.height(10.dp))
                AccionesDeExito(onNueva, onEntregar, onEnviar, onAnular)
            }
        }
    } else {
        ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
            Column(Modifier.fillMaxSize()) {
                Column(
                    Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 16.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    encabezado()
                    Spacer(Modifier.height(16.dp))
                    detalle()
                    // Aire igual a la barra de abajo: lo último nunca queda debajo de «Nueva venta».
                    Spacer(Modifier.height(24.dp))
                }
                Column(Modifier.fillMaxWidth().background(piel.superficie).padding(horizontal = 20.dp, vertical = 12.dp)) {
                    AccionesDeExito(onNueva, onEntregar, onEnviar, onAnular)
                }
            }
        }
    }
}

/**
 * Lo que sigue después de cobrar: «Nueva venta» (lo más común) y, aparte, mandar los boletos al cliente (T1), «Entregar» de esta
 * misma orden sin volver a buscar el folio (TQ-A4-21) y «Anular» (T3, con el PIN del gerente). Lo menos común, más chico.
 */
@Composable
private fun AccionesDeExito(onNueva: () -> Unit, onEntregar: (() -> Unit)?, onEnviar: (() -> Unit)?, onAnular: (() -> Unit)?) {
    val piel = LocalPiel.current
    BotonGrande("Nueva venta", onClick = onNueva, alto = AlturaBotonPrincipal)
    if (onEnviar != null) {
        Spacer(Modifier.height(8.dp))
        BotonContorno("Enviar o imprimir boletos", onEnviar, color = piel.acento, icono = Ph.Export)
    }
    if (onEntregar != null || onAnular != null) {
        Spacer(Modifier.height(8.dp))
        // «Marcar entregada» es el estado de la orden (no se confunde con «Enviar boletos»); «Anular» es lo menos común y va como
        // texto, no como otro botón de contorno: tres cajas iguales debajo de «Nueva venta» eran ruido (capturas reales de Android).
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            if (onEntregar != null) BotonContorno("Marcar entregada", onEntregar, Modifier.weight(1f), color = piel.tinta, alto = 56.dp)
            if (onAnular != null) {
                Box(
                    Modifier
                        .weight(if (onEntregar != null) 0.8f else 1f)
                        .heightIn(min = 56.dp)
                        .clickable(role = Role.Button, onClickLabel = "Anular esta venta", onClick = onAnular),
                    contentAlignment = Alignment.Center,
                ) {
                    Texto("Anular venta", color = piel.peligro, peso = FontWeight.SemiBold, tamano = 17.sp, alineacion = TextAlign.Center)
                }
            }
        }
    }
}
