import { useState, type FormEvent } from "react"
import { api } from "../api"
import { loggedIn, saveSession, useAppDispatch } from "../store"
import type { User } from "../types"

export function LoginPage() {
  const dispatch = useAppDispatch()
  const [mode, setMode] = useState<"login" | "register">("login")
  const [username, setUsername] = useState("")
  const demoEmail = "yonis@discordai.dev"
  const demoPassword = "northline"
  const [email, setEmail] = useState(demoEmail)
  const [password, setPassword] = useState(demoPassword)
  const [confirm, setConfirm] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError("")
    if (mode === "register" && password !== confirm) {
      setError("Those passwords don't match.")
      return
    }
    setPending(true)
    try {
      const path = mode === "login" ? "/api/auth/login" : "/api/auth/register"
      const body = mode === "login" ? { email, password } : { username, email, password }
      const result = await api<{ token: string; user: User }>(path, {
        method: "POST",
        body: JSON.stringify(body),
      })
      saveSession(result.token, result.user)
      dispatch(loggedIn(result))
    } catch (err) {
      const message = err instanceof Error ? err.message : "Could not sign in."
      setError(
        message === "Failed to fetch"
          ? "The DiscordAI server is not running. In the project folder, run npm run dev, then open http://127.0.0.1:5173."
          : message,
      )
    } finally {
      setPending(false)
    }
  }

  return (
    <main className="auth">
      <section className="auth-brand">
        <p className="eyebrow">DiscordAI</p>
        <h1>A desk for the channel you are actually in.</h1>
        <p>
          Text, a voice room, and Guide. Guide reads this channel only, and it stays quiet until you
          hit Brief or mention it.
        </p>
      </section>
      <section className="auth-card">
        <h2>{mode === "login" ? "Welcome back" : "Create an account"}</h2>
        <form onSubmit={submit}>
          {mode === "register" && (
            <label>
              Username
              <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              minLength={3}
              maxLength={20}
              pattern="[A-Za-z0-9_]+"
              required
            />
            </label>
          )}
          <label>
            {mode === "login" ? "Email or username" : "Email"}
            <input
              type={mode === "login" ? "text" : "email"}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete={mode === "login" ? "username" : "email"}
              required
            />
          </label>
          <label>
            Password
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              minLength={mode === "register" ? 8 : undefined}
              required
            />
          </label>
          {mode === "register" && (
            <label>
              Confirm password
              <input
                type="password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </label>
          )}
          {mode === "register" && (
            <p className="demo-note">Username is 3–20 letters, numbers, or underscores. Password is at least 8 characters.</p>
          )}
          {error && <p className="form-error">{error}</p>}
          <button className="primary" type="submit" disabled={pending}>
            {pending ? "One moment…" : mode === "login" ? "Log in" : "Create account"}
          </button>
        </form>
        <button
          className="text-button"
          type="button"
          disabled={pending}
          onClick={() => {
            setEmail(demoEmail)
            setPassword(demoPassword)
            setMode("login")
            setError("")
            void (async () => {
              setPending(true)
              try {
                const result = await api<{ token: string; user: User }>("/api/auth/login", {
                  method: "POST",
                  body: JSON.stringify({ email: demoEmail, password: demoPassword }),
                })
                saveSession(result.token, result.user)
                dispatch(loggedIn(result))
              } catch (err) {
                const message = err instanceof Error ? err.message : "Could not sign in."
                setError(
                  message === "Failed to fetch"
                    ? "The DiscordAI server is not running. In the project folder, run npm run dev, then open http://127.0.0.1:5173."
                    : message,
                )
              } finally {
                setPending(false)
              }
            })()
          }}
        >
          Log in as yonis
        </button>
        <button
          className="text-button"
          type="button"
          onClick={() => {
            const next = mode === "login" ? "register" : "login"
            setMode(next)
            setError("")
            setConfirm("")
            if (next === "register") {
              setUsername("")
              setEmail("")
              setPassword("")
            } else {
              setEmail(demoEmail)
              setPassword(demoPassword)
            }
          }}
        >
          {mode === "login" ? "Sign up" : "Log in"}
        </button>
        <p className="demo-note">Demo password is northline. Mira and devon use the same password.</p>
      </section>
    </main>
  )
}
