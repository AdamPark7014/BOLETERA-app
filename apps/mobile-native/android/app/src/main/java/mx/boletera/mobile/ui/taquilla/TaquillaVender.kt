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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.LocalV4Tinte
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.colorDeZonaDeVenta
import mx.boletera.mobile.ui.v4.fechaCorta24ConNota
import mx.boletera.mobile.ui.v4.v4EstiloPlano
import mx.boletera.mobile.ui.v4.v4Sombra
import mx.boletera.mobile.ui.mapa.CapaPlano
import mx.boletera.mobile.ui.v4.horaCorta24
import mx.boletera.mobile.ui.v4.notaDeZonaDeFuncion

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
    /** Null para quien no entrega (gerente de recinto): el éxito no ofrece «Marcar entregada». */
    onEntregarOrden: ((folio: String) -> Unit)? = null,
) {
    val exito = vm.exito
    if (exito != null) {
        val orden = exito.cobro.orderId.takeIf { it.isNotBlank() && !exito.sinEnviar }
        VentaCobradaScreen(
            exito,
            onNueva = vm::nuevaVenta,
            onEntregar = exito.cobro.folio.takeIf { it.isNotBlank() && !exito.sinEnviar }
                ?.let { folio -> onEntregarOrden?.let { ir -> { ir(folio) } } },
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
    // Zonas de dos en dos en tableta y teléfono acostado (diseño 94); con letra grande, una por renglón.
    val columnasZonas = if (disp.letraGrande) 1 else 2

    if (disp.tabletVertical) {
        // Tableta vertical (diseño 94): función, zonas 2×2 y debajo la venta a todo lo ancho en dos columnas; total y «Cobrar» fijos al pie.
        ColumnaCentrada(Modifier, maximo = 1040.dp) {
            Column(Modifier.fillMaxSize()) {
                Column(
                    Modifier
                        .weight(1f)
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                ) {
                    ConLetraAcotada(LETRA_TOPE_ZONAS) {
                        BannerTurnoLargo(vm, onIrACorte, compacto = disp.letraGrande)
                        SelectorDeFuncionV4(funcion, funciones.size > 1, compacta = disp.letraGrande) { eligiendoFuncion = true }
                        Spacer(Modifier.height(16.dp))
                        if (funcion.ofertas.isEmpty()) {
                            Texto("Esta función no tiene zonas a la venta.", color = LocalPiel.current.aviso)
                        } else {
                            SelectorDeZonas(vm, funcion.ofertas, columnasZonas, altas = true, arte = funcion.imagen)
                        }
                        Spacer(Modifier.height(8.dp))
                        VentaEnDosColumnas(vm, funcion, apiladas = disp.letraGrande)
                        Spacer(Modifier.height(8.dp))
                    }
                }
                BarraDeCobro(vm, enLinea, onOpciones = null)
            }
        }
    } else if (disp.dosPaneles) {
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
                    SelectorDeFuncionV4(funcion, funciones.size > 1, compacta = disp.apaisado || disp.letraGrande) { eligiendoFuncion = true }
                    Spacer(Modifier.height(if (disp.apaisado) 10.dp else 16.dp))
                    if (funcion.ofertas.isEmpty()) {
                        Texto("Esta función no tiene zonas a la venta.", color = LocalPiel.current.aviso)
                    } else {
                        SelectorDeZonas(vm, funcion.ofertas, columnasZonas, altas = true, arte = funcion.imagen)
                    }
                }
            }
            // El carrito es una tarjeta flotante con esquinas redondas (diseño 94), no una columna pegada con una raya.
            val formaPanel = RoundedCornerShape(if (disp.apaisado) mx.boletera.mobile.ui.v4.V4Dim.RLg else mx.boletera.mobile.ui.v4.V4Dim.RXl)
            PanelDeCarrito(
                vm = vm,
                funcion = funcion,
                enLinea = enLinea,
                disp = disp,
                onOpciones = { verOpciones = true },
                modifier = Modifier
                    .width(anchoCarrito.dp)
                    .fillMaxHeight()
                    .padding(top = 12.dp, bottom = 12.dp, end = 12.dp)
                    .v4Sombra(1, formaPanel)
                    .clip(formaPanel)
                    .background(LocalPiel.current.superficie),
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
                        SelectorDeFuncionV4(funcion, funciones.size > 1, compacta = disp.letraGrande) { eligiendoFuncion = true }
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

/** «Hoy · 8:00 p. m. · Arena» (o «En curso · …»); otro día, «sáb 20 dic · 8:00 p. m. · Arena». */
internal fun detalleDeFuncion(f: PosFuncion): String {
    // La hora y «Hoy» son los del recinto de la función; «hora de Cancún» solo si no es la de Ciudad de México.
    val momento = momentoDeFuncion(f.inicio, zona = f.zona)
    val nota = notaDeZonaDeFuncion(f.inicio, f.zona)
    val cuando = if (momento == MomentoFuncion.HOY || momento == MomentoFuncion.EN_CURSO) {
        listOfNotNull(momento.etiqueta, horaCorta24(f.inicio, f.zona).takeIf { it.isNotBlank() }, nota).joinToString(" · ")
    } else {
        fechaCorta24ConNota(f.inicio, f.zona)
    }
    return listOfNotNull(cuando.takeIf { it.isNotBlank() }, f.recinto?.takeIf { it.isNotBlank() }).joinToString(" · ")
}

/** Lista de funciones con la miniatura de su arte, «En curso» y «Hoy» a la vista y la actual marcada. Sin rayas de tabla. */
@Composable
private fun HojaElegirFuncion(funciones: List<PosFuncion>, actualId: String?, onElegir: (String) -> Unit, onCerrar: () -> Unit) {
    val c = mx.boletera.mobile.ui.v4.LocalV4.current
    val ordenadas = remember(funciones) { ordenarFuncionesParaElegir(funciones) }
    HojaInferior(onCerrar = onCerrar) {
        androidx.compose.material3.Text(
            "¿Qué función vendes?",
            color = c.tx,
            style = mx.boletera.mobile.ui.v4.V4Letra.Section,
            modifier = Modifier.padding(vertical = 8.dp),
        )
        ordenadas.forEach { f -> FilaDeFuncionV4(f, f.id == actualId) { onElegir(f.id) } }
        Spacer(Modifier.height(8.dp))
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
        enPastilla = true,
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
internal fun claveDeModulo(m: MetodoPago): String = when (m) {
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
    // En un panel angosto (tableta vertical, ~250 dp) dos fichas lado a lado partían «Cortesía» en «Cortesí / a»: ahí van una sobre otra.
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val apiladas = maxWidth < 300.dp
        val cortesia: @Composable (Modifier) -> Unit = { m ->
            ChipDeOpcion(
                icono = Icons.Outlined.CardGiftcard,
                texto = if (vm.cortesia != null) "Cortesía · Quitar" else "Cortesía",
                activa = vm.cortesia != null,
                modifier = m,
            ) {
                alTocar()
                if (vm.cortesia != null) vm.quitarCortesia() else vm.pedirAutorizacion(TipoAutorizacion.CORTESIA)
            }
        }
        val codigo: @Composable (Modifier) -> Unit = { m ->
            ChipDeOpcion(
                icono = Icons.Outlined.LocalOffer,
                texto = if (vm.codigoPromo.isNotBlank()) "${vm.codigoPromo} · Quitar" else "Código",
                activa = vm.codigoPromo.isNotBlank(),
                modifier = m,
            ) {
                alTocar()
                if (vm.codigoPromo.isNotBlank()) vm.quitarCodigo() else vm.pedirAutorizacion(TipoAutorizacion.CODIGO)
            }
        }
        if (apiladas) {
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                cortesia(Modifier.fillMaxWidth())
                codigo(Modifier.fillMaxWidth())
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                cortesia(Modifier.weight(1f))
                codigo(Modifier.weight(1f))
            }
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
 * La cabeza de «Venta» (diseño 94): el título, el punto del color de la zona con su nombre y el precio enorme con «c/u». Sin zona dice
 * qué hacer. En teléfono acostado (`compacto`) el nombre y el precio van en un solo renglón para dejar lugar a lo demás.
 */
@Composable
private fun CabezaDeVenta(vm: TaquillaViewModel, funcion: PosFuncion, compacto: Boolean) {
    val c = LocalV4.current
    val tinte = LocalV4Tinte.current
    val zona = vm.zonaActual()
    Text("Venta", color = c.tx, style = V4Letra.Section.copy(fontSize = if (compacto) 22.sp else 30.sp, lineHeight = if (compacto) 28.sp else 36.sp))
    Spacer(Modifier.height(if (compacto) 6.dp else 8.dp))
    if (zona == null) {
        Text("Elige una zona.", color = c.tx2, style = V4Letra.Body)
        return
    }
    val estilo = remember(c, tinte) { v4EstiloPlano(c, tinte, CapaPlano.PRECIO) }
    val punto = remember(funcion.ofertas, zona, estilo) { Color(colorDeZonaDeVenta(funcion.ofertas, zona, estilo)) }
    val precio = dinero(zona.precio).removeSuffix(".00")
    val nombre: @Composable (Modifier) -> Unit = { m ->
        Row(m, verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(14.dp).clip(RoundedCornerShape(4.dp)).background(punto))
            Spacer(Modifier.width(10.dp))
            Text(zona.nombre, color = c.tx, style = V4Letra.Strong.copy(fontSize = if (compacto) 18.sp else 22.sp, lineHeight = 28.sp), maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
        }
    }
    if (compacto) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            nombre(Modifier.weight(1f))
            Spacer(Modifier.width(8.dp))
            Row(verticalAlignment = Alignment.Bottom) {
                Monto(precio, tamano = 24.sp, color = c.tx)
                Text(" c/u", color = c.tx2, style = V4Letra.Meta.copy(fontSize = 14.sp), modifier = Modifier.padding(bottom = 3.dp))
            }
        }
    } else {
        nombre(Modifier.fillMaxWidth())
        Row(verticalAlignment = Alignment.Bottom) {
            ConLetraAcotada(1.3f) { Monto(precio, tamano = 48.sp, color = c.tx, modifier = Modifier.weight(1f, fill = false)) }
            Text(" c/u", color = c.tx2, style = V4Letra.Body.copy(fontSize = 18.sp), modifier = Modifier.padding(bottom = 8.dp))
        }
    }
}

/**
 * La venta de la tableta vertical (diseño 94): una tarjeta a todo lo ancho en dos columnas. A la izquierda la zona, su precio y la
 * cantidad; a la derecha el lugar exacto, los descuentos y los datos del comprador. Con letra grande las dos columnas se apilan.
 */
@Composable
private fun VentaEnDosColumnas(vm: TaquillaViewModel, funcion: PosFuncion, apiladas: Boolean) {
    val c = LocalV4.current
    val piel = LocalPiel.current
    val zona = vm.zonaActual()
    val izquierda: @Composable ColumnScope.() -> Unit = {
        CabezaDeVenta(vm, funcion, compacto = false)
        Spacer(Modifier.height(16.dp))
        if (zona != null) {
            Texto("Cantidad", color = piel.tintaSuave, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(6.dp))
            CantidadDeBoletos(vm, compacto = false)
        }
    }
    val derecha: @Composable ColumnScope.() -> Unit = {
        FilaDeLugarExacto(vm)
        BloqueDeDescuentos(vm, funcion)
        OpcionesExtra(vm)
        if (zona != null) {
            Spacer(Modifier.height(12.dp))
            FilaDeComprador(vm)
        }
    }
    V4Tarjeta(Modifier.fillMaxWidth(), radio = mx.boletera.mobile.ui.v4.V4Dim.RXl, relleno = PaddingValues(24.dp)) {
        if (apiladas) {
            izquierda()
            Spacer(Modifier.height(16.dp))
            derecha()
        } else {
            Row(Modifier.fillMaxWidth()) {
                Column(Modifier.weight(1f), content = izquierda)
                Spacer(Modifier.width(20.dp))
                // La raya que separa las dos columnas se dibuja en el borde izquierdo de la derecha (sin medir alturas por adelantado).
                val raya = c.line
                Column(
                    Modifier
                        .weight(1f)
                        .drawBehind { drawLine(raya, Offset(0f, 0f), Offset(0f, size.height), strokeWidth = 1.dp.toPx()) }
                        .padding(start = 20.dp),
                    content = derecha,
                )
            }
        }
    }
}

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
    Column(modifier) {
        Column(
            Modifier
                .weight(1f)
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 16.dp),
        ) {
            CabezaDeVenta(vm, funcion, compacto)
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
                        // Con «Más» (teléfono acostado) el pie es angosto: el resumen va en una línea y «Cobrar» conserva su ancho (a menos se partía en «Cobr/ar»).
                        Column(Modifier.weight(if (alLado) 0.9f else 1f)) {
                            Texto(
                                // Acostado la zona ya se lee arriba, en la cabeza de la venta: aquí solo cuántos boletos.
                                if (hayMas) "${vm.cantidad} ${if (vm.cantidad == 1) "boleto" else "boletos"}" else resumenDelPie(vm.cantidad, vm.zonaActual()?.nombre),
                                color = piel.tintaSuave,
                                maxLineas = if (letraGrande || hayMas) 1 else 2,
                            )
                            Row(
                                Modifier
                                    .heightIn(min = 44.dp)
                                    .clickable(enabled = desglose != null, role = Role.Button, onClickLabel = "Ver de dónde sale el total") { verDesglose = !verDesglose },
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                // La flecha se mide primero (fija en 24 dp) y el total toma lo que sobra y baja de letra si hace falta:
                                // con «$1,000.00» el total se la comía y la flecha se aplastaba contra el punto.
                                Monto(
                                    total?.let { dinero(it) } ?: "—",
                                    modifier = Modifier.weight(1f, fill = false),
                                    tamano = if (letraGrande) 32.sp else 36.sp,
                                    color = if (total != null) piel.tinta else piel.tintaSuave,
                                    alineacion = TextAlign.Start,
                                )
                                if (desglose != null) {
                                    Spacer(Modifier.width(6.dp))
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
