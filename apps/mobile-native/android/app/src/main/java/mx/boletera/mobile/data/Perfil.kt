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
 * que el menú. Refleja los permisos del API: admin y súper admin venden y escanean;
 * el gerente de recinto vende; solo el cajero de taquilla también escanea (access GATE_ROLES).
 */
fun perfilesDisponibles(role: String?): List<Perfil> = when (role?.uppercase()) {
    "SUPER_ADMIN", "ADMIN" -> listOf(Perfil.ADMIN, Perfil.TAQUILLA, Perfil.PUERTA, Perfil.COMPRADOR)
    "VENUE_MANAGER" -> listOf(Perfil.ADMIN, Perfil.TAQUILLA)
    "FINANCE", "MARKETING", "SUPPORT", "AUDITOR" -> listOf(Perfil.ADMIN)
    "PROMOTER" -> listOf(Perfil.PROMOTOR, Perfil.COMPRADOR)
    "TAQUILLA" -> listOf(Perfil.TAQUILLA, Perfil.PUERTA)
    "TAQUILLA_SUPERVISOR", "TAQUILLA_ADMIN" -> listOf(Perfil.TAQUILLA)
    "SCANNER" -> listOf(Perfil.PUERTA)
    else -> listOf(Perfil.COMPRADOR)
}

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
