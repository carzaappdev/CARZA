import XCTest

/// One-off: pictures of the app, on the stand-in and on the real site as a visitor. Taken out again.
final class Look: XCTestCase {
    private let app = XCUIApplication()

    func testStandIn() throws {
        let site = StandIn()
        app.launchEnvironment["CARZA_SITE"] = StandIn.address
        app.launch()
        shot("a-offline", after: 4)
        try site.open()
        app.buttons["Try again"].tap()
        shot("b-page", after: 3)
        app.buttons["Delete"].tap()
        shot("c-confirm", after: 1)
        app.alerts.buttons["Cancel"].tap()
        app.links["Our policy"].tap()
        shot("d-sheet", after: 3)
        app.swipeDown(velocity: .fast)
        app.links["Another site"].tap()
        shot("e-elsewhere", after: 4)
        app.terminate()
        app.launch()
        for (index, link) in ["Add to calendar", "Download your data", "Download an example"].enumerated() {
            app.links[link].tap()
            shot("f-file-\(index)", after: 4)
            print("LOOKTREE", app.navigationBars.debugDescription)
            app.navigationBars.buttons.element(boundBy: 0).tap()
            Thread.sleep(forTimeInterval: 1)
        }
        app.links["Next page"].tap()
        shot("g-dark", after: 2)
        site.close()
    }

    func testRealSite() {
        app.launch()
        shot("m-first", after: 0.5)
        shot("n-start", after: 8)
        app.buttons["Tap to START"].tap()
        shot("o-sign-in", after: 5)
        app.buttons["Browse as guest"].tap()
        shot("p-community", after: 8)
        for (name, label) in [("q-marketplace", "Marketplace"), ("r-events", "Events"), ("s-game", "Coastal Drive")] {
            let tab = app.links[label].firstMatch
            print("LOOKTAB", label, tab.exists, tab.exists && tab.isHittable)
            if tab.exists { tab.tap() }
            shot(name, after: 8)
        }
        XCUIDevice.shared.orientation = .landscapeLeft
        shot("t-game-side", after: 4)
        XCUIDevice.shared.orientation = .portrait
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
