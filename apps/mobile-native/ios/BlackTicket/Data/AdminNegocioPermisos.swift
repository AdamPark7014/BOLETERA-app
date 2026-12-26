import Foundation

// M-ADMIN-2 (iOS) · Quién ve qué en el Admin de negocio: reportes, dinero, compradores y calendario.
//
// Gemelo de `data/AdminReportes.kt` de Android. Cada pestaña y cada sección se enseña solo a los roles que el API acepta:
// lo que daría 403 ni se dibuja. Las listas salen de los controladores (`metrics`, `payments`, `admin/orders`,
// `events/manage`); el API vuelve a revisarlas en cada llamada.

enum NegPermisos {
    private static func es(_ rol: String?, _ roles: Set<String>) -> Bool {
        guard let r = rol?.trimmingCharacters(in: .whitespacesAndNewlines).uppercased(), !r.isEmpty else { return false }
        return roles.contains(r)
    }

    /// Las rutas de `metrics`: ventas, analítica, ocupación, cupones, liquidaciones. Soporte no entra a esas rutas.
    static func puedeVerReportes(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.reportes")
    }

    /// `metrics/settlements`: lo que se liquida. Mercadotecnia y gerente de recinto no ven dinero de liquidaciones.
    static func puedeVerLiquidaciones(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.liquidaciones")
    }

    /// `payments/reconciliation`: cuadre de lo cobrado contra lo esperado (solo quien administra).
    static func puedeVerConciliacion(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.conciliacion")
    }

    /// `payments/refunds`: la cola de reembolsos.
    static func puedeVerReembolsos(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.reembolsos")
    }

    /// Quién puede pedir un reembolso desde una orden (el API pide además el permiso `orders.refund`).
    static func puedeReembolsar(_ rol: String?) -> Bool {
        es(rol, ["ADMIN", "SUPER_ADMIN", "FINANCE"])
    }

    /// `admin/orders`: la lista de órdenes. Desde el 20-12 también la lee Finanzas (para abrir la orden de un reembolso);
    /// el gerente de recinto no las ve (Adam, 25-12).
    static func puedeVerOrdenes(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.ordenes")
    }

    /// Compradores se arma con las órdenes y enseña datos de personas: solo quien administra.
    static func puedeVerCompradores(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.compradores")
    }

    /// `events/manage/calendar`: el calendario de la organización.
    static func puedeVerCalendario(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.calendario")
    }

    /// `admin/events`: la lista de eventos que usa la pestaña Eventos. El gerente de recinto los mira, no los
    /// cambia (Adam, 25-12).
    static func puedeVerEventosAdmin(_ rol: String?) -> Bool {
        modulosDe(rol).contains("admin.eventos")
    }

    /// Reenviar los boletos de una orden (`admin/orders/:id/resend-email`).
    static func puedeReenviarBoletos(_ rol: String?) -> Bool {
        es(rol, ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"])
    }

    /// Solo la plataforma ve otras organizaciones: los demás roles el API los deja en la suya.
    static func puedeElegirOrganizacion(_ rol: String?) -> Bool {
        es(rol, ["SUPER_ADMIN"])
    }
}

/// Las secciones de la pestaña Ventas: cada una se enseña solo si el API deja a este rol entrar a su ruta.
enum NegSeccionOrdenes: String, CaseIterable, Identifiable {
    case ordenes
    case reembolsos
    case compradores

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .ordenes: return "Todas"
        case .reembolsos: return "Reembolsos"
        case .compradores: return "Clientes"
        }
    }

    /// Sin rol conocido (una sesión vieja) queda lo de antes: solo la lista de órdenes, y el API decide.
    static func deRol(_ rol: String?) -> [NegSeccionOrdenes] {
        guard let rol, !rol.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return [.ordenes] }
        var lista: [NegSeccionOrdenes] = []
        if NegPermisos.puedeVerOrdenes(rol) { lista.append(.ordenes) }
        if NegPermisos.puedeVerReembolsos(rol) { lista.append(.reembolsos) }
        if NegPermisos.puedeVerCompradores(rol) { lista.append(.compradores) }
        return lista
    }
}

/// Los destinos de la barra de abajo del Admin. El orden de la barra lo da `NegPestana.deRol`.
enum NegPestana: String, CaseIterable, Identifiable {
    case hoy
    case eventos
    case vender
    case ordenes
    case reportes
    case perfil

    var id: String { rawValue }

    /// Las pestañas que se enseñan a este rol, en orden. «Más» (`perfil`) siempre, al final. «Vender» abre el modo Taquilla; quien
    /// lo tiene encuentra Reportes en «Más», para que la barra no pase de cinco. Sin rol conocido (una sesión vieja) quedan Hoy,
    /// Eventos, Ventas y Más, y es el API quien decide.
    static func deRol(_ rol: String?) -> [NegPestana] {
        guard let rol, !rol.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return [.hoy, .eventos, .ordenes, .perfil]
        }
        var lista: [NegPestana] = []
        let entraAlAdmin: Bool = modulosDe(rol).contains("admin.hoy")
        let vende: Bool = entraAlAdmin && modulosDe(rol).contains("taquilla.vender")
        if entraAlAdmin { lista.append(.hoy) }
        if NegPermisos.puedeVerEventosAdmin(rol) { lista.append(.eventos) }
        if vende { lista.append(.vender) }
        if !NegSeccionOrdenes.deRol(rol).isEmpty { lista.append(.ordenes) }
        if !vende && NegPermisos.puedeVerReportes(rol) { lista.append(.reportes) }
        lista.append(.perfil)
        return lista
    }
}

/// Las secciones de Reportes: Resumen para todos; Cuentas y Conciliación según el rol.
enum NegSeccionReportes: String, CaseIterable, Identifiable {
    case ventas
    case liquidaciones
    case conciliacion

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .ventas: return "Resumen"
        case .liquidaciones: return "Cuentas"
        case .conciliacion: return "Conciliación"
        }
    }

    static func deRol(_ rol: String?) -> [NegSeccionReportes] {
        var lista: [NegSeccionReportes] = [.ventas]
        if NegPermisos.puedeVerLiquidaciones(rol) { lista.append(.liquidaciones) }
        if NegPermisos.puedeVerConciliacion(rol) { lista.append(.conciliacion) }
        return lista
    }
}
