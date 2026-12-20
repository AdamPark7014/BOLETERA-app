import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 8 del Admin (capataz R7, iOS). Una prueba por regla cambiada; los números salen de la misma función que usa la
// pantalla, no de una copia.

// MARK: Dinero y porcentajes de Hoy (ADM-R6-04)

final class AdminR8DineroTests: XCTestCase {

    func testElDineroDeHoySiempreLlevaCentavos() {
        XCTAssertEqual(AdminDineroPanel.texto(7400), "$7,400.00")
        XCTAssertEqual(AdminDineroPanel.texto(10400), "$10,400.00")
        XCTAssertEqual(AdminDineroPanel.texto(2466.6667), "$2,466.67")
        XCTAssertEqual(AdminDineroPanel.texto(0), "$0.00")
        XCTAssertEqual(AdminDineroPanel.texto(Double.nan), "$0.00")
    }

    func testElPorcentajeDeNivelVaEnteroSinDecimalQueNoAporta() {
        XCTAssertEqual(AdminDineroPanel.porcentaje(100), "100 %")
        XCTAssertEqual(AdminDineroPanel.porcentaje(0), "0 %")
        XCTAssertEqual(AdminDineroPanel.porcentaje(20.4), "20 %")
        // El medio punto sube, como en `Formato.pct` (una misma cifra no sale 43 % aquí y 44 % allá).
        XCTAssertEqual(AdminDineroPanel.porcentaje(42.5), "43 %")
        XCTAssertEqual(AdminDineroPanel.porcentaje(Double.nan), "0 %")
        // Un nivel de más de 100 no se recorta.
        XCTAssertEqual(AdminDineroPanel.porcentaje(150), "150 %")
    }

    func testLosIndicadoresDeHoyDicenCadaTipoDeDatoDeUnaSolaForma() {
        func kpi(_ valor: Double, _ unidad: AdminUnidad) -> AdminKpi {
            AdminKpi(
                clave: "x", etiqueta: "x", valor: valor, anterior: nil, delta: nil, deltaPorcentaje: nil,
                unidad: unidad)
        }
        XCTAssertEqual(kpi(7400, .mxn).valorDePanel, "$7,400.00")
        XCTAssertEqual(kpi(2466.67, .mxn).valorDePanel, "$2,466.67")
        XCTAssertEqual(kpi(3, .conteo).valorDePanel, "3")
        XCTAssertEqual(kpi(100, .porcentaje).valorDePanel, "100 %")
        XCTAssertEqual(kpi(0, .porcentaje).valorDePanel, "0 %")
        XCTAssertEqual(kpi(0.2, .razon).valorDePanel, "20 %")
    }

    func testLasLineasDeComparacionDeHoyUsanElMismoFormatoDeDinero() {
        let ayer = AdminComparativo(
            nombre: "ayer", ventas: 1000, boletos: 10, ordenes: 4, variacionVentas: 12, variacionBoletos: 5)
        let lineas = AdminComparacion.lineas(ayer: ayer, semanaPasada: nil)
        XCTAssertEqual(lineas.count, 2)
        XCTAssertEqual(lineas[1].texto, "Ayer a esta hora: $1,000.00")
        // La variación no cambia: entero desde 10 %, un decimal debajo.
        XCTAssertEqual(lineas[0].texto, "▲ 12 % vs. ayer a esta hora")
    }

    func testElDineroDeLasDemasPantallasConservaSuRegla() {
        // Perfil y Eventos siguen diciendo «$1,500» a secas: la regla de Hoy no se mete en ellas.
        XCTAssertEqual(Formato.pesos(1500), "$1,500")
        let exacto = AdminKpi(
            clave: "x", etiqueta: "x", valor: 1500, anterior: nil, delta: nil, deltaPorcentaje: nil, unidad: .mxn)
        XCTAssertEqual(exacto.valorTexto(), "$1,500")
    }
}

// MARK: Cabecera de Hoy (ADM-R6-01, ADM-R3-05)

final class AdminR8CabeceraTests: XCTestCase {

    func testLaCabeceraSeFijaConLetraNormalYElTelefonoDePie() {
        XCTAssertTrue(AdminHoyR8.fijaLaCabecera(letraGrande: false, alturaCompacta: false))
    }

