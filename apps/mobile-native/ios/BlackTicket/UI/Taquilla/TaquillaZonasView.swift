import SwiftUI

/// Elegir la zona. Con pocas zonas (hasta 6) son tarjetas grandes, una por renglón. Con muchas (un estadio con
/// «Cielo 301»…«Cielo 372») nadie recorre 70 tarjetas: se busca la sección por número, se elige un nivel
/// («Cielo $780 · 6 secciones») y se toca la sección en una cuadrícula. La elegida lleva palomita y borde grueso;
/// una agotada se ve apagada y no se toca.
@MainActor
struct TaquillaZonasView: View {
    @Environment(\.piel) private var piel
    let ofertas: [TaquillaOferta]
    let elegida: String?
    let elegir: (String) -> Void

    @State private var consulta = ""
    @State private var nivelElegido: String?
    @FocusState private var buscando: Bool

    private var muchas: Bool { return ofertas.count > TaquillaZonas.sinAgrupar }

    private var niveles: [TaquillaNivel] { return TaquillaZonas.agruparPorNivel(ofertas) }

    private var consultaLimpia: String {
        return consulta.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Zona")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            if muchas {
                buscador
                if consultaLimpia.isEmpty {
                    if niveles.count > 1 { chipsDeNivel }
                    seccionesDelNivel
                } else {
                    resultados
                }
            } else {
                ForEach(ofertas) { oferta in
                    tarjetaZona(oferta)
                }
            }
        }
    }

    // MARK: Pocas zonas

    private func tarjetaZona(_ oferta: TaquillaOferta) -> some View {
        let activa = oferta.id == elegida
        return Button {
            elegir(oferta.id)
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(oferta.nombre)
                        .font(Tipografia.texto(21, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    if oferta.agotada {
                        Text("Agotado")
                            .font(Tipografia.texto(17, .semibold))
                            .foregroundStyle(piel.peligro)
                    } else if let libres = oferta.libres {
                        Text("Quedan \(libres)")
                            .font(Tipografia.texto(17))
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.moneda(oferta.precio, centavos: false))
                    .font(Tipografia.cifra(28))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                if activa {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 24))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
            }
            .taquillaSeleccion(piel, activo: activa)
            .frame(minHeight: 64)
            .opacity(oferta.agotada ? 0.5 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(oferta.agotada)
        .accessibilityLabel(etiquetaAccesible(oferta))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    private func etiquetaAccesible(_ oferta: TaquillaOferta) -> String {
        var texto = oferta.nombre + ", " + Formato.moneda(oferta.precio)
        if oferta.agotada { texto += ", agotado" }
        if oferta.id == elegida { texto += ", elegida" }
        return texto
    }

    // MARK: Buscador

    private var buscador: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 19, weight: .semibold))
                .foregroundStyle(piel.tintaSuave)
                .accessibilityHidden(true)
            TextField("Buscar sección (ej. 305)", text: $consulta)
                .font(Tipografia.texto(19))
                .foregroundStyle(piel.tinta)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .focused($buscando)
                .accessibilityLabel("Buscar sección")
            if !consulta.isEmpty {
                Button {
                    consulta = ""
                    buscando = false
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 22))
                        .foregroundStyle(piel.tintaSuave)
                        .frame(width: 44, height: 44)
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Borrar búsqueda")
            }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 56)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(buscando ? piel.acento : piel.borde, lineWidth: buscando ? 2 : 1)
        )
    }

    private var resultados: some View {
        let encontradas = TaquillaZonas.buscar(ofertas, consulta: consultaLimpia)
        return VStack(alignment: .leading, spacing: 8) {
            if encontradas.isEmpty {
                Text("Ninguna sección coincide con «\(consultaLimpia)».")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .padding(.vertical, 8)
            } else {
                Text(encontradas.count == 1 ? "1 sección" : "\(encontradas.count) secciones")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 8)], spacing: 8) {
                    ForEach(encontradas) { oferta in
                        celda(oferta, nombre: oferta.nombre)
                    }
                }
            }
        }
    }

    // MARK: Niveles

    private var nivelActivo: TaquillaNivel? {
        if let clave = nivelElegido, let n = niveles.first(where: { $0.clave == clave }) { return n }
        if let id = elegida {
            for nivel in niveles where nivel.zonas.contains(where: { $0.id == id }) { return nivel }
        }
        return niveles.first
    }

    private var chipsDeNivel: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 170), spacing: 8)], spacing: 8) {
            ForEach(niveles) { nivel in
                chipDeNivel(nivel)
            }
        }
    }

    private func chipDeNivel(_ nivel: TaquillaNivel) -> some View {
        let activo = nivel.clave == nivelActivo?.clave
        return Button {
            nivelElegido = nivel.clave
            buscando = false
            if nivel.esUnaZona, let zona = nivel.zonas.first, !zona.agotada {
                elegir(zona.id)
            }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(nivel.etiqueta(precioTexto: Formato.moneda(nivel.precio, centavos: false)))
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(activo ? piel.sobreAcento : piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if nivel.agotado {
                    Text("Agotado")
                        .font(Tipografia.texto(14, .semibold))
                        .foregroundStyle(activo ? piel.sobreAcento : piel.peligro)
                } else if let libres = nivel.libres {
                    Text("Quedan \(Formato.entero(libres))")
                        .font(Tipografia.texto(14))
                        .foregroundStyle(activo ? piel.sobreAcento : piel.tintaSuave)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
            .background(
                activo ? piel.acento : piel.superficie,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(activo ? piel.acento : piel.borde, lineWidth: 1)
            )
            .opacity(nivel.agotado ? 0.5 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(nivel.agotado)
        .accessibilityLabel(nivel.etiqueta(precioTexto: Formato.moneda(nivel.precio)) + (nivel.agotado ? ", agotado" : ""))
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private var seccionesDelNivel: some View {
        if let nivel = nivelActivo {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 92), spacing: 8)], spacing: 8) {
                ForEach(nivel.zonas) { oferta in
                    celda(oferta, nombre: TaquillaZonas.nombreCorto(oferta.nombre))
                }
            }
        }
    }

    // MARK: Celda de sección

    private func celda(_ oferta: TaquillaOferta, nombre: String) -> some View {
        let activa = oferta.id == elegida
        return Button {
            buscando = false
            elegir(oferta.id)
        } label: {
            VStack(spacing: 2) {
                Text(nombre)
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.8)
                if oferta.agotada {
                    Text("Agotado")
                        .font(Tipografia.texto(14, .semibold))
                        .foregroundStyle(piel.peligro)
                } else {
                    Text(Formato.moneda(oferta.precio, centavos: false))
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background(
                activa ? piel.destacado : piel.superficie,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(activa ? piel.acento : piel.borde, lineWidth: activa ? 3 : 1)
            )
            .overlay(alignment: .topTrailing) {
                if activa {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 18))
                        .foregroundStyle(piel.acento)
                        .padding(4)
                        .accessibilityHidden(true)
                }
            }
            .opacity(oferta.agotada ? 0.45 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(oferta.agotada)
        .accessibilityLabel(etiquetaAccesible(oferta))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}
