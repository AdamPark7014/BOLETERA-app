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
                shape = RoundedCornerShape(16.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = piel.acento,
                    unfocusedBorderColor = piel.borde,
                    cursorColor = piel.acento,
                    focusedContainerColor = piel.superficie,
                    unfocusedContainerColor = piel.superficie,
                ),
            )
            // Un solo botón en ese lugar: con algo escrito, buscar; con el campo vacío, escanear el boleto con la cámara (T9).
            Box(
                Modifier
                    .size(AlturaBoton)
                    .background(if (puedeBuscar) piel.acento else piel.superficie, RoundedCornerShape(16.dp))
                    .tocable(if (puedeBuscar) "Buscar" else "Escanear boleto") {
                        foco.clearFocus()
                        if (puedeBuscar) vm.buscarOrdenes() else escaneando = true
                    },
                contentAlignment = Alignment.Center,
            ) {
                Icon(
                    if (puedeBuscar) Icons.Outlined.Search else Ph.Camera,
                    contentDescription = if (puedeBuscar) "Buscar" else "Escanear boleto",
                    tint = if (puedeBuscar) piel.sobreAcento else piel.acento,
                    modifier = Modifier.size(30.dp),
                )
            }
        }

        // Solo lo del evento del turno (lo normal en ventanilla). Dos opciones de verdad, no una palabra en un aviso: «Esta
        // función» y «Todas» (TQ-A4-17).
        val tituloTurno = vm.funcionActual()?.titulo
        if (!tituloTurno.isNullOrBlank()) {
            Column(Modifier.padding(horizontal = 16.dp).padding(bottom = 8.dp)) {
                SelectorSegmentado(
                    opciones = listOf("Esta función" to Icons.Outlined.Inventory2, "Todas" to Icons.Outlined.Inventory2),
                    elegida = if (vm.soloFuncionDelTurno) 0 else 1,
                    onElegir = { vm.cambiarFiltroDeEntrega(it == 0) },
                    conIconos = false,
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
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Texto(PorEntregar.encabezado(visibles), tamano = 20.sp, peso = FontWeight.Bold, modifier = Modifier.weight(1f))
                                    Box(
                                        Modifier.defaultMinSize(minWidth = 48.dp, minHeight = 48.dp).tocable("Actualizar la lista") { vm.cargarPorEntregar() },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Texto("Actualizar", color = piel.acento, peso = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 8.dp))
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
    val piel = LocalPiel.current
    Column(
        Modifier
            .fillMaxWidth()
            .background(piel.superficie, RoundedCornerShape(18.dp))
            .padding(16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Texto(orden.comprador, tamano = 20.sp, peso = FontWeight.Bold, maxLineas = 2)
                Folio(orden.folio, Modifier.fillMaxWidth(), color = piel.tintaSuave, peso = FontWeight.Normal)
            }
            Monto(dinero(orden.total), tamano = 24.sp, color = piel.tintaSuave)
        }
        Spacer(Modifier.height(4.dp))
        Texto(orden.funcion, color = piel.tintaSuave, maxLineas = 2)
        // «2 × Pista General»: lo que se le va a entregar, sin tener que abrir la orden.
        Texto(resumenDeBoletos(orden.boletos), color = piel.tinta, peso = FontWeight.SemiBold, maxLineas = 3)
        Spacer(Modifier.height(12.dp))
        when {
            orden.entregada -> Pastilla("Entregada · ${horaCorta(orden.entregadaEn)}".trimEnd(' ', '·'), piel.exito, conPunto = true)
            // Entregar nada es un error silencioso (TQ-G5): sin boletos no hay botón, solo la razón y la salida.
            !puedeEntregarse(orden) -> {
                Pastilla("Sin boletos asignados", piel.aviso)
                Spacer(Modifier.height(8.dp))
                Texto("No hay nada que entregar. Avisa a tu supervisor o a soporte.", color = piel.tintaSuave)
            }
            else -> BotonGrande("Entregar boletos", onEntregar)
        }
        // T4: reenviar sus boletos (cliente que perdió el correo, o los quiere en su WhatsApp). También las ya entregadas.
        if (orden.boletos.isNotEmpty()) {
            Spacer(Modifier.height(8.dp))
            BotonContorno("Reenviar boletos", onEnviar, icono = Ph.Export, alto = 56.dp)
        }
    }
}

@Composable
private fun HojaDeEntrega(vm: TaquillaViewModel, orden: PosOrden) {
    val piel = LocalPiel.current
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
            Spacer(Modifier.height(8.dp))
            BotonContorno("Cancelar", vm::cancelarEntrega, habilitado = !vm.entregando)
        },
    ) {
        Texto("¿Entregar estos boletos?", tamano = 22.sp, peso = FontWeight.Bold, modifier = Modifier.padding(vertical = 8.dp))
        Texto(orden.comprador, tamano = 20.sp, peso = FontWeight.SemiBold)
        Folio(orden.folio, Modifier.fillMaxWidth(), color = piel.tintaSuave, peso = FontWeight.Normal)
        Texto(orden.funcion, color = piel.tintaSuave)
        Spacer(Modifier.height(12.dp))
        orden.boletos.forEach { b ->
            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Texto(lugarLegible(b.lugar), modifier = Modifier.weight(1f))
                // El código técnico completo no le sirve a nadie en la ventanilla: los últimos cuatro bastan para distinguir.
                Texto(codigoCorto(b.codigo), color = piel.tintaSuave)
            }
        }
        if (orden.boletos.isEmpty()) Texto("Esta orden no trae boletos.", color = piel.aviso)
        Texto(
            "Pide una identificación o el correo con el que compró antes de entregar.",
            color = piel.aviso,
            modifier = Modifier.padding(top = 12.dp),
        )
    }
}
