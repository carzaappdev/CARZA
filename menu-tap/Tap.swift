import XCTest

/// Temporary: in Safari, puts a finger beside an open menu, on the pages run.sh serves and on the live site.
final class CarzaUITests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func testPages() {
        continueAfterFailure = false
        safari.activate()
        let page = safari.webViews.firstMatch
        XCTAssert(page.buttons["Open menu"].waitForExistence(timeout: 150))
        // The first tap may only close a tip of Safari's own.
        spot(page.staticTexts["This is the page"]).tap()
        sleep(3)
        // The four pages look the same, so each thing is asked for once.
        let menu = spot(page.buttons["Open menu"])
        let link = spot(page.links["Post link"])
        let like = spot(page.buttons["Like"])
        let box = spot(page.textFields["Write here"])
        let next = spot(page.links["Next page"])
        for _ in 0..<4 {
            press(menu, link, link, menu, like, like, menu)
            // A swipe that starts beside the menu, then a tap.
            next.press(forDuration: 0.05, thenDragTo: next.withOffset(CGVector(dx: 0, dy: -150)))
            sleep(4)
            press(like, menu, box, box, next)
            sleep(3)
        }
    }

    /// Prints only yes or no: this log is public.
    func testLive() {
        continueAfterFailure = false
        safari.activate()
        let more = safari.buttons["More in Community"].firstMatch
        let events = safari.links["Events"].firstMatch
        XCTAssert(more.waitForExistence(timeout: 150))
        sleep(10)
        let notice = safari.buttons["Got it"].firstMatch
        if notice.exists { notice.tap() }
        sleep(2)
        let button = spot(more)
        let tab = spot(events)
        let entry = safari.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Builds'")).firstMatch
        button.tap()
        print("RIG live: the menu opened: \(entry.waitForExistence(timeout: 10))")
        tab.tap()
        sleep(6)
        print("RIG live: after a tap on the Events tab beside the menu, Community is still open: \(more.exists), the menu: \(entry.exists)")
        tab.tap()
        sleep(6)
        print("RIG live: after one more tap, Community is still open: \(more.exists)")
    }

    private func press(_ places: XCUICoordinate...) {
        for place in places {
            place.tap()
            sleep(1)
        }
    }

    /// Where something is now, as a place on the screen: with the menu open it can't be asked for by name.
    private func spot(_ element: XCUIElement, line: UInt = #line) -> XCUICoordinate {
        XCTAssert(element.waitForExistence(timeout: 60), line: line)
        let frame = element.frame
        return safari.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: frame.midX, dy: frame.midY))
    }
}
