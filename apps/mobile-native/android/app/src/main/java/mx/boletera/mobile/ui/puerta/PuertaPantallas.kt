package mx.boletera.mobile.ui.puerta

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Warning
import androidx.compose.material.icons.outlined.CloudDone
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.PersonSearch
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.delay
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.BtTemas
import mx.boletera.mobile.ui.Fuentes
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.sinConectores
import mx.boletera.mobile.ui.admin.Anillo
import mx.boletera.mobile.ui.comun.TextoQueSeEncoge
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoModulo
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4Negro
import mx.boletera.mobile.ui.v4.V4Oro
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4CampoDeBusqueda
import mx.boletera.mobile.ui.v4.V4EstadoVacioCentrado
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.v4Desplazable
import mx.boletera.mobile.ui.v4.v4OrillasDeLista
import mx.boletera.mobile.ui.taquilla.AlturaBoton
import mx.boletera.mobile.ui.taquilla.AlturaBotonPrincipal
import mx.boletera.mobile.ui.taquilla.BotonContorno
import mx.boletera.mobile.ui.taquilla.BotonGrande
import mx.boletera.mobile.ui.taquilla.EstadoCargando
import mx.boletera.mobile.ui.taquilla.EstadoError
import mx.boletera.mobile.ui.taquilla.EstadoVacio
import mx.boletera.mobile.ui.taquilla.FilaMonto
import mx.boletera.mobile.ui.taquilla.HojaInferior
import mx.boletera.mobile.ui.taquilla.Monto
import mx.boletera.mobile.ui.taquilla.Pastilla
import mx.boletera.mobile.ui.taquilla.Texto
import mx.boletera.mobile.ui.taquilla.tocable

// ───────────────────────── Reglas compartidas del veredicto ─────────────────────────
// El veredicto a pantalla completa vive en PuertaVeredicto.kt; aquí quedan lo que usan también el modo y el historial.

/**
 * El color de cada modo (paridad con iOS b8a8d79 y d3022b0): Entrada es teal y Salida azul. El verde queda solo para PASE:
 * con prisa, la banda del modo y el veredicto se confundían. Blanco sobre ambos: más de 7:1.
 */
internal fun fondoDelModo(modo: ModoPuerta): Color =
    if (modo == ModoPuerta.ENTRADA) Color(0xFF0A5C66) else Color(0xFF1D4F8C)

/**
 * Cuánto dura el veredicto: SOLO un pase limpio se cierra solo, a 1.5 s. Un pase con algo que revisar o sin poder comprobar el
 * código (PIDE ID), un rechazo y un REPITE se quedan hasta que se toca su botón, para que nunca se pasen de largo.
 */
internal fun duracionDelVeredicto(r: ResultadoPuerta): Long? = ReglasVeredicto.duracionMs(r)

/** El tono con el que se ve un resultado: un PASE sin poder comprobar el código NUNCA se ve verde completo. */
internal fun tonoDeResultado(r: ResultadoPuerta): TonoVeredicto = when (r) {
    is ResultadoPuerta.Pase -> presentacionDePase(r).tono
    is ResultadoPuerta.Rechazo -> TonoVeredicto.ROJO
    is ResultadoPuerta.Aviso -> TonoVeredicto.AMBAR
}

/** Verde, ámbar o rojo del tema (Noche) para un tono: puntos del historial, marco de la cámara, chips de señal. */
@Composable
internal fun colorDelTono(t: TonoVeredicto): Color {
    val piel = LocalPiel.current
    return when (t) {
        TonoVeredicto.VERDE -> piel.exito
        TonoVeredicto.AMBAR -> piel.aviso
        TonoVeredicto.ROJO -> piel.peligro
    }
}

// ───────────────────────── Historial de escaneos ─────────────────────────

/**
 * Los últimos 20 escaneos: hora (la del teléfono; con fecha si fue otro día), resultado, de quién era, la zona y el
 * código con un solo formato. Sirve para revisar un veredicto que se pasó de largo y, dentro de los primeros 10 minutos,
 * para DESHACER una entrada marcada por error (con confirmación).
 */
