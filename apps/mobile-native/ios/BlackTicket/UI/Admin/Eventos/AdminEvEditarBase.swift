import Observation
import SwiftUI

// M-EVENTOS (iOS) · editar un evento: las piezas que comparten la pantalla de edición y sus hojas. Gemelo de `HojasDeEdicion.kt`
// (`HojaDeEdicion`, `AccionEnHoja`) y de `EditarEvento.kt` de Android. La lógica de negocio (qué falta, qué se manda) vive en
// `AdminEventosEdicion.swift`; aquí solo hay estado de pantalla y textos.

// MARK: Una escritura en curso

/// Lo que pasa mientras una hoja guarda: si está trabajando (el botón gira y un segundo toque no hace nada) y lo que contestó el
/// servidor si dijo que no. Un 403 se explica con palabras (`AdminEvErrores`); la cancelación (la hoja se cerró) no es un fallo.
@MainActor @Observable
final class AdminEvEditarAccion {
    var trabajando: Bool = false
    var error: String? = nil

    /// Cómo se dice un error. Las pantallas que no son de un evento pasan la suya.
    @ObservationIgnored private let decir: (Error) -> String

    init(decir: @escaping (Error) -> String = { (e: Error) -> String in AdminEvErrores.mensaje(e) }) {
        self.decir = decir
    }

    /// Corre `trabajo`; devuelve `true` si salió bien. Con otra escritura en curso no hace nada (protege el doble toque).
    func correr(_ trabajo: () async throws -> Void) async -> Bool {
        if trabajando { return false }
        trabajando = true
        error = nil
        defer { trabajando = false }
        do {
            try await trabajo()
            return true
        } catch {
            if esCancelacion(error) { return false }
            self.error = decir(error)
            return false
        }
    }

    func limpiar() {
        error = nil
    }
}

// MARK: Qué hoja está abierta

/// Cada hoja que se abre desde el centro de edición. Un solo `enum` con `.sheet(item:)`: nunca dos hojas encimadas.
enum AdminEvEditarHoja: String, Identifiable {
    case datos
    /// Todas las fechas del evento: ocupa la pantalla, no es una hoja.
    case fechas
    case horarios
    case politicas
    case zonas
    case fases
    case tipos
    case canales
    case artistas
    case mapa
    case arte
    case publicar
    case duplicar
    case cancelar

    var id: String { rawValue }
}

// MARK: El evento que se edita

/// Lo que carga y recarga el centro de edición: el evento (con sus zonas y su inventario) y la revisión de publicación.
/// Un error con datos a la vista no los tira: se queda lo último que llegó y se avisa.
@MainActor @Observable
final class AdminEvEditarModelo {
    var evento: AdminEvEditable? = nil
    var cargando: Bool = false
    var mensajeDeError: String? = nil
    var sinSenal: Bool = false
    var sinPermiso: Bool = false
    var publicacion: AdminEvListaDePublicacion? = nil
    var revisando: Bool = false
    @ObservationIgnored private var generacion: Int = 0

    /// Lee el evento y, si todavía se edita, la lista de comprobación para publicarlo. La última petición manda: una respuesta
    /// vieja que llega tarde no pisa a la nueva.
    func cargar(servicio: AdminEventosServicio, id: String) async {
        generacion += 1
        let mia: Int = generacion
        if evento?.id != id {
            evento = nil
            publicacion = nil
            mensajeDeError = nil
            sinPermiso = false
        }
        cargando = true
        defer {
            if mia == generacion { cargando = false }
        }
        do {
            let nuevo: AdminEvEditable = try await servicio.evento(id)
            if mia != generacion { return }
            evento = nuevo
            mensajeDeError = nil
            sinSenal = false
            sinPermiso = false
            if nuevo.sePuedeEditar {
                await revisarPublicacion(servicio: servicio, id: id)
            } else {
                publicacion = nil
            }
        } catch {
            if esCancelacion(error) || mia != generacion { return }
            let deApi: ApiError? = error as? ApiError
            sinPermiso = deApi?.esSinPermiso ?? false
            sinSenal = deApi?.esSinSenal ?? false
            mensajeDeError = AdminEvErrores.mensaje(error)
        }
    }

    /// La revisión no es lo principal: si falla, la tarjeta de publicación invita a abrirla y ahí se ve el motivo.
    func revisarPublicacion(servicio: AdminEventosServicio, id: String) async {
        revisando = true
        defer { revisando = false }
        do {
            let lista: AdminEvListaDePublicacion = try await servicio.listaDePublicacion(id)
            if evento?.id == id { publicacion = lista }
        } catch {
            if evento?.id == id && !esCancelacion(error) { publicacion = nil }
        }
    }
}

// MARK: Marco de una hoja de edición

