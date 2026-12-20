import Foundation
import CoreGraphics

// Ronda 8 de la PUERTA (capataz R6, informe B): reglas puras de lo que se lee en el Perfil, en En vivo, en el veredicto sin
// señal y en los códigos de demostración. Todo se prueba sin pantalla (`PuertaRonda8Tests`). Nada aquí lee el reloj.
//
// Una sola verdad por dato (Adam, 19-12-2026):
//   - «Todo enviado» SOLO si no queda nada pendiente: ni la cola de escaneos sin enviar ni pases de este aparato que el
//     servidor todavía no cuenta (`EnvioPuerta`). Perfil, En vivo y la hoja de cerrar sesión leen la MISMA función.
//   - Todas las tarjetas de En vivo (anillo, «Adentro ahora», «Faltan», «Salieron», «Por puerta») se calculan con la MISMA
//     base: lo que dice el servidor MÁS lo de este aparato que el servidor aún no cuenta, y lo dicen («Incluye 2 sin
//     confirmar»). Así entradas − salidas = adentro, entradas + faltan = esperados y la suma por puerta = adentro
//     (`EnVivoPuerta`).

// MARK: Operaciones sobre la cola por modo

extension ConteoDeCola {
    /// La suma de dos conteos, entrada con entrada y salida con salida.
    func mas(_ otro: ConteoDeCola) -> ConteoDeCola {
        ConteoDeCola(entradas: entradas + otro.entradas, salidas: salidas + otro.salidas)
    }

    /// Un pase más: una salida suma a `salidas`; la entrada y el reingreso suman a `entradas`.
    func conPase(_ accion: AccionPuerta) -> ConteoDeCola {
        accion == .salida
            ? ConteoDeCola(entradas: entradas, salidas: salidas + 1)
            : ConteoDeCola(entradas: entradas + 1, salidas: salidas)
    }

    /// Lo que salió de la cola entre `antes` y `despues` (se envió al servidor o se descartó). Nunca negativo.
    static func quePartio(antes: ConteoDeCola, despues: ConteoDeCola) -> ConteoDeCola {
        ConteoDeCola(
            entradas: max(0, antes.entradas - despues.entradas),
            salidas: max(0, antes.salidas - despues.salidas)
        )
    }
}

// MARK: PU6-01 · un solo estado de envío

/// Cómo va el envío de lo escaneado: el texto que se lee en el Perfil, en En vivo y en la hoja de cerrar sesión.
struct EstadoDeEnvio: Equatable {
    enum Clase: Equatable {
        /// La cola se está mandando ahora.
        case enviando
        /// Hay escaneos guardados en el teléfono que aún no salen.
        case enCola
        /// Todo salió, pero el servidor todavía no cuenta algún pase de este aparato.
        case esperandoAlServidor
        /// Sin señal, sin nada pendiente.
        case sinSenalSinPendientes
        /// Nada pendiente y con señal.
        case todoEnviado
    }

    let clase: Clase
    let texto: String

    /// ¿Falta algo? Solo «Todo enviado» y «Sin señal · nada pendiente» dicen que no.
    var hayPendiente: Bool {
        clase != .todoEnviado && clase != .sinSenalSinPendientes
    }

    /// «Todo enviado» y nada más: la única frase que afirma que no falta nada.
    var todoEnviado: Bool { clase == .todoEnviado }
}

enum EnvioPuerta {

    /// El estado único de envío.
    /// - `enCola`: escaneos guardados en el teléfono, sin enviar.
    /// - `sinConfirmar`: pases de este aparato que el servidor todavía no cuenta. Incluye los de `enCola`, los enviados que
    ///   aún no regresan en una lectura de En vivo y, en la versión de pruebas, los pases de demostración.
    static func estado(hayRed: Bool, enCola: Int, sinConfirmar: Int, sincronizando: Bool) -> EstadoDeEnvio {
        let cola = max(0, enCola)
        let sin = max(cola, max(0, sinConfirmar))
        if cola > 0 {
            let clase: EstadoDeEnvio.Clase = sincronizando ? .enviando : .enCola
            return EstadoDeEnvio(
                clase: clase,
                texto: ReglasPuerta.estadoDeSincronizacion(hayRed: hayRed, pendientes: cola, sincronizando: sincronizando)
            )
        }
        if sin > 0 {
            return EstadoDeEnvio(clase: .esperandoAlServidor, texto: "Enviado · esperando al servidor (\(Formato.entero(sin)))")
        }
        if !hayRed {
            return EstadoDeEnvio(clase: .sinSenalSinPendientes, texto: "Sin señal · nada pendiente")
        }
        return EstadoDeEnvio(clase: .todoEnviado, texto: "Todo enviado")
    }

