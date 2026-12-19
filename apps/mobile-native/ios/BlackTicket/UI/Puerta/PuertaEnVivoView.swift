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
                alcanceDelConteo
                AnilloEnVivoPuerta(datos: datos)
                // PU3-01: el mismo número del encabezado (el del servidor más lo de este teléfono por enviar).
                CifrasEnVivoPuerta(
                    datos: datos, dentro: modelo.dentro ?? datos.dentroCoherente, porEnviar: modelo.pendientes
                )
                EnvioEnVivoPuerta(modelo: modelo)
                // PU3-13: sin entradas en 10 minutos no hay gráfica vacía, y sin desglose no hay tarjeta de relleno.
                if datos.hayMovimientoReciente {
                    GraficaEnVivoPuerta(datos: datos)
                } else {
                    Text("Sin entradas en los últimos 10 minutos.")
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                if !datos.porPuerta.isEmpty {
                    PuertasEnVivoPuerta(datos: datos)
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
            .font(Tipo.secundario)
            .foregroundStyle(piel.tintaSuave)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    @ViewBuilder private func pieActualizado(_ datos: PuertaEnVivo) -> some View {
        if Formato.fecha(datos.actualizado) != nil {
            Text("Actualizado a las \(PuertaFormatos.unificarHoras(Formato.hora(iso: datos.actualizado)))")
                .font(Tipo.secundario)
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
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var porcentaje: String {
        Formato.porcentaje(datos.avance * 100)
    }

    private var anillo: some View {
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
    }

    private func textos(centrado: Bool) -> some View {
        VStack(alignment: centrado ? HorizontalAlignment.center : HorizontalAlignment.leading, spacing: 4) {
            Text(Formato.entero(datos.entraron))
                .font(Tipografia.cifra(54))
                .foregroundStyle(ColoresPuerta.escanear)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            Text("han entrado")
                .font(Tipografia.texto(18, .semibold))
                .foregroundStyle(piel.tinta)
            Text("de \(Formato.entero(datos.esperados)) esperados")
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tintaSuave)
        }
        .multilineTextAlignment(centrado ? TextAlignment.center : TextAlignment.leading)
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
        .accessibilityLabel("Han entrado \(datos.entraron) de \(datos.esperados) esperados, \(porcentaje)")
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
    /// Una aclaración corta debajo del número (por ejemplo lo de este teléfono que aún no llega al servidor).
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
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .tarjeta(piel)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
        .accessibilityIdentifier("puerta.enVivo.\(titulo)")
    }
}

@MainActor
private struct CifrasEnVivoPuerta: View {
    let datos: PuertaEnVivo
    /// El aforo: lo del servidor más lo de este teléfono que aún no llega (el del servidor llega cada 7 s).
    let dentro: Int
    /// Escaneos de este teléfono que siguen sin enviar y ya cuentan en `dentro`.
    var porEnviar = 0

    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    /// Con letra grande, una tarjeta por renglón: ninguna cifra ni etiqueta se aprieta (PU-08).
    private var columnas: [GridItem] {
        Adaptable.esLetraGrande(tamanoDeLetra)
            ? [GridItem(.flexible(), spacing: 12)]
            : [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]
    }

    /// «Adentro ahora» manda: tarjeta a todo lo ancho y con el color de la marca. «Faltan» y «Salieron» van debajo, en tinta
    /// neutra (PU3-13: antes cuatro tarjetas con tres colores sin lógica y una huérfana, «Últimos 10 min»).
    var body: some View {
        VStack(spacing: 12) {
            // PU5-02: si el número incluye algo que el servidor aún no cuenta (escaneos por enviar o pases de este aparato por
            // confirmar), la tarjeta lo dice con las dos cifras; si coinciden, no dice nada.
            CifraPuerta(
                valor: dentro, titulo: "Adentro ahora", icono: "person.3.fill", destacada: true,
                nota: PuertaFormatos.notaDeAlcance(
                    mostrado: dentro, servidor: datos.dentroCoherente, porEnviar: porEnviar,
                    aparato: TextosSalida.aparatoActual()
                )
            )
            LazyVGrid(columns: columnas, spacing: 12) {
                CifraPuerta(valor: datos.faltan, titulo: "Faltan", icono: "person.badge.clock.fill")
                CifraPuerta(valor: datos.salieron, titulo: "Salieron", icono: "rectangle.portrait.and.arrow.right.fill")
            }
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
                    .font(Tipografia.texto(16, .semibold))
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

    /// Solo se pinta cuando hay entradas en los últimos 10 minutos (`PuertaEnVivo.hayMovimientoReciente`): el total que antes
    /// era una tarjeta aparte («Últimos 10 min») vive ahora aquí, en el subtítulo.
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Entradas por minuto")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            Text("\(Formato.entero(datos.ultimosDiezMin)) en los últimos 10 minutos; a la derecha, el minuto actual.")
                .font(Tipo.secundario)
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
    let datos: PuertaEnVivo
    @Environment(\.piel) var piel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Por puerta")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            // Sin desglose la pantalla ni muestra esta tarjeta (PU3-13): un texto de relleno no ayuda a decidir.
            ForEach(datos.porPuerta) { (puerta: PuertaPorPuerta) in
                FilaPuertaPuerta(puerta: puerta)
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
                .foregroundStyle(piel.tintaSuave)
                .frame(width: 28)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(puerta.nombre)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                Text("Salieron \(Formato.entero(puerta.salieron)) · Dentro \(Formato.entero(puerta.dentro))")
                    .font(Tipo.secundario)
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
