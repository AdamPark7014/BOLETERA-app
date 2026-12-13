import SwiftUI

/// Pestaña BUSCAR: cuando el QR no se puede leer (pantalla rota, sin batería, boleto impreso).
/// Se busca por nombre, correo o código; al tocar un boleto se abre una hoja con sus datos y el botón
/// «Dejar pasar», que pide escribir el nombre del titular. El servidor decide: el resultado se ve igual
/// que al escanear (verde o rojo).
@MainActor
struct PuertaBuscarView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    private var idBusqueda: String {
        "\(modelo.eventoId ?? "-")|\(modelo.consulta)"
    }

    private var hojaAdmision: Binding<PuertaBoletoBuscado?> {
        Binding<PuertaBoletoBuscado?>(
            get: { modelo.porAdmitir },
            set: { (nuevo: PuertaBoletoBuscado?) in
                if nuevo == nil { modelo.cancelarAdmision() }
            }
        )
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                CabeceraPuerta(titulo: "Buscar", modelo: modelo, conModo: true)
                if modelo.eventoId == nil {
                    ScrollView { ListaFuncionesPuertaView(modelo: modelo, conTitulo: false) }
                } else {
                    CampoBusquedaPuerta(modelo: modelo)
                    resultados
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: idBusqueda) { await esperarYBuscar() }
        .sheet(item: hojaAdmision) { (boleto: PuertaBoletoBuscado) in
            HojaAdmisionPuertaView(modelo: modelo, boleto: boleto)
        }
    }

    // MARK: Resultados

    @ViewBuilder private var resultados: some View {
        if let estado = modelo.busqueda {
            switch estado {
            case .inicial, .cargando:
                EstadoCargandoView(texto: "Buscando…")
                Spacer(minLength: 0)
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.buscar() }
                })
                Spacer(minLength: 0)
            case .listo(let lista):
                listaDeBoletos(lista)
            }
        } else {
            ayudaInicial
            Spacer(minLength: 0)
        }
    }

    private var ayudaInicial: some View {
        let faltan = modelo.consultaLimpia.count == 1
        return EstadoVacioView(
            icono: "magnifyingglass",
            titulo: faltan ? "Escribe una letra más" : "Busca un boleto",
            detalle: "Escribe al menos 2 letras del nombre, el correo o el código del boleto.",
            color: ColoresPuerta.buscar
        )
    }

    @ViewBuilder private func listaDeBoletos(_ lista: [PuertaBoletoBuscado]) -> some View {
        if lista.isEmpty {
            EstadoVacioView(
                icono: "person.crop.circle.badge.questionmark",
                titulo: "No encontramos boletos",
                detalle: "Revisa cómo escribiste el nombre o prueba con el correo o el código.",
                color: ColoresPuerta.buscar
            )
            Spacer(minLength: 0)
        } else {
            ScrollView {
                LazyVStack(spacing: 10) {
                    if modelo.buscando {
                        ProgressView().tint(piel.acento).padding(.vertical, 4)
                    }
                    ForEach(lista) { (boleto: PuertaBoletoBuscado) in
                        FilaBoletoPuerta(boleto: boleto, alTocar: { modelo.pedirAdmision(boleto) })
                    }
                    if lista.count >= 20 {
                        Text("Se muestran 20 resultados. Escribe más del nombre para afinar.")
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.center)
                            .padding(.top, 6)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
            }
            .scrollDismissesKeyboard(.interactively)
        }
    }

    // MARK: Espera antes de buscar

    /// Espera 450 ms tras la última letra; si la persona sigue escribiendo, esta tarea se cancela.
    private func esperarYBuscar() async {
        guard modelo.eventoId != nil else { return }
        if modelo.consultaLimpia.count >= 2 {
            try? await Task.sleep(nanoseconds: 450_000_000)
            if Task.isCancelled { return }
        }
        await modelo.buscar()
    }
}

// MARK: Campo de búsqueda

@MainActor
struct CampoBusquedaPuerta: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @FocusState var enfocado: Bool

    private var texto: Binding<String> {
        Binding<String>(
            get: { modelo.consulta },
            set: { (nuevo: String) in modelo.consulta = nuevo }
        )
    }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(ColoresPuerta.buscar)
                .accessibilityHidden(true)
            TextField("Nombre, correo o código", text: texto)
                .focused($enfocado)
                .font(Tipografia.texto(18))
                .foregroundStyle(piel.tinta)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
                .submitLabel(.search)
                .onSubmit { enfocado = false }
                .accessibilityLabel("Buscar por nombre, correo o código")
            if !modelo.consulta.isEmpty {
                Button {
                    modelo.consulta = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 22))
                        .foregroundStyle(piel.tintaSuave)
                        .frame(width: 44, height: 44)
                }
                .accessibilityLabel("Borrar búsqueda")
            }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 56)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(enfocado ? ColoresPuerta.buscar : piel.borde, lineWidth: enfocado ? 2 : 1)
        )
        .padding(.horizontal, 16)
        .padding(.bottom, 12)
    }
}

// MARK: Un boleto de la lista

@MainActor
struct FilaBoletoPuerta: View {
    let boleto: PuertaBoletoBuscado
    let alTocar: () -> Void
    @Environment(\.piel) var piel

