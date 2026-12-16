export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem("discordai.token")
  const response = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  })
  const data = (await response.json().catch(() => ({}))) as { error?: string }
  if (response.status === 401) {
    localStorage.removeItem("discordai.token")
    localStorage.removeItem("discordai.user")
  }
  if (!response.ok) throw new Error(data.error || "Request failed")
  return data as T
}
