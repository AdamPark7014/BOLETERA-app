import SwiftUI
import UIKit

// M-EVENTOS (iOS) · Crear evento: las tarjetas de zonas y precios, de artistas y más fechas y el resumen del borrador. Cada
// zona y cada función se busca por su `id` (nunca por su posición): al quitar una en medio, las demás no se mueven de campo.

// MARK: Zonas y precios

@MainActor
struct AdminEvBorradorZonas: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo

    var body: some View {
        let colores: BtColores = piel.bt
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let mostrar: Bool = modelo.mostrarFaltas
        let aforo: Int = modelo.recintoElegido?.aforo ?? 0
        let hayZonaSinCupo: Bool = b.zonas.contains(where: { (z: AdminEvZonaBorrador) -> Bool in (z.cupo ?? 0) <= 0 })
        let textoDelCupo: String? = AdminEvCrearReglas.textoDelCupo(total: b.cupoTotal, aforo: aforo)
        let errorGeneral: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .zonas, mostrar: mostrar)
        AdminEvTarjeta(titulo: "Zonas y precios", subtitulo: "Cada zona es un tipo de boleto con su precio y su cupo.") {
            AdminEvBorradorOrigenes(borrador: b, claves: [("zones", "Zonas")])
            ForEach(b.zonas) { (z: AdminEvZonaBorrador) in
                let posicion: Int = b.zonas.firstIndex(where: { (x: AdminEvZonaBorrador) -> Bool in x.id == z.id }) ?? 0
                let errorDeLaZona: String? = AdminEvCrearReglas.mensajeDe(
                    faltas, campo: .zonas, indice: posicion, mostrar: mostrar)
                AdminEvBorradorFilaDeZona(modelo: modelo, zona: z, numero: posicion + 1, error: errorDeLaZona)
            }
            if let errorGeneral {
                Text(errorGeneral)
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let textoDelCupo {
                Text(textoDelCupo)
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if hayZonaSinCupo && aforo > 0 {
                BotonBT(titulo: "Repartir el aforo del recinto", estilo: .secundario, icono: "ph_arrows_left_right") {
                    modelo.repartirAforo()
                }
            }
            if b.zonas.count < AdminEvRevision.maximoDeZonas {
                BotonBT(titulo: "Agregar zona", estilo: .secundario, icono: "ph_plus") {
                    modelo.agregarZona()
                }
            }
            if !b.notaDePrecios.isEmpty {
                AdminV2Aviso(texto: b.notaDePrecios, tipo: .info)
            }
        }
    }
}

