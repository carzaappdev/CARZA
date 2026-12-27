import XCTest

/// Temporary: in Safari, puts a finger beside an open menu, over a link, a button and a text box, on each page run.sh serves.
final class CarzaUITests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func testTapsBesideAnOpenMenu() {
        continueAfterFailure = true
        safari.activate()
        // The first tap may only close a tip of Safari's own.
        expect(safari.staticTexts["This is"])
        sleep(3)
        safari.staticTexts["This is"].tap()
        sleep(1)
        for name in ["before fading", "before still", "after-a fading", "after-a still", "after-d fading", "after-d still"] {
            expect(safari.staticTexts[name])
            for under in [safari.webViews.links["Post link"], safari.webViews.buttons["Like"]] {
                let place = middle(under)
                openMenu()
                place.tap()
                sleep(2)
                place.tap()
                sleep(2)
            }
            // A swipe that starts beside the menu, then a tap.
            let low = middle(safari.webViews.links["Next page"].exists ? safari.webViews.links["Next page"] : safari.webViews.textFields.firstMatch)
            openMenu()
            low.press(forDuration: 0.05, thenDragTo: low.withOffset(CGVector(dx: 0, dy: -120)))
            sleep(2)
            safari.swipeDown()
            sleep(1)
            middle(safari.webViews.buttons["Like"]).tap()
            sleep(2)
            // Over the text box: the keyboard must stay away until it is tapped itself.
            let box = middle(safari.webViews.textFields.firstMatch)
            openMenu()
            box.tap()
            sleep(2)
            print("RIG \(name): keyboard after the tap beside the menu: \(safari.keyboards.count)")
            if safari.keyboards.count == 0 { box.tap(); sleep(2) }
            print("RIG \(name): keyboard after a tap in the box: \(safari.keyboards.count)")
            let next = safari.webViews.links["Next page"]
            if next.exists { next.tap(); sleep(2) }
        }
    }

    /// A finger that stays down until the phone shows its own menu for the link, then a tap.
    func testZLongPressBesideAnOpenMenu() {
        continueAfterFailure = true
        safari.activate()
        let place = middle(safari.webViews.links["Post link"])
        openMenu()
        place.press(forDuration: 2)
        sleep(2)
        print("RIG long press: \(safari.buttons.allElementsBoundByIndex.map(\.label).joined(separator: ", "))")
        safari.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.12)).tap()
        sleep(2)
        middle(safari.webViews.buttons["Like"]).tap()
        sleep(2)
        middle(safari.webViews.buttons["Like"]).tap()
        sleep(2)
    }

    private func openMenu(line: UInt = #line) {
        let button = safari.webViews.buttons["Open menu"]
        expect(button, line: line)
        button.tap()
        expect(safari.webViews.menuItems["Entry one"].exists ? safari.webViews.menuItems["Entry one"] : safari.webViews.descendants(matching: .any)["Entry one"], line: line)
        sleep(1)
    }

    /// Where something is now, as a place on the screen: with the menu open it can't be asked for by name.
    private func middle(_ element: XCUIElement, line: UInt = #line) -> XCUICoordinate {
        expect(element, line: line)
        let frame = element.frame
        return safari.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: frame.midX, dy: frame.midY))
    }

    private func expect(_ element: XCUIElement, line: UInt = #line) {
        XCTAssert(element.waitForExistence(timeout: 60), "\(element)", line: line)
    }
}
