import Foundation

/// A person's own file, never left cut short: written beside its place, flushed
/// to the disk, and swapped in. A reader, or the next launch after the app
/// ended part way, finds the file as it was or as it is now. What the system
/// keeps for it stays: when it was made, its tags, and who may read it.
enum WholeFile {
  /// `data` as the whole of the file at `link`. Throws, with the file as it was, where there's nowhere to put the new one.
  static func write(_ data: Data, to link: URL) throws {
    // A link's file, not the link: the link stays one.
    let url = link.resolvingSymlinksInPath()
    let fm = FileManager.default
    // One nobody may write stays as it is, though its folder would let another take its place.
    if fm.fileExists(atPath: url.path), access(url.path, W_OK) != 0 { throw refused() }
    // The system's own place for this, on the same volume: never in a folder that is watched, or shared as it changes.
    let scratch = try fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: url, create: true)
    defer { try? fm.removeItem(at: scratch) }
    let staged = scratch.appendingPathComponent(url.lastPathComponent)
    try data.write(to: staged)
    try place(staged, over: url)
  }

  /// Move the finished file `staged` over the one at `url`, in one step, flushed first.
  static func place(_ staged: URL, over url: URL) throws {
    let was = open(url.path, O_RDONLY | O_NOFOLLOW)
    if was >= 0 {
      defer { close(was) }
      var old = stat()
      if fstat(was, &old) == 0, (old.st_mode & S_IFMT) == S_IFREG {
        let new = open(staged.path, O_RDWR)
        if new >= 0 {
          // Tags and the rest of what is kept beside its content, then who may read it. Not kept: written all the same.
          fcopyfile(was, new, nil, copyfile_flags_t(COPYFILE_XATTR | COPYFILE_ACL))
          fchmod(new, old.st_mode & 0o7777)
          close(new)
        }
        let made = Date(timeIntervalSince1970: TimeInterval(old.st_birthtimespec.tv_sec) + TimeInterval(old.st_birthtimespec.tv_nsec) / 1e9)
        try? FileManager.default.setAttributes([.creationDate: made], ofItemAtPath: staged.path)
      }
    }
    try flush(staged)
    if rename(staged.path, url.path) == 0 { return }
    let why = refused()
    // A document opened by itself: its folder isn't the app's to rename in, and the system may still swap it.
    guard isRefusal(why), (try? FileManager.default.replaceItemAt(url, withItemAt: staged)) != nil else { throw why }
  }

  private static func refused() -> NSError {
    NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
  }

  private static func isRefusal(_ error: Error) -> Bool {
    let error = error as NSError
    if error.domain == NSPOSIXErrorDomain { return error.code == Int(EPERM) || error.code == Int(EACCES) }
    return error.domain == NSCocoaErrorDomain && error.code == NSFileWriteNoPermissionError
  }

  /// The same, as one change to anything else that has the file (iCloud, Files, another editor). In place only where nothing else is allowed.
  static func writeCoordinated(_ data: Data, to url: URL) throws {
    try coordinated(url) { target in
      do {
        try write(data, to: target)
      } catch {
        // Refused a new file there, though this one may be written (a document opened by itself). Never for anything
        // else: on a full disk, writing in place is what would cut it short.
        guard isRefusal(error), access(target.path, W_OK) == 0 else { throw error }
        try data.write(to: target)
      }
    }
  }

  static func placeCoordinated(_ staged: URL, over url: URL) throws {
    try coordinated(url) { try place(staged, over: $0) }
  }

  private static func coordinated(_ url: URL, _ body: (URL) throws -> Void) throws {
    var refused: NSError?
    var failed: Error?
    NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: .forReplacing, error: &refused) { target in
      do { try body(target) } catch { failed = error }
    }
    if let error = refused ?? failed { throw error }
  }

  /// On the disk before it takes the place of anything: a file renamed over another before that is an empty one after a power cut.
  private static func flush(_ url: URL) throws {
    var now = stat()
    // A folder moved, or a link, has nothing of its own to wait for.
    guard lstat(url.path, &now) == 0, (now.st_mode & S_IFMT) == S_IFREG else { return }
    let file = open(url.path, O_RDONLY)
    guard file >= 0 else { throw refused() }
    defer { close(file) }
    if fsync(file) != 0 { throw refused() }
  }
}
