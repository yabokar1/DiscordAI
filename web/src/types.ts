export type User = { id: string; username: string }

export type ServerInfo = { id: string; name: string; mark: string; color: string }

export type Channel = {
  id: string
  serverId: string
  name: string
  kind: "text" | "voice"
  position: number
  topic: string
}

export type Member = { id: string; username: string; agent: number; serverId: string }

export type Message = {
  id: string
  channelId: string
  authorId: string
  authorName: string
  agent: number
  body: string
  createdAt: string
}

export type VoicePerson = { userId: string; username: string }

export type DeskPayload = {
  user: User
  servers: ServerInfo[]
  channels: Channel[]
  members: Member[]
}
