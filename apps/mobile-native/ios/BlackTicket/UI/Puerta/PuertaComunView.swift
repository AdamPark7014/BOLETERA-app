import SwiftUI

/// Colores de la PUERTA que no salen de la piel: uno propio por pestaña (nunca grises) y los del marco
/// de la cámara. Son los mismos de Android (`ui/puerta/PuertaApp.kt` y `PuertaEscaner.kt`).
enum ColoresPuerta {
    static let escanear = Color(hex: 0x4ADE80)
    static let enVivo = Color(hex: 0x7FC4FF)
    static let buscar = Color(hex: 0xF2B54A)
    static let perfil = ColorModulo.morado

    static let marcoNeutro = Color.white
    static let marcoPase = Color(hex: 0x4ADE80)
    static let marcoRechazo = Color(hex: 0xFF6B6B)
    static let marcoAviso = Color(hex: 0xFFB347)
}

// MARK: Función elegida

/// Franja con la función de esta puerta; tocarla abre la lista para cambiarla.
@MainActor
struct BarraFuncionPuerta: View {
    let modelo: PuertaModelo
    var sobreCamara = false
    @Environment(\.piel) var piel

    private var titulo: String {
        if let funcion = modelo.funcionActual { return funcion.titulo }
        return modelo.funciones.estaCargando ? "Cargando función…" : "Elegir función"
    }

    private var detalle: String { modelo.funcionActual?.detalle ?? "" }

    private var fondo: Color {
        sobreCamara ? Color.black.opacity(0.6) : piel.superficie
    }

    var body: some View {
        Button {
            modelo.mostrandoFunciones = true
        } label: {
            HStack(spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Tipografia.texto(17, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                    if !detalle.isEmpty {
                        Text(detalle)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.up.chevron.down")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(ColoresPuerta.escanear)
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 56)
            .background(fondo, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Función: \(titulo). Toca para cambiarla.")
    }
}

// MARK: Entrada o salida

/// Control segmentado grande, con color distinto por modo: verde para entrada, ámbar para salida.
@MainActor
struct SelectorModoPuerta: View {
    let modelo: PuertaModelo
    var sobreCamara = false
    @Environment(\.piel) var piel

    var body: some View {
        HStack(spacing: 4) {
            ForEach(ModoPuerta.allCases) { modo in
                opcion(modo)
            }
        }
        .padding(4)
        .background(
            sobreCamara ? Color.black.opacity(0.6) : piel.superficie,
            in: RoundedRectangle(cornerRadius: 16, style: .continuous)
        )
    }

    private func color(_ modo: ModoPuerta) -> Color {
        modo == .entrada ? piel.exito : piel.aviso
    }

    private func icono(_ modo: ModoPuerta) -> String {
        modo == .entrada ? "arrow.down.circle.fill" : "arrow.up.circle.fill"
    }

    private func opcion(_ modo: ModoPuerta) -> some View {
        let activo = modelo.modo == modo
        return Button {
            modelo.cambiarModo(modo)
        } label: {
            HStack(spacing: 6) {
                Image(systemName: icono(modo))
                    .font(.system(size: 18, weight: .semibold))
                Text(modo.etiqueta)
                    .font(Tipografia.texto(18, activo ? .bold : .medium))
            }
            .foregroundStyle(activo ? piel.tinta : piel.tintaSuave)
            .frame(maxWidth: .infinity, minHeight: 48)
            .background(
                activo ? color(modo) : Color.clear,
                in: RoundedRectangle(cornerRadius: 12, style: .continuous)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(modo.etiqueta)
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Cabecera de En vivo y Buscar

@MainActor
struct CabeceraPuerta: View {
    let titulo: String
    let modelo: PuertaModelo
    var conModo = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            EncabezadoPantalla(titulo: titulo, tamano: 32)
            if modelo.eventoId != nil {
                BarraFuncionPuerta(modelo: modelo)
                if conModo {
                    SelectorModoPuerta(modelo: modelo)
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 12)
    }
}

// MARK: Lista de funciones

/// Las funciones que se pueden escanear. Se usa sola (sin función elegida) y dentro de la hoja para cambiarla.
@MainActor
struct ListaFuncionesPuertaView: View {
    let modelo: PuertaModelo
    var conTitulo = true
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if conTitulo {
                Text("¿QUÉ FUNCIÓN ESCANEAS?")
                    .font(Tipografia.titulo(30))
                    .foregroundStyle(piel.acento)
                Text("Elígela una vez; la app la recuerda.")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
            }
            estado
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private var estado: some View {
        switch modelo.funciones {
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Cargando funciones…")
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                Task { await modelo.cargarFunciones() }
            })
        case .listo(let lista):
            if lista.isEmpty {
                EstadoVacioView(
                    icono: "calendar.badge.exclamationmark",
                    titulo: "No hay funciones para escanear",
                    detalle: "Cuando tu organización tenga una función a la venta, aparece aquí.",
                    color: ColoresPuerta.buscar,
                    accionTitulo: "Actualizar",
                    accion: { Task { await modelo.cargarFunciones() } }
                )
            } else {
                filas(lista)
            }
        }
    }

    private func filas(_ lista: [PuertaFuncion]) -> some View {
        VStack(spacing: 12) {
            if let aviso = modelo.avisoFunciones {
                BannerAviso(texto: aviso, tipo: .aviso)
            }
            ForEach(lista) { funcion in
                fila(funcion)
            }
        }
    }

    private func fila(_ funcion: PuertaFuncion) -> some View {
        let activa = funcion.id == modelo.eventoId
        return Button {
            Haptica.toque(.light)
            modelo.elegirFuncion(funcion.id)
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(funcion.titulo)
                        .font(Tipografia.texto(19, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                    if !funcion.detalle.isEmpty {
                        Text(funcion.detalle)
                            .font(Tipografia.texto(14))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: activa ? "checkmark.circle.fill" : "chevron.right")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(ColoresPuerta.escanear)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(minHeight: 76)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 18, style: .continuous)
                    .stroke(activa ? ColoresPuerta.escanear : piel.borde, lineWidth: activa ? 2 : 1)
            )
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("\(funcion.titulo). \(funcion.detalle)")
    }
}

/// Hoja para cambiar de función desde cualquier pestaña.
@MainActor
struct HojaFuncionesPuertaView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.dismiss) var cerrar

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                ListaFuncionesPuertaView(modelo: modelo)
            }
            BotonSecundario(titulo: "Cerrar") { cerrar() }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
