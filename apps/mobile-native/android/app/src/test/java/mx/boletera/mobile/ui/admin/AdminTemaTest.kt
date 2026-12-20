package mx.boletera.mobile.ui.admin

import java.io.File
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Admin y Promotor siguen el tema que elige la persona (Noche, Marfil o Automático). Un color leído de `Marca` o de una piel
 * y guardado en un `val` de archivo se queda con el tema del primer arranque: la pantalla se ve en claro (o en oscuro) «de
 * golpe» aunque se cambie la apariencia. Estos archivos solo pueden leer el tema dentro de una función de Compose.
 */
class AdminTemaTest {
    private fun carpetas(): List<File> = listOf("admin", "promotor").map { File("src/main/java/mx/boletera/mobile/ui/$it") }

    private val valDeArchivoConTema = Regex(
        """^(?:private |internal )?val\s+\w+\s*(?::\s*[\w.]+)?\s*=\s*(?:mx\.boletera\.mobile\.ui\.)?(?:Marca|Pieles|Bt|LocalPiel|LocalBt|BtTemas)\b""",
        RegexOption.MULTILINE,
    )

    @Test
    fun ningunColorDelTemaSeGuardaEnUnValDeArchivo() {
        val archivos = carpetas().flatMap { it.listFiles { f -> f.extension == "kt" }?.toList().orEmpty() }
        assertTrue("No se encontraron los archivos de ui/admin y ui/promotor desde ${File(".").absolutePath}", archivos.size > 10)
        val culpables = archivos.filter { valDeArchivoConTema.containsMatchIn(it.readText()) }.map { it.name }
        assertTrue("Colores del tema guardados en un val de archivo (se quedan con el primer tema): $culpables", culpables.isEmpty())
    }

    @Test
    fun ningunaPantallaPintaConUnaPielFijaDeMarfilONoche() {
        // `Pieles.Admin`, `Pieles.Promotor`… eran pieles fijas de antes del tema único: no siguen la apariencia elegida.
        val fijas = Regex("""Pieles\.(Admin|AdminOscuro|Promotor|Comprador|Noche|Marfil)\b""")
        val archivos = carpetas().flatMap { it.listFiles { f -> f.extension == "kt" }?.toList().orEmpty() }
        val culpables = archivos.filter { fijas.containsMatchIn(it.readText()) }.map { it.name }
        assertTrue("Pantallas con piel fija: $culpables", culpables.isEmpty())
    }
}
