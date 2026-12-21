package mx.boletera.mobile.ui.taquilla

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import mx.boletera.mobile.data.EstadoAsiento
import mx.boletera.mobile.data.dinero
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.comun.ColumnaCentrada
import mx.boletera.mobile.ui.comun.ConLetraAcotada
import mx.boletera.mobile.ui.comun.MedidasEquipo
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.mapa.FaseAsientos
import mx.boletera.mobile.ui.mapa.MapaSeccion
import mx.boletera.mobile.ui.mapa.ZonaMapa

/*
 * Lugar exacto en la taquilla: la pantalla. Solo dibuja lo que `LugarEstado` y `LugarExacto` le dan (el plano del recinto y su lista
 * accesible); la regla, el apartado y el cobro viven en `TaquillaLugarEstado.kt`, `TaquillaLugarLogica.kt` y `TaquillaViewModel.kt`.
 * Vista mínima con los colores del tema: cambiar el aspecto no toca la lógica.
 *
 * El plano es el del comprador (`ui/mapa`, sin tocar el visor 3D). La lista existe para quien no puede usar el plano: una sección a
 * la vez, fila por fila, con cada asiento como un botón de 48 dp que el lector de pantalla lee completo («Fila A, asiento 12, libre»).
 */

// ───────────────────────── La fila que ofrece el lugar exacto, dentro de Vender ─────────────────────────

/**
 * «Elegir lugar exacto» (o, ya elegidos, «3 asientos · Platea 102» con «Quitar»). No sale si el evento no tiene asientos numerados,
 * si no hay señal o con el cobro abierto: entonces se vende por zona y cantidad, como siempre.
 */
@Composable
internal fun FilaDeLugarExacto(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val conAsientos = vm.asientos.isNotEmpty()
    if (!conAsientos && !vm.puedeElegirLugar()) return
    Column(Modifier.fillMaxWidth().padding(top = 8.dp)) {
        Linea()
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = AlturaBoton)
                .clickable(role = Role.Button, onClickLabel = if (conAsientos) "Cambiar los asientos" else "Elegir lugar exacto", enabled = !vm.cobrando, onClick = { vm.abrirLugar() })
                .padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Ph.MapTrifold, contentDescription = null, tint = if (conAsientos) piel.acento else piel.tintaSuave, modifier = Modifier.size(28.dp))
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                if (conAsientos) {
                    val zona = vm.zonaActual()?.nombre
                    Texto(
                        listOfNotNull(LugarExacto.titulo(vm.asientos.size), zona).joinToString(" · "),
                        peso = FontWeight.SemiBold,
                        maxLineas = 2,
                    )
                    Texto(LugarExacto.resumen(vm.asientos), color = piel.tintaSuave, maxLineas = 3)
                } else {
                    Texto("Elegir lugar exacto", peso = FontWeight.SemiBold, maxLineas = 1)
                    Texto("Opcional · si no, se vende por zona y cantidad", color = piel.tintaSuave, maxLineas = 2)
                }
            }
            if (conAsientos) {
                Box(
                    Modifier
                        .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
                        .clickable(role = Role.Button, onClickLabel = "Quitar los asientos", enabled = !vm.cobrando, onClick = vm::quitarLugares),
                    contentAlignment = Alignment.Center,
                ) {
                    Texto("Quitar", color = piel.peligro, peso = FontWeight.SemiBold, modifier = Modifier.padding(horizontal = 8.dp))
                }
            } else {
                Icon(Ph.CaretRight, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(28.dp))
            }
        }
        Linea()
    }
}

// ───────────────────────── La página de elegir lugar ─────────────────────────

/** Página completa encima de Vender: el plano (o la lista), lo elegido y «Usar N asientos». Atrás cierra sin cambiar la venta. */
@Composable
internal fun PantallaDeLugar(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val lugar = vm.lugar
    // Teléfono acostado: menos de 480 dp de alto; la cabecera y el pie se compactan para que el plano tenga lugar.
    val apaisado = LocalConfiguration.current.screenHeightDp < 480
    BackHandler { vm.cerrarLugar() }
    Box(
        Modifier
            .fillMaxSize()
            .background(piel.fondo)
            // La página cubre a Vender: un toque no pasa a lo que quedó debajo.
            .pointerInput(Unit) { detectTapGestures { } }
            .statusBarsPadding()
            .navigationBarsPadding(),
    ) {
        val cuerpo: @Composable () -> Unit = {
            Column(Modifier.fillMaxSize()) {
                CabeceraDeLugar(vm, apaisado)
                AvisoDeLugar(lugar)
                Box(Modifier.weight(1f).fillMaxWidth()) { CuerpoDeLugar(vm) }
                PieDeLugar(vm, apaisado)
            }
        }
        // El plano aprovecha todo el ancho; solo la lista y el resto se centran en una tableta.
        cuerpo()
    }
}

