package mx.boletera.mobile.ui.admin.eventos

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import mx.boletera.mobile.data.AdminEventosApi
import mx.boletera.mobile.data.ArregloDePublicacion
import mx.boletera.mobile.data.EventoEditable
import mx.boletera.mobile.data.FechaLocal
import mx.boletera.mobile.data.FormatoEquipo
import mx.boletera.mobile.data.ListaDePublicacion
import mx.boletera.mobile.data.etiquetaDeCategoria
import mx.boletera.mobile.data.etiquetaDeEstadoDeEvento
import mx.boletera.mobile.ui.LocalPiel
import mx.boletera.mobile.ui.admin.AvisoAmbar
import mx.boletera.mobile.ui.admin.Carta
import mx.boletera.mobile.ui.admin.Cifra
import mx.boletera.mobile.ui.admin.EstadoCarga
import mx.boletera.mobile.ui.admin.EstadoError
import mx.boletera.mobile.ui.admin.Esqueleto
import mx.boletera.mobile.ui.admin.Etiquetita
import mx.boletera.mobile.ui.admin.PosterDeEvento
import mx.boletera.mobile.ui.admin.PullTodo
import mx.boletera.mobile.ui.admin.Texto
import mx.boletera.mobile.ui.admin.colorDeEstado
import mx.boletera.mobile.ui.admin.rememberCarga
import mx.boletera.mobile.ui.comun.AvisoBT
import mx.boletera.mobile.ui.comun.BotonBT
import mx.boletera.mobile.ui.comun.DatosFila
import mx.boletera.mobile.ui.comun.Esp
import mx.boletera.mobile.ui.comun.EstiloBoton
import mx.boletera.mobile.ui.comun.GrupoBT
import mx.boletera.mobile.ui.comun.Ph
import mx.boletera.mobile.ui.comun.Radio
import mx.boletera.mobile.ui.comun.TopBarBT

/** Cada hoja que se puede abrir de un evento. El detalle abre esta pantalla directo en la que toca (publicar, duplicar, cancelar). */
internal enum class SeccionDeEdicion { DATOS, HORARIOS, POLITICAS, ZONAS, FASES, TIPOS, ARTISTAS, CANALES, POSTER, PUBLICAR, DUPLICAR, CANCELAR }

/**
 * Editar un evento por secciones, a pantalla completa. Arriba, quién es y en qué estado está; luego lo que falta para publicarlo;
 * y las secciones en filas de 56 dp, cada una con su hoja. Un evento cancelado o terminado solo se consulta; uno con compras no deja
 * mover el recinto ni el día de inicio. Todo lo que se guarda vuelve a leer el evento del servidor.
 */