    func testConLetraGrandeOElTelefonoAcostadoLaCabeceraSeDesplaza() {
        XCTAssertFalse(AdminHoyR8.fijaLaCabecera(letraGrande: true, alturaCompacta: false))
        XCTAssertFalse(AdminHoyR8.fijaLaCabecera(letraGrande: false, alturaCompacta: true))
        XCTAssertFalse(AdminHoyR8.fijaLaCabecera(letraGrande: true, alturaCompacta: true))
    }

    func testElAireDeArribaEsMayorQueElDegradadoDeLaBarraDeEstado() {
        XCTAssertGreaterThan(AdminHoyR8.aireSuperior, AdminHoyR8.degradadoDelScrim)
    }

    /// ADM-R7-02: cada pieza que hace crecer la cabecera anclada tras el primer dibujo cambia la clave, y con ella el
    /// ScrollView se arma de nuevo arriba del todo.
    func testLaClaveDeLaCabeceraCambiaCuandoLlegaCadaPieza() {
        var claves: Set<String> = []
        for nombre in [false, true] {
            for organizacion in [false, true] {
                for enVivo in [false, true] {
                    claves.insert(
                        AdminHoyR8.claveDeLaCabecera(
                            tieneNombre: nombre, tieneOrganizacion: organizacion, tieneEstadoEnVivo: enVivo))
                }
            }
        }
        XCTAssertEqual(claves.count, 8, "ocho combinaciones, ocho claves distintas")
    }

    func testLaMismaCabeceraDaLaMismaClaveYNoReconstruyeElScroll() {
        let a = AdminHoyR8.claveDeLaCabecera(tieneNombre: true, tieneOrganizacion: true, tieneEstadoEnVivo: true)
        let b = AdminHoyR8.claveDeLaCabecera(tieneNombre: true, tieneOrganizacion: true, tieneEstadoEnVivo: true)
        XCTAssertEqual(a, b)
    }

    func testSoloConLaCabeceraAncladaElScrollCambiaDeIdentidad() {
        let sinOrganizacion = AdminHoyR8.claveDeLaCabecera(
            tieneNombre: true, tieneOrganizacion: false, tieneEstadoEnVivo: false)
        let conOrganizacion = AdminHoyR8.claveDeLaCabecera(
            tieneNombre: true, tieneOrganizacion: true, tieneEstadoEnVivo: false)
        XCTAssertNotEqual(
            AdminHoyR8.identidadDelScroll(cabeceraFija: true, clave: sinOrganizacion),
            AdminHoyR8.identidadDelScroll(cabeceraFija: true, clave: conOrganizacion))
        // Con letra grande o acostado la cabecera se desplaza con el contenido: la identidad no cambia nunca.
        XCTAssertEqual(
            AdminHoyR8.identidadDelScroll(cabeceraFija: false, clave: sinOrganizacion),
            AdminHoyR8.identidadDelScroll(cabeceraFija: false, clave: conOrganizacion))
    }

    func testLaTarjetaDeVendidoNoRepiteLosBoletosNiLasOrdenes() {
        XCTAssertFalse(AdminHoyR8.repiteConteoEnLaTarjeta)
    }

    // MARK: ADM-R7-02, tercer intento: la cabecera del teléfono se mide y el ScrollView reserva ese alto

    /// Solo el teléfono en vertical con letra normal mide la cabecera; la tableta (ancho regular) sigue anclada como estaba.
    func testSoloElTelefonoEnVerticalConLetraNormalMideLaCabecera() {
        XCTAssertEqual(
            AdminHoyR8.estiloDeLaCabecera(letraGrande: false, alturaCompacta: false, anchoCompacto: true), .medida)
        XCTAssertEqual(
            AdminHoyR8.estiloDeLaCabecera(letraGrande: false, alturaCompacta: false, anchoCompacto: false), .anclada)
    }

    /// Letra grande y teléfono acostado: la cabecera se desplaza con el contenido, sea cual sea el ancho. Nada cambia ahí.
    func testConLetraGrandeOAcostadoLaCabeceraSigueLibreAunqueElAnchoSeaCompacto() {
        for anchoCompacto in [false, true] {
            XCTAssertEqual(
                AdminHoyR8.estiloDeLaCabecera(letraGrande: true, alturaCompacta: false, anchoCompacto: anchoCompacto),
                .libre)
            XCTAssertEqual(
                AdminHoyR8.estiloDeLaCabecera(letraGrande: false, alturaCompacta: true, anchoCompacto: anchoCompacto),
                .libre)
            XCTAssertEqual(
                AdminHoyR8.estiloDeLaCabecera(letraGrande: true, alturaCompacta: true, anchoCompacto: anchoCompacto),
                .libre)
        }
    }