@Composable
private fun CabeceraDeLugar(vm: TaquillaViewModel, apaisado: Boolean) {
    val piel = LocalPiel.current
    val lugar = vm.lugar
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = if (apaisado) 4.dp else 12.dp, bottom = if (apaisado) 4.dp else 8.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier
                    .size(48.dp)
                    .background(piel.superficie, CircleShape)
                    .border(1.dp, piel.borde, CircleShape)
                    .clickable(role = Role.Button, onClickLabel = "Volver a la venta", onClick = vm::cerrarLugar),
                contentAlignment = Alignment.Center,
            ) {
                Icon(Ph.ArrowLeft, contentDescription = "Volver a la venta", tint = piel.tinta)
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                ConLetraAcotada { Texto("Elegir lugar exacto", tamano = if (apaisado) 20.sp else 26.sp, peso = FontWeight.Bold, maxLineas = 1) }
                val zona = lugar.oferta?.nombre
                if (zona != null) Texto(zona, color = piel.tintaSuave, maxLineas = 1)
            }
            if (apaisado && lugar.hayAsientosNumerados) {
                Spacer(Modifier.width(12.dp))
                SelectorDeVista(lugar, Modifier.width(280.dp))
            }
        }
        if (!apaisado && lugar.hayAsientosNumerados) {
            Spacer(Modifier.height(12.dp))
            SelectorDeVista(lugar, Modifier.fillMaxWidth())
        }
    }
}

@Composable
private fun SelectorDeVista(lugar: LugarEstado, modifier: Modifier) {
    SelectorSegmentado(
        opciones = listOf("Plano" to Ph.MapTrifold, "Lista" to Ph.ListBullets),
        elegida = if (lugar.vista == VistaDeLugar.PLANO) 0 else 1,
        onElegir = {
            lugar.vista = if (it == 0) VistaDeLugar.PLANO else VistaDeLugar.LISTA
            // La lista necesita saber qué asientos están libres: se piden si todavía no se han pedido.
            if (it == 1) lugar.cargarAsientos()
        },
        modifier = modifier,
        conIconos = false,
        alto = 48.dp,
    )
}

/** Lo que hay que decir arriba: «Otro aparato ya tomó…», «Máximo 6 asientos». Se quita al tocarlo. */
@Composable
private fun AvisoDeLugar(lugar: LugarEstado) {
    val piel = LocalPiel.current
    val texto = lugar.aviso ?: return
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clickable(role = Role.Button, onClickLabel = "Entendido", onClick = lugar::descartarAviso),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(Ph.Warning, contentDescription = null, tint = piel.aviso, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(8.dp))
        Texto(texto, peso = FontWeight.SemiBold, modifier = Modifier.weight(1f))
    }
}

@Composable
private fun CuerpoDeLugar(vm: TaquillaViewModel) {
    val piel = LocalPiel.current
    val lugar = vm.lugar
    val fallo = lugar.fallo
    when {
        fallo != null -> Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.Center) {
            Texto(fallo, color = piel.aviso, peso = FontWeight.SemiBold)
            Spacer(Modifier.height(16.dp))
            BotonContorno("Reintentar", lugar::reintentar, icono = Ph.ArrowClockwise)
        }
        lugar.sinPlano -> Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.Center) {
            Texto(LugarExacto.SIN_PLANO, color = piel.aviso, peso = FontWeight.SemiBold)
        }
        lugar.vista == VistaDeLugar.LISTA && lugar.hayPlano -> ColumnaCentrada(Modifier, maximo = MedidasEquipo.COLUMNA_MAX_DP.dp) { ListaDeLugares(lugar) }
        else -> MapaSeccion(
            ui = lugar.mapaUi,
            zonas = lugar.zonas,
            ofertaElegidaId = lugar.ofertaId,
            asientosElegidos = lugar.elegidos,
            enfoque = lugar.enfoque,
            maxAsientos = lugar.maximo,
            onElegirZona = lugar::elegirDelMapa,
            onAsientos = lugar::elegirAsientos,
            onNecesitaAsientos = { lugar.cargarAsientos() },
            onReintentarAsientos = { lugar.cargarAsientos(forzar = true) },
            modifier = Modifier.fillMaxSize(),
        )
    }
}

