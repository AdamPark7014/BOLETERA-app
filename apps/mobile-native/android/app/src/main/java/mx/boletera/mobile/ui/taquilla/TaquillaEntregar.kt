package mx.boletera.mobile.ui.taquilla

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Inventory2
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.*
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4Avatar
import mx.boletera.mobile.ui.v4.lugaresDeEntrega
import mx.boletera.mobile.ui.v4.resumenDeEntrega
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4GlEquipo
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4Insignia
import mx.boletera.mobile.ui.v4.V4Letra
import mx.boletera.mobile.ui.v4.V4Linea
import mx.boletera.mobile.ui.v4.V4Segmentado
import mx.boletera.mobile.ui.v4.V4Tarjeta
import mx.boletera.mobile.ui.v4.V4Tono
import mx.boletera.mobile.ui.v4.V4Fuentes
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.material3.Text

/** Entregar: buscar una orden (folio, correo o nombre) y marcarla como entregada. */
@Composable
internal fun EntregarScreen(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val foco = LocalFocusManager.current
    val puedeBuscar = vm.consulta.trim().length >= 2
    var escaneando by rememberSaveable { mutableStateOf(false) }
    // Al abrir Entregar, sin nada escrito, sale lo que falta por entregar (si el servidor es anterior, queda el buscador de siempre).
    LaunchedEffect(Unit) { vm.alAbrirEntregar() }

    // En tableta la búsqueda y la lista no se estiran de lado a lado: una columna centrada de 600 dp.
    ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) {
    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            OutlinedTextField(
                value = vm.consulta,
                onValueChange = vm::escribirConsulta,
                modifier = Modifier.weight(1f).heightIn(min = AlturaBoton),
                // Un solo marcador a cualquier escala (A6-TAQUILLA-22): corto para no cortarse con letra 2.0; qué se puede escribir
                // (folio, correo o nombre) lo dice el estado vacío de abajo.
                placeholder = { Texto("Buscar orden", color = piel.tintaSuave, maxLineas = 1) },
                singleLine = true,
                textStyle = TextStyle(color = piel.tinta, fontSize = 18.sp),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
                keyboardActions = KeyboardActions(onSearch = {
                    foco.clearFocus()
                    vm.buscarOrdenes()
                }),
                shape = RoundedCornerShape(50),
                leadingIcon = { V4Icono(V4Gl.LupaRegular, LocalV4.current.tx3, tam = 22.dp) },
                // Diseño 53: el botón vive dentro de la píldora, como círculo gris. Un solo botón en ese lugar: con algo escrito,
                // buscar; con el campo vacío, escanear el boleto con la cámara (T9).
                trailingIcon = {
                    val c = LocalV4.current
                    Box(
                        Modifier
                            .padding(end = 6.dp)
                            .size(48.dp)
                            .clip(CircleShape)
                            .background(if (puedeBuscar) c.ink else c.bg2)
                            .tocable(if (puedeBuscar) "Buscar" else "Escanear boleto") {
                                foco.clearFocus()
                                if (puedeBuscar) vm.buscarOrdenes() else escaneando = true
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        V4Icono(
                            if (puedeBuscar) V4Gl.LupaRegular else V4GlEquipo.ScanBold,
                            if (puedeBuscar) c.onInk else c.tx,
                            tam = 26.dp,
                            descripcion = if (puedeBuscar) "Buscar" else "Escanear boleto",
                        )
                    }
                },
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = LocalV4.current.ink.takeIf { !LocalV4.current.oscuro } ?: LocalV4.current.tx,
                    unfocusedBorderColor = piel.borde,
                    cursorColor = piel.tinta,
                    focusedContainerColor = piel.superficie,
                    unfocusedContainerColor = piel.superficie,
                ),
            )
        }

        // Solo lo del evento del turno (lo normal en ventanilla). Dos opciones de verdad, no una palabra en un aviso: «Esta
        // función» y «Todas» (TQ-A4-17).
        val tituloTurno = vm.funcionActual()?.titulo
        if (!tituloTurno.isNullOrBlank()) {
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp)) {
                V4Segmentado(
                    opciones = listOf("Esta función", "Todas"),
                    indice = if (vm.soloFuncionDelTurno) 0 else 1,
                    onElegir = { vm.cambiarFiltroDeEntrega(it == 0) },
                    modifier = Modifier.fillMaxWidth(),
                    alto = 52.dp,
                )
                Texto(
                    if (vm.soloFuncionDelTurno) "Órdenes de $tituloTurno" else "Órdenes de todas las funciones",
                    color = piel.tintaSuave,
                    maxLineas = 2,
                    modifier = Modifier.padding(top = 6.dp, start = 4.dp),
                )
            }
        }

        when (val r = vm.ordenes) {
            // Desplazable: con letra 2.0 o el teléfono acostado el mensaje no se corta por el borde de abajo (TQ-A4-17).
            // Con aire para la barra de gestos: el título ya no queda cortado por ella al acostar el teléfono (A6-TAQUILLA-14).
            null -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
                EstadoVacio(
                    Icons.Outlined.Inventory2,
                    "Busca la orden del cliente",
                    "Escribe su folio, su correo o su nombre, o toca la cámara para escanear su boleto.",
                    piel.tintaSuave,
                    modifier = Modifier.padding(vertical = 0.dp),
                )
            }
            CargaPersonal.Cargando -> EstadoCargando(
                texto = if (vm.verPorEntregar) PorEntregar.CARGANDO else "Buscando…",
                onReintentar = if (vm.verPorEntregar) vm::cargarPorEntregar else vm::buscarOrdenes,
            )
            is CargaPersonal.Falla -> EstadoError(
                r.error.mensaje,
                r.error.sinSenal,
                if (vm.verPorEntregar) vm::cargarPorEntregar else vm::buscarOrdenes,
            )
            is CargaPersonal.Listo -> {
                val visibles = vm.ordenesVisibles(r.datos)
                if (visibles.isEmpty()) {
                    // Desplazable: en horizontal (216 dp libres) el mensaje y el botón no se cortan (TQ-G6).
                    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).navigationBarsPadding(), horizontalAlignment = Alignment.CenterHorizontally) {
                        EstadoVacio(
                            Icons.Outlined.Search,
                            when {
                                r.datos.isNotEmpty() -> "Ninguna es de esta función"
                                vm.verPorEntregar -> PorEntregar.VACIO_TITULO
                                else -> "No encontramos esa orden"
                            },
                            when {
                                r.datos.isNotEmpty() -> "Hay ${r.datos.size} ${if (r.datos.size == 1) "orden" else "órdenes"} de otras funciones."
                                vm.verPorEntregar -> PorEntregar.VACIO_TEXTO
                                else -> "Revisa el folio o el correo, o prueba con el nombre."
                            },
                            piel.tintaSuave,
                            modifier = Modifier.padding(vertical = 8.dp),
                        )
                        if (r.datos.isNotEmpty()) {
                            // La única salida es un botón de verdad, no una palabra en negrita dentro de un aviso.
                            BotonGrande(
                                "Ver ${if (r.datos.size == 1) "la orden" else "las ${r.datos.size} órdenes"}",
                                onClick = { vm.cambiarFiltroDeEntrega(false) },
                                modifier = Modifier.padding(horizontal = 16.dp),
                            )
                        }
                        Spacer(Modifier.height(16.dp))
                    }
                } else {
                    // Las que faltan por entregar van arriba; las ya entregadas quedan al final.
                    LazyColumn(
                        Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 4.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (vm.verPorEntregar) {
                            item(key = "encabezado-por-entregar") {
                                val c = LocalV4.current
                                val faltan = PorEntregar.cuantasFaltan(visibles)
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    // «Por entregar · 3» se lee igual: el título y, al lado, el conteo en una insignia.
                                    Text(PorEntregar.TITULO, color = c.tx, style = V4Letra.Section.copy(fontSize = 20.sp, lineHeight = 26.sp), maxLines = 1)
                                    if (faltan > 0) {
                                        Spacer(Modifier.width(10.dp))
                                        Box(
                                            Modifier.clip(CircleShape).background(c.bg2).defaultMinSize(minWidth = 28.dp, minHeight = 28.dp).padding(horizontal = 8.dp),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            Text("$faltan", color = c.tx2, style = V4Letra.LabelStrong, maxLines = 1)
                                        }
                                    }
                                    Spacer(Modifier.weight(1f))
                                    Box(
                                        Modifier.defaultMinSize(minWidth = 48.dp, minHeight = 48.dp).tocable("Actualizar la lista") { vm.cargarPorEntregar() },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text("Actualizar", color = c.goldText, style = V4Letra.Strong, modifier = Modifier.padding(horizontal = 8.dp))
                                    }
                                }
                            }
                        }
                        items(visibles, key = { it.orderId }) { orden ->
                            TarjetaDeOrden(
                                orden,
                                onEntregar = { vm.pedirEntrega(orden) },
                                // T4: reenviar los boletos por WhatsApp o correo (no imprime: la impresora no está en este alcance).
                                onEnviar = { vm.pedirEnvio(orden.orderId, orden.folio, compradorDeOrden(orden)) },
                            )
                        }
                        item { Spacer(Modifier.height(12.dp)) }
                    }
                }
            }
        }
    }
    }

    vm.ordenPorEntregar?.let { orden -> HojaDeEntrega(vm, orden) }
    if (escaneando) {
        HojaEscanearOrden(
            onLectura = { texto ->
                escaneando = false
                vm.buscarPorLectura(texto)
            },
            onCerrar = { escaneando = false },
        )
    }
}

