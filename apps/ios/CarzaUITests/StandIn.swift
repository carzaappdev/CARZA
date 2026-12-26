import Foundation
import Network

/// A small site in Carza's place: the tests need nothing from the real one, and can take it off the air.
final class StandIn {
    static let address = "http://localhost:8099/"

    private struct Page {
        var body: String
        var type = "text/html"
        var file: String?
        var dark = false
    }

    private static let pages = [
        "/": Page(
            body: """
                <h1>Community</h1>
                <p id="times"></p>
                <a href="/next">Next page</a>
                <a href="/policy" target="_blank">Our policy</a>
                <a href="http://127.0.0.1:8099/elsewhere">Another site</a>
                <a href="/event.ics" download>Add to calendar</a>
                <a href="/export">Download your data</a>
                <a href="data:text/csv,Make%2CModel" download="example.csv">Download an example</a>
                <button onclick="say(confirm('Delete this post?') ? 'Deleted' : 'Kept')">Delete</button>
                <button onclick="ask('alerts')">Alerts</button>
                <button onclick="ask('alerts-on')">Turn on alerts</button>
                <p id="said"></p>
                <script>
                  const say = (words) => (document.getElementById('said').textContent = words)
                  const ask = (what) =>
                    webkit.messageHandlers.carza.postMessage({ do: what })
                      .then((answer) => say('Answer: ' + answer.permission), (error) => say(error.message))
                  if (navigator.userAgent.endsWith('CarzaApp/1')) say('Opened in the app')
                  const times = Number(sessionStorage.times ?? 0) + 1
                  sessionStorage.times = times
                  document.getElementById('times').textContent = 'Loaded ' + times + ' times'
                </script>
                """),
        "/next": Page(
            body: """
                <h1>The next page</h1><p id="look"></p>
                <script>
                  window.webkit?.messageHandlers?.carza?.postMessage({ do: 'look' })
                    .then((words) => (document.getElementById('look').textContent = words))
                </script>
                """, dark: true),
        "/policy": Page(body: "<h1>The policy</h1>"),
        "/elsewhere": Page(body: "<h1>Somewhere else</h1>"),
        "/export": Page(body: #"{ "posts": [] }"#, type: "application/json", file: "carza-data.json"),
        "/event.ics": Page(
            body: """
                BEGIN:VCALENDAR
                VERSION:2.0
                PRODID:-//Carza//EN
                BEGIN:VEVENT
                UID:1@carza.test
                DTSTAMP:20300101T000000Z
                DTSTART:20300601T160000Z
                DTEND:20300601T180000Z
                SUMMARY:Cars\\; Coffee\\, a
                 nd\\\\more
                LOCATION:Main Street
                DESCRIPTION:Bring a friend.\\n\\nhttps://carza.test/events/1
                URL:https://carza.test/events/1
                END:VEVENT
                END:VCALENDAR
                """.replacingOccurrences(of: "\n", with: "\r\n"),
            type: "text/calendar", file: "event.ics"),
    ]

    private let queue = DispatchQueue(label: "stand-in")
    private var listener: NWListener?

    func open() throws {
        let settings = NWParameters.tcp
        settings.allowLocalEndpointReuse = true
        let listener = try NWListener(using: settings, on: 8099)
        listener.newConnectionHandler = { [queue] connection in
            connection.start(queue: queue)
            connection.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { request, _, _, _ in
                let words = String(decoding: request ?? Data(), as: UTF8.self).split(separator: " ")
                let page = words.count > 1 ? Self.pages[String(words[1])] : nil
                connection.send(
                    content: Self.answer(page), completion: .contentProcessed { _ in connection.cancel() })
            }
        }
        listener.start(queue: queue)
        self.listener = listener
    }

    func close() {
        listener?.cancel()
        listener = nil
    }

    private static func answer(_ page: Page?) -> Data {
        guard let page else { return Data("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n".utf8) }
        var body = page.body
        if page.type == "text/html" {
            let colors = page.dark ? "background:#0d0d0f;color:#fff" : "background:#fff;color:#111"
            body = """
                <!doctype html><html lang="en"><meta charset="utf-8">
                <meta name="viewport" content="width=device-width,initial-scale=1">
                <style>body{\(colors);font:18px -apple-system}a,button{display:block;padding:10px}</style>
                \(body)
                """
        }
        let file = page.file.map { "Content-Disposition: attachment; filename=\"\($0)\"\r\n" } ?? ""
        return Data(
            """
            HTTP/1.1 200 OK\r
            Content-Type: \(page.type)\r
            Content-Length: \(body.utf8.count)\r
            \(file)Connection: close\r
            \r
            \(body)
            """.utf8)
    }
}
