import CoreGraphics
import Foundation
import SwiftUI

// Ronda 8 de ENTRAR y CREAR CUENTA (capataz R6 → ronda 7 de arreglos, AUTH-R6-01 a AUTH-R6-06, AUTH-R5-01, AUTH-R3-09,
// AUTH-R4-02). Todo lo que decide la pantalla vive aquí como funciones puras para probarlo sin dibujar nada
// (`AuthRonda8Tests`). Las vistas que las usan están en `UI/Auth/AuthRonda8Vistas.swift`, `AuthMarco.swift` y las dos pantallas.

enum AuthRonda8 {

    // MARK: AUTH-R6-01 · los puntos de la contraseña los dibuja SwiftUI

    /// El carácter de cada punto de la contraseña.
    static let punto = "\u{2022}"

    /// Cuántos puntos se dibujan como máximo: más de eso, el renglón ya los recorta por la izquierda y no aporta nada.
    static let maximoPuntos = 64

    /// ¿Se dibujan los puntos propios? Solo en un campo seguro con la contraseña oculta y con algo escrito. Con la contraseña
    /// visible el campo es de texto normal y se ve sola.
    static func mostrarPuntos(segura: Bool, visible: Bool, cantidad: Int) -> Bool {
        segura && !visible && cantidad > 0
    }

    /// ¿Esta compilación dibuja los puntos propios encima del campo seguro? SOLO en la compilación de pruebas y cuando el
    /// guion de capturas lo pide (`-BT_PUNTOS_PROPIOS 1`): el simulador no incluye el contenido de un campo seguro en las
    /// capturas y sin los puntos la contraseña escrita parecía un campo vacío. En un teléfono de verdad (TestFlight y tiendas)
    /// NO: ahí manda el campo del sistema, con sus puntos, su cursor y el autorrelleno. Con los dos juntos la contraseña salía
    /// «encimada» (Adam, 20-12-2026): los puntos del sistema, los propios y, con el autorrelleno de contraseña segura, hasta el
    /// texto de la sugerencia, todo en el mismo renglón.
    static var puntosPropiosActivos: Bool {
        #if DEBUG
        return UserDefaults.standard.bool(forKey: "BT_PUNTOS_PROPIOS")
        #else
        return false
        #endif
    }

    /// Un punto por carácter escrito (con tope). Un solo «•» por carácter, sin espacios: así el ancho se parece al del campo
    /// seguro del sistema y el cursor, que sigue siendo el del campo real, queda al final de los puntos.
    static func puntosClave(cantidad: Int) -> String {
        String(repeating: punto, count: min(max(cantidad, 0), maximoPuntos))
    }

    // MARK: AUTH-R6-02 · el ícono del error no se hace gigante con la letra grande

    /// Lado base del ícono del error, en pt, con la letra normal.
    static let ladoIconoErrorBase: CGFloat = 14
    /// Lado máximo: con letra grande el ícono crece con el texto pero nunca pasa de aquí.
    static let ladoIconoErrorMaximo: CGFloat = 22

    /// `escalado` es el lado base ya escalado con Dynamic Type (`ScaledMetric`). Nunca baja de 14 ni pasa de 22.
    static func ladoIconoError(escalado: CGFloat) -> CGFloat {
        min(max(escalado, ladoIconoErrorBase), ladoIconoErrorMaximo)
    }

    // MARK: AUTH-R7 · el ojo de la contraseña acota su tamaño y no toca el texto

    /// Lado base del ícono del ojo, en pt, con la letra normal.
    static let ladoIconoOjoBase: CGFloat = 20
    /// Lado máximo del ícono del ojo: con letra de accesibilidad el glifo crece con el texto pero nunca pasa de aquí. Antes no
    /// llevaba tamaño propio y con la letra máxima el ojo medía más de 100 pt y se comía el campo.
    static let ladoIconoOjoMaximo: CGFloat = 28

    /// `escalado` es el lado base ya escalado con Dynamic Type (`ScaledMetric`). Nunca baja de 20 ni pasa de 28.
    static func ladoIconoOjo(escalado: CGFloat) -> CGFloat {
        min(max(escalado, ladoIconoOjoBase), ladoIconoOjoMaximo)
    }

