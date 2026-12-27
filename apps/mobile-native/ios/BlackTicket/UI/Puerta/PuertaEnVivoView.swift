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
    /// Teléfono acostado: poco alto. El aro y las dos tarjetas van lado a lado en vez de uno sobre otro.
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                CabeceraPuerta(titulo: "En vivo", modelo: modelo).v4CabeceraFundida(fondo: piel.fondo)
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
                EnvioEnVivoPuerta(modelo: modelo)
                AnilloEnVivoPuerta(cifras: cifras, compacto: claseVertical == .compact && !Adaptable.esLetraGrande(tamanoDeLetra))
                // PU3-13: sin entradas en 10 minutos no hay gráfica vacía (un solo mensaje), y sin desglose no hay tarjeta de relleno.
                if datos.hayMovimientoReciente {
                    GraficaEnVivoPuerta(datos: datos)
                } else {
                    Text("Sin entradas en los últimos 10 minutos.")
                        .font(V4Taq.texto(17))
                        .foregroundStyle(piel.v4.tx2)
                        .frame(maxWidth: .infinity, alignment: .center)
                        .multilineTextAlignment(.center)
                }
                if !cifras.filas.isEmpty {
                    PuertasEnVivoPuerta(
                        filas: cifras.filas, miPuertaId: modelo.puertaElegidaId, rebotesTotales: datos.rebotesPorPuerta
                    )
                }
                pieActualizado(datos)
            }
            .padding(.horizontal, 16)
            // Acostado, la primera tarjeta baja lo suficiente para no quedar bajo el velo de la cabecera.
            .padding(.top, claseVertical == .compact ? 16 : 0)
            .padding(.bottom, 24)
            // En el iPad el contenido no se estira de lado a lado: queda en la columna única de la puerta (PU-15).
            .columnaPuerta()
        }
        .refreshable { await modelo.refrescarEnVivo() }
    }

    /// Aclara de dónde salen las cifras (las de TODO el evento; lo de este teléfono vive en «Esta sesión» y en el Perfil, y por eso allí los
    /// números son distintos, PU3-14) y cuándo se actualizaron. Un solo pie, en dos renglones cortos.
    @ViewBuilder private func pieActualizado(_ datos: PuertaEnVivo) -> some View {
        VStack(spacing: 2) {
            Text("Conteo de todo el evento · todas las puertas")
            if Formato.fecha(datos.actualizado) != nil {
                Text("Actualizado a las \(V4Hora.a24(PuertaFormatos.unificarHoras(Formato.hora(iso: datos.actualizado))))")
            }
        }
        .font(V4Taq.texto(16))
        .foregroundStyle(piel.v4.tx2)
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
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

/// La tarjeta grande, siempre negra: el anillo champaña con cuántos han entrado de los esperados y, debajo, dentro, faltan y salieron.
/// Las tres cifras y el anillo salen de la misma base (PU6-02): dentro = entraron − salieron y entraron + faltan = esperados.
@MainActor
private struct AnilloEnVivoPuerta: View {
    let cifras: CifrasEnVivo
    /// Teléfono acostado: aro y letras más chicos, con las cifras a la derecha.
    var compacto = false
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    /// El anillo crece con la letra (hasta el tope de las barras) y la cifra del centro se mide contra el hueco de adentro.
    private var diametro: CGFloat {
        AnilloEnVivoR9.diametro(escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra)) * (compacto ? 1.2 : 1.7)
    }

    private var anillo: some View {
        ZStack {
            Circle().stroke(Color.white.opacity(0.14), lineWidth: AnilloEnVivoR9.grosor)
            Circle()
                .trim(from: 0, to: CGFloat(cifras.avance))
                .stroke(V4Oro.c200, style: StrokeStyle(lineWidth: AnilloEnVivoR9.grosor, lineCap: .round))
                .rotationEffect(.degrees(-90))
            VStack(spacing: 0) {
                Text(Formato.entero(cifras.entraron))
                    .font(V4Taq.cifra(compacto ? 40 : 58))
                    .foregroundStyle(Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text("de \(Formato.entero(cifras.esperados))")
                    .font(V4Taq.texto(compacto ? 15 : 18))
                    .foregroundStyle(Color.white.opacity(0.74))
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .letraAcotada()
            .frame(width: AnilloEnVivoR9.anchoInterior(diametro: diametro))
        }
        .frame(width: diametro, height: diametro)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Han entrado \(cifras.entraron) de \(cifras.esperados) esperados, \(Formato.porcentaje(cifras.avance * 100))"
                + (cifras.rotulo.map { (t: String) -> String in ". " + t } ?? ""))
        .accessibilityIdentifier("puerta.enVivo.Adentro ahora")
    }

    @ViewBuilder private var tres: some View {
        let dentro = CifraPuerta(valor: cifras.dentro, titulo: "Dentro")
        let faltan = CifraPuerta(valor: cifras.faltan, titulo: "Faltan")
        let salieron = CifraPuerta(valor: cifras.salieron, titulo: "Salieron")
        // Letra grande: una por renglón; ninguna cifra ni etiqueta se aprieta (PU-08).
        if Adaptable.esLetraGrande(tamanoDeLetra) || compacto {
            VStack(spacing: V4Espacio.s3) { dentro; faltan; salieron }
        } else {
            HStack(alignment: .top, spacing: 0) { dentro; faltan; salieron }
        }
    }

    var body: some View {
        let forma = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        return VStack(spacing: V4Espacio.s5) {
            if compacto {
                HStack(spacing: V4Espacio.s6) { anillo; tres }
            } else {
                anillo
                tres
            }
            // Si lo de este aparato que el servidor aún no cuenta está sumado, se dice.
            if let rotulo = cifras.rotulo {
                Text(rotulo)
                    .font(V4Taq.texto(16))
                    .foregroundStyle(Color.white.opacity(0.74))
                    .multilineTextAlignment(.center)
                    .accessibilityHidden(true)
            }
        }
        .padding(.top, V4Espacio.s7)
        .padding(.bottom, V4Espacio.s5)
        .padding(.horizontal, compacto ? V4Espacio.s6 : V4Espacio.s3)
        .frame(maxWidth: .infinity)
        .background {
            forma.fill(V4Negro.boleto)
                .overlay {
                    RadialGradient(
                        colors: [V4Oro.c600.opacity(0.42), V4Oro.c600.opacity(0)], center: .topTrailing, startRadius: 0, endRadius: 300)
                }
                .clipShape(forma)
        }
        .overlay { forma.strokeBorder(Color.white.opacity(0.10), lineWidth: 1) }
    }
}

// MARK: Cifras

/// Una de las tres cifras de abajo del anillo: el número y su nombre.
@MainActor
private struct CifraPuerta: View {
    let valor: Int
    let titulo: String

    var body: some View {
        VStack(spacing: 2) {
            Text(Formato.entero(valor))
                .font(V4Taq.cifra(28))
                .foregroundStyle(Color.white)
                .minimumScaleFactor(0.6)
                .lineLimit(1)
            Text(titulo)
                .font(V4Taq.texto(16))
                .foregroundStyle(Color.white.opacity(0.74))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(titulo): \(valor)")
        .accessibilityIdentifier("puerta.enVivo.\(titulo)")
    }
}

// MARK: Envío de lo escaneado sin señal

/// UN solo estado de envío (`EnvioPuerta.estado`): el mismo texto del Perfil y de la hoja de cerrar sesión. «Todo enviado» solo
/// sin nada pendiente (PU6-01); con la cola vacía pero pases sin confirmar dice «2 por confirmar».
/// Ámbar si falta algo, verde si todo llegó.
@MainActor
private struct EnvioEnVivoPuerta: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel

    private var color: Color {
        ColoresPuerta.letra(modelo.envio.hayPendiente ? .ambar : .verde, piel)
    }

    var body: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s3) {
            Image(systemName: modelo.hayRed ? "checkmark.icloud" : "icloud.slash")
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(color)
                .accessibilityHidden(true)
            Text(modelo.estadoDeEnvio)
                .font(V4Taq.nombre(18))
                .foregroundStyle(c.tx)
                .lineLimit(3)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 56)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Envío: " + modelo.estadoDeEnvio)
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
                .font(V4Taq.nombre(20))
                .foregroundStyle(piel.v4.tx)
            Text("\(Formato.entero(datos.ultimosDiezMin)) en los últimos 10 minutos")
                .font(V4Taq.texto(16))
                .foregroundStyle(piel.v4.tx2)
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
            .foregroundStyle(piel.v4.goldText)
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
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4TituloSeccion(titulo: "Por puerta")
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    ForEach(filas) { (fila: FilaDePuertaEnVivo) in
                        if fila.id != filas.first?.id { Rectangle().fill(c.line).frame(height: 1).padding(.leading, 76) }
                        FilaPuertaPuerta(fila: fila, esMia: miPuertaId != nil && fila.id == miPuertaId)
                    }
                }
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
    }
}

