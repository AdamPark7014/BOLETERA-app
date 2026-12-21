import SwiftUI

// Tres tarjetas más de la hoja «Operación» de un evento (admin, finanzas, recinto): acceso en vivo, apartados y cortesías, y
// reventa. Cada una pide lo suyo al abrirse, dice un 403 con palabras y no cambia nada: son para mirar lo que pasa y decidir.

// MARK: Acceso en vivo

@MainActor
struct AdminAccesoSeccion: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    let eventoId: String
    @State private var modelo: AdminAccesoModelo = AdminAccesoModelo()

    var body: some View {
        AdminV2Tarjeta(titulo: "Acceso en vivo") {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Contando entradas…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (acceso: AdminAcceso) in
                contenido(acceso)
            }
        }
        .task(id: eventoId) {
            // Se refresca cada 15 s mientras la hoja se ve: en la puerta cada minuto cuenta.
            while !Task.isCancelled {
                if escena == .active { await modelo.cargar(api: api, eventoId: eventoId) }
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
    }

    @ViewBuilder private func contenido(_ acceso: AdminAcceso) -> some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.m) {
            AdminV2Cifras {
                AdminV2Cifra(etiqueta: "Ya entraron", valor: Formato.entero(acceso.entraron), apoyo: "de \(Formato.entero(acceso.vendidos)) vendidos")
                AdminV2Cifra(etiqueta: "Faltan por entrar", valor: Formato.entero(acceso.sinEntrar))
            }
            NegBarraAvance(avance: acceso.avance, color: colores.success)
            Text(AdminAccesoLogica.resumen(acceso))
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
            if acceso.puntos.isEmpty {
                Text("Cuando se escaneen boletos, aquí verás por qué puerta o zona entra la gente.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(colores.text3)
            } else {
                VStack(alignment: .leading, spacing: Esp.s) {
                    Text("Por puerta o zona")
                        .btRol(BtLetra.subhead)
                        .foregroundStyle(colores.text2)
                    ForEach(acceso.puntos) { (p: AdminPuntoAcceso) in
                        NegFilaDato(titulo: p.nombre, valor: "\(Formato.entero(p.entradas)) · \(Int(p.porcentaje.rounded())) %")
                    }
                }
            }
            if let hora = modelo.actualizadoEn {
                Text("Actualizado a las \(Formato.hora(hora)). Se refresca solo.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(colores.text3)
            }
        }
    }
}

// MARK: Apartados, bloqueos y cortesías

@MainActor
struct AdminApartadosSeccion: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let eventoId: String
    let puedeLeerOrdenes: Bool
    @State private var modelo: AdminApartadosModelo = AdminApartadosModelo()

    var body: some View {
        AdminV2Tarjeta(titulo: "Apartados y cortesías") {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Revisando lugares…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId, puedeLeerOrdenes: puedeLeerOrdenes) } }
            ) { (datos: AdminApartados) in
                contenido(datos)
            }
        }
        .task(id: eventoId) { await modelo.cargar(api: api, eventoId: eventoId, puedeLeerOrdenes: puedeLeerOrdenes) }
    }

    @ViewBuilder private func contenido(_ d: AdminApartados) -> some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.m) {
            AdminV2Cifras {
                AdminV2Cifra(etiqueta: "Apartados ahora", valor: Formato.entero(d.apartados), apoyo: "Alguien está pagando")
                AdminV2Cifra(etiqueta: "Bloqueados", valor: Formato.entero(d.bloqueados), apoyo: "Fuera de venta")
            }
            AdminV2Cifras {
                AdminV2Cifra(etiqueta: "Vendidos", valor: Formato.entero(d.vendidos), apoyo: "de \(Formato.entero(d.capacidad)) lugares")
                AdminV2Cifra(etiqueta: "Disponibles", valor: Formato.entero(d.disponibles))
            }
            if !d.zonas.isEmpty {
                VStack(alignment: .leading, spacing: Esp.s) {
                    Text("Apartados por zona")
                        .btRol(BtLetra.subhead)
                        .foregroundStyle(colores.text2)
                    ForEach(d.zonas) { (z: NegOcupacionZona) in
                        NegFilaDato(titulo: z.zona, valor: Formato.entero(z.apartados))
                    }
                }
                Text("Un apartado se libera solo si la persona no termina de pagar a tiempo.")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(colores.text3)
            }
            cortesias(d.cortesias)
        }
    }

    @ViewBuilder private func cortesias(_ lista: [AdminOrdenFila]?) -> some View {
        let colores: BtColores = piel.bt
        if let lista {
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Cortesías entregadas")
                    .btRol(BtLetra.subhead)
                    .foregroundStyle(colores.text2)
                if lista.isEmpty {
                    Text("Este evento todavía no tiene cortesías. Se entregan desde la taquilla.")
                        .btRol(BtLetra.caption)
                        .foregroundStyle(colores.text3)
                } else {
                    ForEach(lista) { (o: AdminOrdenFila) in
                        NegFilaDato(
                            titulo: o.titulo,
                            valor: AdminApartadosLogica.boletos(o.boletos))
                    }
                }
            }
        }
    }
}

