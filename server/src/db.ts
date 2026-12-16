import { mkdirSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { hashPassword } from "./auth.js"

export type PublicUser = { id: string; username: string; agent: number }
export type Channel = {
  id: string
  serverId: string
  name: string
  kind: "text" | "voice"
  position: number
  topic: string
}
export type DeskMessage = {
  id: string
  channelId: string
  authorId: string
  authorName: string
  agent: number
  body: string
  createdAt: string
}

mkdirSync(path.resolve("data"), { recursive: true })

const db = new DatabaseSync(path.resolve("data/discordai.db"))
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    agent INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS servers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    mark TEXT NOT NULL,
    color TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS memberships (
    user_id TEXT NOT NULL,
    server_id TEXT NOT NULL,
    PRIMARY KEY (user_id, server_id)
  );
  CREATE TABLE IF NOT EXISTS channels (
    id TEXT PRIMARY KEY,
    server_id TEXT NOT NULL,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    position INTEGER NOT NULL,
    topic TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    channel_id TEXT NOT NULL,
    author_id TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS reads (
    user_id TEXT NOT NULL,
    channel_id TEXT NOT NULL,
    seen_at TEXT NOT NULL,
    PRIMARY KEY (user_id, channel_id)
  );
`)

function all<T>(sql: string, ...args: (string | number)[]) {
  return db.prepare(sql).all(...args).map((row) => ({ ...(row as object) })) as T[]
}

function one<T>(sql: string, ...args: (string | number)[]) {
  const row = db.prepare(sql).get(...args)
  return row ? ({ ...(row as object) } as T) : null
}

function seed() {
  if (one("SELECT id FROM users LIMIT 1")) return
  const people = [
    ["yonis", "yonis@discordai.dev"],
    ["mira", "mira@discordai.dev"],
    ["devon", "devon@discordai.dev"],
  ] as const
  const ids = Object.fromEntries(people.map(([name]) => [name, randomUUID()]))
  const guide = randomUUID()
  const insertUser = db.prepare(
    "INSERT INTO users (id, username, email, password_hash, agent) VALUES (?, ?, ?, ?, ?)",
  )
  for (const [name, email] of people) {
    insertUser.run(ids[name], name, email, hashPassword("northline"), 0)
  }
  insertUser.run(guide, "Guide", "guide@discordai.dev", "!", 1)

  const home = randomUUID()
  const lab = randomUUID()
  db.prepare("INSERT INTO servers (id, name, mark, color) VALUES (?, ?, ?, ?)").run(home, "DiscordAI", "D", "#5865f2")
  db.prepare("INSERT INTO servers (id, name, mark, color) VALUES (?, ?, ?, ?)").run(lab, "Lab", "L", "#3ba55d")

  const member = db.prepare("INSERT INTO memberships (user_id, server_id) VALUES (?, ?)")
  for (const serverId of [home, lab]) {
    for (const userId of [...Object.values(ids), guide]) member.run(userId, serverId)
  }

  const channel = db.prepare(
    "INSERT INTO channels (id, server_id, name, kind, position, topic) VALUES (?, ?, ?, ?, ?, ?)",
  )
  const general = randomUUID()
  const engineering = randomUUID()
  const ship = randomUUID()
  const standup = randomUUID()
  const sandbox = randomUUID()
  const pair = randomUUID()
  channel.run(general, home, "general", "text", 0, "Say hello. Guide stays quiet until you call it.")
  channel.run(engineering, home, "engineering", "text", 1, "Slot lock, cache, and what Guide is allowed to say.")
  channel.run(ship, home, "ship", "text", 2, "What is going out.")
  channel.run(standup, home, "Standup", "voice", 3, "")
  channel.run(sandbox, lab, "sandbox", "text", 0, "A second server, so the rail is not a single icon.")
  channel.run(pair, lab, "Pair", "voice", 1, "")

  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
  const message = db.prepare(
    "INSERT INTO messages (id, channel_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)",
  )
  const say = (channelId: string, author: string, body: string, minutes: number) =>
    message.run(randomUUID(), channelId, author, body, ago(minutes))

  say(general, ids.devon, "Pushed the desk layout. The rail stays narrow on purpose.", 42)
  say(general, ids.mira, "Guide should only speak when someone asks or hits Brief.", 36)
  say(general, ids.yonis, "Agreed. I'll keep it out of the stream unless someone calls it.", 30)
  say(engineering, ids.mira, "The booking API is dropping duplicate slot claims. I can reproduce it with two tabs.", 26)
  say(engineering, ids.devon, "Agreed. Let's ship the conditional update today and leave the Redis cache for Thursday.", 22)
  say(engineering, ids.yonis, "I'll take the slot lock. Devon, can you watch the Amplify logs after 4?", 18)
  say(engineering, ids.mira, "Do we still want the agent brief on by default in #engineering?", 14)
  say(engineering, ids.devon, "Yes. Brief stays manual so it doesn't talk over the channel.", 11)
  say(engineering, ids.yonis, "Going with a manual Brief button and @guide for questions.", 8)
  say(ship, ids.mira, "Holding the Amplify notes until the slot lock is in.", 6)
  say(sandbox, ids.devon, "Lab is for the voice check. Join Pair from a second window.", 4)
}

seed()

export function userByEmail(email: string) {
  return one<{ id: string; username: string; email: string; password_hash: string; agent: number }>(
    "SELECT id, username, email, password_hash, agent FROM users WHERE email = ?",
    email.toLowerCase(),
  )
}

export function userByName(username: string) {
  return one<{ id: string }>("SELECT id FROM users WHERE username = ?", username)
}

export function userByLogin(emailOrName: string) {
  const key = emailOrName.trim().toLowerCase()
  if (key.includes("@")) return userByEmail(key)
  return one<{ id: string; username: string; email: string; password_hash: string; agent: number }>(
    "SELECT id, username, email, password_hash, agent FROM users WHERE lower(username) = ?",
    key,
  )
}

export function createUser(username: string, email: string, password: string) {
  const id = randomUUID()
  db.prepare("INSERT INTO users (id, username, email, password_hash, agent) VALUES (?, ?, ?, ?, 0)").run(
    id,
    username,
    email.toLowerCase(),
    hashPassword(password),
  )
  const servers = all<{ id: string }>("SELECT id FROM servers")
  const member = db.prepare("INSERT INTO memberships (user_id, server_id) VALUES (?, ?)")
  for (const server of servers) member.run(id, server.id)
  return { id, username }
}

export function publicUser(id: string) {
  return one<PublicUser>("SELECT id, username, agent FROM users WHERE id = ?", id)
}

export function isMember(userId: string, serverId: string) {
  return Boolean(one("SELECT 1 AS ok FROM memberships WHERE user_id = ? AND server_id = ?", userId, serverId))
}

export function deskFor(userId: string) {
  const servers = all<{ id: string; name: string; mark: string; color: string }>(
    `SELECT s.id, s.name, s.mark, s.color
     FROM servers s JOIN memberships m ON m.server_id = s.id
     WHERE m.user_id = ? ORDER BY s.name`,
    userId,
  )
  const channels = all<Channel>(
    `SELECT c.id, c.server_id AS serverId, c.name, c.kind, c.position, c.topic
     FROM channels c JOIN memberships m ON m.server_id = c.server_id
     WHERE m.user_id = ? ORDER BY c.position`,
    userId,
  )
  const members = all<{ id: string; username: string; agent: number; serverId: string }>(
    `SELECT u.id, u.username, u.agent, m.server_id AS serverId
     FROM users u JOIN memberships m ON m.user_id = u.id
     WHERE m.server_id IN (SELECT server_id FROM memberships WHERE user_id = ?)
     ORDER BY u.agent DESC, u.username`,
    userId,
  )
  return { servers, channels, members }
}

export function channelFor(userId: string, channelId: string) {
  return one<Channel & { serverId: string }>(
    `SELECT c.id, c.server_id AS serverId, c.name, c.kind, c.position, c.topic
     FROM channels c JOIN memberships m ON m.server_id = c.server_id
     WHERE c.id = ? AND m.user_id = ?`,
    channelId,
    userId,
  )
}

export function messagesFor(channelId: string) {
  return all<DeskMessage>(
    `SELECT m.id, m.channel_id AS channelId, m.author_id AS authorId, u.username AS authorName,
            u.agent AS agent, m.body, m.created_at AS createdAt
     FROM messages m JOIN users u ON u.id = m.author_id
     WHERE m.channel_id = ? ORDER BY m.created_at ASC LIMIT 200`,
    channelId,
  )
}

export function transcript(channelId: string) {
  return messagesFor(channelId).map((message) => ({
    author: message.authorName,
    body: message.body,
    agent: message.agent === 1,
  }))
}

export function addMessage(channelId: string, authorId: string, body: string) {
  const id = randomUUID()
  const createdAt = new Date().toISOString()
  db.prepare("INSERT INTO messages (id, channel_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)").run(
    id,
    channelId,
    authorId,
    body,
    createdAt,
  )
  return one<DeskMessage>(
    `SELECT m.id, m.channel_id AS channelId, m.author_id AS authorId, u.username AS authorName,
            u.agent AS agent, m.body, m.created_at AS createdAt
     FROM messages m JOIN users u ON u.id = m.author_id WHERE m.id = ?`,
    id,
  )!
}

export function guideId() {
  return one<{ id: string }>("SELECT id FROM users WHERE agent = 1 LIMIT 1")?.id ?? null
}

export function markRead(userId: string, channelId: string) {
  db.prepare(
    `INSERT INTO reads (user_id, channel_id, seen_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id, channel_id) DO UPDATE SET seen_at = excluded.seen_at`,
  ).run(userId, channelId, new Date().toISOString())
}

export function markServerTextRead(userId: string, serverId: string) {
  const channels = all<{ id: string }>("SELECT id FROM channels WHERE server_id = ? AND kind = 'text'", serverId)
  for (const channel of channels) markRead(userId, channel.id)
}

export function missedTranscript(userId: string, serverId: string) {
  return all<DeskMessage>(
    `SELECT m.id, m.channel_id AS channelId, m.author_id AS authorId, u.username AS authorName,
            u.agent AS agent, m.body, m.created_at AS createdAt
     FROM messages m
     JOIN channels c ON c.id = m.channel_id
     JOIN users u ON u.id = m.author_id
     LEFT JOIN reads r ON r.user_id = ? AND r.channel_id = c.id
     WHERE c.server_id = ? AND c.kind = 'text' AND u.agent = 0 AND m.author_id != ?
       AND (r.seen_at IS NULL OR m.created_at > r.seen_at)
     ORDER BY m.created_at ASC`,
    userId,
    serverId,
    userId,
  ).map((message) => ({
    author: message.authorName,
    body: message.body,
    agent: false,
  }))
}

export function memberChannelIds(userId: string) {
  return all<{ id: string }>(
    `SELECT c.id FROM channels c JOIN memberships m ON m.server_id = c.server_id WHERE m.user_id = ?`,
    userId,
  ).map((row) => row.id)
}
