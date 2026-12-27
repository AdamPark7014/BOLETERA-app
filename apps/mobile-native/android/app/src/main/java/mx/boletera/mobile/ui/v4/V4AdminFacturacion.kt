package mx.boletera.mobile.ui.v4

import androidx.compose.foundation.rememberScrollState
import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.ApiException
import mx.boletera.mobile.data.Comprobante
import mx.boletera.mobile.data.DatosFiscalesEscritos
import mx.boletera.mobile.data.Dinero
import mx.boletera.mobile.data.EstadoDeComprobante
import mx.boletera.mobile.data.FacturacionApi
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.OrdenAdmin
import mx.boletera.mobile.data.PUBLICO_EN_GENERAL
import mx.boletera.mobile.data.PerfilFiscal
import mx.boletera.mobile.data.ReceptorEscrito
import mx.boletera.mobile.data.USOS_DE_FACTURA
import mx.boletera.mobile.data.avisoDeTimbrado
import mx.boletera.mobile.data.clasificarError
import mx.boletera.mobile.data.cuentaDeComprobantes
import mx.boletera.mobile.data.datosParaEditar
import mx.boletera.mobile.data.estadoDe
import mx.boletera.mobile.data.faltasDeDatosFiscales
import mx.boletera.mobile.data.faltasDeReceptor
import mx.boletera.mobile.data.nombreDeRegimen
import mx.boletera.mobile.data.ordenesFacturadas
import mx.boletera.mobile.data.soloRfc
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.ConfirmacionBT
import mx.boletera.mobile.ui.comun.barrasYTeclado

/*
 * «Facturación»: los datos fiscales de la organización, sus comprobantes y facturar una orden pagada. Las reglas viven en
 * `data/Facturacion.kt`.
 */

private data class FacturacionLeida(val perfil: PerfilFiscal?, val comprobantes: List<Comprobante>)

