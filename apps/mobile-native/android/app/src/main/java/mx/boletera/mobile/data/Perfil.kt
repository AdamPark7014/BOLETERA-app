package mx.boletera.mobile.data

/**
 * Una sola app, un solo login: el rol de la cuenta decide qué interfaz se abre.
 * El servidor sigue siendo quien autoriza cada llamada; esto solo elige pantallas.
 */
enum class Perfil(val etiqueta: String) {
    COMPRADOR("Comprador"),
    ADMIN("Admin"),
    PROMOTOR("Promotor"),
    TAQUILLA("Taquilla"),
    PUERTA("Puerta"),
}

/**
 * Qué módulos ve cada rol cuando el servidor todavía no los dijo (sin señal, o un servidor anterior). La lista que manda es
 * `packages/shared/src/modulos-por-perfil.ts`, que llega en `auth/me` (`modules`); una prueba del API revisa que esta copia
 * sea idéntica. Un módulo por línea.
 */
private val MODULOS_POR_PERFIL: Map<String, Set<String>> = mapOf(
    // MODULOS-INICIO
    "admin.hoy" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR"),
    "admin.eventos" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"),
    "admin.calendario" to setOf("ADMIN", "SUPER_ADMIN"),
    "admin.recintos" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"),
    "admin.inventario" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"),
    "admin.ordenes" to setOf("ADMIN", "SUPER_ADMIN", "FINANCE"),
    "admin.reembolsos" to setOf("ADMIN", "SUPER_ADMIN", "FINANCE"),
    "admin.compradores" to setOf("ADMIN", "SUPER_ADMIN"),
    "admin.reportes" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "FINANCE", "MARKETING", "AUDITOR"),
    "admin.liquidaciones" to setOf("ADMIN", "SUPER_ADMIN", "FINANCE", "AUDITOR"),
    "admin.conciliacion" to setOf("ADMIN", "SUPER_ADMIN"),
    "admin.comisiones" to setOf("ADMIN", "SUPER_ADMIN", "FINANCE"),
    "admin.facturacion" to setOf("ADMIN", "SUPER_ADMIN", "FINANCE"),
    "admin.salas" to setOf("ADMIN", "SUPER_ADMIN", "SUPPORT", "FINANCE", "VENUE_MANAGER"),
    "admin.equipo" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"),
    "admin.pagos" to setOf("ADMIN", "SUPER_ADMIN", "FINANCE"),
    "admin.cajas" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"),
    "admin.artistas" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"),
    "admin.promotores" to setOf("ADMIN", "SUPER_ADMIN"),
    "admin.abonos" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"),
    "admin.marca" to setOf("ADMIN", "SUPER_ADMIN"),
    "promotor.eventos" to setOf("PROMOTER"),
    "promotor.salas" to setOf("PROMOTER"),
    "taquilla.vender" to setOf("ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN"),
    "taquilla.entregar" to setOf("ADMIN", "SUPER_ADMIN", "TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN"),
    "puerta.escanear" to setOf("ADMIN", "SUPER_ADMIN", "TAQUILLA", "SCANNER"),
    // MODULOS-FIN
)

/** Los módulos que mandó el servidor para el rol de la sesión. Los guarda y los relee [SessionStore]. */
object ModulosDelServidor {
    @Volatile
    private var actual: Pair<String, Set<String>>? = null

    fun poner(rol: String?, modulos: Collection<String>?) {
        val r = rol?.trim()?.uppercase().orEmpty()
        actual = if (r.isEmpty() || modulos.isNullOrEmpty()) null else r to modulos.toSet()
    }

    /** Null si no hay lista para ESE rol: entonces vale la copia de la app. */
    fun de(rol: String): Set<String>? = actual?.takeIf { it.first == rol }?.second
}

/** Entraron a la tabla el 28-12-2026. Un servidor publicado antes no manda ninguno: esos salen de la copia, para no esconderlos. */
private val MODULOS_RECIENTES =
    setOf("admin.equipo", "admin.pagos", "admin.cajas", "admin.artistas", "admin.promotores", "admin.abonos", "admin.marca")

