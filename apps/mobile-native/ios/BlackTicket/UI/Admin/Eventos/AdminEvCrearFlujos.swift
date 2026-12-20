import SwiftUI
import UIKit

// M-EVENTOS (iOS) · Crear evento: la revisión del borrador que armó la IA (todas las tarjetas juntas, editables, cada dato con su
// origen) y el flujo paso a paso (cuatro pasos y el pie fijo con Atrás y Siguiente). Las faltas salen de `AdminEvRevision`: se
// dicen junto a cada campo y cada una lleva al paso donde se arregla.

// MARK: Lo que se dice al pie

/// Lo que va arriba del botón fijo: por qué no se pudo crear, cuántas cosas faltan y que el alta está en curso.
@MainActor
struct AdminEvCrearAvisosDelPie: View {
    @Environment(\.piel) private var piel
    let modelo: AdminEvCrearModelo
    /// Cuántas faltas se están mostrando (0 = ninguna).
    let cantidadDeFaltas: Int
    /// `true` en el último paso (el botón crea); `false` en los demás (el botón sigue).
    let paraCrear: Bool

    var body: some View {
        let colores: BtColores = piel.bt
        if let error = modelo.errorCrear {
            AdminV2Aviso(texto: error, tipo: .error)
        }
        if cantidadDeFaltas > 0 {
            Text(AdminEvCrearReglas.avisoAlPie(cantidadDeFaltas, paraCrear: paraCrear))
                .font(BtFuente.captionSemibold)
                .foregroundStyle(colores.danger)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        if modelo.creando {
            Text("Creando el evento…")
                .font(BtFuente.captionSemibold)
                .foregroundStyle(colores.text2)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Revisar el borrador de la IA

@MainActor
struct AdminEvCrearRevision: View {
    @Environment(\.api) private var api
    let modelo: AdminEvCrearModelo
    let alVerRecintos: (() -> Void)?
    let alAtras: () -> Void

    var body: some View {
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let visibles: [AdminEvFalta] = modelo.mostrarFaltas ? faltas : []
        let subtitulo: String? = b.origen == "ia" ? "Lo armó la IA: corrige lo que haga falta." : nil
        let notaDelArte: String = AdminEvCrearReglas.notaDelArte(conCartel: modelo.cartel != nil)
        AdminEvCrearPantalla(
            titulo: "Revisa el borrador", subtitulo: subtitulo, senalDeSubir: modelo.subirPantalla, alAtras: alAtras,
            bloqueado: modelo.creando
        ) {
            if !visibles.isEmpty {
                AdminEvBorradorFaltas(faltas: visibles)
            }
            AdminEvBorradorAvisos(avisos: b.avisos)
            AdminEvBorradorDatos(modelo: modelo)
            AdminEvBorradorFecha(modelo: modelo, alVerRecintos: alVerRecintos)
            AdminEvBorradorZonas(modelo: modelo)
            AdminEvBorradorExtras(modelo: modelo)
            AdminV2Aviso(texto: notaDelArte, tipo: .info)
        } pie: {
            AdminEvCrearAvisosDelPie(modelo: modelo, cantidadDeFaltas: visibles.count, paraCrear: true)
            BotonBT(titulo: "Crear evento", icono: "ph_check", cargando: modelo.creando) {
                modelo.crearDesdeLaRevision(api: api)
            }
        }
    }
}

// MARK: Paso a paso

@MainActor
struct AdminEvCrearAMano: View {
    @Environment(\.api) private var api
    let modelo: AdminEvCrearModelo
    let alVerRecintos: (() -> Void)?
    let alAtras: () -> Void

    var body: some View {
        let ultimo: Bool = modelo.paso >= AdminEvCrearReglas.pasos.count - 1
        let deEstePaso: [AdminEvFalta] = AdminEvCrearReglas.faltasDelPaso(modelo.faltas, paso: modelo.paso)
        let visibles: [AdminEvFalta] = modelo.mostrarFaltas ? deEstePaso : []
        let textoDelBoton: String = ultimo ? "Crear evento" : "Siguiente"
        let iconoDelBoton: String = ultimo ? "ph_check" : "ph_caret_right"
        AdminEvCrearPantalla(
            titulo: "Crear evento", subtitulo: nil, senalDeSubir: modelo.subirPantalla, alAtras: alAtras,
            bloqueado: modelo.creando
        ) {
            AdminEvBarraDePasos(actual: modelo.paso, nombres: AdminEvCrearReglas.pasos)
            if !visibles.isEmpty {
                AdminEvBorradorFaltas(faltas: visibles)
            }
            contenidoDelPaso
        } pie: {
            AdminEvCrearAvisosDelPie(modelo: modelo, cantidadDeFaltas: visibles.count, paraCrear: ultimo)
            AdminEvCrearDosBotones {
                BotonBT(titulo: "Atrás", estilo: .secundario, icono: "ph_caret_left") {
                    alAtras()
                }
            } segundo: {
                BotonBT(titulo: textoDelBoton, icono: iconoDelBoton, cargando: modelo.creando) {
                    modelo.avanzarAMano(api: api)
                }
            }
        }
    }

    @ViewBuilder private var contenidoDelPaso: some View {
        switch modelo.paso {
        case 0:
            AdminEvBorradorDatos(modelo: modelo)
        case 1:
            AdminEvBorradorFecha(modelo: modelo, alVerRecintos: alVerRecintos)
        case 2:
            AdminEvBorradorZonas(modelo: modelo)
        default:
            AdminEvBorradorResumen(modelo: modelo)
            AdminEvBorradorExtras(modelo: modelo)
            AdminV2Aviso(texto: AdminEvCrearReglas.notaDelArte(conCartel: modelo.cartel != nil), tipo: .info)
        }
    }
}
