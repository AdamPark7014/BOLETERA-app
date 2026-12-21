package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.WifiOff
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.ReglasTeclado
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4FilaDeCifra
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4Tarjeta
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics

/** Texto del monto tecleado con comas de millar: «1234.5» → «$1,234.5». Vacío = «$0». */
internal fun montoTecleado(texto: String): String {
    if (texto.isEmpty()) return "$0"
    val entero = texto.substringBefore('.')
    val resto = if (texto.contains('.')) "." + texto.substringAfter('.') else ""
    val conComas = entero.reversed().chunked(3).joinToString(",").reversed()
    return "$" + conComas.ifEmpty { "0" } + resto
}

/**
 * Lo que se escribe en el campo (cuando el teclado de la caja no cabe) pasa por las mismas reglas que el teclado de
 * la caja: solo números y un punto (la coma cuenta como punto), 2 decimales, 7 enteros, sin ceros a la izquierda.
 */
internal fun filtrarMonto(texto: String): String {
    var r = ""
    for (c in texto) {
        r = when {
            c.isDigit() -> teclear(r, c.toString())
            c == '.' || c == ',' -> teclear(r, ".")
            else -> r
        }
    }
    return r
}

/** Qué se le dice a quien va a abrir el turno: cada estado tiene su propio texto, ícono y botón (G5, G6). */
internal enum class EstadoApertura { LISTO, ABRIENDO, SIN_SENAL, ERROR, COMPROBANDO, SERVIDOR_FALLA }

/**
 * `servidor` es lo que contestó el servidor al preguntarle antes de abrir (null = no se pregunta, como en las pruebas
 * viejas): mientras contesta o si falla, el botón no ofrece «Abrir turno» como si todo estuviera bien (TQ-A4-08).
 */
internal fun estadoDeApertura(
    abriendo: Boolean,
    enLinea: Boolean,
    error: String?,
    servidor: EstadoServidor? = null,
): EstadoApertura = when {
    abriendo -> EstadoApertura.ABRIENDO
    !enLinea -> EstadoApertura.SIN_SENAL
    error != null -> EstadoApertura.ERROR
    servidor is EstadoServidor.Probando || servidor is EstadoServidor.Lento -> EstadoApertura.COMPROBANDO
    servidor is EstadoServidor.Falla -> EstadoApertura.SERVIDOR_FALLA
    else -> EstadoApertura.LISTO
}

/**
 * Sin turno no se vende: se abre con el efectivo con el que empieza la caja.
 *
 * - El teclado numérico NUNCA se corta (B1): se mide el encabezado y, si las 4 filas caben con teclas de 56 dp o más,
 *   se dibuja con el alto exacto; si no (letra 2.0, teléfono chico), se cambia a un campo con el teclado del teléfono.
 * - En tableta el teclado va centrado y de máximo 480 dp (G3); en horizontal, encabezado y botón a la izquierda y el
 *   teclado completo a la derecha.
 * - El botón vive FIJO abajo, fuera del desplazamiento. Abrir el turno pide al servidor, así que tiene sus cuatro
 *   estados: listo, abriendo (progreso), sin señal (botón apagado con su razón) y error con «Reintentar» (G5, G6).
 * - Atajos de $0, $500 y $1,000: lo más común se abre con dos toques.
 */