@Composable
internal fun HojaDeHistorial(vm: PuertaViewModel, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    // «Cerrar» arriba (la X) y también FIJO al pie: la lista se desplaza entre las dos y nunca lo tapa, ni en horizontal
    // ni a 2.0 (PU-G7).
    HojaInferior(
        onCerrar = onCerrar,
        pie = { BotonContorno("Cerrar", onCerrar) },
    ) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Texto("Últimos escaneos", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.weight(1f).padding(vertical = 8.dp), maxLineas = 2)
            Box(
                Modifier.size(AlturaBoton).tocable("Cerrar", true, onCerrar),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Ph.X, contentDescription = "Cerrar", tint = piel.tinta, modifier = Modifier.size(28.dp))
            }
        }
        if (vm.historial.isEmpty()) {
            Texto("Todavía no has escaneado nada en esta sesión.", color = piel.tintaSuave, modifier = Modifier.padding(bottom = 12.dp))
        }
        val ahora = System.currentTimeMillis()
        // Las horas de lectura se dicen en la hora del recinto de la función elegida.
        val zonaDelRecinto = ZonaDelEvento.zona(vm.funcionActual()?.zona)
        vm.historial.forEach { r ->
            val renglon = renglonDeHistorial(r.resultado)
            val color = colorDelTono(renglon.tono)
            val deshecha = r.id in vm.deshechos
            val pase = r.resultado as? ResultadoPuerta.Pase
            val sePuedeDeshacer = pase != null && ReglasDeshacer.sePuede(pase.accion, r.ms, ahora, deshecha)
            Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 56.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.size(14.dp).background(color, androidx.compose.foundation.shape.CircleShape))
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Texto(renglon.titulo, peso = FontWeight.Bold, maxLineas = 2, color = color)
                        // Sin elipsis a la fuerza: con letra grande el renglón baja de línea y se lee completo.
                        Texto(renglon.principal, color = piel.tinta, maxLineas = 4)
                        renglon.apoyo?.let { Texto(it, color = piel.tintaSuave, maxLineas = 4) }
                        if (deshecha) Texto("Entrada deshecha: el boleto volvió a quedar sin usar.", color = piel.aviso, peso = FontWeight.SemiBold, maxLineas = 3)
                    }
                    Spacer(Modifier.width(8.dp))
                    Texto(horaDeHistorial(r.ms, ahora, zonaDelRecinto), color = piel.tinta, maxLineas = 2, alineacion = TextAlign.End)
                }
                if (sePuedeDeshacer) {
                    val quedan = ReglasDeshacer.minutosQueQuedan(r.ms, ahora)
                    BotonContorno(
                        "Deshacer entrada · quedan $quedan min",
                        { vm.pedirDeshacerDelHistorial(r) },
                        modifier = Modifier.padding(top = 6.dp),
                        icono = Ph.ArrowUUpLeft,
                        alto = 56.dp,
                    )
                }
            }
        }
    }
}

// ───────────────────────── En vivo ─────────────────────────

@Composable
internal fun EnVivoScreen(vm: PuertaViewModel, enLinea: Boolean) {
    when (val r = vm.enVivo) {
        CargaPersonal.Cargando -> EstadoCargando(texto = "Cargando el conteo…", onReintentar = vm::refrescarEnVivo)
        is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::refrescarEnVivo)
        is CargaPersonal.Listo -> ConteoEnVivo(
            v = r.datos,
            cifras = cifrasEnVivo(r.datos, vm.sinConfirmar, vm.miPuertaId),
            estadoDeEnvio = estadoDeSincronizacion(enLinea, vm.pendientes, vm.sincronizando),
            chip = chipDeSenal(enLinea, vm.pendientes, vm.sincronizando, vm.lista is EstadoLista.Lista),
        )
    }
}

/**
 * Conteo en vivo. Las cifras llevan coma de millar (12,345) y van en la letra de título del sistema (Archivo ancha). El anillo
 * champaña es el protagonista: cuántos han entrado de los esperados y, debajo, dentro, faltan y salieron.
 */
@Composable
private fun ConteoEnVivo(v: PuertaEnVivo, cifras: CifrasEnVivo, estadoDeEnvio: String, chip: ChipSenal?) {
    val c = LocalV4.current
    ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
    Column(
        Modifier.fillMaxHeight().v4Desplazable().padding(horizontal = 16.dp, vertical = 8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        // El mismo estado de envío que el encabezado y el Perfil: «Sin señal · 3 por enviar» / «Todo enviado». Va en su propia
        // pastilla con ícono, no suelto arriba como si fuera el título de la pantalla (PU-A4-09).
        val colorEnvio = if (chip == null) c.ok else c.warn
        Row(
            Modifier.fillMaxWidth().background(c.card, RoundedCornerShape(V4Dim.RMd)).padding(horizontal = 14.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(
                if (chip == null) Ph.CloudCheck else Ph.CloudSlash,
                contentDescription = null,
                tint = colorEnvio,
                modifier = Modifier.size(22.dp),
            )
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(chip?.texto ?: estadoDeEnvio, color = c.tx, style = V4Letra.Strong, maxLines = 3)
                if (chip != null) Text(estadoDeEnvio, color = c.tx2, style = V4Letra.Meta, maxLines = 3)
            }
        }
        // «Tu puerta»: lo de la puerta que eligió esta persona, primero y sola (P1).
        cifras.miPuerta?.let { mia -> TarjetaMiPuerta(mia) }
        TarjetaDelAforo(cifras)
        TarjetaPorMinuto(v)
        if (cifras.filas.isNotEmpty()) TarjetaPorPuerta(cifras)
        // Aire al final: la barra flotante no debe tapar el último renglón al desplazar hasta abajo.
        Spacer(Modifier.height(24.dp))
    }
    }
}

