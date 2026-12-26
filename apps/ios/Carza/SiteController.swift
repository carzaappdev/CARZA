import AuthenticationServices
import EventKitUI
import QuickLook
import SafariServices
import UIKit
import WebKit

/// Carza's website in a window of the app, and around it what a page can't do by itself: a screen for no
/// connection, swiping back, pulling down to refresh, files, other sites, and what pages ask the app for.
final class SiteController: UIViewController {
    private static weak var main: SiteController?
    private static var start = Site.home

    /// The app's own window. Any other one is a page of Carza's shown over it.
    static func first() -> SiteController {
        let controller = SiteController(start)
        main = controller
        start = Site.home
        return controller
    }

    /// Opens one of Carza's pages in the app's own window, or has it start there when it isn't up yet.
    static func open(_ url: URL?) {
        guard let url, Site.owns(url) else { return }
        guard let main else {
            start = url
            return
        }
        main.answer(false)
        main.dismiss(animated: true)
        main.web.load(URLRequest(url: url))
    }

    private let web: WKWebView
    private let page: URL
    private var watching: [NSKeyValueObservation] = []
    private var statusBar = UIStatusBarStyle.default
    private var question: CheckedContinuation<Bool, Never>?
    private var signIn: ASWebAuthenticationSession?
    private var file: URL?

    private init(_ page: URL) {
        self.page = page
        let configuration = WKWebViewConfiguration()
        configuration.applicationNameForUserAgent = "CarzaApp/1"
        // As in Safari: a video plays in the page, and by itself only while it is muted.
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = .audio
        // A dealer's document opens once Carza has answered with its address, a moment after the tap.
        configuration.preferences.javaScriptCanOpenWindowsAutomatically = true
        web = WKWebView(frame: .zero, configuration: configuration)
        super.init(nibName: nil, bundle: nil)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.configuration.userContentController
            .addScriptMessageHandler(self, contentWorld: .page, name: "carza")
    }

    required init?(coder: NSCoder) { fatalError("Not from a storyboard.") }

    override var preferredStatusBarStyle: UIStatusBarStyle { statusBar }