@Composable
internal fun AbrirTurnoScreen(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val disp = rememberDisposicion()
    val enLinea = rememberEnLinea()
    var fondoTexto by rememberSaveable { mutableStateOf("") }
    // v2 §4.6: con un fondo anterior, un solo botón «Abrir con $500»; el teclado sale con «Otro monto».
    var otroMonto by rememberSaveable { mutableStateOf(false) }
    val anterior = vm.fondoAnterior
    val rapida = anterior != null && !otroMonto
    val fondo = if (rapida) anterior ?: 0.0 else montoDeTexto(fondoTexto) ?: 0.0

    // Al llegar se le pregunta al servidor si contesta; la apertura se ofrece cuando contesta bien.
    LaunchedEffect(Unit) { vm.sondearServidor() }

    val alTeclear: (String) -> Unit = { fondoTexto = teclear(fondoTexto, it); vm.limpiarErrorAbrir() }
    val alEscribir: (String) -> Unit = { fondoTexto = filtrarMonto(it); vm.limpiarErrorAbrir() }

    if (rapida) {
        AperturaRapida(vm, enLinea, anterior ?: 0.0, onOtroMonto = { otroMonto = true; fondoTexto = ""; vm.limpiarErrorAbrir() })
        return
    }
    // El resumen es el monto tecleado; ya no hay atajos de $0/$500/$1,000 (v2: eran tres decisiones sin dato).
    val resumen: @Composable () -> Unit = { ResumenDeFondo(fondoTexto) }
    val campo: @Composable () -> Unit = {
        CampoBT(
            valor = fondoTexto,
            onCambio = alEscribir,
            etiqueta = "Fondo de caja (pesos)",
            ayuda = "Escribe cuánto efectivo hay en la caja.",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
        )
    }
    val pie: @Composable ColumnScope.() -> Unit = {
        PieDeApertura(vm, enLinea, fondo)
    }
    val maxTeclado = MedidasEquipo.TECLADO_MAX_DP.dp

    if (disp.dosPaneles) {
        // Horizontal y tableta ancha: encabezado y botón a un lado, el teclado entero al otro; cada panel de ≤ 480 dp.
        Box(Modifier.fillMaxSize().imePadding(), contentAlignment = Alignment.TopCenter) {
            Row(
                Modifier.widthIn(max = maxTeclado * 2 + 40.dp).fillMaxSize().padding(horizontal = 20.dp, vertical = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(20.dp),
            ) {
                Column(Modifier.weight(1f).fillMaxHeight()) {
                    Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center,
                    ) { ResumenDeFondo(fondoTexto) }
                    Spacer(Modifier.height(10.dp))
                    ConLetraAcotada(LETRA_TOPE_PIE) { Column(Modifier.fillMaxWidth(), content = pie) }
                }
                BoxWithConstraints(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                    if (ReglasTeclado.cabe(maxHeight.value)) {
                        TecladoNumerico(
                            onTecla = alTeclear,
                            modifier = Modifier.widthIn(max = maxTeclado).fillMaxWidth().height(minOf(maxHeight, ReglasTeclado.altoMaximoDp.dp)),
                            alturaTecla = ReglasTeclado.TECLA_MIN_DP.dp,
                            llenarAlto = true,
                            separacion = ReglasTeclado.SEPARACION_DP.dp,
                        )
                    } else {
                        Column(Modifier.widthIn(max = maxTeclado).fillMaxSize().verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.Center) {
                            campo()
                        }
                    }
                }
            }
        }
    } else {
        Column(Modifier.fillMaxSize().imePadding()) {
            TecladoOCampo(
                modifier = Modifier.weight(1f).fillMaxWidth(),
                // El encabezado se dibuja a letra 1.3 como mucho: con 2.0 comía tanto alto que el teclado ya no cabía y se caía al campo de
                // texto de otro teclado (A6-TAQUILLA-24); a 1.3 el mismo teclado numérico sirve a todas las escalas.
                encabezado = {
                    ConLetraAcotada {
                        Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.TopCenter) {
                            Column(Modifier.widthIn(max = maxTeclado).fillMaxWidth().padding(horizontal = 20.dp)) { resumen() }
                        }
                    }
                },
                teclado = { alto ->
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                        TecladoNumerico(
                            onTecla = alTeclear,
                            modifier = Modifier.widthIn(max = maxTeclado).fillMaxWidth().height(alto).padding(horizontal = 20.dp),
                            alturaTecla = ReglasTeclado.TECLA_MIN_DP.dp,
                            llenarAlto = true,
                            separacion = ReglasTeclado.SEPARACION_DP.dp,
                        )
                    }
                },
                alternativa = {
                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                        Column(
                            Modifier
                                .widthIn(max = maxTeclado)
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 20.dp, vertical = 8.dp),
                        ) {
                            resumen()
                            Spacer(Modifier.height(12.dp))
                            campo()
                        }
                    }
                },
            )
            Box(Modifier.fillMaxWidth().background(piel.superficie), contentAlignment = Alignment.TopCenter) {
                ConLetraAcotada(LETRA_TOPE_PIE) {
                    Column(Modifier.widthIn(max = maxTeclado).fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp), content = pie)
                }
            }
        }
    }
}

/** Título, pregunta y monto tecleado. Su alto es el real: el teclado ocupa lo que sobra. */
@Composable
private fun ResumenDeFondo(fondoTexto: String) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
        Monto("ABRIR TURNO", tamano = 30.sp)
        Texto("¿Con cuánto efectivo empieza tu caja?", color = piel.tintaSuave, alineacion = TextAlign.Center)
        Spacer(Modifier.height(8.dp))
        Column(
            Modifier
                .fillMaxWidth()
                .background(piel.superficie, RoundedCornerShape(20.dp))
                .padding(top = 10.dp, bottom = 18.dp, start = 16.dp, end = 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Texto("Fondo de caja inicial", color = piel.tintaSuave)
            // Con aire debajo: la cifra de 44 sp ya no toca el borde de la tarjeta al desplazar en horizontal (A6-TAQUILLA-13).
            Monto(montoTecleado(fondoTexto), tamano = 44.sp, alineacion = TextAlign.Center, modifier = Modifier.padding(bottom = 4.dp))
        }
    }
}