@Composable
internal fun V4FacturacionPantalla(
    api: FacturacionApi,
    organizacionId: String?,
    alSinSesion: () -> Unit,
    onCerrar: () -> Unit,
    /** Finanzas consulta: sin editar los datos ni timbrar. */
    soloLectura: Boolean = false,
) {
    val alcance = rememberCoroutineScope()
    val org = organizacionId.orEmpty()
    val carga = rememberCarga("facturacion-$org", 0L, alSinSesion) {
        if (org.isEmpty()) throw ApiException(400, "Tu cuenta no tiene una organización asignada.")
        coroutineScope {
            val perfil = async { api.perfil(org) }
            val comprobantes = async { api.comprobantes(org) }
            FacturacionLeida(perfil.await(), comprobantes.await())
        }
    }
    var abierto by remember { mutableStateOf<Comprobante?>(null) }
    var editaDatos by rememberSaveable { mutableStateOf(false) }
    var factura by rememberSaveable { mutableStateOf(false) }
    var aviso by remember { mutableStateOf<String?>(null) }
    // Sube con cada guardado: el formulario de la tableta arranca limpio aunque solo haya cambiado la clave (que no se lee).
    var version by remember { mutableIntStateOf(0) }
    BackHandler(onBack = onCerrar)

    val hecho: (String) -> Unit = { texto ->
        aviso = texto
        editaDatos = false
        factura = false
        version += 1
        alcance.launch { carga.cargar() }
    }
    val dato = (carga.estado as? EstadoCarga.Listo)?.dato

    V4Tema(columna = false) {
        val c = LocalV4.current
        BoxWithConstraints(Modifier.fillMaxSize().background(c.bg).pointerInput(Unit) {}.barrasYTeclado()) {
            val dosColumnas = maxWidth >= 840.dp && LocalDensity.current.fontScale < 1.6f
            val rueda = rememberScrollState()
            val puedeFacturar = dato?.perfil != null && !soloLectura
            Column(Modifier.fillMaxSize()) {
                V4BarraAdmin("Facturación", Modifier.widthIn(max = if (dosColumnas) 1080.dp + V4Dim.Pad * 2 else 704.dp + V4Dim.Pad * 2).align(Alignment.CenterHorizontally), onAtras = onCerrar, aire = 8.dp) {
                    if (dosColumnas && puedeFacturar) V4Boton("Facturar una orden", { aviso = null; factura = true }, icono = V4Gl.Plus, anchoCompleto = false, alto = 48.dp)
                }
                PullTodo(
                    refrescando = carga.refrescando,
                    alJalar = { alcance.launch { carga.cargar(conIndicador = true) } },
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                ) {
                    Column(
                        Modifier.fillMaxSize().v4Desplazable(rueda).padding(horizontal = V4Dim.Pad).padding(top = 8.dp, bottom = 32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        val ancho = Modifier.widthIn(max = if (dosColumnas) 1080.dp else 704.dp).fillMaxWidth()
                        aviso?.let {
                            Text(
                                it, color = c.ok, style = V4Letra.Label,
                                modifier = ancho.clip(RoundedCornerShape(V4Dim.RSm)).background(c.okBg)
                                    .padding(horizontal = 14.dp, vertical = 12.dp).semantics { liveRegion = LiveRegionMode.Polite },
                            )
                        }
                        when (val e = carga.estado) {
                            EstadoCarga.Cargando -> {
                                V4Esqueleto(ancho.height(96.dp), V4Dim.RLg)
                                V4Esqueleto(ancho.height(240.dp), V4Dim.RLg)
                            }
                            is EstadoCarga.Fallo -> V4ErrorAdmin(e.error, onReintentar = { alcance.launch { carga.cargar() } })
                            is EstadoCarga.Listo -> {
                                e.aviso?.let { V4AvisoDeActualizacion(it, e.actualizadoMs) }
                                val lista: @Composable (Modifier) -> Unit = { m -> Comprobantes(e.dato.comprobantes, m) { abierto = it } }
                                when {
                                    e.dato.perfil == null && e.dato.comprobantes.isEmpty() && (!dosColumnas || soloLectura) -> V4Estado(
                                        glifo = V4Gl.Receipt, titulo = "Faltan tus datos fiscales", detalle = if (soloLectura) "Los captura un administrador." else "Con ellos se emiten las facturas de tus boletos.",
                                        modifier = ancho, boton = if (soloLectura) null else "Agregar datos fiscales", onBoton = { editaDatos = true }, modulo = "ordenes",
                                    )
                                    dosColumnas -> Row(ancho, horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                                        lista(Modifier.weight(1.15f).v4SeQueda(rueda))
                                        if (!soloLectura) DatosEnTarjeta(api, org, e.dato.perfil, version, alSinSesion, hecho, Modifier.weight(1f))
                                        else if (e.dato.perfil != null) Emisor(e.dato.perfil, Modifier.weight(1f))
                                    }
                                    else -> {
                                        Emisor(e.dato.perfil, ancho)
                                        if (!soloLectura) V4Boton(
                                            if (e.dato.perfil == null) "Agregar datos fiscales" else "Editar datos fiscales", { aviso = null; editaDatos = true },
                                            ancho, estilo = V4EstiloBoton.Secundario, icono = V4Gl.Pencil,
                                        )
                                        lista(ancho.padding(top = 12.dp))
                                    }
                                }
                            }
                        }
                    }
                }
                if (!dosColumnas && puedeFacturar) {
                    Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
                    Box(Modifier.fillMaxWidth().padding(horizontal = V4Dim.Pad, vertical = 12.dp), contentAlignment = Alignment.Center) {
                        V4Boton("Facturar una orden", { aviso = null; factura = true }, Modifier.widthIn(max = 704.dp), icono = V4Gl.Plus)
                    }
                }
            }
        }
    }

    abierto?.let { HojaDeComprobante(it) { abierto = null } }
    if (editaDatos && dato != null) HojaDeDatosFiscales(api, org, dato.perfil, alSinSesion, hecho) { editaDatos = false }
    if (factura && dato?.perfil != null) HojaDeFacturar(api, org, dato.comprobantes, alSinSesion, hecho) { factura = false }
}

// ───────────────────────── Datos fiscales ─────────────────────────

/** Quién factura, de un vistazo, y si sus facturas ya valen o siguen en pruebas. */
@Composable
private fun Emisor(perfil: PerfilFiscal?, modifier: Modifier) {
    if (perfil == null) return
    val c = LocalV4.current
    V4Tarjeta(modifier, relleno = PaddingValues(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            V4IconoModulo("seguridad", tam = 40.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(perfil.razonSocial, color = c.tx, style = V4Letra.Strong)
                Text("${perfil.rfc} · ${perfil.codigoPostal}", color = c.tx2, style = V4Letra.Mono)
            }
            V4Insignia(if (perfil.real) "Real" else "Pruebas", if (perfil.real) V4Tono.Ok else V4Tono.Atencion)
        }
    }
}

/** El formulario de datos fiscales: el mismo en la hoja del teléfono y en la tarjeta de la tableta. */
private class FormaFiscal(val perfil: PerfilFiscal?) {
    var escrito by mutableStateOf(datosParaEditar(perfil))
    var intento by mutableStateOf(false)
    val conCambios: Boolean get() = escrito != datosParaEditar(perfil)
    val faltas: Map<String, String> get() = if (intento) faltasDeDatosFiscales(escrito) else emptyMap()
}

@Composable
private fun CamposFiscales(f: FormaFiscal, accion: AccionEnHoja) {
    val e = f.escrito
    val faltas = f.faltas
    val cambiar: (DatosFiscalesEscritos) -> Unit = { accion.limpiar(); f.escrito = it }
    val numeros = KeyboardOptions(keyboardType = KeyboardType.Number)
    val clave = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii)
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        V4Campo(
            e.razonSocial, { cambiar(e.copy(razonSocial = it.take(200))) }, "Razón social", error = faltas["razonSocial"],
            teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        EnPar(
            { m -> V4Campo(e.rfc, { cambiar(e.copy(rfc = soloRfc(it))) }, "RFC", m, error = faltas["rfc"], teclado = clave) },
            { m -> V4Campo(e.codigoPostal, { cambiar(e.copy(codigoPostal = it.filter(Char::isDigit).take(5))) }, "CP fiscal", m, error = faltas["codigoPostal"], teclado = numeros) },
        )
        EnPar(
            { m ->
                V4Campo(
                    e.regimen, { cambiar(e.copy(regimen = it.filter(Char::isDigit).take(3))) }, "Régimen", m, error = faltas["regimen"],
                    ayuda = nombreDeRegimen(e.regimen), teclado = numeros,
                )
            },
            { m -> V4Campo(e.serie, { cambiar(e.copy(serie = it.uppercase().filter(Char::isLetterOrDigit).take(10))) }, "Serie", m, teclado = clave) },
        )
        V4Campo(e.proveedor, { cambiar(e.copy(proveedor = it.take(60))) }, "Proveedor de facturación", marcador = "Quién timbra tus facturas")
        V4Campo(
            e.claveNueva, { cambiar(e.copy(claveNueva = it.trim().take(300))) }, "Clave del proveedor",
            marcador = if (f.perfil?.conClave == true) "Guardada: escribe otra para cambiarla" else "Sin clave",
            teclado = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false), transformacion = PasswordVisualTransformation(),
        )
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Modo", color = LocalV4.current.tx2, style = V4Letra.LabelStrong)
            V4Segmentado(listOf("Pruebas", "Real"), if (e.real) 1 else 0, { cambiar(e.copy(real = it == 1)) }, Modifier.fillMaxWidth())
        }
        accion.error?.let { Text(it, color = LocalV4.current.bad, style = V4Letra.Label, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
    }
}

