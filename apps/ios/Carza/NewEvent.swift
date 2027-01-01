import EventKitUI

extension EKEventEditViewController {
    /// iOS's own "New Event" screen, filled in from the calendar file Carza writes for an event
    /// (packages/shared/src/logic/calendar.ts): iOS's preview of such a file can't add it to a calendar.
    /// The member picks the calendar and saves it, so the app needs no access to any. Nil when the file
    /// isn't one of those.
    static func adding(_ file: URL) -> EKEventEditViewController? {
        guard let text = try? String(contentsOf: file, encoding: .utf8) else { return nil }
        // One "NAME:value" a line. A long line goes on in the next one, after a space.
        let lines = text.replacingOccurrences(of: "\r\n ", with: "").components(separatedBy: "\r\n")
        func value(_ name: String) -> String? {
            lines.first { $0.hasPrefix(name + ":") }?.dropFirst(name.count + 1)
                .replacing(#/\\(.)/#) { $0.1 == "n" ? "\n" : $0.1 }.description
        }
        let stamp = ISO8601DateFormatter()
        stamp.formatOptions = [.withYear, .withMonth, .withDay, .withTime, .withTimeZone]
        guard let start = value("DTSTART").flatMap(stamp.date(from:)),
            let end = value("DTEND").flatMap(stamp.date(from:))
        else { return nil }

        let screen = EKEventEditViewController()
        screen.eventStore = EKEventStore()
        let event = EKEvent(eventStore: screen.eventStore)
        event.startDate = start
        event.endDate = end
        event.title = value("SUMMARY")
        event.location = value("LOCATION")
        event.notes = value("DESCRIPTION")
        event.url = value("URL").flatMap { URL(string: $0) }
        screen.event = event
        return screen
    }
}
