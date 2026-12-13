package mx.boletera.mobile.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/**
 * Cuándo se borran la lista de la puerta y sus claves: al cerrar la función, al vencer `expiresAt`, al cerrar sesión,
 * al eliminar la cuenta, al bajar otra función o una lista sin claves. Y qué NO se borra: lo escaneado sin señal
 * que todavía no llega al servidor.
 */
class PuertaBorradoTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val ahora = 1_800_000_000_000L
    private val vence = ahora + 3_600_000L

    private fun entradas() = sequenceOf(
        EntradaManifiesto("t1", usado = false, huella = "aa", claveFirma = "CLAVE-SECRETA-1"),
        EntradaManifiesto("t2", usado = true, huella = "bb", claveFirma = "CLAVE-SECRETA-2"),
    )

    private fun metaConClaves(vence: Long = this.vence) = MetaManifiesto("ev1", null, ahora, 2, true, clavesVencenMs = vence)
    private fun metaSinClaves() = MetaManifiesto("ev1", null, ahora, 2, true, sinClavesMotivo = "NOT_EVENT_DAY")

    private fun almacen(nombre: String = "ev1") = AlmacenSinRed(File(tmp.root, nombre))
    private fun archivos(a: String = "ev1") = File(tmp.root, a).list()?.toSet().orEmpty()

    private fun escaneo(id: String = "t1") = EscaneoLocal(ahora, id, ModoPuerta.ENTRADA)

    // ── Qué se guarda ──

    @Test
    fun conVencimientoLaListaGuardaLasClaves() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        val lista = a.cargarLista()
        assertEquals("CLAVE-SECRETA-1", lista["t1"]?.claveFirma)
        assertEquals("CLAVE-SECRETA-2", lista["t2"]?.claveFirma)
        assertEquals(vence, a.meta()?.clavesVencenMs)
    }

    @Test
    fun sinVencimientoNingunaClaveSeEscribeEnElDisco() {
        val a = almacen()
        a.guardarLista(entradas(), metaSinClaves())
        val texto = File(tmp.root, "ev1/lista.txt").readText()
        assertFalse(texto.contains("CLAVE-SECRETA"))
        assertNull(a.cargarLista()["t1"]?.claveFirma)
        assertEquals("NOT_EVENT_DAY", a.meta()?.sinClavesMotivo)
        // No queda ningún archivo temporal con claves.
        assertFalse(archivos().contains("lista.tmp"))
    }

    @Test
    fun unaListaNuevaSinClavesNoDejaEnPieLaAnteriorQueLasTenia() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        a.guardarLista(entradas(), metaSinClaves())
        assertNull(a.cargarLista()["t1"]?.claveFirma)
        assertNull(a.meta()?.clavesVencenMs)
    }

    // ── Cerrar la función ──

    @Test
    fun alCerrarLaFuncionConLaColaVaciaSeVaTodoYLaCarpeta() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        a.anotar(escaneo())
        a.quitarDeCola(1) // ya se sincronizó
        val quitados = a.borrar(MotivoBorrado.CERRAR_FUNCION)
        assertTrue("lista.txt" in quitados && "meta.json" in quitados)
        assertFalse(File(tmp.root, "ev1").exists())
    }

    @Test
    fun siLaColaNoSeSincronizoSeBorranLaListaYLasClavesPeroNoLoEscaneado() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        a.anotar(escaneo("t1"))
        a.anotar(escaneo("t2"))
        a.borrar(MotivoBorrado.CERRAR_FUNCION)
        assertEquals(setOf("cola.log", "registro.log"), archivos())
        assertEquals(2, almacen().cola().size)
        assertTrue(almacen().cargarLista().isEmpty())
        assertNull(almacen().meta())
    }

    @Test
    fun alEliminarLaCuentaSeVaTodoTambienLoNoSincronizado() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        a.anotar(escaneo())
        a.anotarConflictos(listOf(ConflictoSync("t1", "2026-12-12T20:00:00Z", "Puerta 2")))
        a.borrar(MotivoBorrado.ELIMINAR_CUENTA)
        assertFalse(File(tmp.root, "ev1").exists())
    }

    @Test
    fun elPlanDeBorradoPorMotivo() {
        val base = setOf("lista.txt", "lista.tmp", "meta.json")
        assertEquals(base, archivosPorBorrar(MotivoBorrado.CERRAR_FUNCION, colaSincronizada = false))
        assertEquals(base + setOf("cola.log", "registro.log"), archivosPorBorrar(MotivoBorrado.CERRAR_FUNCION, colaSincronizada = true))
        assertEquals(base, archivosPorBorrar(MotivoBorrado.VENCIMIENTO, colaSincronizada = false))
        assertEquals(base, archivosPorBorrar(MotivoBorrado.CERRAR_SESION, colaSincronizada = false))
        assertEquals(base, archivosPorBorrar(MotivoBorrado.DESCARGA_SIN_CLAVES, colaSincronizada = false))
        assertEquals(base, archivosPorBorrar(MotivoBorrado.OTRA_FUNCION, colaSincronizada = false))
        assertTrue("conflictos.log" in archivosPorBorrar(MotivoBorrado.ELIMINAR_CUENTA, colaSincronizada = false))
        assertTrue("cola.log" in archivosPorBorrar(MotivoBorrado.ELIMINAR_CUENTA, colaSincronizada = false))
    }

    // ── Vencer ──

    @Test
    fun conLasClavesVigentesNoSeBorraNada() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        assertFalse(a.sanear(ahora))
        assertFalse(a.sanear(vence - 1))
        assertEquals(2, a.cargarLista().size)
    }

    @Test
    fun aLaHoraDeVencerSeBorranLaListaYLasClaves() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        assertTrue(a.sanear(vence))
        assertFalse(File(tmp.root, "ev1").exists())
    }

    @Test
    fun alVencerNoSePierdeLoEscaneadoSinSenal() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        a.anotar(escaneo())
        assertTrue(a.sanear(vence + 1))
        assertEquals(setOf("cola.log", "registro.log"), archivos())
        assertEquals(1, almacen().cola().size)
    }

    @Test
    fun unaListaSinSuMetaSeBorraPorqueNoSabriamosCuandoBorrarla() {
        val a = almacen()
        a.guardarLista(entradas(), metaConClaves())
        File(tmp.root, "ev1/meta.json").delete()
        assertTrue(a.sanear(ahora))
        assertTrue(almacen().cargarLista().isEmpty())
    }

    @Test
    fun unaListaSinClavesNoVence() {
        val a = almacen()
        a.guardarLista(entradas(), metaSinClaves())
        assertFalse(a.sanear(ahora + 10L * 24 * 3_600_000L))
        assertEquals(2, a.cargarLista().size)
    }

    @Test
    fun sanearUnaCarpetaVaciaNoHaceNadaNiLaCrea() {
        assertFalse(AlmacenSinRed(File(tmp.root, "nada")).sanear(ahora))
        assertFalse(File(tmp.root, "nada").exists())
    }

    @Test
    fun leerNoCreaCarpetas() {
        val a = almacen("lectura")
        a.cola(); a.registro(); a.conflictos(); a.meta(); a.cargarLista()
        assertFalse(File(tmp.root, "lectura").exists())
    }

    // ── Varias funciones y usuarios ──

    private fun crear(usuario: String, funcion: String, conClaves: Boolean, vence: Long = this.vence): AlmacenSinRed {
        val a = AlmacenSinRed(File(BorradoPuerta.raiz(tmp.root), "$usuario/$funcion"))
        a.guardarLista(entradas(), if (conClaves) metaConClaves(vence) else metaSinClaves())
        return a
    }

    @Test
    fun elBarridoBorraSoloLoVencidoDeCualquierUsuario() {
        val raiz = BorradoPuerta.raiz(tmp.root)
        crear("u1", "f1", conClaves = true, vence = ahora - 1)
        crear("u2", "f2", conClaves = true, vence = ahora + 1_000)
        crear("u2", "f3", conClaves = false)
        assertEquals(1, BorradoPuerta.barrerVencidas(raiz, ahora))
        assertFalse(File(raiz, "u1/f1").exists())
        assertTrue(File(raiz, "u2/f2/lista.txt").exists())
        assertTrue(File(raiz, "u2/f3/lista.txt").exists())
        // Una raíz que no existe no es un error.
        assertEquals(0, BorradoPuerta.barrerVencidas(File(tmp.root, "no-existe"), ahora))
    }

    @Test
    fun cerrarSesionBorraLasClavesDeTodasLasFuncionesDeEsaPersonaYNoDeOtra() {
        val raiz = BorradoPuerta.raiz(tmp.root)
        crear("u1", "f1", conClaves = true)
        crear("u1", "f2", conClaves = false)
        crear("u2", "f1", conClaves = true)
        BorradoPuerta.cerrarSesion(raiz, "u1")
        assertFalse(File(raiz, "u1/f1/lista.txt").exists())
        assertFalse(File(raiz, "u1/f2/lista.txt").exists())
        assertTrue(File(raiz, "u2/f1/lista.txt").exists())
        BorradoPuerta.cerrarSesion(raiz, null) // sin usuario no hace nada
        assertTrue(File(raiz, "u2/f1/lista.txt").exists())
    }

    @Test
    fun eliminarLaCuentaQuitaLaCarpetaCompletaDeEsaPersona() {
        val raiz = BorradoPuerta.raiz(tmp.root)
        val a = crear("u1", "f1", conClaves = true)
        a.anotar(escaneo())
        crear("u2", "f1", conClaves = true)
        BorradoPuerta.eliminarCuenta(raiz, "u1")
        assertFalse(File(raiz, "u1").exists())
        assertTrue(File(raiz, "u2/f1/lista.txt").exists())
        BorradoPuerta.eliminarCuenta(raiz, "")
        BorradoPuerta.eliminarCuenta(raiz, null)
        assertTrue(File(raiz, "u2").exists())
    }
}
