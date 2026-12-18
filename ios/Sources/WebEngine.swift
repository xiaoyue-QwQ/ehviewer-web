import Foundation
import WebKit
import UIKit

/// 记录重定向链（仅用于网络诊断：X-Eh-Hops / X-Eh-Final）
private final class RedirectRecorder: NSObject, URLSessionTaskDelegate {
    private let lock = NSLock()
    private var list: [String] = []

    var hops: [String] {
        lock.lock()
        defer { lock.unlock() }
        return list
    }

    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        let target = request.url?.absoluteString ?? ""
        lock.lock()
        if list.count < 6 { list.append("\(response.statusCode)→\(target)") }
        lock.unlock()
        completionHandler(request)
    }
}

/// C1 混合壳核心：拦截 ehapp:// 自定义协议 → 本地静态资源 + /api/img，
/// 前端 fetch('/api/*') 通过 messageHandler 桥接到原生 URLSession（带 Cookie/Referer/UA）。
final class WebCoordinator: NSObject, WKURLSchemeHandler, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {

    static let scheme = "ehapp"
    /// 与原 server.mjs 完全一致的桌面 UA：站点按桌面 UA 返回我们解析器对齐的 HTML
    static let pageUA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    static let pageHosts: Set<String> = ["e-hentai.org", "exhentai.org", "lofi.e-hentai.org", "forums.e-hentai.org"]
    static let acceptLanguage = "zh-CN,zh;q=0.9,en;q=0.8"

    weak var webView: WKWebView?
    private var stopped = Set<ObjectIdentifier>()
    private var running = [ObjectIdentifier: URLSessionDataTask]()
    private let storageKey = "eh_local_storage_v1"

    // MARK: - 启动

    func installScripts(into ucc: WKUserContentController) {
        let saved = UserDefaults.standard.string(forKey: storageKey) ?? "{}"
        let initial = saved.isEmpty ? "{}" : saved
        ucc.addUserScript(WKUserScript(source: Self.bridgeScript(initialStorage: initial),
                                      injectionTime: .atDocumentStart, forMainFrameOnly: false))
    }

    func loadApp() {
        guard let webView = webView else { return }
        if let url = URL(string: "\(Self.scheme)://local/index.html") {
            webView.load(URLRequest(url: url))
        }
    }

    // MARK: - WKURLSchemeHandler（静态资源 + 图片代理）

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else { return }
        if url.path.hasPrefix("/api/img") {
            startImage(urlSchemeTask, url: url)
        } else {
            serveStatic(urlSchemeTask, url: url)
        }
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {
        let id = ObjectIdentifier(urlSchemeTask as AnyObject)
        stopped.insert(id)
        running[id]?.cancel()
        running.removeValue(forKey: id)
    }

