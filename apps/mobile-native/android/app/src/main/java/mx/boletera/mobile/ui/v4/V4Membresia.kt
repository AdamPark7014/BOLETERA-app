package mx.boletera.mobile.ui.v4

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.ErrorEquipo
import mx.boletera.mobile.data.MembresiaPendiente
import mx.boletera.mobile.data.MisMembresias
import mx.boletera.mobile.data.PlanDeMembresia
import mx.boletera.mobile.data.SituacionDePlan
import mx.boletera.mobile.data.detalleDeBeneficio
import mx.boletera.mobile.data.etiquetaMetodoAbono
import mx.boletera.mobile.data.fechaDeVencimiento
import mx.boletera.mobile.data.iconoDeBeneficio
import mx.boletera.mobile.data.lineaDePlan
import mx.boletera.mobile.data.planElegido
import mx.boletera.mobile.data.sePuedePagar
import mx.boletera.mobile.data.situacionDePlan
import mx.boletera.mobile.ui.MembresiaUi
import mx.boletera.mobile.ui.comprador.precio

/*
 * Membresía v4: la tarjeta negra, los planes, lo que trae el elegido y cómo se paga. En teléfono son dos pasos (elegir y pagar) con el
 * botón fijo abajo; con ancho de tableta todo cabe en dos paneles. El pago en sí es la misma pantalla que la de un abono.
 */

private val ANCHO_DE_DOS_PANELES = 720.dp
private val ANCHO_MAXIMO_DE_DOS_PANELES = 1040.dp
private const val SIN_DESCRIPCION = "Preventa, accesos y beneficios en cada evento."