    /// Lo que se agrega a «¿Cerrar sesión?» en la puerta. Honesto: con escaneos sin enviar dice cuántos y que se pierden si no
    /// hay señal antes de salir; con pases sin confirmar dice cuántos; «Todo lo escaneado ya se envió» SOLO sin nada
    /// pendiente. Con la lista sin señal en el aparato dice que se borra al salir. `nil` si no hay nada que decir.
    static func avisoDeCierre(enCola: Int, sinConfirmar: Int, hayLista: Bool, aparato: String) -> String? {
        let cola = max(0, enCola)
        let sin = max(cola, max(0, sinConfirmar))
        if cola > 0 {
            return ReglasPuerta.avisoDeCierre(pendientes: cola, hayLista: hayLista, aparato: aparato)
        }
        if sin > 0 {
            let cuantos = sin == 1 ? "1 pase de este \(aparato)" : "\(Formato.entero(sin)) pases de este \(aparato)"
            var texto = "Ya se enviaron tus escaneos, pero el servidor aún no cuenta \(cuantos). Espera unos segundos antes de salir."
            if hayLista { texto += " La lista de boletos sin señal de este \(aparato) se borra al salir." }
            return texto
        }
        return ReglasPuerta.avisoDeCierreConCola(pendientes: 0, hayLista: hayLista, aparato: aparato)
    }
}

// MARK: PU6-02 · las cifras de En vivo salen todas de la misma base

/// Una fila de «Por puerta». La fila «Este teléfono» lleva lo que el servidor aún no cuenta y no se sabe de qué puerta es.
struct FilaDePuertaEnVivo: Equatable, Identifiable {
    let id: String
    let nombre: String
    let entraron: Int
    let salieron: Int
    /// Con signo solo en la fila de este aparato (una salida sin confirmar puede restar a lo que cuenta el servidor).
    let dentro: Int
    let esteAparato: Bool
    /// Cuántos rebotaron en esta puerta por ser la equivocada (`wrongGate`). 0 si el API no lo manda o es la fila de este aparato.
    var rebotes = 0
}

/// Todo lo que En vivo enseña, con una sola base: servidor + lo de este aparato que el servidor aún no cuenta.
struct CifrasEnVivo: Equatable {
    let entraron: Int
    let salieron: Int
    /// Entraron − salieron, sin bajar de 0.
    let dentro: Int
    let esperados: Int
    /// Esperados − entraron, sin bajar de 0.
    let faltan: Int
    /// Entraron / esperados, de 0 a 1.
    let avance: Double
    /// Lo de este aparato que el servidor aún no cuenta (ya está sumado en las cifras de arriba).
    let sinConfirmar: ConteoDeCola
    let filas: [FilaDePuertaEnVivo]

    var totalSinConfirmar: Int { sinConfirmar.total }

    /// «Incluye 2 sin confirmar»; `nil` si no hay nada sin confirmar.
    var rotulo: String? { EnVivoPuerta.rotulo(totalSinConfirmar) }
}

enum EnVivoPuerta {

    /// Entraron − salieron, sin bajar de 0, con lo de este aparato sumado a cada lado.
    static func dentro(entraron: Int, salieron: Int, sinConfirmar: ConteoDeCola) -> Int {
        ReglasPuerta.dentroCoherente(
            entraron: max(0, entraron) + max(0, sinConfirmar.entradas),
            salieron: max(0, salieron) + max(0, sinConfirmar.salidas)
        )
    }

    /// «Incluye 2 sin confirmar», o `nil` con 0.
    static func rotulo(_ sinConfirmar: Int) -> String? {
        sinConfirmar > 0 ? "Incluye \(Formato.entero(sinConfirmar)) sin confirmar" : nil
    }