/**
 * Abrir con el fondo de la última vez: el monto grande y un solo botón. «Otro monto» saca el teclado. Es lo que hace casi
 * siempre quien abre caja (Square: «Starting cash» con el último valor): 1 toque y sin teclear.
 */
@Composable
private fun AperturaRapida(vm: TaquillaViewModel, enLinea: Boolean, fondo: Double, onOtroMonto: () -> Unit) {
    val piel = LocalPiel.current
    val maxAncho = MedidasEquipo.TECLADO_MAX_DP.dp
    Column(Modifier.fillMaxSize()) {
        Column(
            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
        ) {
            ConLetraAcotada {
                Column(Modifier.widthIn(max = maxAncho), horizontalAlignment = Alignment.CenterHorizontally) {
                    Texto("Fondo de caja", color = piel.tintaSuave, tamano = 20.sp, peso = FontWeight.SemiBold, alineacion = TextAlign.Center)
                    Spacer(Modifier.height(6.dp))
                    Monto(billete(fondo), tamano = 64.sp, alineacion = TextAlign.Center)
                    Spacer(Modifier.height(10.dp))
                    Texto("Con lo que abriste la última vez. Si hoy es otro, toca «Otro monto».", color = piel.tintaSuave, alineacion = TextAlign.Center)
                }
            }
        }
        Box(Modifier.fillMaxWidth().background(piel.superficie), contentAlignment = Alignment.TopCenter) {
            ConLetraAcotada(LETRA_TOPE_PIE) {
                Column(Modifier.widthIn(max = maxAncho).fillMaxWidth().padding(horizontal = 20.dp, vertical = 12.dp)) {
                    PieDeApertura(vm, enLinea, fondo, textoAbrir = "Abrir con ${billete(fondo)}") {
                        Spacer(Modifier.height(10.dp))
                        BotonContorno("Otro monto", onOtroMonto, alto = 56.dp)
                    }
                }
            }
        }
    }
}

/** Línea de estado de la apertura: ícono (o progreso) y texto en la tinta normal; el color solo acompaña. */
@Composable
private fun AvisoDeApertura(texto: String, color: Color, icono: ImageVector?, modifier: Modifier = Modifier) {
    val piel = LocalPiel.current
    Row(
        modifier
            .fillMaxWidth()
            .padding(bottom = 8.dp)
            .background(color.copy(alpha = 0.16f), RoundedCornerShape(14.dp))
            .border(1.dp, color.copy(alpha = 0.6f), RoundedCornerShape(14.dp))
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (icono != null) {
            Icon(icono, contentDescription = null, tint = color, modifier = Modifier.size(28.dp))
        } else {
            CircularProgressIndicator(color = color, strokeWidth = 3.dp, modifier = Modifier.size(24.dp))
        }
        Spacer(Modifier.width(10.dp))
        Texto(texto, color = piel.tinta, modifier = Modifier.weight(1f))
    }
}

/**
 * El botón de abrir y lo que dice de su estado:
 *  - abriendo: «Abriendo el turno…» con progreso y el botón con su rueda;
 *  - sin señal: dice que abrir necesita conexión y el botón queda apagado con la razón escrita;
 *  - error: el motivo en rojo con ícono, y el botón pasa a «Reintentar».
 */
