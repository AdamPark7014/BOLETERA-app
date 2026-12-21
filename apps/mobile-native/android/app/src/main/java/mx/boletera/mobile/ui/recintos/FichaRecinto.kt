package mx.boletera.mobile.ui.recintos

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.Recinto
import mx.boletera.mobile.data.fechaDeEventoDelRecinto
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.ventana
import mx.boletera.mobile.ui.v4.LocalV4
import mx.boletera.mobile.ui.v4.V4BarraAdmin
import mx.boletera.mobile.ui.v4.V4Dim
import mx.boletera.mobile.ui.v4.V4EstiloBoton
import mx.boletera.mobile.ui.v4.V4Gl
import mx.boletera.mobile.ui.v4.V4Icono
import mx.boletera.mobile.ui.v4.V4IconoVector
import mx.boletera.mobile.ui.v4.V4Letra

/** Por dónde entra el editor del mapa: mirando el plano, directo al 3D o directo a bloquear lugares. */
enum class InicioDelEditor { MAPA, VER_3D, BLOQUEAR }

/** La ficha del recinto como pantalla propia (teléfono de pie): su barra con «Volver» y la ficha debajo (maqueta 123). */
@Composable
internal fun FichaPantalla(
    vm: RecintosVM,
    r: Recinto,
    onAtras: () -> Unit,
    onEditar: (InicioDelEditor) -> Unit,
    con3D: Boolean,
    conBloqueo: Boolean,
) {
    val c = LocalV4.current
    Column(Modifier.fillMaxSize().background(c.bg)) {
        BarraRec(titulo = r.nombre, subtitulo = r.ciudad.ifBlank { null }, onAtras = onAtras)
        FichaDeRecinto(vm, r, onEditar, con3D, conBloqueo, conTitulo = false, modifier = Modifier.weight(1f).fillMaxWidth())
    }
}

/**
 * La ficha de un recinto (maquetas 123 y 137): estado del mapa, su plano, «Ver plano» y «Ver en 3D», las cifras del mapa y los
 * eventos que lo usan. Todo sale de la lista y del servicio: lo que no se sabe (pisos, ventas) no se muestra.
 *
 * @param conTitulo pantalla ancha: el nombre y la ciudad van encima de la ficha (no hay barra propia).
 * @param conBloqueo se ofrece «Bloquear lugares» como acción de la ficha.
 */
@Composable
internal fun FichaDeRecinto(
    vm: RecintosVM,
    r: Recinto,
    onEditar: (InicioDelEditor) -> Unit,
    con3D: Boolean,
    conBloqueo: Boolean,
    conTitulo: Boolean,
    modifier: Modifier = Modifier,
) {
    val c = LocalV4.current
    val v = ventana()
    val silueta = vm.siluetas[r.id]
    LaunchedEffect(r.id) {
        vm.cargarEventos(r.id)
        if (silueta == null && r.tieneMapa) vm.verPlano(r)
        vm.cargarVista(r)
    }
    val enDosColumnas = conTitulo && v.dosPaneles
    Column(
        modifier.verticalScroll(rememberScrollState()).padding(horizontal = V4Dim.Pad).padding(top = 4.dp, bottom = 28.dp).navigationBarsPadding(),
        verticalArrangement = Arrangement.spacedBy(16.dp),
    ) {
        if (conTitulo) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(r.nombre, style = V4Letra.Title, color = c.tx, maxLines = 2, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                if (r.ciudad.isNotBlank()) Text(r.ciudad, style = V4Letra.Body, color = c.tx2)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            ChipEstado(r.estadoMapa.takeIf { r.tieneMapa }, r.version)
        }

        // El plano.
        TarjetaRec {
            if (r.tieneMapa) {
                val proporcion = if (v.altoBajo) 2.6f else if (conTitulo) 2.1f else 1.7f
                val vista = vm.vistas[r.id]
                if (vista != null) {
                    // El mismo dibujo del editor (zonas con su nombre y sus butacas), solo para mirar.
                    val forma = RoundedCornerShape(V4Dim.RMd)
                    LienzoRecinto(
                        vista = vista,
                        modifier = Modifier.fillMaxWidth().padding(12.dp).aspectRatio(proporcion).clip(forma),
                        controles = false, interactivo = false, fondo = c.bg2,
                    )
                } else {
                    MiniaturaRecinto(silueta, Modifier.fillMaxWidth().padding(12.dp).aspectRatio(proporcion), descargando = vm.bajando == r.id)
                }
            } else {
                Column(
                    Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 28.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    Box(Modifier.size(56.dp).clip(RoundedCornerShape(V4Dim.RLg)).background(c.bg2), contentAlignment = Alignment.Center) {
                        V4IconoVector(Ph.MapTrifold, c.goldText, tam = 28.dp)
                    }
                    Text("Aún no tiene mapa", style = V4Letra.Section, color = c.tx)
                    Text(
                        "Arma el mapa con la foto de un plano, describiéndolo o con una plantilla.",
                        style = V4Letra.Body, color = c.tx2, textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                    )
                }
            }
        }

        // Las acciones.
        if (r.tieneMapa) {
            // Tres botones en una fila no caben con «Bloquear lugares» en un renglón (tableta, panel angosto): ahí es «Bloquear»,
            // del mismo alto que los otros dos. En columna (letra grande, ficha sin título) el texto completo sí cabe.
            val cuantas = 1 + (if (con3D) 1 else 0) + (if (conBloqueo) 1 else 0)
            val enColumna = v.letraGrande || (!conTitulo && cuantas > 2)
            val etiquetaDeBloqueo = if (v.telefonoApaisado || (!enColumna && cuantas > 2)) "Bloquear" else "Bloquear lugares"
            val acciones = buildList<@Composable (Modifier) -> Unit> {
                add { m -> BotonRec("Ver plano", { onEditar(InicioDelEditor.MAPA) }, m, icono = Ph.MapTrifold) }
                if (con3D) add { m -> BotonRec("Ver en 3D", { onEditar(InicioDelEditor.VER_3D) }, m, estilo = V4EstiloBoton.Secundario, icono = Ph.Package) }
                if (conBloqueo) add { m -> BotonRec(etiquetaDeBloqueo, { onEditar(InicioDelEditor.BLOQUEAR) }, m, estilo = V4EstiloBoton.Secundario, icono = Ph.Prohibit) }
            }
            if (enColumna) {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) { acciones.forEach { it(Modifier.fillMaxWidth()) } }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) { acciones.forEach { it(Modifier.weight(1f)) } }
            }
        } else {
            BotonRec("Armar el mapa", { onEditar(InicioDelEditor.MAPA) }, icono = Ph.Sparkle)
        }

        if (enDosColumnas) {
            Row(horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                CifrasDelMapa(r, Modifier.weight(1f))
                EventosAqui(vm, r, Modifier.weight(1f))
            }
        } else {
            CifrasDelMapa(r, Modifier.fillMaxWidth())
            EventosAqui(vm, r, Modifier.fillMaxWidth())
        }
    }
}

