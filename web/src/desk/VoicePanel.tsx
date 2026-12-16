import { useEffect, useRef, useState } from "react"
import { api } from "../api"
import { useAppSelector } from "../store"
import type { Channel } from "../types"

export type LinkStats = { rttMs: number | null; lossPct: number | null; filled: boolean }

type Catchup = { caughtUp: boolean; brief: string; missed: number }

type Props = {
  channel: Channel
  onJoin: () => void
  onLeave: () => void
  stats: () => Promise<LinkStats>
}

export function VoicePanel({ channel, onJoin, onLeave, stats }: Props) {
  const desk = useAppSelector((state) => state.desk)
  const people = desk.voice[channel.id] ?? []
  const joined = desk.voiceChannelId === channel.id
  const [catchup, setCatchup] = useState<Catchup | null>(null)
  const [link, setLink] = useState<LinkStats>({ rttMs: null, lossPct: null, filled: false })
  const [simulated, setSimulated] = useState(false)
  const statsRef = useRef(stats)
  statsRef.current = stats

  useEffect(() => {
    if (!joined) {
      setCatchup(null)
      setSimulated(false)
      return
    }
    api<Catchup>(`/api/channels/${channel.id}/catchup`, { method: "POST" })
      .then(setCatchup)
      .catch((err: unknown) =>
        setCatchup({
          caughtUp: true,
          brief: err instanceof Error ? err.message : "Guide could not read what you missed.",
          missed: 0,
        }),
      )
  }, [joined, channel.id])

  useEffect(() => {
    if (!joined) return
    let stop = false
    const tick = () => {
      statsRef.current()
        .then((next) => {
          if (!stop) setLink(next)
        })
        .catch(() => undefined)
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [joined])

  const filled = simulated || link.filled

  return (
    <section className="voice-stage">
      <header className="chat-head">
        <div>
          <strong>{channel.name}</strong>
          <span>Voice channel</span>
        </div>
        {joined ? (
          <button className="danger" type="button" onClick={onLeave}>
            Disconnect
          </button>
        ) : (
          <button className="primary" type="button" onClick={onJoin}>
            Join voice
          </button>
        )}
      </header>
      {joined && (
        <div className="meter">
          <span>Delay {link.rttMs === null ? "—" : `${link.rttMs} ms`}</span>
          <span>Loss {link.lossPct === null ? "—" : `${link.lossPct}%`}</span>
          <span className={filled ? "pill hot" : "pill"}>{filled ? "Filled" : "Live"}</span>
          <button type="button" className="text-button inline" onClick={() => setSimulated((value) => !value)}>
            {simulated ? "Stop simulating loss" : "Simulate a bad link"}
          </button>
        </div>
      )}
      <div className="stage">
        {catchup && (
          <article className="catchup">
            <header>
              <strong>Guide</strong>
              <em>LATE JOIN</em>
            </header>
            <p className="plain">{catchup.brief}</p>
          </article>
        )}
        {people.length === 0 && <p className="empty-voice">No one is in {channel.name} yet.</p>}
        {people.map((person) => (
          <article key={person.userId} className={filled ? "tile filled" : "tile"}>
            <span className="avatar xl">{person.username.slice(0, 1).toUpperCase()}</span>
            <strong>{person.username}</strong>
            <span>{filled ? "Filled" : "In voice"}</span>
          </article>
        ))}
      </div>
    </section>
  )
}
