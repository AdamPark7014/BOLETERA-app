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
    val deTrabajo = when (role?.uppercase()) {
        "SUPER_ADMIN", "ADMIN" -> listOf(Perfil.ADMIN, Perfil.TAQUILLA, Perfil.PUERTA)
        "VENUE_MANAGER" -> listOf(Perfil.ADMIN, Perfil.TAQUILLA)
        "FINANCE", "MARKETING", "SUPPORT", "AUDITOR" -> listOf(Perfil.ADMIN)
        "PROMOTER" -> listOf(Perfil.PROMOTOR)
        "TAQUILLA" -> listOf(Perfil.TAQUILLA, Perfil.PUERTA)
        "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN" -> listOf(Perfil.TAQUILLA)
        "SCANNER" -> listOf(Perfil.PUERTA)
        else -> emptyList()
    }
    return deTrabajo + Perfil.COMPRADOR
}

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
