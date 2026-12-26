import XCTest

/// One-off: which swipe goes back, in the app and in Safari, and pictures of the real site as a visitor sees
/// it in the app. Taken out again.
final class Look: XCTestCase {
    private let app = XCUIApplication()

    func testSwipes() throws {
        let site = StandIn()
        app.launchEnvironment["CARZA_SITE"] = StandIn.address
        try site.open()
        let ways: [(String, CGFloat, TimeInterval, XCUIGestureVelocity)] = [
            ("off the screen", -0.01, 0, .default), ("edge no hold fast", 0, 0, .fast),
            ("edge held 0.5", 0.005, 0.5, .default), ("from inside", 0.25, 0, .default),
        ]
        for (name, x, held, speed) in ways {
            app.launch()
            guard wait(app.links["Next page"]) else { continue }
            app.links["Next page"].tap()
            _ = wait(app.staticTexts["The next page"])
            Thread.sleep(forTimeInterval: 2)
            if x < 0 {
                for text in app.staticTexts.allElementsBoundByIndex where text.label.contains("LOOKSTATE") {
                    print(text.label)
                }
            }
            swipe(app, from: x, held: held, speed: speed)
            print("LOOKSWIPE app:", name, app.links["Next page"].waitForExistence(timeout: 8) ? "back" : "stayed")
        }

        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        for (name, x, held, speed) in ways {
            XCUIDevice.shared.system.open(URL(string: StandIn.address)!)
            guard wait(safari.links["Next page"]) else {
                shot("c-safari-lost", after: 0)
                break
            }
            safari.links["Next page"].tap()
            _ = wait(safari.staticTexts["The next page"])
            Thread.sleep(forTimeInterval: 2)
            swipe(safari, from: x, held: held, speed: speed)
            let back = safari.links["Next page"].waitForExistence(timeout: 8)
            print("LOOKSWIPE safari:", name, back ? "back" : "stayed")
        }
        shot("c-safari", after: 1)
        site.close()
    }

    func testRealSite() {
        app.launch()
        guard wait(app.popUpButtons["Tap to START"]) else { return lost("n-lost") }
        shot("n-start", after: 1)
        app.popUpButtons["Tap to START"].tap()
        shot("o-sign-in", after: 6)
        let policy = app.links["Privacy Policy"].firstMatch
        if policy.exists {
            policy.tap()
            shot("o-policy", after: 8)
            app.swipeDown(velocity: .fast)
            Thread.sleep(forTimeInterval: 2)
        }
        let guest = app.descendants(matching: .any)["Browse as guest"].firstMatch
        guard wait(guest) else { return lost("p-lost") }
        guest.tap()
        shot("p-community", after: 12)
        for (name, label) in [
            ("q-marketplace", "Marketplace"), ("r-events", "Events"), ("s-game", "Coastal Drive"),
        ] {
            let tab = app.links[label].firstMatch
            print("LOOKTAB", label, tab.exists, tab.exists && tab.isHittable)
            if tab.exists { tab.tap() }
            shot(name, after: 10)
        }
        XCUIDevice.shared.orientation = .landscapeLeft
        shot("t-game-side", after: 5)
        XCUIDevice.shared.orientation = .portrait
        print("LOOKTREE", app.debugDescription)
    }

    private func wait(_ element: XCUIElement) -> Bool { element.waitForExistence(timeout: 60) }

    private func lost(_ name: String) {
        shot(name, after: 0)
        print("LOOKTREE", app.debugDescription)
        XCTFail(name)
    }

    private func swipe(
        _ app: XCUIApplication, from x: CGFloat, held: TimeInterval, speed: XCUIGestureVelocity
    ) {
        app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.5)).press(
            forDuration: held, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.95, dy: 0.5)),
            withVelocity: speed, thenHoldForDuration: 0)
    }

    private func shot(_ name: String, after seconds: TimeInterval) {
        Thread.sleep(forTimeInterval: seconds)
        let image = XCUIScreen.main.screenshot().image
        let size = CGSize(width: 390, height: 390 * image.size.height / image.size.width)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        try? FileManager.default.createDirectory(atPath: "/tmp/look", withIntermediateDirectories: true)
        try? small.jpegData(compressionQuality: 0.7)?.write(to: URL(fileURLWithPath: "/tmp/look/\(name).jpg"))
    }
}
