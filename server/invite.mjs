// On managed deployments, the first six hex digits are a shared public
// routing window. They are never a seat credential. The remaining random
// portion is 156 bits for private races, 120 bits for Home & Away.
export function invite(random, window = process.env.GP_ROOM_WINDOW) {
  return window && /^[a-f0-9]{6}$/.test(window) ? window + random.slice(6) : random
}
