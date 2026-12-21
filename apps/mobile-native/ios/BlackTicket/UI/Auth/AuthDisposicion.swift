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
    /// La casilla de términos de «Protege tu cuenta»: no se enfoca (no es un campo de texto), solo es el destino del
    /// desplazamiento cuando su error es el primero que hay que ver (AUTH-R7-03).
    case terminos
    /// Los 6 dígitos que llegaron por correo (pantalla del código).
    case codigo
}

/// Cómo se reparte la pantalla de acceso según la ventana real (no según el aparato).
enum FormaAuth: Equatable {
    /// iPhone de pie o ventana angosta: una columna, botón principal anclado abajo.
    case telefono
    /// iPhone acostado: la marca (angosta) a un lado y el formulario (con su propio scroll) al otro, con el botón principal
    /// anclado al pie de esa columna.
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

/// Qué parte de las acciones se pide al dibujarlas: el botón principal, el enlace de alta o las dos juntas. Así el marco
/// puede dejar fijo solo el botón y poner el enlace en línea, al final del formulario, sin tapar campos.
enum ParteAcciones: Equatable {
    /// El botón principal y el enlace de alta (iPad).
    case todo
    /// Solo el botón principal (el pie fijo de un teléfono, de pie o acostado).
    case boton
    /// Solo el enlace de alta (en línea, bajo el formulario).
    case enlace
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
    /// Ancho máximo de la columna de la marca en un teléfono acostado: lo que sobra es del formulario (AUTH-R5-02: con las
    /// dos columnas iguales, el correo y el celular quedaban cortados).
    static let anchoMarcaAcostado: CGFloat = 250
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

    /// El botón principal de un teléfono nunca se busca ni queda bajo el pliegue ni bajo el teclado: fijo abajo, en un
    /// teléfono de pie y en uno acostado (en este último, al pie de la columna del formulario; AUTH-R5-01: en línea quedaba
    /// debajo del teclado). En tableta va pegado bajo el formulario.
    static func accionesAncladas(forma: FormaAuth) -> Bool {
        forma == .telefono || forma == .telefonoAcostado
    }

    /// Lo que va en el pie fijo: en un teléfono (de pie o acostado), solo el botón principal (el enlace de alta va en línea,
    /// para que el pie mida lo justo y no tape «¿Olvidaste tu contraseña?»). En tableta no hay pie fijo.
    static func accionesEnPie(forma: FormaAuth) -> ParteAcciones? {
        accionesAncladas(forma: forma) ? .boton : nil
    }

    /// Lo que va en línea, al final del formulario. En un teléfono es solo el enlace de alta, y con el teclado abierto se
    /// aparta; en tableta, el botón y el enlace pegados al formulario.
    static func accionesEnLinea(forma: FormaAuth, tecladoVisible: Bool) -> ParteAcciones? {
        let conEnlace: Bool = mostrarEnlaceAlta(forma: forma, tecladoVisible: tecladoVisible)
        switch forma {
        case .telefono, .telefonoAcostado:
            return conEnlace ? .enlace : nil
        case .tabletaVertical, .tabletaHorizontal:
            return .todo
        }
    }

    /// En un teléfono acostado Apple y Google van bajo el título, a la izquierda: la columna del formulario queda con los
    /// campos y el botón, y cabe sin desplazar.
    static func socialLateral(forma: FormaAuth) -> Bool {
        forma == .telefonoAcostado
    }

    /// En un teléfono acostado, en el paso 1 de «Crear cuenta», Nombre y Apellido comparten renglón; el Correo y el Celular
    /// van cada uno en el suyo, a todo el ancho (AUTH-R5-02: de a dos, el correo y el celular se cortaban). Con letra grande
    /// Nombre y Apellido también se apilan (`nombreYApellidoJuntos`).
    static func camposEnDosColumnas(forma: FormaAuth) -> Bool {
        forma == .telefonoAcostado
    }

    /// Nombre y Apellido en un mismo renglón, forzado, solo en un teléfono acostado con letra normal. Con letra grande cada
    /// uno va en su renglón: el texto escrito no se corta.
    static func nombreYApellidoJuntos(forma: FormaAuth, letraGrande: Bool) -> Bool {
        camposEnDosColumnas(forma: forma) && !letraGrande
    }

