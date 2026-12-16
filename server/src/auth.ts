import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto"

const secret = process.env.TOKEN_KEY || "discordai-dev-only-change-before-deploy"

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex")
  const hash = scryptSync(password, salt, 32).toString("hex")
  return `${salt}:${hash}`
}

export function checkPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(":")
  if (!salt || !hash) return false
  const actual = scryptSync(password, salt, 32)
  const expected = Buffer.from(hash, "hex")
  if (actual.length !== expected.length) return false
  return timingSafeEqual(actual, expected)
}

type Claims = { sub: string; username: string; exp: number }

function b64(value: string) {
  return Buffer.from(value).toString("base64url")
}

export function signToken(user: { id: string; username: string }) {
  const header = b64(JSON.stringify({ alg: "HS256", typ: "JWT" }))
  const body = b64(
    JSON.stringify({
      sub: user.id,
      username: user.username,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    }),
  )
  const data = `${header}.${body}`
  const sig = createHmac("sha256", secret).update(data).digest("base64url")
  return `${data}.${sig}`
}

export function readToken(token: string | undefined): Claims | null {
  if (!token) return null
  const [header, body, sig] = token.split(".")
  if (!header || !body || !sig) return null
  const data = `${header}.${body}`
  const expected = createHmac("sha256", secret).update(data).digest("base64url")
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as Claims
    if (!claims.sub || !claims.username || claims.exp < Date.now()) return null
    return claims
  } catch {
    return null
  }
}

export function bearer(header: string | undefined) {
  if (!header?.startsWith("Bearer ")) return null
  return readToken(header.slice(7))
}
