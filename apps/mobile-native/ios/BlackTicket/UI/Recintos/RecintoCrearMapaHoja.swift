import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

// Crear el mapa de un recinto. Tres caminos, del más rápido al más a la medida:
//   Plantilla  → un toque y un aforo; el motor dibuja las zonas y los lugares.
//   Describir  → «Teatro de 800 lugares con platea y dos palcos»; se escribe o se DICTA, y la IA lo entiende.
//   Plano      → la foto, el escaneo o el PDF de un plano; la IA lo lee y propone un mapa que se ve antes de aplicarlo.

enum MetodoCreacion: String, CaseIterable, Identifiable {
    case plantilla
    case describir
    case plano

    var id: String { rawValue }

    var chip: String {
        switch self {
        case .plantilla: return "Plantilla"
        case .describir: return "Describir"
        case .plano: return "Plano"
        }
    }

    var titulo: String {
        switch self {
        case .plantilla: return "Con una plantilla"
        case .describir: return "Descríbela con tu voz o texto"
        case .plano: return "Desde la foto de un plano"
        }
    }

    var detalle: String {
        switch self {
        case .plantilla: return "Arena, teatro, estadio o festival: lo más rápido."
        case .describir: return "Cuenta cómo es la sala y el mapa se arma solo."
        case .plano: return "Toma una foto o sube un PDF y la IA lee las zonas."
        }
    }

    var icono: String {
        switch self {
        case .plantilla: return "ph_buildings"
        case .describir: return "ph_sparkle"
        case .plano: return "ph_camera"
        }
    }
}

