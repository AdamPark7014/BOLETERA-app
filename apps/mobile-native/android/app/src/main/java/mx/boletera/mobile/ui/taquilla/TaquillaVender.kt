package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AccountBalanceWallet
import androidx.compose.material.icons.outlined.CardGiftcard
import androidx.compose.material.icons.outlined.Check
import androidx.compose.material.icons.outlined.ConfirmationNumber
import androidx.compose.material.icons.outlined.CreditCard
import androidx.compose.material.icons.outlined.ExpandLess
import androidx.compose.material.icons.outlined.ExpandMore
import androidx.compose.material.icons.outlined.LocalOffer
import androidx.compose.material.icons.outlined.MoreHoriz
import androidx.compose.material.icons.outlined.Payments
import androidx.compose.material.icons.outlined.UnfoldMore
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo

/**
 * Con letra del sistema enorme (2.0) la lista de zonas se dibuja como mucho a 1.5: así caben dos tarjetas junto a la barra de
 * cobro y no una y media (TQ-A4-09/10). La barra y la navegación ya se acotan a 1.3.
 */
private const val LETRA_TOPE_ZONAS = 1.5f

/** Vender: zona, cantidad y cobro. Se acomoda según el aparato (ver `Disposicion`). */
@Composable
internal fun VenderScreen(
    vm: TaquillaViewModel,
    enLinea: Boolean,
    disp: Disposicion,
    onIrACorte: () -> Unit = {},
    onEntregarOrden: (folio: String) -> Unit = {},
) {
    val exito = vm.exito
    if (exito != null) {
        val orden = exito.cobro.orderId.takeIf { it.isNotBlank() && !exito.sinEnviar }
        VentaCobradaScreen(
            exito,
            onNueva = vm::nuevaVenta,
            onEntregar = exito.cobro.folio.takeIf { it.isNotBlank() && !exito.sinEnviar }?.let { folio -> { onEntregarOrden(folio) } },
            // T1: los boletos al cliente, con los datos que se capturaron en el cobro.
            onEnviar = orden?.let { id -> { vm.pedirEnvio(id, exito.cobro.folio, exito.comprador, exito.cobro.enlace) } },
            // T3: anular con el PIN del gerente, sin salir de la pantalla.
            onAnular = orden?.let { id ->
                { vm.pedirAnulacion(id, exito.cobro.folio, exito.cobro.total, exito.metodo == MetodoPago.EFECTIVO && !exito.cortesia) }
            },
            pendientes = vm.pendientes,
        )
        return
    }
    when (val f = vm.funciones) {
        CargaPersonal.Cargando -> EstadoCargando(texto = "Conectando con la caja…", onReintentar = vm::cargarFunciones)
        is CargaPersonal.Falla -> EstadoError(f.error.mensaje, f.error.sinSenal, vm::cargarFunciones)
        is CargaPersonal.Listo -> {
            if (f.datos.isEmpty()) {
                SinFunciones(vm::cargarFunciones)
            } else {
                VentaArmada(vm, f.datos, enLinea, disp, onIrACorte)
            }
        }
    }
    // «Cobrar» es una página completa: la pinta TaquillaApp encima de todo (con la cabecera y la barra cubiertas).
    vm.hojaAutorizar?.let { HojaAutorizar(vm, it) }
    // Los datos del comprador se piden desde Vender (atajo) o desde el cobro: la hoja vive aquí, una sola vez.
    if (vm.hojaComprador) HojaComprador(vm)
}

@Composable
private fun SinFunciones(onActualizar: () -> Unit) {
    val piel = LocalPiel.current
    Column(Modifier.fillMaxSize().padding(24.dp), verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        EstadoVacio(
            Icons.Outlined.ConfirmationNumber,
            "No hay funciones a la venta",
            "Cuando tu organización publique una función, aparece aquí.",
            piel.acento,
        )
        BotonContorno("Actualizar", onActualizar)
    }
}

