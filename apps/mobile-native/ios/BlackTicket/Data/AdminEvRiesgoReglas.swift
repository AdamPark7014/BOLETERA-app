import Foundation

// M-EVENTOS (iOS) · las reglas de las cuatro hojas que tocan lo público o lo irreversible: publicar, armar el arte, duplicar y
// cancelar. Aquí no hay pantallas: solo lo que decide cada una (qué se dice junto al botón, cuándo se puede publicar, cuándo vale
// una proyección de cancelación, qué texto lleva cada arreglo). Mismos textos que Android (`HojaDePublicar.kt`,
// `HojaDePoster.kt`, `HojasDeRiesgo.kt`). La lógica del negocio (qué falta, qué cuerpo se manda) sigue en `AdminEventosEdicion`.

// MARK: Un fallo para enseñar

/// Lo que salió mal, ya con palabras de persona. `incierto` = el servidor pudo haber hecho lo pedido aunque no contestó bien (sin
/// señal, 500, 502, 504): ahí se avisa que se revise antes de volver a intentarlo, para no publicar, duplicar o cancelar dos veces.
struct AdminEvRiesgoFallo: Equatable {
    enum Clase: Equatable {
        case general
        case sinSenal
        case sinPermiso
        case sesionVencida
    }

    let clase: Clase
    let mensaje: String
    let incierto: Bool

    /// El título cuando la hoja ni siquiera pudo abrir.
    var titulo: String {
        switch clase {
        case .general: return "No se pudo cargar"
        case .sinSenal: return "Sin señal"
        case .sinPermiso: return "Sin permiso para esto"
        case .sesionVencida: return AdminErrores.tituloSesionVencida
        }
    }

    /// Un fallo que dice `AdminEvErrores` (403 explicado, 504 y 503 con sus palabras). `dudaSi` es lo que se agrega cuando el
    /// servidor pudo haber hecho la acción sin que lo supiéramos («Revisa si ya quedó publicado antes de volver a intentarlo.»).
    static func de(_ error: Error, dudaSi: String? = nil) -> AdminEvRiesgoFallo {
        let base: String = AdminEvErrores.mensaje(error)
        guard let api = error as? ApiError else {
            if esCancelacion(error), let duda = dudaSi {
                return AdminEvRiesgoFallo(clase: .general, mensaje: duda, incierto: true)
            }
            return AdminEvRiesgoFallo(clase: .general, mensaje: base, incierto: false)
        }
        if api.esNoAutorizado {
            return AdminEvRiesgoFallo(clase: .sesionVencida, mensaje: AdminErrores.detalleSesionVencida, incierto: false)
        }
        if api.esSinPermiso {
            return AdminEvRiesgoFallo(clase: .sinPermiso, mensaje: base, incierto: false)
        }
        let incierto: Bool = AdminEvRiesgoReglas.esIncierto(codigo: api.codigo)
        var mensaje: String = base
        if incierto, let duda = dudaSi {
            mensaje = base + " " + duda
        }
        let clase: Clase = api.esSinSenal ? Clase.sinSenal : Clase.general
        return AdminEvRiesgoFallo(clase: clase, mensaje: mensaje, incierto: incierto)
    }
}

// MARK: Cómo se arma el arte

/// Las tres maneras de armar el arte: solo con la tipografía de la marca, con el cartel de la persona (tal cual) o sobre una foto.
enum AdminEvRiesgoUsoDelArte: String, CaseIterable, Identifiable {
    case marca
    case cartel
    case foto

    var id: String { rawValue }

    var etiqueta: String {
        switch self {
        case .marca: return "Con la tipografía de la marca"
        case .cartel: return "Es el cartel (se usa tal cual)"
        case .foto: return "Es una foto de fondo"
        }
    }

    /// El cartel y la foto necesitan una imagen elegida; con la tipografía de la marca no.
    var pideImagen: Bool { self != .marca }

    var tituloDelCampo: String {
        switch self {
        case .marca: return ""
        case .cartel: return "Tu cartel"
        case .foto: return "Tu foto"
        }
    }

    func textoDelBoton(tieneArte: Bool) -> String {
        switch self {
        case .marca: return tieneArte ? "Rehacer el arte" : "Armar el arte"
        case .cartel: return "Usar como cartel"
        case .foto: return "Armar el arte con esta foto"
        }
    }

