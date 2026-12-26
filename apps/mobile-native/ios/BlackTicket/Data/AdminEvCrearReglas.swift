import Foundation

// M-EVENTOS (iOS) · Crear evento: las reglas chicas de la pantalla (a qué paso lleva una falta, qué se dice, cómo se limpia lo que
// se teclea). La lógica de negocio (revisar el borrador, repartir el aforo, los cuerpos de las peticiones) vive en
// `AdminEventosCrear.swift`; aquí solo está lo que decide la pantalla, para poder probarlo sin dibujarla. Mismos textos y mismas
// reglas que Android (`CrearEvento.kt` y `SeccionesDeBorrador.kt`).

/// A dónde lleva «Crear evento» en el último paso del flujo a mano.
enum AdminEvCrearDestino: Equatable {
    /// No falta nada: se crea.
    case crear
    /// Falta algo que se arregla en otro paso (el primero de todos).
    case irAlPaso(Int)
    /// Solo faltan cosas de este mismo paso (las funciones extra): se dicen aquí.
    case mostrarAqui
}

/// Un dato que la IA leyó, listo para pintarse como pastilla: «Título · Del cartel».
struct AdminEvCrearOrigen: Equatable, Identifiable {
    let clave: String
    let nombre: String
    /// `cartel`, `texto`, `deducido` o `falta`.
    let origen: String
    /// «Del cartel», «De lo que escribiste», «Deducido» o «No se encontró».
    let etiqueta: String
    /// La frase del cartel o del texto que respalda el dato (puede venir vacía).
    let cita: String

    var id: String { clave }

    /// Lo que dice la pastilla.
    var texto: String { "\(nombre) · \(etiqueta)" }
}

enum AdminEvCrearReglas {
    /// Lo más que se le manda a la IA (el servidor corta en 6,000).
    static let maximoDeLetrasIA: Int = 6000

    /// Los cuatro pasos del flujo a mano (los mismos nombres que Android).
    static let pasos: [String] = ["Datos", "Fecha y recinto", "Zonas y precios", "Revisar y crear"]

    /// La frase de ejemplo para probar la IA sin escribir.
    static let ejemploParaIA: String =
        "Concierto de Los Ángeles Azules el 14 de marzo a las 8 pm en el Auditorio Citibanamex, general $650 y VIP $1,800"