    override func viewDidLoad() {
        super.viewDidLoad()
        // The launch screen's look, until the first page paints over it.
        view.backgroundColor = UIColor(named: "Background")
        let logo = UIImageView(image: UIImage(named: "Logo"))
        web.isOpaque = false
        web.backgroundColor = .clear
        for part in [logo, web] {
            part.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(part)
        }
        // Clear of the clock, the camera and the home bar, as a page is in Safari.
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            logo.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            logo.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            web.topAnchor.constraint(equalTo: safe.topAnchor),
            web.bottomAnchor.constraint(equalTo: safe.bottomAnchor),
            web.leadingAnchor.constraint(equalTo: safe.leadingAnchor),
            web.trailingAnchor.constraint(equalTo: safe.trailingAnchor),
        ])

        // Pulling down a page shown over the app's own window closes it instead.
        if self === Self.main {
            let refresh = UIRefreshControl()
            refresh.addAction(UIAction { [weak self] _ in self?.web.reload() }, for: .valueChanged)
            web.scrollView.refreshControl = refresh
        }
        watching = [
            web.observe(\.underPageBackgroundColor) { [weak self] web, _ in
                MainActor.assumeIsolated { self?.match(web.underPageBackgroundColor) }
            },
            // In the game thumbs rest on the edges of the screen and pull every way.
            web.observe(\.url) { web, _ in
                MainActor.assumeIsolated {
                    let playing = web.url?.path() == "/play"
                    web.allowsBackForwardNavigationGestures = !playing
                    web.scrollView.bounces = !playing
                }
            },
        ]
        web.load(URLRequest(url: page))
    }

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // A page shown over the app's own window is gone for good. The web view would keep it otherwise.
        guard isBeingDismissed else { return }
        answer(false)
        web.configuration.userContentController.removeAllScriptMessageHandlers()
    }

    /// The strips around the page take its colour, light or dark, and the clock on them stays readable.
    private func match(_ color: UIColor) {
        var (red, green, blue, alpha) = (CGFloat.zero, CGFloat.zero, CGFloat.zero, CGFloat.zero)
        guard color.getRed(&red, green: &green, blue: &blue, alpha: &alpha), alpha == 1 else { return }
        let dark = 0.3 * red + 0.6 * green + 0.1 * blue < 0.5
        view.backgroundColor = color
        web.scrollView.refreshControl?.tintColor = dark ? .lightGray : .darkGray
        statusBar = dark ? .lightContent : .darkContent
        setNeedsStatusBarAppearanceUpdate()
    }

    /// Whatever is on top of the page, to show the next thing over.
    private var top: UIViewController {
        var top: UIViewController = self
        while let next = top.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }

    /// A page that doesn't belong in this window: one of Carza's over it, another site in its own app if
    /// the phone has it (Maps, Instagram) or else in Safari's window, and a phone number or an email
    /// address in the phone's own app.
    private func leave(for url: URL) {
        switch url.scheme?.lowercased() {
        case _ where Site.owns(url):
            let over = SiteController(url)
            over.sheetPresentationController?.prefersGrabberVisible = true
            over.additionalSafeAreaInsets.top = 20 // the grabber's own strip
            top.present(over, animated: true)
        case "http", "https":
            UIApplication.shared.open(url, options: [.universalLinksOnly: true]) { [weak self] opened in
                if !opened { self?.top.present(SFSafariViewController(url: url), animated: true) }
            }
        case "tel", "mailto", "sms":
            UIApplication.shared.open(url)
        default:
            break
        }
    }

    private func failed(_ error: Error) {
        web.scrollView.refreshControl?.endRefreshing()
        // A page that was left for another one, or that turned out to be a file, didn't fail.
        let error = error as NSError
        guard error.domain == NSURLErrorDomain, error.code != NSURLErrorCancelled else { return }
        let failed = error.userInfo[NSURLErrorFailingURLErrorKey] as? URL ?? page

        var button = UIButton.Configuration.filled()
        button.title = "Try again"
        button.cornerStyle = .capsule
        button.baseBackgroundColor = .label
        button.baseForegroundColor = .systemBackground
        var screen = UIContentUnavailableConfiguration.empty()
        screen.image = UIImage(systemName: "wifi.slash")
        screen.text = "You’re offline"
        screen.secondaryText = "Carza needs a connection. Check your signal and try again."
        screen.button = button
        screen.buttonProperties.primaryAction = UIAction { [weak self] _ in
            self?.cover(with: .loading())
            self?.web.load(URLRequest(url: failed))
        }
        cover(with: screen)
    }

    private func cover(with screen: UIContentUnavailableConfiguration) {
        var screen = screen
        screen.background.backgroundColor = .systemBackground
        contentUnavailableConfiguration = screen
    }
}

// MARK: - Pages

extension SiteController: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        if action.shouldPerformDownload { return .download }
        // A frame on the page is the page's own business, and a new window comes to createWebViewWith.
        guard let url = action.request.url, action.targetFrame?.isMainFrame == true,
            !Site.owns(url), url.scheme != "about"
        else { return .allow }
        leave(for: url)
        return .cancel
    }

    func webView(
        _ webView: WKWebView, decidePolicyFor response: WKNavigationResponse
    ) async -> WKNavigationResponsePolicy {
        let disposition = (response.response as? HTTPURLResponse)?
            .value(forHTTPHeaderField: "Content-Disposition")
        let file = disposition?.lowercased().hasPrefix("attachment") == true
        return file || !response.canShowMIMEType ? .download : .allow
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        contentUnavailableConfiguration = nil
        web.scrollView.refreshControl?.endRefreshing()
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        web.isOpaque = true
    }

    func webView(
        _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        failed(error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error)
    }

    /// iOS took the page's memory back while Carza was in the background.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    func webView(
        _ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload
    ) {
        download.delegate = self
    }

    func webView(
        _ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload
    ) {
        download.delegate = self
    }
}

extension SiteController: WKUIDelegate {
    func webView(
        _ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
        for action: WKNavigationAction, windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = action.request.url { leave(for: url) }
        return nil
    }

    /// The page asks "Are you sure?", and stands still until it has an answer. A question that couldn't be
    /// asked, or that another page took the place of, is a no.
    func webView(
        _ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo
    ) async -> Bool {
        let panel = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        panel.addAction(
            UIAlertAction(title: "Cancel", style: .cancel) { [weak self] _ in self?.answer(false) })
        panel.addAction(UIAlertAction(title: "OK", style: .default) { [weak self] _ in self?.answer(true) })
        return await withCheckedContinuation { waiting in
            question = waiting
            top.present(panel, animated: true)
            if panel.presentingViewController == nil { answer(false) }
        }
    }