/** «El mapa»: los lugares y tres cifras. Lo que el servidor no dijo (aforo, versión) se queda en raya, no en cero inventado. */
@Composable
private fun CifrasDelMapa(r: Recinto, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    TarjetaRec(modifier) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Row(verticalAlignment = Alignment.Bottom) {
                Text("El mapa", style = V4Letra.Section, color = c.tx, modifier = Modifier.weight(1f).semantics { heading() })
                if (r.aforo > 0) Text(lugaresTexto(r.aforo), style = V4Letra.FigS, color = c.tx2)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FichaDeCifra(if (r.tieneMapa) FormatoEquipo.entero(r.zonas) else "—", "Zonas", Modifier.weight(1f))
                FichaDeCifra(FormatoEquipo.entero(r.eventos), if (r.eventos == 1) "Evento" else "Eventos", Modifier.weight(1f))
                FichaDeCifra(r.version?.let { "v$it" } ?: "—", "Versión", Modifier.weight(1f))
            }
        }
    }
}

/** «Eventos aquí»: los próximos eventos que usan este recinto, con su fecha. */
@Composable
private fun EventosAqui(vm: RecintosVM, r: Recinto, modifier: Modifier = Modifier) {
    val c = LocalV4.current
    TarjetaRec(modifier) {
        Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Eventos aquí", style = V4Letra.Section, color = c.tx, modifier = Modifier.semantics { heading() })
            when (val e = vm.eventosDe[r.id]) {
                null, is Carga.Cargando -> {
                    EsqueletoRec(Modifier.fillMaxWidth().height(48.dp), RoundedCornerShape(V4Dim.RSm))
                    EsqueletoRec(Modifier.fillMaxWidth().height(48.dp), RoundedCornerShape(V4Dim.RSm))
                }
                is Carga.Fallo -> {
                    AvisoLinea(e.falla.mensaje, peligro = true)
                    if (e.falla.tipo == TipoFalla.SIN_SENAL || e.falla.tipo == TipoFalla.OTRA) {
                        BotonRec("Reintentar", { vm.cargarEventos(r.id, otraVez = true) }, estilo = V4EstiloBoton.Suave, anchoCompleto = false, alto = 44.dp)
                    }
                }
                is Carga.Listo -> if (e.dato.isEmpty()) {
                    Text("Ningún evento próximo usa este recinto.", style = V4Letra.Body, color = c.tx2)
                } else {
                    e.dato.take(5).forEach { ev ->
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(Modifier.size(44.dp).clip(RoundedCornerShape(V4Dim.RSm)).background(c.bg2), contentAlignment = Alignment.Center) {
                                V4Icono(V4Gl.CalendarDots, c.goldText, tam = 22.dp)
                            }
                            Column(Modifier.weight(1f)) {
                                Text(ev.titulo, style = V4Letra.Strong, color = c.tx, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                fechaDeEventoDelRecinto(ev.empieza, ev.zona)?.let { Text(it, style = V4Letra.Meta, color = c.tx2, maxLines = 1) }
                            }
                        }
                    }
                    if (e.dato.size > 5) Text("y ${e.dato.size - 5} más", style = V4Letra.Label, color = c.tx2)
                }
            }
        }
    }
}
