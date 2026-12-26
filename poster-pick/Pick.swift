import XCTest

/// Temporary: in Safari, picks each video of the phone's library on the page run.sh has opened.
final class CarzaUITests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")

    func testPickVideos() {
        continueAfterFailure = false
        safari.activate()
        for number in 0..<2 {
            tap(safari.webViews.buttons["Choose a video"])
            tap(safari.buttons["Photo Library"])
            let videos = safari.images.matching(NSPredicate(format: "label CONTAINS[c] 'video'"))
            tap(videos.element(boundBy: number))
            for name in ["Add", "Done", "Choose"] where safari.navigationBars.buttons[name].waitForExistence(timeout: 3) {
                safari.navigationBars.buttons[name].tap()
                break
            }
            expect(safari.staticTexts["Looked at \(number + 1)"])
        }
    }

    private func expect(_ element: XCUIElement, line: UInt = #line) {
        XCTAssert(element.waitForExistence(timeout: 90), "\(element) in \(safari.debugDescription)", line: line)
    }

    private func tap(_ element: XCUIElement, line: UInt = #line) {
        expect(element, line: line)
        element.tap()
    }
}
