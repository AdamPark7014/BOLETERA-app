import PhotosUI
import SwiftUI
import UIKit

// Administración v4 · Crear evento (iPhone): elegir cómo armarlo, crear con IA (escribir, dictar o subir el cartel), la revisión del
// borrador, el paso a paso y «Evento creado». Es solo la capa visual: el modelo (`AdminEvCrearModelo`), sus reglas y la red son las de
// siempre, y el alta deja el evento en BORRADOR. Con 700 pt de ancho o más (iPad, teléfono acostado) la revisión va a dos columnas.

// MARK: Lo que se dice al pie

/// Arriba del botón fijo: por qué no se pudo crear, cuántas cosas faltan y que el alta está en curso.
@MainActor
struct V4AdminAvisosDelPie: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let cantidadDeFaltas: Int
    let paraCrear: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        if let error = modelo.errorCrear {
            V4AdminAvisoCaja(lineas: [error], tono: .malo)
        }
        if cantidadDeFaltas > 0 {
            Text(AdminEvCrearReglas.avisoAlPie(cantidadDeFaltas, paraCrear: paraCrear))
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.bad)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        if modelo.creando {
            Text("Creando el evento…")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Elegir el camino

@MainActor
struct V4AdminCrearElegir: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let alAtras: () -> Void

    private let descripcion: String =
        "Escribe o dicta el evento en una frase, o sube el cartel. La IA arma el borrador y tú solo lo revisas."

    var body: some View {
        V4AdminCrearMarco(
            titulo: "Crear evento", subtitulo: "¿Cómo lo quieres armar?", senalDeSubir: modelo.subirPantalla, hayPie: false,
            alAtras: alAtras
        ) { (ancho: Bool) in
            let disposicion: AnyLayout = ancho
                ? AnyLayout(HStackLayout(alignment: .top, spacing: V4Espacio.s4))
                : AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s4))
            disposicion {
                tarjetaIA
                tarjetaPasos
            }
            Text("Siempre se crea como borrador: nadie lo ve hasta que lo publiques.")
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx3)
                .fixedSize(horizontal: false, vertical: true)
        } pie: {
            EmptyView()
        }
    }

    private func entrar(_ atajo: AdminEvAtajoIA?) {
        modelo.atajoIA = atajo
        modelo.elegirIA()
    }

    /// La tarjeta oscura: toda la parte de arriba es «Con IA»; abajo, tres atajos que entran ya escribiendo, dictando o con el cartel.
    private var tarjetaIA: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        return VStack(alignment: .leading, spacing: V4Espacio.s6) {
            Button {
                Haptica.toque(.light)
                entrar(nil)
            } label: {
                VStack(alignment: .leading, spacing: V4Espacio.s5) {
                    HStack(alignment: .top) {
                        V4Glifo("sparkle", .relleno, tam: 34)
                            .foregroundStyle(V4Oro.c300)
                            .frame(width: 68, height: 68)
                            .background(
                                RoundedRectangle(cornerRadius: 20, style: .continuous).fill(Color.white.opacity(0.05)))
                            .overlay(
                                RoundedRectangle(cornerRadius: 20, style: .continuous)
                                    .strokeBorder(V4Oro.c600.opacity(0.7), lineWidth: 1))
                        Spacer(minLength: V4Espacio.s2)
                        Text("Lo más rápido")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(V4Negro.marca)
                            .lineLimit(1)
                            .padding(.horizontal, V4Espacio.s4)
                            .frame(minHeight: 40)
                            .background(Capsule(style: .continuous).fill(V4Oro.c200))
                    }
                    VStack(alignment: .leading, spacing: V4Espacio.s3) {
                        Text("Con IA")
                            .v4(.display)
                            .foregroundStyle(Color.white)
                        Text(descripcion)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(Color.white.opacity(0.74))
                            .fixedSize(horizontal: false, vertical: true)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            .accessibilityLabel("Con IA")
            .accessibilityHint(descripcion)
            HStack(spacing: V4Espacio.s3) {
                atajo("Escribir", "pencil-simple", .escribir)
                atajo("Dictar", "microphone", .dictar)
                atajo("Cartel", "cloud-arrow-up", .cartel)
            }
        }
        .padding(V4Espacio.s6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack {
                V4Negro.boleto
                RadialGradient(
                    colors: [V4Oro.c700.opacity(0.55), Color.clear], center: .topTrailing, startRadius: 0, endRadius: 320)
            }
        }
        .clipShape(forma)
        .overlay(forma.strokeBorder(V4Oro.c600.opacity(0.5), lineWidth: 1))
        .v4Sombra(2, radio: V4Radio.xl, c)
    }

    private func atajo(_ titulo: String, _ glifo: String, _ cual: AdminEvAtajoIA) -> some View {
        Button {
            Haptica.toque(.light)
            entrar(cual)
        } label: {
            VStack(spacing: V4Espacio.s2) {
                V4Glifo(glifo, .regular, tam: 28)
                    .foregroundStyle(V4Oro.c200)
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(V4Oro.c100)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(maxWidth: .infinity)
            .frame(minHeight: 92)
            .background(
                RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(Color.white.opacity(0.07)))
            .overlay(
                RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
                    .strokeBorder(Color.white.opacity(0.16), lineWidth: 1))
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel(titulo)
    }

    private var tarjetaPasos: some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            modelo.elegirAMano()
        } label: {
            V4Tarjeta(relleno: V4Espacio.s6, radio: V4Radio.xl) {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    HStack(alignment: .top) {
                        V4Glifo("list-bullets", .regular, tam: 28)
                            .foregroundStyle(c.tx)
                            .frame(width: 60, height: 60)
                            .background(RoundedRectangle(cornerRadius: 18, style: .continuous).fill(c.bg2))
                        Spacer(minLength: V4Espacio.s2)
                        V4Glifo("caret-right", .regular, tam: 22)
                            .foregroundStyle(c.tx2)
                            .padding(.top, V4Espacio.s3)
                    }
                    VStack(alignment: .leading, spacing: V4Espacio.s2) {
                        Text("Paso a paso")
                            .v4(.display)
                            .foregroundStyle(c.tx)
                            .minimumScaleFactor(0.8)
                            .lineLimit(1)
                        Text("Cuatro pasos cortos.")
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                    }
                    HStack(alignment: .top, spacing: V4Espacio.s3) {
                        ForEach(AdminEvCrearReglas.pasos, id: \.self) { (nombre: String) in
                            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                                Capsule(style: .continuous).fill(V4Oro.c200).frame(height: 4)
                                Text(nombre)
                                    .font(V4Rol.etiqueta.font)
                                    .foregroundStyle(c.tx2)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityLabel("Paso a paso")
        .accessibilityHint("Cuatro pasos cortos: datos, fecha y recinto, zonas y precios, y listo.")
    }
}

// MARK: Crear con IA

@MainActor
struct V4AdminCrearIA: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let alAtras: () -> Void
    @State private var dictado: DictadoVoz = DictadoVoz()
    @State private var baseDelDictado: String = ""
    @State private var mostrarSelector = false
    @State private var problema: String? = nil
    @State private var leyendo = false
    @FocusState private var enfocado: Bool

    private var avisoDelDictado: String? {
        switch dictado.estado {
        case .sinPermiso(let mensaje): return mensaje
        case .noDisponible(let mensaje): return mensaje
        case .inactivo: return nil
        case .escuchando: return nil
        }
    }

    private var hojaDeDictadoAbierta: Binding<Bool> {
        Binding<Bool>(
            get: { dictado.escuchando },
            set: { (abierta: Bool) in
                if !abierta { dictado.parar() }
            })
    }

    /// Dictar suma lo que se diga a lo que ya estaba escrito.
    private func empezarDictado() {
        if dictado.escuchando { return }
        dictado.olvidarAviso()
        baseDelDictado = modelo.textoIa
        let base: String = baseDelDictado
        let destino: AdminEvCrearModelo = modelo
        Task {
            await dictado.empezar { (dicho: String) in
                destino.textoIa = AdminEvCrearReglas.unirDictado(base: base, dicho: dicho)
            }
        }
    }

    /// «Cancelar»: para y deja la frase como estaba antes de dictar.
    private func cancelarDictado() {
        dictado.parar()
        modelo.textoIa = baseDelDictado
    }

    private func pedir() {
        dictado.parar()
        enfocado = false
        modelo.pedirBorrador(api: api)
    }

    /// El atajo de la primera pantalla se atiende una vez: escribir enfoca la frase, dictar empieza a escuchar, cartel abre la fototeca.
    private func atenderAtajo() async {
        guard let atajo = modelo.atajoIA else { return }
        modelo.atajoIA = nil
        try? await Task.sleep(nanoseconds: 350_000_000)
        switch atajo {
        case .escribir: enfocado = true
        case .dictar: empezarDictado()
        case .cartel: mostrarSelector = true
        }
    }

    var body: some View {
        V4AdminCrearMarco(
            titulo: "Crear con IA", subtitulo: "Cuéntame el evento", senalDeSubir: modelo.subirPantalla, alAtras: alAtras
        ) { (_: Bool) in
            if modelo.pensando {
                armando
            } else {
                formulario
            }
        } pie: {
            V4AdminBotonConGlifo(
                titulo: modelo.pensando ? "Armando…" : "Armar borrador", glifo: "sparkle", peso: .relleno,
                cargando: modelo.pensando
            ) { pedir() }
        }
        .modifier(V4AdminSelectorDeCartel(modelo: modelo, presentado: $mostrarSelector, problema: $problema, leyendo: $leyendo))
        .sheet(isPresented: hojaDeDictadoAbierta) { hojaDeDictado }
        .onDisappear { dictado.parar() }
        .task { await atenderAtajo() }
    }

    // MARK: Formulario

    @ViewBuilder private var formulario: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if let error = modelo.errorIa {
                V4AdminAvisoCaja(lineas: [error], tono: .malo)
                V4AdminBotonTexto(titulo: "Mejor paso a paso", glifo: "list-bullets") { modelo.elegirAMano() }
            }
            if let aviso = modelo.avisoLocal {
                V4AdminAvisoCaja(lineas: [aviso], tono: .aviso)
            }
            tarjetaDeLaFrase
            Text("Di el artista o el nombre, el día, el recinto y los precios. Lo que no digas lo pregunto después.")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, V4Espacio.s2)
            if modelo.textoIa.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                V4AdminBotonTexto(titulo: "Probar con un ejemplo", glifo: "sparkle") {
                    modelo.textoIa = AdminEvCrearReglas.ejemploParaIA
                }
            }
            HStack(spacing: V4Espacio.s3) {
                V4AdminBotonConGlifo(titulo: "Dictar", glifo: "microphone", estilo: .secundario) { empezarDictado() }
                V4AdminBotonConGlifo(
                    titulo: modelo.cartelVista == nil ? "Subir cartel" : "Cambiar cartel", glifo: "cloud-arrow-up",
                    estilo: .secundario, cargando: leyendo
                ) { mostrarSelector = true }
            }
            if let aviso = avisoDelDictado {
                V4AdminAvisoCaja(lineas: [aviso], tono: .aviso)
            }
            if let problema {
                Text(problema)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let vista = modelo.cartelVista {
                tarjetaDelCartel(vista)
            }
        }
    }

    private var tarjetaDeLaFrase: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        return VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text("Tu frase")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
            TextField("", text: modelo.enlaceDelTexto, axis: .vertical)
                .lineLimit(5...12)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx)
                .tint(V4Oro.c600)
                .focused($enfocado)
                .accessibilityLabel("Tu frase")
                .onChange(of: modelo.textoIa) { (_: String, nuevo: String) in
                    if nuevo.count > AdminEvCrearReglas.maximoDeLetrasIA {
                        modelo.textoIa = String(nuevo.prefix(AdminEvCrearReglas.maximoDeLetrasIA))
                    }
                }
        }
        .padding(V4Espacio.s5)
        .frame(maxWidth: .infinity, minHeight: 168, alignment: .topLeading)
        .background(c.card, in: forma)
        .background {
            if enfocado {
                RoundedRectangle(cornerRadius: V4Radio.lg + 4, style: .continuous)
                    .fill(V4Oro.c300.opacity(0.28))
                    .padding(-4)
            }
        }
        .overlay(forma.strokeBorder(enfocado ? V4Oro.c500 : c.line, lineWidth: enfocado ? 2 : 1))
        .contentShape(forma)
        .onTapGesture { enfocado = true }
    }

    private func tarjetaDelCartel(_ vista: UIImage) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta(relleno: V4Espacio.s4) {
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                Image(uiImage: vista)
                    .resizable()
                    .scaledToFill()
                    .frame(width: 84, height: 112)
                    .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                    .v4Sombra(2, radio: 14, c)
                    .accessibilityLabel("Vista del cartel elegido")
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    HStack(spacing: V4Espacio.s2) {
                        V4Glifo("check-circle", .relleno, tam: 24)
                            .foregroundStyle(c.ok)
                        Text("Cartel listo")
                            .v4(.seccion)
                            .foregroundStyle(c.tx)
                    }
                    Text("La IA lo lee y queda como el arte del evento.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                    V4AdminBotonTexto(titulo: "Quitar") {
                        modelo.cartel = nil
                        modelo.cartelVista = nil
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    // MARK: Armando el borrador

    private var armando: some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: V4Espacio.s4) {
            V4Tarjeta(relleno: V4Espacio.s6) {
                VStack(spacing: V4Espacio.s4) {
                    V4AdminRuedaDeEspera()
                    VStack(spacing: V4Espacio.s1) {
                        Text("Armando tu borrador…")
                            .v4(.seccion)
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.center)
                        Text("Tarda unos 15 segundos.")
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                    }
                    tiempoTranscurrido
                    V4AdminBotonTexto(titulo: "Cancelar") { modelo.cancelarIa() }
                }
                .frame(maxWidth: .infinity)
            }
            .accessibilityElement(children: .contain)
            V4AdminEsqueleto()
        }
    }

    @ViewBuilder private var tiempoTranscurrido: some View {
        if let inicio = modelo.inicioPensando {
            TimelineView(.periodic(from: inicio, by: 1)) { contexto in
                let segundos: Int = max(0, Int(contexto.date.timeIntervalSince(inicio)))
                let texto: String = segundos >= 30
                    ? "Va \(segundos) s. Está tardando más de lo normal: puedes esperar o cancelar y armarlo paso a paso."
                    : "Van \(segundos) s"
                Text(texto)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(piel.v4.tx3)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    // MARK: Hoja de dictado

    private var hojaDeDictado: some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: V4Espacio.s5) {
            Button {
                Haptica.toque(.light)
                dictado.parar()
            } label: {
                ZStack {
                    Circle().strokeBorder(V4Oro.c200.opacity(0.28), lineWidth: 1).frame(width: 216, height: 216)
                    Circle().strokeBorder(V4Oro.c200.opacity(0.5), lineWidth: 1).frame(width: 174, height: 174)
                    Circle().strokeBorder(V4Oro.c300.opacity(0.7), lineWidth: 1).frame(width: 136, height: 136)
                    Circle()
                        .fill(LinearGradient(colors: [V4Oro.c100, V4Oro.c400], startPoint: .topLeading, endPoint: .bottomTrailing))
                        .frame(width: 92, height: 92)
                        .shadow(color: V4Oro.c500.opacity(0.4), radius: 16, y: 8)
                    V4Glifo("microphone", .relleno, tam: 38)
                        .foregroundStyle(V4Negro.marca)
                }
                .frame(height: 220)
                .contentShape(Circle())
            }
            .buttonStyle(V4EstiloPulsado())
            .accessibilityLabel("Terminar de dictar")
            Text("Cuéntame el evento")
                .v4(.titulo)
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.8)
            V4AdminOnda()
            V4AdminBotonTexto(titulo: "Cancelar") { cancelarDictado() }
        }
        .padding(.top, V4Espacio.s8)
        .padding(.horizontal, V4Espacio.margen)
        .padding(.bottom, V4Espacio.s4)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(c.card.ignoresSafeArea())
        .presentationDetents([.height(540)])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(V4Radio.xxl)
    }
}