    /// La línea de ayuda bajo el campo («Ahí te llegan tus boletos…») se aparta en un teléfono acostado: cada renglón cuenta
    /// para que los campos quepan sin desplazar. Un error siempre sale, y también una ayuda `esencial` (la respuesta a algo que
    /// la persona acaba de tocar, como «¿Olvidaste tu contraseña?» sin correo).
    static func mostrarAyuda(forma: FormaAuth, esencial: Bool = false) -> Bool {
        esencial || forma != .telefonoAcostado
    }

    /// Si se dibuja el texto de apoyo de la cabecera. Un mensaje del servidor o un aviso siempre sale. Sin mensaje, el apoyo
    /// se esconde SOLO con el teclado abierto en un teléfono (cabecera mínima: ahí cada renglón cuenta para que el campo y el
    /// botón queden sobre el teclado). Con letra grande ya NO se esconde (AUTH-R6-03: la letra grande perdía los subtítulos
    /// «Entra para ver y mostrar tus boletos.» y «Paso 1: tus datos»: el formulario se desplaza y el pie fijo lleva un
    /// desvanecido que dice que hay más). `letraGrande` y `esencial` se conservan por las llamadas anteriores.
    static func mostrarApoyo(cabecera: CabeceraAuth, letraGrande: Bool, esencial: Bool, hayMensaje: Bool) -> Bool {
        if hayMensaje { return true }
        return cabecera != .minima
    }

    /// Con el teclado abierto, en un teléfono, el enlace «Crea tu cuenta» se aparta para dejar sitio al formulario; el botón
    /// principal sigue a la vista.
    static func mostrarEnlaceAlta(forma: FormaAuth, tecladoVisible: Bool) -> Bool {
        !(accionesAncladas(forma: forma) && tecladoVisible)
    }

    /// Apple y Google en el lugar `lateral` (columna de la marca) o en el del formulario. En un teléfono de pie, con el teclado
    /// abierto, se apartan —igual que el enlace de alta y la cabecera—: con ellos arriba el formulario no cabía sobre el teclado
    /// y el botón fijo tapaba «¿Olvidaste tu contraseña?» (Adam, 20-12-2026). En cuanto se cierra el teclado vuelven.
    static func mostrarSocial(forma: FormaAuth, lateral: Bool, tecladoVisible: Bool) -> Bool {
        guard socialLateral(forma: forma) == lateral else { return false }
        return !(forma == .telefono && tecladoVisible)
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
    /// (unos 200 pt de 402) y el pie con el botón dejan unos 120 pt: el campo se pega ARRIBA, para que la etiqueta, el campo y
    /// su error (≈ 112 pt) queden a la vista; en el resto se centra.
    static func ancla(forma: FormaAuth) -> UnitPoint {
        forma == .telefonoAcostado ? .top : .center
    }

    /// Lo mismo, sabiendo si la letra es grande (AUTH-R5-01, AUTH-R6-03): con letra grande en un teléfono de pie el campo, su
    /// etiqueta y su error también se pegan ARRIBA del área visible (`AuthRonda8.anclaArriba`).
    static func ancla(forma: FormaAuth, letraGrande: Bool) -> UnitPoint {
        AuthRonda8.anclaArriba(forma: forma, letraGrande: letraGrande) ? .top : .center
    }

    /// El gris del marcador, aclarado lo justo para llegar a 4.5:1 sobre el fondo del campo.
    static func marcadorLegible(sobre fondo: UInt32) -> UInt32 {
        colorLegible(base: marcadorBase, sobre: fondo, minimo: contrasteMarcador)
    }

    /// Lado del logo según cuánto de la cabecera cabe y la forma: en iPad, con la cabecera completa, el logo es más grande
    /// (72 pt) para que la marca pese en una pantalla de ese tamaño.
    static func ladoLogo(_ cabecera: CabeceraAuth, forma: FormaAuth) -> CGFloat {
        let esTableta: Bool = forma == .tabletaVertical || forma == .tabletaHorizontal
        if esTableta && cabecera == .completa { return 72 }
        return ladoLogo(cabecera)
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
