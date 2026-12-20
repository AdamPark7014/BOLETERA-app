package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminOperacionApi
import mx.boletera.mobile.data.Cupon
import mx.boletera.mobile.data.EstadoCupon
import mx.boletera.mobile.data.FormaDeCupon
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.etiquetaTipoDeCupon
import mx.boletera.mobile.data.validarCupon
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.Ph

private sealed interface VistaDeCupones {
    data object Lista : VistaDeCupones
    data object Crear : VistaDeCupones
    data class Uno(val id: String) : VistaDeCupones
}

/**
 * Los cupones de un evento (M2): ver cuáles hay y cuánto se han usado, crear uno nuevo, pausarlo o reanudarlo y
 * terminarlo. Un cupón nuevo nace publicado: quien lo crea quiere que funcione. Una sola cosa por vista dentro de la hoja.
 */
@Composable
internal fun HojaCupones(
    ops: AdminOperacionApi,
    organizacion: String?,
    eventoId: String,
    eventoTitulo: String,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val carga = rememberCarga("cupones-$eventoId", 0L, alSinSesion) { ops.cupones(eventoId) }
    val accion = rememberAccionEnHoja(alSinSesion, eventoId)
    var vista by remember { mutableStateOf<VistaDeCupones>(VistaDeCupones.Lista) }

    HojaDeGestion("Cupones", eventoTitulo, onCerrar) {
        CargaVista(
            carga = carga,
            alReintentar = { alcance.launch { carga.cargar(conIndicador = true) } },
            esqueleto = { Esqueleto(Modifier.fillMaxWidth().height(180.dp), RoundedCornerShape(16.dp)) },
        ) { lista ->
            when (val v = vista) {
                VistaDeCupones.Lista -> ListaDeCupones(lista, onAbrir = { vista = VistaDeCupones.Uno(it) }, onCrear = { vista = VistaDeCupones.Crear })
                VistaDeCupones.Crear -> FormularioDeCupon(
                    puedeCrear = organizacion != null,
                    accion = accion,
                    onCancelar = { vista = VistaDeCupones.Lista },
                    onCrear = { forma ->
                        alcance.launch {
                            val bien = accion.correr("Cupón creado.") { ops.crearCupon(organizacion.orEmpty(), eventoId, forma) }
                            if (bien) {
                                carga.cargar()
                                vista = VistaDeCupones.Lista
                            }
                        }
                    },
                )
                is VistaDeCupones.Uno -> {
                    val c = lista.firstOrNull { it.id == v.id }
                    if (c == null) {
                        ListaDeCupones(lista, onAbrir = { vista = VistaDeCupones.Uno(it) }, onCrear = { vista = VistaDeCupones.Crear })
                    } else {
                        DetalleDeCupon(
                            c = c,
                            accion = accion,
                            onVolver = { accion.limpiar(); vista = VistaDeCupones.Lista },
                            onPausar = {
                                alcance.launch { if (accion.correr("Cupón en pausa.") { ops.pausarCupon(c.id) }) carga.cargar() }
                            },
                            onActivar = {
                                alcance.launch { if (accion.correr("Cupón activo.") { ops.reanudarCupon(c.id) }) carga.cargar() }
                            },
                            onTerminar = {
                                alcance.launch { if (accion.correr("Cupón terminado.") { ops.terminarCupon(c.id) }) carga.cargar() }
                            },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ListaDeCupones(lista: List<Cupon>, onAbrir: (String) -> Unit, onCrear: () -> Unit) {
    val piel = LocalPiel.current
    if (lista.isEmpty()) {
        Texto("Aún no hay cupones. Crea uno para que tus clientes compren con descuento.", color = piel.tintaSuave)
    } else {
        lista.forEach { c ->
            Carta(Modifier.clickable(role = Role.Button, onClickLabel = "Abrir el cupón ${c.nombre}") { onAbrir(c.id) }) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
                    Texto(c.nombre, Modifier.weight(1f), peso = FontWeight.SemiBold, maxLineas = 2)
                    Etiquetita(c.estado.etiqueta, colorDeEstadoCupon(c.estado))
                }
                Texto("${c.descuento} de descuento · ${etiquetaTipoDeCupon(c.tipo)}", tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
                if (c.usosMaximos > 0) {
                    Spacer(Modifier.height(Esp.S))
                    BarraAvance(c.avance, piel.acento)
                    Spacer(Modifier.height(Esp.Mini))
                    Texto("${FormatoEquipo.entero(c.usados)} de ${FormatoEquipo.entero(c.usosMaximos)} usos", tam = 14.sp, color = piel.tintaSuave, tabular = true)
                }
            }
        }
    }
    BotonBT("Crear cupón", onCrear, icono = Ph.Plus)
}

@Composable
private fun colorDeEstadoCupon(e: EstadoCupon) = when (e) {
    EstadoCupon.ACTIVO -> LocalPiel.current.exito
    EstadoCupon.PAUSADO -> LocalPiel.current.aviso
    EstadoCupon.BORRADOR -> LocalPiel.current.tintaSuave
    EstadoCupon.TERMINADO -> LocalPiel.current.tintaSuave
}

@Composable
private fun DetalleDeCupon(
    c: Cupon,
    accion: AccionEnHoja,
    onVolver: () -> Unit,
    onPausar: () -> Unit,
    onActivar: () -> Unit,
    onTerminar: () -> Unit,
) {
    val piel = LocalPiel.current
    val portapapeles = LocalClipboardManager.current
    var copiado by remember(c.id) { mutableStateOf(false) }
    var confirmando by remember(c.id) { mutableStateOf(false) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
        Cifra(c.nombre, 24.sp, piel.tinta, Modifier.weight(1f), maxLineas = 2, peso = FontWeight.SemiBold)
        Etiquetita(c.estado.etiqueta, colorDeEstadoCupon(c.estado))
    }
    Carta {
        FilaDato("Descuento", c.descuento, fuerte = true)
        FilaDato("Tipo", etiquetaTipoDeCupon(c.tipo))
        FilaDato("Usados", "${FormatoEquipo.entero(c.usados)} de ${FormatoEquipo.entero(c.usosMaximos)}")
        FilaDato("Máximo por persona", FormatoEquipo.boletos(c.porPersona))
        c.empieza?.let { FilaDato("Desde", FormatoEquipo.fechaEvento(it)) }
        c.termina?.let { FilaDato("Hasta", FormatoEquipo.fechaEvento(it)) }
    }
    val codigo = c.codigo
    if (codigo != null) {
        Carta {
            Texto("Código para el comprador", tam = 14.sp, color = piel.tintaSuave)
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                Cifra(codigo, 20.sp, piel.tinta, Modifier.weight(1f), maxLineas = 2)
                BotonBT(
                    if (copiado) "Copiado" else "Copiar",
                    { portapapeles.setText(AnnotatedString(codigo)); copiado = true },
                    estilo = EstiloBoton.Secundario,
                    anchoCompleto = false,
                    icono = Ph.Copy,
                )
            }
        }
    } else if (c.codigos.isNotEmpty()) {
        Texto("${FormatoEquipo.entero(c.codigos.size)} códigos únicos de preventa. Se reparten desde la web.", tam = 14.sp, color = piel.tintaSuave)
    }
    MensajesDeAccion(accion)
    when {
        c.sePuedePausar -> BotonBT("Pausar cupón", onPausar, icono = Ph.Clock, habilitado = !accion.trabajando, cargando = accion.trabajando)
        c.sePuedeActivar -> BotonBT(
            if (c.estado == EstadoCupon.BORRADOR) "Activar cupón" else "Reanudar cupón",
            onActivar, habilitado = !accion.trabajando, cargando = accion.trabajando,
        )
    }
    if (c.estado != EstadoCupon.TERMINADO) {
        BotonBT("Terminar cupón", { confirmando = true }, estilo = EstiloBoton.Texto, peligro = true, habilitado = !accion.trabajando)
    }
    BotonBT("Volver a los cupones", onVolver, estilo = EstiloBoton.Texto)
    if (confirmando) {
        ConfirmacionBT(
            titulo = "¿Terminar «${c.nombre}»?",
            mensaje = "Deja de funcionar ya. Lo que ya se compró con él no cambia. Un cupón terminado no se puede volver a activar.",
            textoAccion = "Sí, terminar el cupón",
            peligro = true,
            onConfirmar = { confirmando = false; onTerminar() },
            onCancelar = { confirmando = false },
        )
    }
}

@Composable
private fun FormularioDeCupon(
    puedeCrear: Boolean,
    accion: AccionEnHoja,
    onCancelar: () -> Unit,
    onCrear: (FormaDeCupon) -> Unit,
) {
    val piel = LocalPiel.current
    var nombre by remember { mutableStateOf("") }
    var porcentaje by remember { mutableStateOf(true) }
    var valor by remember { mutableStateOf("") }
    var usos by remember { mutableStateOf("50") }
    var porPersona by remember { mutableStateOf("2") }
    var dias by remember { mutableIntStateOf(7) }
    var intentado by remember { mutableStateOf(false) }
    val forma = FormaDeCupon(nombre, porcentaje, valor, usos, porPersona, dias)
    val errores = validarCupon(forma)

    Cifra("Cupón nuevo", 24.sp, piel.tinta, peso = FontWeight.SemiBold)
    if (!puedeCrear) AvisoAmbar("Tu cuenta no tiene una organización: no se pueden crear cupones desde la app.")
    CampoBT(nombre, { nombre = it }, "Nombre", error = errores["nombre"].takeIf { intentado }, relleno = false)
    FilaDeChips(envolver = true) {
        ChipFiltro("Porcentaje", activo = porcentaje, onClick = { porcentaje = true })
        ChipFiltro("Monto fijo", activo = !porcentaje, onClick = { porcentaje = false })
    }
    CampoBT(
        valor, { valor = it },
        if (porcentaje) "Descuento (%)" else "Descuento (pesos por boleto)",
        error = errores["valor"].takeIf { intentado },
        teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        relleno = false,
    )
    CampoBT(
        usos, { usos = it }, "Cuántas veces se puede usar",
        error = errores["usos"].takeIf { intentado },
        teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
        relleno = false,
    )
    CampoBT(
        porPersona, { porPersona = it }, "Boletos por persona",
        error = errores["porPersona"].takeIf { intentado },
        teclado = KeyboardOptions(keyboardType = KeyboardType.Number),
        relleno = false,
    )
    Texto("Dura", tam = 14.sp, color = piel.tintaSuave)
    FilaDeChips(envolver = true) {
        listOf(7, 15, 30).forEach { d -> ChipFiltro("$d días", activo = dias == d, onClick = { dias = d }) }
    }
    MensajesDeAccion(accion)
    BotonBT(
        "Crear cupón",
        {
            intentado = true
            if (errores.isEmpty()) onCrear(forma)
        },
        habilitado = puedeCrear && !accion.trabajando,
        cargando = accion.trabajando,
    )
    BotonBT("Cancelar", onCancelar, estilo = EstiloBoton.Texto)
}