@Composable
private fun TarjetaMiPuerta(mia: FilaDePuertaEnVivo) {
    val c = LocalV4.current
    Column(
        Modifier
            .fillMaxWidth()
            .background(c.card, RoundedCornerShape(V4Dim.RLg))
            .border(2.dp, c.ok, RoundedCornerShape(V4Dim.RLg))
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            V4Icono(V4GlEquipo.DoorBold, c.ok, tam = 26.dp)
            Spacer(Modifier.width(10.dp))
            Text("Tu puerta · ${mia.nombre}", color = c.tx, style = V4Letra.Section, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
        }
        Spacer(Modifier.height(10.dp))
        ConLetraAcotada {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                DatoEnVivo("Entraron", miles(mia.entraron), c.ok, Modifier.weight(1f), sobreFondo = c.bg2)
                DatoEnVivo("Dentro", miles(mia.dentro), c.info, Modifier.weight(1f), sobreFondo = c.bg2)
            }
        }
        if (mia.rebotes > 0) {
            Text(
                "Puerta equivocada: ${miles(mia.rebotes)} ${if (mia.rebotes == 1) "boleto llegó aquí y es" else "boletos llegaron aquí y son"} de otra puerta.",
                color = c.warn,
                style = V4Letra.Strong,
                modifier = Modifier.padding(top = 10.dp),
            )
        }
    }
}

/** La tarjeta negra: el anillo champaña con cuántos han entrado de los esperados y las otras tres cifras debajo. */
@Composable
private fun TarjetaDelAforo(cifras: CifrasEnVivo) {
    val letraGrande = LocalDensity.current.fontScale >= 1.3f
    val forma = RoundedCornerShape(V4Dim.RXl)
    val suave = Color.White.copy(alpha = 0.74f)
    // Teléfono acostado: el anillo a la izquierda y las tres cifras a su lado; uno sobre otro no cabían en la pantalla.
    val acostado = LocalConfiguration.current.screenHeightDp < 480 && !letraGrande
    val marco = Modifier
        .fillMaxWidth()
        .background(V4Negro, forma)
        .border(1.dp, Color.White.copy(alpha = 0.10f), forma)
    val anillo: @Composable () -> Unit = {
        Anillo(
            cifras.avance,
            V4Oro.C200,
            Color.White.copy(alpha = 0.14f),
            Modifier.size(if (letraGrande) 220.dp else if (acostado) 176.dp else 208.dp),
            grosor = 18.dp,
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.padding(horizontal = 30.dp).clearAndSetSemantics {
                    contentDescription = "Han entrado ${miles(cifras.entraron)} de ${miles(cifras.esperados)}"
                },
            ) {
                // La cifra grande se acota como las de abajo: «12,345» no debe cortarse con letra al 200 %.
                ConLetraAcotada {
                    TextoQueSeEncoge(miles(cifras.entraron), V4Letra.FigXl.copy(fontSize = 58.sp, lineHeight = 62.sp), Color.White)
                }
                Text("de ${miles(cifras.esperados)}", color = suave, style = V4Letra.Body.copy(fontSize = 18.sp), maxLines = 1)
            }
        }
    }
    val cifrasYRotulo: @Composable ColumnScope.() -> Unit = {
        ConLetraAcotada {
            Row(Modifier.fillMaxWidth()) {
                CifraDelAforo("Dentro", cifras.dentro, suave, Modifier.weight(1f))
                CifraDelAforo("Faltan", cifras.faltan, suave, Modifier.weight(1f))
                CifraDelAforo("Salieron", cifras.salieron, suave, Modifier.weight(1f))
            }
        }
        // Lo de este teléfono que el servidor aún no cuenta ya va sumado arriba, y se dice (PU6-02 de iOS).
        cifras.rotulo?.let { Text(it, color = suave, style = V4Letra.Body, textAlign = TextAlign.Center, modifier = Modifier.padding(top = 12.dp)) }
    }
    if (acostado) {
        Row(marco.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
            anillo()
            Spacer(Modifier.width(16.dp))
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally, content = cifrasYRotulo)
        }
    } else {
        Column(marco.padding(horizontal = 12.dp, vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            anillo()
            Spacer(Modifier.height(20.dp))
            cifrasYRotulo()
        }
    }
}

@Composable
private fun CifraDelAforo(etiqueta: String, valor: Int, suave: Color, modifier: Modifier) {
    Column(modifier.padding(horizontal = 4.dp).semantics(mergeDescendants = true) {}, horizontalAlignment = Alignment.CenterHorizontally) {
        TextoQueSeEncoge(miles(valor), V4Letra.FigL.copy(fontSize = 28.sp, lineHeight = 34.sp), Color.White)
        Text(etiqueta, color = suave, style = V4Letra.Body.copy(fontSize = 16.sp), textAlign = TextAlign.Center, maxLines = 1)
    }
}

