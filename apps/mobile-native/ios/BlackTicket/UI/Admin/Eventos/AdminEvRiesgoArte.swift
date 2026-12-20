import Observation
import SwiftUI
import UIKit

// M-EVENTOS (iOS) · «Arte del evento»: arma el cartel (3:4) y la portada con el título, la fecha y el recinto. Gemelo de
// `HojaDePoster.kt`. Tres maneras: solo con la tipografía de la marca, con el cartel de la persona (tal cual) o sobre una foto.
// Es una llamada lenta (la hace un modelo de IA en el servidor): mientras trabaja el botón gira, no se puede lanzar dos veces ni
// cerrar la hoja, y si tarda de más o se corta la señal se dice que quizá ya quedó y que se mire arriba antes de repetir.

// MARK: Modelo

@MainActor @Observable
final class AdminEvRiesgoArteModelo {
    let eventoId: String
    let servicio: AdminEventosServicio

    /// El evento como está hoy (para enseñar su arte). Si no se puede leer, la hoja sigue sirviendo para armarlo.
    var evento: AdminEvEditable? = nil
    var leyendoElEvento: Bool = true
    var armando: Bool = false
    var terminado: Bool = false
    /// Lo que el servidor avisó al armar (por ejemplo, que no cupo el recinto en el cartel).
    var avisos: [String] = []
    var fallo: AdminEvRiesgoFallo? = nil

    init(eventoId: String, servicio: AdminEventosServicio) {
        self.eventoId = eventoId
        self.servicio = servicio
    }

    var tieneArte: Bool {
        let ruta: String = (evento?.imagen ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return !ruta.isEmpty
    }

    /// Lee el evento. Solo un 403 se enseña: el arte de hoy es un lujo, no un requisito.
    func leerElEvento() async {
        leyendoElEvento = true
        defer { leyendoElEvento = false }
        do {
            let leido: AdminEvEditable = try await servicio.evento(eventoId)
            evento = leido
        } catch {
            if esCancelacion(error) { return }
            let f: AdminEvRiesgoFallo = AdminEvRiesgoFallo.de(error)
            if f.clase == AdminEvRiesgoFallo.Clase.sinPermiso { fallo = f }
        }
    }

    /// Arma el arte. Con el cartel o la foto exige la imagen; con la marca no manda ninguna. Con otra llamada en curso no hace nada.
    /// Devuelve lo que contestó el servidor, o `nil` si no salió.
    func armar(uso: AdminEvRiesgoUsoDelArte, imagen: AdminEvImagen?) async -> AdminEvResultadoPoster? {
        if armando || terminado { return nil }
        if uso.pideImagen && imagen == nil { return nil }
        armando = true
        fallo = nil
        avisos = []
        defer { armando = false }
        do {
            let resultado: AdminEvResultadoPoster
            switch uso {
            case .marca:
                resultado = try await servicio.armarArte(eventoId: eventoId)
            case .cartel:
                resultado = try await servicio.armarArte(eventoId: eventoId, cartel: imagen)
            case .foto:
                resultado = try await servicio.armarArte(eventoId: eventoId, foto: imagen)
            }
            avisos = resultado.avisos
            terminado = true
            return resultado
        } catch {
            if esCancelacion(error) { return nil }
            let f: AdminEvRiesgoFallo = AdminEvRiesgoFallo.de(
                error, dudaSi: "Es posible que el arte ya se haya armado: míralo arriba antes de volver a intentarlo.")
            fallo = f
            if f.incierto { await leerElEvento() }
            return nil
        }
    }
}

// MARK: La hoja

@MainActor
struct AdminEvArteHoja: View {
    let eventoId: String
    let titulo: String
    let servicio: AdminEventosServicio
    let alTerminar: (AdminEvResultadoPoster) -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var modelo: AdminEvRiesgoArteModelo
    @State private var uso: AdminEvRiesgoUsoDelArte = AdminEvRiesgoUsoDelArte.marca
    @State private var imagen: AdminEvImagen? = nil
    @State private var vista: UIImage? = nil
    @State private var intentoSinImagen: Bool = false

    init(
        eventoId: String,
        titulo: String,
        servicio: AdminEventosServicio,
        alTerminar: @escaping (AdminEvResultadoPoster) -> Void
    ) {
        self.eventoId = eventoId
        self.titulo = titulo
        self.servicio = servicio
        self.alTerminar = alTerminar
        self._modelo = State(initialValue: AdminEvRiesgoArteModelo(eventoId: eventoId, servicio: servicio))
    }

