import Observation
import SwiftUI
import UIKit

// El estado de la pantalla «Crear evento»: por dónde va la persona, el borrador que se está armando, la IA pensando, el alta en
// curso y los recintos. La pantalla solo dibuja lo que aquí está; las reglas puras viven en `AdminEvCrearReglas` y
// `AdminEventosCrear`. Nada se publica desde aquí: el alta siempre deja el evento en BORRADOR.

/// Las cinco pantallas del flujo.
enum AdminEvCrearRuta: Equatable {
    case elegir
    case ia
    case revisar
    case manual
    case listo
}

/// El atajo con el que se entra a «Crear con IA» desde la primera pantalla: escribir, dictar o subir el cartel.
enum AdminEvAtajoIA: Equatable {
    case escribir
    case dictar
    case cartel
}

enum AdminEvCrearCargaDeRecintos: Equatable {
    case cargando
    case listo
    case fallo(String)
}

@MainActor
@Observable
final class AdminEvCrearModelo {
    var ruta: AdminEvCrearRuta = .elegir
    var borrador: AdminEvBorrador = AdminEvBorrador.enBlanco(ahora: Date())
    var textoIa: String = ""
    /// El atajo con el que se entró a «Crear con IA» desde la primera pantalla; la pantalla lo atiende una vez y lo borra.
    var atajoIA: AdminEvAtajoIA? = nil
    /// El paso del flujo a mano (0…3).
    var paso: Int = 0
    var mostrarFaltas: Bool = false
    /// Sube cada vez que la pantalla debe volver arriba (para ver las faltas o el paso nuevo).
    var subirPantalla: Int = 0
    /// Cuando «Crear evento» no puede seguir, la tarjeta donde está lo que falta («datos», «fecha», «zonas», «extras»); la pantalla va
    /// hasta ella en vez de volver arriba. `senalDeDestino` sube cada vez que debe ir.
    var destinoDeFalta: String? = nil
    var senalDeDestino: Int = 0

    var cartel: AdminEvImagen? = nil
    var cartelVista: UIImage? = nil
    var avisoLocal: String? = nil

    var pensando: Bool = false
    var inicioPensando: Date? = nil
    var errorIa: String? = nil

    var creando: Bool = false
    var errorCrear: String? = nil
    var creado: AdminEvCreado? = nil
    var eventoCreado: AdminEvEditable? = nil
    var resultadoArte: AdminEvResultadoPoster? = nil

    var recintos: [AdminEvRecinto] = []
    var cargaDeRecintos: AdminEvCrearCargaDeRecintos = .cargando

    /// El plano del recinto elegido, para pedir un precio por zona. `claveLeida` dice de qué recinto (y con cuántas secciones) es.
    private var plano: AdminEvPlano? = nil
    private var claveLeida: String = ""
    private var falloDelPlano: String? = nil

    @ObservationIgnored private var servicioGuardado: AdminEventosServicio?
    @ObservationIgnored private var tareaIa: Task<Void, Never>?
    @ObservationIgnored private var peticionIa: Int = 0
    @ObservationIgnored private var leyendoRecintos: Bool = false

    // MARK: Lo que se calcula

    /// Mientras la IA piensa o el alta corre, no se puede volver ni tocar otra vez.
    var ocupado: Bool { pensando || creando }