private extension FilaDePuertaEnVivo {
    /// «Dentro 4 · Salieron 1»: lo que acompaña a la cifra grande de los que entraron.
    var detalle: String {
        let adentro: String = esteAparato ? EnVivoPuerta.conSigno(dentro) : Formato.entero(dentro)
        return "Dentro \(adentro) · Salieron \(Formato.entero(salieron))"
    }
}

/// Una puerta: su ícono, su nombre, cuántos hay dentro y cuántos salieron, y a la derecha los que entraron.
@MainActor
private struct FilaPuertaPuerta: View {
    let fila: FilaDePuertaEnVivo
    var esMia = false
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    var body: some View {
        let c: V4Colores = piel.v4
        return HStack(alignment: .center, spacing: V4Espacio.s4) {
            if !Adaptable.esLetraGrande(tamanoDeLetra) {
                V4IconoModulo("puerta", lado: 44)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(esMia ? fila.nombre + " · Tu puerta" : fila.nombre)
                    .font(V4Taq.nombre(18))
                    .foregroundStyle(esMia ? c.goldText : c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                Text(fila.detalle)
                    .font(V4Taq.texto(16))
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                if fila.rebotes > 0 {
                    Text(PuertaTextosV2.rebotes(fila.rebotes))
                        .font(V4Taq.texto(16))
                        .foregroundStyle(piel.aviso)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 0) {
                Text(Formato.entero(fila.entraron))
                    .font(V4Taq.cifra(24))
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                Text(fila.entraron == 1 ? "entró" : "entraron")
                    .font(V4Taq.texto(16))
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
            }
            .fixedSize(horizontal: true, vertical: false)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 72)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "\(fila.nombre)\(esMia ? ", tu puerta" : ""): \(EnVivoPuerta.renglonDePuerta(fila))"
                + (fila.rebotes > 0 ? ". " + PuertaTextosV2.rebotes(fila.rebotes) : "")
        )
    }
}