    var body: some View {
        AdminHojaMarco(titulo: "Arte del evento", subtitulo: titulo) {
            arteDeHoy
            if !modelo.terminado {
                eleccionDelUso
            }
            estadoDelTrabajo
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            pie
        }
        .interactiveDismissDisabled(modelo.armando)
        .task { await modelo.leerElEvento() }
    }

    // MARK: El arte de hoy

    private var textoDelArteDeHoy: String {
        if modelo.leyendoElEvento && modelo.evento == nil { return "Revisando el arte de hoy…" }
        if modelo.tieneArte { return "Este es el cartel que se ve en la tienda y en la lista de eventos." }
        return "Todavía no tiene arte: sin él, la gente ve solo la inicial del evento."
    }

    private var arteDeHoy: some View {
        let colores: BtColores = piel.bt
        let url: URL? = Configuracion.urlImagen(modelo.evento?.imagen)
        return HStack(alignment: .top, spacing: Esp.m) {
            CarteleraCartel(url: url, categoria: nil, id: eventoId, conGlifo: false, titulo: titulo)
                .frame(width: 120, height: 160)
                .clipShape(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous).stroke(colores.hairline, lineWidth: 1))
                .accessibilityLabel("Cartel actual del evento")
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Así se ve hoy")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                Text(textoDelArteDeHoy)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    // MARK: Cómo armarlo

    @ViewBuilder private var eleccionDelUso: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("¿Cómo armamos el arte?")
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text2)
            AdminFlujoChips(espacio: Esp.s) {
                ForEach(AdminEvRiesgoUsoDelArte.allCases) { (u: AdminEvRiesgoUsoDelArte) in
                    ChipBT(titulo: u.etiqueta, elegido: uso == u) {
                        elegir(u)
                    }
                }
            }
        }
        if uso.pideImagen {
            AdminEvCampoCartel(
                titulo: uso.tituloDelCampo,
                ayuda: uso.ayuda(tieneArte: modelo.tieneArte),
                imagen: $imagen,
                vista: $vista,
                textoDelBoton: "Usar mi cartel o una foto"
            )
            .disabled(modelo.armando)
            if intentoSinImagen && imagen == nil {
                Text(AdminEvRiesgoUsoDelArte.faltaLaImagen)
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(colores.danger)
            }
        } else {
            Text(uso.ayuda(tieneArte: modelo.tieneArte))
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder private var estadoDelTrabajo: some View {
        if modelo.armando {
            AdminV2Aviso(
                texto: "Estoy armando el arte. Puede tardar un poco: no cierres esta hoja.", tipo: .info, icono: "ph_sparkle")
        }
        if modelo.terminado {
            AdminV2Aviso(texto: "Listo: el arte nuevo ya está.", tipo: .exito)
            ForEach(modelo.avisos, id: \.self) { (aviso: String) in
                AdminV2Aviso(texto: aviso, tipo: .aviso)
            }
        }
    }

    // MARK: Pie fijo

    @ViewBuilder private var pie: some View {
        if modelo.terminado {
            AdminEvPieFijo {
                BotonBT(titulo: "Listo") {
                    cerrar()
                }
            }
        } else {
            AdminEvPieFijo {
                if let f = modelo.fallo {
                    AdminV2Aviso(texto: f.mensaje, tipo: .error)
                }
                BotonBT(
                    titulo: uso.textoDelBoton(tieneArte: modelo.tieneArte), icono: "ph_sparkle", cargando: modelo.armando
                ) {
                    armar()
                }
            }
        }
    }

    // MARK: Acciones

    private func elegir(_ nuevo: AdminEvRiesgoUsoDelArte) {
        if modelo.armando { return }
        uso = nuevo
        intentoSinImagen = false
    }

    private func armar() {
        if modelo.armando { return }
        if uso.pideImagen && imagen == nil {
            intentoSinImagen = true
            return
        }
        let usoElegido: AdminEvRiesgoUsoDelArte = uso
        let elegida: AdminEvImagen? = usoElegido.pideImagen ? imagen : nil
        Task {
            let resultado: AdminEvResultadoPoster? = await modelo.armar(uso: usoElegido, imagen: elegida)
            if let resultado {
                imagen = nil
                vista = nil
                alTerminar(resultado)
                await modelo.leerElEvento()
            }
        }
    }
}