/** Los módulos de este rol: los del servidor o, si no los ha dicho, los de la copia. */
fun modulosDe(rol: String?): Set<String> {
    val r = rol?.trim()?.uppercase().orEmpty()
    val copia = MODULOS_POR_PERFIL.filterValues { r in it }.keys
    val suyos = ModulosDelServidor.de(r) ?: return copia
    return if (suyos.any { it in MODULOS_RECIENTES }) suyos else suyos + copia.filter { it in MODULOS_RECIENTES }
}

private val ROLES_ADMIN = setOf(
    "SUPER_ADMIN", "ADMIN", "FINANCE", "MARKETING", "SUPPORT", "AUDITOR", "VENUE_MANAGER",
)
private val ROLES_TAQUILLA = setOf("TAQUILLA", "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN")

/** Interfaz que abre la app al entrar con este rol. Rol desconocido = comprador. */
fun perfilDe(role: String?): Perfil = when (role?.uppercase()) {
    in ROLES_ADMIN -> Perfil.ADMIN
    "PROMOTER" -> Perfil.PROMOTOR
    in ROLES_TAQUILLA -> Perfil.TAQUILLA
    "SCANNER" -> Perfil.PUERTA
    else -> Perfil.COMPRADOR
}

/**
 * Interfaces a las que puede cambiar la cuenta desde su perfil, en el mismo orden
 * que el menú. Regla de Adam (20-12-2026): solo se ofrece un modo al que la cuenta SÍ puede entrar, y ninguno
 * termina en error. Los de trabajo (Admin, Promotor, Taquilla, Puerta) siguen los permisos del API: admin y
 * súper admin venden y escanean; el gerente de recinto vende; solo el cajero de taquilla también escanea
 * (access GATE_ROLES). Comprador lo tiene cualquier cuenta: la cartelera y los boletos propios no piden rol
 * (probado con las siete cuentas de la demo: `orders/mine`, `tickets/transfer/mine`, `season/mine`,
 * `resale/mine`, `discovery/events` y `me/favorites` responden 200 a todas), y va siempre al final.
 */
fun perfilesDisponibles(role: String?): List<Perfil> {
    val modulos = modulosDe(role)
    val deTrabajo = listOf(Perfil.ADMIN, Perfil.PROMOTOR, Perfil.TAQUILLA, Perfil.PUERTA)
        .filter { modo -> modulos.any { it.startsWith("${modo.name.lowercase()}.") } }
    return deTrabajo + Perfil.COMPRADOR
}

/**
 * Quien administra y además vende o escanea elige con qué perfil entra. Se pregunta una vez, hasta que cierre sesión; un cajero, un
 * promotor o quien solo escanea entran directo a lo suyo. `elegido` = el perfil que ya había escogido.
 */
fun debeElegirPerfil(role: String?, elegido: Perfil?): Boolean =
    elegido == null && perfilDe(role) == Perfil.ADMIN && perfilesDisponibles(role).count { it != Perfil.COMPRADOR } > 1

/**
 * ¿Puede esta cuenta borrarse sola desde la app del comprador? Solo la que es de comprador de verdad. Las del
 * equipo las crea y gobierna el administrador (borrarlas a mitad de un turno dejaría dinero o puertas sin
 * responsable) y el súper administrador está protegido en el API: ahí la fila no se ofrece.
 */
fun puedeBorrarseDesdeComprador(role: String?): Boolean = perfilDe(role) == Perfil.COMPRADOR

/** Nombre del rol para enseñarlo en el perfil, en palabras de la operación. */
fun nombreDeRol(role: String?): String = when (role?.uppercase()) {
    "SUPER_ADMIN" -> "Súper admin"
    "ADMIN" -> "Administración"
    "FINANCE" -> "Finanzas"
    "MARKETING" -> "Mercadotecnia"
    "SUPPORT" -> "Atención a clientes"
    "AUDITOR" -> "Auditoría"
    "VENUE_MANAGER" -> "Gerente de recinto"
    "PROMOTER" -> "Promotor"
    "TAQUILLA" -> "Taquilla"
    "TAQUILLA_SUPERVISOR" -> "Supervisor de taquilla"
    "TAQUILLA_ADMIN" -> "Jefe de taquilla"
    "SCANNER" -> "Control de acceso"
    "ARTIST" -> "Artista"
    else -> "Comprador"
}
