package mx.boletera.mobile.ui.taquilla

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import mx.boletera.mobile.data.CargaPersonal
import mx.boletera.mobile.data.Impresora
import mx.boletera.mobile.data.ImpresoraRed
import mx.boletera.mobile.data.ResultadoDeImpresion
import mx.boletera.mobile.data.ServidorDeImpresion
import mx.boletera.mobile.data.TipoDeImpresion
import mx.boletera.mobile.data.TipoDeImpresora
import mx.boletera.mobile.data.TipoErrorPersonal
import mx.boletera.mobile.data.errorParaPersonal
import mx.boletera.mobile.data.rutaInexistente
import java.util.UUID

/** En qué va la impresión que se pidió. */
sealed interface PasoDeImpresion {
    data object Nada : PasoDeImpresion
    data object Imprimiendo : PasoDeImpresion
    data class Salio(val aviso: String?) : PasoDeImpresion

    /** No salió nada: se puede reintentar sin sacar dos papeles. */
    data class NoSalio(val mensaje: String) : PasoDeImpresion

    /** Pudo salir algo: el cajero mira el papel antes de volver a imprimir. */
    data class Duda(val mensaje: String) : PasoDeImpresion
}

/** La venta cuyos boletos se quieren en papel. */
data class OrdenParaImprimir(val id: String, val boletos: Int)