/** Dos campos cortos en un renglón; con letra grande, uno debajo del otro. */
@Composable
private fun EnPar(uno: @Composable (Modifier) -> Unit, dos: @Composable (Modifier) -> Unit) {
    if (LocalDensity.current.fontScale >= 1.6f) {
        uno(Modifier.fillMaxWidth())
        dos(Modifier.fillMaxWidth())
    } else {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            uno(Modifier.weight(1.3f))
            dos(Modifier.weight(1f))
        }
    }
}

@Composable
private fun GuardarFiscales(api: FacturacionApi, org: String, f: FormaFiscal, accion: AccionEnHoja, alTerminar: (String) -> Unit) {
    val alcance = rememberCoroutineScope()
    V4Boton(
        "Guardar cambios",
        {
            f.intento = true
            if (faltasDeDatosFiscales(f.escrito).isEmpty()) alcance.launch {
                if (accion.correr { api.guardar(org, f.escrito) }) alTerminar("Datos fiscales guardados.")
            }
        },
        habilitado = f.conCambios, cargando = accion.trabajando,
    )
}

@Composable
private fun DatosEnTarjeta(
    api: FacturacionApi,
    org: String,
    perfil: PerfilFiscal?,
    version: Int,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    modifier: Modifier,
) {
    val accion = rememberAccionEnHoja(alSinSesion, "fiscales-tarjeta")
    val f = remember(perfil, version) { FormaFiscal(perfil) }
    V4Tarjeta(modifier, relleno = PaddingValues(20.dp)) {
        Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
            V4SeccionConCuenta("Datos fiscales", null)
            CamposFiscales(f, accion)
            GuardarFiscales(api, org, f, accion, alTerminar)
        }
    }
}

