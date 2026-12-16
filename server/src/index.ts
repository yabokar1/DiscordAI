import cors from "cors"
import express from "express"
import { createServer } from "node:http"
import { Server } from "socket.io"
import { answerQuestion, suggestMessage, writeBrief, writeCatchup } from "./agent.js"
import { bearer, checkPassword, signToken } from "./auth.js"
import {
  addMessage,
  channelFor,
  createUser,
  deskFor,
  guideId,
  isMember,
  markRead,
  markServerTextRead,
  memberChannelIds,
  messagesFor,
  missedTranscript,
  publicUser,
  transcript,
  userByEmail,
  userByLogin,
  userByName,
} from "./db.js"

const app = express()
app.use(cors({ origin: true, credentials: true }))
app.use(express.json({ limit: "32kb" }))

function userFrom(req: express.Request) {
  const claims = bearer(req.header("authorization"))
  if (!claims) return null
  return publicUser(claims.sub)
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true })
})

app.post("/api/auth/register", (req, res) => {
  const username = String(req.body?.username ?? "").trim()
  const email = String(req.body?.email ?? "").trim().toLowerCase()
  const password = String(req.body?.password ?? "")
  if (!/^[a-zA-Z0-9_]{3,20}$/.test(username)) {
    res.status(400).json({ error: "Username needs 3–20 letters, numbers, or underscores." })
    return
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    res.status(400).json({ error: "Enter a real email." })
    return
  }
  if (password.length < 8) {
    res.status(400).json({ error: "Password needs at least 8 characters." })
    return
  }
  if (userByEmail(email) || userByName(username)) {
    res.status(409).json({ error: "That email or username is already in use." })
    return
  }
  const user = createUser(username, email, password)
  res.status(201).json({ token: signToken(user), user })
})

app.post("/api/auth/login", (req, res) => {
  const email = String(req.body?.email ?? "").trim()
  const password = String(req.body?.password ?? "")
  const row = userByLogin(email)
  if (!row || row.agent === 1 || !checkPassword(password, row.password_hash)) {
    res.status(401).json({ error: "Use yonis@discordai.dev and the password northline." })
    return
  }
  res.json({ token: signToken({ id: row.id, username: row.username }), user: { id: row.id, username: row.username } })
})

app.get("/api/me", (req, res) => {
  const user = userFrom(req)
  if (!user || user.agent === 1) {
    res.status(401).json({ error: "Sign in again." })
    return
  }
  res.json({ user: { id: user.id, username: user.username } })
})

app.get("/api/desk", (req, res) => {
  const user = userFrom(req)
  if (!user) {
    res.status(401).json({ error: "Sign in again." })
    return
  }
  res.json({ user: { id: user.id, username: user.username }, ...deskFor(user.id) })
})

app.get("/api/channels/:id/messages", (req, res) => {
  const user = userFrom(req)
  const channel = user && channelFor(user.id, req.params.id)
  if (!user || !channel) {
    res.status(404).json({ error: "Channel not found." })
    return
  }
  if (channel.kind === "text") markRead(user.id, channel.id)
  res.json({ messages: messagesFor(channel.id) })
})

const httpServer = createServer(app)
const io = new Server(httpServer, { cors: { origin: true, credentials: true } })

type VoicePeer = { socketId: string; userId: string; username: string; channelId: string }
const voice = new Map<string, VoicePeer>()
const socketsByUser = new Map<string, Set<string>>()
const lastAgentCall = new Map<string, number>()

function onlineIds() {
  return [...socketsByUser.keys()]
}

function roster() {
  const byChannel: Record<string, { userId: string; username: string }[]> = {}
  for (const peer of voice.values()) {
    const list = byChannel[peer.channelId] ?? []
    if (!list.some((item) => item.userId === peer.userId)) {
      list.push({ userId: peer.userId, username: peer.username })
    }
    byChannel[peer.channelId] = list
  }
  return byChannel
}

function leaveVoice(socketId: string) {
  const peer = voice.get(socketId)
  if (!peer) return
  voice.delete(socketId)
  io.to(`voice:${peer.channelId}`).emit("voice:peer-left", { socketId })
  io.emit("voice:roster", roster())
}

function publish(message: NonNullable<ReturnType<typeof addMessage>>) {
  io.to(`channel:${message.channelId}`).emit("message:new", message)
}

async function replyTo(channelId: string, question: string) {
  const authorId = guideId()
  if (!authorId) return null
  const body = await answerQuestion(question, transcript(channelId))
  const message = addMessage(channelId, authorId, body)
  publish(message)
  return message
}

function paced(userId: string, bucket = "agent") {
  const key = `${bucket}:${userId}`
  const now = Date.now()
  const previous = lastAgentCall.get(key) ?? 0
  if (now - previous < 2500) return false
  lastAgentCall.set(key, now)
  return true
}

