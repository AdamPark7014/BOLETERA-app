package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.DatosParaGuardar
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.FormatoNumero
import mx.boletera.mobile.data.HorariosParaGuardar
import mx.boletera.mobile.data.LETRAS_DE_CONDICIONES
import mx.boletera.mobile.data.PoliticasParaGuardar
import mx.boletera.mobile.data.RecintoOpcion
import mx.boletera.mobile.data.ZonaEditable
import mx.boletera.mobile.data.ZonaParaGuardar
import mx.boletera.mobile.data.cambiosDeZona
import mx.boletera.mobile.data.cuerpoDeDatos
import mx.boletera.mobile.data.cuerpoDeHorarios
import mx.boletera.mobile.data.cuerpoDePoliticas
import mx.boletera.mobile.data.cuerpoDeZona
import mx.boletera.mobile.data.faltaDeZona
import mx.boletera.mobile.data.faltasDeDatos
import mx.boletera.mobile.data.faltasDeHorarios
import mx.boletera.mobile.data.faltasDePoliticas
import mx.boletera.mobile.data.politicasParaEditar
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AccionEnHoja
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carga
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.v4.V4GrupoAdmin
import mx.boletera.mobile.ui.comun.Ph

/**
 * Las hojas con las que se edita un evento ya creado, una por sección: datos, horarios, políticas y zonas.
 * Cada una abre con lo que hay, valida con las mismas reglas del servidor, manda solo lo que cambió y, si el servidor dice que no,
 * lo dice con sus palabras. Un evento que ya tiene compras no deja mover el día de inicio ni el recinto: se explica en la hoja.
 */

/** La estructura común: contenido que se desplaza y, fijo abajo, el botón de guardar con lo que contestó el servidor. */
@Composable
internal fun HojaDeEdicion(
    titulo: String,
    subtitulo: String?,
    accion: AccionEnHoja,
    alGuardar: () -> Unit,
    onCerrar: () -> Unit,
    textoGuardar: String = "Guardar cambios",
    /** Ya se cambió algo sin guardar: cerrar la hoja pregunta antes de descartarlo. */
    hayCambios: Boolean = false,
    contenido: @Composable ColumnScope.() -> Unit,
) {
    HojaDeGestion(
        titulo = titulo,
        subtitulo = subtitulo,
        onCerrar = onCerrar,
        textoCerrar = "Cancelar",
        conCambios = hayCambios,
        fija = {
            MensajesDeAccion(accion)
            BotonBT(textoGuardar, alGuardar, cargando = accion.trabajando)
        },
        contenido = contenido,
    )
}

// ───────────────────────── Datos ─────────────────────────

@Composable
internal fun HojaDatosDelEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    recintos: Carga<List<RecintoOpcion>>,
    onAbrirRecintos: (() -> Unit)?,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val dInicial = remember { DatosParaGuardar(ev.titulo, ev.descripcion, ev.categoria, ev.clasificacion, ev.recintoId, ev.aforo.toString(), ev.explicacionDelAforo) }
    var d by remember { mutableStateOf(dInicial) }
    var intento by remember { mutableStateOf(false) }
    val faltas = faltasDeDatos(d)
    fun error(k: String) = if (intento) faltas[k] else null
    HojaDeEdicion(
        titulo = "Datos del evento",
        subtitulo = ev.titulo,
        accion = accion,
        onCerrar = onCerrar,
        hayCambios = d != dInicial,
        alGuardar = {
            intento = true
            if (faltas.isEmpty()) {
                val cuerpo = cuerpoDeDatos(ev, d)
                if (cuerpo.length() == 0) onCerrar()
                else alcance.launch { if (accion.correr { api.guardar(ev.id, cuerpo) }) alGuardado() }
            }
        },
    ) {
        CampoBT(d.titulo, { d = d.copy(titulo = it) }, "Título", error = error("titulo"), relleno = false)
        ChipsDeCategoria(d.categoria, { d = d.copy(categoria = it) })
        CampoBT(d.clasificacion, { d = d.copy(clasificacion = it) }, "Clasificación (opcional)", ayuda = "Por ejemplo A, B, B15 o C.", relleno = false)
        CampoDeTextoLargo(d.descripcion, { d = d.copy(descripcion = it) }, "Descripción", maximoDeLetras = 4000)
        CampoDeRecinto(
            recintos = recintos,
            elegidoId = d.recintoId,
            onElegir = { d = d.copy(recintoId = it.id) },
            error = error("recinto"),
            habilitado = !ev.tieneCompras,
            nota = if (ev.tieneCompras) "Ya hay compras: el recinto no se puede cambiar." else null,
            onAbrirRecintos = onAbrirRecintos,
        )
        CampoBT(
            d.aforo, { d = d.copy(aforo = it.filter { c -> c.isDigit() }.take(6)) }, "Aforo (lugares)",
            error = error("aforo"),
            teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
            relleno = false,
        )
        CampoDeTextoLargo(
            d.explicacionDelAforo, { d = d.copy(explicacionDelAforo = it) }, "Por qué el aforo es ese (opcional)",
            error = error("explicacion"),
            ayuda = "Si lo escribes, mínimo 20 letras. Se le enseña a quien compra.",
            lineasMinimas = 3,
            maximoDeLetras = 500,
        )
    }
}