/// Una zona: su nombre, su precio y su cupo. El precio se escribe en un texto propio (para que «650.» no se borre a medias) y
/// pasa al borrador ya como número.
@MainActor
struct AdminEvBorradorFilaDeZona: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let modelo: AdminEvCrearModelo
    let zonaId: UUID
    let numero: Int
    let error: String?
    @State private var precio: String

    init(modelo: AdminEvCrearModelo, zona: AdminEvZonaBorrador, numero: Int, error: String?) {
        self.modelo = modelo
        self.zonaId = zona.id
        self.numero = numero
        self.error = error
        let inicial: String = zona.precio > 0 ? AdminEvNumero.sinCerosDeMas(zona.precio) : ""
        _precio = State(initialValue: inicial)
    }

    private var zonaActual: AdminEvZonaBorrador? {
        modelo.borrador.zonas.first(where: { (z: AdminEvZonaBorrador) -> Bool in z.id == zonaId })
    }

    private func nombreComoTexto() -> String {
        zonaActual?.nombre ?? ""
    }

    private func guardarNombre(_ texto: String) {
        modelo.cambiarZona(zonaId) { (z: inout AdminEvZonaBorrador) in z.nombre = texto }
    }

    private func guardarPrecio(_ texto: String) {
        let limpio: String = AdminEvCrearReglas.limpiarPrecio(texto)
        precio = limpio
        let valor: Double = AdminEvNumero.leer(limpio) ?? 0
        modelo.cambiarZona(zonaId) { (z: inout AdminEvZonaBorrador) in z.precio = valor }
    }

    private func cupoComoTexto() -> String {
        if let c = zonaActual?.cupo { return String(c) }
        return ""
    }

    private func guardarCupo(_ texto: String) {
        let digitos: String = AdminEvCrearReglas.soloDigitos(texto, maximo: 6)
        let n: Int = Int(digitos) ?? 0
        let valor: Int? = n > 0 ? n : nil
        modelo.cambiarZona(zonaId) { (z: inout AdminEvZonaBorrador) in z.cupo = valor }
    }

    private var enlaceDelNombre: Binding<String> {
        Binding<String>(get: { nombreComoTexto() }, set: { (nuevo: String) in guardarNombre(nuevo) })
    }

    private var enlaceDelPrecio: Binding<String> {
        Binding<String>(get: { precio }, set: { (nuevo: String) in guardarPrecio(nuevo) })
    }

    private var enlaceDelCupo: Binding<String> {
        Binding<String>(get: { cupoComoTexto() }, set: { (nuevo: String) in guardarCupo(nuevo) })
    }

    var body: some View {
        let colores: BtColores = piel.bt
        let disposicion: AnyLayout = tamanoLetra.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Esp.m))
            : AnyLayout(HStackLayout(alignment: .top, spacing: Esp.m))
        AdminEvBorradorCaja(conError: error != nil) {
            HStack(spacing: Esp.s) {
                Text("Zona \(numero)")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isHeader)
                AdminEvBorradorBotonQuitar(etiqueta: "Quitar la zona \(numero)") {
                    modelo.quitarZona(zonaId)
                }
            }
            CampoBT(titulo: "Nombre (General, VIP, Palco…)", texto: enlaceDelNombre, mayusculas: .words)
            disposicion {
                CampoBT(titulo: "Precio (MXN)", texto: enlaceDelPrecio, marcador: "0", teclado: .decimalPad)
                CampoBT(titulo: "Cupo", texto: enlaceDelCupo, marcador: "0", teclado: .numberPad)
            }
            if let error {
                Text(error)
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

// MARK: Artistas y más fechas

@MainActor
struct AdminEvBorradorExtras: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    @State private var nuevoArtista: String = ""

    private var puedeAgregarArtista: Bool {
        !nuevoArtista.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func agregarArtista() {
        if !puedeAgregarArtista { return }
        modelo.agregarArtista(nuevoArtista)
        nuevoArtista = ""
    }

    var body: some View {
        let colores: BtColores = piel.bt
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let mostrar: Bool = modelo.mostrarFaltas
        AdminEvTarjeta(titulo: "Artistas y más fechas", subtitulo: "Todo esto es opcional.") {
            AdminEvBorradorOrigenes(borrador: b, claves: [("artists", "Artistas")])
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Artistas")
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(colores.text2)
                if !b.artistas.isEmpty {
                    AdminFlujoChips(espacio: Esp.s) {
                        ForEach(b.artistas, id: \.self) { (nombre: String) in
                            ChipBT(
                                titulo: nombre, quitable: true, etiquetaAccesible: "Quitar a \(nombre)"
                            ) { modelo.quitarArtista(nombre) }
                        }
                    }
                }
            }
            CampoBT(
                titulo: "Agregar artista", texto: $nuevoArtista, mayusculas: .words,
                alAceptar: { agregarArtista() })
            BotonBT(titulo: "Agregar", estilo: .secundario, icono: "ph_plus") {
                agregarArtista()
            }
            .disabled(!puedeAgregarArtista)

            VStack(alignment: .leading, spacing: 2) {
                Text("Otras funciones")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                Text("Si el mismo evento se repite otro día, agrégalo aquí y se crea una función por fecha.")
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            ForEach(b.funciones) { (f: AdminEvFuncionBorrador) in
                let posicion: Int = b.funciones.firstIndex(where: { (x: AdminEvFuncionBorrador) -> Bool in x.id == f.id }) ?? 0
                let errorDeLaFuncion: String? = AdminEvCrearReglas.mensajeDe(
                    faltas, campo: .funciones, indice: posicion, mostrar: mostrar)
                AdminEvBorradorFilaDeFuncion(
                    modelo: modelo, funcionId: f.id, numero: posicion + 2, error: errorDeLaFuncion)
            }
            if b.funciones.count < AdminEvRevision.maximoDeFunciones {
                BotonBT(titulo: "Agregar otra función", estilo: .secundario, icono: "ph_calendar_plus") {
                    modelo.agregarFuncion()
                }
            }
            fases(b.fases, colores: colores)
        }
    }

    /// Las fases de venta que la IA leyó del cartel. Se crean con el evento; aquí solo se pueden quitar.
    @ViewBuilder private func fases(_ lista: [AdminEvFaseBorrador], colores: BtColores) -> some View {
        if !lista.isEmpty {
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Fases de venta que leyó la IA")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                ForEach(lista) { (f: AdminEvFaseBorrador) in
                    filaDeFase(f, colores: colores)
                }
                Text("Las fases se crean con el evento; después se ajustan en «Fases de venta».")
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private func filaDeFase(_ f: AdminEvFaseBorrador, colores: BtColores) -> some View {
        let nombre: String = f.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        let titulo: String = (nombre.isEmpty ? "Fase" : nombre) + " · " + AdminEvFases.etiquetaDeTipo(f.tipo)
        let cuando: String = AdminEvCrearReglas.cuandoDeLaFase(f)
        return HStack(spacing: Esp.s) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                if !cuando.isEmpty {
                    Text(cuando)
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            AdminEvBorradorBotonQuitar(etiqueta: nombre.isEmpty ? "Quitar la fase" : "Quitar la fase \(nombre)") {
                modelo.quitarFase(f.id)
            }
        }
        .padding(.leading, Esp.m)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
    }
}

/// Otra función del mismo evento: su día y hora, sus puertas y su recinto.
@MainActor
struct AdminEvBorradorFilaDeFuncion: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    let funcionId: UUID
    let numero: Int
    let error: String?

    private var recintoDeLaFuncion: AdminEvRecinto? {
        let f: AdminEvFuncionBorrador? = modelo.borrador.funciones.first(where: { (x: AdminEvFuncionBorrador) -> Bool in x.id == funcionId })
        let id: String = f?.recintoId ?? ""
        return modelo.recintos.first(where: { (r: AdminEvRecinto) -> Bool in r.id == id })
    }

    var body: some View {
        let colores: BtColores = piel.bt
        let zona: String? = recintoDeLaFuncion?.zonaHoraria ?? modelo.recintoElegido?.zonaHoraria
        AdminEvBorradorCaja(conError: error != nil) {
            HStack(spacing: Esp.s) {
                Text("Función \(numero)")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityAddTraits(.isHeader)
                AdminEvBorradorBotonQuitar(etiqueta: "Quitar la función \(numero)") {
                    modelo.quitarFuncion(funcionId)
                }
            }
            AdminEvCampoFecha(
                titulo: "Empieza", texto: modelo.enlaceDeFuncion(funcionId, \.inicio, siFalta: ""), zonaId: zona)
            AdminEvCampoFecha(
                titulo: "Abren puertas", texto: modelo.enlaceDeFuncion(funcionId, \.puertas, siFalta: ""),
                zonaId: zona, opcional: true, marcador: "Sin definir")
            AdminEvCampoRecinto(
                titulo: "Recinto", recintos: modelo.recintos, seleccion: modelo.enlaceDelRecintoDeFuncion(funcionId))
            if let error {
                Text(error)
                    .font(BtFuente.captionSemibold)
                    .foregroundStyle(colores.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

// MARK: Así queda

/// El resumen del último paso a mano: lo que se va a crear, de un vistazo.
@MainActor
struct AdminEvBorradorResumen: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo

    var body: some View {
        let colores: BtColores = piel.bt
        let b: AdminEvBorrador = modelo.borrador
        let nombreDelEvento: String = b.titulo.trimmingCharacters(in: .whitespacesAndNewlines)
        let partes: [String] = [AdminEvCategorias.etiqueta(b.categoria), AdminEvFecha.etiqueta(b.inicio)]
        let linea: String = partes.filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
        let recinto: String = modelo.recintoElegido?.nombre ?? "Sin recinto"
        AdminEvTarjeta(titulo: "Así queda") {
            VStack(alignment: .leading, spacing: 2) {
                Text(nombreDelEvento.isEmpty ? "Sin título" : nombreDelEvento)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                Text(linea)
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
                Text(recinto)
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(alignment: .leading, spacing: Esp.s) {
                ForEach(b.zonas) { (z: AdminEvZonaBorrador) in
                    let nombreDeLaZona: String = z.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
                    HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                        Text(nombreDeLaZona.isEmpty ? "Zona sin nombre" : nombreDeLaZona)
                            .font(BtFuente.calloutSemibold)
                            .foregroundStyle(colores.text1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(AdminEvCrearReglas.resumenDeZona(z))
                            .font(BtFuente.calloutMedium)
                            .foregroundStyle(colores.text2)
                            .multilineTextAlignment(.trailing)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            Text("Cupo total: " + Formato.entero(b.cupoTotal))
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text2)
        }
    }
}