app.post("/api/channels/:id/messages", async (req, res) => {
  const user = userFrom(req)
  const channel = user && channelFor(user.id, req.params.id)
  if (!user || !channel || channel.kind !== "text") {
    res.status(404).json({ error: "Channel not found." })
    return
  }
  const body = String(req.body?.body ?? "").trim()
  if (!body) {
    res.status(400).json({ error: "Write a message." })
    return
  }
  if (body.length > 2000) {
    res.status(400).json({ error: "Keep it under 2000 characters." })
    return
  }
  const message = addMessage(channel.id, user.id, body)
  publish(message)
  let reply = null
  if (/^@guide\b/i.test(body)) {
    if (!paced(user.id)) {
      res.status(429).json({ error: "Give Guide a second.", message })
      return
    }
    reply = await replyTo(channel.id, body.replace(/^@guide\b/i, "").trim())
  }
  res.status(201).json({ message, reply })
})

app.post("/api/channels/:id/brief", async (req, res) => {
  const user = userFrom(req)
  const channel = user && channelFor(user.id, req.params.id)
  if (!user || !channel || channel.kind !== "text") {
    res.status(404).json({ error: "Channel not found." })
    return
  }
  const authorId = guideId()
  if (!authorId) {
    res.status(500).json({ error: "Guide is missing." })
    return
  }
  if (!paced(user.id)) {
    res.status(429).json({ error: "Give Guide a second." })
    return
  }
  const body = await writeBrief(transcript(channel.id))
  const message = addMessage(channel.id, authorId, body)
  publish(message)
  res.status(201).json({ message })
})

app.post("/api/channels/:id/catchup", async (req, res) => {
  const user = userFrom(req)
  const channel = user && channelFor(user.id, req.params.id)
  if (!user || !channel || channel.kind !== "voice") {
    res.status(404).json({ error: "Voice channel not found." })
    return
  }
  const missed = missedTranscript(user.id, channel.serverId)
  if (!missed.length) {
    res.json({ caughtUp: true, brief: "You're caught up. Nothing new was decided while you were away.", missed: 0 })
    return
  }
  if (!paced(user.id, "catchup")) {
    res.status(429).json({ error: "Give Guide a second." })
    return
  }
  const brief = await writeCatchup(missed)
  markServerTextRead(user.id, channel.serverId)
  res.json({ caughtUp: false, brief, missed: missed.length })
})

app.post("/api/channels/:id/suggest", async (req, res) => {
  const user = userFrom(req)
  const channel = user && channelFor(user.id, req.params.id)
  if (!user || !channel || channel.kind !== "text") {
    res.status(404).json({ error: "Channel not found." })
    return
  }
  const draft = String(req.body?.draft ?? "").slice(0, 2000)
  if (!paced(user.id, "suggest")) {
    res.status(429).json({ error: "Give Guide a second." })
    return
  }
  const suggestion = await suggestMessage(draft, transcript(channel.id), user.username)
  res.json({ suggestion })
})

io.use((socket, next) => {
  const claims = bearer(`Bearer ${String(socket.handshake.auth?.token ?? "")}`)
  const user = claims && publicUser(claims.sub)
  if (!user || user.agent === 1) {
    next(new Error("unauthorized"))
    return
  }
  socket.data.user = { id: user.id, username: user.username }
  next()
})

io.on("connection", (socket) => {
  const user = socket.data.user as { id: string; username: string }
  const mine = socketsByUser.get(user.id) ?? new Set<string>()
  mine.add(socket.id)
  socketsByUser.set(user.id, mine)
  for (const channelId of memberChannelIds(user.id)) socket.join(`channel:${channelId}`)
  io.emit("presence", onlineIds())
  socket.emit("voice:roster", roster())

  socket.on("voice:join", (payload: { channelId?: string }) => {
    const channelId = String(payload?.channelId ?? "")
    const channel = channelFor(user.id, channelId)
    if (!channel || channel.kind !== "voice" || !isMember(user.id, channel.serverId)) return
    leaveVoice(socket.id)
    const peer: VoicePeer = { socketId: socket.id, userId: user.id, username: user.username, channelId }
    voice.set(socket.id, peer)
    socket.join(`voice:${channelId}`)
    const peers = [...voice.values()]
      .filter((item) => item.channelId === channelId && item.socketId !== socket.id)
      .map(({ socketId, userId, username }) => ({ socketId, userId, username }))
    socket.emit("voice:peers", { channelId, peers })
    socket.to(`voice:${channelId}`).emit("voice:peer-joined", {
      socketId: socket.id,
      userId: user.id,
      username: user.username,
    })
    io.emit("voice:roster", roster())
  })

  socket.on("voice:leave", () => leaveVoice(socket.id))

  socket.on("voice:signal", (payload: { to?: string; description?: unknown; candidate?: unknown }) => {
    const to = String(payload?.to ?? "")
    if (!to || to === socket.id || !voice.has(socket.id)) return
    io.to(to).emit("voice:signal", {
      from: socket.id,
      description: payload.description,
      candidate: payload.candidate,
    })
  })

  socket.on("disconnect", () => {
    const set = socketsByUser.get(user.id)
    set?.delete(socket.id)
    if (set && set.size === 0) socketsByUser.delete(user.id)
    leaveVoice(socket.id)
    io.emit("presence", onlineIds())
  })
})

const port = Number(process.env.PORT || 4000)
httpServer.listen(port, () => {
  console.log(`DiscordAI server on http://127.0.0.1:${port}`)
})