@Composable
private fun TarjetaDeOrden(orden: PosOrden, onEntregar: () -> Unit, onEnviar: () -> Unit) {
    val c = LocalV4.current
    V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(16.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            V4Avatar(iniciales(orden.comprador), tam = 44.dp)
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Text(orden.comprador, color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                Folio(orden.folio, Modifier.fillMaxWidth(), color = c.tx3, peso = FontWeight.Normal)
            }
            Spacer(Modifier.width(8.dp))
            Monto(dinero(orden.total), tamano = 20.sp, color = c.tx)
        }
        Spacer(Modifier.height(12.dp))
        // La fila gris del diseño: la función y lo que se le va a entregar («2 × Pista General»), sin abrir la orden.
        Column(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(c.bg2)
                .padding(horizontal = 12.dp, vertical = 10.dp),
        ) {
            Text(orden.funcion, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp), maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            Spacer(Modifier.height(2.dp))
            Row(verticalAlignment = Alignment.Top) {
                V4Icono(V4Gl.Ticket, c.tx2, tam = 18.dp, modifier = Modifier.padding(top = 3.dp))
                Spacer(Modifier.width(8.dp))
                Text(resumenDeEntrega(orden.boletos), color = c.tx, style = V4Letra.Strong.copy(fontSize = 15.sp, lineHeight = 21.sp), maxLines = 3, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
            }
        }
        Spacer(Modifier.height(12.dp))
        when {
            orden.entregada -> V4Insignia("Entregada · ${horaCorta(orden.entregadaEn)}".trimEnd(' ', '·'), V4Tono.Ok)
            // Entregar nada es un error silencioso (TQ-G5): sin boletos no hay botón, solo la razón y la salida.
            !puedeEntregarse(orden) -> {
                V4Insignia("Sin boletos asignados", V4Tono.Atencion)
                Spacer(Modifier.height(8.dp))
                Text("No hay nada que entregar. Avisa a tu supervisor o a soporte.", color = c.tx2, style = V4Letra.Body.copy(fontSize = 16.sp))
            }
            else -> BotonGrande("Entregar boletos", onEntregar)
        }
        // T4: reenviar sus boletos (cliente que perdió el correo, o los quiere en su WhatsApp). También las ya entregadas.
        if (orden.boletos.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            BotonContorno("Reenviar boletos", onEnviar, icono = Ph.Export, alto = 56.dp, relleno = true)
        }
    }
}