    /// El estilo libre es exactamente «la cabecera no se fija»: lo mismo que decía `fijaLaCabecera`.
    func testElEstiloLibreCoincideConLaCabeceraQueNoSeFija() {
        for letraGrande in [false, true] {
            for alturaCompacta in [false, true] {
                for anchoCompacto in [false, true] {
                    let estilo = AdminHoyR8.estiloDeLaCabecera(
                        letraGrande: letraGrande, alturaCompacta: alturaCompacta, anchoCompacto: anchoCompacto)
                    XCTAssertEqual(
                        estilo == .libre,
                        !AdminHoyR8.fijaLaCabecera(letraGrande: letraGrande, alturaCompacta: alturaCompacta))
                }
            }
        }
    }

    /// Sin cabecera medida (anclada o libre) el ScrollView no reserva nada, tenga la medida que tenga guardada.
    func testSinCabeceraMedidaNoSeReservaNada() {
        for medido in [0, 70, 118, 400] as [CGFloat] {
            XCTAssertEqual(AdminHoyR8.altoReservado(medido: medido, estilo: .libre), 0)
            XCTAssertEqual(AdminHoyR8.altoReservado(medido: medido, estilo: .anclada), 0)
        }
    }

    /// Con la cabecera medida se reserva exactamente lo medido; mientras no hay medida (o es inválida) el mínimo, nunca un
    /// número negativo ni NaN.
    func testLaReservaEsLoMedidoOElMinimoYNuncaNegativaNiNaN() {
        XCTAssertEqual(AdminHoyR8.altoReservado(medido: 118, estilo: .medida), 118)
        XCTAssertEqual(AdminHoyR8.altoReservado(medido: 130.5, estilo: .medida), 130.5)
        for invalido in [0, -5, -0.0, CGFloat.nan, CGFloat.infinity, -CGFloat.infinity] as [CGFloat] {
            let reservado = AdminHoyR8.altoReservado(medido: invalido, estilo: .medida)
            XCTAssertEqual(reservado, AdminHoyR8.altoMinimoDeLaCabecera)
            XCTAssertFalse(reservado.isNaN)
            XCTAssertGreaterThan(reservado, 0)
        }
    }

    /// El mínimo es lo menos que puede medir la cabecera: el botón «Buscar» (48 pt), el aire de arriba y el de abajo.
    func testElMinimoDeLaCabeceraEsLoMenosQuePuedeMedir() {
        XCTAssertEqual(AdminHoyR8.altoMinimoDeLaCabecera, Alto.toque + AdminHoyR8.aireSuperior + Esp.s)
    }

    /// Sin ciclos de layout: una variación menor al umbral, o una medida inválida, no cambia la reserva.
    func testLaMedidaIgnoraVariacionesMenoresAlUmbralYLasInvalidas() {
        XCTAssertFalse(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: 118))
        XCTAssertFalse(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: 118.3))
        XCTAssertFalse(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: 117.8))
        XCTAssertTrue(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: 118.5))
        XCTAssertTrue(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: 155))
        XCTAssertTrue(AdminHoyR8.debeActualizarLaMedida(actual: 0, nueva: 118))
        XCTAssertTrue(AdminHoyR8.debeActualizarLaMedida(actual: .nan, nueva: 118))
        XCTAssertFalse(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: .nan))
        XCTAssertFalse(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: .infinity))
        XCTAssertFalse(AdminHoyR8.debeActualizarLaMedida(actual: 118, nueva: -10))
        XCTAssertGreaterThan(AdminHoyR8.umbralDeLaMedida, 0)
    }
}

// MARK: Raya de «lo que debería ir» (ADM-R6-02)

final class AdminR8RayaTests: XCTestCase {

    private func ficha(
        vendidos: Int?, riesgo: AdminNivelRiesgo?, esperado: Double?, id: String = "e1"
    ) -> AdminEventoFicha {
        AdminEventoFicha(
            id: id, titulo: "Evento", estado: "PUBLISHED", inicia: nil, recinto: nil, ciudad: nil,
            capacidad: 100, capacidadEsDeVenta: true, vendidos: vendidos, disponibles: nil, ocupacion: nil,
            ingresos: nil, riesgo: riesgo, ritmoReal: nil, ritmoEsperado: esperado, diasParaEvento: nil,
            ordenesRegistradas: nil)
    }