/// El anillo que gira mientras la IA arma el borrador (quieto con «Reducir movimiento»).
struct V4AdminRuedaDeEspera: View {
    @Environment(\.accessibilityReduceMotion) private var reducirMovimiento
    @State private var girando = false

    var body: some View {
        ZStack {
            Circle().strokeBorder(V4Oro.c200.opacity(0.6), lineWidth: 6)
            Circle()
                .trim(from: 0, to: 0.28)
                .stroke(V4Oro.c500, style: StrokeStyle(lineWidth: 6, lineCap: .round))
                .rotationEffect(.degrees(girando ? 360 : 0))
            V4Glifo("sparkle", .relleno, tam: 26)
                .foregroundStyle(V4Oro.c500)
        }
        .frame(width: 72, height: 72)
        .onAppear {
            if !reducirMovimiento {
                withAnimation(.linear(duration: 1.1).repeatForever(autoreverses: false)) { girando = true }
            }
        }
        .accessibilityHidden(true)
    }
}

/// La tarjeta gris que ocupa el lugar del borrador mientras llega.
struct V4AdminEsqueleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var reducirMovimiento
    @State private var tenue = false

    var body: some View {
        V4Tarjeta(relleno: V4Espacio.s5) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                barra(0.42, 22)
                barra(1, 52)
                barra(1, 52)
                barra(0.7, 52)
            }
        }
        .opacity(tenue ? 0.55 : 1)
        .onAppear {
            if !reducirMovimiento {
                withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { tenue = true }
            }
        }
        .accessibilityHidden(true)
    }

    private func barra(_ fraccion: CGFloat, _ alto: CGFloat) -> some View {
        GeometryReader { (geo: GeometryProxy) in
            RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous)
                .fill(piel.v4.bg2)
                .frame(width: geo.size.width * fraccion, height: alto)
        }
        .frame(height: alto)
    }
}