    /// Zona táctil del ojo (alto y ancho): la de siempre, 48 pt, por encima de los 44 pt mínimos. No crece con la letra.
    static var zonaToqueOjo: CGFloat { Alto.toque }

    /// Aire mínimo entre el texto (o su marcador) y el ojo: 12 pt.
    static let separacionConOjo: CGFloat = 12

    /// Separación entre las piezas del renglón del campo: con ojo (campo seguro), al menos 12 pt; sin él, la de siempre.
    static func separacionDelCampo(segura: Bool) -> CGFloat {
        segura ? max(Esp.s, separacionConOjo) : Esp.s
    }

    /// Si el texto o el marcador no caben junto al ojo, se encogen hasta este factor (no pasan a ocupar el lugar del ojo).
    static let escalaMinimaCampo: CGFloat = 0.7

    // MARK: AUTH-R5-01 / AUTH-R6-03 · el campo enfocado a la vista, con aire arriba

    /// ¿El campo enfocado se pega ARRIBA del área visible? Sí en un teléfono acostado (el teclado deja unos 120 pt) y con letra
    /// grande en un teléfono de pie (el campo, su etiqueta y su error miden más de la mitad del área libre): centrado, la
    /// etiqueta o el error quedaban tapados por el pie fijo. En el resto se centra.
    static func anclaArriba(forma: FormaAuth, letraGrande: Bool) -> Bool {
        forma == .telefonoAcostado || (forma == .telefono && letraGrande)
    }

    /// Aire que lleva el campo sobre su etiqueta cuando se ancla arriba: sin él, la etiqueta quedaba pegada (y cortada) al borde
    /// del área visible.
    static func aireSuperiorCampo(forma: FormaAuth, letraGrande: Bool) -> CGFloat {
        anclaArriba(forma: forma, letraGrande: letraGrande) ? Esp.s : 0
    }

    /// Alto mínimo del campo: 56 pt; en un teléfono acostado 48 (sigue por encima de los 44 pt táctiles) para que el campo, su
    /// etiqueta y su error quepan sobre el teclado; en iPad 60.
    static func altoCampo(forma: FormaAuth) -> CGFloat {
        switch forma {
        case .telefonoAcostado: return 48
        case .tabletaVertical, .tabletaHorizontal: return 60
        case .telefono: return Alto.campo
        }
    }

    /// Relleno de arriba y de abajo del pie fijo del botón: más justo en un teléfono acostado (el pie le quita alto a la
    /// columna del formulario) y con letra grande.
    static func rellenoBarra(forma: FormaAuth, letraGrande: Bool) -> CGFloat {
        (forma == .telefonoAcostado || letraGrande) ? Esp.mini : Esp.s
    }

    /// Alto del desvanecido sobre el pie fijo: lo que queda tras el pie se ve como contenido que sigue, no como un corte.
    static let altoDesvanecido: CGFloat = 20

    /// ¿Lleva desvanecido el pie fijo? Siempre que haya pie (teléfono de pie o acostado).
    static func llevaDesvanecido(forma: FormaAuth) -> Bool {
        AuthDisposicion.accionesAncladas(forma: forma)
    }

    // MARK: AUTH-R6-06 · diseño de tableta

    /// Ancho de la tarjeta del formulario en iPad: 560 pt (antes 460, de teléfono acostado). El ancho de 460 queda para el
    /// teléfono acostado (`AuthDisposicion.anchoColumna`).
    static let anchoColumnaTableta: CGFloat = 560

    /// La letra de iPad sube dos pasos de Dynamic Type (hasta `xxLarge`) para que el formulario no parezca un teléfono
    /// estirado. Con una letra que ya es `xxLarge` o más (la persona la agrandó a propósito) no cambia nada, y nunca llega a la
    /// «letra grande» de la app (escala 1.3).
    static func tamanoLetraTableta(_ actual: DynamicTypeSize) -> DynamicTypeSize {
        if actual >= .xxLarge { return actual }
        let todos: [DynamicTypeSize] = DynamicTypeSize.allCases
        guard let indice: Int = todos.firstIndex(of: actual),
              let tope: Int = todos.firstIndex(of: .xxLarge) else { return actual }
        return todos[min(indice + 2, tope)]
    }