@Composable
private fun VentaArmada(vm: TaquillaViewModel, funciones: List<PosFuncion>, enLinea: Boolean, disp: Disposicion, onIrACorte: () -> Unit) {
    val funcion = vm.funcionActual() ?: return
    var eligiendoFuncion by rememberSaveable { mutableStateOf(false) }
    var verOpciones by rememberSaveable { mutableStateOf(false) }
    // Columnas de zonas según lo que de verdad queda a la izquierda del carrito (TQ-A4-07: sin 40 % vacío en tableta).
    val anchoCarrito = disp.anchoCarritoDp
    val anchoZonas = disp.anchoDp - (if (disp.usarRiel) 80 else 0) - anchoCarrito - 32
    val columnasZonas = when {
        disp.letraGrande -> 1
        disp.dosPaneles -> (anchoZonas / 130).coerceIn(1, 3)
        else -> 2
    }

    if (disp.dosPaneles) {
        // Tablet o teléfono acostado: zonas a la izquierda; cantidad, método y cobro a la derecha, siempre a la vista.
        Row(Modifier.fillMaxSize()) {
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            ) {
                ConLetraAcotada(LETRA_TOPE_ZONAS) {
                    BannerTurnoLargo(vm, onIrACorte, compacto = disp.apaisado || disp.letraGrande)
                    SelectorDeFuncion(funcion, funciones.size > 1, compacta = disp.apaisado || disp.letraGrande) { eligiendoFuncion = true }
                    Spacer(Modifier.height(if (disp.apaisado) 10.dp else 16.dp))
                    if (funcion.ofertas.isEmpty()) {
                        Texto("Esta función no tiene zonas a la venta.", color = LocalPiel.current.aviso)
                    } else {
                        SelectorDeZonas(vm, funcion.ofertas, columnasZonas)
                    }
                }
            }
            Box(Modifier.width(1.dp).fillMaxHeight().background(LocalPiel.current.borde))
            PanelDeCarrito(
                vm = vm,
                funcion = funcion,
                enLinea = enLinea,
                disp = disp,
                onOpciones = { verOpciones = true },
                modifier = Modifier
                    .width(anchoCarrito.dp)
                    .fillMaxHeight(),
            )
        }
    } else {
        // Teléfono vertical: una columna que se desplaza y, abajo, la barra con cantidad y cobro. El método se elige en
        // la hoja de cobro (siempre alcanzable, también con letra grande); Cortesía y Código, en «Más» de la barra.
        // Tableta vertical angosta (600–839 dp): la columna y la barra de cobro no se estiran, van centradas a 600 dp.
        ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
            Column(Modifier.fillMaxSize()) {
                Column(
                    Modifier
                        .weight(1f)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                ) {
                    ConLetraAcotada(LETRA_TOPE_ZONAS) {
                        BannerTurnoLargo(vm, onIrACorte, compacto = disp.letraGrande)
                        SelectorDeFuncion(funcion, funciones.size > 1, compacta = disp.letraGrande) { eligiendoFuncion = true }
                        Spacer(Modifier.height(12.dp))
                        // Sin rótulo «Zona» (v2): las filas se explican solas. Una fila de ancho completo por zona, con el precio grande
                        // y la cantidad dentro de la elegida.
                        if (funcion.ofertas.isEmpty()) {
                            Texto("Esta función no tiene zonas a la venta.", color = LocalPiel.current.aviso)
                        } else {
                            SelectorDeZonas(vm, funcion.ofertas, 1, enFilas = true)
                        }
                        // Lugar exacto: solo si el evento trae asientos numerados y hay señal (si no, no sale).
                        FilaDeLugarExacto(vm)
                        BloqueDeDescuentos(vm, funcion)
                        AtajosDeVenta(vm, onCodigoOCortesia = { verOpciones = true })
                    }
                    Spacer(Modifier.height(8.dp))
                }
                BarraDeCobro(vm, enLinea, onOpciones = null)
            }
        }
    }

    if (verOpciones) {
        HojaOpcionesExtra(vm, onCerrar = { verOpciones = false })
    }
    if (eligiendoFuncion) {
        HojaElegirFuncion(funciones, vm.funcionId, onElegir = {
            vm.elegirFuncion(it)
            eligiendoFuncion = false
        }, onCerrar = { eligiendoFuncion = false })
    }
}

/**
 * Turno que no es de hoy o lleva más de 12 h: se dice con su fecha, en UNA línea y con la acción a un toque
 * («Cerrar turno» lleva al Corte). Antes eran 90 px fijos de explicación que se comían la lista de zonas (TQ-G2).
 */
