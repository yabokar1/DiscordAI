import { useEffect, useRef } from "react"
import { io, type Socket } from "socket.io-client"
import { api } from "../api"
import { Chat } from "../desk/Chat"
import { Members } from "../desk/Members"
import { Rail } from "../desk/Rail"
import { Sidebar } from "../desk/Sidebar"
import { VoicePanel } from "../desk/VoicePanel"
import {
  clearSession,
  deafSet,
  deskLoaded,
  loggedOut,
  messagesLoaded,
  messageReceived,
  micSet,
  presenceReceived,
  rosterReceived,
  useAppDispatch,
  useAppSelector,
  voiceJoined,
  voiceLeft,
} from "../store"
import type { DeskPayload, Message } from "../types"
import { VoiceSession } from "../voice"

export function DeskPage() {
  const dispatch = useAppDispatch()
  const token = useAppSelector((state) => state.session.token)
  const desk = useAppSelector((state) => state.desk)
  const socketRef = useRef<Socket | null>(null)
  const voiceRef = useRef<VoiceSession | null>(null)

  useEffect(() => {
    if (!token) return
    const socket = io({ auth: { token } })
    socketRef.current = socket
    socket.on("message:new", (message: Message) => dispatch(messageReceived(message)))
    socket.on("presence", (ids: string[]) => dispatch(presenceReceived(ids)))
    socket.on("voice:roster", (roster: Record<string, { userId: string; username: string }[]>) =>
      dispatch(rosterReceived(roster)),
    )
    voiceRef.current = new VoiceSession(socket)
    api<DeskPayload>("/api/desk")
      .then((payload) => dispatch(deskLoaded(payload)))
      .catch(() => {
        clearSession()
        dispatch(loggedOut())
      })
    return () => {
      voiceRef.current?.close()
      voiceRef.current = null
      socket.disconnect()
    }
  }, [token, dispatch])

  const channel = desk.channels.find((item) => item.id === desk.activeChannelId)
  const loaded = channel ? desk.messages[channel.id] : undefined

  useEffect(() => {
    if (!channel || channel.kind !== "text" || loaded) return
    api<{ messages: Message[] }>(`/api/channels/${channel.id}/messages`)
      .then((payload) => dispatch(messagesLoaded({ channelId: channel.id, messages: payload.messages })))
      .catch(() => undefined)
  }, [channel, loaded, dispatch])

  useEffect(() => {
    voiceRef.current?.setMuted(desk.muted || desk.deafened)
    voiceRef.current?.setDeafened(desk.deafened)
  }, [desk.muted, desk.deafened])

  useEffect(() => {
    voiceRef.current?.setSuppressed(desk.noiseOn)
    voiceRef.current?.setRoomNoise(desk.roomNoise)
  }, [desk.noiseOn, desk.roomNoise])

  function leaveVoice() {
    voiceRef.current?.leave()
    dispatch(voiceLeft())
    dispatch(micSet(false))
    dispatch(deafSet(false))
  }

  async function joinVoice() {
    if (!channel || channel.kind !== "voice") return
    await voiceRef.current?.join(channel.id)
    dispatch(voiceJoined(channel.id))
  }

  if (!desk.ready) return <div className="boot">Opening DiscordAI…</div>

  return (
    <div className="desk">
      <Rail />
      <Sidebar onVoiceLeave={leaveVoice} />
      <main>
        {channel?.kind === "voice" ? (
          <VoicePanel
            channel={channel}
            onJoin={() => void joinVoice()}
            onLeave={leaveVoice}
            stats={() => voiceRef.current?.stats() ?? Promise.resolve({ rttMs: null, lossPct: null, filled: false })}
            session={() => voiceRef.current}
          />
        ) : channel ? (
          <Chat channel={channel} />
        ) : (
          <div className="boot">Pick a channel.</div>
        )}
      </main>
      <Members />
    </div>
  )
}