    func testLaRayaSoloSeDibujaSiDiceAlgo() {
        XCTAssertFalse(AdminRayaR8.seDibuja(esperado: nil))
        XCTAssertFalse(AdminRayaR8.seDibuja(esperado: 0))
        XCTAssertFalse(AdminRayaR8.seDibuja(esperado: 0.01))
        XCTAssertFalse(AdminRayaR8.seDibuja(esperado: Double.nan))
        XCTAssertTrue(AdminRayaR8.seDibuja(esperado: 0.02))
        XCTAssertTrue(AdminRayaR8.seDibuja(esperado: 1))
    }

    func testLaRayaNuncaSeSaleDeLaBarra() {
        XCTAssertEqual(AdminRayaR8.centroX(esperado: 0.5, ancho: 200), 100, accuracy: 0.001)
        let mitad: CGFloat = AdminRayaR8.grosorTotal / 2
        XCTAssertEqual(AdminRayaR8.centroX(esperado: 1, ancho: 200), 200 - mitad, accuracy: 0.001)
        XCTAssertEqual(AdminRayaR8.centroX(esperado: 0.011, ancho: 100), mitad, accuracy: 0.001)
        XCTAssertEqual(AdminRayaR8.centroX(esperado: 3, ancho: 200), 200 - mitad, accuracy: 0.001)
    }

    func testLaRayaSeVeSobreElRellenoLaPistaYLaTarjetaEnLasDosPieles() {
        let pieles: [Piel] = [Pieles.admin, Pieles.adminOscuro]
        for piel in pieles {
            let rellenos: [UInt32] = [piel.hex.exito, piel.hex.aviso, piel.hex.peligro, piel.hex.acento]
            for relleno in rellenos {
                let colores = AdminRayaR8.colores(
                    relleno: relleno, pista: piel.hex.borde, superficie: piel.hex.superficie)
                XCTAssertNotEqual(colores.linea, colores.contorno)
                // La línea y su contorno son blanco y negro: en cada fondo, uno de los dos contrasta por lo menos 3:1.
                let fondos: [UInt32] = [relleno, piel.hex.borde, piel.hex.superficie]
                for fondo in fondos {
                    let mejor: Double = max(
                        contrasteWcag(colores.linea, fondo), contrasteWcag(colores.contorno, fondo))
                    XCTAssertGreaterThanOrEqual(mejor, 3.0)
                }
                // Y la raya con su contorno se separa de sí misma.
                XCTAssertGreaterThanOrEqual(contrasteWcag(colores.linea, colores.contorno), 7.0)
            }
        }
    }

    func testLaNotaDeLaRayaSoloSaleSiAlgunaBarraLaDibuja() {
        // Sin ventas, sin semáforo o con ritmo esperado en 0: ninguna raya, ninguna nota.
        XCTAssertFalse(AdminRayaR8.hayRaya(fichas: []))
        XCTAssertFalse(AdminRayaR8.hayRaya(fichas: [ficha(vendidos: nil, riesgo: .alCorriente, esperado: 0.5)]))
        XCTAssertFalse(AdminRayaR8.hayRaya(fichas: [ficha(vendidos: 10, riesgo: nil, esperado: 0.5)]))
        XCTAssertFalse(AdminRayaR8.hayRaya(fichas: [ficha(vendidos: 10, riesgo: .vigilar, esperado: 0)]))
        XCTAssertFalse(AdminRayaR8.hayRaya(fichas: [ficha(vendidos: 10, riesgo: .vigilar, esperado: nil)]))
        // Con una sola que la dibuje basta.
        let conRaya = ficha(vendidos: 10, riesgo: .enRiesgo, esperado: 0.4, id: "e2")
        XCTAssertTrue(AdminRayaR8.hayRaya(fichas: [ficha(vendidos: nil, riesgo: nil, esperado: nil), conRaya]))
    }
}

// MARK: Tableta (ADM-R6-03)

final class AdminR8TabletaTests: XCTestCase {

    func testElIPadVerticalYaVaEnDosPanelesEnEventosYEnOrdenes() {
        let anchos: [CGFloat] = [744, 768, 820, 834, 1024]
        for ancho in anchos {
            XCTAssertTrue(AdminTabletaR8.usaDosPaneles(destino: .eventos, ancho: ancho, alto: 1100), "ancho \(ancho)")
            XCTAssertTrue(AdminTabletaR8.usaDosPaneles(destino: .ordenes, ancho: ancho, alto: 1100), "ancho \(ancho)")
        }
    }