    /// La regla única. `entraron`, `salieron`, `esperados` y `porPuerta` son del servidor; `sinConfirmar` es de este aparato.
    ///
    /// Invariantes (probados en `PuertaRonda8Tests`):
    ///   - `dentro = max(0, entraron − salieron)`;
    ///   - `entraron + faltan = esperados` mientras entraron ≤ esperados (`faltan` nunca es negativo);
    ///   - con puertas completas del servidor, la suma de `dentro` de las filas = `dentro` (la fila de este aparato lleva la
    ///     diferencia).
    static func cifras(
        entraron: Int,
        salieron: Int,
        esperados: Int,
        porPuerta: [PuertaPorPuerta],
        sinConfirmar: ConteoDeCola
    ) -> CifrasEnVivo {
        let entradasLocales = max(0, sinConfirmar.entradas)
        let salidasLocales = max(0, sinConfirmar.salidas)
        let entraronTotal = max(0, entraron) + entradasLocales
        let salieronTotal = max(0, salieron) + salidasLocales
        let esperadosTotal = max(0, esperados)
        let dentroTotal = ReglasPuerta.dentroCoherente(entraron: entraronTotal, salieron: salieronTotal)
        let faltan = max(0, esperadosTotal - entraronTotal)
        let avance: Double = esperadosTotal > 0
            ? min(1, max(0, Double(entraronTotal) / Double(esperadosTotal)))
            : 0
        var filas: [FilaDePuertaEnVivo] = porPuerta.map { (p: PuertaPorPuerta) -> FilaDePuertaEnVivo in
            FilaDePuertaEnVivo(
                id: p.id, nombre: p.nombre, entraron: p.entraron, salieron: p.salieron, dentro: p.dentro, esteAparato: false,
                rebotes: p.rebotes
            )
        }
        if entradasLocales + salidasLocales > 0 {
            filas.append(FilaDePuertaEnVivo(
                id: "este-aparato", nombre: "Este aparato · sin confirmar",
                entraron: entradasLocales, salieron: salidasLocales, dentro: entradasLocales - salidasLocales,
                esteAparato: true
            ))
        }
        return CifrasEnVivo(
            entraron: entraronTotal,
            salieron: salieronTotal,
            dentro: dentroTotal,
            esperados: esperadosTotal,
            faltan: faltan,
            avance: avance,
            sinConfirmar: ConteoDeCola(entradas: entradasLocales, salidas: salidasLocales),
            filas: filas
        )
    }

    /// Lo mismo, desde la lectura del servidor.
    static func cifras(_ datos: PuertaEnVivo, sinConfirmar: ConteoDeCola) -> CifrasEnVivo {
        cifras(
            entraron: datos.entraron, salieron: datos.salieron, esperados: datos.esperados,
            porPuerta: datos.porPuerta, sinConfirmar: sinConfirmar
        )
    }

    /// El texto de una cifra con signo («+2», «−1», «0»), para la fila de este aparato.
    static func conSigno(_ valor: Int) -> String {
        if valor > 0 { return "+\(Formato.entero(valor))" }
        if valor < 0 { return "−\(Formato.entero(-valor))" }
        return "0"
    }

    /// Lo que dice una fila de «Por puerta», TODO con rótulo: «Entraron 5 · Salieron 1 · Dentro 4» (PU6-10: antes un «4» verde
    /// sin rótulo).
    static func renglonDePuerta(_ fila: FilaDePuertaEnVivo) -> String {
        let dentro: String = fila.esteAparato ? conSigno(fila.dentro) : Formato.entero(fila.dentro)
        return "Entraron \(Formato.entero(fila.entraron)) · Salieron \(Formato.entero(fila.salieron)) · Dentro \(dentro)"
    }
}

// MARK: PU6-03 · «sin señal» dice dos cosas distintas

/// Lo que se pinta grande en un AVISO: la palabra, un chip chico y, si hace falta, la orden en una caja.
struct CabeceraDeAviso: Equatable {
    let palabra: String
    /// «SIN SEÑAL» como dato secundario (nunca como palabra gigante común a dos acciones).
    let chip: String?
    /// La orden en caja aparte («ENTRA DE NUEVO»); `nil` cuando la palabra grande ya es la orden.
    let accion: String?
}

enum SinSenalPuerta {
    /// El aviso por falta de señal: nada se marcó, hay que volver a escanear.
    static let repite = "REPITE EL ESCANEO"
    /// El chip secundario de las dos variantes.
    static let chipSinSenal = "SIN SEÑAL"

