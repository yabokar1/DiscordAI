# DiscordAI

A realtime team desk. Servers, text channels, voice rooms, and Guide, an agent that only reads the channel you are in.

The 2022 course this replaces used React 17, Create React App, a hand-rolled Redux store (`createStore`, `redux-thunk`, `redux-devtools-extension`), and Mongoose. DiscordAI is a new app on the current stack:

- React 19 and Redux Toolkit (`configureStore`, slices, typed hooks)
- Vite
- Socket.IO for messages and WebRTC signaling
- SQLite, so it runs without a database server
- Guide, which briefs a channel or answers when you mention `@guide`

Guide calls OpenAI only when `OPENAI_API_KEY` is set. With no key, it still answers from the messages in that channel, and it says so when the channel does not contain the answer.

## Run

Node 22 or newer.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173

| Email | Password |
| --- | --- |
| yonis@discordai.dev | northline |
| mira@discordai.dev | northline |
| devon@discordai.dev | northline |

The password is a local demo account. Change it before you deploy this anywhere shared. A `.env` file is optional. Export `OPENAI_API_KEY` before `npm run dev` when you want Guide to use a model. Set `TOKEN_KEY` before any shared deploy. The default key is for this machine only.

Voice lives on **Standup** and **Pair**. Join the same room from two browsers to connect audio.

## What to click

In `#engineering`, press **Brief**. Guide posts decisions, open questions, and the latest lines. Or send `@guide who is taking the slot lock?`