@Composable
private fun BannerTurnoLargo(vm: TaquillaViewModel, onIrACorte: () -> Unit, compacto: Boolean = false) {
    val piel = LocalPiel.current
    val inicio = vm.turno?.inicio ?: return
    val noEsDeHoy = !esDeHoyEnMexico(inicio)
    val largo = turnoDemasiadoLargo(inicio)
    if (!noEsDeHoy && !largo) return
    ConLetraAcotada {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(bottom = 8.dp)
                .background(piel.aviso.copy(alpha = 0.16f), RoundedCornerShape(14.dp))
                .heightIn(min = 48.dp)
                .clickable(role = Role.Button, onClickLabel = "Ir al corte", onClick = onIrACorte)
                .padding(start = 14.dp, end = 8.dp, top = 4.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            val duracion = duracionDeTurnoLargo(inicio)
            Texto(
                when {
                    // Una sola línea fija con letra grande o teléfono acostado: lo que importa (cuánto lleva) y la acción; la
                    // fecha completa vive en el Corte (A6-TAQUILLA-07 y 12).
                    compacto && largo -> "Turno abierto hace ${duracion ?: "más de $HORAS_TURNO_LARGO h"}"
                    compacto -> "Turno de otro día"
                    // La duración real («lleva 7 días»), no un «más de 12 h» fijo (TQ-A4-15).
                    largo -> "${etiquetaDeTurno(inicio)} · lleva ${duracion ?: "más de $HORAS_TURNO_LARGO h"}"
                    else -> etiquetaDeTurno(inicio)
                },
                color = piel.aviso,
                peso = FontWeight.SemiBold,
                maxLineas = if (compacto) 1 else 2,
                modifier = Modifier.weight(1f),
            )
            Spacer(Modifier.width(8.dp))
            // La acción con forma de botón (borde y área de 48 dp), no texto plano (A6-TAQUILLA-27).
            Box(
                Modifier
                    .heightIn(min = 40.dp)
                    .border(1.5.dp, piel.aviso, RoundedCornerShape(12.dp))
                    .padding(horizontal = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                Texto(if (largo) "Cerrar" else "Ver corte", color = piel.aviso, peso = FontWeight.Bold, maxLineas = 1)
            }
        }
    }
}

@Composable
private fun SelectorDeFuncion(funcion: PosFuncion, puedeCambiar: Boolean, compacta: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    // Una sola tarjeta (la función en venta), con el vaivén ⇅ cuando hay otras que elegir; el resto de la pantalla son renglones planos.
    Row(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie, forma)
            .border(1.dp, piel.borde, forma)
            .clickable(enabled = puedeCambiar, role = Role.Button, onClickLabel = "Cambiar de función", onClick = onClick)
            .heightIn(min = if (compacta) 56.dp else AlturaBoton)
            .padding(horizontal = 16.dp, vertical = if (compacta) 6.dp else 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            // Compacta (letra grande o teléfono acostado): título y detalle de UNA línea cada uno, con elipsis; el nombre completo se ve
            // al tocar (la hoja «¿Qué función vendes?»). Así la lista de zonas gana ≈ 100 dp (A6-TAQUILLA-07 y 12). Si solo hay una
            // función no hay a dónde tocar: el título puede ir en dos renglones.
            Texto(funcion.titulo, tamano = if (compacta) 18.sp else 20.sp, peso = FontWeight.Bold, maxLineas = if (compacta && puedeCambiar) 1 else 2)
            val detalle = detalleDeFuncion(funcion)
            if (detalle.isNotBlank()) Texto(detalle, color = piel.tintaSuave, maxLineas = if (compacta) 1 else 2)
        }
        if (puedeCambiar) {
            Spacer(Modifier.width(8.dp))
            Icon(Icons.Outlined.UnfoldMore, contentDescription = "Cambiar de función", tint = piel.tintaSuave, modifier = Modifier.size(30.dp))
        }
    }
}

/** «Hoy · 8:00 p. m. · Arena» (o «En curso · …»); otro día, «sáb 20 dic · 8:00 p. m. · Arena». */
internal fun detalleDeFuncion(f: PosFuncion): String {
    val momento = momentoDeFuncion(f.inicio)
    val cuando = if (momento == MomentoFuncion.HOY || momento == MomentoFuncion.EN_CURSO) {
        listOfNotNull(momento.etiqueta, horaCorta(f.inicio).takeIf { it.isNotBlank() }).joinToString(" · ")
    } else {
        fechaCorta(f.inicio)
    }
    return listOfNotNull(cuando.takeIf { it.isNotBlank() }, f.recinto?.takeIf { it.isNotBlank() }).joinToString(" · ")
}

