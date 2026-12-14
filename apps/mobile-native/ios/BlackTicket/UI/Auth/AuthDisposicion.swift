import SwiftUI

// Reglas de acomodo de Entrar y Crear cuenta (ronda 3 del capataz, AUTH-01 a AUTH-10). Son funciones puras: se prueban sin
// pantalla (`AuthRonda4Tests`). La pantalla las usa en `MarcoAcceso`.

/// Los campos de las pantallas de acceso. Cada uno lleva su identificador para centrarlo sobre el teclado y para enfocarlo
/// desde el código («¿Olvidaste tu contraseña?» con el correo vacío enfoca el correo).
enum AuthCampo: Hashable {
    case correo
    case contrasena
    case nombre
    case apellido
    case celular
    case contrasenaNueva
}

/// Cómo se reparte la pantalla de acceso según la ventana real (no según el aparato).
enum FormaAuth: Equatable {
    /// iPhone de pie o ventana angosta: una columna, botón principal anclado abajo.
    case telefono
    /// iPhone acostado: la marca a un lado y el formulario (con su propio scroll) al otro, botón anclado en esa columna.
    case telefonoAcostado
    /// iPad de pie: una columna de ancho fijo, centrada, con el botón y el enlace de alta pegados bajo el formulario.
    case tabletaVertical
    /// iPad acostado: la marca a la izquierda y una columna de ancho fijo a la derecha, todo centrado en vertical.
    case tabletaHorizontal
}

/// Cuánto de la cabecera (logo, nombre, título y texto de apoyo) cabe.
enum CabeceraAuth: Equatable {
    case completa
    /// Letra grande o teléfono acostado: logo y título más chicos.
    case reducida
    /// Con el teclado abierto en un teléfono: solo logo y nombre en un renglón.
    case minima
}

/// De qué color va el borde de un campo.
enum BordeCampo: Equatable {
    case reposo
    case foco
    case error
}

enum AuthDisposicion {
    /// Ancho de la columna del formulario en iPad (entre 420 y 480 pt).
    static let anchoColumna: CGFloat = 460
    /// Desde este lado corto (en pt) la pantalla se trata como tableta.
    static let tabletaMinima: CGFloat = 600
    /// Cuánto se espera antes de centrar el campo enfocado: lo que tarda el teclado en subir.
    static let esperaCentrado: Double = 0.28

    /// Gris del texto de ayuda (marcador) de los campos, antes de asegurar el contraste.
    static let marcadorBase: UInt32 = 0x8F887D
    /// Mínimo de contraste del marcador contra el fondo del campo (WCAG AA para texto).
    static let contrasteMarcador: Double = 4.5

    static func forma(ancho: CGFloat, alto: CGFloat) -> FormaAuth {
        if min(ancho, alto) >= tabletaMinima {
            return ancho > alto ? .tabletaHorizontal : .tabletaVertical
        }
        if Adaptable.dosPaneles(ancho: ancho, alto: alto) { return .telefonoAcostado }
        return .telefono
    }

    static func cabecera(forma: FormaAuth, letraGrande: Bool, tecladoVisible: Bool) -> CabeceraAuth {
        let esTelefono: Bool = forma == .telefono || forma == .telefonoAcostado
        if tecladoVisible && esTelefono { return .minima }
        if letraGrande || forma == .telefonoAcostado { return .reducida }
        return .completa
    }

    /// El botón principal va fijo abajo en teléfono (siempre visible); en tableta va pegado bajo el formulario.
    static func accionesAncladas(forma: FormaAuth) -> Bool {
        forma == .telefono || forma == .telefonoAcostado
    }

    /// Con el teclado abierto, en un teléfono, el enlace «Crea tu cuenta» se aparta para dejar sitio al formulario; el botón
    /// principal sigue a la vista.
    static func mostrarEnlaceAlta(forma: FormaAuth, tecladoVisible: Bool) -> Bool {
        !(accionesAncladas(forma: forma) && tecladoVisible)
    }

    /// El foco dorado gana al rojo del error: mientras se escribe en un campo con error, el borde es el de foco; el mensaje
    /// de error sigue debajo hasta que se corrige el dato.
    static func borde(enfocado: Bool, hayError: Bool) -> BordeCampo {
        if enfocado { return .foco }
        return hayError ? .error : .reposo
    }

    /// Grosor del borde: 2 con foco o con error, 1 en reposo.
    static func grosor(_ borde: BordeCampo) -> CGFloat {
        borde == .reposo ? 1 : 2
    }

    /// Dónde queda el campo enfocado dentro del área visible de la columna del formulario. En un teléfono acostado el teclado
    /// y el botón «Entrar» anclado dejan unos 130 pt: el campo se pega ARRIBA (campo, etiqueta y error caben); en el resto
    /// se centra.
    static func ancla(forma: FormaAuth) -> UnitPoint {
        forma == .telefonoAcostado ? .top : .center
    }

    /// El gris del marcador, aclarado lo justo para llegar a 4.5:1 sobre el fondo del campo.
    static func marcadorLegible(sobre fondo: UInt32) -> UInt32 {
        colorLegible(base: marcadorBase, sobre: fondo, minimo: contrasteMarcador)
    }

    /// Lado del logo según cuánto de la cabecera cabe.
    static func ladoLogo(_ cabecera: CabeceraAuth) -> CGFloat {
        switch cabecera {
        case .completa: return 56
        case .reducida: return 40
        case .minima: return 32
        }
    }
}