    /// El titular del pase que se dejó pasar SIN poder comprobarlo (se validó en el teléfono, sin firma).
    static func titularSinConfirmar(_ accion: AccionPuerta) -> String {
        switch accion {
        case .entrada: return "PASA SIN CONFIRMAR"
        case .salida: return "SALE SIN CONFIRMAR"
        case .reingreso: return "REINGRESA SIN CONFIRMAR"
        }
    }

    static func cabecera(de aviso: AvisoPuerta) -> CabeceraDeAviso {
        if aviso.tipo == .sinSenal {
            return CabeceraDeAviso(palabra: repite, chip: chipSinSenal, accion: nil)
        }
        return CabeceraDeAviso(palabra: aviso.titulo, chip: nil, accion: ReglasPuerta.accionDeAviso(aviso.tipo))
    }

    // Fondos del veredicto, en 0xRRGGBB (blanco sobre cada uno ≥ 7:1).
    /// «REPITE EL ESCANEO»: el café del aviso, con wifi tachado.
    static let fondoRepite: UInt32 = 0x8A3D06
    /// «PASA SIN CONFIRMAR»: un verde oliva que no se confunde con el verde pleno de «PASE» (0B5A29) ni con el café de arriba;
    /// lleva candado y borde de rayas.
    static let fondoSinConfirmar: UInt32 = 0x3F5B12
    static let fondoPase: UInt32 = 0x0B5A29
    static let fondoRechazo: UInt32 = 0x9B1111

    /// Ícono por variante (el segundo canal además del color).
    static let iconoRepite = "wifi.slash"
    static let iconoSinConfirmar = "lock.open.fill"
}

// MARK: PU4-11 · la hoja del veredicto no deja asomar el encabezado

enum HojaVeredicto {
    /// ¿La hoja cubre TODA la pantalla? En tableta y con el teléfono acostado o con letra grande, una hoja parcial dejaba
    /// asomar cortados el chip «Función de hoy», los contadores y «Perfil» (PU6-08, PU4-11). De pie y con letra normal, la
    /// hoja sube desde abajo y la cámara se sigue viendo.
    static func cubreTodo(apaisado: Bool, escalaDeLetra: CGFloat, tableta: Bool) -> Bool {
        tableta || apaisado || escalaDeLetra >= ReglasVeredicto.letraTope
    }

    /// Qué parte del alto cubre: 1 si cubre todo; si no, la de siempre.
    static func fraccion(apaisado: Bool, escalaDeLetra: CGFloat, tableta: Bool, conAviso: Bool) -> CGFloat {
        if cubreTodo(apaisado: apaisado, escalaDeLetra: escalaDeLetra, tableta: tableta) { return 1 }
        return ReglasVeredicto.fraccionDeAlto(
            apaisado: apaisado, escalaDeLetra: escalaDeLetra, tableta: tableta, conAviso: conAviso
        )
    }

    /// El alto con el que se miden las letras: el de la hoja sin lo que le quitan la isla (arriba, solo si la hoja cubre todo) y
    /// la barra de inicio (abajo, siempre: la hoja sube desde el borde de la pantalla).
    static func altoUtil(altoHoja: CGFloat, margenArriba: CGFloat, margenAbajo: CGFloat) -> CGFloat {
        max(altoHoja - margenArriba - margenAbajo, 0)
    }

    /// ¿Va el ícono arriba de la palabra? Con la hoja baja (teléfono acostado) va al lado.
    static func iconoArriba(altoUtil: CGFloat) -> Bool { altoUtil >= 400 }
}

// MARK: PU6-04 / PU5-05 · códigos de demostración (solo la versión de pruebas los usa)