    func testHoyYPerfilSiguenEnUnaColumna() {
        XCTAssertFalse(AdminTabletaR8.usaDosPaneles(destino: .hoy, ancho: 1180, alto: 820))
        XCTAssertFalse(AdminTabletaR8.usaDosPaneles(destino: .perfil, ancho: 1180, alto: 820))
    }

    func testUnTelefonoNuncaVaEnDosPaneles() {
        XCTAssertFalse(AdminTabletaR8.usaDosPaneles(destino: .ordenes, ancho: 430, alto: 932))
        // Acostado (932 x 430): el alto no alcanza.
        XCTAssertFalse(AdminTabletaR8.usaDosPaneles(destino: .ordenes, ancho: 932, alto: 430))
        XCTAssertFalse(AdminTabletaR8.usaDosPaneles(destino: .eventos, ancho: 844, alto: 390))
    }

    func testLaListaCedeAnchoYElDetalleNoQuedaAngosto() {
        // iPad horizontal: la lista llega a su máximo de siempre.
        XCTAssertEqual(AdminTabletaR8.anchoLista(anchoVentana: 1180), AdminDisposicion.anchoLista)
        XCTAssertEqual(AdminTabletaR8.anchoLista(anchoVentana: 1024), AdminDisposicion.anchoLista)
        // iPad vertical: la lista cede para que el detalle tenga ≈ 360 pt.
        XCTAssertEqual(AdminTabletaR8.anchoLista(anchoVentana: 820), 363, accuracy: 0.001)
        XCTAssertEqual(AdminTabletaR8.anchoDetalle(anchoVentana: 820), 360, accuracy: 0.001)
        // El iPad más angosto: lista en su mínimo y el detalle con lo que queda.
        XCTAssertEqual(AdminTabletaR8.anchoLista(anchoVentana: 744), AdminTabletaR8.anchoMinLista, accuracy: 0.001)
        let anchos: [CGFloat] = [744, 768, 820, 834, 1024, 1180, 1366]
        for ancho in anchos {
            XCTAssertGreaterThanOrEqual(AdminTabletaR8.anchoDetalle(anchoVentana: ancho), 340, "ancho \(ancho)")
            XCTAssertLessThanOrEqual(AdminTabletaR8.anchoLista(anchoVentana: ancho), AdminDisposicion.anchoLista)
            XCTAssertGreaterThanOrEqual(AdminTabletaR8.anchoLista(anchoVentana: ancho), AdminTabletaR8.anchoMinLista)
        }
    }

    func testLaLetraDeTabletaBajaDeXxLargeNoMas() {
        XCTAssertEqual(AdminTabletaR8.tamanoMinimo(ancho: 820, claseRegular: true), DynamicTypeSize.xxLarge)
        XCTAssertEqual(AdminTabletaR8.tamanoMinimo(ancho: 1180, claseRegular: true), DynamicTypeSize.xxLarge)
        // Teléfono o ventana angosta: sin mínimo.
        XCTAssertEqual(AdminTabletaR8.tamanoMinimo(ancho: 390, claseRegular: false), DynamicTypeSize.xSmall)
        XCTAssertEqual(AdminTabletaR8.tamanoMinimo(ancho: 500, claseRegular: true), DynamicTypeSize.xSmall)
        // El texto más chico de la app (12 pt) llega a ≈ 14.9 pt, y no se llama «letra grande» (las tarjetas no se apilan).
        let escala: CGFloat = Adaptable.escalaDeLetra(DynamicTypeSize.xxLarge)
        XCTAssertGreaterThanOrEqual(12 * escala, 14.5)
        XCTAssertFalse(Adaptable.esLetraGrande(DynamicTypeSize.xxLarge))
    }
}

// MARK: Chips y búsqueda de Órdenes (ADM-R6-05, ADM-R4-07, ADM-R3-09)

final class AdminR8ChipsYBusquedaTests: XCTestCase {

    func testLosChipsSeEnvuelvenEnTableta() {
        XCTAssertEqual(AdminChipsR8.modo(ancho: 820, letraGrande: false), AdminChipsR8.Modo.envolver)
        XCTAssertEqual(AdminChipsR8.modo(ancho: 600, letraGrande: false), AdminChipsR8.Modo.envolver)
        // Con letra grande en una tableta ancha también caben todos envueltos.
        XCTAssertEqual(AdminChipsR8.modo(ancho: 820, letraGrande: true), AdminChipsR8.Modo.envolver)
    }

