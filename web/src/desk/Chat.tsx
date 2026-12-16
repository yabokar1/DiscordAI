import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { api } from "../api"
import { HashIcon } from "../icons"
import { messageReceived, useAppDispatch, useAppSelector } from "../store"
import type { Channel, Message } from "../types"

function dayLabel(iso: string) {
  const date = new Date(iso)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return "Today"
  const yesterday = new Date(today)
  yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return "Yesterday"
  return date.toLocaleDateString([], { month: "long", day: "numeric", year: "numeric" })
}

function clock(iso: string) {
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}

function asksToDraft(text: string) {
  const cleaned = text.trim()
  return (
    /\b(greet|greeting|say hi|say hello|introduce|both people|both of them)\b/i.test(cleaned) ||
    /^(i want|can you|please|help me|write|draft)\b/i.test(cleaned) ||
    /^Catching up\. The last word was from /i.test(cleaned)
  )
}

function hue(name: string) {
  return [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360
}

function Blocks({ body }: { body: string }) {
  const lines = body.split("\n")
  const nodes: ReactNode[] = []
  let list: string[] = []
  const flush = () => {
    if (!list.length) return
    nodes.push(
      <ul key={`list-${nodes.length}`}>
        {list.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>,
    )
    list = []
  }
  lines.forEach((line, index) => {
    if (line.startsWith("- ")) {
      list.push(line.slice(2))
      return
    }
    flush()
    if (line.trim()) nodes.push(<p key={index}>{line}</p>)
  })
  flush()
  return <>{nodes}</>
}

export function Chat({ channel }: { channel: Channel }) {
  const dispatch = useAppDispatch()
  const messages = useAppSelector((state) => state.desk.messages[channel.id] ?? [])
  const [draft, setDraft] = useState("")
  const [error, setError] = useState("")
  const [briefing, setBriefing] = useState(false)
  const [assist, setAssist] = useState(false)
  const [suggestion, setSuggestion] = useState("")
  const [suggesting, setSuggesting] = useState(false)
  const end = useRef<HTMLDivElement>(null)

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [messages.length, channel.id])

  async function send(event: FormEvent) {
    event.preventDefault()
    const body = draft.trim()
    if (!body) return
    setDraft("")
    setError("")
    try {
      const result = await api<{ message: Message; reply: Message | null }>(`/api/channels/${channel.id}/messages`, {
        method: "POST",
        body: JSON.stringify({ body }),
      })
      dispatch(messageReceived(result.message))
      if (result.reply) dispatch(messageReceived(result.reply))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Message failed.")
    }
  }

  async function suggest() {
    setSuggesting(true)
    setError("")
    try {
      const result = await api<{ suggestion: string }>(`/api/channels/${channel.id}/suggest`, {
        method: "POST",
        body: JSON.stringify({ draft }),
      })
      setSuggestion(result.suggestion)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Guide could not draft that.")
    } finally {
      setSuggesting(false)
    }
  }

  async function brief() {
    setBriefing(true)
    setError("")
    try {
      const result = await api<{ message: Message }>(`/api/channels/${channel.id}/brief`, { method: "POST" })
      dispatch(messageReceived(result.message))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Brief failed.")
    } finally {
      setBriefing(false)
    }
  }

  return (
    <section className="chat">
      <header className="chat-head">
        <HashIcon />
        <div>
          <strong>{channel.name}</strong>
          <span>{channel.topic}</span>
        </div>
        <button className="brief" type="button" onClick={brief} disabled={briefing}>
          {briefing ? "Briefing…" : "Brief"}
        </button>
      </header>
      <div className="messages">
        <div className="channel-hello">
          <span className="hello-hash">#</span>
          <h2>Welcome to #{channel.name}</h2>
          <p>This is the start of the channel. Mention @guide when you want an answer from these messages.</p>
        </div>
        {messages.map((message, index) => {
          const previous = messages[index - 1]
          const showDay = !previous || dayLabel(previous.createdAt) !== dayLabel(message.createdAt)
          const grouped =
            previous &&
            !showDay &&
            previous.authorId === message.authorId &&
            new Date(message.createdAt).getTime() - new Date(previous.createdAt).getTime() < 5 * 60_000
          return (
            <div key={message.id}>
              {showDay && <div className="day">{dayLabel(message.createdAt)}</div>}
              <article className={["message", grouped ? "compact" : "", message.agent ? "agent" : ""].filter(Boolean).join(" ")}>
                {!grouped && (
                  <span
                    className={message.agent ? "avatar agent" : "avatar"}
                    style={message.agent ? undefined : { background: `hsl(${hue(message.authorName)} 42% 38%)` }}
                  >
                    {message.agent ? "G" : message.authorName.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div>
                  {!grouped && (
                    <header>
                      <strong>{message.authorName}</strong>
                      {message.agent === 1 && <em>AGENT</em>}
                      <time dateTime={message.createdAt}>{clock(message.createdAt)}</time>
                    </header>
                  )}
                  {message.agent === 1 ? <Blocks body={message.body} /> : <p className="plain">{message.body}</p>}
                </div>
              </article>
            </div>
          )
        })}
        <div ref={end} />
      </div>
      {error && <p className="form-error composer-error">{error}</p>}
      {suggestion && (
        <div className="suggestion">
          <p>{suggestion}</p>
          <button
            type="button"
            className="brief"
            onClick={() => {
              setDraft(suggestion)
              setSuggestion("")
            }}
          >
            Use this
          </button>
          <button type="button" className="text-button inline" onClick={() => setSuggestion("")}>
            Dismiss
          </button>
        </div>
      )}
      <form className="composer" onSubmit={send}>
        <textarea
          rows={1}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder={assist ? "Describe the message, then Suggest" : `Message #${channel.name}`}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault()
              if (assist && asksToDraft(draft)) {
                void suggest()
                return
              }
              event.currentTarget.form?.requestSubmit()
            }
          }}
        />
        <div className="composer-tools">
          <button
            type="button"
            className={assist ? "text-button inline on" : "text-button inline"}
            onClick={() => {
              setAssist((value) => !value)
              setSuggestion("")
            }}
          >
            {assist ? "Help me write is on" : "Help me write"}
          </button>
          {assist && (
            <button type="button" className="brief" disabled={suggesting} onClick={() => void suggest()}>
              {suggesting ? "Reading…" : "Suggest"}
            </button>
          )}
        </div>
      </form>
    </section>
  )
}