@Composable
private fun HojaDeDatosFiscales(
    api: FacturacionApi,
    org: String,
    perfil: PerfilFiscal?,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val accion = rememberAccionEnHoja(alSinSesion, "fiscales")
    val f = remember { FormaFiscal(perfil) }
    HojaDeGestion(
        titulo = "Datos fiscales",
        subtitulo = null,
        onCerrar = onCerrar,
        conCambios = f.conCambios,
        fija = { V4Piel { GuardarFiscales(api, org, f, accion, alTerminar) } },
    ) {
        V4Piel { CamposFiscales(f, accion) }
    }
}

// ───────────────────────── Comprobantes ─────────────────────────

private fun tonoDe(e: EstadoDeComprobante): V4Tono = when (e) {
    EstadoDeComprobante.TIMBRADA -> V4Tono.Ok
    EstadoDeComprobante.PRUEBA -> V4Tono.Atencion
    EstadoDeComprobante.ERROR -> V4Tono.Error
    EstadoDeComprobante.CANCELADA, EstadoDeComprobante.BORRADOR -> V4Tono.Neutro
}

/** «24 dic». */
private fun diaCorto(iso: String?): String? = FormatoEquipo.diaYMes(iso)?.let { (dia, mes) -> "$dia ${mes.lowercase()}" }

@Composable
private fun Comprobantes(lista: List<Comprobante>, modifier: Modifier, onAbrir: (Comprobante) -> Unit) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(V4Dim.TituloAContenido)) {
        V4SeccionConCuenta("Comprobantes", cuentaDeComprobantes(lista.size))
        V4Tarjeta(Modifier.fillMaxWidth()) {
            if (lista.isEmpty()) {
                V4Estado(glifo = V4Gl.Receipt, titulo = "Sin facturas todavía", detalle = "Aquí aparecen las que emitas.", modulo = "ordenes")
            }
            lista.forEachIndexed { i, f ->
                FilaConImporte(
                    titulo = f.receptor.ifEmpty { f.rfc },
                    detalle = listOfNotNull(f.nombre, diaCorto(f.fecha), if (f.esEgreso) "Nota de crédito" else null).joinToString(" · "),
                    importe = f.total, estado = estadoDe(f).etiqueta, tono = tonoDe(estadoDe(f)), conLinea = i > 0, etiquetaDeToque = "Ver la factura",
                    onClick = { onAbrir(f) },
                )
            }
        }
    }
}

/** Quién a la izquierda, cuánto y su estado a la derecha. Con letra grande el importe baja: nada se corta. */
@Composable
private fun FilaConImporte(
    titulo: String,
    detalle: String,
    importe: Double,
    estado: String?,
    tono: V4Tono,
    conLinea: Boolean,
    etiquetaDeToque: String,
    onClick: (() -> Unit)?,
) {
    val c = LocalV4.current
    val apilada = LocalDensity.current.fontScale >= 1.6f
    val derecha: @Composable () -> Unit = {
        Text(Dinero.pesosAuto(importe), color = if (onClick == null) c.tx3 else c.tx, style = V4Letra.FigS, maxLines = 1)
        estado?.let { V4Insignia(it, tono) }
    }
    Column(Modifier.fillMaxWidth().then(if (onClick != null) Modifier.clickable(role = Role.Button, onClickLabel = etiquetaDeToque, onClick = onClick) else Modifier)) {
        if (conLinea) Box(Modifier.padding(horizontal = 16.dp).fillMaxWidth().height(1.dp).background(c.line))
        Row(
            Modifier.fillMaxWidth().heightIn(min = 72.dp).padding(horizontal = 16.dp, vertical = 12.dp).semantics(mergeDescendants = true) {},
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(titulo, color = if (onClick == null) c.tx3 else c.tx, style = V4Letra.Strong)
                Text(detalle, color = c.tx2, style = V4Letra.Mono)
                if (apilada) derecha()
            }
            if (!apilada) Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(6.dp)) { derecha() }
        }
    }
}

