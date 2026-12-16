export type TranscriptLine = { author: string; body: string; agent: boolean }

const STOP = new Set([
  "what", "when", "where", "which", "who", "whom", "why", "how",
  "the", "and", "for", "with", "this", "that", "from", "have", "about",
  "does", "did", "was", "were", "are", "you", "your", "into", "just",
  "guide", "discordai",
])

function sentences(body: string) {
  return body
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter(Boolean)
}

function talk(lines: TranscriptLine[]) {
  return lines.filter((line) => !line.agent && !/^@guide\b/i.test(line.body))
}

export function localBrief(lines: TranscriptLine[]) {
  const source = talk(lines)
  const decisions: string[] = []
  const questions: string[] = []
  const decision = /\b(agreed|let's|lets|going with|i'll|i will|stays|ship)\b/i

  for (const line of source) {
    for (const sentence of sentences(line.body)) {
      if (sentence.endsWith("?")) questions.push(`${line.author}: ${sentence}`)
      else if (decision.test(sentence)) decisions.push(`${line.author}: ${sentence}`)
    }
  }

  const latest = source.slice(-3).map((line) => `${line.author}: ${line.body}`)
  const block = (title: string, items: string[], empty: string) =>
    [title, ...(items.length ? items.slice(-4).map((item) => `- ${item}`) : [`- ${empty}`])].join("\n")

  return [
    block("Decisions", decisions, "Nothing is locked in yet."),
    "",
    block("Open questions", questions, "None in this channel."),
    "",
    block("Latest", latest, "The channel is empty."),
  ].join("\n")
}

export function localAsk(question: string, lines: TranscriptLine[]) {
  const asked = question.trim()
  if (!asked) return "Ask a question about this channel."
  const words = asked
    .toLowerCase()
    .split(/\W+/)
    .filter((word) => word.length > 3 && !STOP.has(word))
  const ranked = talk(lines)
    .map((line) => ({
      line,
      score: words.filter((word) => line.body.toLowerCase().includes(word)).length,
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
  if (!ranked.length) return "This channel doesn't say. I only answer from messages here."
  const top = ranked[0].score
  return ranked
    .filter((item) => item.score === top)
    .slice(0, 3)
    .map((item) => `${item.line.author} said: “${item.line.body}”`)
    .join("\n")
}

function transcript(lines: TranscriptLine[]) {
  return talk(lines)
    .slice(-80)
    .map((line) => `[${line.author}] ${line.body.slice(0, 500)}`)
    .join("\n")
    .slice(0, 12000)
}

async function complete(system: string, user: string) {
  const key = process.env.OPENAI_API_KEY
  if (!key) return null
  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.2,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const text = data.choices?.[0]?.message?.content?.trim()
    return text || null
  } catch {
    return null
  }
}

export async function writeBrief(lines: TranscriptLine[]) {
  const model = await complete(
    "You are Guide, an agent inside one DiscordAI channel. Write a brief with three short sections titled Decisions, Open questions, and Next. Use only the transcript. If a section has nothing, write none. Do not invent owners, dates, or decisions.",
    transcript(lines) || "The channel is empty.",
  )
  return model ?? localBrief(lines)
}

export async function writeCatchup(lines: TranscriptLine[]) {
  if (!talk(lines).length) return "You're caught up. Nothing new was decided while you were away."
  const model = await complete(
    "You are Guide. The user just joined a voice room late. Summarize only the transcript they missed, in three short sections titled Decisions, Open questions, and Next. Use only the transcript. Do not invent owners, dates, or decisions.",
    transcript(lines),
  )
  return model ?? `While you were gone\n\n${localBrief(lines)}`
}

function named(name: string) {
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : name
}

function otherPeople(lines: TranscriptLine[], speaker: string) {
  const names: string[] = []
  for (const line of talk(lines)) {
    if (line.author.toLowerCase() === speaker.toLowerCase()) continue
    const person = named(line.author)
    if (!names.some((item) => item.toLowerCase() === person.toLowerCase())) names.push(person)
  }
  return names
}

function address(names: string[]) {
  if (names.length === 0) return "Hey"
  if (names.length === 1) return `Hey ${names[0]}`
  if (names.length === 2) return `Hey ${names[0]} and ${names[1]}`
  return `Hey ${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`
}

function greeting(lines: TranscriptLine[], speaker: string) {
  const hello = address(otherPeople(lines, speaker))
  const quiet = talk(lines).some((line) => /only speak|asks or hits brief|brief stays manual/i.test(line.body))
  if (quiet) return `${hello}. I'm here. I'll leave Guide quiet unless someone asks or hits Brief.`
  return `${hello}. I'm here.`
}

function asksForGreeting(draft: string) {
  return /\b(greet|greeting|say hi|say hello|introduce|both people|both of them)\b/i.test(draft)
}

function isInstruction(draft: string) {
  return asksForGreeting(draft) || /^(i want|can you|please|help me|write|draft)\b/i.test(draft)
}

export function localSuggest(draft: string, lines: TranscriptLine[], speaker = "") {
  const cleaned = draft.trim()
  if (!talk(lines).length) return cleaned && !isInstruction(cleaned) ? cleaned : "Hey. The channel is empty, so this is just a hello."
  if (!cleaned || asksForGreeting(cleaned) || /^Catching up\. The last word was from /i.test(cleaned)) {
    return greeting(lines, speaker)
  }
  if (isInstruction(cleaned)) return greeting(lines, speaker)
  return /[.!?]$/.test(cleaned) ? cleaned : `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}.`
}

export async function suggestMessage(draft: string, lines: TranscriptLine[], speaker = "") {
  const model = await complete(
    "You help someone write one chat message they can send. Return only that message. If their draft is an instruction, such as asking for a greeting to the other people, write the greeting and do not repeat the instruction. Use names that appear in the transcript. Do not invent decisions, and do not quote someone else's whole message back. If the draft is empty, write a short hello to the other people.",
    `Transcript:\n${transcript(lines) || "(empty)"}\n\nPerson writing: ${speaker || "(unknown)"}\n\nDraft or request:\n${draft.trim() || "(empty)"}`,
  )
  return model ?? localSuggest(draft, lines, speaker)
}

export async function answerQuestion(question: string, lines: TranscriptLine[]) {
  const model = await complete(
    "You are Guide, an agent inside one DiscordAI channel. Answer only from the transcript. If the transcript does not contain the answer, say the channel doesn't say. Use plain sentences. Do not invent owners, dates, or decisions.",
    `Transcript:\n${transcript(lines) || "(empty)"}\n\nQuestion: ${question}`,
  )
  return model ?? localAsk(question, lines)
}
