import UIKit
import UserNotifications

/// This phone's alerts: whether the member allows them, and the token Apple delivers them by. The website
/// keeps the token with the member's account, so who gets which alerts is decided there, as for browsers.
@MainActor
final class Alerts {
    static let shared = Alerts()

    private let center = UNUserNotificationCenter.current()
    private var token: String?
    private var waiting: [CheckedContinuation<Void, Never>] = []

    /// Where this phone stands, in the words browsers use. `asking`: from a tap on "Turn on". Otherwise
    /// nobody is asked anything, and a phone whose alerts are off stays off.
    func status(asking: Bool = false) async -> [String: Any] {
        if asking { _ = try? await center.requestAuthorization(options: [.alert, .sound]) }
        let permission: String
        switch await center.notificationSettings().authorizationStatus {
        case .notDetermined: permission = "default"
        case .denied: permission = "denied"
        default: permission = "granted"
        }
        var status: [String: Any] = ["permission": permission]
        if permission == "granted", asking || UIApplication.shared.isRegisteredForRemoteNotifications {
            await register()
            status["token"] = token
        }
        return status
    }

    /// No more alerts here, and none left on the lock screen for whoever uses this phone next.
    func turnOff() {
        UIApplication.shared.unregisterForRemoteNotifications()
        center.removeAllDeliveredNotifications()
        token = nil
    }

    /// What Apple answered: the token, or nothing.
    func answer(_ data: Data?) {
        if let data { token = data.map { String(format: "%02x", $0) }.joined() }
        waiting.forEach { $0.resume() }
        waiting = []
    }

    private func register() async {
        if token != nil { return }
        await withCheckedContinuation { answered in
            waiting.append(answered)
            UIApplication.shared.registerForRemoteNotifications()
            // Without a connection iOS says nothing at all until there is one.
            DispatchQueue.main.asyncAfter(deadline: .now() + 10) { self.answer(nil) }
        }
    }
}
