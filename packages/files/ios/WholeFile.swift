import Foundation

/// A person's own file, never left cut short: written beside its place, flushed
/// to the disk, and swapped in. A reader, or the next launch after the app
/// ended part way, finds the file as it was or as it is now. What the system
/// keeps for it stays: when it was made, its tags, and who may read it.
///
/// Not everywhere a file is kept allows that: a stick formatted as FAT, a
/// server's folder, another app's document. So each way is tried in turn, and
/// where none is allowed it's written where it is, with the old one kept in the
/// app's own folder until it's done. Only what would cut it short there too (no
/// room, a failing disk) refuses the save.
enum WholeFile {
  /// `data` as the whole of the file at `link`. Throws with the file as it was.
  static func write(_ data: Data, to link: URL) throws {
    // A link's file, not the link: the link stays one.
    let url = link.resolvingSymlinksInPath()
    try mayBeWritten(url)
    try put(at: url, as: link, contents: { data }) { try data.write(to: $0) }
  }

  /// A file nobody may write stays as it is, though its folder would let another take its place. Asked by opening it: a
  /// server's own rules aren't in its permissions.
  private static func mayBeWritten(_ url: URL) throws {
    let now = open(url.path, O_WRONLY | O_NONBLOCK)
    if now >= 0 { close(now) } else if [EACCES, EPERM, EROFS].contains(errno) { throw failure() }
  }

  /// Move the finished file `staged` over the one at `url`, in one step, flushed first.
  static func place(_ staged: URL, over url: URL) throws {
    try mayBeWritten(url)
    let why: Error
    do {
      try swapIn(staged, over: url)
      letGo(of: url)
      return
    } catch { why = error }
    // Another volume, or one that can't rename over a file: as `write` does it. A folder is only ever moved.
    guard !wouldCutShort(why), isFile(staged), isFile(url) || !exists(url) else { throw why }
    try put(at: url, as: url, contents: { try Data(contentsOf: staged) }) { try FileManager.default.copyItem(at: staged, to: $0) }
    try? FileManager.default.removeItem(at: staged)
  }

  /// `write`, as one change to anything else that has the file (iCloud, Files, another editor).
  static func writeCoordinated(_ data: Data, to url: URL) throws {
    var failed: Error?
    if let refused = coordinated(url, { target in do { try write(data, to: target) } catch { failed = error } }) { throw refused }
    if let failed { throw failed }
  }

  /// `place`, the same way.
  static func placeCoordinated(_ staged: URL, over url: URL) throws {
    var failed: Error?
    // What can't be coordinated is moved all the same, as rename(2) would.
    if coordinated(url, { target in do { try place(staged, over: target) } catch { failed = error } }) != nil { return try place(staged, over: url) }
    if let failed { throw failed }
  }

  /// Many finished files, each over the one it takes the place of, in order: all of them on the disk before the first
  /// is moved, and together one change to anything else that has `folder`, which they're in.
  static func placeAllCoordinated(_ moves: [(staged: URL, over: URL)], in folder: URL) throws {
    var failed: Error?
    func all() {
      // One that can't be written, and none of them is.
      do { for move in moves { try mayBeWritten(move.over) } } catch { return failed = error }
      let lock = NSLock()
      var why: Error?
      DispatchQueue.concurrentPerform(iterations: moves.count) { i in
        do { try prepare(moves[i].staged, over: moves[i].over) } catch {
          lock.lock()
          if why == nil || wouldCutShort(error) { why = error }
          lock.unlock()
        }
      }
      do {
        if let why, wouldCutShort(why) { throw why }
        for (staged, url) in moves {
          if why == nil, rename(staged.path, url.path) == 0 { letGo(of: url) } else { try place(staged, over: url) }
        }
      } catch { failed = error }
    }
    if coordinated(folder, { _ in all() }, as: []) != nil { all() }
    if let failed { throw failed }
  }