    private func answer(_ yes: Bool) {
        question?.resume(returning: yes)
        question = nil
    }
}

// MARK: - Files

/// "Download your data" or a spreadsheet: iOS shows the file, with its own ways to keep it or send it on.
/// An event for the calendar goes there.
extension SiteController: WKDownloadDelegate, QLPreviewControllerDataSource, QLPreviewControllerDelegate,
    EKEventEditViewDelegate
{
    func download(
        _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String
    ) async -> URL? {
        let folder = URL.temporaryDirectory.appending(path: UUID().uuidString)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        file = folder.appending(path: suggestedFilename)
        return file
    }

    func downloadDidFinish(_ download: WKDownload) {
        if let file, file.pathExtension == "ics", let event = EKEventEditViewController.adding(file) {
            deleteFile()
            event.editViewDelegate = self
            top.present(event, animated: true)
            return
        }
        let preview = QLPreviewController()
        preview.dataSource = self
        preview.delegate = self
        top.present(preview, animated: true)
    }

    func eventEditViewController(
        _ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction
    ) {
        controller.dismiss(animated: true)
    }

    func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
        let notice = UIAlertController(
            title: nil, message: "Couldn’t download the file. Try again.", preferredStyle: .alert)
        notice.addAction(UIAlertAction(title: "OK", style: .default))
        top.present(notice, animated: true)
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { file == nil ? 0 : 1 }

    func previewController(
        _ controller: QLPreviewController, previewItemAt index: Int
    ) -> QLPreviewItem {
        file! as NSURL
    }

    func previewControllerDidDismiss(_ controller: QLPreviewController) { deleteFile() }

    private func deleteFile() {
        if let file { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        file = nil
    }
}

// MARK: - What pages ask the app for

/// The other side of apps/web/src/lib/iphone-app.ts.
extension SiteController: WKScriptMessageHandlerWithReply {
    func userContentController(
        _ controller: WKUserContentController, didReceive message: WKScriptMessage
    ) async -> (Any?, String?) {
        // Never what another site shows in a frame on one of Carza's pages. It goes by who asks: the
        // window's own address can be that of the page it is on its way to.
        let asker = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame,
            let site = URL(string: "\(asker.protocol)://\(asker.host)"), Site.owns(site),
            let request = message.body as? [String: String]
        else { return (nil, "Only Carza’s own pages can ask.") }

        switch request["do"] {
        case "alerts": return (await Alerts.shared.status(), nil)
        case "alerts-on": return (await Alerts.shared.status(asking: true), nil)
        case "alerts-off": Alerts.shared.turnOff()
        case "tap": UIImpactFeedbackGenerator(style: .light).impactOccurred()
        case "sign-in":
            guard let url = URL(string: request["url"] ?? ""), url.scheme == "https" else { break }
            await signIn(at: url)
        case "look":
            let hands = (web.gestureRecognizers ?? []).map { "\(type(of: $0)) \($0.isEnabled)" }
            return (
                "LOOKSTATE back \(web.canGoBack) gestures \(web.allowsBackForwardNavigationGestures) \(hands)", nil
            )
        default: return (nil, "This version of the app can’t do that.")
        }
        return (nil, nil)
    }
}

extension SiteController: ASWebAuthenticationPresentationContextProviding {
    /// Google and Apple ask for the password on pages of their own, which belong in iOS's sign-in window:
    /// Google refuses any other. They come back to /auth/callback, which has to load in this one, because
    /// it holds the other half of the exchange. iOS hands the address over only when Carza's site names
    /// this app as its own (/.well-known/apple-app-site-association).
    private func signIn(at url: URL) async {
        let back = await withCheckedContinuation { (back: CheckedContinuation<URL?, Never>) in
            let session = ASWebAuthenticationSession(
                url: url, callback: .https(host: Site.home.host()!, path: "/auth/callback")
            ) { url, _ in back.resume(returning: url) }
            session.presentationContextProvider = self
            signIn = session
            session.start()
        }
        signIn = nil
        if let back { web.load(URLRequest(url: back)) }
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        view.window!
    }
}
