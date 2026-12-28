package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material3.Icon
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.CargaPersonal
import mx.boletera.mobile.data.Impresora
import mx.boletera.mobile.data.leerDireccionDeImpresora
import mx.boletera.mobile.data.puedeAdministrarImpresoras
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.Ph

/** Los boletos de una venta en papel, en la impresora del mismo Wi-Fi. */
@Composable
internal fun HojaImprimir(estado: ImpresionEstado, rol: String?, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    var administrar by rememberSaveable { mutableStateOf(false) }
    if (administrar) {
        HojaImpresoras(estado, onCerrar = { administrar = false; estado.olvidarError() })
        return
    }
    val boletos = estado.orden?.boletos ?: 0
    val cuantos = if (boletos == 1) "1 boleto" else "$boletos boletos"
    val hayImpresora = estado.elegida != null
    HojaInferior(
        onCerrar = onCerrar,
        pie = {
            if (hayImpresora) {
                BotonGrande(
                    when {
                        estado.imprimiendo -> "Imprimiendo…"
                        estado.paso is PasoDeImpresion.NoSalio -> "Reintentar"
                        estado.veces > 0 -> "Reimprimir $cuantos"
                        else -> "Imprimir $cuantos"
                    },
                    onClick = estado::imprimir,
                    cargando = estado.imprimiendo,
                    icono = Ph.Ticket,
                    alto = AlturaBotonPrincipal,
                )
                Spacer(Modifier.height(8.dp))
            }
            BotonContorno("Cerrar", onCerrar)
        },
    ) {
        Texto("Imprimir boletos", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        when (val lista = estado.impresoras) {
            CargaPersonal.Cargando -> EstadoCargando(texto = "Buscando tus impresoras…")
            is CargaPersonal.Falla ->
                if (estado.faltaEnServidor) Texto(lista.error.mensaje, color = piel.tintaSuave)
                else EstadoError(lista.error.mensaje, lista.error.sinSenal, estado::cargar)
            is CargaPersonal.Listo -> {
                if (!hayImpresora) {
                    Texto(
                        if (puedeAdministrarImpresoras(rol)) "Todavía no hay impresoras. Agrega la primera."
                        else "Todavía no hay impresoras. Pídele a tu supervisor que agregue una.",
                        color = piel.tintaSuave,
                    )
                } else {
                    estado.disponibles.forEach { i ->
                        FilaElegible(i.nombre, i.ubicacion ?: i.direccion, i.id == estado.elegida?.id) { estado.elegir(i.id) }
                    }
                    if (estado.veces > 0 && estado.paso == PasoDeImpresion.Nada) {
                        Spacer(Modifier.height(8.dp))
                        Texto("Ya se imprimió. El papel nuevo dirá «Reimpresión».", color = piel.tintaSuave)
                    }
                }
                AvisoDeImpresion(estado.paso)
                if (puedeAdministrarImpresoras(rol)) {
                    Spacer(Modifier.height(16.dp))
                    BotonContorno(
                        if (hayImpresora) "Administrar impresoras" else "Agregar impresora",
                        onClick = { estado.olvidarError(); administrar = true },
                        habilitado = !estado.imprimiendo,
                    )
                }
            }
        }
    }
}

/** Alta, prueba y baja de las impresoras de la organización. */
@Composable
internal fun HojaImpresoras(estado: ImpresionEstado, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    // "" = una nueva; null = la lista.
    var editando by rememberSaveable { mutableStateOf<String?>(null) }
    val lista = (estado.impresoras as? CargaPersonal.Listo)?.datos.orEmpty()
    editando?.let { id ->
        val actual = lista.firstOrNull { it.id == id }
        if (id.isEmpty() || actual != null) {
            FormularioDeImpresora(estado, actual) { editando = null; estado.olvidarError() }
            return
        }
    }
    HojaInferior(
        onCerrar = onCerrar,
        pie = {
            if (!estado.faltaEnServidor) {
                BotonGrande("Agregar impresora", onClick = { editando = "" }, icono = Ph.Plus, alto = AlturaBotonPrincipal)
                Spacer(Modifier.height(8.dp))
            }
            BotonContorno("Cerrar", onCerrar)
        },
    ) {
        Texto("Impresoras", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        when (val carga = estado.impresoras) {
            CargaPersonal.Cargando -> EstadoCargando(texto = "Buscando tus impresoras…")
            is CargaPersonal.Falla ->
                if (estado.faltaEnServidor) Texto(carga.error.mensaje, color = piel.tintaSuave)
                else EstadoError(carga.error.mensaje, carga.error.sinSenal, estado::cargar)
            is CargaPersonal.Listo -> {
                if (lista.isEmpty()) {
                    Texto("Conecta la impresora al mismo Wi-Fi que los teléfonos y agrégala con su dirección.", color = piel.tintaSuave)
                }
                lista.forEach { i ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .heightIn(min = AlturaBoton)
                            .clickable(role = Role.Button, onClickLabel = "Abrir ${i.nombre}") { editando = i.id }
                            .padding(vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Texto(i.nombre, peso = FontWeight.SemiBold, maxLineas = 1)
                            Texto(
                                if (i.predeterminada) "${i.direccion} · Predeterminada" else i.direccion,
                                color = piel.tintaSuave,
                                maxLineas = 2,
                            )
                            i.ultimoError?.let { Texto(it, color = piel.aviso, maxLineas = 3) }
                        }
                        Icon(Icons.Outlined.ChevronRight, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(28.dp))
                    }
                    Linea()
                }
            }
        }
    }
}

@Composable
private fun FormularioDeImpresora(estado: ImpresionEstado, actual: Impresora?, onCerrar: () -> Unit) {
    val piel = LocalPiel.current
    var nombre by rememberSaveable { mutableStateOf(actual?.nombre.orEmpty()) }
    var direccion by rememberSaveable { mutableStateOf(actual?.direccion.orEmpty()) }
    var perfil by rememberSaveable { mutableStateOf(actual?.perfil.orEmpty()) }
    var confirmarBaja by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(Unit) { estado.cargarTipos() }
    // El primero del catálogo es el más común (ESC/POS de 80 mm).
    LaunchedEffect(estado.tipos) { if (perfil.isEmpty()) perfil = estado.tipos.firstOrNull()?.clave.orEmpty() }
    val destino = leerDireccionDeImpresora(direccion)
    val sinCambios = actual != null && nombre.trim() == actual.nombre && perfil == actual.perfil &&
        destino == (actual.host to actual.puerto)
    HojaInferior(
        onCerrar = onCerrar,
        pie = {
            PieDeAccion(
                textoPrincipal = "Guardar",
                onPrincipal = { destino?.let { (host, puerto) -> estado.guardar(actual?.id, nombre, host, puerto, perfil, onCerrar) } },
                onCancelar = onCerrar,
                habilitado = nombre.isNotBlank() && destino != null && perfil.isNotEmpty() && !sinCambios,
                cargando = estado.guardando,
                error = estado.errorAlGuardar,
            )
        },
    ) {
        Texto(
            if (actual == null) "Agregar impresora" else "Impresora",
            tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp),
        )
        CampoDeHoja(nombre, { nombre = it.take(60) }, "Nombre", KeyboardType.Text, capitalizar = KeyboardCapitalization.Sentences)
        Spacer(Modifier.height(10.dp))
        CampoDeHoja(
            direccion, { direccion = it.trim().take(120) }, "Dirección IP", KeyboardType.Uri,
            error = if (direccion.isNotEmpty() && destino == null) "Escríbela así: 192.168.1.50" else null,
        )
        Texto("Sale en la hoja de prueba que imprime la propia impresora.", color = piel.tintaSuave, modifier = Modifier.padding(top = 6.dp))
        Spacer(Modifier.height(16.dp))
        Texto("Tipo", peso = FontWeight.SemiBold)
        estado.tipos.forEach { t -> FilaElegible(t.nombre, null, t.clave == perfil) { perfil = t.clave } }
        if (actual != null) {
            Spacer(Modifier.height(16.dp))
            // Prueba lo guardado, no lo que se está escribiendo.
            BotonContorno(
                if (estado.imprimiendo) "Imprimiendo…" else "Imprimir una prueba",
                onClick = { estado.probar(actual) },
                habilitado = sinCambios && !estado.imprimiendo,
                icono = Ph.FileText,
            )
            AvisoDeImpresion(estado.paso)
            if (!actual.predeterminada) {
                Spacer(Modifier.height(8.dp))
                BotonContorno("Hacer predeterminada", onClick = { estado.hacerPredeterminada(actual.id) }, habilitado = !estado.guardando)
            }
            Spacer(Modifier.height(8.dp))
            BotonContorno(
                if (confirmarBaja) "Sí, quitar ${actual.nombre}" else "Quitar impresora",
                onClick = { if (confirmarBaja) estado.quitar(actual.id, onCerrar) else confirmarBaja = true },
                habilitado = !estado.guardando && !estado.imprimiendo,
                color = piel.peligro,
            )
        }
    }
}