/** Imprimir en la impresora del Wi-Fi y administrar las impresoras. Vive en `TaquillaViewModel`: cerrar la hoja no corta el papel. */
class ImpresionEstado(
    private val scope: CoroutineScope,
    private val servidor: ServidorDeImpresion,
    private val red: ImpresoraRed,
    /** La última impresora que usó este teléfono: cada caja tiene la suya al lado. */
    private val recordada: () -> String?,
    private val recordar: (String) -> Unit,
    private val alVencerSesion: () -> Unit,
) {
    var impresoras by mutableStateOf<CargaPersonal<List<Impresora>>>(CargaPersonal.Cargando)
        private set
    var tipos by mutableStateOf<List<TipoDeImpresora>>(emptyList())
        private set
    /** El servidor instalado todavía no sabe imprimir: solo se avisa, sin «Reintentar» ni «Agregar impresora». */
    var faltaEnServidor by mutableStateOf(false)
        private set
    var elegidaId by mutableStateOf<String?>(null)
        private set
    var orden by mutableStateOf<OrdenParaImprimir?>(null)
        private set
    var paso by mutableStateOf<PasoDeImpresion>(PasoDeImpresion.Nada)
        private set

    /** Cuántas veces salió ya el papel de esta venta: con una o más, el siguiente dice REIMPRESIÓN. */
    var veces by mutableIntStateOf(0)
        private set
    var guardando by mutableStateOf(false)
        private set
    var errorAlGuardar by mutableStateOf<String?>(null)
        private set

    /** La llave de cada papel que todavía no sale; con la misma, el servidor no lo cuenta dos veces. */
    private val llaves = mutableMapOf<String, String>()

    val disponibles: List<Impresora>
        get() = (impresoras as? CargaPersonal.Listo)?.datos.orEmpty().filter { it.activa }
    val elegida: Impresora? get() = disponibles.firstOrNull { it.id == elegidaId } ?: disponibles.firstOrNull()
    val imprimiendo: Boolean get() = paso == PasoDeImpresion.Imprimiendo

    /** Abre la hoja de una venta, o la de administrar impresoras si `para` es null. */
    fun abrir(para: OrdenParaImprimir?) {
        // Un papel sigue saliendo: su aviso no se pisa al volver a abrir la hoja.
        if (!imprimiendo) paso = PasoDeImpresion.Nada
        orden = para
        errorAlGuardar = null
        veces = 0
        cargar()
        if (para != null) scope.launch {
            // Solo cambia el texto del botón; el papel lo marca el servidor aunque esto falle.
            val n = intentar { servidor.vecesImpresa(para.id) } ?: return@launch
            if (orden?.id == para.id) veces = maxOf(veces, n)
        }
    }

    fun cargar() {
        if (impresoras !is CargaPersonal.Listo) impresoras = CargaPersonal.Cargando
        scope.launch {
            impresoras = try {
                val lista = servidor.impresoras()
                elegidaId = elegidaId?.takeIf { id -> lista.any { it.id == id } } ?: recordada()
                faltaEnServidor = false
                CargaPersonal.Listo(lista)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                faltaEnServidor = rutaInexistente(e)
                CargaPersonal.Falla(errorDe(e, "No pudimos cargar las impresoras."))
            }
        }
    }

    fun cargarTipos() {
        if (tipos.isEmpty()) scope.launch {
            try {
                tipos = servidor.tipos()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorAlGuardar = errorDe(e, "No pudimos cargar los tipos de impresora.").mensaje
            }
        }
    }

    fun elegir(id: String) {
        if (imprimiendo) return
        elegidaId = id
        recordar(id)
        paso = PasoDeImpresion.Nada
    }

    fun imprimir() {
        val venta = orden ?: return
        elegida?.let { mandar(TipoDeImpresion.BOLETOS, it, venta) }
    }

    fun probar(impresora: Impresora) = mandar(TipoDeImpresion.PRUEBA, impresora, null)

    private fun mandar(tipo: TipoDeImpresion, impresora: Impresora, venta: OrdenParaImprimir?) {
        if (imprimiendo) return
        paso = PasoDeImpresion.Imprimiendo
        val clave = "${venta?.id}|${impresora.id}"
        val llave = llaves.getOrPut(clave) { UUID.randomUUID().toString() }
        scope.launch {
            val trabajo = try {
                servidor.preparar(llave, tipo, impresora.id, venta?.id)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                paso = PasoDeImpresion.NoSalio(errorDe(e, "No pudimos preparar la impresión.").mensaje)
                return@launch
            }
            // Ya con los bytes en la mano se termina y se avisa, aunque la pantalla se cierre a la mitad.
            withContext(NonCancellable) {
                val datos = trabajo.datos
                val host = trabajo.host
                if (datos == null || host == null) {
                    llaves.remove(clave)
                    paso = if (trabajo.estado == "IMPRESA") PasoDeImpresion.Salio(null)
                    else PasoDeImpresion.Duda("Este papel pudo haber salido antes. Revisa la impresora.")
                    return@withContext
                }
                val r = red.mandar(host, trabajo.puerto, datos, trabajo.consultaEstado, trabajo.boletos)
                if (r is ResultadoDeImpresion.Fallo) {
                    // Primero lo sabe el servidor: si el reintento le ganara a este aviso, el papel bueno quedaría como fallido.
                    intentar { servidor.avisar(trabajo, r) }
                    paso = PasoDeImpresion.NoSalio(r.detalle.orEmpty())
                    return@withContext
                }
                llaves.remove(clave)
                if (venta != null && venta.id == orden?.id) veces++
                paso = if (r is ResultadoDeImpresion.Incierta) PasoDeImpresion.Duda(r.detalle.orEmpty())
                else PasoDeImpresion.Salio(r.detalle)
                // Si el aviso nunca llega, el servidor ya cuenta el papel como posible y el siguiente sale como reimpresión.
                for (espera in listOf(2_000L, 6_000L, 0L)) {
                    if (intentar { servidor.avisar(trabajo, r) } != null) break
                    delay(espera)
                }
            }
        }
    }

    // ── Administrar ──

    fun guardar(id: String?, nombre: String, host: String, puerto: Int, perfil: String, alGuardar: () -> Unit) =
        cambiar("No pudimos guardar la impresora.", alGuardar) {
            val guardada = servidor.guardar(id, nombre.trim(), host, puerto, perfil)
            // Se acaba de instalar junto a este teléfono: es la que va a usar.
            if (id == null) {
                elegidaId = guardada.id
                recordar(guardada.id)
            }
        }

    fun hacerPredeterminada(id: String) =
        cambiar("No pudimos cambiar la predeterminada.", {}) { servidor.hacerPredeterminada(id) }

    fun quitar(id: String, alQuitar: () -> Unit) =
        cambiar("No pudimos quitar la impresora.", alQuitar) { servidor.quitar(id) }

    fun olvidarError() {
        errorAlGuardar = null
        if (!imprimiendo) paso = PasoDeImpresion.Nada
    }

    private fun cambiar(porOmision: String, alTerminar: () -> Unit, accion: suspend () -> Unit) {
        if (guardando) return
        guardando = true
        errorAlGuardar = null
        scope.launch {
            try {
                accion()
                cargar()
                alTerminar()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                errorAlGuardar = errorDe(e, porOmision).mensaje
            } finally {
                guardando = false
            }
        }
    }

    private suspend fun <T : Any> intentar(accion: suspend () -> T): T? =
        try {
            accion()
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            null
        }

    private fun errorDe(e: Exception, porOmision: String) = errorParaPersonal(e, porOmision).also {
        if (it.tipo == TipoErrorPersonal.SESION_VENCIDA) alVencerSesion()
    }
}