/// La hoja de edición: título y evento arriba, los campos que se desplazan y, FIJO abajo, lo que contestó el servidor y el botón de
/// guardar (siempre a la vista, también con el teclado abierto). Mientras guarda no se puede cerrar arrastrando.
@MainActor
struct AdminEvEditarHojaMarco<Contenido: View>: View {
    let titulo: String
    var subtitulo: String? = nil
    var textoGuardar: String = "Guardar cambios"
    let accion: AdminEvEditarAccion
    let alGuardar: () -> Void
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        AdminHojaMarco(titulo: titulo, subtitulo: subtitulo) {
            contenido()
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvPieFijo {
                if let mensaje = accion.error {
                    AdminV2Aviso(texto: mensaje, tipo: .error)
                }
                BotonBT(titulo: textoGuardar, cargando: accion.trabajando) {
                    alGuardar()
                }
            }
        }
        .interactiveDismissDisabled(accion.trabajando)
    }
}

/// Un dato que se ve pero no se cambia (el recinto de un evento con compras): la misma caja de los demás campos, sin flecha.
struct AdminEvEditarCampoFijo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var nota: String? = nil

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text2)
            HStack(spacing: Esp.s) {
                Text(valor)
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(colores.text1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                IconoBT("ph_lock", tam: 16)
                    .foregroundStyle(colores.text3)
            }
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s)
            .frame(minHeight: BtTamano.fila)
            .background(colores.surface3, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
            if let nota, !nota.isEmpty {
                Text(nota)
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Textos

enum AdminEvEditarTexto {
    /// Solo los dígitos del texto, hasta `maximo` (aforo, edades).
    static func soloDigitos(_ texto: String, maximo: Int) -> String {
        let digitos: String = String(texto.filter { (c: Character) -> Bool in c >= "0" && c <= "9" })
        return String(digitos.prefix(maximo))
    }

    /// «Música · aforo 8,000».
    static func resumenDeDatos(_ ev: AdminEvEditable) -> String {
        "\(AdminEvCategorias.etiqueta(ev.categoria)) · aforo \(Formato.entero(ev.aforo))"
    }

    /// «sáb 14 mar 2027 · 8:00 p. m.» o «Sin fecha».
    static func resumenDeHorarios(_ ev: AdminEvEditable) -> String {
        let etiqueta: String = AdminEvFecha.etiqueta(ev.inicioLocal)
        return etiqueta.isEmpty ? "Sin fecha" : etiqueta
    }

    /// «Reventa sí · transferencia sí · reembolso no · 18+».
    static func resumenDePoliticas(_ ev: AdminEvEditable) -> String {
        func palabra(_ nombre: String, _ activa: Bool) -> String {
            activa ? "\(nombre) sí" : "\(nombre) no"
        }
        var partes: [String] = [
            palabra("Reventa", ev.permiteReventa),
            palabra("transferencia", ev.permiteTransferir),
            palabra("reembolso", ev.reembolsable),
        ]
        if let edad = ev.politicas.edadMinima, edad > 0 { partes.append("\(edad)+") }
        return partes.joined(separator: " · ")
    }

    /// «3 zonas · desde $350» o «Sin zonas todavía».
    static func resumenDeZonas(_ ev: AdminEvEditable) -> String {
        let n: Int = ev.zonas.count
        if n == 0 { return "Sin zonas todavía" }
        let precios: [Double] = ev.zonas
            .map { (z: AdminEvZonaEditable) -> Double in z.precio }
            .filter { (p: Double) -> Bool in p > 0 }
        let cuenta: String = n == 1 ? "1 zona" : "\(n) zonas"
        if let minimo = precios.min() { return "\(cuenta) · desde \(Formato.pesos(minimo))" }
        return cuenta
    }

    /// «120 vendidos de 500 · en pausa».
    static func detalleDeZona(_ z: AdminEvZonaEditable) -> String {
        let base: String = "\(Formato.entero(z.vendidos)) vendidos de \(Formato.entero(z.cupo))"
        return z.aLaVenta ? base : base + " · en pausa"
    }

    /// El color del estado del evento: verde si se vende, ámbar si espera o cambió, rojo si se canceló.
    static func tono(_ estado: String) -> AdminTono {
        switch estado {
        case "LIVE": return .exito
        case "SCHEDULED", "RESCHEDULED": return .aviso
        case "CANCELLED": return .peligro
        default: return .neutro
        }
    }
}

// MARK: Filas

enum AdminEvEditarFilas {
    /// Una fila de lista con ícono, un renglón de apoyo y, si se pasa `accion`, flecha y toque en toda la fila.
    static func fila(
        _ titulo: String, icono: String, subtitulo: String? = nil, valor: String? = nil,
        peligro: Bool = false, accion: (() -> Void)? = nil
    ) -> DatosFila {
        var d = DatosFila(titulo: titulo)
        d.icono = icono
        d.subtitulo = subtitulo
        d.valor = valor
        d.peligro = peligro
        d.subtituloCompleto = true
        d.chevron = accion != nil
        d.accion = accion
        return d
    }
}