    var body: some View {
        Button(action: alTocar) {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(boleto.titular ?? "Sin nombre en el boleto")
                        .font(Tipografia.texto(19, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .lineLimit(2)
                    Text(boleto.codigo)
                        .font(Tipografia.codigo(14))
                        .foregroundStyle(piel.tintaSuave)
                    Text(boleto.lugar)
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                    if let correo = boleto.correo {
                        Text(correo)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .trailing, spacing: 8) {
                    EstadoBoletoPuerta(boleto: boleto)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(minHeight: 84)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(piel.borde, lineWidth: 1)
            )
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(boleto.titular ?? "Sin nombre"). Código \(boleto.codigo). \(boleto.lugar). \(boleto.estadoLegible).")
        .accessibilityHint("Toca para ver los datos y dejar pasar")
    }
}

/// Estado del boleto en palabras (no solo color) para la lista y la hoja.
@MainActor
struct EstadoBoletoPuerta: View {
    let boleto: PuertaBoletoBuscado

    private var color: Color {
        switch boleto.estado.uppercased() {
        case "SOLD": return ColoresPuerta.escanear
        case "USED": return ColoresPuerta.buscar
        case "RESOLD": return ColoresPuerta.enVivo
        default: return ColoresPuerta.marcoRechazo
        }
    }

    var body: some View {
        Insignia(texto: boleto.estadoLegible, color: color, tamano: 13)
    }
}

// MARK: Hoja para dejar pasar

/// Datos del boleto y confirmación del nombre. «Dejar pasar» solo se activa con el nombre escrito.
@MainActor
struct HojaAdmisionPuertaView: View {
    let modelo: PuertaModelo
    let boleto: PuertaBoletoBuscado
    @Environment(\.piel) var piel
    @State var nombre = ""

    private var puedeEnviar: Bool {
        boleto.puedeConfirmar
            && !modelo.admitiendo
            && !nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var nombreBinding: Binding<String> {
        Binding<String>(
            get: { nombre },
            set: { (nuevo: String) in nombre = nuevo }
        )
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                encabezado
                datos
                avisos
                if boleto.puedeConfirmar {
                    confirmacion
                }
                BotonSecundario(titulo: "Cancelar", alto: 52) {
                    modelo.cancelarAdmision()
                }
                .disabled(modelo.admitiendo)
            }
            .padding(20)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(modelo.admitiendo)
    }

    // MARK: Partes

    private var encabezado: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(boleto.titular ?? "Sin nombre en el boleto")
                .font(Tipografia.texto(28, .bold))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            HStack(spacing: 10) {
                Text(boleto.codigo)
                    .font(Tipografia.codigo(16))
                    .foregroundStyle(piel.tintaSuave)
                EstadoBoletoPuerta(boleto: boleto)
            }
        }
    }

    private var datos: some View {
        VStack(alignment: .leading, spacing: 8) {
            filaDato("Lugar", boleto.lugar)
            if let tipo = boleto.tipo { filaDato("Tipo", tipo) }
            if let correo = boleto.correo { filaDato("Correo", correo) }
            if let funcion = modelo.funcionActual { filaDato("Función", funcion.titulo) }
        }
        .tarjeta(piel)
    }

    private func filaDato(_ titulo: String, _ valor: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(titulo)
                .font(Tipografia.texto(14, .semibold))
                .foregroundStyle(piel.tintaSuave)
                .frame(width: 70, alignment: .leading)
            Text(valor)
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var avisos: some View {
        if let nota = boleto.nota {
            BannerAviso(texto: "Revisa antes de dejar pasar: \(nota)", tipo: .aviso, tamano: 16)
        }
        if boleto.estado.uppercased() == "USED" {
            BannerAviso(
                texto: "Este boleto ya figura como usado. El servidor decide si puede volver a pasar.",
                tipo: .aviso,
                tamano: 15
            )
        }
        if !boleto.puedeConfirmar {
            BannerAviso(
                texto: "Este boleto no tiene nombre registrado, así que no se puede dejar pasar a mano. Escanea su QR.",
                tipo: .error,
                tamano: 15
            )
        }
        if let error = modelo.errorAdmision {
            BannerAviso(texto: error, tipo: .error, tamano: 15)
        }
    }

    private var confirmacion: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Pide su identificación y escribe su nombre completo tal como está en el boleto.")
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
            CampoBT(
                titulo: "Nombre del titular",
                texto: nombreBinding,
                marcador: "Nombre completo",
                mayusculas: .words,
                corregir: false,
                tamano: 19
            )
            BotonPrincipal(
                titulo: modelo.modo.textoDeAdmision,
                icono: modelo.modo == .entrada ? "checkmark.circle.fill" : "arrow.up.circle.fill",
                cargando: modelo.admitiendo,
                alto: 64,
                tamano: 20
            ) {
                enviar()
            }
            .disabled(!puedeEnviar)
            .opacity(puedeEnviar || modelo.admitiendo ? 1 : 0.5)
        }
    }

    private func enviar() {
        let escrito = nombre
        Task { await modelo.admitir(nombre: escrito) }
    }
}
