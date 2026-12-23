// Upward's Notification Service Extension (copied into ios/ by plugins/withNotificationService.js).
//
// Pushes from a person (follow requests, comments, kudos, party invites, friends training...)
// arrive with `mutable-content: 1` and, in Expo's `body` payload, `senderUid`, `senderName` and
// `avatarUrl`: a short-lived signed link to that member's profile photo (functions/src/avatar.ts).
// This turns them into communication notifications, so the sender's face leads the banner with the
// app icon as a badge. If intents can't be used, the photo is attached as an image instead, and if
// it can't be downloaded at all the notification is shown exactly as sent.

import Intents
import UserNotifications

class NotificationService: UNNotificationServiceExtension {
  private var contentHandler: ((UNNotificationContent) -> Void)?
  private var bestAttempt: UNMutableNotificationContent?
  private var task: URLSessionDataTask?
  private var delivered = false
  private let lock = NSLock()

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    self.contentHandler = contentHandler
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else {
      contentHandler(request.content)
      return
    }
    bestAttempt = content

    let data = Self.payload(content.userInfo)
    guard
      let urlString = data["avatarUrl"] as? String,
      let url = URL(string: urlString),
      let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http"
    else {
      deliver(content)
      return
    }
    let senderUid = (data["senderUid"] as? String) ?? ""
    let senderName = (data["senderName"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? content.title

    let configuration = URLSessionConfiguration.ephemeral
    configuration.timeoutIntervalForRequest = 5
    configuration.timeoutIntervalForResource = 5
    configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
    let session = URLSession(configuration: configuration)
    task = session.dataTask(with: url) { [weak self] body, response, _ in
      guard let self else { return }
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      guard status == 200, let body, !body.isEmpty else {
        self.deliver(content)
        return
      }
      self.present(content, image: body, senderUid: senderUid, senderName: senderName)
    }
    task?.resume()
  }

  override func serviceExtensionTimeWillExpire() {
    task?.cancel()
    if let bestAttempt { deliver(bestAttempt) }
  }

  // MARK: - Building the notification

  private func present(_ content: UNMutableNotificationContent, image: Data, senderUid: String, senderName: String) {
    let avatar = INImage(imageData: image)
    let handle = INPersonHandle(value: senderUid.isEmpty ? senderName : senderUid, type: .unknown)
    let sender = INPerson(
      personHandle: handle,
      nameComponents: nil,
      displayName: senderName,
      image: avatar,
      contactIdentifier: nil,
      customIdentifier: senderUid.isEmpty ? nil : senderUid
    )
    let intent = INSendMessageIntent(
      recipients: nil,
      outgoingMessageType: .outgoingMessageText,
      content: content.body,
      speakableGroupName: nil,
      conversationIdentifier: content.threadIdentifier.isEmpty ? senderUid : content.threadIdentifier,
      serviceName: nil,
      sender: sender,
      attachments: nil
    )
    intent.setImage(avatar, forParameterNamed: \.sender)

    let interaction = INInteraction(intent: intent, response: nil)
    interaction.direction = .incoming
    interaction.donate { [weak self] error in
      guard let self else { return }
      if error == nil, let updated = try? content.updating(from: intent) {
        self.deliver(updated)
      } else {
        // No intents (e.g. the Communication Notifications capability is missing): attach the photo.
        self.deliver(self.attaching(image, to: content))
      }
    }
  }

  private func attaching(_ image: Data, to content: UNMutableNotificationContent) -> UNNotificationContent {
    let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    let file = folder.appendingPathComponent("avatar.jpg")
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try image.write(to: file)
      let attachment = try UNNotificationAttachment(identifier: "avatar", url: file, options: nil)
      content.attachments = [attachment]
    } catch {
      // Shown without the photo.
    }
    return content
  }

  private func deliver(_ content: UNNotificationContent) {
    lock.lock()
    defer { lock.unlock() }
    guard !delivered, let contentHandler else { return }
    delivered = true
    contentHandler(content)
  }

  /// Expo puts the push's `data` under `body`; accept it at the top level too.
  private static func payload(_ userInfo: [AnyHashable: Any]) -> [String: Any] {
    if let body = userInfo["body"] as? [String: Any] { return body }
    if let body = userInfo["body"] as? String,
       let json = body.data(using: .utf8),
       let parsed = try? JSONSerialization.jsonObject(with: json) as? [String: Any] {
      return parsed
    }
    var flat: [String: Any] = [:]
    for (key, value) in userInfo { if let key = key as? String { flat[key] = value } }
    return flat
  }
}
