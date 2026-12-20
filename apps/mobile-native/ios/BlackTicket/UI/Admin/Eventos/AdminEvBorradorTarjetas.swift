import SwiftUI
import UIKit

// M-EVENTOS (iOS) · Crear evento: las tarjetas del borrador (datos, fecha y recinto) y las piezas que comparten todas: de dónde
// salió cada dato que leyó la IA, los avisos de la IA y las cosas que faltan. Las mismas tarjetas se usan en la revisión del
// borrador de la IA (todas juntas) y en el flujo paso a paso (una por paso). Mismos textos que Android (`SeccionesDeBorrador.kt`).

// MARK: Líneas con llave

/// Un renglón de texto con llave propia, para pintar listas de avisos o faltas aunque el texto se repita.
struct AdminEvBorradorLinea: Identifiable, Equatable {
    let id: Int
    let texto: String
}

enum AdminEvBorradorLineas {
    static func de(_ textos: [String]) -> [AdminEvBorradorLinea] {
        var salida: [AdminEvBorradorLinea] = []
        var n: Int = 0
        for t in textos {
            salida.append(AdminEvBorradorLinea(id: n, texto: t))
            n += 1
        }
        return salida
    }
}

// MARK: De dónde salió cada dato

/// La pastilla chica «Título · Del cartel». Oro = del cartel, azul = de lo escrito, ámbar = deducido, rojo = no se encontró.
/// No se toca: lo que dijo el cartel o el texto va como pista para VoiceOver.
struct AdminEvBorradorPastilla: View {
    @Environment(\.piel) private var piel
    let origen: AdminEvCrearOrigen

    private var tinta: Color {
        let c: BtColores = piel.bt
        switch origen.origen {
        case "cartel": return c.goldText
        case "texto": return c.info
        case "deducido": return c.warn
        case "falta": return c.danger
        default: return c.text2
        }
    }

    private var lavado: Color {
        let c: BtColores = piel.bt
        switch origen.origen {
        case "cartel": return c.goldWash
        case "texto": return c.infoWash
        case "deducido": return c.warnWash
        case "falta": return c.dangerWash
        default: return c.surface3
        }
    }

    var body: some View {
        let pista: String = origen.cita.isEmpty ? "" : "Dice: \(origen.cita)"
        Text(origen.texto)
            .font(BtFuente.captionSemibold)
            .foregroundStyle(tinta)
            .fixedSize(horizontal: false, vertical: true)
            .padding(.horizontal, Esp.s + 2)
            .padding(.vertical, 6)
            .background(lavado, in: Capsule())
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(origen.texto)
            .accessibilityHint(pista)
    }
}

/// La fila de pastillas de una tarjeta. Sin pastillas (borrador a mano, o la IA no marcó nada) no ocupa lugar.
struct AdminEvBorradorOrigenes: View {
    let borrador: AdminEvBorrador
    let claves: [(clave: String, nombre: String)]

    var body: some View {
        let origenes: [AdminEvCrearOrigen] = AdminEvCrearReglas.origenes(borrador, claves: claves)
        if !origenes.isEmpty {
            AdminFlujoChips(espacio: Esp.s) {
                ForEach(origenes) { (o: AdminEvCrearOrigen) in
                    AdminEvBorradorPastilla(origen: o)
                }
            }
        }
    }
}

// MARK: Avisos y faltas

/// Lo que la IA avisó al armar el borrador («No venía la hora, puse 20:00»): cada aviso en su franja ámbar.
struct AdminEvBorradorAvisos: View {
    let avisos: [String]

    var body: some View {
        if !avisos.isEmpty {
            VStack(spacing: Esp.s) {
                ForEach(AdminEvBorradorLineas.de(avisos)) { (l: AdminEvBorradorLinea) in
                    AdminV2Aviso(texto: l.texto, tipo: .aviso)
                }
            }
        }
    }
}

/// El resumen de lo que falta, arriba: «Faltan 2 cosas» y cada una en una línea.
struct AdminEvBorradorFaltas: View {
    @Environment(\.piel) private var piel
    let faltas: [AdminEvFalta]

    var body: some View {
        let colores: BtColores = piel.bt
        let mensajes: [String] = faltas.map { (f: AdminEvFalta) -> String in f.mensaje }
        let lineas: [AdminEvBorradorLinea] = AdminEvBorradorLineas.de(mensajes)
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(AdminEvCrearReglas.titularDeFaltas(faltas.count))
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(colores.danger)
            ForEach(lineas) { (l: AdminEvBorradorLinea) in
                Text("• " + l.texto)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.dangerWash, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.danger, lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Una caja dentro de una tarjeta

/// Una zona o una función dentro de su tarjeta: caja más honda, y con el borde rojo si trae algo por arreglar.
struct AdminEvBorradorCaja<Contenido: View>: View {
    @Environment(\.piel) private var piel
    var conError = false
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.m) {
            contenido()
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous)
                .stroke(conError ? colores.danger : colores.hairline, lineWidth: 1)
        )
    }
}

/// Un botón redondo de 48 pt con una X o un bote de basura: quita una zona, una función o una fase.
struct AdminEvBorradorBotonQuitar: View {
    @Environment(\.piel) private var piel
    let etiqueta: String
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            IconoBT("ph_trash", tam: 20)
                .foregroundStyle(piel.bt.text2)
                .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(etiqueta)
    }
}