/// Un código por veredicto, estable. El campo de demostración y el capturador usan esta tabla.
enum CodigoDemoPuerta: String, CaseIterable, Equatable {
    /// PASE (o SALIDA si el modo elegido es Salida).
    case pase
    /// PASE, siempre en entrada.
    case entrada
    /// SALIDA, siempre.
    case salida
    /// YA ENTRÓ (rojo, con «Posible reventa o copia»).
    case yaEntro = "yaentro"
    /// BOLETO NO VÁLIDO (rojo; cancelado, reembolsado o transferido).
    case rechazo
    /// NO ES UN BOLETO (rojo; un QR que no es de Black Ticket).
    case noEsBoleto = "noboleto"
    /// REPITE EL ESCANEO (café; sin señal, el boleto no se marcó). Alias: `demo:aviso`.
    case repite
    /// SESIÓN VENCIDA · ENTRA DE NUEVO (café; el servidor contestó 401).
    case vencida
    /// SIN PERMISO · AVISA A SUPERVISIÓN (café; el servidor contestó 403).
    case sinPermiso = "sinpermiso"
    /// PASA SIN CONFIRMAR (verde oliva; se validó en el teléfono, sin firma). Sigue el modo elegido.
    case sinConfirmar = "sinconfirmar"
    /// El mismo pase sin confirmar, pero con memoria: la segunda vez dice «YA ENTRÓ» sin señal. Alias antiguo: `demo:sinred`.
    case sinRed = "sinred"

    /// El texto que va en el campo cuando está vacío. Empieza con «DEBUG» y contiene «demo:pase»: el capturador lo reconoce
    /// por ahí y, al verlo, no tiene nada que borrar.
    static let marcador = "DEBUG · demo:pase · demo:salida · demo:yaentro · demo:rechazo · demo:noboleto · demo:repite · demo:sinconfirmar"

    /// ¿El texto es de demostración (lleva «demo:»)? Un texto así NUNCA se manda al servidor como si fuera un QR.
    static func esDeDemostracion(_ texto: String) -> Bool {
        texto.lowercased().contains("demo:")
    }

    /// El ÚLTIMO código «demo:xxx» del texto. Tolera restos de códigos anteriores («demo:pasedemo:rechazo» → rechazo): antes
    /// los códigos se concatenaban en letra grande y el servidor recibía basura («NO ES UN BOLETO» en vez del veredicto).
    static func interpretar(_ texto: String) -> CodigoDemoPuerta? {
        let minusculas = texto.lowercased()
        let partes: [String] = minusculas.components(separatedBy: "demo:")
        guard partes.count >= 2, let ultima = partes.last else { return nil }
        let nombre: String = String(ultima.prefix(while: { (c: Character) -> Bool in c.isLetter || c.isNumber }))
        switch nombre {
        case "aviso": return .repite
        default: return CodigoDemoPuerta(rawValue: nombre)
        }
    }

    /// La tabla que se entrega al capturador: código → qué se ve.
    static let tabla: [(codigo: String, veredicto: String)] = [
        ("demo:pase", "PASE (o SALIDA si el modo elegido es Salida)"),
        ("demo:entrada", "PASE, siempre en Entrada"),
        ("demo:salida", "SALIDA, siempre"),
        ("demo:yaentro", "YA ENTRÓ"),
        ("demo:rechazo", "BOLETO NO VÁLIDO"),
        ("demo:noboleto", "NO ES UN BOLETO"),
        ("demo:repite", "REPITE EL ESCANEO · chip SIN SEÑAL (alias: demo:aviso)"),
        ("demo:vencida", "SESIÓN VENCIDA · ENTRA DE NUEVO"),
        ("demo:sinpermiso", "SIN PERMISO · AVISA A SUPERVISIÓN"),
        ("demo:sinconfirmar", "PASA SIN CONFIRMAR · chip SIN SEÑAL (sigue el modo elegido)"),
        ("demo:sinred", "PASA SIN CONFIRMAR la primera vez y YA ENTRÓ sin señal la segunda (alias antiguo)"),
    ]
}

// MARK: PU6-05 / PU6-06 · colores legibles de la puerta (quiosco: 7:1)

enum QuioscoPuerta {
    /// El quiosco (Puerta y Taquilla) pide contraste de texto ≥ 7:1.
    static let contrasteMinimo: Double = 7.0
    /// Letra mínima de toda la puerta, en puntos (`TamanoTipo.cuerpo`).
    static let letraMinima: CGFloat = 16
    /// Alto mínimo de lo que se toca.
    static let toqueMinimo: CGFloat = 48

    /// El texto de ayuda del campo de búsqueda: el MISMO en toda letra (antes el corto de letra grande decía otra cosa).
    static let marcadorDeBusqueda = "Nombre, correo o código"

    /// El gris del marcador del campo, aclarado lo justo para llegar a 7:1 contra la superficie.
    static func marcadorLegible(sobre superficie: UInt32) -> UInt32 {
        colorLegible(base: 0xAEB9C6, sobre: superficie, minimo: contrasteMinimo)
    }

