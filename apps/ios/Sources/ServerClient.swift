import Foundation
import Security

struct ServerWorkspace: Codable, Identifiable {
    let id: String
    let name: String
    let role: String
}

struct MCPTokenInfo: Codable, Identifiable {
    let id, name, prefix: String
    let createdAt: Double
    let lastUsed: Double
}

private struct SignInResponse: Decodable { let token: String }
private struct WorkspacesResponse: Decodable { let workspaces: [ServerWorkspace] }

private final class RejectRedirects: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum ServerError: LocalizedError {
    case badCredentials, unauthorized, invalidResponse, secureStorage, unavailable
    var errorDescription: String? {
        switch self {
        case .badCredentials: return phrase("Incorrect username or password.", "نام کاربری یا رمز عبور درست نیست.")
        case .unauthorized: return phrase("Session expired; please sign in again.", "نشست تمام شده است؛ دوباره وارد شوید.")
        case .invalidResponse: return phrase("Could not read server response.", "پاسخ سرور قابل خواندن نیست.")
        case .secureStorage: return phrase("Could not save sign-in securely.", "ذخیرهٔ امن ورود ممکن نشد.")
        case .unavailable: return phrase("Could not connect to the server.", "ارتباط با سرور برقرار نشد.")
        }
    }
}

final class ServerClient {
    static let shared = ServerClient()
    private let base: URL
    private let service = "pro.manaz.nevis.native.session"
    private let account = "device-token"
    private let session: URLSession
    init(session: URLSession? = nil, baseURL: URL? = nil) {
        let configured = (Bundle.main.object(forInfoDictionaryKey: "NevisServerURL") as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let fallback = configured.flatMap { $0.isEmpty ? nil : URL(string: $0) } ?? URL(string: "https://nevis.manaz.pro")!
        self.base = baseURL ?? fallback
        self.session = session ?? URLSession(configuration: .ephemeral, delegate: RejectRedirects(), delegateQueue: nil)
    }

    var hasSession: Bool { (try? token()) != nil }

    func signIn(username: String, password: String) async throws {
        let body = try JSONSerialization.data(withJSONObject: ["username": username, "password": password, "client": "device", "deviceName": "Nevis iPhone Native"])
        let data = try await request(path: "/v1/auth/signin", method: "POST", body: body, authenticated: false)
        guard let response = try? JSONDecoder().decode(SignInResponse.self, from: data), !response.token.isEmpty else { throw ServerError.invalidResponse }
        try storeToken(response.token)
    }

    func workspaces() async throws -> [ServerWorkspace] {
        let data = try await request(path: "/v1/ws", method: "GET", authenticated: true)
        guard let response = try? JSONDecoder().decode(WorkspacesResponse.self, from: data) else { throw ServerError.invalidResponse }
        return response.workspaces
    }

    func renameWorkspace(id: String, name: String) async throws -> String {
        let body = try JSONSerialization.data(withJSONObject: ["name": name])
        let data = try await request(path: "/v1/ws/\(id)", method: "PATCH", body: body, authenticated: true)
        struct RenameResponse: Decodable { let id, name: String }
        guard let response = try? JSONDecoder().decode(RenameResponse.self, from: data) else { throw ServerError.invalidResponse }
        return response.name
    }

    func deleteWorkspace(id: String) async throws {
        _ = try await request(path: "/v1/ws/\(id)", method: "DELETE", authenticated: true)
    }

    var mcpURL: String { base.appendingPathComponent("mcp").absoluteString }

    func listMCPTokens() async throws -> [MCPTokenInfo] {
        struct ListResp: Decodable { let tokens: [MCPTokenInfo] }
        let data = try await request(path: "/v1/mcp/tokens", method: "GET", authenticated: true)
        guard let res = try? JSONDecoder().decode(ListResp.self, from: data) else { throw ServerError.invalidResponse }
        return res.tokens
    }

    func createMCPToken(name: String) async throws -> (info: MCPTokenInfo, token: String) {
        struct CreateResp: Decodable {
            let id, name, prefix, token: String
            let createdAt: Double
        }
        let body = try JSONSerialization.data(withJSONObject: ["name": name])
        let data = try await request(path: "/v1/mcp/tokens", method: "POST", body: body, authenticated: true)
        guard let res = try? JSONDecoder().decode(CreateResp.self, from: data) else { throw ServerError.invalidResponse }
        return (MCPTokenInfo(id: res.id, name: res.name, prefix: res.prefix, createdAt: res.createdAt, lastUsed: 0), res.token)
    }

    func revokeMCPToken(id: String) async throws {
        _ = try await request(path: "/v1/mcp/tokens/\(id)", method: "DELETE", authenticated: true)
    }

    struct Identity: Codable {
        struct ID: Codable { let id: String }
        let account, device: ID
    }

    private let cachedIdentityKey = "nevis.cachedIdentity"

    func cachedIdentity() -> Identity? {
        guard let data = UserDefaults.standard.data(forKey: cachedIdentityKey) else { return nil }
        return try? JSONDecoder().decode(Identity.self, from: data)
    }

    func identity() async throws -> Identity {
        let value = try await JSONDecoder().decode(Identity.self, from: request(path: "/v1/me", method: "GET", authenticated: true))
        if let encoded = try? JSONEncoder().encode(value) {
            UserDefaults.standard.set(encoded, forKey: cachedIdentityKey)
        }
        return value
    }

    func operations(workspace: String, path: String, method: String, body: String, binary: Bool, headers: [String: String]) async throws -> [String: Any] {
        let prefix = "/v1/ws/" + workspace + "/"
        guard UUID(uuidString: workspace) != nil, let parts = URLComponents(string: path),
              parts.path.hasPrefix(prefix), parts.host == nil, parts.scheme == nil else { throw ServerError.invalidResponse }
        let resource = String(parts.path.dropFirst(prefix.count))
        let blob = resource.range(of: "^blobs/[0-9a-f]{64}$", options: .regularExpression) != nil
        let valid = (resource == "ops" && ["GET","POST"].contains(method))
            || (resource == "snapshots/candidates" && method == "GET")
            || (resource == "blobs/refs" && method == "POST")
            || (blob && ["GET","HEAD","PUT"].contains(method))
        guard valid else { throw ServerError.invalidResponse }
        var url = URLComponents(url: base.appendingPathComponent(parts.path), resolvingAgainstBaseURL: false)!
        url.queryItems = parts.queryItems
        guard let endpoint = url.url, let credential = try token() else { throw ServerError.unauthorized }
        var req = URLRequest(url: endpoint)
        req.httpMethod = method
        req.timeoutInterval = 40
        req.setValue("Bearer " + credential, forHTTPHeaderField: "Authorization")
        req.setValue("1", forHTTPHeaderField: "Nevis-Proto")
        for name in ["range", "content-type"] {
            if let value = headers[name] { req.setValue(value, forHTTPHeaderField: name) }
        }
        if method == "POST" || method == "PUT" {
            if binary {
                guard let decoded = Data(base64Encoded: body) else { throw ServerError.invalidResponse }
                req.httpBody = decoded
            } else { req.httpBody = Data(body.utf8) }
        }
        let (data, response) = try await session.data(for: req)
        guard let http = response as? HTTPURLResponse else { throw ServerError.invalidResponse }
        let bytes = blob && method == "GET" && (200..<300).contains(http.statusCode)
        var exposed: [String: String] = [:]
        for name in ["content-range", "nevis-size", "nevis-received", "content-type"] {
            exposed[name] = http.value(forHTTPHeaderField: name)
        }
        return ["status": http.statusCode, "headers": exposed, "binary": bytes,
                "body": bytes ? data.base64EncodedString() : String(decoding: data, as: UTF8.self)]
    }

    func signOut() async throws {
        do { _ = try await request(path: "/v1/auth/signout", method: "POST", authenticated: true) }
        catch ServerError.unauthorized { /* An expired session can still be removed locally. */ }
        UserDefaults.standard.removeObject(forKey: cachedIdentityKey)
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw ServerError.secureStorage }
    }