@Composable
private fun HojaDeComprobante(f: Comprobante, onCerrar: () -> Unit) {
    HojaDeGestion(titulo = "Factura ${f.nombre}", subtitulo = null, onCerrar = onCerrar) {
        V4Piel {
            val c = LocalV4.current
            Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                V4Insignia(if (estadoDe(f) == EstadoDeComprobante.PRUEBA) "Prueba, sin validez fiscal" else estadoDe(f).etiqueta, tonoDe(estadoDe(f)), lineas = 2)
                f.error?.let { Text(it, color = c.bad, style = V4Letra.Label) }
                V4Tarjeta(relleno = PaddingValues(20.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Dato("Receptor", f.receptor.ifEmpty { "Sin nombre" })
                        Dato("RFC", f.rfc)
                        Dato("Uso", USOS_DE_FACTURA.firstOrNull { it.first == f.uso }?.let { "${it.first} · ${it.second}" } ?: f.uso)
                        f.fecha?.let { Dato("Fecha", FormatoEquipo.fechaHora24(it)) }
                    }
                }
                V4Tarjeta(relleno = PaddingValues(20.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Dato("Subtotal", Dinero.pesosAuto(f.subtotal))
                        Dato("IVA", Dinero.pesosAuto(f.iva))
                        Box(Modifier.fillMaxWidth().height(1.dp).background(c.line))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Total", color = c.tx, style = V4Letra.Strong, modifier = Modifier.weight(1f))
                            Text(Dinero.pesosAuto(f.total), color = c.goldText, style = V4Letra.FigM, maxLines = 1)
                        }
                    }
                }
                f.folioFiscal?.let {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Folio fiscal", color = c.tx2, style = V4Letra.LabelStrong)
                        SelectionContainer { Text(it, color = c.tx, style = V4Letra.Mono) }
                    }
                }
            }
        }
    }
}

@Composable
private fun Dato(nombre: String, valor: String) {
    val c = LocalV4.current
    Row(Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(nombre, color = c.tx2, style = V4Letra.Label)
        Text(valor, color = c.tx, style = V4Letra.LabelStrong, textAlign = TextAlign.End, modifier = Modifier.weight(1f))
    }
}

// ───────────────────────── Facturar una orden ─────────────────────────

