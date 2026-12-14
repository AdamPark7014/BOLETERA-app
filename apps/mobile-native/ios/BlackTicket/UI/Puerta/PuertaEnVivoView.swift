import Charts
import SwiftUI

/// Pestaña EN VIVO: cuántos han entrado, cuántos faltan, cuántos hay adentro y por dónde entra la gente.
/// Se actualiza sola cada 7 s mientras la pantalla se ve (la tarea se cancela al salir) y con jalar para refrescar.
///
/// «Adentro ahora» es SIEMPRE entradas − salidas del mismo conteo que se pinta en la pantalla (PU-07): ya no sale de un
/// campo aparte del servidor que podía contradecir «han entrado» y «salieron». Es el conteo de todo el evento (todas las
/// puertas); lo de este teléfono está en «Esta sesión» y en el Perfil.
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
                EstadoCargandoView(texto: "Cargando el conteo…")
                Spacer(minLength: 0)
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.refrescarEnVivo() }
                })
                Spacer(minLength: 0)
            case .listo(let datos):
                contenido(datos)
            }
        }
    }

    private func contenido(_ datos: PuertaEnVivo) -> some View {
        ScrollView {
            VStack(spacing: 16) {
                if let aviso = modelo.avisoEnVivo {
                    BannerAviso(texto: "Sin actualizar: \(aviso) Se muestran las últimas cifras.", tipo: .aviso)
                }
                AnilloEnVivoPuerta(datos: datos)
                CifrasEnVivoPuerta(datos: datos, dentro: datos.dentroCoherente)
                EnvioEnVivoPuerta(modelo: modelo)
                GraficaEnVivoPuerta(datos: datos)
                PuertasEnVivoPuerta(datos: datos)
                pieActualizado(datos)
            }
            .padding(.horizontal, 16)
            .padding(.bottom, 24)
            // En el iPad el contenido no se estira de lado a lado: queda en la columna única de la puerta (PU-15).
            .columnaPuerta()
        }
        .refreshable { await modelo.refrescarEnVivo() }
    }

    @ViewBuilder private func pieActualizado(_ datos: PuertaEnVivo) -> some View {
        if Formato.fecha(datos.actualizado) != nil {
            Text("Actualizado a las \(Formato.hora(iso: datos.actualizado))")
                .font(Tipografia.texto(13))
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
    let datos: PuertaEnVivo
    @Environment(\.piel) var piel

    private var porcentaje: String {
        Formato.porcentaje(datos.avance * 100)
    }

    var body: some View {
        HStack(spacing: 20) {
            ZStack {
                Circle()
                    .stroke(piel.borde, lineWidth: 16)
                Circle()
                    .trim(from: 0, to: CGFloat(datos.avance))
                    .stroke(ColoresPuerta.escanear, style: StrokeStyle(lineWidth: 16, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                Text(porcentaje)
                    .font(Tipografia.cifra(30))
                    .foregroundStyle(piel.tinta)
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
            }
            .frame(width: 124, height: 124)
            .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 4) {
                Text(Formato.entero(datos.entraron))
                    .font(Tipografia.cifra(54))
                    .foregroundStyle(ColoresPuerta.escanear)
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                Text("han entrado")
                    .font(Tipografia.texto(18, .semibold))
                    .foregroundStyle(piel.tinta)
                Text("de \(Formato.entero(datos.esperados)) esperados")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Han entrado \(datos.entraron) de \(datos.esperados) esperados, \(porcentaje)")
    }
}

// MARK: Cifras grandes

@MainActor
private struct CifraPuerta: View {
    let valor: Int
    let titulo: String
    let icono: String
    let color: Color
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Image(systemName: icono)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(color)
                // La etiqueta baja a un segundo renglón en vez de cortarse con «…» (PU-08).
                Text(titulo)
                    .font(Tipografia.texto(15, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(40))
                .foregroundStyle(color)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo): \(valor)")
        .accessibilityIdentifier("puerta.enVivo.\(titulo)")
    }
}

@MainActor
private struct CifrasEnVivoPuerta: View {
    let datos: PuertaEnVivo
    /// El aforo ajustado con cada escaneo de esta puerta (el del servidor llega cada 7 s).
    let dentro: Int

    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    /// Con letra grande, una tarjeta por renglón: ninguna cifra ni etiqueta se aprieta (PU-08).
    private var columnas: [GridItem] {
        Adaptable.esLetraGrande(tamanoDeLetra)
            ? [GridItem(.flexible(), spacing: 12)]
            : [GridItem(.adaptive(minimum: 150), spacing: 12)]
    }

    /// Colores con significado (capataz, ronda 1, hallazgo 28): verde = dentro y entradas, azul = faltan, ámbar = salidas.
    var body: some View {
        LazyVGrid(columns: columnas, spacing: 12) {
            CifraPuerta(valor: dentro, titulo: "Adentro ahora", icono: "person.3.fill", color: ColoresPuerta.escanear)
            CifraPuerta(valor: datos.faltan, titulo: "Faltan", icono: "person.badge.clock.fill", color: ColoresPuerta.enVivo)
            CifraPuerta(valor: datos.salieron, titulo: "Salieron", icono: "rectangle.portrait.and.arrow.right.fill", color: ColoresPuerta.marcoAviso)
            CifraPuerta(valor: datos.ultimosDiezMin, titulo: "Últimos 10 min", icono: "clock.fill", color: ColoresPuerta.escanear)
        }
    }
}

// MARK: Envío de lo escaneado sin señal

/// UN solo estado de envío («Todo enviado», «3 por enviar cuando vuelva la señal»…): el mismo texto del Perfil y del
/// chip del encabezado (`ReglasPuerta.estadoDeSincronizacion`). Ámbar si falta algo, verde si todo llegó.
@MainActor
private struct EnvioEnVivoPuerta: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    private var color: Color {
        modelo.pendientes > 0 || modelo.sincronizando ? ColoresPuerta.marcoAviso : ColoresPuerta.escanear
    }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: modelo.hayRed ? "arrow.triangle.2.circlepath.icloud" : "icloud.slash")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(color)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Envío")
                    .font(Tipografia.texto(15, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(modelo.estadoDeEnvio)
                    .font(Tipo.cuerpoNegrita)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Gráfica de los últimos 10 minutos

@MainActor
private struct GraficaEnVivoPuerta: View {
    let datos: PuertaEnVivo
    @Environment(\.piel) var piel

    private var puntos: [PuntoMinutoPuerta] { datos.puntos }

    private var hayMovimiento: Bool {
        puntos.contains(where: { (p: PuntoMinutoPuerta) -> Bool in p.cantidad > 0 })
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Entradas por minuto")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            Text("Últimos 10 minutos; a la derecha, el minuto actual.")
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
            if puntos.isEmpty || !hayMovimiento {
                Text("No hubo entradas en los últimos 10 minutos.")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(maxWidth: .infinity, minHeight: 80)
            } else {
                grafica
            }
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
    let datos: PuertaEnVivo
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Por puerta")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            if datos.porPuerta.isEmpty {
                // Con entradas ya contadas arriba, el texto no puede decir que no hay (PU-07).
                Text(datos.entraron > 0
                     ? "Aún no hay desglose por puerta: las \(Formato.entero(datos.entraron)) entradas ya están contadas arriba."
                     : "Aún no hay entradas registradas por puerta.")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
            } else {
                ForEach(datos.porPuerta) { (puerta: PuertaPorPuerta) in
                    FilaPuertaPuerta(puerta: puerta)
                }
            }
        }
        .tarjeta(piel)
    }
}

@MainActor
private struct FilaPuertaPuerta: View {
    let puerta: PuertaPorPuerta
    @Environment(\.piel) var piel

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "door.left.hand.open")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(ColoresPuerta.enVivo)
                .frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(puerta.nombre)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                Text("Salieron \(Formato.entero(puerta.salieron)) · Dentro \(Formato.entero(puerta.dentro))")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Formato.entero(puerta.entraron))
                .font(Tipografia.cifra(26))
                .foregroundStyle(ColoresPuerta.escanear)
        }
        .frame(minHeight: 44)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(puerta.nombre): entraron \(puerta.entraron), salieron \(puerta.salieron), dentro \(puerta.dentro)")
    }
}