/// La onda de la hoja de dictado: barras champaña que respiran (quietas con «Reducir movimiento»).
struct V4AdminOnda: View {
    @Environment(\.accessibilityReduceMotion) private var reducirMovimiento

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 20.0, paused: reducirMovimiento)) { contexto in
            let t: Double = contexto.date.timeIntervalSinceReferenceDate
            HStack(alignment: .center, spacing: 5) {
                ForEach(0..<23, id: \.self) { (i: Int) in
                    let fase: Double = Double(i) * 0.55
                    let vivo: Double = reducirMovimiento ? 0.5 : (sin(t * 5 + fase) * 0.5 + 0.5)
                    let envolvente: Double = max(0.15, 1 - abs(Double(i) - 11) / 14)
                    Capsule()
                        .fill(V4Oro.c400)
                        .frame(width: 5, height: 10 + 54 * vivo * envolvente)
                }
            }
            .frame(height: 70)
        }
        .accessibilityHidden(true)
    }
}

// MARK: Revisar el borrador de la IA

@MainActor
struct V4AdminCrearRevision: View {
    @Environment(\.api) private var api
    let modelo: AdminEvCrearModelo
    let alVerRecintos: (() -> Void)?
    let alAtras: () -> Void

    var body: some View {
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let visibles: [AdminEvFalta] = modelo.mostrarFaltas ? faltas : []
        let subtitulo: String? = b.origen == "ia" ? "Lo armó la IA: corrige lo que haga falta." : nil
        V4AdminCrearMarco(
            titulo: "Revisa el borrador", subtitulo: subtitulo, senalDeSubir: modelo.subirPantalla,
            destino: modelo.destinoDeFalta, senalDeDestino: modelo.senalDeDestino,
            bloqueado: modelo.creando, nota: AdminEvCrearReglas.notaDelArte(conCartel: modelo.cartel != nil), alAtras: alAtras
        ) { (ancho: Bool) in
            if ancho {
                HStack(alignment: .top, spacing: V4Espacio.s4) {
                    VStack(spacing: V4Espacio.s4) {
                        V4AdminBorradorArte(modelo: modelo)
                        V4AdminBorradorDatos(modelo: modelo).id("datos")
                    }
                    .frame(maxWidth: .infinity)
                    VStack(spacing: V4Espacio.s4) {
                        avisos(visibles, b)
                        V4AdminBorradorFecha(modelo: modelo, ancho: true, alVerRecintos: alVerRecintos).id("fecha")
                        V4AdminBorradorZonas(modelo: modelo).id("zonas")
                        V4AdminBorradorExtras(modelo: modelo).id("extras")
                    }
                    .frame(maxWidth: .infinity)
                }
            } else {
                avisos(visibles, b)
                V4AdminBorradorArte(modelo: modelo)
                V4AdminBorradorDatos(modelo: modelo).id("datos")
                V4AdminBorradorFecha(modelo: modelo, alVerRecintos: alVerRecintos).id("fecha")
                V4AdminBorradorZonas(modelo: modelo).id("zonas")
                V4AdminBorradorExtras(modelo: modelo).id("extras")
            }
        } pie: {
            V4AdminAvisosDelPie(modelo: modelo, cantidadDeFaltas: visibles.count, paraCrear: true)
            V4AdminBotonConGlifo(titulo: "Crear evento", glifo: "check", peso: .negrita, cargando: modelo.creando) {
                modelo.crearDesdeLaRevision(api: api)
            }
        }
    }

