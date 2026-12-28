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
                Text("Elegir función")
                    .v4Rol(BtLetra.title)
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
                    .font(V4Taq.texto(21, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                if !funcion.detalle.isEmpty {
                    Text(V4Hora.a24(funcion.detalle))
                        .font(V4Taq.texto(17))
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
                Text("Datos del comprador")
                    .v4Rol(BtLetra.headline)
                    .foregroundStyle(piel.bt.text1)
                    .accessibilityAddTraits(.isHeader)
                // T1/T2: con su correo los boletos le llegan solos y ahí recibe el código de 6 dígitos para ver sus QR.
                Text("Opcional. Con su correo, los boletos le llegan solos. También sirven para buscar la orden en «Entregar».")
                    .v4Rol(BtLetra.body)
                    .foregroundStyle(piel.bt.text2)
                    .fixedSize(horizontal: false, vertical: true)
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
                TaqBotonPrincipal(titulo: "Listo", icono: "checkmark", alto: 64, tamano: 19) {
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
        // Con letra grande el texto se desplazaba por debajo del reloj.
        .scrimBarraEstado()
        .presentationDetents([.large])
        .taquillaHojaAlta()
        .presentationDragIndicator(.visible)
    }
}