// ───────────────────────── Horarios ─────────────────────────

@Composable
internal fun HojaHorariosDelEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val hInicial = remember { HorariosParaGuardar(ev.inicioLocal, ev.finLocal, ev.puertasLocal, ev.abreVentaLocal, ev.cierraVentaLocal) }
    var h by remember { mutableStateOf(hInicial) }
    var intento by remember { mutableStateOf(false) }
    val faltas = faltasDeHorarios(h)
    fun error(k: String) = if (intento) faltas[k] else null
    HojaDeEdicion(
        titulo = "Horarios",
        subtitulo = "Hora de ${ev.recintoNombre.ifBlank { "el recinto" }}",
        accion = accion,
        onCerrar = onCerrar,
        hayCambios = h != hInicial,
        alGuardar = {
            intento = true
            if (faltas.isEmpty()) {
                val cuerpo = cuerpoDeHorarios(ev, h)
                if (cuerpo.length() == 0) onCerrar()
                else alcance.launch { if (accion.correr { api.guardar(ev.id, cuerpo) }) alGuardado() }
            }
        },
    ) {
        if (ev.tieneCompras) AvisoAmbar("Ya hay compras: puedes mover la hora, pero no el día. Para cambiar el día y avisar a los compradores, usa Fechas.")
        ev.avisoDeZona?.let { AvisoAmbar(it) }
        CampoDeFecha("Empieza", h.inicio, { h = h.copy(inicio = it) }, error = error("inicio"), zonaHoraria = ev.zonaHoraria)
        CampoDeFecha("Abren puertas", h.puertas, { h = h.copy(puertas = it) }, error = error("puertas"), opcional = true, zonaHoraria = ev.zonaHoraria)
        CampoDeFecha("Termina", h.fin, { h = h.copy(fin = it) }, error = error("fin"), opcional = true, zonaHoraria = ev.zonaHoraria)
        CampoDeFecha("Abre la venta", h.abreVenta, { h = h.copy(abreVenta = it) }, error = error("abreVenta"), opcional = true, zonaHoraria = ev.zonaHoraria, ayuda = "Vacío = se vende en cuanto se publica.")
        CampoDeFecha("Cierra la venta", h.cierraVenta, { h = h.copy(cierraVenta = it) }, error = error("cierraVenta"), opcional = true, zonaHoraria = ev.zonaHoraria, ayuda = "Vacío = se vende hasta que empieza.")
    }
}

// ───────────────────────── Políticas ─────────────────────────

@Composable
internal fun HojaPoliticasDelEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    val pInicial = remember { politicasParaEditar(ev) }
    var p by remember { mutableStateOf(pInicial) }
    var intento by remember { mutableStateOf(false) }
    val faltas = faltasDePoliticas(p, ev.politicas.condicionesDeReembolso)
    fun error(k: String) = if (intento) faltas[k] else null
    HojaDeEdicion(
        titulo = "Políticas",
        subtitulo = "Reventa, transferencia, reembolso y edades",
        accion = accion,
        onCerrar = onCerrar,
        hayCambios = p != pInicial,
        alGuardar = {
            intento = true
            if (faltas.isEmpty()) {
                val cuerpo = cuerpoDePoliticas(ev, p)
                alcance.launch { if (accion.correr { api.guardar(ev.id, cuerpo) }) alGuardado() }
            }
        },
    ) {
        FilaConInterruptor("Se puede revender", "Reventa oficial entre compradores", p.permiteReventa, { p = p.copy(permiteReventa = it) })
        if (p.permiteReventa) {
            CampoBT(
                p.reventaMaximaPct, { p = p.copy(reventaMaximaPct = it) }, "Tope de reventa (% del precio)",
                error = error("reventa"),
                ayuda = "120 = se puede revender hasta a 120 % del precio. Vacío = sin tope propio.",
                teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal),
                relleno = false,
            )
            CampoDeFecha("Reventa hasta", p.limiteDeReventa, { p = p.copy(limiteDeReventa = it) }, error = error("limiteDeReventa"), opcional = true, zonaHoraria = ev.zonaHoraria)
        }
        FilaConInterruptor("Se puede transferir", "Pasar el boleto a otra persona", p.permiteTransferir, { p = p.copy(permiteTransferir = it) })
        if (p.permiteTransferir) {
            CampoDeFecha("Transferir hasta", p.limiteDeTransferencia, { p = p.copy(limiteDeTransferencia = it) }, error = error("limiteDeTransferencia"), opcional = true, zonaHoraria = ev.zonaHoraria)
        }
        FilaConInterruptor("Es reembolsable", "Quien compró puede pedir su dinero", p.reembolsable, { p = p.copy(reembolsable = it) })
        if (p.reembolsable) {
            CampoDeFecha("Reembolso hasta", p.limiteDeReembolso, { p = p.copy(limiteDeReembolso = it) }, error = error("limiteDeReembolso"), opcional = true, zonaHoraria = ev.zonaHoraria)
        }
        CampoDeTextoLargo(
            p.condicionesDeReembolso, { p = p.copy(condicionesDeReembolso = it) }, "Condiciones de reembolso",
            error = error("condicionesDeReembolso"),
            lineasMinimas = 3,
            maximoDeLetras = LETRAS_DE_CONDICIONES.last,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.S)) {
            CampoBT(
                p.edadMinima, { p = p.copy(edadMinima = it.filter { c -> c.isDigit() }.take(2)) }, "Edad mínima",
                modifier = Modifier.weight(1f),
                error = error("edadMinima"),
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Next),
                relleno = false,
            )
            CampoBT(
                p.boletoDesdeEdad, { p = p.copy(boletoDesdeEdad = it.filter { c -> c.isDigit() }.take(2)) }, "Paga desde (años)",
                modifier = Modifier.weight(1f),
                error = error("boletoDesdeEdad"),
                teclado = KeyboardOptions(keyboardType = KeyboardType.Number, imeAction = ImeAction.Done),
                relleno = false,
            )
        }
    }
}