/**
 * «¿Entregar estos boletos?» (diseño v4, pantalla 67): una tarjeta con quién y qué boletos, el aviso ámbar de pedir identificación y,
 * en el pie fijo, «Sí, entregar» y «Cancelar» como texto. El doble toque lo frena el ViewModel (`entregando`): el botón queda
 * en «cargando» y «Cancelar» apagado mientras se registra.
 */
@Composable
private fun HojaDeEntrega(vm: TaquillaViewModel, orden: PosOrden) {
    val piel = LocalPiel.current
    val c = LocalV4.current
    HojaInferior(
        onCerrar = vm::cancelarEntrega,
        pie = {
            vm.errorEntrega?.let { Texto(it, color = piel.peligro, modifier = Modifier.padding(bottom = 8.dp)) }
            BotonGrande(
                "Sí, entregar",
                onClick = vm::confirmarEntrega,
                habilitado = puedeEntregarse(orden),
                cargando = vm.entregando,
                alto = AlturaBotonPrincipal,
            )
            Spacer(Modifier.height(4.dp))
            Box(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .tocable("Cancelar", habilitado = !vm.entregando, onClick = vm::cancelarEntrega),
                contentAlignment = Alignment.Center,
            ) {
                Text("Cancelar", color = if (vm.entregando) c.tx3 else c.tx2, style = V4Letra.Strong.copy(fontSize = 17.sp))
            }
        },
    ) {
        Text("¿Entregar estos boletos?", color = c.tx, style = V4Letra.Section, modifier = Modifier.padding(vertical = 8.dp))
        V4Tarjeta(Modifier.fillMaxWidth(), relleno = PaddingValues(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                V4Avatar(iniciales(orden.comprador), tam = 48.dp, anillo = c.info)
                Spacer(Modifier.width(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(orden.comprador, color = c.tx, style = V4Letra.Strong.copy(fontSize = 18.sp, lineHeight = 24.sp), maxLines = 2, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    Folio(orden.folio, Modifier.fillMaxWidth(), color = c.tx3, peso = FontWeight.Normal)
                }
            }
            Spacer(Modifier.height(10.dp))
            Text(orden.funcion, color = c.tx2, style = V4Letra.Meta.copy(fontSize = 15.sp))
            Spacer(Modifier.height(8.dp))
            V4Linea()
            // Los boletos de una zona sin butacas van juntos («General · 2 boletos»); los de butaca, uno por línea con sus últimos cuatro.
            lugaresDeEntrega(orden.boletos).forEach { lugar ->
                Row(Modifier.fillMaxWidth().heightIn(min = 44.dp).padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(8.dp).clip(CircleShape).background(c.info))
                    Spacer(Modifier.width(10.dp))
                    Text(lugar.texto, color = c.tx, style = V4Letra.Strong.copy(fontSize = 16.sp), modifier = Modifier.weight(1f))
                    // El código técnico completo no le sirve a nadie en la ventanilla: los últimos cuatro bastan para distinguir.
                    if (lugar.codigos.size == 1) {
                        Text(codigoCorto(lugar.codigos[0]), color = c.tx3, style = V4Letra.Meta.copy(fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace))
                    }
                }
            }
            if (orden.boletos.isEmpty()) {
                Spacer(Modifier.height(8.dp))
                Text("Esta orden no trae boletos.", color = c.warn, style = V4Letra.Body.copy(fontSize = 16.sp))
            }
        }
        Spacer(Modifier.height(12.dp))
        Row(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(V4DimRadio))
                .background(c.warnBg)
                .padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            V4Icono(V4GlEquipo.IdentificationCardBold, c.warn, tam = 28.dp)
            Spacer(Modifier.width(12.dp))
            Text(
                "Pide una identificación o el correo con el que compró antes de entregar.",
                color = c.tx,
                style = V4Letra.Body.copy(fontSize = 16.sp),
                modifier = Modifier.weight(1f),
            )
        }
    }
}

private val V4DimRadio = 16.dp