    /// Mezcla `a` con `b` en la proporción `t` (0 = a, 1 = b), canal por canal.
    static func mezclar(_ a: UInt32, _ b: UInt32, _ t: Double) -> UInt32 {
        func canal(_ desde: UInt32, _ hasta: UInt32) -> UInt32 {
            let valor: Double = Double(desde) + (Double(hasta) - Double(desde)) * t
            return UInt32(min(max(valor.rounded(), 0), 255))
        }
        let r: UInt32 = canal((a >> 16) & 0xFF, (b >> 16) & 0xFF)
        let g: UInt32 = canal((a >> 8) & 0xFF, (b >> 8) & 0xFF)
        let bl: UInt32 = canal(a & 0xFF, b & 0xFF)
        return (r << 16) | (g << 8) | bl
    }

    /// El fondo de un chip: el color al 16 % sobre la superficie.
    static func fondoDeChip(color: UInt32, superficie: UInt32) -> UInt32 {
        mezclar(superficie, color, 0.16)
    }

    /// El color del TEXTO de un chip de estado (por ejemplo «Sin usar»): el color de la marca, aclarado lo justo para llegar
    /// a 7:1 contra el fondo real del chip.
    static func textoDeChip(color: UInt32, superficie: UInt32) -> UInt32 {
        colorLegible(base: color, sobre: fondoDeChip(color: color, superficie: superficie), minimo: contrasteMinimo)
    }
}

// MARK: PU6-07 · el aviso de las claves

enum TextosPuertaR8 {
    /// El aviso callado de por qué la lista sin señal aún no trae claves. Se dice una vez (Escanear), no en las cuatro pantallas.
    static let listaSinSenalDelDiaDelEvento = "La lista para trabajar sin señal se descarga el día del evento."

    /// Lo que enseña una pantalla de la puerta según el estado, y cómo se llega a él (para el informe y el capturador).
    static let estadoSinSenalDeLista = "Sin señal · validando en el teléfono"
}

// MARK: PU4-03 / PU3-08 · cada fila del historial dice Entrada o Salida

enum HistorialPuertaR8 {
    /// Una línea de una fila apilada del historial y su papel (de él depende la letra y el color).
    struct LineaApilada: Equatable {
        enum Papel: Equatable {
            /// «PASE», «SIN SEÑAL», «YA ENTRÓ»: el resultado, en el color del veredicto.
            case resultado
            /// El nombre del titular (o su lugar si no hay nombre).
            case nombre
            /// El código completo, la sección, la fila y el asiento: uno por línea.
            case apoyo
            /// «Salida» y la hora.
            case momento
        }

        let papel: Papel
        let texto: String
    }

    /// ¿La fila del historial se APILA (un dato por renglón, a todo el ancho)? Con letra grande (1.3× o más; incluye todos los
    /// tamaños de accesibilidad) sí: en columnas angostas «SALIDA» salía «SALID/A» y la hora «9:17 a./m.». Con letra normal la fila
    /// queda como siempre.
    static func filaApilada(escalaDeLetra: CGFloat) -> Bool {
        escalaDeLetra >= Adaptable.letraGrande
    }

    /// Las líneas de una fila apilada, en este orden: el resultado (un dato por línea: «PASE» y «SIN SEÑAL» no comparten renglón),
    /// el nombre, el código y el lugar (uno por línea) y, al final, «Salida» y la hora. Ningún «·» queda suelto y la hora lleva
    /// «a. m.»/«p. m.» que no se parten.
    static func lineasApiladas(
        titulo: String, principal: String, apoyo: String?, modo: String?, hora: String
    ) -> [LineaApilada] {
        var lineas: [LineaApilada] = []
        for dato in PuertaFormatos.partes(titulo) {
            lineas.append(LineaApilada(papel: .resultado, texto: dato))
        }
        let nombre: String = PuertaFormatos.unificarHoras(principal).trimmingCharacters(in: .whitespacesAndNewlines)
        if !nombre.isEmpty { lineas.append(LineaApilada(papel: .nombre, texto: nombre)) }
        if let detalle = apoyo {
            for dato in PuertaFormatos.partes(PuertaFormatos.unificarHoras(detalle)) {
                lineas.append(LineaApilada(papel: .apoyo, texto: dato))
            }
        }
        if let accion = modo?.trimmingCharacters(in: .whitespacesAndNewlines), !accion.isEmpty {
            lineas.append(LineaApilada(papel: .momento, texto: accion))
        }
        for dato in PuertaFormatos.partes(PuertaFormatos.unificarHoras(hora)) {
            lineas.append(LineaApilada(papel: .momento, texto: dato))
        }
        return lineas
    }