@Composable
private fun DatoEnVivo(etiqueta: String, valor: String, color: Color, modifier: Modifier, sobreFondo: Color? = null) {
    val c = LocalV4.current
    Column(
        modifier.background(sobreFondo ?: c.card, RoundedCornerShape(V4Dim.RLg)).padding(horizontal = 12.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        TextoQueSeEncoge(valor, V4Letra.FigL, color)
        Text(etiqueta, color = c.tx2, style = V4Letra.Label, textAlign = TextAlign.Center, maxLines = 2)
    }
}

/** Entradas de los últimos diez minutos, una barra por minuto; sin entradas, solo el mensaje (sin gráfica). */
@Composable
private fun TarjetaPorMinuto(v: PuertaEnVivo) {
    val c = LocalV4.current
    val hayActividad = hayActividadPorMinuto(v.porMinuto, v.ultimosDiezMin)
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) {
                Text("Entradas por minuto", color = c.tx, style = V4Letra.Section, maxLines = 2)
                Text("Últimos 10 min", color = c.tx2, style = V4Letra.Meta)
            }
            if (hayActividad) {
                Spacer(Modifier.width(8.dp))
                Column(horizontalAlignment = Alignment.End) {
                    Text(miles(v.ultimosDiezMin), color = c.tx, style = V4Letra.FigM.copy(fontFeatureSettings = "tnum"), maxLines = 1)
                    Text(if (v.ultimosDiezMin == 1) "entrada" else "entradas", color = c.tx2, style = V4Letra.Meta)
                }
            }
        }
        // Diez rayas idénticas sin datos parecían un error (PU-A4-09) y dos rayas sueltas tampoco ayudan: sin entradas no hay
        // gráfica, solo el mensaje. Con la primera entrada aparece la gráfica y la cifra de arriba.
        if (!hayActividad) {
            Text(
                "Todavía no hay entradas en los últimos 10 minutos.",
                color = c.tx2,
                style = V4Letra.Body,
                modifier = Modifier.padding(top = 10.dp),
            )
        } else {
            Spacer(Modifier.height(12.dp))
            BarrasPorMinuto(v.porMinuto, V4Oro.C400, c.line2, c.bg2)
            Spacer(Modifier.height(6.dp))
            Row(Modifier.fillMaxWidth()) {
                Text("hace 10 min", color = c.tx3, style = V4Letra.Meta, modifier = Modifier.weight(1f))
                Text("ahora", color = c.tx3, style = V4Letra.Meta)
            }
        }
    }
}

@Composable
private fun TarjetaPorPuerta(cifras: CifrasEnVivo) {
    val c = LocalV4.current
    val letraGrande = LocalDensity.current.fontScale >= 1.3f
    Text("Por puerta", color = c.tx, style = V4Letra.Section, modifier = Modifier.padding(start = 4.dp, top = 8.dp))
    V4Tarjeta(Modifier.fillMaxWidth()) {
        cifras.filas.forEachIndexed { i, f ->
            if (i > 0) V4Linea(Modifier.padding(start = 76.dp))
            Row(
                Modifier.fillMaxWidth().heightIn(min = 72.dp).padding(horizontal = 16.dp, vertical = 12.dp).semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (!letraGrande) {
                    V4IconoModulo("puerta", tam = 44.dp)
                    Spacer(Modifier.width(16.dp))
                }
                Column(Modifier.weight(1f)) {
                    Text(f.nombre, color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                    if (f.esMia) V4Insignia("Tu puerta", V4Tono.Ok)
                    // «Dentro 4 · Salieron 1»: el renglón de siempre sin lo que ya dice la cifra grande.
                    val partes = renglonDePuerta(f).split(" · ")
                    Text((listOf(partes[2], partes[1]) + partes.drop(3)).joinToString(" · "), color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp), maxLines = 3)
                }
                Spacer(Modifier.width(12.dp))
                Column(horizontalAlignment = Alignment.End) {
                    Text(miles(f.entraron), color = c.tx, style = V4Letra.FigM.copy(fontFeatureSettings = "tnum"), maxLines = 1)
                    Text(if (f.entraron == 1) "entró" else "entraron", color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp), maxLines = 1)
                }
            }
        }
    }
    if (cifras.rebotesTotal > 0) {
        Text(
            "Puerta equivocada en toda la función: ${miles(cifras.rebotesTotal)}",
            color = c.warn,
            style = V4Letra.Strong,
            modifier = Modifier.padding(start = 4.dp),
        )
    }
}

/** Una barra por minuto sobre una base con tres guías; el minuto más reciente (derecha) va entero y los anteriores un poco más suaves. */
@Composable
private fun BarrasPorMinuto(valores: List<Int>, color: Color, guia: Color, vacia: Color) {
    val maximo = (valores.maxOrNull() ?: 0).coerceAtLeast(1)
    Box(Modifier.fillMaxWidth().height(96.dp)) {
        Column(Modifier.matchParentSize(), verticalArrangement = Arrangement.SpaceBetween) {
            repeat(3) { Box(Modifier.fillMaxWidth().height(1.dp).background(guia.copy(alpha = 0.55f))) }
        }
        Row(
            Modifier.matchParentSize(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            valores.forEachIndexed { i, n ->
                val reciente = i == valores.lastIndex
                val alto = (n.toFloat() / maximo).coerceIn(0f, 1f)
                Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.BottomCenter) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .then(if (n == 0) Modifier.height(5.dp) else Modifier.fillMaxHeight(alto.coerceAtLeast(0.08f)))
                            .background(
                                when {
                                    n == 0 -> vacia
                                    reciente -> color
                                    else -> color.copy(alpha = 0.7f)
                                },
                                RoundedCornerShape(5.dp),
                            ),
                    )
                }
            }
        }
    }
}

// ───────────────────────── Buscar ─────────────────────────

