import { useAppSelector } from "../store"
import type { Channel } from "../types"

type Props = { channel: Channel; onJoin: () => void; onLeave: () => void }

export function VoicePanel({ channel, onJoin, onLeave }: Props) {
  const desk = useAppSelector((state) => state.desk)
  const people = desk.voice[channel.id] ?? []
  const joined = desk.voiceChannelId === channel.id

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
      <div className="stage">
        {people.length === 0 && <p className="empty-voice">No one is in {channel.name} yet.</p>}
        {people.map((person) => (
          <article key={person.userId}>
            <span className="avatar xl">{person.username.slice(0, 1).toUpperCase()}</span>
            <strong>{person.username}</strong>
            <span>In voice</span>
          </article>
        ))}
      </div>
    </section>
  )
}