    func ayuda(tieneArte: Bool) -> String {
        var texto: String
        switch self {
        case .marca: texto = "Se arma con el título, la fecha y el recinto del evento."
        case .cartel: texto = "Tu cartel se usa tal cual, sin cambiarle nada."
        case .foto: texto = "Se arma con el título, la fecha y el recinto del evento sobre tu foto."
        }
        if tieneArte { texto += " Reemplaza el arte que tiene hoy." }
        return texto
    }

    static let faltaLaImagen = "Elige primero la imagen."
}

// MARK: Reglas

enum AdminEvRiesgoReglas {

    // MARK: Errores dudosos

    /// ¿El servidor pudo haber hecho la acción aunque no nos contestó bien? Sin respuesta (0), 500, 502 y 504. Un 503 es «ahora no».
    static func esIncierto(codigo: Int) -> Bool {
        codigo == 0 || codigo == 500 || codigo == 502 || codigo == 504
    }

    // MARK: Publicar

    /// Lo que se dice junto a «Publicar evento» mientras no se puede; `nil` = se puede.
    static func faltaParaPublicar(_ lista: AdminEvListaDePublicacion?) -> String? {
        guard let lista else { return "Estoy revisando el evento. Espera un momento." }
        if lista.listo { return nil }
        let faltan: Int = max(lista.bloqueos, 1)
        if faltan == 1 { return "Antes de publicar falta resolver 1 cosa de la lista." }
        return "Antes de publicar faltan \(faltan) cosas de la lista."
    }

    /// Publicar solo se puede con la lista en verde, un evento en borrador y nada más en curso. Nunca sin la lista.
    static func sePuedePublicar(lista: AdminEvListaDePublicacion?, esBorrador: Bool, ocupado: Bool) -> Bool {
        if ocupado || !esBorrador { return false }
        guard let lista else { return false }
        return lista.listo
    }

    /// Cuánto de la lista está en orden, de 0 a 1.
    static func parteCumplida(_ lista: AdminEvListaDePublicacion) -> Double {
        if lista.total <= 0 { return 0 }
        let parte: Double = Double(lista.cumplidos) / Double(lista.total)
        return min(max(parte, 0), 1)
    }

    static func textoDelAvance(_ lista: AdminEvListaDePublicacion) -> String {
        "\(lista.cumplidos) de \(lista.total) puntos en orden"
    }

