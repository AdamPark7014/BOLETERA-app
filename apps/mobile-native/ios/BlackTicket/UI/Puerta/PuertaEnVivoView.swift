import Charts
import SwiftUI

/// Pestaña EN VIVO: cuántos han entrado, cuántos faltan, cuántos hay adentro y por dónde entra la gente.
/// Se actualiza sola cada 7 s mientras la pantalla se ve (la tarea se cancela al salir) y con jalar para refrescar.
///
/// UNA sola base para TODAS las cifras (PU6-02, `EnVivoPuerta.cifras`): lo que dice el servidor MÁS lo de este aparato que el
/// servidor aún no cuenta, y lo dice («Incluye 2 sin confirmar»). Así el anillo («han entrado»), «Adentro ahora»
/// (= entraron − salieron), «Faltan» (= esperados − entraron), «Salieron» y «Por puerta» cuadran entre sí y con el encabezado
/// del escáner. Es el conteo de todo el evento (todas las puertas); lo de este teléfono está en «Esta sesión» y en el Perfil.
///
/// Letra de quiosco (PU6-…): nada baja de 16 pt.
///
/// Estados: cargando («Cargando el conteo…»), error con «Reintentar» (sin señal o del servidor), sin función elegida (la lista
/// de funciones) y con datos viejos (banner «Sin actualizar: …» arriba de las últimas cifras).
@MainActor
struct PuertaEnVivoView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                CabeceraPuerta(titulo: "En vivo", modelo: modelo)
                cuerpo
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: modelo.eventoId) { await ciclo() }
    }

    // MARK: Estados

    @ViewBuilder private var cuerpo: some View {
        if modelo.eventoId == nil {
            ScrollView { ListaFuncionesPuertaView(modelo: modelo, conTitulo: false) }
        } else {
            switch modelo.enVivo {
            case .inicial, .cargando:
                EstadoCargandoPuertaView(texto: "Cargando el conteo…")
                Spacer(minLength: 0)
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorPuertaView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.refrescarEnVivo() }
                })
                Spacer(minLength: 0)
            case .listo(let datos):
                contenido(datos)
            }
        }
    }

    private func contenido(_ datos: PuertaEnVivo) -> some View {
        // La base única: servidor + lo de este aparato que el servidor aún no cuenta.
        let cifras: CifrasEnVivo = EnVivoPuerta.cifras(datos, sinConfirmar: modelo.sinConfirmar)
        return ScrollView {
            VStack(spacing: 16) {
                if let aviso = modelo.avisoEnVivo {
                    BannerAviso(texto: "Sin actualizar: \(aviso) Se muestran las últimas cifras.", tipo: .aviso, tamano: 16)
                }
                alcanceDelConteo
                AnilloEnVivoPuerta(cifras: cifras)
                CifrasEnVivoPuerta(cifras: cifras)
                EnvioEnVivoPuerta(modelo: modelo)
                // PU3-13: sin entradas en 10 minutos no hay gráfica vacía, y sin desglose no hay tarjeta de relleno.
                if datos.hayMovimientoReciente {
                    GraficaEnVivoPuerta(datos: datos)
                } else {
                    Text("Sin entradas en los últimos 10 minutos.")
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.tintaSuave)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if !cifras.filas.isEmpty {
                    PuertasEnVivoPuerta(
                        filas: cifras.filas, miPuertaId: modelo.puertaElegidaId, rebotesTotales: datos.rebotesPorPuerta
                    )
                }
                pieActualizado(datos)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
            // En el iPad el contenido no se estira de lado a lado: queda en la columna única de la puerta (PU-15).
            .columnaPuerta()
        }
        .refreshable { await modelo.refrescarEnVivo() }
    }

    /// Aclara de dónde salen las cifras: son las de TODO el evento. Lo de este teléfono vive en «Esta sesión» y en el
    /// Perfil, y por eso allí los números son distintos (PU3-14).
    private var alcanceDelConteo: some View {
        Text("Conteo de todo el evento · todas las puertas")
            .font(Tipo.cuerpo)
            .foregroundStyle(piel.tintaSuave)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func pieActualizado(_ datos: PuertaEnVivo) -> some View {
        if Formato.fecha(datos.actualizado) != nil {
            Text("Actualizado a las \(PuertaFormatos.unificarHoras(Formato.hora(iso: datos.actualizado)))")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
        }
    }

    // MARK: Ciclo de actualización

    private func ciclo() async {
        guard modelo.eventoId != nil else { return }
        while !Task.isCancelled {
            await modelo.refrescarEnVivo()
            try? await Task.sleep(nanoseconds: 7_000_000_000)
        }
    }
}

// MARK: Anillo de avance

@MainActor
private struct AnilloEnVivoPuerta: View {
    let cifras: CifrasEnVivo
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var porcentaje: String {
        Formato.porcentaje(cifras.avance * 100)
    }

    /// PU7-07: el anillo crece con la letra (hasta el tope de las barras) y el porcentaje se mide contra el hueco de adentro: con
    /// letra máxima «33 %» pisaba el trazo verde. La letra del porcentaje también se acota al tope de las barras.
    private var diametroDelAnillo: CGFloat {
        AnilloEnVivoR9.diametro(escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra))
    }

    private var anillo: some View {
        ZStack {
            Circle()
                .stroke(piel.borde, lineWidth: AnilloEnVivoR9.grosor)
            Circle()
                .trim(from: 0, to: CGFloat(cifras.avance))
                .stroke(
                    ColoresPuerta.escanear,
                    style: StrokeStyle(lineWidth: AnilloEnVivoR9.grosor, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
            Text(porcentaje)
                .font(Tipografia.cifra(30))
                .letraAcotada()
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(width: AnilloEnVivoR9.anchoInterior(diametro: diametroDelAnillo))
        }
        .frame(width: diametroDelAnillo, height: diametroDelAnillo)
        .accessibilityHidden(true)
    }

    private func textos(centrado: Bool) -> some View {
        VStack(alignment: centrado ? HorizontalAlignment.center : HorizontalAlignment.leading, spacing: 4) {
            Text(Formato.entero(cifras.entraron))
                .font(Tipografia.cifra(54))
                .foregroundStyle(ColoresPuerta.escanear)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            Text("han entrado")
                .font(Tipografia.texto(18, .semibold))
                .foregroundStyle(piel.tinta)
            Text("de \(Formato.entero(cifras.esperados)) esperados")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
            // PU6-02: si lo de este aparato que el servidor aún no cuenta está sumado, se dice.
            if cifras.sinConfirmar.entradas > 0, let rotulo = EnVivoPuerta.rotulo(cifras.sinConfirmar.entradas) {
                Text(rotulo)
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .multilineTextAlignment(centrado ? TextAlignment.center : TextAlignment.leading)
    }

    private var etiquetaAccesible: String {
        var texto = "Han entrado \(cifras.entraron) de \(cifras.esperados) esperados, \(porcentaje)"
        if cifras.sinConfirmar.entradas > 0, let rotulo = EnVivoPuerta.rotulo(cifras.sinConfirmar.entradas) {
            texto += ". \(rotulo)"
        }
        return texto
    }

    /// El anillo y las cifras van juntos y centrados en la tarjeta (en iPad la mitad derecha quedaba vacía, PU3-13); con
    /// letra grande, uno sobre otro.
    var body: some View {
        Group {
            if Adaptable.esLetraGrande(tamanoDeLetra) {
                VStack(spacing: 16) {
                    anillo
                    textos(centrado: true)
                }
                .frame(maxWidth: .infinity)
            } else {
                HStack(spacing: 20) {
                    Spacer(minLength: 0)
                    anillo
                    textos(centrado: false)
                    Spacer(minLength: 0)
                }
            }
        }
        .tarjeta(piel)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
    }
}

// MARK: Cifras grandes

@MainActor
private struct CifraPuerta: View {
    let valor: Int
    let titulo: String
    let icono: String
    /// La cifra que manda («Adentro ahora») lleva el color de la marca; las demás van en tinta neutra: un solo acento
    /// por pantalla, no uno por cifra (PU3-13).
    var destacada = false
    /// Una aclaración corta debajo del número («Incluye 2 sin confirmar»).
    var nota: String? = nil
    @Environment(\.piel) var piel

    private var color: Color { destacada ? ColoresPuerta.escanear : piel.tinta }

    private var colorDeIcono: Color { destacada ? ColoresPuerta.escanear : piel.tintaSuave }

    private var etiquetaAccesible: String {
        if let aclaracion = nota { return "\(titulo): \(valor). \(aclaracion)" }
        return "\(titulo): \(valor)"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: icono)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(colorDeIcono)
                // La etiqueta baja a un segundo renglón en vez de cortarse con «…» (PU-08).
                Text(titulo)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(40))
                .foregroundStyle(color)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            if let aclaracion = nota {
                Text(aclaracion)
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        // Rediseño 20-12-2026: cada cifra es un renglón plano con filete arriba (antes tres cajas de alturas distintas).
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) {
            Rectangle().fill(piel.borde).frame(height: 1)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityIdentifier("puerta.enVivo.\(titulo)")
    }
}

@MainActor
private struct CifrasEnVivoPuerta: View {
    let cifras: CifrasEnVivo

    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    /// Con letra grande, una tarjeta por renglón: ninguna cifra ni etiqueta se aprieta (PU-08).
    private var columnas: [GridItem] {
        Adaptable.esLetraGrande(tamanoDeLetra)
            ? [GridItem(.flexible(), spacing: 12)]
            : [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
    }

    /// «Adentro ahora» manda: tarjeta a todo lo ancho y con el color de la marca. «Faltan» y «Salieron» van debajo, en tinta
    /// neutra. Las tres salen de la misma base que el anillo: «Adentro» = entraron − salieron y entraron + faltan = esperados;
    /// cada una dice cuánto de lo que suma el servidor aún no cuenta (PU6-02).
    var body: some View {
        VStack(spacing: 12) {
            CifraPuerta(
                valor: cifras.dentro, titulo: "Adentro ahora", icono: "person.3.fill", destacada: true,
                nota: cifras.rotulo
            )
            LazyVGrid(columns: columnas, spacing: 12) {
                CifraPuerta(
                    valor: cifras.faltan, titulo: "Faltan", icono: "person.badge.clock.fill",
                    nota: EnVivoPuerta.rotulo(cifras.sinConfirmar.entradas)
                )
                CifraPuerta(
                    valor: cifras.salieron, titulo: "Salieron", icono: "rectangle.portrait.and.arrow.right.fill",
                    nota: EnVivoPuerta.rotulo(cifras.sinConfirmar.salidas)
                )
            }
        }
    }
}

// MARK: Envío de lo escaneado sin señal

/// UN solo estado de envío (`EnvioPuerta.estado`): el mismo texto del Perfil y de la hoja de cerrar sesión. «Todo enviado» solo
/// sin nada pendiente (PU6-01); con la cola vacía pero pases sin confirmar dice «Enviado · esperando al servidor (2)».
/// Ámbar si falta algo, verde si todo llegó.
@MainActor
private struct EnvioEnVivoPuerta: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    private var color: Color {
        modelo.envio.hayPendiente ? ColoresPuerta.marcoAviso : ColoresPuerta.escanear
    }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: modelo.hayRed ? "arrow.triangle.2.circlepath.icloud" : "icloud.slash")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(color)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Envío")
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(modelo.estadoDeEnvio)
                    .font(Tipo.cuerpoNegrita)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(3)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.vertical, 12)
        .overlay(alignment: .top) {
            Rectangle().fill(piel.borde).frame(height: 1)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("puerta.enVivo.envio")
    }
}

// MARK: Gráfica de los últimos 10 minutos

@MainActor
private struct GraficaEnVivoPuerta: View {
    let datos: PuertaEnVivo
    @Environment(\.piel) var piel

    private var puntos: [PuntoMinutoPuerta] { datos.puntos }

    /// Solo se pinta cuando hay entradas en los últimos 10 minutos (`PuertaEnVivo.hayMovimientoReciente`): el total que antes
    /// era una tarjeta aparte («Últimos 10 min») vive ahora aquí, en el subtítulo.
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Entradas por minuto")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            Text("\(Formato.entero(datos.ultimosDiezMin)) en los últimos 10 minutos; a la derecha, el minuto actual.")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            grafica
        }
        .tarjeta(piel)
    }

    private var grafica: some View {
        Chart(puntos) { (punto: PuntoMinutoPuerta) in
            BarMark(
                x: .value("Minuto", punto.etiqueta),
                y: .value("Entradas", punto.cantidad)
            )
            .foregroundStyle(ColoresPuerta.escanear)
            .cornerRadius(4)
        }
        .chartXAxis(.hidden)
        .frame(height: 140)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Gráfica de entradas por minuto. Total en los últimos 10 minutos: \(datos.ultimosDiezMin).")
    }
}

