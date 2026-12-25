import SwiftUI
import WebKit

/// Términos de uso y aviso de privacidad en una pantalla de la app. El texto vive en la tienda (uno solo para web, Android e iPhone);
/// aquí solo se abren esas dos páginas. Gemela de `ui/comun/PaginaLegalActivity.kt` de Android.
struct PaginaLegalView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var pagina: PaginaLegal
    @State private var estado: Estado = .cargando
    @State private var intento = 0

    enum Estado { case cargando, lista, fallo }

    init(_ pagina: PaginaLegal) { _pagina = State(initialValue: pagina) }

    var body: some View {
        let c: V4Colores = piel.v4
        NavigationStack {
            ZStack {
                c.bg.ignoresSafeArea()
                if estado == .fallo {
                    V4EstadoError(mensaje: "No pudimos abrir el documento. Revisa tu conexión.") {
                        estado = .cargando
                        intento += 1
                    }
                } else {
                    PaginaLegalWeb(inicio: pagina.url, estado: $estado, pagina: $pagina)
                        .id(intento)
                        .opacity(estado == .lista ? 1 : 0)
                        .ignoresSafeArea(edges: .bottom)
                    if estado == .cargando { ProgressView().tint(c.tx) }
                }
            }
            .navigationTitle(pagina.titulo)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Listo") { cerrar() }.foregroundStyle(c.tx)
                }
            }
        }
    }
}

private struct PaginaLegalWeb: UIViewRepresentable {
    let inicio: URL
    @Binding var estado: PaginaLegalView.Estado
    @Binding var pagina: PaginaLegal

    /// Deja solo el documento: sin el menú ni el pie de la tienda, y los enlaces a otras páginas quedan como texto.
    static let soloElDocumento = """
    (function(){var s=document.createElement('style');s.textContent=
    '.app-shell>:not(.app-shell__content),.app-shell__content>:not(main),main>nav[aria-label="Ruta de navegación"]{display:none!important}'+
    'main a:not([href^="#"]):not([href^="/terminos"]):not([href^="/privacidad"]):not([href^="mailto:"]):not([href^="tel:"])'+
    '{pointer-events:none;color:inherit;text-decoration:none}';document.head.appendChild(s)})()
    """

    func makeCoordinator() -> Coordinador { Coordinador(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(
            WKUserScript(source: Self.soloElDocumento, injectionTime: .atDocumentEnd, forMainFrameOnly: true)
        )
        let vista = WKWebView(frame: .zero, configuration: config)
        vista.isOpaque = false
        vista.backgroundColor = .clear
        vista.allowsBackForwardNavigationGestures = true
        vista.allowsLinkPreview = false
        vista.navigationDelegate = context.coordinator
        context.coordinator.observar(vista)
        vista.load(URLRequest(url: inicio))
        return vista
    }

    func updateUIView(_ vista: WKWebView, context: Context) { context.coordinator.padre = self }

    static func dismantleUIView(_ vista: WKWebView, coordinator: Coordinador) {
        coordinator.observacion = nil
        vista.navigationDelegate = nil
        vista.stopLoading()
    }

    final class Coordinador: NSObject, WKNavigationDelegate {
        var padre: PaginaLegalWeb
        var observacion: NSKeyValueObservation?

        init(_ padre: PaginaLegalWeb) { self.padre = padre }

        /// La tienda cambia de página sin recargar: el título sigue a la dirección.
        func observar(_ vista: WKWebView) {
            observacion = vista.observe(\.url) { [weak self] vista, _ in
                DispatchQueue.main.async {
                    guard let self, let url = vista.url, let nueva = PaginaLegal.de(url), nueva != self.padre.pagina else { return }
                    self.padre.pagina = nueva
                }
            }
        }

        func webView(_ webView: WKWebView, decidePolicyFor accion: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = accion.request.url else { return decisionHandler(.cancel) }
            if url.scheme == "mailto" || url.scheme == "tel" {
                UIApplication.shared.open(url)
                return decisionHandler(.cancel)
            }
            decisionHandler(PaginaLegal.de(url) == nil ? .cancel : .allow)
        }

        func webView(_ webView: WKWebView, decidePolicyFor respuesta: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
            let codigo = (respuesta.response as? HTTPURLResponse)?.statusCode ?? 200
            if codigo >= 400 {
                fallar()
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            if padre.estado == .cargando { padre.estado = .lista }
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            // Un enlace que no se abre (correo, otro sitio) también avisa por aquí: con el documento ya a la vista no es un fallo.
            if padre.estado == .cargando { fallar() }
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { fallar() }

        private func fallar() { padre.estado = .fallo }
    }
}

/// El crédito de una foto (hay licencias que lo exigen). Al tocarlo abre una ficha con el crédito completo y la dirección de la fuente
/// como texto que se puede copiar: no saca a la persona de la app. Sin dirección, es solo el texto.
struct CreditoDeFoto<Etiqueta: View>: View {
    @Environment(\.piel) private var piel
    let credito: String
    let fuente: URL
    @ViewBuilder let etiqueta: () -> Etiqueta
    @State private var abierto = false

    var body: some View {
        Button { abierto = true } label: { etiqueta() }
            .buttonStyle(.plain)
            .accessibilityHint("Muestra el crédito completo")
            .sheet(isPresented: $abierto) { ficha }
    }

    private var ficha: some View {
        let c: V4Colores = piel.v4
        return ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                Text("Crédito de la imagen")
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
                Text(credito).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                Text(verbatim: fuente.absoluteString).font(V4Rol.meta.font).foregroundStyle(c.tx2).textSelection(.enabled)
                V4Boton(titulo: "Listo", estilo: .principal, alto: 56) { abierto = false }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.vertical, V4Espacio.s8)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .scrollBounceBehavior(.basedOnSize)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(c.bg)
    }
}