/** Lista de funciones con «En curso» y «Hoy» a la vista, y chevron de selección. */
@Composable
private fun HojaElegirFuncion(funciones: List<PosFuncion>, actualId: String?, onElegir: (String) -> Unit, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    val ordenadas = remember(funciones) { ordenarFuncionesParaElegir(funciones) }
    HojaInferior(onCerrar = onCerrar) {
        Texto("¿Qué función vendes?", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        Linea()
        ordenadas.forEach { f ->
            val activa = f.id == actualId
            val momento = momentoDeFuncion(f.inicio)
            Row(
                Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button) { onElegir(f.id) }
                    .heightIn(min = AlturaBoton)
                    .padding(vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    if (momento.etiqueta != null) {
                        Pastilla(
                            momento.etiqueta,
                            if (momento == MomentoFuncion.EN_CURSO) piel.exito else piel.acento,
                            conPunto = momento == MomentoFuncion.EN_CURSO,
                        )
                        Spacer(Modifier.height(6.dp))
                    }
                    Texto(f.titulo, tamano = 19.sp, peso = FontWeight.Bold, maxLineas = 2)
                    val detalle = listOfNotNull(fechaCorta(f.inicio).takeIf { it.isNotBlank() }, f.recinto).joinToString(" · ")
                    if (detalle.isNotBlank()) Texto(detalle, color = piel.tintaSuave, maxLineas = 2)
                }
                Spacer(Modifier.width(8.dp))
                if (activa) {
                    Icon(Icons.Outlined.Check, contentDescription = "Función elegida", tint = piel.acento, modifier = Modifier.size(30.dp))
                }
            }
            Linea()
        }
    }
}

// ───────────────────────── Descuentos, cantidad, método y extras ─────────────────────────

@Composable
private fun BloqueDeDescuentos(vm: TaquillaViewModel, funcion: PosFuncion) {
    val piel = LocalPiel.current
    val zona = vm.zonaActual() ?: return
    val tiposDeZona = funcion.tipos.filter { it.appliesTo(zona.id) }
    if (tiposDeZona.isEmpty()) return
    Spacer(Modifier.height(16.dp))
    Texto("Descuentos", color = piel.tintaSuave, peso = FontWeight.SemiBold)
    Spacer(Modifier.height(4.dp))
    Linea()
    tiposDeZona.forEach { tipo -> FilaDeTipo(vm, tipo) }
    val generales = (vm.cantidad - vm.tipos.values.sum()).coerceAtLeast(0)
    Texto("$generales de ${vm.cantidad} boletos a precio general", color = piel.tintaSuave, modifier = Modifier.padding(top = 8.dp))
    vm.avisoDeTipos()?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(top = 4.dp)) }
}

/** Un tipo de descuento (estudiante, adulto mayor…): renglón plano con su − N +. */
@Composable
private fun FilaDeTipo(vm: TaquillaViewModel, tipo: BuyerType) {
    val piel = LocalPiel.current
    val actual = vm.tipos[tipo.id] ?: 0
    val tope = maximoParaTipo(vm.cantidad, tipo, vm.tipos)
    Column(Modifier.fillMaxWidth()) {
        Row(Modifier.fillMaxWidth().heightIn(min = 72.dp).padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Texto(tipo.name, tamano = 18.sp, peso = FontWeight.Bold, maxLineas = 2)
                Texto("${tipo.discountPercent}% de descuento", color = piel.aviso, maxLineas = 2)
            }
            Spacer(Modifier.width(8.dp))
            ContadorPlano(
                valor = actual,
                onMenos = { vm.cambiarTipo(tipo, -1) },
                onMas = { vm.cambiarTipo(tipo, 1) },
                puedeBajar = actual > 0,
                puedeSubir = actual < tope,
                descripcion = "boleto ${tipo.name}",
            )
        }
        if (actual > 0 && !tipo.doorNote.isNullOrBlank()) {
            Texto("Pide: ${tipo.doorNote}", color = piel.aviso, modifier = Modifier.padding(bottom = 8.dp))
        }
        Linea()
    }
}