// MARK: Por puerta

@MainActor
private struct PuertasEnVivoPuerta: View {
    let filas: [FilaDePuertaEnVivo]
    /// Mi puerta (`zoneId`): su fila lleva «Tu puerta» y va marcada.
    var miPuertaId: String? = nil
    /// Rebotes por puerta equivocada de toda la función.
    var rebotesTotales = 0
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Por puerta")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            // Sin desglose la pantalla ni muestra esta tarjeta (PU3-13): un texto de relleno no ayuda a decidir.
            ForEach(filas) { (fila: FilaDePuertaEnVivo) in
                FilaPuertaPuerta(fila: fila, esMia: miPuertaId != nil && fila.id == miPuertaId)
            }
            // Un letrero o una fila mal puestos se ven aquí: quién llegó a una puerta que no era la suya.
            if rebotesTotales > 0 {
                Text(PuertaTextosV2.rebotes(rebotesTotales))
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.aviso)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("puerta.enVivo.rebotes")
            }
        }
        .tarjeta(piel)
    }
}

/// Una puerta: su nombre y UN renglón con TODO rotulado, «Entraron 5 · Salieron 1 · Dentro 4» (PU6-10: antes un «4» verde a la
/// derecha sin rótulo). La suma de «Dentro» de todas las filas es «Adentro ahora».
@MainActor
private struct FilaPuertaPuerta: View {
    let fila: FilaDePuertaEnVivo
    var esMia = false
    @Environment(\.piel) var piel

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: fila.esteAparato ? "iphone" : "door.left.hand.open")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(piel.tintaSuave)
                .frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(esMia ? fila.nombre + " · Tu puerta" : fila.nombre)
                    .font(Tipografia.texto(16, esMia ? .bold : .semibold))
                    .foregroundStyle(esMia ? piel.acento : piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
                Text(EnVivoPuerta.renglonDePuerta(fila))
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                if fila.rebotes > 0 {
                    Text(PuertaTextosV2.rebotes(fila.rebotes))
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.aviso)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(minHeight: 44)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "\(fila.nombre)\(esMia ? ", tu puerta" : ""): \(EnVivoPuerta.renglonDePuerta(fila))"
                + (fila.rebotes > 0 ? ". " + PuertaTextosV2.rebotes(fila.rebotes) : "")
        )
    }
}
