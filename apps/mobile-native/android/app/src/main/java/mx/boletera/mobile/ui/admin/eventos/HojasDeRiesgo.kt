package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ProyeccionDeCancelacion
import mx.boletera.mobile.data.ResultadoDeCancelacion
import mx.boletera.mobile.data.confirmaElNombre
import mx.boletera.mobile.data.cuerpoDeDuplicado
import mx.boletera.mobile.data.faltaDeDuplicado
import mx.boletera.mobile.data.faltaParaProyectarCancelacion
import mx.boletera.mobile.data.tituloDeCopia
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.ChipFiltro
import mx.boletera.mobile.ui.admin.Divisor
import mx.boletera.mobile.ui.admin.FilaDato
import mx.boletera.mobile.ui.admin.FilaDeChips
import mx.boletera.mobile.ui.admin.HojaDeGestion
import mx.boletera.mobile.ui.admin.MensajesDeAccion
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.rememberAccionEnHoja
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.CampoBT
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.Ph

/** Las dos acciones que no se deshacen a la ligera: duplicar (crea otro evento) y cancelar (devuelve el dinero de todas las órdenes). */

// ───────────────────────── Duplicar ─────────────────────────

@Composable
internal fun HojaDuplicarEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alDuplicado: (String) -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, ev.id)
    var inicio by remember { mutableStateOf(FechaLocal.sumarDias(ev.inicioLocal, 7).orEmpty()) }
    var titulo by remember { mutableStateOf(tituloDeCopia(ev.titulo)) }
    var intento by remember { mutableStateOf(false) }
    val ahora = FechaLocal.ahoraEn(System.currentTimeMillis(), ev.zonaHoraria)
    val falta = faltaDeDuplicado(inicio, titulo, ahora)
    HojaDeEdicion(
        titulo = "Duplicar evento",
        subtitulo = ev.titulo,
        accion = accion,
        onCerrar = onCerrar,
        textoGuardar = "Crear la copia",
        alGuardar = {
            intento = true
            if (falta == null) {
                alcance.launch {
                    var nuevo = ""
                    if (accion.correr { nuevo = api.duplicar(ev.id, cuerpoDeDuplicado(inicio, titulo, ev.zonaHoraria)) } && nuevo.isNotBlank()) alDuplicado(nuevo)
                }
            }
        },
    ) {
        Texto(
            "Copia las zonas, los precios, las fases, los artistas y los tipos de comprador, y recorre todos los horarios a la fecha nueva. No copia ventas ni boletos.",
            color = piel.tintaSuave,
        )
        CampoDeFecha("Fecha de la copia", inicio, { inicio = it }, error = if (intento && !FechaLocal.esValida(inicio) || intento && falta?.contains("pasó") == true) falta else null, zonaHoraria = ev.zonaHoraria)
        CampoBT(titulo, { titulo = it }, "Título de la copia", error = if (intento && falta?.contains("título") == true) falta else null, relleno = false)
    }
}

// ───────────────────────── Cancelar ─────────────────────────

private enum class PasoDeCancelar { MOTIVO, IMPACTO, HECHO }

/**
 * Cancelar un evento en tres pasos, sin atajos: el motivo y de quién es la causa; el impacto calculado (todavía no pasa nada);
 * y, para hacerlo de verdad, escribir el nombre del evento. Al terminar dice cuántas órdenes se devolvieron y cuáles fallaron.
 */