    @ViewBuilder private func avisos(_ visibles: [AdminEvFalta], _ b: AdminEvBorrador) -> some View {
        if !visibles.isEmpty {
            V4AdminAvisoCaja(
                lineas: visibles.map { (f: AdminEvFalta) -> String in f.mensaje }, tono: .malo,
                titulo: AdminEvCrearReglas.titularDeFaltas(visibles.count))
        }
        if !b.avisos.isEmpty {
            V4AdminAvisoCaja(lineas: b.avisos, tono: .aviso)
        }
    }
}

// MARK: Paso a paso

@MainActor
struct V4AdminCrearAMano: View {
    @Environment(\.api) private var api
    let modelo: AdminEvCrearModelo
    let alVerRecintos: (() -> Void)?
    let alAtras: () -> Void

    var body: some View {
        let total: Int = AdminEvCrearReglas.pasos.count
        let paso: Int = min(max(modelo.paso, 0), total - 1)
        let ultimo: Bool = paso >= total - 1
        let deEstePaso: [AdminEvFalta] = AdminEvCrearReglas.faltasDelPaso(modelo.faltas, paso: modelo.paso)
        let visibles: [AdminEvFalta] = modelo.mostrarFaltas ? deEstePaso : []
        V4AdminCrearMarco(
            titulo: AdminEvCrearReglas.pasos[paso], subtitulo: "Paso \(paso + 1) de \(total)",
            senalDeSubir: modelo.subirPantalla, bloqueado: modelo.creando,
            nota: ultimo ? AdminEvCrearReglas.notaDelArte(conCartel: modelo.cartel != nil) : nil, alAtras: alAtras
        ) { (ancho: Bool) in
            V4AdminRayasDePasos(actual: paso, total: total)
            if !visibles.isEmpty {
                V4AdminAvisoCaja(
                    lineas: visibles.map { (f: AdminEvFalta) -> String in f.mensaje }, tono: .malo,
                    titulo: AdminEvCrearReglas.titularDeFaltas(visibles.count))
            }
            contenidoDelPaso(paso, ancho)
        } pie: {
            V4AdminAvisosDelPie(modelo: modelo, cantidadDeFaltas: visibles.count, paraCrear: ultimo)
            V4AdminBotonConGlifo(
                titulo: ultimo ? "Crear evento" : "Siguiente", glifo: ultimo ? "check" : nil, peso: .negrita,
                cargando: modelo.creando
            ) { modelo.avanzarAMano(api: api) }
        }
    }