/**
 * Lo opcional de la venta, a un toque y sin cajas: «Código o cortesía» (PIN del gerente, en la hoja de siempre) y «Datos del
 * comprador» (nombre, correo, celular). El plano exacto de asientos no existe en la taquilla de Android y no se pinta un botón que no
 * hace nada.
 */
@Composable
private fun AtajosDeVenta(vm: TaquillaViewModel, onCodigoOCortesia: () -> Unit) {
    val piel = LocalPiel.current
    if (vm.zonaActual() == null) return
    val cortesia = vm.cortesia
    val codigo = vm.codigoPromo
    Spacer(Modifier.height(16.dp))
    PastillaDeAtajo(
        texto = when {
            cortesia != null -> "Cortesía autorizada · Cambiar"
            codigo.isNotBlank() -> "Código $codigo · Cambiar"
            else -> "Código o cortesía"
        },
        onClick = onCodigoOCortesia,
        activo = cortesia != null || codigo.isNotBlank(),
        descripcion = "Código de descuento o cortesía",
    )
    if (cortesia != null) {
        Texto("Cortesía autorizada: no se cobra. Motivo: ${cortesia.motivo}", color = piel.aviso, modifier = Modifier.padding(top = 6.dp))
    }
    Spacer(Modifier.height(8.dp))
    FilaDeComprador(vm)
}

@Composable
private fun CantidadDeBoletos(vm: TaquillaViewModel, compacto: Boolean) {
    val piel = LocalPiel.current
    val zona = vm.zonaActual()
    // Con lugar exacto la cantidad es la de asientos: para cambiarla se cambian los asientos.
    val fija = vm.asientos.isNotEmpty()
    Contador(
        valor = vm.cantidad,
        onMenos = { vm.cambiarCantidad(-1) },
        onMas = { vm.cambiarCantidad(1) },
        puedeBajar = !fija && vm.cantidad > 1,
        puedeSubir = !fija && zona != null && vm.cantidad < vm.maximoDeBoletos(),
        modifier = Modifier.fillMaxWidth(),
        compacto = compacto,
    )
    val libres = zona?.libres
    if (zona != null && libres != null && libres in 1..20) {
        Texto("Quedan $libres en esta zona", color = piel.aviso, modifier = Modifier.padding(top = 6.dp))
    }
}

private val METODOS = listOf(
    MetodoPago.EFECTIVO to Icons.Outlined.Payments,
    MetodoPago.TARJETA to Icons.Outlined.CreditCard,
    MetodoPago.MIXTO to Icons.Outlined.AccountBalanceWallet,
)

/** La clave del módulo v4 (con su ícono) de cada método. */
private fun claveDeModulo(m: MetodoPago): String = when (m) {
    MetodoPago.EFECTIVO -> "efectivo"
    MetodoPago.TARJETA -> "tarjeta"
    MetodoPago.MIXTO -> "mixto"
}

/**
 * Efectivo | Tarjeta | Mixto. Con `fichas` (la página de Cobrar en vertical) son tres teclas con el ícono de su módulo encima, como en
 * el diseño v4; si no (teléfono acostado, poco alto), la cápsula segmentada de una fila.
 */
@Composable
internal fun SelectorDeMetodo(vm: TaquillaViewModel, fichas: Boolean, modifier: Modifier = Modifier) {
    val elegida = METODOS.indexOfFirst { it.first == vm.metodo }.coerceAtLeast(0)
    if (fichas) {
        mx.boletera.mobile.ui.comun.ConLetraAcotada(1.15f) {
            mx.boletera.mobile.ui.v4.V4TeclasDeMetodo(
                teclas = METODOS.map { (m, _) -> mx.boletera.mobile.ui.v4.V4TeclaMetodo(claveDeModulo(m), m.etiqueta) },
                elegida = elegida,
                onElegir = { vm.elegirMetodo(METODOS[it].first) },
                modifier = modifier,
            )
        }
    } else {
        SelectorSegmentado(
            opciones = METODOS.map { (m, icono) -> m.etiqueta to icono },
            elegida = elegida,
            onElegir = { vm.elegirMetodo(METODOS[it].first) },
            modifier = modifier.fillMaxWidth(),
            conIconos = false,
        )
    }
}

