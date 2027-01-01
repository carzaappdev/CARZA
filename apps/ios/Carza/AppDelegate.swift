import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        return true
    }

    func application(
        _ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data
    ) {
        Alerts.shared.answer(token)
    }

    func application(
        _ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error
    ) {
        Alerts.shared.answer(nil)
    }

    /// An alert that comes while Carza is open shows all the same.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler show: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        show([.banner, .list, .sound])
    }

    /// A tap on an alert opens the page it is about.
    func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler done: @escaping () -> Void
    ) {
        let page = response.notification.request.content.userInfo["url"] as? String
        SiteController.open(URL(string: page ?? "/notifications", relativeTo: Site.home)?.absoluteURL)
        done()
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene, willConnectTo session: UISceneSession, options: UIScene.ConnectionOptions
    ) {
        guard let scene = scene as? UIWindowScene else { return }
        options.userActivities.forEach { SiteController.open($0.webpageURL) }
        window = UIWindow(windowScene: scene)
        window?.rootViewController = SiteController.first()
        window?.makeKeyAndVisible()
    }

    /// A link to Carza, tapped in another app.
    func scene(_ scene: UIScene, continue activity: NSUserActivity) {
        SiteController.open(activity.webpageURL)
    }
}