    var recintoElegido: AdminEvRecinto? {
        recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == borrador.recintoId })
    }

    /// Qué hora es AHORA en el recinto elegido (México si todavía no hay).
    var ahoraLocal: String {
        AdminEvFecha.ahoraEn(Date(), zonaId: recintoElegido?.zonaHoraria)
    }

    var faltas: [AdminEvFalta] {
        AdminEvRevision.revisar(borrador, recintos: recintos, ahoraLocal: ahoraLocal, plano: lecturaDelPlano)
    }

    /// Cambia con el recinto elegido y con su plano: si se edita el plano y se vuelve, se lee otra vez.
    var claveDelPlano: String {
        guard let r = recintoElegido, r.tieneMapa else { return "" }
        return "\(r.id)-\(r.secciones)"
    }

    /// Lo que la pantalla vigila para poner las zonas del recinto en el borrador.
    var senalDeZonas: String { "\(borrador.recintoId)|\(claveDelPlano)|\(borrador.preciosPorPlano)" }

    var lecturaDelPlano: AdminEvLecturaDelPlano {
        if claveDelPlano.isEmpty { return .sinPlano }
        if claveLeida != claveDelPlano { return .leyendo }
        if let falloDelPlano { return .fallo(falloDelPlano) }
        return .listo
    }

    var recintosCargando: Bool {
        if case .cargando = cargaDeRecintos { return true }
        return false
    }

    var errorDeRecintos: String? {
        if case .fallo(let mensaje) = cargaDeRecintos { return mensaje }
        return nil
    }

    var tituloCreado: String {
        let leido: String = eventoCreado?.titulo ?? ""
        if !leido.isEmpty { return leido }
        let respondido: String = creado?.titulo ?? ""
        if !respondido.isEmpty { return respondido }
        return borrador.titulo.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// La red de esta pantalla. Se arma una vez: cada `RecintosRed` trae su propia conexión.
    func servicio(_ api: ApiClient) -> AdminEventosServicio {
        if let existente = servicioGuardado { return existente }
        let nuevo: AdminEventosServicio = AdminEventosServicio.de(api)
        servicioGuardado = nuevo
        return nuevo
    }

    // MARK: Enlaces para los campos

    func enlace<T>(_ camino: WritableKeyPath<AdminEvBorrador, T>) -> Binding<T> {
        Binding<T>(
            get: { self.borrador[keyPath: camino] },
            set: { (nuevo: T) in self.borrador[keyPath: camino] = nuevo })
    }

    var enlaceDelTexto: Binding<String> {
        Binding<String>(get: { self.textoIa }, set: { (nuevo: String) in self.textoIa = nuevo })
    }

    var enlaceDelCartel: Binding<AdminEvImagen?> {
        Binding<AdminEvImagen?>(get: { self.cartel }, set: { (nuevo: AdminEvImagen?) in self.cartel = nuevo })
    }

    var enlaceDeLaVista: Binding<UIImage?> {
        Binding<UIImage?>(get: { self.cartelVista }, set: { (nuevo: UIImage?) in self.cartelVista = nuevo })
    }

    /// El recinto del evento: al elegirlo también se guardan su nombre y su ciudad.
    var enlaceDelRecinto: Binding<String> {
        Binding<String>(
            get: { self.borrador.recintoId },
            set: { (id: String) in self.elegirRecinto(id) })
    }

    /// La edad mínima como texto: solo dos dígitos y nunca cero.
    var enlaceDeLaEdad: Binding<String> {
        Binding<String>(
            get: { self.borrador.edadMinima.map { (n: Int) -> String in String(n) } ?? "" },
            set: { (texto: String) in
                let digitos: String = AdminEvCrearReglas.soloDigitos(texto, maximo: 2)
                let n: Int? = Int(digitos)
                self.borrador.edadMinima = (n ?? 0) > 0 ? n : nil
            })
    }

    func enlaceDeFuncion<T>(_ id: UUID, _ camino: WritableKeyPath<AdminEvFuncionBorrador, T>, siFalta: T) -> Binding<T> {
        Binding<T>(
            get: {
                guard let f = self.borrador.funciones.first(where: { (x: AdminEvFuncionBorrador) -> Bool in x.id == id }) else {
                    return siFalta
                }
                return f[keyPath: camino]
            },
            set: { (nuevo: T) in
                self.cambiarFuncion(id) { (f: inout AdminEvFuncionBorrador) in f[keyPath: camino] = nuevo }
            })
    }

    func enlaceDelRecintoDeFuncion(_ id: UUID) -> Binding<String> {
        Binding<String>(
            get: {
                let f: AdminEvFuncionBorrador? = self.borrador.funciones.first(where: { (x: AdminEvFuncionBorrador) -> Bool in x.id == id })
                return f?.recintoId ?? ""
            },
            set: { (recintoId: String) in
                let recintos: [AdminEvRecinto] = self.recintos
                self.cambiarFuncion(id) { (f: inout AdminEvFuncionBorrador) in
                    f = AdminEvCrearReglas.funcionConRecinto(f, id: recintoId, recintos: recintos)
                }
            })
    }

    // MARK: Cambios del borrador

    func elegirRecinto(_ id: String) {
        borrador = AdminEvCrearReglas.conRecinto(borrador, id: id, recintos: recintos)
    }

    func cambiarZona(_ id: UUID, _ cambio: (inout AdminEvZonaBorrador) -> Void) {
        guard let i = borrador.zonas.firstIndex(where: { (z: AdminEvZonaBorrador) -> Bool in z.id == id }) else { return }
        var zona: AdminEvZonaBorrador = borrador.zonas[i]
        cambio(&zona)
        borrador.zonas[i] = zona
    }

    func quitarZona(_ id: UUID) {
        borrador.zonas.removeAll(where: { (z: AdminEvZonaBorrador) -> Bool in z.id == id })
    }

    func agregarZona() {
        if borrador.zonas.count >= AdminEvRevision.maximoDeZonas { return }
        borrador.zonas.append(AdminEvZonaBorrador(nombre: "", precio: 0, cupo: nil))
    }

    /// Reparte el aforo del recinto entre las zonas que no traen cupo.
    func repartirAforo() {
        borrador.zonas = AdminEvRevision.repartirAforo(borrador.zonas, aforo: recintoElegido?.aforo ?? 0)
    }

    func cambiarFuncion(_ id: UUID, _ cambio: (inout AdminEvFuncionBorrador) -> Void) {
        guard let i = borrador.funciones.firstIndex(where: { (f: AdminEvFuncionBorrador) -> Bool in f.id == id }) else { return }
        var funcion: AdminEvFuncionBorrador = borrador.funciones[i]
        cambio(&funcion)
        borrador.funciones[i] = funcion
    }

    func quitarFuncion(_ id: UUID) {
        borrador.funciones.removeAll(where: { (f: AdminEvFuncionBorrador) -> Bool in f.id == id })
    }

    func agregarFuncion() {
        if borrador.funciones.count >= AdminEvRevision.maximoDeFunciones { return }
        borrador.funciones.append(AdminEvCrearReglas.nuevaFuncion(borrador, recintos: recintos))
    }

    func quitarFase(_ id: UUID) {
        borrador.fases.removeAll(where: { (f: AdminEvFaseBorrador) -> Bool in f.id == id })
    }

    func agregarArtista(_ nombre: String) {
        borrador.artistas = AdminEvCrearReglas.agregarArtista(nombre, a: borrador.artistas)
    }

    func quitarArtista(_ nombre: String) {
        borrador.artistas.removeAll(where: { (a: String) -> Bool in a == nombre })
    }

    // MARK: Moverse entre pantallas

    func elegirIA() {
        avisoLocal = nil
        errorIa = nil
        ruta = .ia
        subirPantalla += 1
    }

    func elegirAMano() {
        paso = 0
        mostrarFaltas = false
        ruta = .manual
        subirPantalla += 1
    }

    /// «Atrás». Devuelve `true` cuando ya no hay a dónde volver y hay que cerrar la pantalla. Mientras la IA piensa o el alta
    /// corre no hace nada: salir a medias dejaría el evento creado sin que se vea.
    func atras() -> Bool {
        if ocupado { return false }
        errorCrear = nil
        switch ruta {
        case .elegir:
            return true
        case .listo:
            return true
        case .ia:
            ruta = .elegir
        case .revisar:
            ruta = .ia
            mostrarFaltas = false
        case .manual:
            if paso > 0 {
                paso -= 1
                mostrarFaltas = false
            } else {
                ruta = .elegir
            }
        }
        subirPantalla += 1
        return false
    }

    /// Vuelve a empezar con un borrador en blanco («Crear otro evento»).
    func empezarDeNuevo() {
        borrador = AdminEvBorrador.enBlanco(ahora: Date())
        textoIa = ""
        cartel = nil
        cartelVista = nil
        paso = 0
        mostrarFaltas = false
        avisoLocal = nil
        errorIa = nil
        errorCrear = nil
        creado = nil
        eventoCreado = nil
        resultadoArte = nil
        ruta = .elegir
        subirPantalla += 1
    }

    // MARK: Siguiente paso a mano

    /// «Seguir» o «Crear evento» del flujo paso a paso. Dice las faltas del paso y sube a la primera; si no hay, sigue.
    func avanzarAMano(api: ApiClient) {
        if ocupado { return }
        let ultimo: Bool = paso >= AdminEvCrearReglas.pasos.count - 1
        if ultimo {
            switch AdminEvCrearReglas.destinoAlCrear(faltas) {
            case .crear:
                mostrarFaltas = false
                crear(api: api)
            case .irAlPaso(let destino):
                paso = destino
                mostrarFaltas = true
                subirPantalla += 1
            case .mostrarAqui:
                mostrarFaltas = true
                subirPantalla += 1
            }
            return
        }
        let deAqui: [AdminEvFalta] = AdminEvCrearReglas.faltasDelPaso(faltas, paso: paso)
        if deAqui.isEmpty {
            mostrarFaltas = false
            paso += 1
        } else {
            mostrarFaltas = true
        }
        subirPantalla += 1
    }

    /// «Crear evento» de la revisión del borrador de la IA.
    func crearDesdeLaRevision(api: ApiClient) {
        if ocupado { return }
        if faltas.isEmpty {
            mostrarFaltas = false
            crear(api: api)
        } else {
            mostrarFaltas = true
            // El botón lleva a lo que falta: la tarjeta de la primera falta, con su campo en rojo.
            destinoDeFalta = faltas.first.map { (f: AdminEvFalta) -> String in V4AdminCrearLogica.anclaDeLaFalta(f.campo) }
            senalDeDestino += 1
        }
    }

    // MARK: Recintos

    /// Lee los recintos de la organización. `silencioso` (al volver a la app) no borra la lista si falla.
    func cargarRecintos(api: ApiClient, silencioso: Bool) async {
        if leyendoRecintos { return }
        leyendoRecintos = true
        defer { leyendoRecintos = false }
        if !silencioso && recintos.isEmpty { cargaDeRecintos = .cargando }
        do {
            let lista: [AdminEvRecinto] = try await servicio(api).recintos()
            recintos = lista
            cargaDeRecintos = .listo
        } catch {
            if error is CancellationError { return }
            if silencioso { return }
            cargaDeRecintos = .fallo(AdminEvErrores.mensaje(error))
        }
    }

    /// Lee el plano del recinto elegido (una vez) y pone sus zonas en el borrador; un recinto sin plano deja las escritas a mano.
    func prepararZonas(api: ApiClient, otraVez: Bool = false) async {
        guard let recinto = recintoElegido else { return }
        let clave: String = claveDelPlano
        if clave.isEmpty {
            borrador = AdminEvPreciosPorZona.conZonasDelPlano(borrador, nil)
            return
        }
        if otraVez || claveLeida != clave {
            claveLeida = ""
            falloDelPlano = nil
            do {
                let leido: AdminEvPlano = try await servicio(api).planoParaPrecios(recintoId: recinto.id)
                // Mientras se leía se eligió otro recinto: ese ya pidió el suyo.
                if Task.isCancelled || clave != claveDelPlano { return }
                plano = leido
            } catch {
                if error is CancellationError || Task.isCancelled || clave != claveDelPlano { return }
                plano = nil
                falloDelPlano = AdminEvErrores.mensaje(error)
            }
            claveLeida = clave
        }
        if falloDelPlano == nil { borrador = AdminEvPreciosPorZona.conZonasDelPlano(borrador, plano) }
    }

    // MARK: La IA arma el borrador

    func pedirBorrador(api: ApiClient) {
        if pensando { return }
        if !AdminEvCuerpos.sePuedePedirBorrador(texto: textoIa, hayCartel: cartel != nil) {
            avisoLocal = "Escribe o dicta una frase, o sube el cartel."
            subirPantalla += 1
            return
        }
        avisoLocal = nil
        errorIa = nil
        pensando = true
        inicioPensando = Date()
        subirPantalla += 1
        peticionIa += 1
        let numero: Int = peticionIa
        let texto: String = textoIa
        let imagen: AdminEvImagen? = cartel
        let red: AdminEventosServicio = servicio(api)
        tareaIa = Task {
            do {
                let respuesta: AdminEvBorrador = try await red.borradorConIA(texto: texto, cartel: imagen)
                self.laIaTermino(numero: numero, borrador: respuesta)
            } catch {
                self.laIaFallo(numero: numero, error: error)
            }
        }
    }

    private func laIaTermino(numero: Int, borrador respuesta: AdminEvBorrador) {
        if numero != peticionIa { return }
        borrador = AdminEvCrearReglas.borradorDeLaIA(respuesta, ahora: Date())
        // Si ese recinto ya se había leído, sus zonas entran de una vez.
        if lecturaDelPlano == .listo { borrador = AdminEvPreciosPorZona.conZonasDelPlano(borrador, plano) }
        pensando = false
        inicioPensando = nil
        mostrarFaltas = false
        ruta = .revisar
        subirPantalla += 1
        Haptica.exito()
    }

    private func laIaFallo(numero: Int, error: Error) {
        if numero != peticionIa { return }
        pensando = false
        inicioPensando = nil
        if error is CancellationError { return }
        errorIa = AdminEvErrores.mensaje(error)
        subirPantalla += 1
        Haptica.error()
    }

    /// «Cancelar» mientras la IA piensa: lo que conteste después se ignora.
    func cancelarIa() {
        peticionIa += 1
        tareaIa?.cancel()
        tareaIa = nil
        pensando = false
        inicioPensando = nil
    }

    // MARK: Crear el evento

    /// Crea el evento en BORRADOR (nunca a la venta). Un segundo toque mientras corre no hace nada.
    func crear(api: ApiClient) {
        if creando { return }
        creando = true
        errorCrear = nil
        let enviado: AdminEvBorrador = borrador
        let imagen: AdminEvImagen? = cartel
        let red: AdminEventosServicio = servicio(api)
        Task {
            do {
                let hecho: AdminEvCreado = try await red.crear(enviado, cartel: imagen)
                self.seCreo(hecho)
            } catch {
                self.fallaAlCrear(error)
            }
        }
    }

    private func seCreo(_ hecho: AdminEvCreado) {
        creado = hecho
        eventoCreado = nil
        resultadoArte = nil
        creando = false
        ruta = .listo
        subirPantalla += 1
        Haptica.exito()
    }

    private func fallaAlCrear(_ error: Error) {
        creando = false
        errorCrear = AdminEvCrearReglas.mensajeAlCrear(error)
        Haptica.error()
    }

    /// Lee el evento recién creado para enseñar su cartel, su fecha y su recinto. Si no se puede, se queda con lo que ya se sabe.
    func cargarCreado(api: ApiClient) async {
        guard let hecho = creado, !hecho.id.isEmpty else { return }
        do {
            eventoCreado = try await servicio(api).evento(hecho.id)
        } catch {
            return
        }
    }
}
