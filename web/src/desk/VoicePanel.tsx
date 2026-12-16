import { useEffect, useRef, useState } from "react"
import { api } from "../api"
import { noiseSet, roomNoiseSet, useAppDispatch, useAppSelector } from "../store"
import type { Channel } from "../types"
import type { CodecReport, VoiceSession } from "../voice"

export type LinkStats = { rttMs: number | null; lossPct: number | null; filled: boolean }

type Catchup = { caughtUp: boolean; brief: string; missed: number }

type Props = {
  channel: Channel
  onJoin: () => void
  onLeave: () => void
  stats: () => Promise<LinkStats>
  session: () => VoiceSession | null
}

export function VoicePanel({ channel, onJoin, onLeave, stats, session }: Props) {
  const dispatch = useAppDispatch()
  const desk = useAppSelector((state) => state.desk)
  const me = useAppSelector((state) => state.session.user)
  const people = desk.voice[channel.id] ?? []
  const joined = desk.voiceChannelId === channel.id
  const [catchup, setCatchup] = useState<Catchup | null>(null)
  const [link, setLink] = useState<LinkStats>({ rttMs: null, lossPct: null, filled: false })
  const [simulated, setSimulated] = useState(false)
  const [levels, setLevels] = useState({ raw: 0, clean: 0 })
  const [report, setReport] = useState<CodecReport | null>(null)
  const statsRef = useRef(stats)
  const sessionRef = useRef(session)
  statsRef.current = stats
  sessionRef.current = session

  useEffect(() => {
    if (!joined) {
      setCatchup(null)
      setSimulated(false)
      setReport(null)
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
      if (stop) return
      const live = sessionRef.current()
      if (!live) return
      setLevels(live.levels())
      setReport(live.report())
    }
    tick()
    const timer = window.setInterval(tick, 200)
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
      {joined && (
        <div className="lab">
          <div className="noise-lab">
            <div className="level-row">
              <span>Before</span>
              <i className="level">
                <b style={{ width: `${Math.min(100, levels.raw * 280)}%` }} />
              </i>
            </div>
            <div className="level-row">
              <span>After</span>
              <i className="level clean">
                <b style={{ width: `${Math.min(100, levels.clean * 280)}%` }} />
              </i>
            </div>
            <div className="lab-actions">
              <button
                type="button"
                className={desk.noiseOn ? "brief" : "text-button inline"}
                onClick={() => dispatch(noiseSet(!desk.noiseOn))}
              >
                {desk.noiseOn ? "Noise suppression is on" : "Suppress noise"}
              </button>
              <button
                type="button"
                className={desk.roomNoise ? "brief" : "text-button inline"}
                onClick={() => dispatch(roomNoiseSet(!desk.roomNoise))}
              >
                {desk.roomNoise ? "Stop room noise" : "Add room noise"}
              </button>
            </div>
          </div>
          <figure>
            <Picture session={session} frozen={false} kind="stage" />
            <figcaption>Picture</figcaption>
          </figure>
          <figure>
            <Picture session={session} frozen={false} kind="neural" />
            <figcaption>Neural</figcaption>
          </figure>
          <p className="lab-note">
            {report
              ? `Neural codec · ${kb(report.rawBytes)} raw · ${kb(report.latentBytes)} latent${report.sent ? " sent" : ""} · ${report.psnr.toFixed(0)} dB from the picture. Delay above is the real round trip.`
              : "Starting the picture…"}
            {report && !report.camera
              ? " No camera on this machine, so the moving picture is generated."
              : ""}
            {report && !report.noiseReady ? " The noise model did not load, so the mic is unchanged." : ""}
          </p>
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
            {person.userId === me?.id ? (
              <Picture session={session} frozen={filled} kind="stage" />
            ) : (
              <RemotePicture session={session} userId={person.userId} name={person.username} />
            )}
            <strong>{person.username}</strong>
            <span>{filled ? "Filled" : "In voice"}</span>
          </article>
        ))}
      </div>
    </section>
  )
}

function Picture({
  session,
  frozen,
  kind,
}: {
  session: () => VoiceSession | null
  frozen: boolean
  kind: "stage" | "neural"
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const sessionRef = useRef(session)
  sessionRef.current = session
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    if (canvas.width !== 320) {
      canvas.width = 320
      canvas.height = 240
    }
    if (frozen) return
    let stop = false
    const tick = () => {
      if (stop) return
      const live = sessionRef.current()
      if (!live) return
      if (kind === "stage") live.paintStage(canvas, false)
      else live.paintNeural(canvas)
    }
    tick()
    const timer = window.setInterval(tick, 200)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [frozen, kind])
  return <canvas ref={canvasRef} className={kind === "neural" ? "picture neural" : "picture"} />
}

function RemotePicture({
  session,
  userId,
  name,
}: {
  session: () => VoiceSession | null
  userId: string
  name: string
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [shown, setShown] = useState(false)
  const sessionRef = useRef(session)
  sessionRef.current = session
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = 320
    canvas.height = 240
    let stop = false
    const tick = () => {
      if (stop || !canvas) return
      const painted = sessionRef.current()?.paintRemote(userId, canvas) ?? false
      setShown((current) => (current === painted ? current : painted))
    }
    const timer = window.setInterval(tick, 200)
    return () => {
      stop = true
      window.clearInterval(timer)
    }
  }, [userId])
  return (
    <>
      {!shown && <span className="avatar xl">{name.slice(0, 1).toUpperCase()}</span>}
      <canvas ref={canvasRef} className="picture" hidden={!shown} />
    </>
  )
}

function kb(bytes: number) {
  return `${(bytes / 1024).toFixed(1)} KB`
}
