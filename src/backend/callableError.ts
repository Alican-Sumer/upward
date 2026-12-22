// The Firebase Functions SDK (0.15+) ends every callable error message with the HTTP status,
// e.g. "That username is taken. [409]". The server writes those messages for people to read,
// so the app shows them without it.

/** The message without the trailing " [409]" the SDK adds. */
export function readableMessage(message: string) {
  return message.replace(/\s*\[\d{3}\]$/, '');
}
