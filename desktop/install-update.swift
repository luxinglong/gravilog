import AppKit
import Darwin
import Foundation

@main
struct GravilogUpdate {
  @MainActor static func main() async {
    let args = CommandLine.arguments
    guard args.count == 5, let pid = Int32(args[1]), pid > 1 else { return }
    let installed = args[2]
    let candidate = args[3]
    let staging = URL(fileURLWithPath: candidate).deletingLastPathComponent()
    guard staging.lastPathComponent.hasPrefix(".gravilog-update-"),
          staging.deletingLastPathComponent().path == URL(fileURLWithPath: installed).deletingLastPathComponent().path,
          candidate.hasSuffix("/Gravilog.app"), installed.hasSuffix(".app") else { return }

    for _ in 0..<300 where kill(pid, 0) == 0 {
      try? await Task.sleep(nanoseconds: 100_000_000)
    }
    guard kill(pid, 0) != 0, errno == ESRCH else {
      try? FileManager.default.removeItem(at: staging)
      return
    }

    let configuration = NSWorkspace.OpenConfiguration()
    configuration.createsNewApplicationInstance = true
    if !args[4].isEmpty { configuration.arguments = ["--user-data-dir=" + args[4]] }
    let appURL = URL(fileURLWithPath: installed)
    guard renameatx_np(AT_FDCWD, candidate, AT_FDCWD, installed, UInt32(RENAME_SWAP)) == 0 else {
      try? FileManager.default.removeItem(at: staging)
      _ = try? await NSWorkspace.shared.openApplication(at: appURL, configuration: configuration)
      return
    }

    do {
      _ = try await NSWorkspace.shared.openApplication(at: appURL, configuration: configuration)
      try? FileManager.default.removeItem(at: staging)
    } catch {
      if renameatx_np(AT_FDCWD, candidate, AT_FDCWD, installed, UInt32(RENAME_SWAP)) == 0 {
        try? FileManager.default.removeItem(at: staging)
        _ = try? await NSWorkspace.shared.openApplication(at: appURL, configuration: configuration)
      }
      let alert = NSAlert()
      alert.messageText = "Gravilog 更新未完成"
      alert.informativeText = "旧版本仍可恢复。请从应用程序目录打开 Gravilog，或重试安装。"
      alert.runModal()
    }
  }
}
