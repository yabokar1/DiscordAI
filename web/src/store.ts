import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit"
import { useDispatch, useSelector, type TypedUseSelectorHook } from "react-redux"
import type { Channel, Member, Message, ServerInfo, User, VoicePerson } from "./types"

type SessionState = { token: string | null; user: User | null }

function loadSession(): SessionState {
  const token = localStorage.getItem("discordai.token")
  const raw = localStorage.getItem("discordai.user")
  if (!token || !raw) return { token: null, user: null }
  try {
    return { token, user: JSON.parse(raw) as User }
  } catch {
    return { token: null, user: null }
  }
}

const session = createSlice({
  name: "session",
  initialState: loadSession(),
  reducers: {
    loggedIn(state, action: PayloadAction<{ token: string; user: User }>) {
      state.token = action.payload.token
      state.user = action.payload.user
    },
    loggedOut(state) {
      state.token = null
      state.user = null
    },
  },
})

type DeskState = {
  ready: boolean
  servers: ServerInfo[]
  channels: Channel[]
  members: Member[]
  messages: Record<string, Message[]>
  activeServerId: string
  activeChannelId: string
  online: string[]
  voice: Record<string, VoicePerson[]>
  voiceChannelId: string | null
  muted: boolean
  deafened: boolean
  noiseOn: boolean
  roomNoise: boolean
}

const desk = createSlice({
  name: "desk",
  initialState: {
    ready: false,
    servers: [],
    channels: [],
    members: [],
    messages: {},
    activeServerId: "",
    activeChannelId: "",
    online: [],
    voice: {},
    voiceChannelId: null,
    muted: false,
    deafened: false,
    noiseOn: true,
    roomNoise: false,
  } as DeskState,
  reducers: {
    deskLoaded(
      state,
      action: PayloadAction<{ servers: ServerInfo[]; channels: Channel[]; members: Member[] }>,
    ) {
      state.servers = action.payload.servers
      state.channels = action.payload.channels
      state.members = action.payload.members
      state.ready = true
      if (!state.activeServerId) {
        const server = action.payload.servers[0]
        const channel = action.payload.channels.find((item) => item.serverId === server?.id && item.kind === "text")
        state.activeServerId = server?.id ?? ""
        state.activeChannelId = channel?.id ?? ""
      }
    },
    serverChosen(state, action: PayloadAction<string>) {
      state.activeServerId = action.payload
      const channel = state.channels.find((item) => item.serverId === action.payload && item.kind === "text")
      state.activeChannelId = channel?.id ?? ""
    },
    channelChosen(state, action: PayloadAction<string>) {
      state.activeChannelId = action.payload
    },
    messagesLoaded(state, action: PayloadAction<{ channelId: string; messages: Message[] }>) {
      const incoming = action.payload.messages
      const known = new Set(incoming.map((message) => message.id))
      const extras = (state.messages[action.payload.channelId] ?? []).filter((message) => !known.has(message.id))
      state.messages[action.payload.channelId] = [...incoming, ...extras].sort((a, b) =>
        a.createdAt.localeCompare(b.createdAt),
      )
    },
    messageReceived(state, action: PayloadAction<Message>) {
      const list = state.messages[action.payload.channelId] ?? []
      if (list.some((message) => message.id === action.payload.id)) return
      list.push(action.payload)
      state.messages[action.payload.channelId] = list
    },
    presenceReceived(state, action: PayloadAction<string[]>) {
      state.online = action.payload
    },
    rosterReceived(state, action: PayloadAction<Record<string, VoicePerson[]>>) {
      state.voice = action.payload
    },
    voiceJoined(state, action: PayloadAction<string>) {
      state.voiceChannelId = action.payload
    },
    voiceLeft(state) {
      state.voiceChannelId = null
      state.muted = false
      state.deafened = false
      state.noiseOn = true
      state.roomNoise = false
    },
    noiseSet(state, action: PayloadAction<boolean>) {
      state.noiseOn = action.payload
    },
    roomNoiseSet(state, action: PayloadAction<boolean>) {
      state.roomNoise = action.payload
    },
    micSet(state, action: PayloadAction<boolean>) {
      state.muted = action.payload
    },
    deafSet(state, action: PayloadAction<boolean>) {
      state.deafened = action.payload
      if (action.payload) state.muted = true
    },
  },
})

export const { loggedIn, loggedOut } = session.actions
export const {
  deskLoaded,
  serverChosen,
  channelChosen,
  messagesLoaded,
  messageReceived,
  presenceReceived,
  rosterReceived,
  voiceJoined,
  voiceLeft,
  micSet,
  deafSet,
  noiseSet,
  roomNoiseSet,
} = desk.actions

export const store = configureStore({
  reducer: { session: session.reducer, desk: desk.reducer },
})

export type RootState = ReturnType<typeof store.getState>
export type AppDispatch = typeof store.dispatch
export const useAppDispatch: () => AppDispatch = useDispatch
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector

export function saveSession(token: string, user: User) {
  localStorage.setItem("discordai.token", token)
  localStorage.setItem("discordai.user", JSON.stringify(user))
}

export function clearSession() {
  localStorage.removeItem("discordai.token")
  localStorage.removeItem("discordai.user")
}
