import XCTest

/// The app around the site, on a simulated iPhone. What the pages themselves do is tested with the site.
final class CarzaUITests: XCTestCase {
    private let site = StandIn()
    private let app = XCUIApplication()

    override func setUpWithError() throws {
        continueAfterFailure = false
        app.launchEnvironment["CARZA_SITE"] = StandIn.address
        try site.open()
    }

    override func tearDown() {
        site.close()
    }

    func testPagesOpenAndASwipeGoesBack() {
        app.launch()
        expect(app.staticTexts["Opened in the app"])
        tap(app.links["Next page"])
        expect(app.staticTexts["The next page"])
        let left = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
        left.press(
            forDuration: 0.1, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)))
        expect(app.links["Next page"])
    }

    func testPullingDownRefreshes() {
        app.launch()
        expect(app.staticTexts["Loaded 1 times"])
        let high = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2))
        high.press(
            forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.9)))
        expect(app.staticTexts["Loaded 2 times"])
    }

    func testNoConnection() throws {
        site.close()
        app.launch()
        expect(app.staticTexts["You’re offline"])
        try site.open()
        tap(app.buttons["Try again"])
        expect(app.staticTexts["Community"])
        XCTAssertFalse(app.staticTexts["You’re offline"].exists)
    }

    func testFilesAreShown() {
        app.launch()
        for (link, file) in [("Download your data", "carza-data"), ("Download an example", "example")] {
            tap(app.links[link])
            expect(app.navigationBars.containing(NSPredicate(format: "label CONTAINS %@", file)).firstMatch)
            tap(app.buttons["QLOverlayDoneButtonAccessibilityIdentifier"])
            expect(app.links[link])
        }
    }

    func testAnEventGoesToTheCalendar() {
        app.launch()
        tap(app.links["Add to calendar"])
        let filledIn = NSPredicate(format: "value BEGINSWITH %@", "Cars; Coffee, and\\")
        expect(app.textFields.matching(filledIn).firstMatch)
    }

    func testOtherPagesOpenOverThisOne() {
        app.launch()
        tap(app.links["Our policy"])
        expect(app.staticTexts["The policy"])
        app.swipeDown(velocity: .fast)
        tap(app.links["Another site"])
        expect(app.staticTexts["Somewhere else"])
    }

    func testAreYouSure() {
        app.launch()
        tap(app.buttons["Delete"])
        tap(app.alerts.buttons["Cancel"])
        expect(app.staticTexts["Kept"])
        tap(app.buttons["Delete"])
        tap(app.alerts.buttons["OK"])
        expect(app.staticTexts["Deleted"])
    }

    func testAlertsAreAskedForOnlyFromTurnOn() {
        app.launch()
        tap(app.buttons["Alerts"])
        expect(app.staticTexts["Answer: default"])
        tap(app.buttons["Turn on alerts"])
        tap(XCUIApplication(bundleIdentifier: "com.apple.springboard").alerts.buttons["Allow"])
        expect(app.staticTexts["Answer: granted"])
    }

    /// GitHub's Mac can take half a minute for the first of anything.
    private func expect(_ element: XCUIElement, line: UInt = #line) {
        XCTAssert(element.waitForExistence(timeout: 60), "\(element) in \(app.debugDescription)", line: line)
    }

    private func tap(_ element: XCUIElement, line: UInt = #line) {
        expect(element, line: line)
        element.tap()
    }
}