@Composable
internal fun BuscarScreen(vm: PuertaViewModel) {
    val foco = LocalFocusManager.current
    // «Entró a las 19:42» se dice en la hora del recinto de la función elegida.
    val zonaDeLaFuncion = vm.funcionActual()?.zona
    val puedeBuscar = vm.consulta.trim().length >= 2
    // Con el teléfono acostado el selector Entrada/Salida va junto al campo: el resultado ya no se queda en una franja (PU-G3).
    val apaisado = LocalConfiguration.current.screenHeightDp < 480

    // El campo lleva su lupa y su botón «Buscar» adentro (v4): ya no hay un icono ámbar suelto al lado.
    val campo: @Composable (Modifier) -> Unit = { m ->
        V4CampoDeBusqueda(
            valor = vm.consulta,
            onCambio = { vm.consulta = it },
            puedeBuscar = puedeBuscar,
            onBuscar = {
                foco.clearFocus()
                vm.buscar()
            },
            // Con letra grande la frase completa no cabe en el campo y se cortaba.
            placeholder = if (androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.3f) "Nombre o código" else "Nombre, correo o código",
            modifier = m,
        )
    }

    // Con letra grande el modo y el campo ocupaban ~45 % de la pantalla y los resultados quedaban en una franja (PU-A4-02): con
    // resultados, el encabezado pasa a ser el primer renglón de la lista y se desplaza con ella.
    val letraGrande = androidx.compose.ui.platform.LocalDensity.current.fontScale >= 1.3f
    val hayLista = (vm.busqueda as? CargaPersonal.Listo)?.datos?.isNotEmpty() == true
    // A6-PUERTA-05: también a 1x en vertical (≈46 % de la pantalla antes del primer resultado): el modo y el campo se
    // desplazan con la lista. Acostado el encabezado ya es una sola fila baja y se queda fijo, salvo con letra grande.
    val encabezadoEnLista = hayLista && (letraGrande || !apaisado)
    val encabezado: @Composable (Boolean) -> Unit = { conMargen ->
        Column(
            Modifier.fillMaxWidth()
                .padding(horizontal = if (conMargen) 16.dp else 0.dp, vertical = if (apaisado) 6.dp else 12.dp),
        ) {
            if (apaisado) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    InterruptorDeModo(vm, Modifier.weight(0.8f), sobreCamara = false)
                    campo(Modifier.weight(1.2f))
                }
            } else {
                InterruptorDeModo(vm, Modifier.fillMaxWidth(), sobreCamara = false)
                Spacer(Modifier.height(10.dp))
                campo(Modifier.fillMaxWidth())
            }
        }
    }

    ColumnaCentrada(Modifier, maximo = (if (apaisado) 760 else MedidasEquipo.COLUMNA_MAX_DP).dp) {
    Column(Modifier.fillMaxSize()) {
        if (!encabezadoEnLista) encabezado(true)

        when (val r = vm.busqueda) {
            null -> if (vm.historial.isEmpty()) {
                // Sin nada que mostrar, el aviso va al centro de lo que sobra y no pegado arriba con media pantalla vacía.
                V4EstadoVacioCentrado(
                    "¿No trae el teléfono?",
                    "Busca por nombre, correo o código del boleto, confirma su identificación y déjalo pasar.",
                )
            } else {
                // Si ya se escaneó algo en esta sesión, lo último va arriba: es lo que más se vuelve a buscar.
                UltimosEscaneosDeBuscar(vm)
            }
            CargaPersonal.Cargando -> EstadoCargando(texto = "Buscando…", onReintentar = vm::buscar)
            is CargaPersonal.Falla -> EstadoError(r.error.mensaje, r.error.sinSenal, vm::buscar)
            is CargaPersonal.Listo -> {
                if (r.datos.isEmpty()) {
                    V4EstadoVacioCentrado("Sin resultados", "Prueba con otro nombre o con el correo de la compra.")
                } else {
                    val grupos = remember(r.datos) { agruparPorTitular(r.datos) }
                    val ahoraBusqueda = System.currentTimeMillis()
                    val lista = androidx.compose.foundation.lazy.rememberLazyListState()
                    LazyColumn(
                        Modifier.fillMaxSize().v4OrillasDeLista(lista),
                        state = lista,
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (encabezadoEnLista) item(key = "encabezado") { encabezado(false) }
                        items(grupos, key = { g -> g.boletos.first().id }) { g ->
                            if (g.boletos.size == 1) {
                                val b = g.boletos.first()
                                TarjetaDeBoleto(
                                    b,
                                    vm.modo,
                                    zona = zonaDeLaFuncion,
                                    onCambiarModo = vm::cambiarModo,
                                    onDeshacer = if (ReglasDeshacer.sePuedeDelBuscado(b, ahoraBusqueda)) {
                                        { vm.pedirDeshacerDeLaBusqueda(b) }
                                    } else {
                                        null
                                    },
                                ) { vm.pedirAdmision(b) }
                            } else {
                                TarjetaDeGrupo(g, vm.modo, zonaDeLaFuncion) { vm.pedirAdmision(g.quePasan(vm.modo)) }
                            }
                        }
                        item { Spacer(Modifier.height(12.dp)) }
                    }
                }
            }
        }
    }
    }

    if (vm.porAdmitir.isNotEmpty()) HojaDeAdmision(vm, vm.porAdmitir)
}

