import Observation
import SwiftUI

// «Plano del recinto»: un cuadrito por lugar, del color de su zona. Solo se mira; un toque abre el 3D. Port de `V4PlanoRecinto.kt`.

/// El plano ya medido: los trazos se arman una vez, fuera del hilo de la pantalla.
final class DibujoDelPlano: @unchecked Sendable {
    struct Seccion {
        let contorno: Path
        /// Los cuadritos de sus lugares, cada uno ya con su tamaño.
        let lugares: Path
        /// Distancia entre dos lugares de una fila, en unidades del plano; 0 = sin lugares que dibujar.
        let paso: Double
        let color: Color
    }

    let plano: PlanoDeRecinto
    let secciones: [Seccion]

    static func tono(_ i: Int) -> Color { BtMapa.zonas[i % BtMapa.zonas.count] }

    init(_ plano: PlanoDeRecinto) {
        self.plano = plano
        let mapa: MapaRecinto = plano.mapa
        var lista: [Seccion] = []
        for (i, s) in mapa.secciones.enumerated() {
            var contorno = Path()
            for k in 0..<(s.poligono.count / 2) {
                let p = CGPoint(x: s.poligono[k * 2], y: s.poligono[k * 2 + 1])
                if k == 0 { contorno.move(to: p) } else { contorno.addLine(to: p) }
            }
            contorno.closeSubpath()
            var lugares = Path()
            var paso: Double = 0
            if let a = s.asientos, a.cantidad > 0 {
                paso = plano.pasoDeButaca
                let lado: Double = paso * LugaresDeZona.proporcion
                for k in 0..<a.cantidad {
                    lugares.addRect(CGRect(x: a.xs[k] - lado / 2, y: a.ys[k] - lado / 2, width: lado, height: lado))
                }
            } else if i < mapa.lugares.count, let zona = mapa.lugares[i] {
                paso = zona.paso
                let m: Double = zona.lado / 2
                for t in zona.tramos {
                    for l in t.lugares {
                        // Un cuadrado que mira al escenario: medio lado hacia el frente y medio hacia los costados.
                        let ax: Double = l.fx * m
                        let ay: Double = l.fy * m
                        lugares.move(to: CGPoint(x: l.x + ax - ay, y: l.y + ay + ax))
                        lugares.addLine(to: CGPoint(x: l.x + ax + ay, y: l.y + ay - ax))
                        lugares.addLine(to: CGPoint(x: l.x - ax + ay, y: l.y - ay - ax))
                        lugares.addLine(to: CGPoint(x: l.x - ax - ay, y: l.y - ay + ax))
                        lugares.closeSubpath()
                    }
                }
            }
            lista.append(Seccion(contorno: contorno, lugares: lugares, paso: paso, color: Self.tono(plano.tonos[i])))
        }
        secciones = lista
    }
}

@MainActor
@Observable
final class PlanoRecintoModelo {
    enum Fase {
        case cargando
        /// El recinto no lo publica: la sección no sale.
        case sinPlano
        case fallo
        case listo(DibujoDelPlano)
    }

    private(set) var fase: Fase = .cargando
    /// El mapa tal como llegó: el 3D lo usa sin bajarlo otra vez.
    @ObservationIgnored private(set) var json: String?

    func cargarSiHaceFalta(_ r: RecintoPublico, api: ApiClient) async {
        if case .cargando = fase { await cargar(r, api: api) }
    }

    func cargar(_ r: RecintoPublico, api: ApiClient) async {
        fase = .cargando
        guard let ruta = r.rutaDelMapa else {
            fase = .sinPlano
            return
        }
        do {
            let datos: Data = try await api.get(ruta, auth: false)
            let dibujo: DibujoDelPlano? = await Task.detached(priority: .userInitiated) { () -> DibujoDelPlano? in
                PlanoDeRecinto.leer(datos).map { (p: PlanoDeRecinto) -> DibujoDelPlano in DibujoDelPlano(p) }
            }.value
            if Task.isCancelled { return }
            guard let dibujo else {
                fase = .sinPlano
                return
            }
            json = String(data: datos, encoding: .utf8)
            fase = .listo(dibujo)
        } catch {
            if esCancelacion(error) || Task.isCancelled { return }
            if let falla = error as? ApiError, falla.codigo == 404 { fase = .sinPlano } else { fase = .fallo }
        }
    }
}

