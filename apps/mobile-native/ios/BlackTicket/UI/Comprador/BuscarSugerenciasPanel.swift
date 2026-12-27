import SwiftUI

// Piezas del buscador inteligente de Buscar: las sugerencias que salen mientras se escribe (con artistas reales) y los
// chips de «lo que entendí», que se pueden quitar. Cada pieza lee su color de `\.piel` y usa las piezas de
// `ComponentesBT`; la lógica vive en `Data/BuscarInteligente.swift`.

// MARK: Sugerencias mientras escribe

/// Lo que se ve mientras la persona escribe y todavía no manda la búsqueda: la fila «Buscar «…»» (entiende frases) y,
/// debajo, artistas, eventos, recintos y ciudades que coinciden. Si el servidor no responde, solo queda la primera fila:
/// escribir y buscar siempre funciona.
struct BuscarSugerenciasPanel: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let escrito: String
    let sugerencias: SugerenciasBusqueda
    let cargando: Bool
    let alBuscar: () -> Void
    let alAbrirArtista: (SugerenciaArtista) -> Void
    let alAbrirEvento: (SugerenciaEvento) -> Void
    let alElegirRecinto: (SugerenciaRecinto) -> Void
    let alElegirCiudad: (SugerenciaCiudad) -> Void

    private var hayEscrito: Bool { BuscarInteligenteLogica.frasePermitida(escrito) != nil }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.l) {
            if Adaptable.esLetraGrande(tamanoLetra) {
                // Con letra grande la frase se lee entera, en varios renglones, sin terminar en elipsis (COMP-R5-02).
                filaBuscarCompleta
            } else {
                GrupoBT(filas: [
                    DatosFila(
                        titulo: BuscarInteligenteLogica.textoDeBuscar(escrito),
                        icono: "sparkles",
                        subtitulo: "Entiende fecha, ciudad, precio y género",
                        colorIcono: BtAccion.marca,
                        accion: alBuscar
                    )
                ])
            }
            if hayEscrito {
                if cargando && sugerencias.estaVacia {
                    EsqueletoLista(filas: 2, alto: 64)
                } else if sugerencias.estaVacia {
                    Text("Sin coincidencias exactas. Toca «Buscar» y la búsqueda entiende tu frase.")
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    secciones
                }
            }
        }
        .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
    }

    /// La fila «Buscar «…»» para letra grande: el texto baja de renglón en vez de cortarse.
    private var filaBuscarCompleta: some View {
        Button(action: alBuscar) {
            HStack(alignment: .top, spacing: Esp.m) {
                IconoCuadro(sistema: "sparkles", color: BtAccion.marca, lado: 34)
                VStack(alignment: .leading, spacing: 2) {
                    Text(BuscarInteligenteLogica.textoDeBuscar(escrito))
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text("Entiende fecha, ciudad, precio y género")
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, minHeight: Alto.fila, alignment: .leading)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous).stroke(piel.borde, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var secciones: some View {
        if !sugerencias.artistas.isEmpty {
            GrupoBT(titulo: "Artistas", filas: sugerencias.artistas.map { (a: SugerenciaArtista) -> DatosFila in
                DatosFila(
                    titulo: a.name,
                    icono: "music.mic",
                    subtitulo: a.genre.map { (g: String) -> String in g.capitalized },
                    colorIcono: BtAccion.marca,
                    accion: { alAbrirArtista(a) }
                )
            })
        }
        if !sugerencias.eventos.isEmpty {
            GrupoBT(titulo: "Eventos", filas: sugerencias.eventos.map { (e: SugerenciaEvento) -> DatosFila in
                DatosFila(
                    titulo: e.title,
                    icono: "ticket.fill",
                    subtitulo: BuscarSugerenciasPanel.subtituloDeEvento(e),
                    colorIcono: BtAccion.marca,
                    accion: { alAbrirEvento(e) }
                )
            })
        }
        if !sugerencias.recintos.isEmpty {
            GrupoBT(titulo: "Recintos", filas: sugerencias.recintos.map { (r: SugerenciaRecinto) -> DatosFila in
                DatosFila(
                    titulo: r.title,
                    icono: "building.2.fill",
                    subtitulo: r.subtitle,
                    colorIcono: BtAccion.marca,
                    accion: { alElegirRecinto(r) }
                )
            })
        }
        if !sugerencias.ciudades.isEmpty {
            GrupoBT(titulo: "Ciudades", filas: sugerencias.ciudades.map { (c: SugerenciaCiudad) -> DatosFila in
                DatosFila(
                    titulo: c.title,
                    icono: "mappin.and.ellipse",
                    subtitulo: "Ver los eventos de esta ciudad",
                    colorIcono: BtAccion.marca,
                    accion: { alElegirCiudad(c) }
                )
            })
        }
    }

    /// «Sáb 20 dic · Foro Sol · Ciudad de México», saltando lo que falte.
    static func subtituloDeEvento(_ evento: SugerenciaEvento) -> String? {
        var partes: [String] = []
        let dia: String = CompradorLogica.diaLargo(evento.startsAt)
        if !dia.isEmpty { partes.append(dia) }
        if let lugar = evento.subtitle, !lugar.isEmpty { partes.append(lugar) }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }
}

// MARK: Chips de lo que entendió

/// «Entendí»: cada cosa que el buscador sacó de la frase (fecha, ciudad, precio, género) como un chip que se quita con
/// un toque. Con letra grande van uno debajo del otro para que ninguno se corte.
struct BuscarChipsEntendidos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    let chips: [ChipBusqueda]
    let alQuitar: (ChipBusqueda) -> Void

    var body: some View {
        if !chips.isEmpty {
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Lo que entendí")
                    .font(Tipo.secundarioNegrita)
                    .foregroundStyle(piel.tintaSuave)
                    .accessibilityAddTraits(.isHeader)
                if Adaptable.esLetraGrande(tamanoLetra) {
                    VStack(alignment: .leading, spacing: Esp.s) {
                        ForEach(chips) { (chip: ChipBusqueda) in boton(chip) }
                    }
                } else {
                    CompradorFlujo {
                        ForEach(chips) { (chip: ChipBusqueda) in boton(chip) }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .contain)
        }
    }

    private func boton(_ chip: ChipBusqueda) -> some View {
        ChipBT(
            titulo: BuscarInteligenteLogica.textoVisible(chip.texto),
            icono: chip.icono,
            elegido: true,
            quitable: true,
            etiquetaAccesible: chip.etiquetaAccesible,
            pistaAccesible: chip.pistaAccesible
        ) {
            alQuitar(chip)
        }
    }
}