    /// «Entrada» o «Salida» de un renglón: de la acción del servidor si pasó; si no, del modo con que se escaneó. `nil` si no se
    /// sabe (un historial viejo).
    static func etiquetaDeModo(resultado: ResultadoPuerta, modo: ModoPuerta?) -> String? {
        if case .pase(let accion, _) = resultado {
            return accion == .salida ? ModoPuerta.salida.etiqueta : ModoPuerta.entrada.etiqueta
        }
        return modo?.etiqueta
    }
}

// MARK: PU7 · lo que el boleto ya hizo en la puerta (lookup del 19-12-2026)

/// El buscador del API trae por boleto la primera entrada (`enteredAt`, `enteredGate`) y su último movimiento (`lastScan`). Aquí
/// se vuelven frases de la puerta: «Entró a las 8:42 p. m. por Puerta 2», «Salió a las 9:10 p. m. por Puerta 1». Todo es
/// opcional (un API anterior no lo manda): lo que falta se calla, nunca se inventa una hora ni una puerta.
enum MovimientosDeBoletoPuerta {
    /// «a las 8:42 p. m.» (la 1 va en singular: «a la 1:05 p. m.»). La hora sale del formateador común de la app, en la hora de
    /// la Ciudad de México y en 12 horas con «a. m.» / «p. m.» que no se parten.
    static func aLaHora(_ instante: Date) -> String {
        let hora: String = PuertaFormatos.unificarHoras(Formato.hora(instante))
        let articulo: String = hora.hasPrefix("1:") ? "a la" : "a las"
        return articulo + " " + hora
    }

    /// «Entró a las 8:42 p. m. por Puerta 2». Sin hora: «Entró por Puerta 2». Sin puerta: «Entró a las 8:42 p. m.». Sin nada: «Entró».
    static func frase(verbo: String, cuando: Date?, puerta: String?) -> String {
        var texto: String = verbo
        if let instante = cuando { texto += " " + aLaHora(instante) }
        let nombre: String = (puerta ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !nombre.isEmpty { texto += " por " + nombre }
        return texto
    }

    /// Los renglones de lo que pasó con el boleto, del más viejo al más nuevo:
    /// - la primera entrada, si el servidor dice cuándo o por dónde (un boleto «Ya entró» de un API anterior no la trae: sin renglón);
    /// - su último movimiento si fue una salida («Salió…») o un reingreso distinto de la primera entrada («Reingresó…»).
    static func renglones(de boleto: PuertaBoletoBuscado) -> [String] {
        var salida: [String] = []
        let hayEntrada: Bool = boleto.entroEn != nil || boleto.entroPorPuerta != nil
        if hayEntrada {
            salida.append(frase(verbo: "Entró", cuando: boleto.entroEn, puerta: boleto.entroPorPuerta))
        }
        guard let ultimo = boleto.ultimoMovimiento, let tipo = ultimo.tipo else { return salida }
        switch tipo {
        case .salida:
            salida.append(frase(verbo: "Salió", cuando: ultimo.cuando, puerta: ultimo.puerta))
        case .entrada:
            let traeDatos: Bool = ultimo.cuando != nil || ultimo.puerta != nil
            if !traeDatos { break }
            if !hayEntrada {
                salida.append(frase(verbo: "Entró", cuando: ultimo.cuando, puerta: ultimo.puerta))
            } else if ultimo.cuando != boleto.entroEn || ultimo.puerta != boleto.entroPorPuerta {
                salida.append(frase(verbo: "Reingresó", cuando: ultimo.cuando, puerta: ultimo.puerta))
            }
        }
        return salida
    }

    /// Los renglones en una sola frase para VoiceOver («Entró a las… Salió a las…»).
    static func paraVoz(de boleto: PuertaBoletoBuscado) -> String {
        renglones(de: boleto)
            .map { (r: String) -> String in r + "." }
            .joined(separator: " ")
    }
}

// MARK: PU7 · letra grande y de accesibilidad: chips y botones sin cortar

/// Cuándo una etiqueta de estado baja a su propia fila y cómo se acomoda el texto de un botón. Con letra de accesibilidad el chip
/// «Ya entró» y el rótulo «Cambiar a Salida» no caben junto a su vecino: bajan de renglón en vez de cortarse con «…» (la captura
/// del capataz con letra máxima), y el texto nunca se encoge por debajo de los 16 pt de la puerta.
enum EtiquetasDePuertaR8 {
    /// Aire a los lados del texto de un botón: el texto nunca roza el borde.
    static let paddingHorizontalDeBoton: CGFloat = 16
    /// Renglones que puede ocupar el texto de un botón con letra normal.
    static let renglonesDeBoton: Int = 2
    /// Con letra grande o de accesibilidad hay lugar para más renglones: «Cambiar a Salida» a 3× no cabe en dos.
    static let renglonesDeBotonConLetraGrande: Int = 4