  /// Runs `body`, or returns why it couldn't be.
  private static func coordinated(_ url: URL, _ body: (URL) -> Void, as how: NSFileCoordinator.WritingOptions = .forReplacing) -> Error? {
    var refused: NSError?
    NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: url, options: how, error: &refused, byAccessor: body)
    return refused
  }

  // MARK: Each way in turn

  /// `asked`: the name it was written by, where that's a link to it.
  private static func put(at url: URL, as asked: URL, contents: () throws -> Data, stage: (URL) throws -> Void) throws {
    let fm = FileManager.default
    var made: [URL] = []
    defer { for one in made { try? fm.removeItem(at: one) } }
    var whole: URL?

    // The system's own place for this: never in a folder that is watched, or shared as it changes.
    if let scratch = try? fm.url(for: .itemReplacementDirectory, in: .userDomainMask, appropriateFor: url, create: true) {
      made.append(scratch)
      let staged = scratch.appendingPathComponent(url.lastPathComponent)
      do {
        try stage(staged)
        whole = staged
        try swapIn(staged, over: url)
        return letGo(of: url)
      } catch {
        // No room there says nothing of the file's own volume, where that is another.
        if wouldCutShort(error), sameVolume(scratch, url) { throw error }
      }
    }

    // Beside it. `.tmp-`: never taken for a document, and never synced.
    let beside = url.deletingLastPathComponent().appendingPathComponent(".tmp-\(UUID().uuidString)")
    do {
      made.append(beside)
      try stage(beside)
      whole = beside
      try swapIn(beside, over: url)
      return letGo(of: url)
    } catch {
      if wouldCutShort(error) { throw error }
    }

    // A document opened by itself: its folder isn't the app's to rename in, and the system may still swap it.
    if let whole, isFile(url) {
      do {
        _ = try fm.replaceItemAt(url, withItemAt: whole)
        return letGo(of: url)
      } catch {
        // Given up on part way, the old one can be left under another name.
        if !exists(url), let old = (error as NSError).userInfo["NSFileOriginalItemLocationKey"] as? URL { rename(old.path, url.path) }
        if wouldCutShort(error), exists(url) { throw error }
      }
    }
    try writeInPlace(try contents(), at: url, as: asked)
  }

  /// `staged`, with what the system keeps for the file at `url`, over it: one step, once it's on the disk.
  private static func swapIn(_ staged: URL, over url: URL) throws {
    try prepare(staged, over: url)
    if rename(staged.path, url.path) != 0 { throw failure() }
  }

  private static func prepare(_ staged: URL, over url: URL) throws {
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
    // A folder moved, or a link, has nothing of its own to wait for.
    if isFile(staged) {
      let file = open(staged.path, O_RDONLY)
      guard file >= 0 else { throw failure() }
      defer { close(file) }
      try flush(file)
    }
  }

  // MARK: Where it is

  /// `new` over what the file at `url` holds, which is kept in the app's own folder until it's there.
  private static func writeInPlace(_ new: Data, at url: URL, as asked: URL) throws {
    guard exists(url) else {
      let file = open(url.path, O_WRONLY | O_CREAT | O_EXCL, 0o644)
      guard file >= 0 else { throw failure() }
      do { try fill(file, with: new, over: Data()) } catch {
        unlink(url.path)
        throw error
      }
      return
    }
    // Cut short before, and not put back yet: what it was then is what's worth keeping.
    putBack(name(for: url), at: url)
    let old = try? Data(contentsOf: url)
    // Kept if it can be: with no room in the app's own folder, it's still put back should the write itself fail.
    let kept = old.flatMap { keep($0, while: new, at: url, as: asked) }
    let file = open(url.path, O_WRONLY)
    guard file >= 0 else {
      let why = failure()
      if let kept { close(kept); letGo(of: url) }
      throw why
    }
    do {
      try fill(file, with: new, over: old ?? Data())
      letGo(of: url)
    } catch {
      if let old, restore(old, at: url) { letGo(of: url) }
      if let kept { close(kept) }
      throw error
    }
    if let kept { close(kept) }
  }

  /// All of `new`, on the disk, in a file that holds `old`: where it's longer, the end first, so that with no room for
  /// it nothing has been written over. Closes `file`.
  private static func fill(_ file: Int32, with new: Data, over old: Data) throws {
    var open = true
    defer { if open { close(file) } }
    func put(_ range: Range<Int>) throws {
      try new.withUnsafeBytes { bytes in
        var at = range.lowerBound
        while at < range.upperBound {
          let wrote = pwrite(file, bytes.baseAddress! + at, range.upperBound - at, off_t(at))
          if wrote < 0 && errno == EINTR { continue }
          guard wrote > 0 else { throw failure() }
          at += wrote
        }
      }
    }
    let shared = min(old.count, new.count)
    if new.count > shared {
      try put(shared..<new.count)
      if shared > 0 { try flush(file) }
    }
    try put(0..<shared)
    if ftruncate(file, off_t(new.count)) != 0 { throw failure() }
    try flush(file)
    // A server says only now that it had no room.
    open = false
    if close(file) != 0 && errno != EINTR { throw failure() }
  }

  private static func restore(_ old: Data, at url: URL) -> Bool {
    let file = open(url.path, O_WRONLY)
    guard file >= 0 else { return false }
    // Often all there is to do: what ran out of room had only been put after its end.
    if ftruncate(file, off_t(old.count)) == 0, (try? Data(contentsOf: url)) == old { return close(file) == 0 }
    return (try? fill(file, with: old, over: old)) != nil
  }

  // MARK: What is kept until then

  /// Where. Each file by its path: what it held (`.was`), what is being written (`.now`), and where it is (`.plist`),
  /// which is there only once the others are whole.
  static var keptIn: URL? = {
    let mine = Bundle.main.bundleIdentifier ?? ProcessInfo.processInfo.processName
    return FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?.appendingPathComponent(mine).appendingPathComponent("being-written")
  }()

  private static func name(for url: URL) -> String {
    String(url.path.utf8.reduce(0xcbf2_9ce4_8422_2325 as UInt64) { ($0 ^ UInt64($1)) &* 0x100_0000_01b3 }, radix: 16)
  }

  private static func files(_ name: String) -> (was: URL, now: URL, part: URL, place: URL)? {
    guard let at = keptIn?.appendingPathComponent(name) else { return nil }
    return (at.appendingPathExtension("was"), at.appendingPathExtension("now"), at.appendingPathExtension("part"), at.appendingPathExtension("plist"))
  }

  #if os(macOS)
    private static let making: URL.BookmarkCreationOptions = .withSecurityScope
    private static let finding: URL.BookmarkResolutionOptions = [.withSecurityScope, .withoutUI, .withoutMounting]
  #else
    private static let making: URL.BookmarkCreationOptions = []
    private static let finding: URL.BookmarkResolutionOptions = [.withoutUI, .withoutMounting]
  #endif

  /// Held, by the lock on the file returned, for as long as this app is writing: a launch meanwhile leaves it be.
  private static func keep(_ old: Data, while new: Data, at url: URL, as asked: URL) -> Int32? {
    guard var folder = keptIn, let files = files(name(for: url)) else { return nil }
    try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    var alone = URLResourceValues()
    alone.isExcludedFromBackup = true
    try? folder.setResourceValues(alone)
    let held = open(files.was.path, O_RDWR | O_CREAT | O_TRUNC, 0o600)
    guard held >= 0 else { return nil }
    flock(held, LOCK_EX | LOCK_NB)
    do {
      var place: [String: Any] = ["path": url.path, "asked": asked.path]
      // What lets the next launch into a document the person gave this app.
      place["bookmark"] = (try? url.bookmarkData(options: making)) ?? (try? url.bookmarkData())
      let named = try PropertyListSerialization.data(fromPropertyList: place, format: .binary, options: 0)
      try fill(dup(held), with: old, over: Data())
      for (data, file) in [(new, files.now), (named, files.part)] {
        try fill(open(file.path, O_WRONLY | O_CREAT | O_TRUNC, 0o600), with: data, over: Data())
      }
      if rename(files.part.path, files.place.path) != 0 { throw failure() }
      return held
    } catch {
      letGo(of: url)
      close(held)
      return nil
    }
  }

  private static func letGo(of url: URL) { letGo(name(for: url)) }

  private static func letGo(_ name: String) {
    guard let files = files(name), exists(files.was) || exists(files.place) else { return }
    for file in [files.place, files.part, files.now, files.was] { unlink(file.path) }
  }

  /// Every file the app was ended in the middle of writing, put back as it was. Before anything is read: at launch.
  static func putBackCutShort() {
    guard let folder = keptIn, let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return }
    let cut = names.filter { $0.hasSuffix(".plist") }.map { String($0.dropLast(6)) }
    // Kept, but not wholly before the app ended: its file wasn't begun.
    for name in Set(names.map { ($0 as NSString).deletingPathExtension }).subtracting(cut) where !isBeingWritten(name) { letGo(name) }
    guard !cut.isEmpty else { return }
    let done = DispatchSemaphore(value: 0)
    DispatchQueue.global(qos: .userInitiated).async {
      for name in cut { reach(name) { url, _ in putBack(name, at: url) } }
      done.signal()
    }
    // A server that doesn't answer isn't waited for: it's put back when it does.
    _ = done.wait(timeout: .now() + 2)
  }

  /// The file kept as `name`, with leave to write it, as one change; and the names it goes by.
  private static func reach(_ name: String, _ body: (URL, _ names: [String]) -> Void) {
    guard let place = files(name)?.place, let data = try? Data(contentsOf: place),
          let kept = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
          let path = kept["path"] as? String else { return }
    var stale = false
    let marked = (kept["bookmark"] as? Data).flatMap { mark in
      (try? URL(resolvingBookmarkData: mark, options: finding, bookmarkDataIsStale: &stale)) ?? (try? URL(resolvingBookmarkData: mark, options: [.withoutUI, .withoutMounting], bookmarkDataIsStale: &stale))
    }
    let scoped = marked?.startAccessingSecurityScopedResource() == true
    defer { if scoped { marked?.stopAccessingSecurityScopedResource() } }
    let url = marked ?? URL(fileURLWithPath: path)
    let names = [kept["asked"] as? String ?? path, path, url.path]
    if coordinated(url, { body($0, names) }) != nil { body(url, names) }
  }

  /// Something in `folder` was erased, so nothing kept may bring it back. A file that is here is put back as it was,
  /// for what was erased to be taken out of it, and nothing of it is kept. One in something named `…ending` that isn't
  /// here, or can't be put back, loses what was kept of it, and only that it was cut short stays known, until it's
  /// written whole or `settled`. What's left of those: its path, and why (`away`, `torn`, or `busy`: being written now).
  static func clearKept(in folder: URL, ending: String) -> [[String: String]] {
    guard let at = keptIn, let all = try? FileManager.default.contentsOfDirectory(atPath: at.path) else { return [] }
    let roots = Set([folder.path, folder.resolvingSymlinksInPath().path])
    var left: [[String: String]] = []
    for name in all.filter({ $0.hasSuffix(".plist") }).map({ String($0.dropLast(6)) }) {
      reach(name) { url, names in
        let under = names.lazy.compactMap { n in roots.first { n == $0 || n.hasPrefix($0 + "/") }.map { n.dropFirst($0.count) } }.first
        guard let under, let files = files(name) else { return }
        // As the folder was named to us.
        let mine = folder.path + under
        let held = mine.lowercased().split(separator: "/").contains { $0.hasSuffix(ending) }
        if isBeingWritten(name) {
          if held { left.append(["path": mine, "state": "busy"]) }
          return
        }
        putBack(name, at: url)
        guard held, exists(files.place) else { return }
        unlink(files.was.path)
        unlink(files.now.path)
        left.append(["path": mine, "state": (try? Data(contentsOf: url, options: .mappedIfSafe)) == nil ? "away" : "torn"])
      }
    }
    return left
  }

  /// The file at `path`, which was cut short, is whole again by other means.
  static func settled(_ path: String) {
    guard let at = keptIn, let all = try? FileManager.default.contentsOfDirectory(atPath: at.path) else { return }
    let its = [path, URL(fileURLWithPath: path).resolvingSymlinksInPath().path]
    for name in all.filter({ $0.hasSuffix(".plist") }).map({ String($0.dropLast(6)) }) {
      reach(name) { _, names in if names.contains(where: its.contains), !isBeingWritten(name) { letGo(name) } }
    }
  }

  private static func isBeingWritten(_ name: String) -> Bool {
    guard let was = files(name)?.was else { return false }
    let held = open(was.path, O_RDONLY)
    guard held >= 0 else { return false }
    defer { close(held) }
    return flock(held, LOCK_EX | LOCK_NB) != 0
  }

  private static func putBack(_ name: String, at url: URL) {
    guard let files = files(name), exists(files.place), !isBeingWritten(name) else { return }
    guard let now = try? Data(contentsOf: url) else {
      // Deleted since; or its volume isn't here, and then it waits for the next launch.
      if !exists(url), exists(url.deletingLastPathComponent()) { letGo(name) }
      return
    }
    // Something in it was erased while it was away: only that it was cut short is known.
    guard let was = try? Data(contentsOf: files.was), let new = try? Data(contentsOf: files.now) else { return }
    // As it was, or all there. Or written since by something else, whose it is now.
    guard now != was, now != new, isPart(now, of: new, over: was) else { return letGo(name) }
    if restore(was, at: url) { letGo(name) }
  }

  /// Whether `now` is what a write of `new` over `was`, cut short, leaves: each byte one's or the other's, or not written yet.
  private static func isPart(_ now: Data, of new: Data, over was: Data) -> Bool {
    guard now.count >= min(new.count, was.count), now.count <= max(new.count, was.count) else { return false }
    return now.withUnsafeBytes { now in new.withUnsafeBytes { new in was.withUnsafeBytes { was in
      now.indices.allSatisfy { i in
        (i < new.count && now[i] == new[i]) || (i < was.count && now[i] == was[i]) || (now[i] == 0 && i >= was.count)
      }
    } } }
  }

  // MARK: What went wrong

  private static func failure() -> NSError {
    NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
  }

  /// Whether what went wrong would cut short a file written where it is, too.
  private static func wouldCutShort(_ error: Error) -> Bool {
    var next: NSError? = error as NSError
    while let error = next {
      if error.domain == NSPOSIXErrorDomain, [ENOSPC, EDQUOT, EFBIG, EIO, EROFS].contains(Int32(error.code)) { return true }
      if error.domain == NSCocoaErrorDomain, [NSFileWriteOutOfSpaceError, NSFileWriteVolumeReadOnlyError].contains(error.code) { return true }
      next = error.userInfo[NSUnderlyingErrorKey] as? NSError
    }
    return false
  }

  /// On the disk before it takes the place of anything: a file renamed over another before that is an empty one after a
  /// power cut. A volume that can't be asked to is one where there's nothing to wait for.
  private static func flush(_ file: Int32) throws {
    if fsync(file) != 0, ![EINVAL, ENOTSUP, EOPNOTSUPP, ENOSYS, ENOTTY].contains(errno) { throw failure() }
  }

  private static func sameVolume(_ a: URL, _ b: URL) -> Bool {
    var one = stat(), other = stat()
    return stat(a.path, &one) == 0 && stat(b.deletingLastPathComponent().path, &other) == 0 && one.st_dev == other.st_dev
  }

  private static func exists(_ url: URL) -> Bool {
    var now = stat()
    return lstat(url.path, &now) == 0
  }

  private static func isFile(_ url: URL) -> Bool {
    var now = stat()
    return lstat(url.path, &now) == 0 && (now.st_mode & S_IFMT) == S_IFREG
  }
}
