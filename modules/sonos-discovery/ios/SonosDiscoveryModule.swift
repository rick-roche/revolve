import Darwin
import ExpoModulesCore
import Foundation

private final class SonosBonjourScanner: NSObject, NetServiceBrowserDelegate, NetServiceDelegate {
  private var browser: NetServiceBrowser?
  private var services: [NetService] = []
  private var resolvedHosts: [String] = []
  private var seenHosts = Set<String>()
  private var finished = false
  private var maxTimer: DispatchWorkItem?
  private var settleTimer: DispatchWorkItem?
  private let onComplete: ([String]) -> Void

  init(onComplete: @escaping ([String]) -> Void) {
    self.onComplete = onComplete
    super.init()
  }

  func start(timeoutMs: Int) {
    let clampedMs = min(max(timeoutMs, 500), 8000)
    DispatchQueue.main.async { [weak self] in
      guard let self, !self.finished else { return }
      let maxWork = DispatchWorkItem { [weak self] in
        self?.finish()
      }
      self.maxTimer = maxWork
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(clampedMs), execute: maxWork)

      let browser = NetServiceBrowser()
      browser.delegate = self
      browser.schedule(in: .main, forMode: .common)
      self.browser = browser
      browser.searchForServices(ofType: "_sonos._tcp.", inDomain: "local.")
    }
  }

  func netServiceBrowser(
    _ browser: NetServiceBrowser,
    didFind service: NetService,
    moreComing: Bool
  ) {
    guard !finished else { return }
    services.append(service)
    service.delegate = self
    service.schedule(in: .main, forMode: .common)
    service.resolve(withTimeout: 3.0)
  }

  func netServiceBrowser(
    _ browser: NetServiceBrowser,
    didNotSearch errorDict: [String: NSNumber]
  ) {
    finish()
  }

  func netServiceDidResolveAddress(_ sender: NetService) {
    guard !finished else { return }
    var added = false
    if let addresses = sender.addresses {
      for data in addresses {
        if let ip = extractIPv4(from: data), recordHost(ip) {
          added = true
        }
      }
    }
    if let txtData = sender.txtRecordData() {
      let dict = NetService.dictionary(fromTXTRecord: txtData)
      if let locationData = dict["location"],
         let location = String(data: locationData, encoding: .utf8),
         let url = URL(string: location),
         let host = url.host,
         recordHost(host) {
        added = true
      }
    }
    if added && settleTimer == nil {
      let settleWork = DispatchWorkItem { [weak self] in
        self?.finish()
      }
      settleTimer = settleWork
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(450), execute: settleWork)
    }
  }

  private func recordHost(_ ip: String) -> Bool {
    guard !seenHosts.contains(ip) else { return false }
    seenHosts.insert(ip)
    resolvedHosts.append(ip)
    return true
  }

  private func extractIPv4(from data: Data) -> String? {
    return data.withUnsafeBytes { rawBuffer -> String? in
      guard let base = rawBuffer.baseAddress else { return nil }
      let sockaddrPtr = base.assumingMemoryBound(to: sockaddr.self)
      guard sockaddrPtr.pointee.sa_family == sa_family_t(AF_INET) else { return nil }
      let sinPtr = base.assumingMemoryBound(to: sockaddr_in.self)
      var addr = sinPtr.pointee.sin_addr
      var buffer = [CChar](repeating: 0, count: Int(INET_ADDRSTRLEN))
      guard inet_ntop(AF_INET, &addr, &buffer, socklen_t(INET_ADDRSTRLEN)) != nil else {
        return nil
      }
      return String(cString: buffer)
    }
  }

  private func finish() {
    guard !finished else { return }
    finished = true
    maxTimer?.cancel()
    maxTimer = nil
    settleTimer?.cancel()
    settleTimer = nil
    browser?.stop()
    browser?.remove(from: .main, forMode: .common)
    browser?.delegate = nil
    browser = nil
    for service in services {
      service.stop()
      service.remove(from: .main, forMode: .common)
      service.delegate = nil
    }
    services.removeAll()
    onComplete(resolvedHosts)
  }
}

public final class SonosDiscoveryModule: Module {
  private var activeScanners: [ObjectIdentifier: SonosBonjourScanner] = [:]

  public func definition() -> ModuleDefinition {
    Name("SonosDiscovery")

    AsyncFunction("discoverSpeakers") { (timeoutMs: Int, promise: Promise) in
      DispatchQueue.main.async { [weak self] in
        var scanner: SonosBonjourScanner?
        scanner = SonosBonjourScanner { [weak self, weak scanner] hosts in
          if let s = scanner {
            self?.activeScanners.removeValue(forKey: ObjectIdentifier(s))
          }
          promise.resolve(hosts)
        }
        if let s = scanner {
          self?.activeScanners[ObjectIdentifier(s)] = s
          s.start(timeoutMs: timeoutMs)
        } else {
          promise.resolve([String]())
        }
      }
    }
  }
}
