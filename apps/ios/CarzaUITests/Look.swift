import XCTest

/// One-off: pictures of the app, on the stand-in and on the real site as a visitor. Taken out again.
final class Look: XCTestCase {
    private let app = XCUIApplication()

    func testStandIn() throws {
        let site = StandIn()
        app.launchEnvironment["CARZA_SITE"] = StandIn.address
        try site.open()
        app.launch()
        // Which swipe the simulator takes for one from the edge.
        for (name, x, held, speed) in [
            ("edge 0.01 held 0.1", 0.01, 0.1, XCUIGestureVelocity.default),
            ("edge 0.01 slow", 0.01, 0.05, .slow), ("edge 0.02 fast", 0.02, 0.1, .fast),
            ("edge 0.005 slow", 0.005, 0.2, .slow),
        ] {
            guard app.links["Next page"].waitForExistence(timeout: 10) else { break }
            app.links["Next page"].tap()
            _ = app.staticTexts["The next page"].waitForExistence(timeout: 10)
            Thread.sleep(forTimeInterval: 1)
            app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: 0.5)).press(
                forDuration: held, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)),
                withVelocity: speed, thenHoldForDuration: 0)
            let back = app.links["Next page"].waitForExistence(timeout: 5)
            print("LOOKSWIPE", name, back ? "went back" : "stayed")
            if !back { app.terminate(); app.launch() }
        }
        app.links["Our policy"].tap()
        shot("d-sheet", after: 3)
        app.swipeDown(velocity: .fast)
        Thread.sleep(forTimeInterval: 1)
        app.links["Add to calendar"].tap()
        shot("e-calendar", after: 5)
        print("LOOKTREE", app.debugDescription)
        app.terminate()
        app.launch()
        for (index, link) in ["Download your data", "Download an example"].enumerated() {
            app.links[link].tap()
            shot("f-file-\(index)", after: 4)
            app.buttons["QLOverlayDoneButtonAccessibilityIdentifier"].tap()
            Thread.sleep(forTimeInterval: 1)
        }
        app.links["Next page"].tap()
        shot("g-dark", after: 2)
        XCUIDevice.shared.orientation = .landscapeLeft
        shot("h-dark-side", after: 2)
        XCUIDevice.shared.orientation = .portrait
        site.close()
    }

    func testRealSite() {
        app.launch()
        shot("m-first", after: 0.5)
        app.popUpButtons["Tap to START"].tap()
        shot("o-sign-in", after: 5)
        app.links["Privacy Policy"].firstMatch.tap()
        shot("o-policy", after: 5)
        app.swipeDown(velocity: .fast)
        Thread.sleep(forTimeInterval: 1)
        let guest = app.descendants(matching: .any)["Browse as guest"].firstMatch
        print("LOOKGUEST", guest.exists, guest.elementType.rawValue)
        guest.tap()
        shot("p-community", after: 8)
        for (name, label) in [
            ("q-marketplace", "Marketplace"), ("r-events", "Events"), ("s-game", "Coastal Drive"),
        ] {
            let tab = app.links[label].firstMatch
            print("LOOKTAB", label, tab.exists, tab.exists && tab.isHittable)
            if tab.exists { tab.tap() }
            shot(name, after: 7)
        }
        XCUIDevice.shared.orientation = .landscapeLeft
        shot("t-game-side", after: 4)
        XCUIDevice.shared.orientation = .portrait
        print("LOOKTREE", app.debugDescription)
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
        try? small.jpegData(compressionQuality: 0.6)?.write(to: URL(fileURLWithPath: "/tmp/look/\(name).jpg"))
    }
}
