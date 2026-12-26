import XCTest

/// Temporary: in Safari, picks each video of the phone's library on the page run.sh has opened.
final class CarzaUITests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func testPickVideos() {
        continueAfterFailure = false
        safari.activate()
        expect(safari.staticTexts["Ready"])
        for number in 0..<3 {
            let library = safari.buttons["Photo Library"]
            // The first tap may only close a tip of Safari's own.
            for _ in 0..<3 where !library.exists {
                tap(safari.webViews.buttons["Choose a video"])
                _ = library.waitForExistence(timeout: 10)
            }
            tap(library)
            let videos = safari.images.matching(NSPredicate(format: "label CONTAINS[c] 'video'"))
            // The library is drawn by another app, so its pictures are tapped by their place.
            expect(videos.element(boundBy: number))
            sleep(2)
            videos.element(boundBy: number).coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            for name in ["Add", "Done", "Choose"] where safari.navigationBars.buttons[name].waitForExistence(timeout: 3) {
                safari.navigationBars.buttons[name].tap()
                break
            }
            expect(safari.staticTexts["Looked at \(number + 1)"])
        }
    }

    private func expect(_ element: XCUIElement, line: UInt = #line) {
        XCTAssert(element.waitForExistence(timeout: 240), "\(element) in \(safari.debugDescription)", line: line)
    }

    private func tap(_ element: XCUIElement, line: UInt = #line) {
        expect(element, line: line)
        element.tap()
    }
}