@Composable
internal fun HojaCancelarEvento(
    api: AdminEventosApi,
    ev: EventoEditable,
    alSinSesion: () -> Unit,
    alCambiar: () -> Unit,
    onCerrar: () -> Unit,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    val accion = rememberAccionEnHoja(alSinSesion, "cancelar-${ev.id}")
    var paso by remember { mutableStateOf(PasoDeCancelar.MOTIVO) }
    var motivo by remember { mutableStateOf("") }
    var imputable by remember { mutableStateOf<Boolean?>(null) }
    var justificacion by remember { mutableStateOf("") }
    var proyeccion by remember { mutableStateOf<ProyeccionDeCancelacion?>(null) }
    var resultado by remember { mutableStateOf<ResultadoDeCancelacion?>(null) }
    var escrito by remember { mutableStateOf("") }
    var intento by remember { mutableStateOf(false) }
    val falta = faltaParaProyectarCancelacion(motivo, imputable, justificacion)

    HojaDeGestion(
        titulo = if (paso == PasoDeCancelar.HECHO) "Evento cancelado" else "Cancelar evento",
        subtitulo = ev.titulo,
        onCerrar = onCerrar,
        textoCerrar = if (paso == PasoDeCancelar.HECHO) "Listo" else "No cancelar",
        fija = when (paso) {
            PasoDeCancelar.MOTIVO -> {
                {
                    MensajesDeAccion(accion)
                    BotonBT(
                        "Calcular el impacto",
                        {
                            intento = true
                            if (falta == null) {
                                alcance.launch {
                                    if (accion.correr { proyeccion = api.proyectarCancelacion(ev.id, motivo, imputable == true, justificacion) }) paso = PasoDeCancelar.IMPACTO
                                }
                            }
                        },
                        cargando = accion.trabajando,
                        icono = Ph.ChartBar,
                    )
                }
            }

            PasoDeCancelar.IMPACTO -> {
                {
                    MensajesDeAccion(accion)
                    BotonBT(
                        "Cancelar el evento y devolver el dinero",
                        {
                            intento = true
                            if (confirmaElNombre(escrito, ev.titulo)) {
                                alcance.launch {
                                    if (accion.correr { resultado = api.cancelar(ev.id, motivo, imputable == true, justificacion) }) {
                                        paso = PasoDeCancelar.HECHO
                                        alCambiar()
                                    }
                                }
                            }
                        },
                        cargando = accion.trabajando,
                        peligro = true,
                        icono = Ph.CalendarX,
                    )
                }
            }

            PasoDeCancelar.HECHO -> null
        },
    ) {
        when (paso) {
            PasoDeCancelar.MOTIVO -> {
                AvisoAmbar("Cancelar un evento cancela los boletos y devuelve el dinero de todas las órdenes pagadas. No se puede deshacer.")
                CampoDeTextoLargo(
                    motivo, { motivo = it }, "Motivo de la cancelación",
                    error = if (intento && motivo.trim().length < 10) falta else null,
                    ayuda = "Lo leen los compradores. Mínimo 10 letras.",
                    lineasMinimas = 3,
                    maximoDeLetras = 500,
                )
                Texto("¿De quién es la causa?", tam = 14.sp, color = piel.tintaSuave)
                FilaDeChips(envolver = true) {
                    ChipFiltro("Del organizador", activo = imputable == true, onClick = { imputable = true })
                    ChipFiltro("Causa ajena", activo = imputable == false, onClick = { imputable = false })
                }
                when (imputable) {
                    true -> Texto("Se devuelve todo y, además, se paga una bonificación del 20 % a cada comprador (LFPC, art. 92 Bis).", tam = 14.sp, color = piel.tintaSuave)
                    false -> CampoDeTextoLargo(
                        justificacion, { justificacion = it }, "Explica la causa ajena",
                        error = if (intento && motivo.trim().length >= 10 && imputable == false && justificacion.trim().length < 10) falta else null,
                        ayuda = "Un aviso de autoridad, un permiso, el clima. Mínimo 10 letras.",
                        lineasMinimas = 3,
                        maximoDeLetras = 500,
                    )
                    null -> if (intento) Texto("Elige de quién es la causa.", tam = 14.sp, color = piel.peligro, peso = FontWeight.SemiBold)
                }
            }

            PasoDeCancelar.IMPACTO -> {
                val p = proyeccion
                if (p != null) {
                    Carta {
                        Texto("Esto es lo que pasaría", tam = 14.sp, color = piel.tintaSuave)
                        FilaDato("Órdenes que se devuelven", FormatoEquipo.entero(p.ordenes))
                        FilaDato("Dinero que se devuelve", FormatoEquipo.pesos(p.aDevolver, 2))
                        if (p.bonificacion > 0) FilaDato("Bonificación a compradores", FormatoEquipo.pesos(p.bonificacion, 2))
                        Divisor()
                        FilaDato("Total", FormatoEquipo.pesos(p.total, 2), fuerte = true)
                    }
                    if (p.ordenes == 0) {
                        Texto("No hay órdenes pagadas: solo se cancela el evento.", tam = 14.sp, color = piel.tintaSuave)
                    }
                }
                Texto("Todavía no se cancela nada. Para hacerlo de verdad escribe el nombre del evento:", color = piel.tintaSuave)
                CampoBT(
                    escrito, { escrito = it }, "Nombre del evento",
                    ayuda = ev.titulo,
                    error = if (intento && !confirmaElNombre(escrito, ev.titulo)) "Escribe el nombre exacto del evento." else null,
                    relleno = false,
                )
                BotonBT("Cambiar el motivo", { paso = PasoDeCancelar.MOTIVO; escrito = ""; intento = false; accion.limpiar() }, estilo = EstiloBoton.Texto, anchoCompleto = false)
            }

            PasoDeCancelar.HECHO -> {
                val r = resultado
                if (r != null) {
                    Carta {
                        FilaDato("Órdenes devueltas", "${FormatoEquipo.entero(r.reembolsadas)} de ${FormatoEquipo.entero(r.ordenes)}")
                        FilaDato("Dinero devuelto", FormatoEquipo.pesos(r.devuelto, 2))
                        if (r.bonificacion > 0) FilaDato("Bonificación", FormatoEquipo.pesos(r.bonificacion, 2))
                    }
                    if (r.fallidas.isNotEmpty()) {
                        AvisoAmbar("${r.fallidas.size} órdenes no se pudieron devolver. Revísalas en Órdenes y vuelve a intentarlo:")
                        r.fallidas.forEach { Texto("• $it", tam = 14.sp, color = piel.tintaSuave) }
                    }
                }
            }
        }
    }
}
