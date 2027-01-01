import Foundation

/// The website the app shows.
enum Site {
    static let home: URL = {
        #if DEBUG
        // The tests bring a small site of their own (CarzaUITests/StandIn.swift).
        if let address = ProcessInfo.processInfo.environment["CARZA_SITE"] { return URL(string: address)! }
        #endif
        return URL(string: "https://www.carzaapp.com/")!
    }()

    /// Carza's own pages stay in the app. Everything else is another site's.
    static func owns(_ url: URL) -> Bool {
        url.scheme == home.scheme && (url.host() == home.host() || url.host() == "carzaapp.com")
    }
}
