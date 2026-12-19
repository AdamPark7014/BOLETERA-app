import SwiftUI

/// Lista de funciones a la venta: un toque elige y cierra.
@MainActor
struct TaquillaFuncionesHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let funciones: [TaquillaFuncion]
    let elegida: String?
    let elegir: (String) -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("ELEGIR FUNCIÓN")
                    .font(Tipografia.titulo(32))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                ForEach(TaquillaFunciones.ordenarParaElegir(funciones)) { funcion in
                    tarjeta(funcion)
                }
            }
            .padding(16)
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func tarjeta(_ funcion: TaquillaFuncion) -> some View {
        let activa = funcion.id == elegida
        let momento: TaquillaMomento = TaquillaFunciones.momento(funcion.inicio)
        return Button {
            elegir(funcion.id)
            cerrar()
        } label: {
            VStack(alignment: .leading, spacing: 4) {
                if let etiqueta = momento.etiqueta {
                    Insignia(texto: etiqueta, color: momento == .enCurso ? piel.exito : piel.acento, tamano: 17)
                }
                Text(funcion.titulo)
                    .font(Tipografia.texto(21, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                if !funcion.detalle.isEmpty {
                    Text(funcion.detalle)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                }
            }
            .taquillaSeleccion(piel, activo: activa)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(funcion.titulo + (momento.etiqueta.map { ", " + $0.lowercased() } ?? ""))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

/// Nombre, correo y celular del comprador. Todo es opcional: sin datos, la orden sale como «Taquilla».
@MainActor
struct TaquillaCompradorHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Binding var comprador: TaquillaComprador

    var body: some View {
        // TQ6-04 / TQ6-12: al abrirse el teclado el formulario baja hasta el último campo, sobre la barra y sobre el teclado.
        ScrollViewReader { (proxy: ScrollViewProxy) in
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("DATOS DEL COMPRADOR")
                    .font(Tipografia.titulo(30))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text("Opcional. Sirven para buscar la orden después en «Entregar».")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                CampoBT(
                    titulo: "Nombre",
                    texto: $comprador.nombre,
                    marcador: "Nombre y apellido",
                    contenido: .name,
                    mayusculas: .words,
                    tamano: 19
                )
                CampoBT(
                    titulo: "Correo",
                    texto: $comprador.correo,
                    marcador: "correo@ejemplo.com",
                    teclado: .emailAddress,
                    contenido: .emailAddress,
                    mayusculas: .never,
                    corregir: false,
                    error: comprador.errorCorreo,
                    tamano: 19
                )
                CampoBT(
                    titulo: "Celular",
                    texto: $comprador.celular,
                    marcador: "10 dígitos",
                    teclado: .phonePad,
                    contenido: .telephoneNumber,
                    corregir: false,
                    error: comprador.errorCelular,
                    tamano: 19
                )
                TaquillaMarcaDeFin()
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .desplazaAlAbrirElTeclado(proxy)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                BotonPrincipal(titulo: "Listo", icono: "checkmark", alto: 64, tamano: 19) {
                    cerrar()
                }
                .disabled(!comprador.valido)
                if !comprador.estaVacio {
                    BotonTexto(titulo: "Quitar datos", color: piel.peligro, tamano: 17) {
                        comprador = TaquillaComprador()
                    }
                }
            }
        }
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
    }
}