    func sharePage(ws: String, page: String, password: String = "") async throws -> String {
        let body = try JSONSerialization.data(withJSONObject: ["password": password, "expiresInHours": 0])
        let data = try await request(path: "/v1/ws/\(ws)/pages/\(page)/share", method: "POST", body: body, authenticated: true)
        struct ShareResp: Decodable { let url: String }
        return try JSONDecoder().decode(ShareResp.self, from: data).url
    }

    private func request(path: String, method: String, body: Data? = nil, authenticated: Bool) async throws -> Data {
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.httpMethod = method; request.httpBody = body; request.timeoutInterval = 20
        request.setValue("1", forHTTPHeaderField: "Nevis-Proto")
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        if authenticated { guard let credential = try token() else { throw ServerError.unauthorized }; request.setValue("Bearer " + credential, forHTTPHeaderField: "Authorization") }
        let data: Data; let response: URLResponse
        do { (data, response) = try await session.data(for: request) } catch { throw ServerError.unavailable }
        guard let http = response as? HTTPURLResponse else { throw ServerError.invalidResponse }
        if http.statusCode == 401 { throw authenticated ? ServerError.unauthorized : ServerError.badCredentials }
        guard (200..<300).contains(http.statusCode) else { throw ServerError.unavailable }
        return data
    }

    private var query: [String: Any] { [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: account] }
    private func token() throws -> String? {
        var query = query; query[kSecReturnData as String] = true; query[kSecMatchLimit as String] = kSecMatchLimitOne
        var value: CFTypeRef?; let status = SecItemCopyMatching(query as CFDictionary, &value)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = value as? Data, let token = String(data: data, encoding: .utf8) else { throw ServerError.secureStorage }
        return token
    }
    private func storeToken(_ token: String) throws {
        let data = Data(token.utf8)
        let status = SecItemUpdate(query as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var attributes = query; attributes[kSecValueData as String] = data
            attributes[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            guard SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess else { throw ServerError.secureStorage }
        } else if status != errSecSuccess { throw ServerError.secureStorage }
    }
}