/** Lo último que se escaneó en esta sesión, con su hora y su resultado: se ve en Buscar mientras no se ha buscado nada. */
@Composable
private fun UltimosEscaneosDeBuscar(vm: PuertaViewModel) {
    val c = LocalV4.current
    val ahora = System.currentTimeMillis()
    // Las horas de lectura se dicen en la hora del recinto de la función elegida.
    val zonaDelRecinto = ZonaDelEvento.zona(vm.funcionActual()?.zona)
    val recientes = vm.historial.take(5)
    Column(Modifier.fillMaxSize().v4Desplazable().padding(horizontal = 16.dp, vertical = 8.dp)) {
        Text("Últimos escaneos", color = c.tx, style = V4Letra.Section, modifier = Modifier.padding(bottom = 10.dp))
        V4Tarjeta(Modifier.fillMaxWidth()) {
            recientes.forEachIndexed { i, r ->
                if (i > 0) V4Linea()
                val renglon = renglonDeHistorial(r.resultado)
                val color = when (renglon.tono) {
                    TonoVeredicto.VERDE -> c.ok
                    TonoVeredicto.AMBAR -> c.warn
                    TonoVeredicto.ROJO -> c.bad
                }
                Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(12.dp).background(color, androidx.compose.foundation.shape.CircleShape))
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(renglon.titulo, color = color, style = V4Letra.Strong, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        Text(renglon.principal, color = c.tx, style = V4Letra.Body.copy(fontSize = 15.sp), maxLines = 4, overflow = TextOverflow.Ellipsis)
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(horaDeHistorial(r.ms, ahora, zonaDelRecinto), color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 2, textAlign = TextAlign.End)
                }
            }
        }
    }
}

/** El tono de la insignia de un boleto buscado: sin usar = verde, ya usado = ámbar, lo demás (revendido, cancelado) = rojo. */
private fun tonoDeBoletoBuscado(estado: String): V4Tono = when (estado.uppercase()) {
    "SOLD" -> V4Tono.Ok
    "USED" -> V4Tono.Atencion
    else -> V4Tono.Error
}

@Composable
private fun colorDeBoletoBuscado(estado: String): Color {
    val c = LocalV4.current
    return when (estado.uppercase()) {
        "SOLD" -> c.ok
        "USED" -> c.warn
        else -> c.bad
    }
}

/**
 * Varios boletos de la misma persona (PU-G4): un solo resumen, la lista de lugares y UN botón que deja pasar a todos los
 * que faltan con una sola confirmación de identificación.
 */
@Composable
private fun TarjetaDeGrupo(g: GrupoDeBusqueda, modo: ModoPuerta, zona: String? = null, onElegir: () -> Unit) {
    val c = LocalV4.current
    val pasan = g.quePasan(modo)
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            InicialesDePuerta(g.titular)
            Column(Modifier.weight(1f)) {
                Text(g.titular ?: "Sin nombre", color = c.tx, style = V4Letra.Section.copy(fontSize = 20.sp, lineHeight = 26.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                g.correo?.let { Text(it, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 2, overflow = TextOverflow.Ellipsis) }
                Text(g.resumen, color = c.tx, style = V4Letra.Strong, modifier = Modifier.padding(top = 4.dp))
            }
        }
        Spacer(Modifier.height(8.dp))
        g.boletos.forEach { b ->
            val colorEstado = colorDeBoletoBuscado(b.estado)
            Row(Modifier.fillMaxWidth().padding(vertical = 3.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(10.dp).background(colorEstado, androidx.compose.foundation.shape.CircleShape))
                Spacer(Modifier.width(10.dp))
                Text(b.descripcion, color = c.tx2, style = V4Letra.Body.copy(fontSize = 15.sp), maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                Spacer(Modifier.width(8.dp))
                Text(b.estadoLegible, color = colorEstado, style = V4Letra.LabelStrong, maxLines = 1)
            }
            // Cuándo y por dónde entró (o salió): lo que el portero necesita para decidir con un «ya entró».
            b.movimientoEn(zona)?.let { Text(it, color = colorEstado, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 20.dp, bottom = 3.dp)) }
        }
        Spacer(Modifier.height(12.dp))
        if (pasan.isNotEmpty()) {
            val verbo = if (modo == ModoPuerta.ENTRADA) "Dejar pasar" else "Registrar salida"
            BotonGrande(
                if (pasan.size == 1) verbo else "$verbo a los ${pasan.size}",
                onElegir,
                fondo = fondoDelModo(modo),
                tinta = Color.White,
            )
        } else {
            Text(
                if (modo == ModoPuerta.ENTRADA) "Ya entraron todos" else "Todavía no entra ninguno",
                color = c.tx2,
                style = V4Letra.Strong,
            )
        }
    }
}

/** Las iniciales de quien trae el boleto; con letra grande no van, para darle el ancho al nombre. */
@Composable
private fun InicialesDePuerta(nombre: String?) {
    if (LocalDensity.current.fontScale >= 1.3f) return
    val c = LocalV4.current
    val letras = sinConectores(nombre.orEmpty().split(' ').filter { it.isNotBlank() }).mapNotNull { p -> p.firstOrNull { it.isLetterOrDigit() }?.uppercase() }.take(2).joinToString("")
    Box(Modifier.size(46.dp).background(c.bg2, androidx.compose.foundation.shape.CircleShape).clearAndSetSemantics {}, contentAlignment = Alignment.Center) {
        Text(letras.ifEmpty { "?" }, color = c.tx, style = V4Letra.LabelStrong.copy(fontSize = 16.sp), maxLines = 1)
    }
    Spacer(Modifier.width(14.dp))
}

