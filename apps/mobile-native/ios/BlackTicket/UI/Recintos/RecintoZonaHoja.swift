import SwiftUI

// Una zona del mapa: lo que se cambia con un toque (nombre, color, nivel de precio, protegerla de la IA) y, si ya tiene butacas
// guardadas, el paso a «Bloquear lugares» de un evento. Cada cambio entra al historial: «Deshacer» del mapa lo revierte.

struct RecintoZonaHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @Bindable var modelo: RecintoEditorModelo
    let zonaId: String
    let servicio: RecintosServicio

    @State private var nombre = ""
    @State private var nombreCargado = false
    @State private var bloqueando = false

    private static let nombresDeColor: [String] = [
        "Dorado", "Azul", "Rosa", "Verde", "Violeta", "Naranja", "Gris azulado", "Turquesa", "Lima", "Fucsia", "Índigo", "Gris",
    ]

    private var zona: SeccionDoc? { modelo.docActual?.seccion(id: zonaId) }

    var body: some View {
        RecintoHojaMarco(titulo: "Zona", subtitulo: zona.map { (z: SeccionDoc) -> String in resumen(z) }) {
            if let zona {
                CampoBT(
                    titulo: "Nombre", texto: $nombre, marcador: "Platea, VIP, General…", mayusculas: .words,
                    alPerderEnfoque: { aplicarNombre() }, alAceptar: { aplicarNombre() })
                seccionColor(zona)
                seccionNivel(zona)
                seccionProteccion(zona)
                if zona.conButacas { seccionBloqueo }
            } else {
                EstadoVacioView(
                    icono: "ph_warning_circle", titulo: "Esa zona ya no existe",
                    detalle: "Se quitó o se cambió. Cierra esta hoja y elige otra.", color: piel.bt.text2)
            }
        } pie: {
            pieDeLaHoja
        }
        .onAppear {
            if !nombreCargado, let z = zona {
                nombre = z.nombre
                nombreCargado = true
            }
        }
        .onDisappear { aplicarNombre() }
        .sheet(isPresented: $bloqueando) {
            RecintoBloqueoHoja(modelo: modelo, zonaId: zonaId, servicio: servicio)
                .pielRecintos()
        }
    }

    /// «Listo» solo cierra la hoja: el nivel, el color y la protección quedan en el borrador del teléfono, no en el servidor.
    /// Con cambios sin guardar la hoja lo dice y ofrece guardar (igual que Android) en lugar de dejar creer que ya quedó.
    @ViewBuilder private var pieDeLaHoja: some View {
        if AdminDescartar.ajustesDeZonaPidenGuardar(mapaSinGuardar: modelo.sucio, zonaExiste: zona != nil) {
            VStack(spacing: Esp.s) {
                Text(AdminDescartar.ajustesDeZonaSinGuardar)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                BotonBT(titulo: "Guardar borrador", cargando: modelo.guardando) {
                    aplicarNombre()
                    Task {
                        await modelo.guardar()
                        if !modelo.sucio { cerrar() }
                    }
                }
                BotonBT(titulo: "Listo, guardo después", estilo: .secundario) {
                    aplicarNombre()
                    cerrar()
                }
                .disabled(modelo.guardando)
            }
        } else {
            BotonBT(titulo: "Listo") {
                aplicarNombre()
                cerrar()
            }
        }
    }

    private func resumen(_ z: SeccionDoc) -> String {
        "\(MotorMapa.numero(z.lugares)) lugares · \(z.conButacas ? "con butacas" : "de pie")"
    }

    private func aplicarNombre() {
        guard nombreCargado, let z = zona else { return }
        let limpio = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if limpio.isEmpty {
            nombre = z.nombre
        } else if limpio != z.nombre {
            modelo.editarZona(id: zonaId) { (zona: inout SeccionDoc) in zona.nombre = limpio }
        }
    }

    // MARK: Color

    private func seccionColor(_ z: SeccionDoc) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Color").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 52), spacing: Esp.s)], spacing: Esp.s) {
                ForEach(Array(ColorZona.paleta.enumerated()), id: \.offset) { item in
                    let hex = item.element
                    let elegido = hex.lowercased() == z.color.lowercased()
                    Button {
                        modelo.editarZona(id: zonaId) { (zona: inout SeccionDoc) in zona.color = hex }
                    } label: {
                        ZStack {
                            Circle().fill(ColorZona.de(hex))
                            if elegido {
                                IconoBT("ph_check", tam: 22)
                                    .foregroundStyle(ColorZona.esClaro(hex) ? Color.black : Color.white)
                            }
                        }
                        .frame(width: 48, height: 48)
                        .overlay(Circle().stroke(elegido ? piel.bt.text1 : piel.bt.hairline, lineWidth: elegido ? 3 : 1))
                        .frame(width: 52, height: 52)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(Self.nombresDeColor.indices.contains(item.offset) ? Self.nombresDeColor[item.offset] : "Color \(item.offset + 1)")
                    .accessibilityAddTraits(elegido ? .isSelected : [])
                }
            }
        }
    }

    // MARK: Nivel de precio

    private func seccionNivel(_ z: SeccionDoc) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Nivel de precio").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
            Text("El 1 es la zona más cara. Sirve para sugerir precios cuando armas un evento.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
            HStack(spacing: Esp.s) {
                ForEach(1...5, id: \.self) { (n: Int) in
                    let elegido = z.nivelPrecio == n
                    Button {
                        modelo.editarZona(id: zonaId) { (zona: inout SeccionDoc) in zona.nivelPrecio = elegido ? nil : n }
                    } label: {
                        Text("\(n)")
                            .btRol(BtLetra.bodyStrong)
                            .foregroundStyle(elegido ? piel.bt.onPrimary : piel.bt.text1)
                            .frame(maxWidth: .infinity, minHeight: BtTamano.tactilMinimo)
                            .background(
                                elegido ? AnyShapeStyle(piel.bt.primaryFill) : AnyShapeStyle(piel.bt.surface2),
                                in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
                    }
                    .buttonStyle(EstiloPresionado())
                    .accessibilityLabel("Nivel \(n)\(n == 1 ? ", el más caro" : "")")
                    .accessibilityAddTraits(elegido ? .isSelected : [])
                }
            }
        }
    }

    // MARK: Protección

    private func seccionProteccion(_ z: SeccionDoc) -> some View {
        Toggle(isOn: Binding<Bool>(
            get: { z.bloqueada },
            set: { (nuevo: Bool) in modelo.editarZona(id: zonaId) { (zona: inout SeccionDoc) in zona.bloqueada = nuevo } }
        )) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Proteger de la IA").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                Text("La IA no podrá cambiar esta zona (solo su color).")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
            }
        }
        .tint(piel.acento)
        .padding(Esp.m)
        .frame(minHeight: BtTamano.fila)
        .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
    }

    // MARK: Bloquear lugares

    private var seccionBloqueo: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Lugares").btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
            if modelo.sucio {
                BannerAviso(texto: "Guarda el mapa antes de bloquear lugares: se bloquean los lugares ya guardados.", tipo: .aviso, tamano: 13)
            }
            BotonBT(titulo: "Bloquear lugares de un evento", estilo: .secundario, icono: "ph_lock") { bloqueando = true }
                .disabled(modelo.sucio)
            Text("Para cortesías, producción o lugares con mala vista. Se bloquea por evento y se puede liberar.")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text2)
        }
    }
}