    private func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html"
        case "js", "mjs": return "text/javascript"
        case "css": return "text/css"
        case "json": return "application/json"
        case "webmanifest": return "application/manifest+json"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "ico": return "image/x-icon"
        default: return "application/octet-stream"
        }
    }

    private func serveStatic(_ task: WKURLSchemeTask, url: URL) {
        var rel = url.path
        if rel.isEmpty || rel == "/" { rel = "/index.html" }
        guard let root = Bundle.main.url(forResource: "public", withExtension: nil) else {
            task.didFailWithError(NSError(domain: "eh", code: 404, userInfo: [NSLocalizedDescriptionKey: "public resources missing"]))
            return
        }
        let rootPath = root.standardizedFileURL.path
        let fileURL = root.appendingPathComponent(String(rel.dropFirst())).standardizedFileURL
        guard fileURL.path.hasPrefix(rootPath), let data = try? Data(contentsOf: fileURL) else {
            task.didFailWithError(NSError(domain: "eh", code: 404, userInfo: [NSLocalizedDescriptionKey: "not found"]))
            return
        }
        var mime = mimeType(for: fileURL.pathExtension)
        if mime.hasPrefix("text/") || mime.contains("javascript") || mime.contains("json") {
            mime += "; charset=utf-8"
        }
        let headers: [String: String] = ["Content-Type": mime, "Content-Length": String(data.count), "Cache-Control": "no-cache"]
        guard let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func startImage(_ task: WKURLSchemeTask, url: URL) {
        guard let comps = URLComponents(url: url, resolvingAgainstBaseURL: false),
              let raw = comps.queryItems?.first(where: { $0.name == "url" })?.value,
              let target = validatedURL(raw, kind: "img") else {
            task.didFailWithError(NSError(domain: "eh", code: 403, userInfo: [NSLocalizedDescriptionKey: "bad image url"]))
            return
        }
        let rawRef = comps.queryItems?.first(where: { $0.name == "ref" })?.value
        var req = URLRequest(url: target, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: 30)
        req.setValue(Self.pageUA, forHTTPHeaderField: "User-Agent")
        req.setValue("image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8", forHTTPHeaderField: "Accept")
        req.setValue(Self.acceptLanguage, forHTTPHeaderField: "Accept-Language")
        req.setValue(validReferer(rawRef, fallback: "e-hentai.org"), forHTTPHeaderField: "Referer")

        let key = ObjectIdentifier(task as AnyObject)
        let dt = URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if self.stopped.contains(key) { return }
                self.running.removeValue(forKey: key)
                if let err = err {
                    task.didFailWithError(err)
                    return
                }
                guard let http = resp as? HTTPURLResponse, let data = data, http.statusCode == 200, !data.isEmpty else {
                    task.didFailWithError(NSError(domain: "eh", code: -1, userInfo: [NSLocalizedDescriptionKey: "image upstream error"]))
                    return
                }
                var headers: [String: String] = [
                    "Content-Type": http.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream",
                    "Content-Length": String(data.count),
                    "Cache-Control": "private, max-age=86400",
                ]
                if headers["Content-Type"] == nil { headers["Content-Type"] = "application/octet-stream" }
                guard let out = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
                task.didReceive(out)
                task.didReceive(data)
                task.didFinish()
            }
        }
        running[key] = dt
        dt.resume()
    }

    // MARK: - 校验工具

    private func validatedURL(_ raw: String?, kind: String) -> URL? {
        guard let raw = raw, let u = URL(string: raw), u.scheme?.lowercased() == "https", let host = u.host?.lowercased() else { return nil }
        if kind == "img" {
            let ok = host == "ehgt.org" || host == "e-hentai.org" || host == "exhentai.org"
                || host.hasSuffix(".ehgt.org") || host.hasSuffix(".hath.network")
            return ok ? u : nil
        }
        return Self.pageHosts.contains(host) ? u : nil
    }

    private func validReferer(_ raw: String?, fallback: String) -> String {
        if let raw = raw, let u = URL(string: raw), u.scheme?.lowercased() == "https",
           let host = u.host?.lowercased(), Self.pageHosts.contains(host) {
            return u.absoluteString
        }
        return "https://\(fallback)/"
    }

    /// 响应头只能是 ASCII：非可见字符替换为 '?' 并截断
    private func asciiHeader(_ s: String, _ maxLen: Int) -> String {
        let mapped = s.unicodeScalars.map { u -> Character in
            let v = u.value
            return (v >= 32 && v <= 126) ? Character(String(u)) : "?"
        }
        return String(String(mapped).prefix(maxLen))
    }

    private func cookieNamesFor(_ url: URL) -> String {
        let cs = HTTPCookieStorage.shared.cookies(for: url) ?? []
        return cs.map { $0.name }.sorted().joined(separator: ",")
    }

    // MARK: - JS → Native 消息

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "ehstorage" {
            if let dict = message.body as? [String: Any], let data = dict["data"] as? [String: Any],
               let raw = try? JSONSerialization.data(withJSONObject: data), let str = String(data: raw, encoding: .utf8) {
                UserDefaults.standard.set(str, forKey: storageKey)
            }
            return
        }
        guard message.name == "ehapi", let dict = message.body as? [String: Any] else { return }
        let id = dict["id"] as? Int ?? 0
        let method = ((dict["method"] as? String) ?? "GET").uppercased()
        let path = (dict["path"] as? String) ?? ""
        let bodyStr = dict["body"] as? String
        Task { [weak self] in
            guard let self = self else { return }
            let result = await self.handleAPI(method: method, path: path, body: bodyStr)
            DispatchQueue.main.async {
                guard let webView = self.webView else { return }
                self.resolve(id: id, on: webView, payload: result)
            }
        }
    }

    private func resolve(id: Int, on webView: WKWebView, payload: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: payload), let json = String(data: data, encoding: .utf8) else { return }
        webView.evaluateJavaScript("window.__ehResolve(\(id), \(json));", completionHandler: nil)
    }

    // MARK: - 原生 API 实现（替换 server.mjs）

    private func handleAPI(method: String, path: String, body: String?) async -> [String: Any] {
        guard let comps = URLComponents(string: path) else {
            return jsonResponse(status: 400, object: ["error": "BAD_PATH", "message": "bad api path"])
        }
        switch comps.path {
        case "/api/status": return apiStatus()
        case "/api/health": return jsonResponse(status: 200, object: ["ok": true])
        case "/api/proxy": return await apiProxy(comps)
        case "/api/login": return await apiLogin(body)
        case "/api/logout": return apiLogout()
        case "/api/cookies": return apiImportCookies(body)
        default: return jsonResponse(status: 404, object: ["error": "NOT_FOUND"])
        }
    }

    private func stringify(_ obj: Any) -> String {
        if let data = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: data, encoding: .utf8) { return s }
        return "{}"
    }

    private func jsonResponse(status: Int, object: Any, headers: [String: String] = [:]) -> [String: Any] {
        var h = ["Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store"]
        for (k, v) in headers { h[k] = v }
        return ["status": status, "headers": h, "body": stringify(object)]
    }

    private func textResponse(status: Int, body: String, contentType: String, extra: [String: String] = [:]) -> [String: Any] {
        var h = ["Content-Type": contentType, "Cache-Control": "no-store"]
        for (k, v) in extra { h[k] = v }
        return ["status": status, "headers": h, "body": body]
    }

    private func decodeText(_ data: Data) -> String {
        return String(data: data, encoding: .utf8) ?? String(data: data, encoding: .isoLatin1) ?? ""
    }

    // MARK: Cookie 工具

    private func relevantCookies() -> [HTTPCookie] {
        return (HTTPCookieStorage.shared.cookies ?? []).filter {
            let d = $0.domain.lowercased()
            return d.contains("e-hentai.org") || d.contains("exhentai.org")
        }
    }

    private func cookieNames() -> Set<String> {
        return Set(relevantCookies().map { $0.name })
    }

    private func statusObject() -> [String: Any] {
        let cs = relevantCookies()
        let names = Set(cs.map { $0.name })
        let logged = names.contains("ipb_member_id") && names.contains("ipb_pass_hash")
        let memberAny: Any = cs.first(where: { $0.name == "ipb_member_id" })?.value ?? NSNull()
        return [
            "loggedIn": logged,
            "hasIgneous": names.contains("igneous"),
            "memberId": memberAny,
            "cookieCount": cs.count,
            "proxy": ["source": "ios", "url": ""],
            "mock": false,
        ]
    }

    private func apiStatus() -> [String: Any] {
        return jsonResponse(status: 200, object: statusObject())
    }

    private func absorbCookies(from response: HTTPURLResponse, url: URL) {
        var fields: [String: String] = [:]
        for (k, v) in response.allHeaderFields {
            if let ks = k as? String, let vs = v as? String { fields[ks] = vs }
        }
        for c in HTTPCookie.cookies(withResponseHeaderFields: fields, for: url) {
            HTTPCookieStorage.shared.setCookie(c)
        }
    }

    private func setJarCookie(name: String, value: String) {
        for domain in [".e-hentai.org", ".exhentai.org"] {
            let props: [HTTPCookiePropertyKey: Any] = [
                .name: name, .value: value, .domain: domain, .path: "/",
                .expires: Date().addingTimeInterval(31536000),
            ]
            if let c = HTTPCookie(properties: props) {
                HTTPCookieStorage.shared.setCookie(c)
            }
        }
    }

    // MARK: 网络错误 → 中文提示

    private func errorPayload(_ error: Error, host: String) -> [String: Any] {
        let ns = error as NSError
        if ns.domain == NSURLErrorDomain {
            switch ns.code {
            case NSURLErrorTimedOut, NSURLErrorCannotConnectToHost:
                return jsonResponse(status: 502, object: [
                    "error": "UPSTREAM_FETCH", "code": "CONNECT_TIMEOUT",
                    "message": "连接 \(host) 超时：当前网络无法直连该站点",
                    "hint": "请在 iPhone 上开启可访问 E-Hentai 的 VPN / 代理后再点「重试」（本 App 走手机系统网络）。",
                ])
            case NSURLErrorCannotFindHost, NSURLErrorDNSLookupFailed:
                return jsonResponse(status: 502, object: [
                    "error": "UPSTREAM_FETCH", "code": "DNS",
                    "message": "无法解析域名 \(host)（DNS 异常或被污染）",
                    "hint": "请在 iPhone 上开启可访问 E-Hentai 的 VPN / 代理后再点「重试」。",
                ])
            case NSURLErrorNotConnectedToInternet:
                return jsonResponse(status: 502, object: [
                    "error": "UPSTREAM_FETCH", "code": "OFFLINE",
                    "message": "手机当前没有网络连接",
                    "hint": "检查蜂窝数据 / Wi-Fi 后重试。",
                ])
            case NSURLErrorNetworkConnectionLost:
                return jsonResponse(status: 502, object: [
                    "error": "UPSTREAM_FETCH", "code": "RESET",
                    "message": "与 \(host) 的连接被中断",
                    "hint": "换节点或稍后点「重试」。",
                ])
            case NSURLErrorSecureConnectionFailed, NSURLErrorServerCertificateUntrusted,
                 NSURLErrorServerCertificateHasBadDate, NSURLErrorServerCertificateNotYetValid,
                 NSURLErrorServerCertificateHasUnknownRoot:
                return jsonResponse(status: 502, object: [
                    "error": "UPSTREAM_FETCH", "code": "TLS",
                    "message": "与 \(host) 的 HTTPS 握手失败",
                    "hint": "检查代理节点或系统时间后重试。",
                ])
            default: break
            }
        }
        return jsonResponse(status: 502, object: [
            "error": "UPSTREAM_FETCH", "code": "FETCH",
            "message": "无法连接 \(host)：\(error.localizedDescription)",
        ])
    }

    // MARK: /api/proxy

    private func apiProxy(_ comps: URLComponents) async -> [String: Any] {
        let target = comps.queryItems?.first(where: { $0.name == "url" })?.value ?? ""
        let fallbackHost = target.contains("exhentai") ? "exhentai.org" : (target.contains("forums.") ? "forums.e-hentai.org" : "e-hentai.org")
        let rawRef = comps.queryItems?.first(where: { $0.name == "referer" || $0.name == "ref" })?.value
        guard let u = validatedURL(target, kind: "page") else {
            return jsonResponse(status: 403, object: ["error": "BAD_URL", "message": "只允许代理 E-Hentai / ExHentai / 论坛的 https 页面地址"])
        }
        let host = u.host?.lowercased() ?? fallbackHost
        var req = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 12)
        req.setValue(Self.pageUA, forHTTPHeaderField: "User-Agent")
        req.setValue("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", forHTTPHeaderField: "Accept")
        req.setValue(Self.acceptLanguage, forHTTPHeaderField: "Accept-Language")
        req.setValue(validReferer(rawRef, fallback: fallbackHost), forHTTPHeaderField: "Referer")

        let started = Date()
        let recorder = RedirectRecorder()
        let config = URLSessionConfiguration.default
        config.httpCookieStorage = .shared
        config.httpShouldSetCookies = true
        config.requestCachePolicy = .reloadIgnoringLocalCacheData
        config.timeoutIntervalForRequest = 12
        config.timeoutIntervalForResource = 25
        let session = URLSession(configuration: config, delegate: recorder, delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }
        do {
            let (data, resp) = try await session.data(for: req)
            guard let http = resp as? HTTPURLResponse else {
                return jsonResponse(status: 502, object: ["error": "UPSTREAM_FETCH", "message": "上游返回异常"])
            }
            if http.statusCode >= 400 {
                let hint = http.statusCode == 403 ? "403 常见于代理出口 IP 被站点限制：换一个节点，或确认已登录 / Cookie 有效。" : ""
                return jsonResponse(status: 502, object: [
                    "error": "UPSTREAM_STATUS", "code": "HTTP_\(http.statusCode)", "status": http.statusCode,
                    "message": "站点返回 HTTP \(http.statusCode)" + (http.statusCode == 403 ? "（可能被站点防火墙拦截，换节点/网络或稍后再试）" : ""),
                    "hint": hint,
                ])
            }
            let text = decodeText(data)
            let extra: [String: String] = [
                "X-Eh-Final": asciiHeader(http.url?.absoluteString ?? "", 400),
                "X-Eh-Hops": asciiHeader(recorder.hops.joined(separator: " | "), 500),
                "X-Eh-Cookie": asciiHeader(cookieNamesFor(u), 200),
                "X-Eh-Ct": asciiHeader(http.value(forHTTPHeaderField: "Content-Type") ?? "", 80),
                "X-Eh-Ms": String(Int(Date().timeIntervalSince(started) * 1000)),
            ]
            return textResponse(status: 200, body: text, contentType: "text/html; charset=utf-8", extra: extra)
        } catch {
            return errorPayload(error, host: host)
        }
    }

    // MARK: /api/login

    private final class NoRedirectDelegate: NSObject, URLSessionTaskDelegate {
        static let shared = NoRedirectDelegate()
        func urlSession(_ session: URLSession, task: URLSessionTask,
                        willPerformHTTPRedirection response: HTTPURLResponse,
                        newRequest request: URLRequest,
                        completionHandler: @escaping (URLRequest?) -> Void) {
            completionHandler(nil)
        }
    }

    private func firstMatch(_ text: String, pattern: String, dotAll: Bool = false) -> String? {
        let opts: NSRegularExpression.Options = dotAll ? [.dotMatchesLineSeparators, .caseInsensitive] : [.caseInsensitive]
        guard let re = try? NSRegularExpression(pattern: pattern, options: opts) else { return nil }
        let ns = text as NSString
        guard let m = re.firstMatch(in: text, options: [], range: NSRange(location: 0, length: ns.length)), m.numberOfRanges > 1 else { return nil }
        return ns.substring(with: m.range(at: 1))
    }

    private func stripTags(_ text: String) -> String {
        let noTags = text.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
        return noTags.components(separatedBy: .whitespacesAndNewlines).filter { !$0.isEmpty }.joined(separator: " ")
    }

    private func apiLogin(_ body: String?) async -> [String: Any] {
        guard let body = body, let data = body.data(using: .utf8),
              let raw = try? JSONSerialization.jsonObject(with: data),
              let obj = raw as? [String: Any],
              let user = (obj["username"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !user.isEmpty,
              let pass = obj["password"] as? String, !pass.isEmpty else {
            return jsonResponse(status: 400, object: ["ok": false, "error": "请输入账号和密码"])
        }
        var formComps = URLComponents()
        formComps.queryItems = [
            URLQueryItem(name: "UserName", value: user),
            URLQueryItem(name: "PassWord", value: pass),
            URLQueryItem(name: "submit", value: "Log me in"),
            URLQueryItem(name: "CookieDate", value: "1"),
            URLQueryItem(name: "temporary_https", value: "off"),
        ]
        let form = formComps.percentEncodedQuery ?? ""

        let cfg = URLSessionConfiguration.default
        cfg.httpCookieStorage = .shared
        cfg.httpShouldSetCookies = true
        let session = URLSession(configuration: cfg, delegate: NoRedirectDelegate.shared, delegateQueue: nil)
        defer { session.finishTasksAndInvalidate() }

        var current = URL(string: "https://forums.e-hentai.org/index.php?act=Login&CODE=01")!
        var method = "POST"
        var reqBody: Data? = form.data(using: .utf8)
        var html = ""

        for _ in 0..<6 {
            var req = URLRequest(url: current, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 25)
            req.httpMethod = method
            req.httpBody = reqBody
            req.setValue(Self.pageUA, forHTTPHeaderField: "User-Agent")
            req.setValue("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8", forHTTPHeaderField: "Accept")
            req.setValue(Self.acceptLanguage, forHTTPHeaderField: "Accept-Language")
            req.setValue("https://forums.e-hentai.org/index.php?act=Login&CODE=00", forHTTPHeaderField: "Referer")
            if method == "POST" {
                req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
                req.setValue("https://forums.e-hentai.org", forHTTPHeaderField: "Origin")
            }
            do {
                let (respData, resp) = try await session.data(for: req)
                guard let http = resp as? HTTPURLResponse else { break }
                absorbCookies(from: http, url: current)
                if (300..<400).contains(http.statusCode),
                   let loc = http.value(forHTTPHeaderField: "Location"),
                   let next = URL(string: loc, relativeTo: current)?.absoluteURL,
                   let h = next.host?.lowercased(), Self.pageHosts.contains(h) {
                    current = next
                    method = "GET"
                    reqBody = nil
                    continue
                }
                html = decodeText(respData)
                break
            } catch {
                var payload = errorPayload(error, host: "forums.e-hentai.org")
                payload["body"] = stringify(["ok": false, "error": "登录请求失败", "hint": errorPayloadHints(error, host: "forums.e-hentai.org")])
                return payload
            }
        }

        if let name = firstMatch(html, pattern: "You are now logged in as:\\s*(.+?)<") {
            let clean = stripTags(name)
            if let exURL = URL(string: "https://exhentai.org/") {
                var r = URLRequest(url: exURL, cachePolicy: .reloadIgnoringLocalAndRemoteCacheData, timeoutInterval: 15)
                r.setValue(Self.pageUA, forHTTPHeaderField: "User-Agent")
                r.setValue("text/html,application/xhtml+xml", forHTTPHeaderField: "Accept")
                r.setValue("https://e-hentai.org/", forHTTPHeaderField: "Referer")
                if let pair = try? await session.data(for: r), let http = pair.1 as? HTTPURLResponse {
                    absorbCookies(from: http, url: exURL)
                }
            }
            var out = statusObject()
            out["ok"] = true
            out["name"] = clean
            return jsonResponse(status: 200, object: out)
        }

        var msg = "登录失败：账号或密码错误"
        let errMatch = firstMatch(html, pattern: "The error returned was:</h4>\\s*<p>(.+?)</p>", dotAll: true)
            ?? firstMatch(html, pattern: "<span class=\"postcolor\">(.+?)</span>", dotAll: true)
        if let em = errMatch {
            msg = "登录失败：" + stripTags(em)
        } else if html.isEmpty {
            msg = "登录失败：站点未返回内容"
        }
        return jsonResponse(status: 200, object: ["ok": false, "error": msg])
    }

    private func errorPayloadHints(_ error: Error, host: String) -> String {
        let p = errorPayload(error, host: host)
        let bodyStr = p["body"] as? String ?? ""
        if let d = bodyStr.data(using: .utf8), let obj = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let hint = obj["hint"] as? String {
            return hint
        }
        return ""
    }

    // MARK: /api/logout & /api/cookies

    private func apiLogout() -> [String: Any] {
        for c in HTTPCookieStorage.shared.cookies ?? [] {
            HTTPCookieStorage.shared.deleteCookie(c)
        }
        return jsonResponse(status: 200, object: ["ok": true])
    }

    private func apiImportCookies(_ body: String?) -> [String: Any] {
        guard let body = body, let data = body.data(using: .utf8),
              let raw = try? JSONSerialization.jsonObject(with: data),
              let obj = raw as? [String: Any], let cookieStr = obj["cookie"] as? String else {
            return jsonResponse(status: 400, object: ["ok": false, "error": "没有识别到合法的 Cookie（形如 name=value; ...）"])
        }
        let parts = cookieStr.components(separatedBy: CharacterSet(charactersIn: ";\n\r"))
        var count = 0
        for part in parts {
            let line = part.trimmingCharacters(in: .whitespacesAndNewlines)
            guard let eq = line.firstIndex(of: "=") else { continue }
            let name = String(line[..<eq]).trimmingCharacters(in: .whitespacesAndNewlines)
            let value = String(line[line.index(after: eq)...]).trimmingCharacters(in: .whitespacesAndNewlines)
            if name.isEmpty { continue }
            if !value.isEmpty { setJarCookie(name: name, value: value) }
            count += 1
        }
        if count == 0 {
            return jsonResponse(status: 400, object: ["ok": false, "error": "没有识别到合法的 Cookie（形如 name=value; ...）"])
        }
        var out = statusObject()
        out["ok"] = true
        out["count"] = count
        return jsonResponse(status: 200, object: out)
    }

    // MARK: - 导航（外部链接交给 Safari）

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if let url = navigationAction.request.url, let scheme = url.scheme?.lowercased(), scheme != Self.scheme {
            if ["http", "https", "mailto"].contains(scheme) {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for navigationAction: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = navigationAction.request.url {
            UIApplication.shared.open(url)
        }
        return nil
    }

    // MARK: - 注入脚本（localStorage 垫片 + fetch → 原生桥）

    private static func bridgeScript(initialStorage: String) -> String {
        return #"""
(function () {
  if (window.__EH_BRIDGE__) { return; }
  window.__EH_BRIDGE__ = true;
  window.__EH_NATIVE__ = true;

  var initial = \#(initialStorage);
  var store = {};
  try {
    var parsed = JSON.parse(initial || '{}');
    for (var k in parsed) {
      if (Object.prototype.hasOwnProperty.call(parsed, k)) { store[k] = String(parsed[k]); }
    }
  } catch (e) {}
  function persist() {
    try { window.webkit.messageHandlers.ehstorage.postMessage({ data: store }); } catch (e) {}
  }
  var base = {
    getItem: function (k) { k = String(k); return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { k = String(k); store[k] = String(v); persist(); },
    removeItem: function (k) { k = String(k); delete store[k]; persist(); },
    clear: function () { store = {}; persist(); },
    key: function (i) { var ks = Object.keys(store); i = Number(i); return (i >= 0 && i < ks.length) ? ks[i] : null; }
  };
  Object.defineProperty(base, 'length', { get: function () { return Object.keys(store).length; } });
  var shim = base;
  try {
    shim = new Proxy(base, {
      ownKeys: function () { return Object.keys(store); },
      getOwnPropertyDescriptor: function (t, k) {
        if (Object.prototype.hasOwnProperty.call(store, k)) {
          return { enumerable: true, configurable: true, writable: true, value: store[k] };
        }
        return Object.getOwnPropertyDescriptor(t, k);
      },
      get: function (t, k) {
        if (typeof k === 'string' && Object.prototype.hasOwnProperty.call(store, k)) { return store[k]; }
        return t[k];
      },
      set: function (t, k, v) { if (typeof k === 'string') { t.setItem(k, v); return true; } return false; },
      deleteProperty: function (t, k) { if (typeof k === 'string') { t.removeItem(k); return true; } return true; }
    });
  } catch (e) {}
  try {
    Object.defineProperty(window, 'localStorage', { value: shim, configurable: true });
  } catch (e) {}

  var seq = 0;
  var pending = {};
  window.__ehResolve = function (id, payload) {
    var p = pending[id];
    if (!p) { return; }
    delete pending[id];
    if (payload && payload.__err) { p.reject(new Error(String(payload.__err))); return; }
    p.resolve(payload);
  };
  function callNative(method, path, body) {
    return new Promise(function (resolve, reject) {
      var id = ++seq;
      pending[id] = { resolve: resolve, reject: reject };
      try {
        window.webkit.messageHandlers.ehapi.postMessage({ id: id, method: method, path: path, body: body || null });
      } catch (e) {
        delete pending[id];
        reject(e);
      }
    });
  }
  var origFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : ((input && input.url) || '');
    var method = ((init && init.method) || 'GET').toUpperCase();
    var path = url;
    var prefix = 'ehapp://local';
    if (url.indexOf(prefix) === 0) { path = url.slice(prefix.length) || '/'; }
    if (path.indexOf('/api/') === 0 && path.indexOf('/api/img') !== 0) {
      var body = (init && init.body != null) ? String(init.body) : null;
      return callNative(method, path, body).then(function (res) {
        var status = (res && res.status) || 200;
        var headers = (res && res.headers) || {};
        var text = (res && res.body != null) ? res.body : '';
        return new Response(text, { status: status, headers: headers });
      });
    }
    if (origFetch) { return origFetch(input, init); }
    return Promise.reject(new Error('fetch unavailable'));
  };
})();
"""#
    }
}