/** Lo elegido y la acción: «Usar 3 asientos». El total no se calcula aquí: al volver a la venta lo cotiza el servidor. */
@Composable
private fun PieDeLugar(vm: TaquillaViewModel, apaisado: Boolean) {
    val piel = LocalPiel.current
    val lugar = vm.lugar
    val n = lugar.elegidos.size
    Column(Modifier.fillMaxWidth().background(piel.fondo).padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 12.dp)) {
        if (n > 0) {
            Texto(
                listOfNotNull(LugarExacto.titulo(n), lugar.oferta?.nombre).joinToString(" · "),
                peso = FontWeight.Bold,
                maxLineas = 2,
            )
            Texto(LugarExacto.resumen(lugar.elegidos), color = piel.tintaSuave, maxLineas = if (apaisado) 1 else 3)
            Spacer(Modifier.height(8.dp))
        } else if (!apaisado) {
            Texto("Toca una sección y luego los asientos. El precio lo calcula el servidor al volver a la venta.", color = piel.tintaSuave)
            Spacer(Modifier.height(8.dp))
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            BotonGrande(
                LugarExacto.textoDelBoton(n),
                onClick = vm::usarLugares,
                modifier = Modifier.weight(1f),
                habilitado = n > 0,
                icono = Ph.Check,
                alto = AlturaBotonPrincipal,
            )
            if (n > 0) {
                BotonContorno("Quitar", lugar::quitarTodos, modifier = Modifier.width(if (apaisado) 140.dp else 120.dp), alto = AlturaBotonPrincipal)
            }
        }
    }
}

// ───────────────────────── La lista accesible: sección → fila → asiento ─────────────────────────

/** Una sección a la vez. Sin sección elegida se ven todas (con precio y lugares libres); con una, sus filas y asientos. */
@Composable
private fun ListaDeLugares(lugar: LugarEstado) {
    val piel = LocalPiel.current
    val conAsientos = remember(lugar.zonas) {
        lugar.zonas?.zonas.orEmpty()
            .filter { it.oferta != null && it.seccion.tieneAsientos }
            .sortedWith(compareBy<ZonaMapa> { it.oferta?.basePrice ?: 0.0 }.thenBy { it.nombre.lowercase() })
    }
    if (conAsientos.isEmpty()) {
        Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.Center) {
            Texto("Ninguna zona de este evento tiene asientos numerados a la venta.", color = piel.aviso, peso = FontWeight.SemiBold)
        }
        return
    }
    // Si la venta ya tiene zona, se entra directo a ella; si no, se enseñan todas. «» = la persona pidió ver todas.
    val idElegida = when (val pedida = lugar.seccionDeLista) {
        null -> conAsientos.firstOrNull { it.ofertaId == lugar.ofertaId }?.seccion?.id
        LugarEstado.TODAS_LAS_SECCIONES -> null
        else -> pedida
    }
    val zona = conAsientos.firstOrNull { it.seccion.id == idElegida }
    if (zona == null) {
        ListaDeSecciones(lugar, conAsientos)
    } else {
        FilasDeLaSeccion(lugar, zona, hayOtras = conAsientos.size > 1)
    }
}