    @ViewBuilder private func contenidoDelPaso(_ paso: Int, _ ancho: Bool) -> some View {
        switch paso {
        case 0:
            V4AdminBorradorDatos(modelo: modelo)
        case 1:
            V4AdminBorradorFecha(modelo: modelo, ancho: ancho, alVerRecintos: alVerRecintos)
        case 2:
            V4AdminBorradorZonas(modelo: modelo)
        default:
            V4AdminBorradorResumen(modelo: modelo)
            V4AdminBorradorExtras(modelo: modelo)
        }
    }
}

// MARK: Evento creado

@MainActor
struct V4AdminCrearListo: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let alAbrir: (String) -> Void
    let alCerrar: () -> Void
    @State private var armandoArte = false

    private var fechaDelEvento: String {
        if let e = modelo.eventoCreado {
            let texto: String = AdminEvFecha.etiqueta(e.inicioLocal)
            if !texto.isEmpty { return texto }
        }
        return AdminEvFecha.etiqueta(modelo.borrador.inicio)
    }

    private var recintoDelEvento: String {
        if let e = modelo.eventoCreado, !e.recintoNombre.isEmpty { return e.recintoNombre }
        if let r = modelo.recintoElegido { return r.nombre }
        return modelo.borrador.recintoTexto
    }

    /// El evento ya trae imagen, o se subió un cartel, o ya se armó el arte.
    private var conArte: Bool {
        if modelo.cartel != nil || modelo.resultadoArte?.bien == true { return true }
        let imagen: String = modelo.eventoCreado?.imagen ?? ""
        return !imagen.isEmpty
    }

    var body: some View {
        let hecho: AdminEvCreado? = modelo.creado
        V4AdminCrearMarco(
            titulo: "Evento creado", subtitulo: "Quedó como borrador", glifoAtras: "x", etiquetaAtras: "Cerrar",
            senalDeSubir: modelo.subirPantalla, alAtras: alCerrar
        ) { (ancho: Bool) in
            if let hecho {
                contenido(hecho, ancho)
            }
        } pie: {
            if let hecho, !hecho.id.isEmpty {
                botones(id: hecho.id)
            } else {
                V4AdminBotonConGlifo(titulo: "Cerrar", estilo: .secundario) { alCerrar() }
            }
        }
        .task { await modelo.cargarCreado(api: api) }
        .sheet(isPresented: $armandoArte) { hojaDelArte }
    }

    @ViewBuilder private func contenido(_ hecho: AdminEvCreado, _ ancho: Bool) -> some View {
        let c: V4Colores = piel.v4
        let disposicion: AnyLayout = ancho
            ? AnyLayout(HStackLayout(alignment: .top, spacing: V4Espacio.s4))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s4))
        disposicion {
            tarjetaDelEvento(hecho, c)
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                lista(c)
                avisosDelAlta(hecho)
                Text("Falta publicarlo para que la gente lo vea y compre. Antes reviso que no falte nada.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, V4Espacio.s2)
            }
        }
    }

    private func tarjetaDelEvento(_ hecho: AdminEvCreado, _ c: V4Colores) -> some View {
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                poster(hecho, c)
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    V4AdminChipConPunto(texto: "Borrador")
                    Text(modelo.tituloCreado)
                        .font(Font.custom(V4Fuente.anchoBold, size: 24, relativeTo: .title2))
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .minimumScaleFactor(0.8)
                        .accessibilityAddTraits(.isHeader)
                    if !fechaDelEvento.isEmpty {
                        Text(fechaDelEvento)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if !recintoDelEvento.isEmpty {
                        Text(recintoDelEvento)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    @ViewBuilder private func poster(_ hecho: AdminEvCreado, _ c: V4Colores) -> some View {
        let imagen: String = modelo.eventoCreado?.imagen ?? ""
        if imagen.isEmpty, let vista = modelo.cartelVista {
            Image(uiImage: vista)
                .resizable()
                .scaledToFill()
                .frame(width: 104, height: 139)
                .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                .v4Sombra(2, radio: 16, c)
                .accessibilityHidden(true)
        } else {
            V4AdminCartel(arte: nil, imagen: imagen.isEmpty ? nil : imagen, ancho: 104, radio: 16, conFecha: false)
                .v4Sombra(2, radio: 16, c)
        }
    }

    /// Qué quedó listo y qué falta, con datos del evento ya creado.
    private func lista(_ c: V4Colores) -> some View {
        let recinto: AdminEvRecinto? = modelo.recintoElegido
        let zonas: Int = modelo.eventoCreado?.zonas.count ?? modelo.borrador.zonas.count
        let cupo: Int = modelo.eventoCreado.map { (e: AdminEvEditable) -> Int in e.aforo } ?? modelo.borrador.cupoTotal
        let textoZonas: String = (zonas == 1 ? "1 zona" : "\(zonas) zonas") + (cupo > 0 ? " · " + Formato.entero(cupo) : "")
        let mapa: (texto: String, ok: Bool) = estadoDelMapa(recinto)
        return V4Tarjeta(relleno: V4Espacio.s2, radio: V4Radio.xl) {
            VStack(spacing: 0) {
                fila("Arte del evento", conArte ? "Listo" : "Falta", conArte, c)
                separador(c)
                fila("Mapa del recinto", mapa.texto, mapa.ok, c)
                separador(c)
                fila("Zonas y precios", textoZonas, zonas > 0, c)
            }
        }
    }

    private func estadoDelMapa(_ r: AdminEvRecinto?) -> (texto: String, ok: Bool) {
        guard let r else { return ("Sin recinto", false) }
        if !r.tieneMapa { return ("Sin mapa", false) }
        if r.estadoDelMapa == "PUBLISHED" { return ("Publicado", true) }
        return ("En borrador", false)
    }

    private func separador(_ c: V4Colores) -> some View {
        Rectangle().fill(c.line).frame(height: 1).padding(.leading, 56)
    }

    private func fila(_ titulo: String, _ valor: String, _ bien: Bool, _ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s3) {
            V4Glifo(bien ? "check-circle" : "warning", .relleno, tam: 26)
                .foregroundStyle(bien ? c.ok : c.warn)
                .frame(width: 28)
                .accessibilityHidden(true)
            Text(titulo)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
            Text(valor)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(bien ? c.tx2 : c.warn)
                .multilineTextAlignment(.trailing)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s4)
        .frame(minHeight: 64)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private func avisosDelAlta(_ hecho: AdminEvCreado) -> some View {
        if let funciones = AdminEvCrearReglas.textoDeLasFunciones(hecho.funciones) {
            V4AdminAvisoCaja(lineas: [funciones], tono: .ok)
        }
        if !hecho.avisos.isEmpty {
            V4AdminAvisoCaja(lineas: hecho.avisos, tono: .aviso)
        }
        if let r = modelo.resultadoArte {
            if r.bien && r.avisos.isEmpty {
                V4AdminAvisoCaja(lineas: ["Listo: el arte quedó armado."], tono: .ok)
            } else {
                V4AdminAvisoCaja(lineas: AdminEvCrearReglas.avisosDelArte(r), tono: .aviso)
            }
        }
    }

    @ViewBuilder private func botones(id: String) -> some View {
        V4AdminBotonConGlifo(titulo: "Publicar", glifo: "broadcast", peso: .relleno) { alAbrir(id) }
        AdminEvCrearDosBotones {
            V4AdminBotonConGlifo(titulo: "Arte", glifo: "sparkle", estilo: .secundario) { armandoArte = true }
        } segundo: {
            V4AdminBotonConGlifo(titulo: "Editar", glifo: "gear", estilo: .secundario) { alAbrir(id) }
        }
        HStack(spacing: V4Espacio.s4) {
            V4AdminBotonTexto(titulo: "Ir a Eventos") { alCerrar() }
                .frame(maxWidth: .infinity)
            V4AdminBotonTexto(titulo: "Crear otro") { modelo.empezarDeNuevo() }
                .frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder private var hojaDelArte: some View {
        if let hecho = modelo.creado {
            AdminEvArteHoja(
                eventoId: hecho.id, titulo: modelo.tituloCreado, servicio: modelo.servicio(api),
                alTerminar: { (resultado: AdminEvResultadoPoster) in
                    // La hoja se queda abierta con su «Listo»: aquí solo se guarda lo que contestó y se vuelve a leer el evento.
                    modelo.resultadoArte = resultado
                    Task { await modelo.cargarCreado(api: api) }
                })
        }
    }
}

// MARK: Sin permiso

struct V4AdminCrearSinPermiso: View {
    @Environment(\.piel) private var piel
    let alAtras: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        V4AdminCrearMarco(titulo: "Crear evento", senalDeSubir: 0, hayPie: false, alAtras: alAtras) { (_: Bool) in
            V4Tarjeta(relleno: V4Espacio.s6, radio: V4Radio.xl) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    V4Glifo("lock", .relleno, tam: 32)
                        .foregroundStyle(c.tx2)
                    Text("Sin acceso")
                        .v4(.seccion)
                        .foregroundStyle(c.tx)
                    Text("Crear eventos lo hace quien administra la cuenta. Pídele que te dé acceso.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        } pie: {
            EmptyView()
        }
    }
}