@Composable
private fun ColumnScope.PieDeApertura(
    vm: TaquillaViewModel,
    enLinea: Boolean,
    fondo: Double,
    textoAbrir: String? = null,
    extra: @Composable ColumnScope.() -> Unit = {},
) {
    val piel = LocalPiel.current
    val estado = estadoDeApertura(vm.abriendoTurno, enLinea, vm.errorAbrir, vm.servidor)
    val servidor = vm.servidor
    // El cobro falló porque no hay un turno activo de este cajero en esta caja: se dice aquí, una vez, y el botón de abajo abre uno.
    vm.avisoSinTurno?.let { AvisoDeApertura(it, piel.aviso, Icons.Outlined.ErrorOutline) }
    when (estado) {
        EstadoApertura.COMPROBANDO -> AvisoDeApertura(
            if (servidor is EstadoServidor.Lento) "El servidor tarda en contestar. Espera un momento o toca Reintentar." else "Conectando con el servidor…",
            if (servidor is EstadoServidor.Lento) piel.aviso else piel.acento,
            if (servidor is EstadoServidor.Lento) Icons.Outlined.ErrorOutline else null,
        )
        EstadoApertura.SERVIDOR_FALLA -> AvisoDeApertura(
            (servidor as? EstadoServidor.Falla)?.let {
                if (it.sinSenal) "No pudimos conectar con el servidor. Inténtalo en un momento." else it.mensaje
            }.orEmpty(),
            piel.peligro,
            Icons.Outlined.ErrorOutline,
        )
        EstadoApertura.ABRIENDO -> AvisoDeApertura("Abriendo el turno…", piel.acento, null)
        EstadoApertura.SIN_SENAL -> AvisoDeApertura(
            "Sin señal. Abrir el turno necesita conexión: el botón se activa cuando vuelva.",
            piel.aviso,
            Icons.Outlined.WifiOff,
        )
        EstadoApertura.ERROR -> AvisoDeApertura(vm.errorAbrir.orEmpty(), piel.peligro, Icons.Outlined.ErrorOutline)
        EstadoApertura.LISTO -> Unit
    }
    BotonGrande(
        texto = when (estado) {
            EstadoApertura.SIN_SENAL -> "Sin señal: no se puede abrir"
            EstadoApertura.ERROR -> "Reintentar"
            EstadoApertura.SERVIDOR_FALLA -> "Reintentar"
            EstadoApertura.COMPROBANDO -> if (servidor is EstadoServidor.Lento) "Reintentar" else "Conectando…"
            else -> textoAbrir ?: "Abrir turno con ${billete(fondo)}"
        },
        onClick = {
            // Con el servidor sin contestar, el botón vuelve a preguntarle; abrir el turno solo cuando contestó bien.
            if (estado == EstadoApertura.SERVIDOR_FALLA || servidor is EstadoServidor.Lento) vm.sondearServidor(reintentar = true) else vm.abrirTurno(fondo)
        },
        habilitado = estado != EstadoApertura.SIN_SENAL && !(estado == EstadoApertura.COMPROBANDO && servidor !is EstadoServidor.Lento),
        alto = AlturaBotonPrincipal,
        cargando = estado == EstadoApertura.ABRIENDO,
    )
    extra()
}

/**
 * Resumen del turno que se acaba de cerrar (diseño v4, pantalla 69): el círculo verde con la paloma, «TURNO CERRADO» en Archivo, una
 * tarjeta con las cifras y la diferencia (Cuadra, Sobran o Faltan) y «Listo». «Listo» regresa a abrir turno.
 */
@Composable
internal fun TurnoCerradoScreen(vm: TaquillaViewModel) {
    val v4 = LocalV4.current
    val c = vm.cierreMostrado ?: return
    val cuadra = Math.abs(c.diferencia) < 0.005
    val colorDiferencia = when {
        cuadra -> v4.ok
        c.diferencia > 0 -> v4.warn
        else -> v4.bad
    }
    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
        Column(
            Modifier
                .widthIn(max = MedidasEquipo.COLUMNA_MAX_DP.dp)
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Spacer(Modifier.height(8.dp))
            Box(
                Modifier.size(88.dp).clip(CircleShape).background(v4.okBg),
                contentAlignment = Alignment.Center,
            ) {
                Box(Modifier.size(64.dp).clip(CircleShape).background(v4.ok), contentAlignment = Alignment.Center) {
                    V4Icono(V4Gl.Check, v4.card, tam = 34.dp)
                }
            }
            Spacer(Modifier.height(14.dp))
            ConLetraAcotada {
                Text(
                    "TURNO CERRADO",
                    color = v4.ok,
                    style = V4Letra.Title,
                    textAlign = TextAlign.Center,
                    modifier = Modifier.semantics { heading() },
                )
            }
            Spacer(Modifier.height(16.dp))
            V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(horizontal = 18.dp, vertical = 12.dp)) {
                V4FilaDeCifra("Vendido en el turno", dinero(c.ventaTotal))
                V4Linea()
                V4FilaDeCifra("Ventas", c.transacciones.toString())
                V4Linea()
                V4FilaDeCifra("Efectivo esperado", dinero(c.esperado))
                V4Linea()
                V4FilaDeCifra("Efectivo contado", dinero(c.contado))
                V4Linea()
                Row(Modifier.fillMaxWidth().heightIn(min = 56.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        when {
                            cuadra -> "Diferencia"
                            c.diferencia > 0 -> "Sobran"
                            else -> "Faltan"
                        },
                        color = v4.tx2,
                        style = V4Letra.Strong,
                        modifier = Modifier.weight(1f),
                    )
                    Spacer(Modifier.width(10.dp))
                    Text(
                        if (cuadra) "Cuadra" else dinero(Math.abs(c.diferencia)),
                        color = colorDiferencia,
                        style = V4Letra.FigL,
                        maxLines = 1,
                        softWrap = false,
                    )
                }
            }
            Spacer(Modifier.height(24.dp))
            BotonGrande("Listo", onClick = vm::descartarCierre, alto = AlturaBotonPrincipal)
            Spacer(Modifier.height(12.dp))
            Text(
                "Entrega el efectivo y el corte a tu supervisor.",
                color = v4.tx2,
                style = V4Letra.Body.copy(fontSize = 16.sp),
                textAlign = TextAlign.Center,
            )
        }
    }
}
