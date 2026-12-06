import XCTest

final class NativeFlowTests: XCTestCase {
    func testSharedEditorPersistsAndSwipesBack() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        XCTAssertTrue(app.buttons["create"].waitForExistence(timeout: 20), app.debugDescription)
        app.buttons["create"].tap()
        let title = app.webViews.textFields.firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 12), app.debugDescription)
        let name = "Shared " + UUID().uuidString.prefix(8)
        title.tap()
        title.typeText(String(name))
        let web = app.webViews.firstMatch
        let paper = web.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.25))
        paper.tap()
        app.typeText("Saved from the shared editor")
        let insert = web.buttons["Insert block"]
        XCTAssertTrue(insert.waitForExistence(timeout: 6), app.debugDescription)
        insert.tap()
        XCTAssertTrue(web.buttons["Heading 2"].waitForExistence(timeout: 5), app.debugDescription)
        web.buttons["Heading 2"].tap()
        app.typeText("Section two")
        app.buttons["edit"].tap()
        let start = web.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.42))
        let end = web.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.43))
        start.press(forDuration: 0.1, thenDragTo: end)
        XCTAssertTrue(app.buttons["create"].waitForExistence(timeout: 5), app.debugDescription)
        app.terminate()
        app.launch()
        app.buttons["tab-1"].tap()
        app.textFields["search"].tap()
        app.textFields["search"].typeText(String(name))
        app.buttons.containing(.staticText, identifier: String(name)).firstMatch.tap()
        let content = app.webViews.textFields["Page content"].firstMatch
        XCTAssertTrue(content.waitForExistence(timeout: 8), app.debugDescription)
        XCTAssertTrue((content.value as? String)?.contains("Saved from the shared editor") == true)
        XCTAssertTrue(app.webViews.descendants(matching: .any)["Section two"].firstMatch.exists)
    }
}
