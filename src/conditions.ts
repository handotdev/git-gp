// Lighting is presentation only. Sharing the choice in the URL leaves a
// v1 replay byte-for-byte identical, including its timing and best ghost.
export function racePath(path: string, tail: string, night: boolean) {
  if (!night) return path + tail
  return path + '?night=1' + (tail.startsWith('?') ? '&' + tail.slice(1) : tail)
}