@Composable
private fun TarjetaDeBoleto(
    b: PuertaBoletoBuscado,
    modo: ModoPuerta,
    zona: String? = null,
    onCambiarModo: (ModoPuerta) -> Unit,
    onDeshacer: (() -> Unit)? = null,
    onElegir: () -> Unit,
) {
    val c = LocalV4.current
    val colorEstado = colorDeBoletoBuscado(b.estado)
    val puede = b.puedePasar(modo)
    val letraGrande = LocalDensity.current.fontScale >= 1.3f
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            InicialesDePuerta(b.titular)
            Column(Modifier.weight(1f)) {
                Text(b.titular ?: "Sin nombre", color = c.tx, style = V4Letra.Section.copy(fontSize = 20.sp, lineHeight = 26.sp), maxLines = 2, overflow = TextOverflow.Ellipsis)
                b.correo?.let { Text(it, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), maxLines = 2, overflow = TextOverflow.Ellipsis) }
            }
            if (!letraGrande) {
                Spacer(Modifier.width(8.dp))
                V4Insignia(b.estadoLegible, tonoDeBoletoBuscado(b.estado))
            }
        }
        // Con letra grande el estado baja a su renglón: al lado partía el correo («…example / .com»).
        if (letraGrande) V4Insignia(b.estadoLegible, tonoDeBoletoBuscado(b.estado), Modifier.padding(top = 6.dp))
        Spacer(Modifier.height(6.dp))
        Text(b.descripcion, color = c.tx2, style = V4Letra.Body.copy(fontSize = 15.sp), maxLines = 3, overflow = TextOverflow.Ellipsis)
        b.movimientoEn(zona)?.let { Text(it, color = colorEstado, style = V4Letra.Strong.copy(fontSize = 15.sp), maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 2.dp)) }
        Text(
            "Código ${codigoLegible(b.codigo)}",
            color = c.tx3,
            style = V4Letra.Meta.copy(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace),
            maxLines = 1,
            modifier = Modifier.padding(top = 2.dp),
        )
        if (!b.nota.isNullOrBlank()) Text("Revisa: ${b.nota}", color = c.warn, style = V4Letra.Strong.copy(fontSize = 15.sp), modifier = Modifier.padding(top = 6.dp))
        Spacer(Modifier.height(12.dp))
        if (puede) {
            BotonGrande(
                if (modo == ModoPuerta.ENTRADA) "Dejar pasar" else "Registrar salida",
                onElegir,
                fondo = fondoDelModo(modo),
                tinta = Color.White,
            )
        } else {
            // «Ya entró» una sola vez (PU-A4-07): la insignia de arriba ya lo dice; aquí va lo que se puede hacer. Si con el otro
            // modo sí pasa (ya entró y la puerta está en Entrada), el botón es «Cambiar a Salida» y cambia el modo.
            val otroModo = CambioDeModoPuerta.sugerido(b, modo)
            if (otroModo != null) {
                BotonGrande(
                    CambioDeModoPuerta.textoDelBoton(otroModo),
                    { onCambiarModo(otroModo) },
                    fondo = fondoDelModo(otroModo),
                    tinta = Color.White,
                )
            } else if (b.motivoDeBloqueo(modo) != b.estadoLegible) {
                // «Revendido: no pasa» y «Todavía no entra» no repiten la insignia; «Ya entró» sí lo haría y se calla.
                Text(
                    b.motivoDeBloqueo(modo),
                    color = if (b.estado.uppercase() == "SOLD") c.tx2 else c.bad,
                    style = V4Letra.Strong,
                )
            }
        }
        // Se marcó por error hace menos de 10 minutos: se puede deshacer (siempre con confirmación).
        if (onDeshacer != null) {
            Spacer(Modifier.height(8.dp))
            BotonContorno("Deshacer la entrada", onDeshacer, icono = Ph.ArrowUUpLeft, alto = 56.dp)
        }
    }
}

/**
 * Confirmar la identidad (A6-PUERTA-01). El nombre ya viene escrito con el del boleto (se puede corregir si su identificación
 * lo escribe distinto) y el botón solo se activa cuando se marca «Vi su identificación».
 *
 * La tarea (nombre, «Vi su identificación», botón) siempre se puede terminar:
 *  - vertical: lo que se hace va FIJO al pie (campo, casilla y botón) y lo que se lee (quién es y qué boletos) se desplaza arriba;
 *  - teléfono acostado: dos columnas, lo que se lee a la izquierda y lo que se hace a la derecha, todo en el desplazamiento;
 *  - la letra se acota a 1.5 dentro de la hoja: con 2.0 el pie se comía toda la altura y el campo y la casilla no se veían.
 * El botón apagado dice QUÉ falta («Marca «Vi su identificación»») en vez de una línea de aviso aparte.
 */
