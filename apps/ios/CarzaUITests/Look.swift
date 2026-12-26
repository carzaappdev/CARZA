import XCTest

/// One-off: pictures of the real Carza in the app, as a visitor sees it. Taken out again.
final class Look: XCTestCase {
    private let app = XCUIApplication()

    func testRealSite() {
        app.launch()
        guard let start = found("Tap to START") else { return lost("a-lost") }
        if app.buttons["Got it"].exists { app.buttons["Got it"].tap() }
        shot("a-start", after: 2)
        start.tap()
        shot("b-sign-in", after: 6)
        guard let guest = found("Browse as guest") else { return lost("c-lost") }
        guest.tap()
        shot("c-community", after: 14)
        for (name, label) in [("d-marketplace", "Marketplace"), ("e-events", "Events")] {
            guard let tab = found(label) else { return lost(name + "-lost") }
            tab.tap()
            shot(name, after: 10)
        }

        // The new icon, on a Home Screen.
        XCUIDevice.shared.press(.home)
        let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 1...3 where !home.icons["Carza"].firstMatch.isHittable { home.swipeLeft() }
        shot("f-home-screen", after: 3)
        app.activate()

        guard let game = found("Coastal Drive") else { return lost("g-lost") }
        game.tap()
        shot("g-game", after: 20)
        XCUIDevice.shared.orientation = .landscapeLeft
        shot("h-game-side", after: 6)
        XCUIDevice.shared.orientation = .portrait
    }

    /// By its name alone: what a page calls a link or a button is something else for the phone now and then.
    private func found(_ name: String) -> XCUIElement? {
        let thing = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", name)).firstMatch
        return thing.waitForExistence(timeout: 60) ? thing : nil
    }

    private func lost(_ name: String) {
        shot(name, after: 0)
        print("LOOKTREE", app.debugDescription)
        XCTFail(name)
    }

    private func shot(_ name: String, after seconds: TimeInterval) {
        Thread.sleep(forTimeInterval: seconds)
        let image = XCUIScreen.main.screenshot().image
        let size = CGSize(width: image.size.width * 2, height: image.size.height * 2)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let small = UIGraphicsImageRenderer(size: size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        try? FileManager.default.createDirectory(atPath: "/tmp/look", withIntermediateDirectories: true)
        try? small.jpegData(compressionQuality: 0.8)?.write(to: URL(fileURLWithPath: "/tmp/look/\(name).jpg"))
    }
}