struct RecintoCrearMapaHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let modelo: RecintoEditorModelo
    let metodoInicial: MetodoCreacion

    @State private var metodo: MetodoCreacion
    @State private var plantilla: PlantillaRecinto = .arena
    @State private var capacidad = String(PlantillaRecinto.arena.capacidadSugerida)
    @State private var descripcion = ""
    @State private var dictado = DictadoVoz()
    @State private var plano: PlanoListo?
    @State private var preparando = false
    @State private var errorPlano: String?
    @State private var capacidadPlano = ""
    @State private var notas = ""
    @State private var camara = false
    @State private var elegirArchivo = false
    @State private var foto: PhotosPickerItem?
    @State private var confirmar = false

    private static let maxDescripcion = 1500

    init(modelo: RecintoEditorModelo, metodoInicial: MetodoCreacion) {
        self.modelo = modelo
        self.metodoInicial = metodoInicial
        _metodo = State(initialValue: metodoInicial)
    }

    private var metodos: [MetodoCreacion] {
        modelo.puedeUsarIA ? MetodoCreacion.allCases : [.plantilla]
    }

    var body: some View {
        RecintoHojaMarco(
            titulo: "Crear el mapa",
            subtitulo: modelo.tieneMapa ? "Reemplaza el mapa que tiene ahora." : "Elige cómo armarlo."
        ) {
            if metodos.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: Esp.s) {
                        ForEach(metodos) { (m: MetodoCreacion) in
                            ChipBT(titulo: m.chip, icono: m.icono, elegido: m == metodo) {
                                dictado.parar()
                                metodo = m
                            }
                        }
                    }
                }
            }
            switch metodo {
            case .plantilla: seccionPlantilla
            case .describir: seccionDescribir
            case .plano: seccionPlano
            }
        } pie: {
            if modelo.tieneMapa && metodo != .plano {
                BannerAviso(
                    texto: "Esto reemplaza el mapa actual. Si te arrepientes, «Deshacer» lo trae de vuelta.", tipo: .aviso, tamano: 13)
            }
            BotonBT(titulo: tituloBoton, icono: iconoBoton, cargando: preparando) { pedir() }
                .disabled(!puedeCrear)
        }
        .onDisappear { dictado.parar() }
        .hojaConfirmacion(
            $confirmar, titulo: "¿Reemplazar el mapa?",
            mensaje: "El mapa que tiene el recinto se cambia por el nuevo. Puedes deshacerlo mientras no salgas de la pantalla.",
            textoAccion: "Reemplazar", peligro: true
        ) { crear() }
        .fullScreenCover(isPresented: $camara) {
            EscanerPlanoView(
                alTerminar: { (imagen: UIImage?) in
                    camara = false
                    if let imagen { preparar { try await PreparadorPlano.desdeEscaneo(imagen) } }
                    else { errorPlano = "No se pudo escanear. Inténtalo otra vez con buena luz." }
                },
                alCancelar: { camara = false }
            )
            .ignoresSafeArea()
        }
        .fileImporter(isPresented: $elegirArchivo, allowedContentTypes: [.pdf, .image]) { (resultado: Result<URL, Error>) in
            switch resultado {
            case .success(let url): preparar { try await PreparadorPlano.desdeArchivo(url) }
            case .failure: errorPlano = ErrorPlano.noSePudoLeer.errorDescription
            }
        }
        .onChange(of: foto) { _, nueva in
            guard let nueva else { return }
            preparar {
                guard let datos = try await nueva.loadTransferable(type: Data.self) else { throw ErrorPlano.noSePudoLeer }
                return try await PreparadorPlano.desdeDatosDeFoto(datos, nombre: "Foto del plano")
            }
            foto = nil
        }
    }

    // MARK: Plantilla

    private var seccionPlantilla: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            LazyVGrid(columns: [GridItem(.flexible(), spacing: Esp.s), GridItem(.flexible(), spacing: Esp.s)], spacing: Esp.s) {
                ForEach(PlantillaRecinto.allCases) { (p: PlantillaRecinto) in
                    Button {
                        plantilla = p
                        capacidad = String(p.capacidadSugerida)
                    } label: {
                        VStack(alignment: .leading, spacing: Esp.s) {
                            IconoBT(p.icono, tam: 28)
                                .foregroundStyle(p == plantilla ? piel.bt.onPrimary : piel.bt.gold)
                            Text(p.titulo)
                                .btRol(BtLetra.bodyStrong)
                                .foregroundStyle(p == plantilla ? piel.bt.onPrimary : piel.bt.text1)
                            Text(p.detalle)
                                .btRol(BtLetra.caption)
                                .foregroundStyle(p == plantilla ? piel.bt.onPrimary : piel.bt.text2)
                                .multilineTextAlignment(.leading)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(Esp.m)
                        .frame(maxWidth: .infinity, minHeight: 128, alignment: .topLeading)
                        .background(
                            p == plantilla ? AnyShapeStyle(piel.bt.primaryFill) : AnyShapeStyle(piel.bt.surface1),
                            in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                                .stroke(p == plantilla ? Color.clear : piel.bt.hairline, lineWidth: 1))
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(EstiloPresionado())
                    .accessibilityLabel("\(p.titulo). \(p.detalle)")
                    .accessibilityAddTraits(p == plantilla ? .isSelected : [])
                }
            }
            CampoBT(
                titulo: "Cuántos lugares", texto: $capacidad, marcador: "8000", teclado: .numberPad, corregir: false,
                error: capacidadError, ayuda: "Entre \(MotorMapa.numero(LimitesRecinto.minLugares)) y \(MotorMapa.numero(LimitesRecinto.maxLugares)). Lo puedes ajustar después.")
        }
    }

    private var capacidadNumero: Int? { Int(capacidad.filter(\.isNumber)) }

    private var capacidadError: String? {
        guard !capacidad.isEmpty, let n = capacidadNumero else { return nil }
        return LimitesRecinto.capacidadValida(n) ? nil : "Debe estar entre \(LimitesRecinto.minLugares) y \(MotorMapa.numero(LimitesRecinto.maxLugares))."
    }

    // MARK: Describir

    private var descripcionLimpia: String { descripcion.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var seccionDescribir: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            Text("Cuenta cómo es la sala: cuántos lugares, qué zonas tiene, dónde está el escenario.")
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
            ZStack(alignment: .bottomTrailing) {
                TextEditor(text: $descripcion)
                    .scrollContentBackground(.hidden)
                    .font(BtLetra.body.font)
                    .foregroundStyle(piel.bt.text1)
                    .padding(Esp.s)
                    .frame(minHeight: 160)
                    .background(piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    .overlay(alignment: .topLeading) {
                        if descripcion.isEmpty {
                            Text("Ejemplo: teatro de 800 lugares con platea, palcos laterales y balcón")
                                .btRol(BtLetra.body)
                                .foregroundStyle(piel.bt.text3)
                                .padding(.horizontal, Esp.m)
                                .padding(.vertical, Esp.m)
                                .allowsHitTesting(false)
                        }
                    }
                    .onChange(of: descripcion) { _, nuevo in
                        if nuevo.count > Self.maxDescripcion { descripcion = String(nuevo.prefix(Self.maxDescripcion)) }
                    }
                    .accessibilityLabel("Descripción de la sala")
                botonMicrofono
                    .padding(Esp.s)
            }
            estadoDictado
            Text("Algunas ideas")
                .btRol(BtLetra.overline)
                .foregroundStyle(piel.bt.text3)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: Esp.s) {
                    ForEach(Self.ejemplos, id: \.self) { (e: String) in
                        ChipBT(titulo: e) { descripcion = e }
                    }
                }
            }
        }
    }

    private static let ejemplos: [String] = [
        "Teatro de 800 lugares con platea y dos palcos",
        "Arena para 8,000 con pista al frente y gradas",
        "Foro de 2,500 con zona de pie y zona numerada",
        "Estadio de 30,000 con cancha y cuatro tribunas",
    ]

    private var botonMicrofono: some View {
        Button {
            if dictado.escuchando {
                dictado.parar()
            } else {
                dictado.olvidarAviso()
                let base = descripcion.trimmingCharacters(in: .whitespacesAndNewlines)
                Task {
                    await dictado.empezar { (texto: String) in
                        descripcion = base.isEmpty ? texto : base + " " + texto
                    }
                }
            }
        } label: {
            IconoBT("ph_microphone", tam: 24, relleno: dictado.escuchando)
                .foregroundStyle(dictado.escuchando ? piel.bt.onPrimary : piel.bt.goldText)
                .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                .background(dictado.escuchando ? piel.bt.danger : piel.bt.goldWash, in: Circle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(dictado.escuchando ? "Dejar de dictar" : "Dictar con la voz")
    }

    @ViewBuilder private var estadoDictado: some View {
        switch dictado.estado {
        case .escuchando:
            HStack(spacing: Esp.s) {
                Circle().fill(piel.bt.danger).frame(width: 8, height: 8)
                Text("Escuchando… toca el micrófono para terminar")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
            }
            .accessibilityElement(children: .combine)
        case .sinPermiso(let t), .noDisponible(let t):
            BannerAviso(texto: t, tipo: .aviso, tamano: 13)
        case .inactivo:
            EmptyView()
        }
    }

    // MARK: Plano

    private var seccionPlano: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            if let plano {
                VStack(alignment: .leading, spacing: Esp.s) {
                    Image(uiImage: plano.vista)
                        .resizable()
                        .scaledToFit()
                        .frame(maxWidth: .infinity, maxHeight: 240)
                        .background(piel.bt.surface2)
                        .clipShape(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                        .accessibilityLabel("Vista del plano elegido")
                    HStack {
                        Text("\(plano.nombre) · \(plano.megas) MB")
                            .btRol(BtLetra.caption)
                            .foregroundStyle(piel.bt.text2)
                            .lineLimit(1)
                        Spacer(minLength: 0)
                        Button("Cambiar") { self.plano = nil }
                            .font(BtLetra.bodyStrong.font)
                            .foregroundStyle(piel.bt.goldText)
                            .frame(minHeight: BtTamano.tactilMinimo)
                    }
                }
            } else {
                Text("Una foto derecha y con buena luz funciona mejor. Si el plano es largo, toma solo la parte con los asientos.")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
                if preparando {
                    HStack(spacing: Esp.s) {
                        ProgressView().tint(piel.bt.gold)
                        Text("Preparando el plano…").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                    }
                    .frame(minHeight: BtTamano.boton)
                } else {
                    if EscanerPlanoView.disponible {
                        opcionPlano(icono: "ph_scan", titulo: "Escanear con la cámara", detalle: "Encuadra y endereza la hoja sola") { camara = true }
                    }
                    PhotosPicker(selection: $foto, matching: .images) {
                        filaOpcionPlano(icono: nil, sistema: "photo", titulo: "Elegir de Fotos", detalle: "Una foto que ya tienes")
                    }
                    .buttonStyle(EstiloPresionado())
                    opcionPlano(icono: "ph_file_text", titulo: "Elegir un archivo", detalle: "PDF o imagen desde Archivos") { elegirArchivo = true }
                }
                if let errorPlano { BannerAviso(texto: errorPlano, tipo: .error, tamano: 13) }
            }
            if plano != nil {
                CampoBT(
                    titulo: "Cuántos lugares tiene (obligatorio)", texto: $capacidadPlano, marcador: "1200", teclado: .numberPad,
                    corregir: false, error: capacidadPlanoError,
                    ayuda: "La IA reparte este total entre las zonas que lea. Entre \(MotorMapa.numero(LimitesRecinto.minLugares)) y \(MotorMapa.numero(LimitesRecinto.maxLugares)).")
                CampoBT(
                    titulo: "Notas para la IA (opcional)", texto: $notas, marcador: "Las gradas del fondo son de pie",
                    ayuda: "Lo que el plano no dice con claridad.")
                BannerAviso(
                    texto: "La IA arma una propuesta que verás en el mapa antes de aplicarla. Tarda de 15 a 40 segundos.", tipo: .info, tamano: 13)
            }
        }
    }

    private func opcionPlano(icono: String, titulo: String, detalle: String, accion: @escaping () -> Void) -> some View {
        Button(action: accion) { filaOpcionPlano(icono: icono, sistema: nil, titulo: titulo, detalle: detalle) }
            .buttonStyle(EstiloPresionado())
    }

    private func filaOpcionPlano(icono: String?, sistema: String?, titulo: String, detalle: String) -> some View {
        HStack(spacing: Esp.m) {
            Group {
                if let icono { IconoBT(icono, tam: 26) } else if let sistema { Image(systemName: sistema).font(.system(size: 22, weight: .regular)) }
            }
            .foregroundStyle(piel.bt.gold)
            .frame(width: 48, height: 48)
            .background(piel.bt.goldWash, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                Text(detalle).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
            Spacer(minLength: 0)
            IconoBT("ph_caret_right", tam: 16).foregroundStyle(piel.bt.text3)
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
        .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
        .contentShape(Rectangle())
    }

    private var capacidadPlanoNumero: Int? { Int(capacidadPlano.filter(\.isNumber)) }

    private var capacidadPlanoError: String? {
        guard !capacidadPlano.isEmpty, let n = capacidadPlanoNumero else { return nil }
        return LimitesRecinto.capacidadValida(n) ? nil : "Debe estar entre \(LimitesRecinto.minLugares) y \(MotorMapa.numero(LimitesRecinto.maxLugares))."
    }

    private func preparar(_ trabajo: @escaping () async throws -> PlanoListo) {
        preparando = true
        errorPlano = nil
        Task {
            do {
                plano = try await trabajo()
            } catch {
                errorPlano = (error as? LocalizedError)?.errorDescription ?? ErrorPlano.noSePudoLeer.errorDescription
            }
            preparando = false
        }
    }

    // MARK: Botón de abajo

    private var tituloBoton: String {
        switch metodo {
        case .plantilla: return "Crear mapa de \(plantilla.titulo.lowercased())"
        case .describir: return "Crear con IA"
        case .plano: return plano == nil ? "Elige un plano" : "Leer el plano con IA"
        }
    }

    private var iconoBoton: String {
        metodo == .plantilla ? "ph_map_trifold" : "ph_sparkle"
    }

    private var puedeCrear: Bool {
        if preparando { return false }
        switch metodo {
        case .plantilla:
            guard let n = capacidadNumero else { return false }
            return LimitesRecinto.capacidadValida(n)
        case .describir:
            return descripcionLimpia.count >= 10
        case .plano:
            guard plano != nil, let n = capacidadPlanoNumero else { return false }
            return LimitesRecinto.capacidadValida(n)
        }
    }

    private func pedir() {
        dictado.parar()
        if modelo.tieneMapa && metodo != .plano { confirmar = true } else { crear() }
    }

    private func crear() {
        switch metodo {
        case .plantilla:
            guard let n = capacidadNumero else { return }
            let elegida = plantilla
            cerrar()
            Task { await modelo.crearConPlantilla(elegida, capacidad: n) }
        case .describir:
            let texto = descripcionLimpia
            cerrar()
            Task { await modelo.crearDescribiendo(texto) }
        case .plano:
            guard let p = plano, let n = capacidadPlanoNumero else { return }
            let nota = String(notas.trimmingCharacters(in: .whitespacesAndNewlines).prefix(500))
            cerrar()
            modelo.leerPlano(p, capacidad: n, notas: nota)
        }
    }
}