@Composable
private fun HojaDeAdmision(vm: PuertaViewModel, boletos: List<PuertaBoletoBuscado>) {
    val piel = LocalPiel.current
    val b = boletos.first()
    // La llave incluye cuántos faltan: si uno se registró y otro falló, la hoja vuelve a pedir lo que falta sin repetir.
    var nombre by rememberSaveable(b.id) { mutableStateOf(b.nombreParaConfirmar) }
    var vioIdentificacion by rememberSaveable(b.id) { mutableStateOf(false) }
    val entrada = vm.modo == ModoPuerta.ENTRADA
    val verbo = if (entrada) "Dejar pasar" else "Registrar salida"
    val apaisado = LocalConfiguration.current.screenHeightDp < 480
    val motivo = ReglasAdmision.motivoApagado(nombre, vioIdentificacion, vm.admitiendo, salida = !entrada)
    val etiqueta = ReglasAdmision.etiquetaDelBoton(verbo, boletos.size, nombre, vioIdentificacion, vm.admitiendo)

    // Lo que se lee: quién es y qué boletos.
    val quienEs: @Composable ColumnScope.() -> Unit = {
        Texto(
            if (entrada) "Confirma quién es" else "Confirma la salida",
            tamano = 22.sp,
            peso = FontWeight.Bold,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        Texto(b.titular ?: "Sin nombre en el boleto", tamano = 20.sp, peso = FontWeight.SemiBold, maxLineas = 2)
        if (boletos.size > 1) {
            Texto("${boletos.size} boletos, una sola confirmación", color = piel.tintaSuave, modifier = Modifier.padding(top = 2.dp))
        }
        ReglasAdmision.resumenDeBoletos(boletos).forEach { linea ->
            Texto(linea, color = piel.tintaSuave, maxLineas = 3)
        }
        boletos.mapNotNull { it.nota?.takeIf { n -> n.isNotBlank() } }.distinct().forEach { n ->
            Texto("Revisa: $n", color = piel.aviso, modifier = Modifier.padding(top = 6.dp))
        }
        Texto(
            "Si su identificación lo escribe distinto, corrige el nombre.",
            color = piel.tintaSuave,
            modifier = Modifier.padding(top = 10.dp, bottom = 4.dp),
        )
    }

    // Lo que se hace: nombre y «Vi su identificación».
    val campos: @Composable ColumnScope.() -> Unit = {
        OutlinedTextField(
            value = nombre,
            onValueChange = { nombre = it },
            modifier = Modifier.fillMaxWidth().heightIn(min = AlturaBoton),
            label = { Texto("Nombre en su identificación", color = piel.tintaSuave, maxLineas = 1) },
            singleLine = true,
            textStyle = TextStyle(color = piel.tinta, fontSize = 20.sp),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words, imeAction = ImeAction.Done),
            shape = RoundedCornerShape(16.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = piel.acento,
                unfocusedBorderColor = piel.borde,
                cursorColor = piel.acento,
            ),
        )
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 56.dp)
                .toggleable(
                    value = vioIdentificacion,
                    role = Role.Checkbox,
                    onValueChange = { vioIdentificacion = it },
                ),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Checkbox(
                checked = vioIdentificacion,
                onCheckedChange = null,
                colors = CheckboxDefaults.colors(
                    checkedColor = piel.acento,
                    checkmarkColor = piel.fondo,
                    uncheckedColor = piel.tintaSuave,
                ),
            )
            Spacer(Modifier.width(10.dp))
            Texto("Vi su identificación", peso = FontWeight.SemiBold, tamano = 18.sp, maxLineas = 2)
        }
        vm.errorAdmision?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(bottom = 6.dp)) }
    }

    val acciones: @Composable ColumnScope.() -> Unit = {
        BotonGrande(
            etiqueta,
            onClick = { vm.admitir(nombre) },
            modifier = Modifier.semantics { if (motivo != null) stateDescription = motivo },
            habilitado = nombre.isNotBlank() && vioIdentificacion,
            cargando = vm.admitiendo,
            fondo = fondoDelModo(vm.modo),
            tinta = Color.White,
            alto = AlturaBotonPrincipal,
        )
        Spacer(Modifier.height(8.dp))
        BotonContorno("Cancelar", vm::cancelarAdmision, habilitado = !vm.admitiendo)
    }

    if (apaisado) {
        HojaInferior(onCerrar = vm::cancelarAdmision) {
            ConLetraAcotada(LETRA_TOPE_HOJA) {
                Row(horizontalArrangement = Arrangement.spacedBy(20.dp)) {
                    Column(Modifier.weight(1f)) { quienEs() }
                    Column(Modifier.weight(1f)) {
                        Spacer(Modifier.height(8.dp))
                        campos()
                        Spacer(Modifier.height(4.dp))
                        acciones()
                    }
                }
            }
        }
    } else {
        HojaInferior(
            onCerrar = vm::cancelarAdmision,
            // La tarea va fija al pie: con el teclado o letra grande siguen a la vista el campo, la casilla y el botón.
            pie = { ConLetraAcotada(LETRA_TOPE_HOJA) { campos(); acciones() } },
        ) {
            ConLetraAcotada(LETRA_TOPE_HOJA) { quienEs() }
        }
    }
}

/** Letra más grande que se dibuja en la hoja de admisión: con 2.0 el campo, la casilla y el botón no caben juntos (A6-PUERTA-01). */
private const val LETRA_TOPE_HOJA = 1.5f