/** Cortesía y código de descuento: piden el PIN del gerente y quedan a la vista con «Quitar». */
@Composable
private fun OpcionesExtra(vm: TaquillaViewModel, alTocar: () -> Unit = {}) {
    val piel = LocalPiel.current
    if (vm.zonaActual() == null) return
    Spacer(Modifier.height(12.dp))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        ChipDeOpcion(
            icono = Icons.Outlined.CardGiftcard,
            texto = if (vm.cortesia != null) "Cortesía · Quitar" else "Cortesía",
            activa = vm.cortesia != null,
            modifier = Modifier.weight(1f),
        ) {
            alTocar()
            if (vm.cortesia != null) vm.quitarCortesia() else vm.pedirAutorizacion(TipoAutorizacion.CORTESIA)
        }
        ChipDeOpcion(
            icono = Icons.Outlined.LocalOffer,
            texto = if (vm.codigoPromo.isNotBlank()) "${vm.codigoPromo} · Quitar" else "Código",
            activa = vm.codigoPromo.isNotBlank(),
            modifier = Modifier.weight(1f),
        ) {
            alTocar()
            if (vm.codigoPromo.isNotBlank()) vm.quitarCodigo() else vm.pedirAutorizacion(TipoAutorizacion.CODIGO)
        }
    }
    if (vm.cortesia != null) {
        Texto("Cortesía autorizada: no se cobra. Motivo: ${vm.cortesia?.motivo}", color = piel.aviso, modifier = Modifier.padding(top = 6.dp))
    }
}

/** «Más» de la barra de cobro: Cortesía y Código, a un toque y sin ocupar lugar en la lista de zonas (TQ-G2). */
@Composable
private fun HojaOpcionesExtra(vm: TaquillaViewModel, onCerrar: () -> Unit) {
    HojaInferior(onCerrar = onCerrar) {
        Texto("Más opciones de la venta", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        OpcionesExtra(vm, alTocar = onCerrar)
        Spacer(Modifier.height(8.dp))
    }
}

@Composable
private fun ChipDeOpcion(icono: ImageVector, texto: String, activa: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    Row(
        modifier
            .heightIn(min = 56.dp)
            .background(if (activa) fondoDeElegido() else piel.superficie, forma)
            .border(if (activa) 2.dp else 1.dp, if (activa) piel.acento else piel.borde, forma)
            .clickable(role = Role.Button, onClick = onClick)
            .padding(horizontal = 12.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.Center,
    ) {
        Icon(icono, contentDescription = null, tint = if (activa) piel.acento else piel.tintaSuave, modifier = Modifier.size(24.dp))
        Spacer(Modifier.width(8.dp))
        Texto(texto, peso = FontWeight.SemiBold, maxLineas = 2, color = if (activa) piel.tinta else piel.tintaSuave)
    }
}

// ───────────────────────── Carrito (panel derecho) y barra de cobro ─────────────────────────

/**
 * Panel derecho de tablet y teléfono acostado: lo vendido, cantidad y cobrar, siempre a la vista. En tableta traen
 * también el método y las opciones en el desplazamiento; en el teléfono acostado (360 dp de alto) la cantidad sube a la
 * barra y el método y las opciones van en la hoja de cobro y en «Más», para que nada quede fuera de alcance (TQ-B2).
 */
@Composable
private fun PanelDeCarrito(vm: TaquillaViewModel, funcion: PosFuncion, enLinea: Boolean, disp: Disposicion, onOpciones: () -> Unit, modifier: Modifier) {
    val piel = LocalPiel.current
    val zona = vm.zonaActual()
    val compacto = disp.apaisado
    Column(modifier.background(piel.fondo)) {
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 16.dp, vertical = 12.dp),
        ) {
            Texto("Venta", tamano = 20.sp, peso = FontWeight.Bold)
            Spacer(Modifier.height(6.dp))
            if (zona == null) {
                Texto("Elige una zona a la izquierda.", color = piel.tintaSuave)
            } else {
                Texto(zona.nombre, tamano = 18.sp, peso = FontWeight.SemiBold, maxLineas = 2)
                Monto(dinero(zona.precio).removeSuffix(".00") + " c/u", tamano = 24.sp)
            }
            if (!compacto) {
                Spacer(Modifier.height(14.dp))
                Texto("Cantidad", color = piel.tintaSuave, peso = FontWeight.SemiBold)
                Spacer(Modifier.height(6.dp))
                CantidadDeBoletos(vm, compacto = false)
            } else {
                // Teléfono acostado: la cantidad va aquí, en el cuerpo, y no en la barra: así «Cobrar $X» ocupa todo el
                // ancho de la barra y se lee el total completo (TQ-A4-04).
                Spacer(Modifier.height(10.dp))
                CantidadDeBoletos(vm, compacto = true)
            }
            FilaDeLugarExacto(vm)
            BloqueDeDescuentos(vm, funcion)
            if (!compacto) OpcionesExtra(vm)
            if (zona != null) {
                Spacer(Modifier.height(12.dp))
                FilaDeComprador(vm)
            }
            Spacer(Modifier.height(8.dp))
        }
        BarraDeCobro(vm, enLinea, onOpciones = if (compacto) onOpciones else null)
    }
}