// ───────────────────────── Zonas y precios ─────────────────────────

/** Las zonas del evento con su precio, cupo y vendidos. Tocar una abre su hoja. Agregar zonas nuevas se hace desde el mapa del recinto. */
@Composable
internal fun HojaZonasDelEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    var abierta by remember { mutableStateOf<ZonaEditable?>(null) }
    HojaDeGestion(titulo = "Zonas y precios", subtitulo = ev.titulo, onCerrar = onCerrar) {
        if (ev.zonas.isEmpty()) {
            AvisoAmbar("Este evento todavía no tiene zonas. Se crean al armar el evento o desde el mapa del recinto.")
        } else {
            V4GrupoAdmin(
                filas = ev.zonas.map { z ->
                    DatosFila(
                        titulo = z.nombre,
                        icono = Ph.Ticket,
                        subtitulo = "${FormatoEquipo.entero(z.vendidos)} vendidos de ${FormatoEquipo.entero(z.cupo)}" + if (!z.aLaVenta) " · en pausa" else "",
                        valor = FormatoEquipo.pesos(z.precio),
                        onClick = { abierta = z },
                    )
                },
            )
        }
        Texto("Para agregar zonas nuevas o cambiar sus cupos usa el mapa del recinto.", tam = 14.sp, color = piel.tintaSuave)
    }
    abierta?.let { z ->
        HojaDeUnaZona(api, ev, z, alSinSesion, alGuardado = { abierta = null; alGuardado() }, onCerrar = { abierta = null })
    }
}

@Composable
private fun HojaDeUnaZona(
    api: AdminEventosApi,
    ev: EventoEditable,
    zona: ZonaEditable,
    alSinSesion: () -> Unit,
    alGuardado: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, zona.id)
    val zInicial = remember { ZonaParaGuardar(zona.nombre, FormatoNumero.sinCerosDeMas(zona.precio), zona.aLaVenta) }
    var z by remember { mutableStateOf(zInicial) }
    var intento by remember { mutableStateOf(false) }
    val falta = faltaDeZona(z)
    val cambios = cambiosDeZona(zona, z)
    HojaDeEdicion(
        titulo = zona.nombre,
        subtitulo = "${FormatoEquipo.entero(zona.vendidos)} vendidos · ${FormatoEquipo.entero(zona.restantes)} disponibles",
        accion = accion,
        onCerrar = onCerrar,
        hayCambios = z != zInicial,
        alGuardar = {
            intento = true
            if (falta == null) {
                val cuerpo = cuerpoDeZona(zona, z)
                if (cuerpo.length() == 0) onCerrar()
                else alcance.launch { if (accion.correr { api.guardarZona(ev.id, zona.id, cuerpo) }) alGuardado() }
            }
        },
    ) {
        CampoBT(z.nombre, { z = z.copy(nombre = it) }, "Nombre", error = if (intento && z.nombre.isBlank()) falta else null, relleno = false)
        CampoBT(
            z.precio, { z = z.copy(precio = it) }, "Precio (MXN)",
            error = if (intento && z.nombre.isNotBlank()) falta else null,
            teclado = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
            relleno = false,
        )
        FilaConInterruptor("A la venta", if (z.aLaVenta) "Se puede comprar" else "En pausa: nadie la puede comprar", z.aLaVenta, { z = z.copy(aLaVenta = it) })
        if (cambios.isNotEmpty()) {
            Carta {
                Texto("Vas a cambiar", tam = 14.sp, color = piel.tintaSuave)
                cambios.forEach { Texto("• $it", peso = FontWeight.Medium) }
                if (zona.vendidos > 0 && FormatoNumero.leer(z.precio)?.let { it != zona.precio } == true) {
                    Divisor()
                    Texto("Ya se vendieron ${FormatoEquipo.entero(zona.vendidos)}: esos boletos conservan el precio con el que se compraron.", tam = 14.sp, color = piel.tintaSuave)
                }
            }
        }
    }
}
