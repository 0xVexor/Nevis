import Foundation
import Security

final class FakeProtocol: URLProtocol {
    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func startLoading() {
        guard request.url?.scheme == "https", request.url?.host == "nevis.manaz.pro", request.url?.path == "/v1/auth/signin", request.httpMethod == "POST", request.value(forHTTPHeaderField: "Nevis-Proto") == "1", request.value(forHTTPHeaderField: "Authorization") == nil else { fatalError("unexpected request") }
        let response = HTTPURLResponse(url: request.url!, statusCode: 401, httpVersion: nil, headerFields: nil)!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data("{}".utf8)); client?.urlProtocolDidFinishLoading(self)
    }
    override func stopLoading() {}
}
@main struct Test {
    static func main() async {
        let config = URLSessionConfiguration.ephemeral; config.protocolClasses = [FakeProtocol.self]
        let client = ServerClient(session: URLSession(configuration: config))
        do { try await client.signIn(username: "demo", password: "dummy-test-only"); fatalError("expected rejection") }
        catch ServerError.badCredentials { print("PASS: request shape and 401 handling") }
        catch { fatalError("unexpected error: \(error)") }
    }
}