    /// ADM-R4-07: con letra grande en el teléfono los estados van en un solo botón con menú (antes, envueltos, ocupaban más
    /// de la mitad de la pantalla).
    func testConLetraGrandeEnElTelefonoLosEstadosVanEnUnMenu() {
        XCTAssertEqual(AdminChipsR8.modo(ancho: 390, letraGrande: true), AdminChipsR8.Modo.menu)
        XCTAssertEqual(AdminChipsR8.modo(ancho: 320, letraGrande: true), AdminChipsR8.Modo.menu)
        XCTAssertEqual(AdminChipsR8.modo(ancho: 599, letraGrande: true), AdminChipsR8.Modo.menu)
    }

    /// ADM-R8-04: «Buscar en todo el historial» (13 pt, subrayado) conserva su aspecto pero su área táctil es de 48 pt de
    /// alto (`AdminFranjaPeriodo.enlace` usa `Alto.toque`), por encima del mínimo de 44 pt de Apple.
    func testElEnlaceDelHistorialTieneAreaTactilDeAlMenos44() {
        XCTAssertGreaterThanOrEqual(Alto.toque, 44)
        XCTAssertEqual(AdminPeriodoOrdenes.botonAmpliar, "Buscar en todo el historial")
    }

    func testElMenuDiceCualEstadoEstaPuesto() {
        XCTAssertEqual(AdminChipsR8.tituloDelMenu(filtro: .todas), "Estado: Todas")
        XCTAssertEqual(AdminChipsR8.tituloDelMenu(filtro: .completadas), "Estado: Completadas")
        XCTAssertEqual(AdminChipsR8.tituloDelMenu(filtro: .reembolsoParcial), "Estado: Reembolso parcial")
    }

    func testElMenuTrae8EstadosYNingunoSeRepite() {
        let ids: [String] = AdminFiltroEstado.allCases.map { (f: AdminFiltroEstado) -> String in f.id }
        XCTAssertEqual(ids.count, 8)
        XCTAssertEqual(Set(ids).count, 8)
    }

    func testEnUnTelefonoDePieLosChipsSeDeslizanConPista() {
        XCTAssertEqual(AdminChipsR8.modo(ancho: 390, letraGrande: false), AdminChipsR8.Modo.desplazar)
        XCTAssertEqual(AdminChipsR8.modo(ancho: 599, letraGrande: false), AdminChipsR8.Modo.desplazar)
        // El desvanecido cabe dentro del margen de la pantalla: no tapa el filo del primer chip.
        XCTAssertLessThanOrEqual(AdminChipsR8.anchoDelDegradado, Esp.margen)
    }

    func testLaBusquedaSoloLlevaUnaXYSoloConTexto() {
        XCTAssertFalse(AdminBusquedaR8.muestraBorrar(texto: ""))
        XCTAssertTrue(AdminBusquedaR8.muestraBorrar(texto: "a"))
        XCTAssertTrue(AdminBusquedaR8.muestraBorrar(texto: "CI-ORD-0001"))
    }
}

// MARK: Tarjeta suelta, gráfica y partidas (ADM-R6-08, ADM-R5-06, ADM-R3-08)

final class AdminR8TarjetasYGraficaTests: XCTestCase {

    func testLaTarjetaQueVaSolaNoSeEstira() {
        XCTAssertFalse(AdminTarjetaR8.estiraAlto(cuantasEnLaFila: 1))
        XCTAssertTrue(AdminTarjetaR8.estiraAlto(cuantasEnLaFila: 2))
        XCTAssertTrue(AdminTarjetaR8.estiraAlto(cuantasEnLaFila: 3))
    }

    private func horas(_ valores: [Double], ahora: Int) -> [AdminPuntoGrafica] {
        valores.enumerated().map { (i: Int, v: Double) -> AdminPuntoGrafica in
            AdminPuntoGrafica(id: i, etiqueta: "\(i) h", valor: v, esUltimo: i == ahora)
        }
    }

    func testLaLeyendaDelHistogramaDiceDondeEstaAhoraYCualFueLaHoraMasFuerte() {
        let puntos = horas([0, 100, 2400, 300, 0], ahora: 3)
        let leyenda = AdminHistogramaR8.leyenda(puntos: puntos, idAhora: 3)
        XCTAssertEqual(leyenda.ahora, "Ahora · 3 h")
        XCTAssertEqual(leyenda.pico, "Lo más fuerte: 2 h · $2,400.00")
    }

