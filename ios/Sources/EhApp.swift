import SwiftUI
import UIKit
import WebKit

@main
struct EhViewerApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
                .preferredColorScheme(.dark)
                .background(Color.black)
        }
    }
}

struct ContentView: UIViewRepresentable {
    func makeCoordinator() -> WebCoordinator { WebCoordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let coord = context.coordinator
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(coord, forURLScheme: WebCoordinator.scheme)
        config.userContentController.add(coord, name: "ehapi")
        config.userContentController.add(coord, name: "ehstorage")
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        config.websiteDataStore = .default()
        config.allowsInlineMediaPlayback = true
        coord.installScripts(into: config.userContentController)

        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = coord
        webView.uiDelegate = coord
        webView.isOpaque = false
        webView.backgroundColor = UIColor(red: 0.059, green: 0.067, blue: 0.082, alpha: 1)
        webView.scrollView.backgroundColor = UIColor(red: 0.059, green: 0.067, blue: 0.082, alpha: 1)
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.allowsBackForwardNavigationGestures = false
        webView.scrollView.bounces = true
        coord.webView = webView
        coord.loadApp()
        return webView
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}