    /// El texto del botón que arregla un punto de la lista.
    static func textoDelArreglo(_ arreglo: AdminEvArreglo, etiquetaDelServidor: String?) -> String {
        switch arreglo {
        case .horarios: return "Completar los horarios"
        case .canales: return "Repartir los canales"
        case .poster: return "Agregar el arte"
        case .zonas: return "Revisar las zonas"
        case .datos: return "Revisar los datos"
        case .igualarAforo:
            let etiqueta: String = (etiquetaDelServidor ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            return etiqueta.isEmpty ? "Igualar el cupo al mapa" : etiqueta
        case .mapa: return "Ver el mapa del recinto"
        case .ninguno: return ""
        }
    }

    /// Un punto en rojo o en ámbar con arreglo lleva su botón; uno en orden o sin arreglo, no.
    static func llevaBoton(_ punto: AdminEvPunto) -> Bool {
        if !(punto.bloquea || punto.avisa) { return false }
        return AdminEvEdicion.arregloDelPunto(punto) != AdminEvArreglo.ninguno
    }

    /// «120 lugares en 8 secciones ya se pueden vender.» o «Ya se puede comprar.».
    static func textoDePublicado(_ publicado: AdminEvPublicado) -> String {
        if publicado.butacas <= 0 { return "Ya se puede comprar." }
        let lugares: String = publicado.butacas == 1 ? "1 lugar" : "\(Formato.entero(publicado.butacas)) lugares"
        let verbo: String = publicado.butacas == 1 ? "se puede" : "se pueden"
        if publicado.secciones <= 0 { return "\(lugares) ya \(verbo) vender." }
        let secciones: String = publicado.secciones == 1 ? "1 sección" : "\(Formato.entero(publicado.secciones)) secciones"
        return "\(lugares) en \(secciones) ya \(verbo) vender."
    }

    /// Lo que se avisa arriba cuando el evento ya no es un borrador; `nil` = es un borrador.
    static func avisoDelEstado(_ estado: String) -> String? {
        switch estado {
        case "DRAFT": return nil
        case "CANCELLED": return "Este evento está cancelado: ya no se publica."
        case "COMPLETED": return "Este evento ya terminó."
        default: return "Este evento ya está publicado. Esta es la revisión de ahora."
        }
    }

    // MARK: Duplicar

    /// La fecha con la que abre «Duplicar»: una semana después del evento; si eso ya pasó, una semana desde ahora. Vacía si el
    /// evento no tiene una fecha válida (la persona la elige).
    static func fechaPropuestaParaLaCopia(inicioLocal: String, ahoraLocal: String) -> String {
        guard let base = AdminEvFecha.sumarDias(inicioLocal, 7) else { return "" }
        if AdminEvFecha.esValida(ahoraLocal) && base < ahoraLocal {
            return AdminEvFecha.sumarDias(ahoraLocal, 7) ?? base
        }
        return base
    }

    /// De lo que falta para duplicar, lo que va debajo del campo de la fecha (fecha inválida o ya pasada).
    static func errorDeLaFechaDeCopia(falta: String?, inicio: String) -> String? {
        guard let falta else { return nil }
        if !AdminEvFecha.esValida(inicio) || falta.contains("pasó") { return falta }
        return nil
    }

    /// De lo que falta para duplicar, lo que va debajo del título.
    static func errorDelTituloDeCopia(falta: String?) -> String? {
        guard let falta else { return nil }
        return falta.contains("título") ? falta : nil
    }

    // MARK: Cancelar

    /// Lo que identifica lo que se proyectó: el motivo, de quién es la causa y, si es ajena, su justificación. Si cambia, la
    /// proyección ya no vale. La justificación solo cuenta cuando la causa es ajena (con causa del organizador no se manda).
    static func firmaDeCancelacion(motivo: String, imputable: Bool?, justificacion: String) -> String {
        let m: String = motivo.trimmingCharacters(in: .whitespacesAndNewlines)
        let j: String = justificacion.trimmingCharacters(in: .whitespacesAndNewlines)
        if imputable == true { return "organizador|\(m)" }
        if imputable == false { return "ajena|\(m)|\(j)" }
        return "sin-causa|\(m)"
    }

    /// La justificación que se manda: solo con causa ajena.
    static func justificacionQueSeManda(imputable: Bool, justificacion: String) -> String {
        imputable ? "" : justificacion
    }

    /// Cancelar de verdad exige DOS cosas: una proyección que todavía vale y el nombre del evento escrito. Sin las dos no hay
    /// `dryRun: false`.
    static func puedeCancelarDeVerdad(proyeccionVigente: Bool, escrito: String, titulo: String) -> Bool {
        if !proyeccionVigente { return false }
        return AdminEvEdicion.confirmaElNombre(escrito: escrito, titulo: titulo)
    }

    /// La pregunta fuerte antes de mover dinero.
    static func mensajeDeConfirmacionDeCancelar(_ proyeccion: AdminEvProyeccion) -> String {
        if proyeccion.ordenes <= 0 {
            return "No hay órdenes pagadas: solo se cancela el evento. No se puede deshacer."
        }
        let total: String = Formato.pesos(proyeccion.total, decimales: 2)
        let cuantas: String = proyeccion.ordenes == 1 ? "1 orden" : "\(Formato.entero(proyeccion.ordenes)) órdenes"
        let verbo: String = proyeccion.ordenes == 1 ? "se devuelve" : "se devuelven"
        var texto: String = "Se cancela el evento y \(verbo) \(cuantas) por un total de \(total)."
        if proyeccion.bonificacion > 0 {
            texto += " Incluye \(Formato.pesos(proyeccion.bonificacion, decimales: 2)) de bonificación a los compradores."
        }
        return texto + " No se puede deshacer."
    }

    /// «Bonificación a compradores (20 %)».
    static func etiquetaDeLaBonificacion(tasa: Double) -> String {
        if tasa <= 0 { return "Bonificación a compradores" }
        return "Bonificación a compradores (\(Formato.porcentaje(tasa * 100).replacingOccurrences(of: " ", with: "\u{00A0}")))"
    }

    /// «2 órdenes no se pudieron devolver. Revísalas en Órdenes y vuelve a intentarlo:».
    static func textoDeLasFallidas(_ cuantas: Int) -> String {
        if cuantas == 1 { return "1 orden no se pudo devolver. Revísala en Órdenes y vuelve a intentarlo:" }
        return "\(cuantas) órdenes no se pudieron devolver. Revísalas en Órdenes y vuelve a intentarlo:"
    }
}