    // MARK: AUTH-R4-02 · el logo no queda pegado al borde acostado

    /// Aire sobre el logo en un teléfono acostado (no hay barra de estado): al menos 24 pt desde el borde de arriba.
    static let margenSuperiorLogoAcostado: CGFloat = 24

    // MARK: AUTH-R3-09 · «¿Olvidaste tu contraseña?» sin correo

    /// Lo que dice el campo del correo cuando se toca «¿Olvidaste tu contraseña?» sin haberlo escrito: una sola frase que dice
    /// qué hacer.
    static let ayudaOlvideSinCorreo = "Escribe tu correo y vuelve a tocar «¿Olvidaste tu contraseña?»."

    /// ¿Hace falta pedir el correo antes de mandar las instrucciones? Sin un correo válido no hay a dónde mandarlas.
    static func olvidePideCorreo(correoValido: Bool) -> Bool {
        !correoValido
    }

    // MARK: AUTH-R7-03 · al fallar «Entrar» o «Continuar», la pantalla va al primer error

    /// Pide al marco que lleve un campo a la vista. El `folio` sube con cada intento: tocar «Entrar» dos veces con el mismo
    /// primer error vuelve a desplazar (con el mismo campo a secas, `onChange` no dispararía).
    struct PeticionDesplazo: Equatable {
        let campo: AuthCampo
        let folio: Int
    }

    /// El primer campo con error, en el orden en que se leen en la pantalla. `nil` si ninguno lo tiene.
    static func primerCampoConError(enOrden orden: [AuthCampo], conError: Set<AuthCampo>) -> AuthCampo? {
        orden.first { (campo: AuthCampo) -> Bool in conError.contains(campo) }
    }

    /// La siguiente petición de desplazamiento: con un campo, la misma pantalla pero con folio nuevo; sin campo (no hay error
    /// que mostrar) se deja la anterior tal cual.
    static func siguientePeticion(campo: AuthCampo?, anterior: PeticionDesplazo?) -> PeticionDesplazo? {
        guard let campo else { return anterior }
        return PeticionDesplazo(campo: campo, folio: (anterior?.folio ?? 0) + 1)
    }

    /// Los campos de «Entrar» en el orden de la pantalla.
    static let ordenEntrar: [AuthCampo] = [.correo, .contrasena]
    /// Los campos de «Crea tu cuenta» (paso 1) en el orden de la pantalla.
    static let ordenRegistroPaso1: [AuthCampo] = [.nombre, .apellido, .correo, .celular]
    /// Lo que se ve en «Protege tu cuenta» (paso 2), en el orden de la pantalla: la contraseña y la casilla de términos.
    static let ordenRegistroPaso2: [AuthCampo] = [.contrasenaNueva, .terminos]
    /// Los campos del alta de dos datos (nombre completo y correo, más la casilla de términos), en el orden de la pantalla.
    static let ordenAlta: [AuthCampo] = [.nombre, .correo, .terminos]

    // MARK: AUTH-R7-02 · marcadores cortos con letra grande

    /// Con letra de accesibilidad el campo cabe pocos caracteres y el marcador se cortaba con «…» («Crea una contra…»,
    /// «tucorreo@ejemplo.c…»). Mismo marcador, versión corta que cabe entero. Con letra normal, el de siempre.
    static let marcadoresCortos: [String: String] = [
        "tucorreo@ejemplo.com": "tu@correo.com",
        "Crea una contraseña": "Tu contraseña"
    ]

    /// Lo más largo (en caracteres) que debe tener un marcador corto: el campo con ojo, con la letra máxima, deja ver unos 15.
    static let largoMaximoMarcadorCorto = 14

    /// El marcador que se dibuja: el corto (si hay) con letra grande, el completo en cualquier otro caso.
    static func marcador(_ completo: String, letraGrande: Bool) -> String {
        guard letraGrande, let corto: String = marcadoresCortos[completo] else { return completo }
        return corto
    }
}