@Composable
internal fun EditarEventoPantalla(
    api: AdminEventosApi,
    eventoId: String,
    abrirAlInicio: SeccionDeEdicion?,
    alSinSesion: () -> Unit,
    alCerrar: () -> Unit,
    alCambiar: () -> Unit,
    alAbrirCopia: (String) -> Unit,
    onAbrirRecintos: (() -> Unit)? = null,
    /** Sube cada vez que se vuelve de Recintos: se lee otra vez el evento, su revisión de publicación y la lista de recintos. */
    refrescoDeRecintos: Int = 0,
) {
    val piel = LocalPiel.current
    val alcance = rememberCoroutineScope()
    var hoja by rememberSaveable { mutableStateOf(abrirAlInicio) }
    var sinPantallaDeMapas by remember { mutableStateOf(false) }
    val evento = rememberCarga("editar-$eventoId", 0L, alSinSesion) { api.evento(eventoId) }
    val publicacion = rememberCarga("estado-publicacion-$eventoId", 0L, alSinSesion) { api.listaDePublicacion(eventoId) }
    val recintos = rememberCarga("recintos", 0L, alSinSesion) { api.recintos() }

    LaunchedEffect(refrescoDeRecintos) {
        if (refrescoDeRecintos > 0) {
            recintos.cargar()
            evento.cargar()
            publicacion.cargar()
        }
    }

    val refrescar: () -> Unit = {
        alcance.launch { evento.cargar(); publicacion.cargar() }
        alCambiar()
    }
    val cerrarHoja = { hoja = null }
    val guardado = { hoja = null; refrescar() }

    Column(Modifier.fillMaxSize().background(piel.fondo)) {
        val ev = (evento.estado as? EstadoCarga.Listo)?.dato
        TopBarBT("Editar evento", subtitulo = ev?.titulo, onAtras = alCerrar)
        PullTodo(
            refrescando = evento.refrescando,
            alJalar = { alcance.launch { evento.cargar(conIndicador = true); publicacion.cargar() } },
            modifier = Modifier.weight(1f).fillMaxWidth(),
        ) {
            Column(
                Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(horizontal = Esp.Margen, vertical = Esp.S),
                verticalArrangement = Arrangement.spacedBy(Esp.M),
            ) {
                when (val e = evento.estado) {
                    EstadoCarga.Cargando -> {
                        Esqueleto(Modifier.fillMaxWidth().height(128.dp), RoundedCornerShape(Radio.Tarjeta))
                        Esqueleto(Modifier.fillMaxWidth().height(96.dp), RoundedCornerShape(Radio.Tarjeta))
                        Esqueleto(Modifier.fillMaxWidth().height(224.dp), RoundedCornerShape(Radio.Tarjeta))
                    }

                    is EstadoCarga.Fallo -> EstadoError(e.error, alReintentar = { alcance.launch { evento.cargar() } })

                    is EstadoCarga.Listo -> {
                        val datos = e.dato
                        e.aviso?.let { mx.boletera.mobile.ui.admin.AvisoDeActualizacion(it, e.actualizadoMs) }
                        EncabezadoDelEvento(datos)
                        if (!datos.sePuedeEditar) {
                            AvisoAmbar(
                                (if (datos.estado == "CANCELLED") "Este evento está cancelado" else "Este evento ya terminó") +
                                    ": solo se puede consultar o duplicar.",
                            )
                        } else if (datos.tieneCompras) {
                            AvisoAmbar("Ya tiene compras: el recinto y el día de inicio no se pueden cambiar.")
                        }
                        if (datos.sePuedeEditar) {
                            TarjetaDePublicacion(
                                datos,
                                publicacion.estado,
                                alToque = { hoja = SeccionDeEdicion.PUBLICAR },
                                alReintentar = { alcance.launch { publicacion.cargar() } },
                            )
                            GrupoBT(
                                titulo = "Evento",
                                filas = listOf(
                                    DatosFila("Datos", Ph.FileText, "${etiquetaDeCategoria(datos.categoria)} · aforo ${FormatoEquipo.entero(datos.aforo)}", onClick = { hoja = SeccionDeEdicion.DATOS }),
                                    DatosFila("Horarios", Ph.Clock, FechaLocal.etiqueta(datos.inicioLocal).ifBlank { "Sin fecha" }, onClick = { hoja = SeccionDeEdicion.HORARIOS }),
                                    DatosFila("Políticas", Ph.ShieldCheck, "Reventa, transferencia, reembolso y edades", onClick = { hoja = SeccionDeEdicion.POLITICAS }),
                                    DatosFila("Arte del evento", Ph.Sparkle, "El cartel que ve la gente", onClick = { hoja = SeccionDeEdicion.POSTER }),
                                ) + listOfNotNull(
                                    onAbrirRecintos?.let { DatosFila("Mapa del recinto", Ph.MapTrifold, "Ver o editar el mapa y los lugares", onClick = it) },
                                ),
                            )
                            GrupoBT(
                                titulo = "Venta",
                                filas = listOf(
                                    DatosFila("Zonas y precios", Ph.Ticket, "Nombre, precio y pausa de cada zona", valor = datos.zonas.size.takeIf { it > 0 }?.let { "$it" }, onClick = { hoja = SeccionDeEdicion.ZONAS }),
                                    DatosFila("Fases de venta", Ph.Timer, "Preventa, socios y venta general", onClick = { hoja = SeccionDeEdicion.FASES }),
                                    DatosFila("Tipos de comprador", Ph.IdentificationCard, "Niño, INAPAM, estudiante…", onClick = { hoja = SeccionDeEdicion.TIPOS }),
                                    DatosFila("Canales de venta", Ph.Storefront, datos.canales?.texto ?: "Sin repartir", onClick = { hoja = SeccionDeEdicion.CANALES }),
                                    DatosFila("Artistas", Ph.MicrophoneStage, "Quién se presenta y en qué orden", onClick = { hoja = SeccionDeEdicion.ARTISTAS }),
                                ),
                            )
                        }
                        GrupoBT(
                            titulo = "Más",
                            filas = buildList {
                                add(DatosFila("Duplicar evento", Ph.Copy, "Una copia en otra fecha", onClick = { hoja = SeccionDeEdicion.DUPLICAR }))
                                if (datos.sePuedeEditar) {
                                    add(DatosFila("Cancelar evento", Ph.CalendarX, "Devuelve el dinero de todas las órdenes", peligro = true, onClick = { hoja = SeccionDeEdicion.CANCELAR }))
                                }
                            },
                        )
                    }
                }
            }
        }
    }

    val ev = (evento.estado as? EstadoCarga.Listo)?.dato
    if (ev != null) {
        when (hoja) {
            SeccionDeEdicion.DATOS -> HojaDatosDelEvento(api, ev, recintos, onAbrirRecintos, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.HORARIOS -> HojaHorariosDelEvento(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.POLITICAS -> HojaPoliticasDelEvento(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.ZONAS -> HojaZonasDelEvento(api, ev, alSinSesion, alGuardado = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.FASES -> HojaFasesDeVenta(api, ev, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.TIPOS -> HojaTiposDeComprador(api, ev, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.ARTISTAS -> HojaArtistasDelEvento(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.CANALES -> HojaCanalesDeVenta(api, ev, alSinSesion, alGuardado = guardado, onCerrar = cerrarHoja)
            SeccionDeEdicion.POSTER -> HojaDePoster(api, ev.id, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            SeccionDeEdicion.PUBLICAR -> HojaPublicarEvento(
                api = api,
                ev = ev,
                alSinSesion = alSinSesion,
                alCambiar = refrescar,
                alArreglar = { arreglo ->
                    when (arreglo) {
                        ArregloDePublicacion.HORARIOS -> hoja = SeccionDeEdicion.HORARIOS
                        ArregloDePublicacion.CANALES -> hoja = SeccionDeEdicion.CANALES
                        ArregloDePublicacion.POSTER -> hoja = SeccionDeEdicion.POSTER
                        ArregloDePublicacion.ZONAS -> hoja = SeccionDeEdicion.ZONAS
                        ArregloDePublicacion.DATOS -> hoja = SeccionDeEdicion.DATOS
                        ArregloDePublicacion.MAPA -> if (onAbrirRecintos != null) { hoja = null; onAbrirRecintos() } else sinPantallaDeMapas = true
                        ArregloDePublicacion.IGUALAR_AFORO, ArregloDePublicacion.NINGUNO -> Unit
                    }
                },
                onCerrar = cerrarHoja,
            )
            SeccionDeEdicion.DUPLICAR -> HojaDuplicarEvento(api, ev, alSinSesion, alDuplicado = { nuevo -> hoja = null; alCambiar(); alAbrirCopia(nuevo) }, onCerrar = cerrarHoja)
            SeccionDeEdicion.CANCELAR -> HojaCancelarEvento(api, ev, alSinSesion, alCambiar = refrescar, onCerrar = cerrarHoja)
            null -> Unit
        }
    }
    if (sinPantallaDeMapas) {
        AvisoBT(
            titulo = "El mapa del recinto",
            mensaje = "El mapa se crea y se publica desde Recintos, en el panel web. En la app todavía no se edita.",
            onEntendido = { sinPantallaDeMapas = false },
        )
    }
}

@Composable
private fun EncabezadoDelEvento(ev: EventoEditable) {
    val piel = LocalPiel.current
    Carta {
        Row(horizontalArrangement = Arrangement.spacedBy(Esp.M)) {
            PosterDeEvento(url = ev.imagen, titulo = ev.titulo, empieza = ev.inicioIso, ancho = 88.dp)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(Esp.Mini)) {
                Etiquetita(etiquetaDeEstadoDeEvento(ev.estado), colorDeEstado(ev.estado))
                Cifra(ev.titulo, 22.sp, piel.tinta, maxLineas = 3, peso = FontWeight.SemiBold)
                Texto(FechaLocal.etiqueta(ev.inicioLocal).ifBlank { "Sin fecha" }, tam = 14.sp, color = piel.tintaSuave, tabular = true)
                Texto(ev.recintoNombre.ifBlank { "Sin recinto" }, tam = 14.sp, color = piel.tintaSuave, maxLineas = 2)
                Texto(
                    "${FormatoEquipo.entero(ev.vendidos)} vendidos de ${FormatoEquipo.entero(ev.boletos.takeIf { it > 0 } ?: ev.aforo)}",
                    tam = 14.sp,
                    color = piel.tintaSuave,
                    tabular = true,
                )
            }
        }
    }
}

/**
 * Lo que falta para publicar, en una tarjeta que se toca: borrador = botón principal; ya publicado = repaso. «Revisando…» solo
 * mientras la revisión se lee: si falla dice que no pudo y deja reintentar, no se queda girando para siempre.
 */
@Composable
private fun TarjetaDePublicacion(ev: EventoEditable, estado: EstadoCarga<ListaDePublicacion>, alToque: () -> Unit, alReintentar: () -> Unit) {
    val piel = LocalPiel.current
    val lista = (estado as? EstadoCarga.Listo)?.dato
    val fallo = estado as? EstadoCarga.Fallo
    val color = when {
        fallo != null -> piel.aviso
        lista == null -> piel.tintaSuave
        lista.bloqueos > 0 -> piel.peligro
        lista.avisos > 0 -> piel.aviso
        else -> piel.exito
    }
    Carta {
        Texto(if (ev.esBorrador) "Publicación" else "Revisión del evento", tam = 14.sp, color = piel.tintaSuave)
        Texto(lista?.resumen ?: if (fallo != null) "No pude revisar lo que falta" else "Revisando…", tam = 18.sp, peso = FontWeight.SemiBold, color = color)
        if (fallo != null) Texto(fallo.error.mensaje, tam = 14.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.Mini))
        if (ev.esBorrador) {
            Texto("Mientras sea borrador, nadie lo ve ni puede comprar.", tam = 14.sp, color = piel.tintaSuave, modifier = Modifier.padding(top = Esp.Mini))
        }
        BotonBT(
            if (ev.esBorrador) "Revisar y publicar" else "Ver la revisión",
            alToque,
            Modifier.padding(top = Esp.M),
            estilo = if (ev.esBorrador) EstiloBoton.Primario else EstiloBoton.Secundario,
            icono = if (ev.esBorrador) Ph.Broadcast else Ph.ShieldCheck,
        )
        if (fallo != null) BotonBT("Volver a revisar", alReintentar, Modifier.padding(top = Esp.S), estilo = EstiloBoton.Texto)
    }
}