// MARK: Reventa del evento

@MainActor
struct AdminReventaSeccion: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let eventoId: String
    @State private var modelo: AdminReventaModelo = AdminReventaModelo()

    var body: some View {
        AdminV2Tarjeta(titulo: "Reventa") {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Leyendo la reventa…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (datos: AdminReventaEvento) in
                contenido(datos)
            }
        }
        .task(id: eventoId) { await modelo.cargar(api: api, eventoId: eventoId) }
    }

    @ViewBuilder private func contenido(_ d: AdminReventaEvento) -> some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.m) {
            AdminV2Cifras {
                AdminV2Cifra(etiqueta: "A la venta", valor: Formato.entero(d.activos), apoyo: "Anuncios activos")
                AdminV2Cifra(etiqueta: "Revendidos", valor: Formato.entero(d.vendidos), apoyo: AdminPagosLogica.importe(d.volumen, moneda: "MXN"))
            }
            if d.activos == 0 && d.vendidos == 0 {
                Text("Nadie ha puesto boletos en reventa para este evento.")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
            } else {
                if let medio = d.sobreprecioMedio {
                    NegFilaDato(titulo: "Sobreprecio promedio", valor: AdminReventaLogica.textoSobreprecio(medio))
                }
                if let maximo = d.sobreprecioMaximo {
                    NegFilaDato(
                        titulo: "Sobreprecio más alto", valor: AdminReventaLogica.textoSobreprecio(maximo),
                        color: AdminReventaLogica.enAlerta(maximo) ? colores.danger : nil)
                }
                if d.enAlerta > 0 {
                    AdminV2Aviso(
                        texto: d.enAlerta == 1
                            ? "1 anuncio pide más de \(Int(AdminReventaLogica.umbral)) % sobre el precio original. Conviene revisarlo."
                            : "\(d.enAlerta) anuncios piden más de \(Int(AdminReventaLogica.umbral)) % sobre el precio original. Conviene revisarlos.",
                        tipo: .aviso)
                }
                if !d.anuncios.isEmpty {
                    VStack(alignment: .leading, spacing: Esp.s) {
                        Text("Anuncios activos")
                            .btRol(BtLetra.subhead)
                            .foregroundStyle(colores.text2)
                        ForEach(Array(d.anuncios.prefix(12))) { (a: AdminAnuncioReventa) in
                            filaDeAnuncio(a)
                        }
                        if d.anuncios.count > 12 {
                            Text("Y \(d.anuncios.count - 12) más. Los de mayor sobreprecio van arriba.")
                                .btRol(BtLetra.caption)
                                .foregroundStyle(colores.text3)
                        }
                    }
                }
            }
        }
    }

    private func filaDeAnuncio(_ a: AdminAnuncioReventa) -> some View {
        let colores: BtColores = piel.bt
        return HStack(alignment: .top, spacing: Esp.s) {
            VStack(alignment: .leading, spacing: 2) {
                Text(a.zona).btRol(BtLetra.bodyStrong).foregroundStyle(colores.text1)
                if let lugar = a.lugar {
                    Text(lugar).btRol(BtLetra.caption).foregroundStyle(colores.text2)
                }
                if a.ofertas > 0 {
                    Text(a.ofertas == 1 ? "1 oferta pendiente" : "\(a.ofertas) ofertas pendientes")
                        .btRol(BtLetra.caption).foregroundStyle(colores.text3)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 4) {
                Text(Formato.pesos(a.pedido, decimales: 2)).btRol(BtLetra.bodyStrong).foregroundStyle(colores.text1)
                NegEtiqueta(
                    texto: AdminReventaLogica.textoSobreprecio(a.sobreprecio),
                    tono: a.enAlerta ? .malo : .neutro)
            }
        }
        .accessibilityElement(children: .combine)
    }
}
