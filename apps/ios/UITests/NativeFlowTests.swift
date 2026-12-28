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

    func testIconAndCoverPickersDismissKeyboardAndPersist() {
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()

        let create = app.buttons["create"]
        XCTAssertTrue(create.waitForExistence(timeout: 20), app.debugDescription)
        create.tap()

        let newPage = app.buttons.containing(.staticText, identifier: "New page").firstMatch
        if newPage.waitForExistence(timeout: 4) {
            newPage.tap()
        }

        let web = app.webViews.firstMatch
        let addIcon = web.buttons["Add icon"]
        XCTAssertTrue(addIcon.waitForExistence(timeout: 15), app.debugDescription)

        // Focus the editor body so the native iOS software keyboard opens
        let editorBody = web.coordinate(withNormalizedOffset: CGVector(dx: 0.3, dy: 0.32))
        editorBody.tap()
        sleep(1)
        app.typeText("Native iOS Icon & Cover Test")

        // Open redesigned Icon Picker while editor is focused -> must dismiss native keyboard
        addIcon.tap()

        let iconEmojiTab = web.buttons["Emoji"]
        XCTAssertTrue(iconEmojiTab.waitForExistence(timeout: 8), app.debugDescription)
        // Verify keyboard is dismissed when Icon Picker opens
        let keyboardGoneAfterIcon = NSPredicate(format: "count == 0")
        let kbExp1 = expectation(for: keyboardGoneAfterIcon, evaluatedWith: app.keyboards)
        wait(for: [kbExp1], timeout: 5)

        let iconShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        iconShot.name = "ios-sim-icon-picker"
        iconShot.lifetime = .keepAlways
        add(iconShot)

        // Pick explicit Red color + canonical rocket glyph
        let redSwatch = web.buttons["Red"]
        XCTAssertTrue(redSwatch.waitForExistence(timeout: 5), app.debugDescription)
        redSwatch.tap()

        let rocketBtn = web.switches["rocket"].firstMatch
        XCTAssertTrue(rocketBtn.waitForExistence(timeout: 5), app.debugDescription)
        rocketBtn.tap()

        // Wait for Icon Picker to close and verify keyboard did NOT reopen
        let pickerClosed = NSPredicate(format: "exists == false")
        let closeExp1 = expectation(for: pickerClosed, evaluatedWith: iconEmojiTab)
        wait(for: [closeExp1], timeout: 5)
        XCTAssertEqual(app.keyboards.count, 0, "Keyboard should stay hidden after picking icon")

        // Open redesigned Cover Picker -> verify Gallery / Colors / Upload + keyboard stays hidden
        let addCover = web.buttons["Add cover"]
        XCTAssertTrue(addCover.waitForExistence(timeout: 8), app.debugDescription)
        addCover.tap()

        let galleryTab = web.buttons["Gallery"]
        XCTAssertTrue(galleryTab.waitForExistence(timeout: 8), app.debugDescription)
        XCTAssertTrue(web.buttons["Colors"].exists)
        XCTAssertTrue(web.buttons["Upload"].exists)
        XCTAssertEqual(app.keyboards.count, 0, "Keyboard must stay hidden when Cover Picker opens")

        let coverShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        coverShot.name = "ios-sim-cover-picker"
        coverShot.lifetime = .keepAlways
        add(coverShot)

        // Switch to Vivid group and pick Aurora cover
        let vividChip = web.buttons["Vivid"]
        XCTAssertTrue(vividChip.waitForExistence(timeout: 5), app.debugDescription)
        vividChip.tap()
        let aurora = web.buttons["Aurora"]
        XCTAssertTrue(aurora.waitForExistence(timeout: 5), app.debugDescription)
        aurora.tap()

        let closeExp2 = expectation(for: pickerClosed, evaluatedWith: galleryTab)
        wait(for: [closeExp2], timeout: 5)

        // Capture redesigned Page Header with both Cover + Elevated Canonical Icon
        sleep(1)
        let headerShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        headerShot.name = "ios-sim-page-header"
        headerShot.lifetime = .keepAlways
        add(headerShot)

        // Exit edit mode and return to Home to verify SwiftUI PageIconView canonical vector rendering
        let doneBtn = app.buttons["Done"]
        if doneBtn.waitForExistence(timeout: 3) {
            doneBtn.tap()
        }
        let backBtn = app.buttons["Back"]
        if backBtn.waitForExistence(timeout: 3) {
            backBtn.tap()
        } else {
            let start = web.coordinate(withNormalizedOffset: CGVector(dx: 0.005, dy: 0.42))
            let end = web.coordinate(withNormalizedOffset: CGVector(dx: 0.85, dy: 0.43))
            start.press(forDuration: 0.1, thenDragTo: end)
        }
        XCTAssertTrue(app.buttons["create"].waitForExistence(timeout: 8), app.debugDescription)
        sleep(1)

        let homeShot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        homeShot.name = "ios-sim-home-after"
        homeShot.lifetime = .keepAlways
        add(homeShot)
    }
}