@Composable
private fun HojaDeFacturar(
    api: FacturacionApi,
    org: String,
    comprobantes: List<Comprobante>,
    alSinSesion: () -> Unit,
    alTerminar: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "facturar")
    var orden by remember { mutableStateOf<OrdenAdmin?>(null) }
    var r by remember { mutableStateOf(ReceptorEscrito()) }
    var intento by remember { mutableStateOf(false) }
    var pregunta by remember { mutableStateOf(false) }
    val faltas = if (intento) faltasDeReceptor(r) else emptyMap()
    val elegida = orden

    HojaDeGestion(
        titulo = "Facturar una orden",
        subtitulo = null,
        onCerrar = onCerrar,
        conCambios = r != ReceptorEscrito(),
        fija = if (elegida == null) null else ({
            V4Piel {
                V4Boton("Timbrar factura", { intento = true; if (faltasDeReceptor(r).isEmpty()) pregunta = true }, cargando = accion.trabajando)
            }
        }),
    ) {
        V4Piel {
            if (elegida == null) {
                ElegirOrden(api, org, ordenesFacturadas(comprobantes)) { orden = it }
            } else {
                val c = LocalV4.current
                Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    V4Tarjeta {
                        FilaConImporte(
                            quienCompro(elegida), "${elegida.folio}\n${elegida.evento}", elegida.total, null, V4Tono.Neutro, false, "Elegir otra orden",
                            onClick = { if (!accion.trabajando) { accion.limpiar(); orden = null } },
                        )
                    }
                    V4Boton("Público en general", { accion.limpiar(); r = PUBLICO_EN_GENERAL }, estilo = V4EstiloBoton.Secundario, habilitado = !accion.trabajando)
                    V4Campo(
                        r.rfc, { accion.limpiar(); r = r.copy(rfc = soloRfc(it)) }, "RFC", error = faltas["rfc"],
                        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Characters, keyboardType = KeyboardType.Ascii),
                    )
                    V4Campo(
                        r.nombre, { accion.limpiar(); r = r.copy(nombre = it.take(160)) }, "Nombre o razón social", error = faltas["nombre"],
                        teclado = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
                    )
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Uso de la factura", color = c.tx2, style = V4Letra.LabelStrong)
                        V4Tarjeta(radio = V4Dim.RMd) {
                            USOS_DE_FACTURA.forEachIndexed { i, (clave, nombre) ->
                                V4Fila(
                                    titulo = nombre, subtitulo = clave, conLinea = i > 0, onClick = { r = r.copy(uso = clave) },
                                    fin = { if (r.uso == clave) V4Icono(V4Gl.CheckCircleFill, c.ink, tam = 22.dp, descripcion = "Elegido") },
                                )
                            }
                        }
                    }
                    accion.error?.let { Text(it, color = c.bad, style = V4Letra.Label, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite }) }
                }
            }
        }
    }

    if (pregunta && elegida != null) {
        ConfirmacionBT(
            titulo = "¿Timbrar la factura?",
            mensaje = "${Dinero.pesosAuto(elegida.total)} a nombre de ${r.nombre.trim()} (${r.rfc}). Una factura timbrada no se puede deshacer aquí.",
            textoAccion = "Timbrar",
            onConfirmar = {
                pregunta = false
                alcance.launch {
                    var nueva: Comprobante? = null
                    if (accion.correr { nueva = api.timbrar(org, elegida.id, r) }) {
                        nueva?.let { alTerminar(avisoDeTimbrado(it, comprobantes.map { f -> f.id }.toSet())) }
                    }
                }
            },
            onCancelar = { pregunta = false },
        )
    }
}

private fun quienCompro(o: OrdenAdmin): String =
    o.comprador?.takeIf { it.isNotBlank() } ?: o.correo?.takeIf { it.isNotBlank() && !o.sinCorreoReal } ?: "Sin nombre"

/** Busca entre las órdenes pagadas; las que ya tienen factura se ven, pero no se pueden elegir. */
@Composable
private fun ElegirOrden(api: FacturacionApi, org: String, facturadas: Set<String>, onElegir: (OrdenAdmin) -> Unit) {
    val c = LocalV4.current
    var texto by rememberSaveable { mutableStateOf("") }
    var ordenes by remember { mutableStateOf<List<OrdenAdmin>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var vuelta by remember { mutableIntStateOf(0) }
    LaunchedEffect(texto, vuelta) {
        // Espera a que deje de teclear: cada letra no es una llamada.
        if (texto.isNotEmpty()) delay(350)
        try {
            ordenes = api.ordenesPagadas(org, texto.trim())
            error = null
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            error = clasificarError(e).mensaje
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        V4Campo(texto, { texto = it.take(80) }, "Buscar orden", marcador = "Folio, nombre o correo")
        val lista = ordenes
        when {
            error != null -> {
                Text(error.orEmpty(), color = c.bad, style = V4Letra.Label)
                V4Boton("Reintentar", { error = null; vuelta += 1 }, estilo = V4EstiloBoton.Secundario)
            }
            lista == null -> V4Esqueleto(Modifier.fillMaxWidth().height(220.dp), V4Dim.RLg)
            lista.isEmpty() -> Text(
                if (texto.isBlank()) "Todavía no hay órdenes pagadas." else "Ninguna orden pagada coincide.", color = c.tx2, style = V4Letra.Body,
            )
            else -> V4Tarjeta {
                lista.forEachIndexed { i, o ->
                    val ya = o.id in facturadas
                    FilaConImporte(
                        quienCompro(o), listOfNotNull(o.folio, diaCorto(o.creada)).joinToString(" · "), o.total, if (ya) "Ya facturada" else null, V4Tono.Neutro,
                        i > 0, "Facturar esta orden", onClick = if (ya) null else ({ onElegir(o) }),
                    )
                }
            }
        }
    }
}
