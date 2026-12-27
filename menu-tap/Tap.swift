import XCTest

/// Temporary: in Safari, puts a finger beside an open menu, on the pages run.sh serves and on the live site.
final class CarzaUITests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let live = URL(string: "https://www.carzaapp.com/?feed=for-you")!

    override func setUp() {
        continueAfterFailure = false
        safari.activate()
    }

    func testPages() {
        closeTip()
        // The four pages look the same, so each thing is asked for once.
        let menu = spot(named("Open menu"))
        let link = spot(named("Post link"))
        let like = spot(named("Like"))
        let box = spot(safari.webViews.textFields.firstMatch)
        let next = spot(named("Next page"))
        for _ in 0..<4 {
            press(menu, link, link, menu, like, like, menu)
            // A swipe that starts beside the menu, then a tap.
            next.press(forDuration: 0.05, thenDragTo: next.withOffset(CGVector(dx: 0, dy: -150)))
            sleep(4)
            press(like, menu, box, box, next)
            sleep(3)
        }
    }

    /// The live site as a visitor. Prints only yes or no: this log is public.
    func testMenu() {
        openLive()
        let more = named("More in Community")
        // To the middle of the screen, away from the bars.
        for _ in 0..<4 {
            let off = more.frame.midY / safari.frame.height - 0.45
            if abs(off) < 0.12 { break }
            let from = safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: off > 0 ? 0.75 : 0.3))
            let to = safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: off > 0 ? max(0.2, 0.75 - off) : min(0.8, 0.3 - off)))
            from.press(forDuration: 0.05, thenDragTo: to, withVelocity: .slow, thenHoldForDuration: 0.5)
            sleep(2)
        }
        let button = spot(more)
        let tab = spot(safari.webViews.links["Events"].firstMatch)
        let entry = safari.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Builds'")).firstMatch
        button.tap()
        print("RIG menu: it opened: \(entry.waitForExistence(timeout: 10))")
        tab.tap()
        sleep(6)
        print("RIG menu: after a tap on the Events tab beside it, Community is still open: \(more.exists), the menu: \(entry.exists)")
        tab.tap()
        sleep(6)
        print("RIG menu: after one more tap, Community is still open: \(more.exists)")
    }

    /// The sheet that asks a visitor to join.
    func testPrompt() {
        openLive()
        let prompt = named("You need a Carza account")
        spot(named("Create")).tap()
        print("RIG prompt: it opened: \(prompt.waitForExistence(timeout: 10))")
        for (x, y) in [(0.5, 0.25), (0.25, 0.4), (0.7, 0.15)] where prompt.exists {
            sleep(1)
            safari.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap()
            sleep(3)
            print("RIG prompt: after a tap beside it, still open: \(prompt.exists)")
        }
        guard prompt.exists else { return }
        safari.webViews.buttons["Close"].firstMatch.tap()
        sleep(2)
        print("RIG prompt: after its X, still open: \(prompt.exists)")
    }

    private func openLive() {
        closeTip()
        XCUIDevice.shared.system.open(live)
        let more = named("More in Community")
        let there = more.waitForExistence(timeout: 90)
        print("RIG live: Community is open: \(there), buttons \(safari.webViews.buttons.count), links \(safari.webViews.links.count)")
        XCTAssert(there)
        sleep(8)
        let notice = safari.webViews.buttons["Got it"].firstMatch
        if notice.exists { notice.tap() }
        sleep(2)
    }

    /// A tip of Safari's own hides the page from the test until something is tapped. On my page there is nothing at that place.
    private func closeTip() {
        for _ in 0..<8 where !named("Open menu").waitForExistence(timeout: 20) {
            safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).tap()
        }
        print("RIG tip: my page can be read: \(named("Open menu").exists)")
    }

    private func press(_ places: XCUICoordinate...) {
        for place in places {
            place.tap()
            sleep(1)
        }
    }

    private func named(_ label: String) -> XCUIElement {
        safari.webViews.descendants(matching: .any)[label].firstMatch
    }

    /// Where something is now, as a place on the screen: with the menu open it can't be asked for by name.
    private func spot(_ element: XCUIElement, line: UInt = #line) -> XCUICoordinate {
        XCTAssert(element.waitForExistence(timeout: 60), line: line)
        let frame = element.frame
        return safari.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: frame.midX, dy: frame.midY))
    }
}