// MARK: Datos del evento

@MainActor
struct AdminEvBorradorDatos: View {
    let modelo: AdminEvCrearModelo

    var body: some View {
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let errorDelTitulo: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .titulo, mostrar: modelo.mostrarFaltas)
        AdminEvTarjeta(titulo: "Datos del evento", subtitulo: "Lo primero que ve la gente.") {
            AdminEvBorradorOrigenes(
                borrador: b, claves: [("title", "Título"), ("artists", "Artistas"), ("minAge", "Edad")])
            CampoBT(titulo: "Título", texto: modelo.enlace(\.titulo), mayusculas: .words, error: errorDelTitulo)
            AdminEvChipsDeCategoria(elegida: b.categoria) { (clave: String) in
                modelo.borrador.categoria = clave
            }
            AdminEvTextoLargo(
                titulo: "Descripción (opcional)", texto: modelo.enlace(\.descripcion),
                ayuda: "Qué va a pasar, quién se presenta y qué debe saber quien compra.",
                lineasMinimas: 3, lineasMaximas: 8, maximoDeLetras: 4000)
            CampoBT(
                titulo: "Edad mínima (opcional)", texto: modelo.enlaceDeLaEdad, teclado: .numberPad,
                ayuda: "Déjalo vacío si entra todo público.")
        }
    }
}

// MARK: Fecha y recinto

@MainActor
struct AdminEvBorradorFecha: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    var alVerRecintos: (() -> Void)? = nil

    var body: some View {
        let colores: BtColores = piel.bt
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let mostrar: Bool = modelo.mostrarFaltas
        let zona: String? = modelo.recintoElegido?.zonaHoraria
        let errorInicio: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .inicio, mostrar: mostrar)
        let errorPuertas: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .puertas, mostrar: mostrar)
        let errorFin: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .fin, mostrar: mostrar)
        let errorVenta: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .abreVenta, mostrar: mostrar)
        let errorRecinto: String? = AdminEvCrearReglas.mensajeDe(faltas, campo: .recinto, mostrar: mostrar)
        AdminEvTarjeta(titulo: "Fecha y recinto", subtitulo: "Las horas son las del recinto.") {
            AdminEvBorradorOrigenes(
                borrador: b, claves: [("date", "Fecha"), ("doors", "Puertas"), ("venue", "Recinto")])
            AdminEvCampoFecha(titulo: "Empieza", texto: modelo.enlace(\.inicio), zonaId: zona, error: errorInicio)
            AdminEvCampoFecha(
                titulo: "Abren puertas", texto: modelo.enlace(\.puertas), zonaId: zona, opcional: true,
                error: errorPuertas, marcador: "Sin definir")
            AdminEvCampoFecha(
                titulo: "Termina", texto: modelo.enlace(\.fin), zonaId: zona, opcional: true,
                error: errorFin, marcador: "Sin definir")
            AdminEvCampoFecha(
                titulo: "Abre la venta", texto: modelo.enlace(\.abreVenta), zonaId: zona, opcional: true,
                error: errorVenta, ayuda: "Vacío = se vende en cuanto publiques.", marcador: "Sin definir")
            recinto(colores: colores, error: errorRecinto)
        }
    }

    @ViewBuilder private func recinto(colores: BtColores, error: String?) -> some View {
        if modelo.recintosCargando && modelo.recintos.isEmpty {
            HStack(spacing: Esp.s) {
                ProgressView().tint(colores.gold)
                Text("Cargando tus recintos…")
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(colores.text2)
            }
        } else if let fallo = modelo.errorDeRecintos, modelo.recintos.isEmpty {
            AdminV2Aviso(texto: "No se pudieron cargar los recintos. " + fallo, tipo: .error)
            BotonBT(titulo: "Reintentar", estilo: .secundario, icono: "ph_arrow_clockwise") {
                Task { await modelo.cargarRecintos(api: api, silencioso: false) }
            }
        } else {
            if let nota = AdminEvCrearReglas.notaDeRecinto(modelo.borrador) {
                AdminV2Aviso(texto: nota, tipo: .aviso)
            }
            AdminEvCampoRecinto(
                titulo: "Recinto", recintos: modelo.recintos, seleccion: modelo.enlaceDelRecinto, error: error,
                ayuda: modelo.recintos.isEmpty
                    ? "Esta organización todavía no tiene recintos. Créalos en Recintos y vuelve." : nil,
                alVerRecintos: alVerRecintos)
            botonesDelRecinto
        }
    }

    @ViewBuilder private var botonesDelRecinto: some View {
        if let alVerRecintos {
            if let elegido = modelo.recintoElegido {
                BotonBT(
                    titulo: elegido.tieneMapa ? "Ver o editar el mapa del recinto" : "Crear el mapa del recinto",
                    estilo: .texto, icono: "ph_map_trifold"
                ) { alVerRecintos() }
            } else if modelo.recintos.isEmpty {
                BotonBT(titulo: "Recintos y mapas", estilo: .secundario, icono: "ph_map_trifold") { alVerRecintos() }
            }
        }
        if modelo.recintos.isEmpty {
            BotonBT(titulo: "Actualizar los recintos", estilo: .texto, icono: "ph_arrow_clockwise") {
                Task { await modelo.cargarRecintos(api: api, silencioso: false) }
            }
        }
    }
}