/**
 * El pie fijo de Vender, en la zona del pulgar (rediseño 20-12-2026, pantalla 09): «2 boletos · Oro» en voz baja, el TOTAL grande y de
 * cifras fijas (tocarlo enseña el desglose: cargo por servicio e IVA) y UNA sola acción, «Cobrar», en pastilla (en Marfil tinta con
 * letra dorada). El método de pago (efectivo, tarjeta, mixto) se elige en la pantalla de cobro, donde está el cambio. Con otro estado
 * (sin zona, calculando, sin señal, cortesía) el botón dice qué pasa. Con letra grande el botón baja a todo el ancho. La barra no
 * crece con la letra más allá de 1.3 y aun así se lee a un metro.
 */
@Composable
private fun BarraDeCobro(vm: TaquillaViewModel, enLinea: Boolean, onOpciones: (() -> Unit)?) {
    val piel = LocalPiel.current
    val cot = vm.cotizacion
    val total = vm.totalVenta()
    val cortesia = vm.cortesia != null
    // Sin señal y en efectivo se sigue vendiendo con un total estimado (T5): la barra lo dice y el botón cobra.
    val estimado = (cot as? Cotizacion.Lista)?.estimado == true
    // También sin señal pero con el total ya calculado (efectivo, sin descuentos): se cobra y la venta queda guardada.
    val sinSenalOk = !enLinea && !estimado && vm.puedeVenderSinSenal()
    val pie = pieDeVender(
        hayZona = vm.zonaActual() != null,
        avisoDeTipos = vm.avisoDeTipos() != null,
        cotizando = cot is Cotizacion.Calculando,
        fallo = cot is Cotizacion.Falla,
        cortesia = cortesia,
        total = total,
        enLinea = enLinea,
        estimado = estimado,
        sinSenalOk = sinSenalOk,
    )
    var verDesglose by rememberSaveable { mutableStateOf(false) }
    val desglose = (cot as? Cotizacion.Lista)?.takeIf { !cortesia && !estimado }?.desglose()?.sinCifrasHuerfanas()
    val hayMas = onOpciones != null && vm.zonaActual() != null
    ConLetraAcotada {
        // Con letra grande el botón baja a su renglón: el total no se aprieta ni se corta.
        val letraGrande = LocalDensity.current.fontScale > 1.15f
        val hayZona = vm.zonaActual() != null
        val alLado = pie is PieDeVender.Metodos && !letraGrande
        val boton: @Composable (Modifier) -> Unit = { m ->
            when (pie) {
                // Cada venta parte de Efectivo (TQ-B2); tarjeta y mixto se eligen en la pantalla de cobro, y sin señal solo hay efectivo.
                is PieDeVender.Metodos -> BotonGrande(
                    "Cobrar",
                    onClick = { vm.abrirCobroCon(MetodoPago.EFECTIVO) },
                    alto = AlturaBotonPrincipal,
                    modifier = m,
                )
                is PieDeVender.Unica -> BotonGrande(
                    pie.texto,
                    onClick = if (pie.reintentar) vm::cotizar else vm::abrirCobro,
                    habilitado = pie.habilitado,
                    alto = AlturaBotonPrincipal,
                    modifier = m,
                )
            }
        }
        Column(Modifier.fillMaxWidth().background(piel.superficie)) {
            Linea()
            Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
                when {
                    cot is Cotizacion.Falla -> Texto(cot.mensaje, color = piel.aviso, maxLineas = 2, modifier = Modifier.padding(bottom = 6.dp))
                    !enLinea && !estimado && !sinSenalOk -> Texto(
                        "Sin señal · reintentando… ${VentaSinSenal.SOLO_EFECTIVO}",
                        color = piel.aviso,
                        maxLineas = 2,
                        modifier = Modifier.padding(bottom = 6.dp),
                    )
                    cot is Cotizacion.Lista -> {
                        val aviso = when {
                            estimado -> "Sin señal · total estimado. " + VentaSinSenal.SE_ENVIA_SOLA
                            sinSenalOk -> "Sin señal · " + VentaSinSenal.SE_ENVIA_SOLA
                            cortesia -> "Cortesía: sin cobro (valor ${dinero(cot.total)})"
                            else -> null
                        }
                        if (aviso != null) Texto(aviso, color = piel.tintaSuave, maxLineas = 2, modifier = Modifier.padding(bottom = 6.dp))
                        if (cot.descuento > 0.004 && !cortesia) {
                            Texto("Incluye descuento de ${dinero(cot.descuento)}", color = piel.exito, maxLineas = 1, modifier = Modifier.padding(bottom = 6.dp))
                        }
                    }
                }
                if (hayZona) {
                    // [Más]  «2 boletos · Oro» / $3,682.80  ........  [Cobrar]
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        if (hayMas) {
                            BotonMas(activa = cortesia || vm.codigoPromo.isNotBlank(), onClick = onOpciones ?: {})
                            Spacer(Modifier.width(10.dp))
                        }
                        Column(Modifier.weight(if (alLado) 0.9f else 1f)) {
                            Texto(resumenDelPie(vm.cantidad, vm.zonaActual()?.nombre), color = piel.tintaSuave, maxLineas = if (letraGrande) 1 else 2)
                            Row(
                                Modifier
                                    .heightIn(min = 44.dp)
                                    .clickable(enabled = desglose != null, role = Role.Button, onClickLabel = "Ver de dónde sale el total") { verDesglose = !verDesglose },
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Monto(
                                    total?.let { dinero(it) } ?: "—",
                                    tamano = if (letraGrande) 32.sp else 36.sp,
                                    color = if (total != null) piel.tinta else piel.tintaSuave,
                                    alineacion = TextAlign.Start,
                                )
                                if (desglose != null) {
                                    Icon(
                                        if (verDesglose) Icons.Outlined.ExpandLess else Icons.Outlined.ExpandMore,
                                        contentDescription = null,
                                        tint = piel.tintaSuave,
                                        modifier = Modifier.size(24.dp),
                                    )
                                }
                            }
                        }
                        if (alLado) {
                            Spacer(Modifier.width(12.dp))
                            boton(Modifier.weight(1f))
                        }
                    }
                    if (verDesglose && desglose != null) {
                        Texto(desglose, color = piel.tintaSuave, maxLineas = 3, modifier = Modifier.padding(bottom = 4.dp))
                    }
                }
                if (!alLado) {
                    if (hayZona) Spacer(Modifier.height(8.dp))
                    boton(Modifier)
                }
            }
        }
    }
}

/** «⋯» de la barra: abre Cortesía y Código. Con una de las dos puesta lleva un punto, para que no se olvide. */
@Composable
private fun BotonMas(activa: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val forma = RoundedCornerShape(16.dp)
    Box(
        Modifier
            .size(56.dp)
            .background(if (activa) fondoDeElegido() else piel.fondo, forma)
            .border(if (activa) 2.dp else 1.dp, if (activa) piel.acento else piel.borde, forma)
            .clickable(role = Role.Button, onClickLabel = "Más opciones: cortesía y código", onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        // Con su etiqueta: «Más» dice qué esconde el icono (Cortesía y Código) sin tener que descubrirlo (A6-TAQUILLA-19).
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Icon(Icons.Outlined.MoreHoriz, contentDescription = null, tint = if (activa) piel.acento else piel.tinta, modifier = Modifier.size(24.dp))
            Texto("Más", color = if (activa) piel.acento else piel.tinta, peso = FontWeight.SemiBold, maxLineas = 1)
        }
        if (activa) Box(Modifier.align(Alignment.TopEnd).padding(6.dp).size(10.dp).background(piel.acento, CircleShape))
    }
}