    /// Desde esta escala de letra (1.3×, la misma que usa toda la app para «letra grande»; incluye todos los tamaños de
    /// accesibilidad) el chip va en su PROPIA fila y el icono de un botón va ENCIMA del texto.
    static func esLetraGrande(escalaDeLetra: CGFloat) -> Bool {
        escalaDeLetra >= Adaptable.letraGrande
    }

    /// ¿El chip de estado baja debajo del nombre y del código? Con letra grande, siempre. Con letra normal se queda a la derecha si
    /// cabe (la vista lo decide al medir, con `ViewThatFits`).
    static func chipEnSuPropiaFila(escalaDeLetra: CGFloat) -> Bool {
        esLetraGrande(escalaDeLetra: escalaDeLetra)
    }

    /// ¿El icono de un botón va encima del texto? Con letra grande, sí: así el texto usa todo el ancho del botón.
    static func iconoArriba(escalaDeLetra: CGFloat) -> Bool {
        esLetraGrande(escalaDeLetra: escalaDeLetra)
    }

    /// Tope de renglones del texto de un botón.
    static func renglonesMaximos(escalaDeLetra: CGFloat) -> Int {
        esLetraGrande(escalaDeLetra: escalaDeLetra) ? renglonesDeBotonConLetraGrande : renglonesDeBoton
    }
}

// MARK: PU7 · los botones rápidos del escáner, con y sin cámara

/// Los botones redondos de la puerta (el rótulo visible va debajo del círculo).
enum BotonRapidoPuerta: Hashable {
    case linterna
    case historial
    case sonido
}

/// Qué botones rápidos enseña el escáner. Sin cámara (simulador, lector que falla) NO sirve la linterna, pero Historial y Sonido
/// siguen a la mano: con la cámara caída el portero no pierde los últimos escaneos de la sesión.
enum ControlesDeEscanerPuerta {
    /// En orden de pantalla. La linterna: solo con cámara y con linterna en el aparato. El historial: en el iPad no hay botón
    /// (ahí el historial ES la columna «Esta sesión»). El sonido: siempre.
    static func botones(hayCamara: Bool, tieneLinterna: Bool, esIpad: Bool) -> [BotonRapidoPuerta] {
        var salida: [BotonRapidoPuerta] = []
        if hayCamara && tieneLinterna { salida.append(.linterna) }
        if !esIpad { salida.append(.historial) }
        salida.append(.sonido)
        return salida
    }
}

// MARK: PU7 · rótulos de las pestañas de la puerta

enum PestanasPuertaR8 {
    /// Cuánto puede achicarse el rótulo de una pestaña antes de cortarse. La barra acota la letra a 1.3× (xxxLarge = 1.35): con la
    /// letra mínima de la puerta (16 pt) el rótulo mide hasta 21.6 pt y, al 0.75, nunca baja de 16.2 pt.
    static let escalaMinimaDeRotulo: CGFloat = 0.75

    /// El tamaño más chico al que puede llegar un rótulo, en puntos.
    static func tamanoMinimoDeRotulo(letraBase: CGFloat, escalaDelSistema: CGFloat) -> CGFloat {
        let tope: CGFloat = Adaptable.escalaDeLetra(MedidasEquipo.letraTopeDinamica)
        return letraBase * min(escalaDelSistema, tope) * escalaMinimaDeRotulo
    }
}