    private static func limpio(_ texto: String) -> String {
        texto.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // MARK: Dictado

    /// Lo dictado se suma a lo que ya estaba escrito, separado por un espacio, sin pasar del tope.
    static func unirDictado(base: String, dicho: String) -> String {
        let antes: String = limpio(base)
        let nuevo: String = limpio(dicho)
        var unido: String = antes
        if antes.isEmpty {
            unido = nuevo
        } else if !nuevo.isEmpty {
            unido = antes + " " + nuevo
        }
        return String(unido.prefix(maximoDeLetrasIA))
    }

    // MARK: Faltas

    /// «Falta 1 cosa» o «Faltan 3 cosas».
    static func titularDeFaltas(_ cantidad: Int) -> String {
        cantidad == 1 ? "Falta 1 cosa" : "Faltan \(cantidad) cosas"
    }

    /// Lo que se dice al pie cuando ya se intentó seguir o crear con faltas.
    static func avisoAlPie(_ cantidad: Int, paraCrear: Bool = true) -> String {
        let para: String = paraCrear ? " para crearlo." : " para seguir."
        return titularDeFaltas(cantidad) + para + (cantidad == 1 ? " Está marcada en rojo." : " Están marcadas en rojo.")
    }

    /// El mensaje de la falta de este campo (y de esta zona o función), solo cuando ya se intentó seguir.
    static func mensajeDe(_ faltas: [AdminEvFalta], campo: AdminEvCampo, indice: Int? = nil, mostrar: Bool) -> String? {
        if !mostrar { return nil }
        let encontrada: AdminEvFalta? = faltas.first(where: { (f: AdminEvFalta) -> Bool in f.campo == campo && f.indice == indice })
        return encontrada?.mensaje
    }

    /// Las faltas que se arreglan en este paso del flujo a mano. Las funciones extra se ven en el último paso.
    static func faltasDelPaso(_ faltas: [AdminEvFalta], paso: Int) -> [AdminEvFalta] {
        let ultimo: Int = pasos.count - 1
        return faltas.filter { (f: AdminEvFalta) -> Bool in
            if f.campo == .funciones { return paso == ultimo }
            return AdminEvRevision.pasoDeLaFalta(f.campo) == paso
        }
    }

    /// Qué pasa al tocar «Crear evento» en el último paso: crea, o sube al primer paso que tiene algo por arreglar.
    static func destinoAlCrear(_ faltas: [AdminEvFalta]) -> AdminEvCrearDestino {
        if faltas.isEmpty { return .crear }
        var primero: Int? = nil
        for f in faltas where f.campo != .funciones {
            let paso: Int = AdminEvRevision.pasoDeLaFalta(f.campo)
            if let actual = primero {
                if paso < actual { primero = paso }
            } else {
                primero = paso
            }
        }
        if let primero { return .irAlPaso(primero) }
        return .mostrarAqui
    }

    // MARK: Lo que se teclea

    /// Solo dígitos, hasta `maximo` (cupo, edad).
    static func soloDigitos(_ texto: String, maximo: Int) -> String {
        var salida: String = ""
        for c in texto {
            if c >= "0" && c <= "9" {
                salida.append(c)
                if salida.count >= maximo { break }
            }
        }
        return salida
    }

    /// Un precio mientras se escribe: dígitos y un solo punto o coma, hasta 7 enteros y 2 decimales.
    static func limpiarPrecio(_ texto: String) -> String {
        var salida: String = ""
        var hayDecimal: Bool = false
        var enteros: Int = 0
        var decimales: Int = 0
        for c in texto {
            if c >= "0" && c <= "9" {
                if hayDecimal {
                    if decimales >= 2 { continue }
                    decimales += 1
                } else {
                    if enteros >= 7 { continue }
                    enteros += 1
                }
                salida.append(c)
            } else if (c == "." || c == ",") && !hayDecimal {
                hayDecimal = true
                salida.append(c)
            }
        }
        return salida
    }

    // MARK: El borrador

    /// El borrador que contesta la IA, listo para revisarse: sin artistas repetidos y con una zona en blanco si no leyó ninguna.
    static func borradorDeLaIA(_ b: AdminEvBorrador, ahora: Date) -> AdminEvBorrador {
        var nuevo: AdminEvBorrador = b
        var artistas: [String] = []
        for a in b.artistas {
            artistas = agregarArtista(a, a: artistas)
        }
        nuevo.artistas = artistas
        if nuevo.zonas.isEmpty {
            nuevo.zonas = AdminEvBorrador.enBlanco(ahora: ahora).zonas
        }
        return nuevo
    }

    /// Suma un artista sin repetir (sin importar mayúsculas) y sin espacios de más.
    static func agregarArtista(_ nombre: String, a lista: [String]) -> [String] {
        let nuevo: String = limpio(nombre)
        if nuevo.isEmpty { return lista }
        let yaEsta: Bool = lista.contains(where: { (a: String) -> Bool in a.caseInsensitiveCompare(nuevo) == .orderedSame })
        if yaEsta { return lista }
        return lista + [nuevo]
    }

    /// El borrador con el recinto elegido: id, nombre y ciudad salen del recinto. Si el id no existe, queda igual.
    static func conRecinto(_ b: AdminEvBorrador, id: String, recintos: [AdminEvRecinto]) -> AdminEvBorrador {
        guard let r = recintos.first(where: { (x: AdminEvRecinto) -> Bool in x.id == id }) else { return b }
        var nuevo: AdminEvBorrador = b
        nuevo.recintoId = r.id
        nuevo.recintoTexto = r.nombre
        nuevo.ciudad = r.ciudad
        return nuevo
    }

    /// La función con el recinto elegido.
    static func funcionConRecinto(_ f: AdminEvFuncionBorrador, id: String, recintos: [AdminEvRecinto]) -> AdminEvFuncionBorrador {
        guard let r = recintos.first(where: { (x: AdminEvRecinto) -> Bool in x.id == id }) else { return f }
        var nueva: AdminEvFuncionBorrador = f
        nueva.recintoId = r.id
        nueva.recintoTexto = r.nombre
        nueva.ciudad = r.ciudad
        return nueva
    }

    /// Otra función: un día después de la última (o del evento) y en el mismo recinto.
    static func nuevaFuncion(_ b: AdminEvBorrador, recintos: [AdminEvRecinto]) -> AdminEvFuncionBorrador {
        let ultima: String = b.funciones.last?.inicio ?? ""
        let base: String = limpio(ultima).isEmpty ? b.inicio : ultima
        let sugerida: String = AdminEvFecha.sumarDias(base, 1) ?? ""
        let recinto: AdminEvRecinto? = recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == b.recintoId })
        return AdminEvFuncionBorrador(
            inicio: sugerida, puertas: "", recintoTexto: recinto?.nombre ?? b.recintoTexto,
            ciudad: recinto?.ciudad ?? b.ciudad, recintoId: b.recintoId)
    }

    // MARK: Textos

    /// Lo que se dice del arte: con cartel, ese cartel es el arte.
    static func notaDelArte(conCartel: Bool) -> String {
        if conCartel {
            return "El evento se crea como borrador y tu cartel queda como su arte. Nadie lo ve hasta que lo publiques."
        }
        return "El evento se crea como borrador: nadie lo ve hasta que lo publiques."
    }

    /// Cuando la IA leyó un recinto que no es de la organización: se dice y se pide elegir uno.
    static func notaDeRecinto(_ b: AdminEvBorrador) -> String? {
        let leido: String = limpio(b.recintoTexto)
        if limpio(b.recintoId).isEmpty && !leido.isEmpty {
            return "Leí «\(leido)», pero no es uno de tus recintos. Elige el que corresponde."
        }
        return nil
    }

    /// «Cupo de todas las zonas: 3,000 de 8,000 lugares del recinto.»; `nil` si todavía no hay cupo.
    static func textoDelCupo(total: Int, aforo: Int) -> String? {
        if total <= 0 { return nil }
        if aforo > 0 {
            return "Cupo de todas las zonas: \(Formato.entero(total)) de \(Formato.entero(aforo)) lugares del recinto."
        }
        return "Cupo de todas las zonas: \(Formato.entero(total)) lugares."
    }

    /// «$650 · 3,000» de una zona, para el resumen.
    static func resumenDeZona(_ z: AdminEvZonaBorrador) -> String {
        let precio: String = z.precio > 0 ? Formato.pesos(z.precio) : "Sin precio"
        var cupo: String = "sin cupo"
        if let c = z.cupo { cupo = Formato.entero(c) }
        return precio + " · " + cupo
    }

    /// Cuándo abre y cierra una fase de venta que leyó la IA: «vie 5 feb 2027 · 10:00 a. m. → …».
    static func cuandoDeLaFase(_ f: AdminEvFaseBorrador) -> String {
        var partes: [String] = []
        for t in [f.abre, f.cierra] {
            let texto: String = limpio(t)
            if texto.isEmpty { continue }
            let etiqueta: String = AdminEvFecha.etiqueta(texto)
            partes.append(etiqueta.isEmpty ? texto : etiqueta)
        }
        return partes.joined(separator: " → ")
    }

    /// «Se crearon 3 funciones.»; `nil` si es una sola.
    static func textoDeLasFunciones(_ cantidad: Int) -> String? {
        cantidad > 1 ? "Se crearon \(cantidad) funciones." : nil
    }

    /// Lo que se dice al fallar el alta. Si no hubo respuesta (sin señal, tiempo agotado) el evento pudo haberse creado: se avisa
    /// para que nadie lo cree dos veces.
    static func mensajeAlCrear(_ error: Error) -> String {
        let base: String = AdminEvErrores.mensaje(error)
        if let api = error as? ApiError, api.codigo == 0 || api.codigo == 502 || api.codigo == 504 {
            return base + " Antes de intentarlo otra vez, revisa en Eventos que no se haya creado."
        }
        return base
    }

    /// Lo que se le dice a la persona tras armar el arte: los avisos del servidor, o que no salió.
    static func avisosDelArte(_ r: AdminEvResultadoPoster) -> [String] {
        if !r.avisos.isEmpty { return r.avisos }
        if !r.bien { return ["No se pudo armar el arte. Inténtalo otra vez."] }
        return []
    }

    // MARK: Origen de lo que leyó la IA

    /// Los datos del borrador que la IA marcó con origen, en el orden pedido. Si el borrador no es de la IA, ninguno.
    static func origenes(_ b: AdminEvBorrador, claves: [(clave: String, nombre: String)]) -> [AdminEvCrearOrigen] {
        if b.origen != "ia" { return [] }
        var salida: [AdminEvCrearOrigen] = []
        for par in claves {
            guard let dato = b.evidencia[par.clave] else { continue }
            let etiqueta: String = dato.etiqueta
            if etiqueta.isEmpty { continue }
            salida.append(AdminEvCrearOrigen(
                clave: par.clave, nombre: par.nombre, origen: dato.origen, etiqueta: etiqueta, cita: dato.cita))
        }
        return salida
    }
}
