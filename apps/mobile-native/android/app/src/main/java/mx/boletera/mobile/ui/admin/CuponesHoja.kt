package mx.boletera.mobile.ui.admin

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import mx.boletera.mobile.data.FormaDeEdicionDeCupon
import mx.boletera.mobile.data.VigenciaDeCupon
import mx.boletera.mobile.data.formaDeEdicionDeCupon
import mx.boletera.mobile.data.validarEdicionDeCupon
import mx.boletera.mobile.data.vigenciaDeCupon
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.etiquetaTipoDeCupon
import mx.boletera.mobile.data.validarCupon
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.eventos.CampoDeFecha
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
    data class Editar(val id: String) : VistaDeCupones
}

/**
 * Los cupones de un evento (M2, M-ADMIN-3): ver cuáles hay y cuánto se han usado, crear uno nuevo, cambiarlo (nombre, descuento, cupo y fechas),
 * pausarlo o reanudarlo, terminarlo y borrarlo si nadie lo ha usado. Un cupón nuevo nace publicado: quien lo crea quiere que funcione.
 * Desde el API 4052255e el código solo vale con el cupón activo y dentro de sus fechas, y «terminar» lo apaga de verdad.
 * Una sola cosa por vista dentro de la hoja.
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

    // Con el formulario de crear o editar a la vista, cerrar la hoja pregunta antes de tirar lo escrito.
    val enFormulario = vista is VistaDeCupones.Crear || vista is VistaDeCupones.Editar
    HojaDeGestion("Cupones", eventoTitulo, onCerrar, conCambios = enFormulario) {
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
                            alSinSesion = alSinSesion,
                            accion = accion,
                            onVolver = { accion.limpiar(); vista = VistaDeCupones.Lista },
                            onEditar = { accion.limpiar(); vista = VistaDeCupones.Editar(c.id) },
                            onBorrar = {
                                alcance.launch {
                                    if (accion.correr("Cupón borrado.") { ops.borrarCupon(c.id) }) {
                                        carga.cargar()
                                        vista = VistaDeCupones.Lista
                                    }
                                }
                            },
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
                is VistaDeCupones.Editar -> {
                    val c = lista.firstOrNull { it.id == v.id }
                    if (c == null || !c.sePuedeEditar) {
                        ListaDeCupones(lista, onAbrir = { vista = VistaDeCupones.Uno(it) }, onCrear = { vista = VistaDeCupones.Crear })
                    } else {
                        FormularioDeEdicionDeCupon(
                            c = c,
                            accion = accion,
                            onCancelar = { accion.limpiar(); vista = VistaDeCupones.Uno(c.id) },
                            onGuardar = { forma ->
                                alcance.launch {
                                    if (accion.correr("Cupón guardado.") { ops.editarCupon(c, forma) }) {
                                        carga.cargar()
                                        vista = VistaDeCupones.Uno(c.id)
                                    }
                                }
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
                    BarraAvance(c.avance, mx.boletera.mobile.ui.v4.v4Acento("cupones", mx.boletera.mobile.ui.v4.LocalV4.current.oscuro))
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
    onEditar: () -> Unit,
    onBorrar: () -> Unit,
    onPausar: () -> Unit,
    onActivar: () -> Unit,
    onTerminar: () -> Unit,
    alSinSesion: () -> Unit,
) {
    val piel = LocalPiel.current
    val portapapeles = LocalClipboardManager.current
    var copiado by remember(c.id) { mutableStateOf(false) }
    var confirmando by remember(c.id) { mutableStateOf(false) }
    var borrando by remember(c.id) { mutableStateOf(false) }
    val vigencia = remember(c.id, c.empieza, c.termina) { vigenciaDeCupon(c, System.currentTimeMillis()) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
        Cifra(c.nombre, 24.sp, piel.tinta, Modifier.weight(1f), maxLineas = 2, peso = FontWeight.SemiBold)
        Etiquetita(c.estado.etiqueta, colorDeEstadoCupon(c.estado))
    }
    if (c.estado == EstadoCupon.ACTIVO && (vigencia == VigenciaDeCupon.PENDIENTE || vigencia == VigenciaDeCupon.VENCIDO)) {
        AvisoAmbar("Está activo pero ${vigencia.etiqueta.lowercase()}: el código solo funciona dentro de sus fechas.")
    }
    Carta {
        FilaDato("Descuento", c.descuento, fuerte = true)
        FilaDato("Tipo", etiquetaTipoDeCupon(c.tipo))
        FilaDato("Usados", "${FormatoEquipo.entero(c.usados)} de ${FormatoEquipo.entero(c.usosMaximos)}")
        FilaDato("Máximo por persona", FormatoEquipo.boletos(c.porPersona))
        c.empieza?.let { FilaDato("Desde", FormatoEquipo.fechaEvento24(it)) }
        c.termina?.let { FilaDato("Hasta", FormatoEquipo.fechaEvento24(it)) }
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
        Carta {
            Texto(if (c.codigos.size == 1) "1 código de preventa" else "${FormatoEquipo.entero(c.codigos.size)} códigos de preventa", peso = FontWeight.SemiBold)
            Texto("Cada uno sirve para una persona.", tam = 14.sp, color = piel.tintaSuave)
            BotonDeArchivo(
                texto = "Compartir los códigos",
                nombre = { "codigos-de-preventa-${FormatoEquipo.fechaIsoDelDiaMx(it)}.csv" },
                csv = { c.csvDeCodigos },
                alSinSesion = alSinSesion,
                modifier = Modifier.padding(top = Esp.S),
            )
        }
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
    if (c.sePuedeEditar) BotonBT("Editar cupón", onEditar, estilo = EstiloBoton.Secundario, icono = Ph.SlidersHorizontal, habilitado = !accion.trabajando)
    if (c.sePuedeBorrar) {
        BotonBT("Borrar cupón", { borrando = true }, estilo = EstiloBoton.Texto, peligro = true, habilitado = !accion.trabajando)
    } else {
        Texto("Ya se usó, así que no se puede borrar: termínalo y queda el registro de sus ventas.", tam = 14.sp, color = piel.tintaSuave)
    }
    BotonBT("Volver a los cupones", onVolver, estilo = EstiloBoton.Texto)
    if (borrando) {
        ConfirmacionBT(
            titulo = "¿Borrar «${c.nombre}»?",
            mensaje = "Se borra para siempre, con su código, y no se puede deshacer. Si alguien ya lo usó, el sistema no lo deja: ahí hay que terminarlo.",
            textoAccion = "Sí, borrar el cupón",
            peligro = true,
            onConfirmar = { borrando = false; onBorrar() },
            onCancelar = { borrando = false },
        )
    }
    if (confirmando) {
        ConfirmacionBT(
            titulo = "¿Terminar «${c.nombre}»?",
            mensaje = "Su código deja de valer ya, aunque alguien lo tenga guardado. Lo que ya se compró con él no cambia. Un cupón terminado no se puede volver a activar.",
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

/** Cambiar un cupón que no ha terminado: nombre, descuento, cupo, boletos por persona y fechas. Solo se manda lo que cambió. */
@Composable
private fun FormularioDeEdicionDeCupon(
    c: Cupon,
    accion: AccionEnHoja,
    onCancelar: () -> Unit,
    onGuardar: (FormaDeEdicionDeCupon) -> Unit,
) {
    val piel = LocalPiel.current
    val inicial = remember(c.id) { formaDeEdicionDeCupon(c) }
    var nombre by remember(c.id) { mutableStateOf(inicial.nombre) }
    var porcentaje by remember(c.id) { mutableStateOf(inicial.porcentaje) }
    var valor by remember(c.id) { mutableStateOf(inicial.valor) }
    var usos by remember(c.id) { mutableStateOf(inicial.usos) }
    var porPersona by remember(c.id) { mutableStateOf(inicial.porPersona) }
    var empieza by remember(c.id) { mutableStateOf(inicial.empieza) }
    var termina by remember(c.id) { mutableStateOf(inicial.termina) }
    var intentado by remember(c.id) { mutableStateOf(false) }
    val forma = FormaDeEdicionDeCupon(nombre, porcentaje, valor, usos, porPersona, empieza, termina)
    val errores = validarEdicionDeCupon(forma, c)

    Cifra("Editar cupón", 24.sp, piel.tinta, peso = FontWeight.SemiBold)
    if (c.usados > 0) {
        AvisoAmbar("Ya se usó ${FormatoEquipo.entero(c.usados)} ${if (c.usados == 1) "vez" else "veces"}. Lo que ya se compró no cambia; los cambios valen desde ahora.")
    }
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
    CampoDeFecha("Empieza", empieza, { empieza = it }, error = errores["empieza"].takeIf { intentado })
    CampoDeFecha("Termina", termina, { termina = it }, error = errores["termina"].takeIf { intentado }, ayuda = "Hora de Ciudad de México.")
    MensajesDeAccion(accion)
    BotonBT(
        "Guardar cambios",
        {
            intentado = true
            if (errores.isEmpty()) onGuardar(forma)
        },
        habilitado = !accion.trabajando,
        cargando = accion.trabajando,
    )
    BotonBT("Cancelar", onCancelar, estilo = EstiloBoton.Texto)
}