    func testLaLeyendaCalladaSinMarcaOSinVentas() {
        let sinVentas = horas([0, 0, 0], ahora: 2)
        let leyenda = AdminHistogramaR8.leyenda(puntos: sinVentas, idAhora: nil)
        XCTAssertNil(leyenda.ahora)
        XCTAssertNil(leyenda.pico)
        // La marca de «ahora» que no existe en la lista no inventa texto.
        XCTAssertNil(AdminHistogramaR8.leyenda(puntos: sinVentas, idAhora: 99).ahora)
    }

    func testConEmpateLaHoraMasFuerteEsLaPrimera() {
        let puntos = horas([500, 500, 100], ahora: 2)
        XCTAssertEqual(AdminHistogramaR8.leyenda(puntos: puntos, idAhora: 2).pico, "Lo más fuerte: 0 h · $500.00")
    }

    func testElEjeDeLaGraficaSigueElOrdenDeLasHorasYNoElDeLaLineaDeAhora() {
        // ADM-R7-01: con «ahora» = 8 el eje debe ser 0, 1, 2… y no «8, 0, 1, 2…».
        let puntos = horas([0, 0, 0, 0, 5, 0, 0, 0, 9], ahora: 8)
        let dominio = AdminHistogramaR8.dominioDelEje(puntos: puntos)
        XCTAssertEqual(dominio, ["0", "1", "2", "3", "4", "5", "6", "7", "8"])
        XCTAssertEqual(dominio.first, "0")
        XCTAssertEqual(dominio.last, "8")
    }

    func testElEjeNoRepiteHorasNiSeAcomodaPorValor() {
        let repetidos: [AdminPuntoGrafica] = [
            AdminPuntoGrafica(id: 3, etiqueta: "3 h", valor: 1, esUltimo: false),
            AdminPuntoGrafica(id: 1, etiqueta: "1 h", valor: 9, esUltimo: false),
            AdminPuntoGrafica(id: 3, etiqueta: "3 h", valor: 2, esUltimo: true),
        ]
        XCTAssertEqual(AdminHistogramaR8.dominioDelEje(puntos: repetidos), ["3", "1"])
        XCTAssertEqual(AdminHistogramaR8.dominioDelEje(puntos: []), [])
    }

    func testLaLineaDeAhoraSoloSeDibujaSobreUnaBarraQueExiste() {
        let puntos = horas([1, 2, 3], ahora: 2)
        XCTAssertEqual(AdminHistogramaR8.marcaEnElEje(puntos: puntos, idAhora: 2), 2)
        XCTAssertNil(AdminHistogramaR8.marcaEnElEje(puntos: puntos, idAhora: 9))
        XCTAssertNil(AdminHistogramaR8.marcaEnElEje(puntos: puntos, idAhora: nil))
    }

    func testElTituloDeLaPartidaNoRepiteAdmisionGeneral() {
        XCTAssertEqual(AdminPartidaR8.titulo(cantidad: 1, tipoComprador: nil), "1 boleto")
        XCTAssertEqual(AdminPartidaR8.titulo(cantidad: 1, tipoComprador: "General"), "1 boleto")
        XCTAssertEqual(AdminPartidaR8.titulo(cantidad: 3, tipoComprador: " general "), "3 boletos")
        XCTAssertEqual(AdminPartidaR8.titulo(cantidad: 2, tipoComprador: "  "), "2 boletos")
        // Un tipo de verdad sí se dice.
        XCTAssertEqual(AdminPartidaR8.titulo(cantidad: 2, tipoComprador: "Adulto"), "2 × Adulto")
        XCTAssertEqual(AdminPartidaR8.titulo(cantidad: 1, tipoComprador: "INAPAM"), "1 × INAPAM")
    }
}

// MARK: Color de las zonas (ADM-R4-08)

final class AdminR8ColorZonaTests: XCTestCase {

    private func zonas() -> [PromotorZona] {
        [
            PromotorZona(id: "gen", nombre: "General", precio: 600, capacidad: 100, vendidos: 40, ingreso: 24000),
            PromotorZona(id: "pla", nombre: "Platea", precio: 1200, capacidad: 50, vendidos: 20, ingreso: 24000),
            PromotorZona(id: "vip", nombre: "VIP", precio: 2500, capacidad: 20, vendidos: 20, ingreso: 50000),
        ]
    }