@Composable
fun V4MembresiaScreen(
    ui: MembresiaUi,
    onVolver: () -> Unit,
    onReintentar: () -> Unit,
    onElegir: () -> Unit,
    onPagar: (plan: PlanDeMembresia, metodo: String) -> Unit,
    /** Retoma un pago que se quedó a medias. */
    onTerminarPago: (publicId: String) -> Unit,
) {
    var elegidoId by rememberSaveable { mutableStateOf<String?>(null) }
    var metodo by rememberSaveable { mutableStateOf("CARD") }
    var pagando by rememberSaveable { mutableStateOf(false) }

    val planes = ui.planes.orEmpty()
    val plan = planElegido(planes, elegidoId, ui.mias)
    val pagable = plan != null && sePuedePagar(situacionDePlan(plan, ui.mias))
    val metodoEfectivo = if (metodo in ui.metodos) metodo else ui.metodos.first()
    val elegir: (PlanDeMembresia) -> Unit = { elegidoId = it.id; onElegir() }
    val pagar: () -> Unit = { if (plan != null) onPagar(plan, metodoEfectivo) }

    V4Tema(columna = false) {
        BoxWithConstraints(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
            val dosPaneles = maxWidth >= ANCHO_DE_DOS_PANELES
            // Al girar a dos paneles el método ya está a la vista: no hay segundo paso.
            val enPago = pagando && pagable && !dosPaneles
            val atras: () -> Unit = { if (enPago) { pagando = false; onElegir() } else onVolver() }
            BackHandler(enabled = enPago) { atras() }

            Column(Modifier.widthIn(max = if (dosPaneles) ANCHO_MAXIMO_DE_DOS_PANELES else V4Dim.AnchoLectura).fillMaxSize().statusBarsPadding()) {
                V4EncabezadoDeMembresia(if (enPago) "Método de pago" else "Membresía", atras)
                when {
                    plan == null -> Column(
                        Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(bottom = 28.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) { V4SinPlanes(ui, onReintentar) }
                    dosPaneles -> Row(
                        Modifier.weight(1f).fillMaxWidth().padding(horizontal = V4Dim.Pad),
                        horizontalArrangement = Arrangement.spacedBy(20.dp),
                    ) {
                        V4PanelDeMembresia(Modifier.weight(1f)) {
                            V4TarjetaNegra(plan, 220.dp)
                            V4LoQueTrae(plan)
                        }
                        V4PanelDeMembresia(Modifier.weight(1f)) {
                            V4PagosAMedias(ui.mias, onTerminarPago)
                            V4Planes(planes, plan, ui.mias, elegir)
                            if (pagable) {
                                V4TituloDeMembresia("Método de pago")
                                V4MetodosDeMembresia(ui.metodos, metodoEfectivo) { metodo = it }
                                V4BotonDeMembresia("Pagar ${precio(plan.precio)}", ui, pagar)
                            }
                        }
                    }
                    else -> {
                        Column(
                            Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(bottom = 28.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            if (enPago) {
                                V4ResumenDePlan(plan, ui.mias)
                                V4MetodosDeMembresia(ui.metodos, metodoEfectivo) { metodo = it }
                            } else {
                                V4TarjetaNegra(plan, 168.dp)
                                V4PagosAMedias(ui.mias, onTerminarPago)
                                V4Planes(planes, plan, ui.mias, elegir)
                                V4LoQueTrae(plan)
                            }
                        }
                        if (pagable) {
                            Column(Modifier.fillMaxWidth().background(LocalV4.current.bg)) {
                                V4Linea()
                                Column(Modifier.navigationBarsPadding().padding(horizontal = V4Dim.Pad).padding(top = 12.dp, bottom = 8.dp)) {
                                    if (enPago) V4BotonDeMembresia("Pagar ${precio(plan.precio)}", ui, pagar)
                                    else V4Boton("Continuar · ${precio(plan.precio)}", { pagando = true })
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun V4PanelDeMembresia(modifier: Modifier, contenido: @Composable () -> Unit) {
    Column(
        modifier.fillMaxHeight().verticalScroll(rememberScrollState()).padding(bottom = 28.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) { contenido() }
}

@Composable
private fun V4EncabezadoDeMembresia(titulo: String, onVolver: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        V4BotonIcono(V4Gl.CaretLeft, "Volver", onVolver)
        Text(titulo, color = LocalV4.current.tx, style = V4Letra.Title, modifier = Modifier.weight(1f).semantics { heading() })
    }
}

@Composable
private fun V4TituloDeMembresia(texto: String) {
    Text(texto, color = LocalV4.current.tx, style = V4Letra.Section, modifier = Modifier.padding(top = 8.dp).semantics { heading() })
}

/** Cargando, con error o sin planes a la venta. */
@Composable
private fun V4SinPlanes(ui: MembresiaUi, onReintentar: () -> Unit) {
    val error = ui.error
    when {
        ui.cargando -> {
            V4Esqueleto(Modifier.fillMaxWidth().height(168.dp), radio = V4Dim.RXl)
            repeat(3) { V4Esqueleto(Modifier.fillMaxWidth().height(74.dp), radio = V4Dim.RLg) }
        }
        error != null -> V4Estado(
            glifo = if (error is ErrorEquipo.SinSenal) V4Gl.WifiSlash else V4Gl.WarningCircleFill,
            titulo = if (error is ErrorEquipo.SinSenal) "Sin señal" else "No pudimos cargar los planes",
            detalle = error.mensaje,
            boton = "Reintentar",
            onBoton = onReintentar,
            tono = V4Tono.Atencion,
        )
        else -> V4Estado(
            glifo = V4Gl.SparkleFill,
            titulo = "Por ahora no hay planes a la venta",
            detalle = "Cuando se abra uno, lo verás aquí.",
            modulo = "abonos",
        )
    }
}

/** La tarjeta de la membresía: siempre negra, también en claro. */
@Composable
private fun V4TarjetaNegra(plan: PlanDeMembresia, alto: Dp) {
    val forma = RoundedCornerShape(V4Dim.RXl)
    Column(
        Modifier
            .fillMaxWidth()
            .heightIn(min = alto)
            .clip(forma)
            .background(Brush.linearGradient(listOf(V4Negro, V4Oro.C700.copy(alpha = 0.35f).compositeOver(V4Negro))))
            // En oscuro el fondo también es negro: el filo champaña la separa.
            .then(if (LocalV4.current.oscuro) Modifier.border(1.dp, V4Oro.C700, forma) else Modifier)
            .padding(20.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Membresía Black", color = V4Oro.C200, style = V4Letra.Title, modifier = Modifier.weight(1f))
            V4Icono(V4Gl.SparkleFill, V4Oro.C200, tam = 22.dp)
        }
        Spacer(Modifier.height(24.dp))
        Text(plan.descripcion ?: SIN_DESCRIPCION, color = Color.White.copy(alpha = 0.78f), style = V4Letra.Body)
    }
}

/** Un pago que se empezó y no se terminó. */
@Composable
private fun V4PagosAMedias(mias: MisMembresias?, onTerminar: (String) -> Unit) {
    mias?.pendientes?.forEach { p: MembresiaPendiente ->
        val c = LocalV4.current
        V4Tarjeta(radio = V4Dim.RLg, relleno = PaddingValues(16.dp)) {
            Text("Falta pagar ${p.plan}", color = c.tx, style = V4Letra.Strong)
            val hasta = fechaDeVencimiento(p.vence)
            if (hasta.isNotEmpty()) Text("Tienes hasta el $hasta", color = c.tx2, style = V4Letra.Meta, modifier = Modifier.padding(top = 2.dp))
            V4Boton("Terminar el pago", { onTerminar(p.publicId) }, Modifier.padding(top = 12.dp), estilo = V4EstiloBoton.Secundario)
        }
    }
}

@Composable
private fun V4Planes(planes: List<PlanDeMembresia>, elegido: PlanDeMembresia, mias: MisMembresias?, onElegir: (PlanDeMembresia) -> Unit) {
    V4TituloDeMembresia("Planes")
    Column(Modifier.selectableGroup(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        planes.forEach { p -> V4FilaDePlan(p, p.id == elegido.id, mias) { onElegir(p) } }
    }
}

@Composable
private fun V4FilaDePlan(plan: PlanDeMembresia, elegido: Boolean, mias: MisMembresias?, onElegir: () -> Unit) {
    val c = LocalV4.current
    val forma = RoundedCornerShape(V4Dim.RLg)
    V4Tarjeta(if (elegido) Modifier.border(2.dp, c.tx, forma) else Modifier, radio = V4Dim.RLg) {
        Row(
            // Un plan sin cupo o ya vigente también se puede tocar: enseña lo que trae, sin botón de pagar.
            Modifier.fillMaxWidth().heightIn(min = 72.dp).selectable(selected = elegido, role = Role.RadioButton, onClick = onElegir).padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            V4MarcaDeElegido(elegido)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(plan.nombre, color = c.tx, style = V4Letra.Strong)
                Text(lineaDePlan(plan, mias), color = c.tx2, style = V4Letra.Meta)
            }
            V4PrecioOEstado(plan, mias)
        }
    }
}

@Composable
private fun V4PrecioOEstado(plan: PlanDeMembresia, mias: MisMembresias?) {
    when (situacionDePlan(plan, mias)) {
        SituacionDePlan.SinCupo -> V4Insignia("Sin cupo", V4Tono.Neutro)
        SituacionDePlan.Vigente -> V4Insignia("Vigente", V4Tono.Ok)
        SituacionDePlan.Cancelada -> V4Insignia("Cancelada", V4Tono.Error)
        else -> Text(precio(plan.precio), color = LocalV4.current.tx, style = V4Letra.FigM, maxLines = 1)
    }
}

@Composable
private fun V4MarcaDeElegido(elegido: Boolean) {
    Box(
        Modifier.size(24.dp).clip(CircleShape)
            .then(if (elegido) Modifier.background(V4Oro.C700) else Modifier.border(2.dp, LocalV4.current.line2, CircleShape)),
        contentAlignment = Alignment.Center,
    ) {
        if (elegido) V4Icono(V4Gl.Check, Color.White, tam = 14.dp)
    }
}

@Composable
private fun V4LoQueTrae(plan: PlanDeMembresia) {
    if (plan.beneficios.isEmpty()) return
    val c = LocalV4.current
    V4TituloDeMembresia("Lo que trae")
    V4Tarjeta(radio = V4Dim.RLg, relleno = PaddingValues(horizontal = 16.dp)) {
        plan.beneficios.forEachIndexed { i, b ->
            if (i > 0) V4Linea()
            Row(
                Modifier.fillMaxWidth().heightIn(min = 66.dp).padding(vertical = 12.dp).semantics(mergeDescendants = true) {},
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                V4IconoModulo(iconoDeBeneficio(b.tipo, b.nombre), tam = 40.dp)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(b.nombre, color = c.tx, style = V4Letra.Strong)
                    detalleDeBeneficio(b).takeIf { it.isNotEmpty() }?.let { Text(it, color = c.tx2, style = V4Letra.Meta) }
                }
            }
        }
    }
}

/** Qué se va a pagar, arriba del método (teléfono). */
@Composable
private fun V4ResumenDePlan(plan: PlanDeMembresia, mias: MisMembresias?) {
    val c = LocalV4.current
    V4Tarjeta(radio = V4Dim.RLg, relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(plan.nombre, color = c.tx, style = V4Letra.Strong)
                Text(lineaDePlan(plan, mias), color = c.tx2, style = V4Letra.Meta)
            }
            Text(precio(plan.precio), color = c.tx, style = V4Letra.FigM, maxLines = 1)
        }
    }
}

@Composable
private fun V4MetodosDeMembresia(metodos: List<String>, elegido: String, onElegir: (String) -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(Modifier.selectableGroup(), radio = V4Dim.RLg) {
        metodos.forEachIndexed { i, m ->
            if (i > 0) Box(Modifier.padding(horizontal = 16.dp)) { V4Linea() }
            Row(
                Modifier.fillMaxWidth().heightIn(min = 66.dp).selectable(selected = m == elegido, role = Role.RadioButton, onClick = { onElegir(m) })
                    .padding(horizontal = 16.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                V4IconoModulo(V4PagoLogica.claveDeIcono(m), tam = 40.dp)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(etiquetaMetodoAbono(m), color = c.tx, style = V4Letra.Strong)
                    if (m == "CARD") Text("Pagas en la página de tu banco", color = c.tx2, style = V4Letra.Meta)
                }
                V4MarcaDeElegido(m == elegido)
            }
        }
    }
}

@Composable
private fun V4BotonDeMembresia(texto: String, ui: MembresiaUi, onPagar: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ui.errorCompra?.let {
            Text(it, color = LocalV4.current.bad, style = V4Letra.Label, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        }
        V4Boton(texto, onPagar, cargando = ui.comprando)
    }
}