@MainActor
struct V4PlanoRecinto: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api
    let recinto: RecintoPublico
    let modelo: PlanoRecintoModelo
    let alVer3D: () -> Void

    private var hayPlano: Bool {
        if case .sinPlano = modelo.fase { return false }
        return true
    }

    var body: some View {
        // Un `VStack` vacío y no `EmptyView`: el `task` tiene que correr aunque después no haya nada que enseñar.
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            if hayPlano {
                V4TituloSeccion(titulo: "Plano del recinto")
                contenido
            }
        }
        .task { await modelo.cargarSiHaceFalta(recinto, api: api) }
    }

    @ViewBuilder
    private var contenido: some View {
        switch modelo.fase {
        case .cargando, .sinPlano:
            V4Hueco(alto: 240, radio: V4Radio.xl)
                .accessibilityLabel("Cargando el plano")
        case .fallo:
            V4EstadoError(mensaje: "No pudimos cargar el plano.", sinSenal: false, reintentar: {
                Task { await modelo.cargar(recinto, api: api) }
            })
        case .listo(let dibujo):
            Button(action: alVer3D) { V4LienzoDelPlano(dibujo: dibujo) }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                .accessibilityLabel(descripcion(dibujo.plano))
                .accessibilityHint("Abre el recinto en 3D")
                .accessibilityIdentifier("recinto.plano")
            leyenda(dibujo.plano)
        }
    }

    private func descripcion(_ p: PlanoDeRecinto) -> String {
        "Plano del recinto. Zonas: " + p.zonas.map { (z: ZonaDelPlano) -> String in z.nombre }.joined(separator: ", ")
    }

    private func leyenda(_ p: PlanoDeRecinto) -> some View {
        CompradorFlujo {
            ForEach(p.zonas, id: \.nombre) { (z: ZonaDelPlano) in
                HStack(spacing: V4Espacio.s2) {
                    Circle().fill(DibujoDelPlano.tono(z.tono)).frame(width: 12, height: 12)
                    Text(z.nombre).v4(.meta).foregroundStyle(piel.v4.tx2)
                }
                .padding(.trailing, V4Espacio.s2)
            }
        }
        // El botón del plano ya dice las zonas.
        .accessibilityHidden(true)
    }
}

private struct V4LienzoDelPlano: View {
    let dibujo: DibujoDelPlano

    private var proporcion: CGFloat {
        let l: LimitesMapa = dibujo.plano.mapa.limites
        return CGFloat(min(max(l.ancho / max(l.alto, 1), 0.9), 1.9))
    }

    var body: some View {
        Canvas { contexto, tamano in pintar(&contexto, tamano) }
            .aspectRatio(proporcion, contentMode: .fit)
            .frame(maxWidth: .infinity)
            .background(V4Plano.color(PaletaMapa.fondo))
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
    }

    private func pintar(_ contexto: inout GraphicsContext, _ tamano: CGSize) {
        let mapa: MapaRecinto = dibujo.plano.mapa
        let l: LimitesMapa = mapa.limites
        let w = Double(tamano.width)
        let h = Double(tamano.height)
        let s: Double = min((w - 32) / max(l.ancho, 1), (h - 32) / max(l.alto, 1))
        if s <= 0 { return }
        var mundo: GraphicsContext = contexto
        mundo.translateBy(x: w / 2 - l.cx * s, y: h / 2 - l.cy * s)
        mundo.scaleBy(x: s, y: s)
        if let e = mapa.escenario {
            let caja = Path(
                roundedRect: CGRect(x: e.x, y: e.y, width: e.ancho, height: e.fondo), cornerRadius: min(e.ancho, e.fondo) * 0.08
            )
            mundo.fill(caja, with: .color(Color.white.opacity(0.14)))
            mundo.stroke(caja, with: .color(Color.white.opacity(0.4)), lineWidth: 1 / s)
        }
        for z in dibujo.secciones {
            // Tan chicos que serían una mancha: la zona entera de su color.
            let seDistinguen: Bool = z.paso * s >= LugaresDeZona.pasoVisible
            mundo.fill(z.contorno, with: .color(z.color.opacity(seDistinguen ? 0.16 : 0.8)))
            mundo.stroke(z.contorno, with: .color(z.color.opacity(0.55)), lineWidth: 1 / s)
            if seDistinguen { mundo.fill(z.lugares, with: .color(z.color)) }
        }
        if let e = mapa.escenario {
            let rotulo: GraphicsContext.ResolvedText = contexto.resolve(
                Text(e.tipo.nombre).font(V4Rol.meta.font).foregroundColor(Color.white)
            )
            let mide: CGSize = rotulo.measure(in: CGSize(width: 1000, height: 1000))
            if Double(mide.width) + 8 <= e.ancho * s, Double(mide.height) <= e.fondo * s {
                contexto.draw(rotulo, at: CGPoint(x: w / 2 + (e.x + e.ancho / 2 - l.cx) * s, y: h / 2 + (e.y + e.fondo / 2 - l.cy) * s))
            }
        }
    }
}