    func testCadaPrecioDiferenteTieneSuPropioColor() {
        let colores = AdminColorZonaR8.colores(zonas: zonas(), superficie: Pieles.admin.hex.superficie)
        XCTAssertEqual(colores.count, 3)
        let distintos: Set<UInt32> = Set(colores.values)
        XCTAssertEqual(distintos.count, 3)
    }

    func testDosZonasDelMismoPrecioComparteColor() {
        var lista = zonas()
        lista.append(PromotorZona(id: "gen2", nombre: "General 2", precio: 600, capacidad: 10, vendidos: 1, ingreso: 600))
        let colores = AdminColorZonaR8.colores(zonas: lista, superficie: Pieles.admin.hex.superficie)
        XCTAssertEqual(colores["gen"], colores["gen2"])
    }

    func testLaBarraSeVeSobreLaTarjetaDeLasDosPieles() {
        let superficies: [UInt32] = [Pieles.admin.hex.superficie, Pieles.adminOscuro.hex.superficie]
        for superficie in superficies {
            let colores = AdminColorZonaR8.colores(zonas: zonas(), superficie: superficie)
            for (_, color) in colores {
                XCTAssertGreaterThanOrEqual(
                    contrasteWcag(color, superficie), AdminColorZonaR8.minimoDeBarra - 0.05)
            }
        }
    }

    func testSinZonasNoHayColores() {
        XCTAssertTrue(AdminColorZonaR8.colores(zonas: [], superficie: Pieles.admin.hex.superficie).isEmpty)
    }

    func testElColorDeUnaZonaSaleDelMismoTramoQueElDelMapa() {
        // Sobre fondo oscuro la paleta del mapa ya contrasta: el color es el del tramo, sin tocar.
        let lista = zonas()
        let superficie: UInt32 = 0x000000
        let tramos: [TramoPrecio] = ZonasMapa.tramosDePrecio(lista.map { (z: PromotorZona) -> Double in z.precio })
        let colores = AdminColorZonaR8.colores(zonas: lista, superficie: superficie)
        for zona in lista {
            let indice: Int = ZonasMapa.tramoDe(tramos, precio: zona.precio)
            XCTAssertEqual(colores[zona.id], tramos[indice].color)
        }
    }
}

// MARK: Hora de 12 horas y selector de eventos (ADM-R7-03, ADM-R7-04)

final class AdminR8HoraYSelectorTests: XCTestCase {

    func testLaFechaDeUnEventoLleva12HorasYNoVeinticuatro() {
        // 02:00 UTC del 20 de diciembre es el sábado 19 a las 8:00 p. m. en la Ciudad de México.
        let texto: String = AdminHoraR8.fechaEvento("2026-12-20T02:00:00.000Z")
        XCTAssertTrue(texto.hasPrefix("sáb 19 dic · 8:00"), texto)
        XCTAssertFalse(texto.contains("20:00"), texto)
    }

    func testUnaHoraDeLaTardeNoSeEscribeEnVeinticuatro() {
        // 19:44 UTC es la 1:44 p. m. en México.
        let texto: String = AdminHoraR8.fechaEvento("2026-12-19T19:44:00.000Z")
        XCTAssertTrue(texto.hasPrefix("sáb 19 dic · 1:44"), texto)
        XCTAssertFalse(texto.contains("13:44"), texto)
    }

    func testSinFechaNoSeEscribeNada() {
        XCTAssertEqual(AdminHoraR8.fechaEvento(nil), "")
        XCTAssertEqual(AdminHoraR8.fechaEvento("no es fecha"), "")
    }

    func testLaListaDeEventosUsaLaMismaHoraQueElDetalle() {
        let ahora: Date = Formato.fecha("2026-12-19T18:00:00.000Z") ?? Date()
        let lista: String = AdminFormato.fechaYCuando("2026-12-20T02:00:00.000Z", ahora: ahora)
        XCTAssertTrue(lista.contains("8:00"), lista)
        XCTAssertFalse(lista.contains("20:00"), lista)
        XCTAssertTrue(lista.hasSuffix(" · hoy"), lista)
    }

    func testConLetraGrandeProximosYAnterioresVanEnColumna() {
        XCTAssertTrue(AdminSelectorR8.enColumna(letraGrande: true))
        XCTAssertFalse(AdminSelectorR8.enColumna(letraGrande: false))
    }
}