@Composable
private fun FilaElegible(titulo: String, detalle: String?, elegida: Boolean, onElegir: () -> Unit) {
    val piel = LocalPiel.current
    Row(
        Modifier
            .fillMaxWidth()
            .heightIn(min = 56.dp)
            .selectable(selected = elegida, role = Role.RadioButton, onClick = onElegir)
            .padding(vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RadioButton(
            selected = elegida,
            onClick = null,
            colors = RadioButtonDefaults.colors(selectedColor = piel.acento, unselectedColor = piel.tintaSuave),
        )
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Texto(titulo, peso = FontWeight.SemiBold, maxLineas = 4)
            detalle?.let { Texto(it, color = piel.tintaSuave, maxLineas = 2) }
        }
    }
}

@Composable
private fun AvisoDeImpresion(paso: PasoDeImpresion) {
    val piel = LocalPiel.current
    val (texto, color) = when (paso) {
        PasoDeImpresion.Nada, PasoDeImpresion.Imprimiendo -> return
        is PasoDeImpresion.Salio -> (paso.aviso ?: "Listo. Ya salió de la impresora.") to (if (paso.aviso == null) piel.exito else piel.aviso)
        is PasoDeImpresion.NoSalio -> paso.mensaje to piel.peligro
        is PasoDeImpresion.Duda -> paso.mensaje to piel.aviso
    }
    Spacer(Modifier.height(12.dp))
    Aviso(texto, color)
}

@Composable
private fun Aviso(texto: String, color: Color) {
    Texto(
        texto,
        peso = FontWeight.SemiBold,
        modifier = Modifier
            .fillMaxWidth()
            .background(color.copy(alpha = 0.14f), RoundedCornerShape(16.dp))
            .padding(16.dp)
            .semantics { liveRegion = LiveRegionMode.Polite },
    )
}