@Composable
private fun ListaDeSecciones(lugar: LugarEstado, zonas: List<ZonaMapa>) {
    val piel = LocalPiel.current
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)) {
        item {
            Texto("Elige la sección", tamano = 20.sp, peso = FontWeight.Bold, modifier = Modifier.padding(bottom = 4.dp))
        }
        items(zonas, key = { it.seccion.id }) { z ->
            val o = z.oferta ?: return@items
            val agotada = z.agotada
            val libres = o.remainingQuantity
            val estado = when {
                agotada -> "Agotada"
                libres != null -> LugarExacto.textoDeLibres(libres, z.seccion.asientos?.cantidad ?: libres)
                else -> ""
            }
            Linea()
            Row(
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = 64.dp)
                    .clickable(enabled = !agotada, role = Role.Button, onClickLabel = "Ver los asientos de ${z.nombre}") { lugar.seccionDeLista = z.seccion.id }
                    .padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f)) {
                    Texto(z.nombre, peso = FontWeight.Bold, tamano = 18.sp, maxLineas = 2, color = if (agotada) piel.tintaSuave else piel.tinta)
                    Texto(listOf(dinero(o.basePrice), estado).filter { it.isNotBlank() }.joinToString(" · "), color = piel.tintaSuave, maxLineas = 2)
                }
                if (!agotada) Icon(Ph.CaretRight, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(28.dp))
            }
        }
        item { Linea() }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FilasDeLaSeccion(lugar: LugarEstado, zona: ZonaMapa, hayOtras: Boolean) {
    val piel = LocalPiel.current
    val estados = lugar.mapaUi.asientos
    val filas = remember(zona.seccion.id, estados) { LugarExacto.filasDeLaSeccion(zona.seccion, estados) }
    val elegidos = lugar.elegidos.mapTo(HashSet()) { it.id }
    val ofertaId = zona.ofertaId ?: return
    val libres = remember(filas) { filas.sumOf { it.libres } }
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(horizontal = 16.dp, vertical = 8.dp)) {
        item {
            Column(Modifier.fillMaxWidth()) {
                if (hayOtras) {
                    Row(
                        Modifier
                            .heightIn(min = 48.dp)
                            .clickable(role = Role.Button, onClickLabel = "Volver a las secciones") { lugar.seccionDeLista = LugarEstado.TODAS_LAS_SECCIONES }
                            .padding(end = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Icon(Ph.CaretLeft, contentDescription = null, tint = piel.tintaSuave, modifier = Modifier.size(24.dp))
                        Spacer(Modifier.width(4.dp))
                        Texto("Todas las secciones", color = piel.tintaSuave, peso = FontWeight.SemiBold)
                    }
                }
                Texto(zona.nombre, tamano = 22.sp, peso = FontWeight.Bold, maxLineas = 2)
                val total = zona.seccion.asientos?.cantidad ?: 0
                val dicho = when (lugar.mapaUi.faseAsientos) {
                    FaseAsientos.LISTA -> LugarExacto.textoDeLibres(libres, total)
                    FaseAsientos.CARGANDO, FaseAsientos.NINGUNA -> LugarExacto.REVISANDO
                    FaseAsientos.SIN_SENAL -> LugarExacto.SIN_ESTADOS
                }
                Texto(dicho, color = if (lugar.mapaUi.faseAsientos == FaseAsientos.SIN_SENAL) piel.aviso else piel.tintaSuave)
                if (lugar.mapaUi.faseAsientos == FaseAsientos.SIN_SENAL) {
                    Spacer(Modifier.height(8.dp))
                    BotonContorno("Reintentar", { lugar.cargarAsientos(forzar = true) }, icono = Ph.ArrowClockwise)
                }
                Spacer(Modifier.height(8.dp))
            }
        }
        items(filas, key = { "${it.palco}|${it.etiqueta}" }) { fila ->
            Column(Modifier.fillMaxWidth().padding(vertical = 6.dp)) {
                Texto("${fila.titulo} · ${fila.libres} libres", peso = FontWeight.SemiBold, color = piel.tintaSuave)
                Spacer(Modifier.height(6.dp))
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    fila.lugares.forEach { l ->
                        val elegido = l.id in elegidos
                        BotonDeAsiento(
                            numero = l.numero,
                            descripcion = LugarExacto.descripcionDeLugar(fila.etiqueta, l.numero, fila.palco, l.estado, elegido),
                            estado = l.estado,
                            elegido = elegido,
                            onClick = {
                                LugarExacto.elegido(zona.seccion, l.indice, ofertaId, zona.nombre)?.let(lugar::alternar)
                            },
                        )
                    }
                }
            }
        }
    }
}

/**
 * Un asiento de la lista: 48 dp, con el número. Elegido = relleno y ✓ (no solo color); ocupado o apartado = tachado y sin tocar. Lo
 * que lee el lector de pantalla es la descripción completa, no el número suelto.
 */
@Composable
private fun BotonDeAsiento(numero: String, descripcion: String, estado: EstadoAsiento?, elegido: Boolean, onClick: () -> Unit) {
    val piel = LocalPiel.current
    val libre = LugarExacto.sePuedeElegir(estado)
    val forma = RoundedCornerShape(12.dp)
    Box(
        Modifier
            .defaultMinSize(minWidth = 48.dp, minHeight = 48.dp)
            .background(if (elegido) piel.destacado else piel.superficie, forma)
            .border(if (elegido) 2.dp else 1.dp, if (elegido) piel.acento else piel.borde, forma)
            .semantics(mergeDescendants = true) {
                contentDescription = descripcion
                selected = elegido
            }
            .clickable(enabled = libre || elegido, role = Role.Checkbox, onClick = onClick)
            .padding(horizontal = 8.dp),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            if (elegido) {
                Icon(Ph.Check, contentDescription = null, tint = piel.sobreDestacado, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(2.dp))
            }
            Texto(
                numero.ifBlank { "·" },
                tamano = 16.sp,
                peso = if (elegido) FontWeight.Bold else FontWeight.Normal,
                color = when {
                    elegido -> piel.sobreDestacado
                    libre -> piel.tinta
                    else -> piel.tintaSuave
                },
                alineacion = TextAlign.Center,
                maxLineas = 1,
                // Tachado: lo dice la forma y no solo el color. Mientras se revisa (estado nulo) no se tacha.
                decoracion = if (!libre && !elegido && estado != null) TextDecoration.LineThrough else null,
            )
        }
    }
}
