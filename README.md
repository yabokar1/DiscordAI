# DiscordAI

DiscordAI is a small team desk with the same shape as Discord: a server rail, text channels, voice rooms, and a member list. It is a portfolio project. It is not Discord, and it does not use Discord's name, logo, or servers.

The point of the project is the architecture of a call, plus three features a person can see in a minute.

## Two paths in a call

A voice room does two jobs.

1. **Setup.** The browser opens a Socket.IO connection. That connection says who joined, who left, and carries the WebRTC offer, answer, and network candidates. No microphone audio travels on this socket.
2. **Sound.** Each browser opens an `RTCPeerConnection`. The microphone goes straight from one browser to the other.

Discord does the setup on its own voice gateway and sends the audio to a Discord computer in the middle, which copies it to everyone else. That is how a room can hold hundreds of people without every person calling every other person, and how your home IP address stays hidden.

DiscordAI is the small version. Two people in **Standup** can hear each other. A hundred-person room will not work here, and each person can learn the other's IP address. That trade is intentional. The README and the on-screen delay meter exist so you can talk about it.

Typed messages never use WebRTC. They are saved in SQLite and broadcast on Socket.IO.

## What you can click

| Feature | Where | What it shows |
| --- | --- | --- |
| **Brief** | Any text channel | Guide posts decisions, open questions, and the latest lines from that channel only. |
| **@guide** | The message box | Ask a question. Guide answers from that channel and says when the channel does not contain the answer. |
| **Late join** | Join **Standup** or **Pair** | Guide writes what was decided in the text channels you have not read yet. The card is labeled LATE JOIN. A second join says you are caught up. |
| **Loss meter** | The voice room, once you have joined | Delay is the real WebRTC round-trip time in milliseconds. Loss is the share of inbound audio packets that never arrived. At 5% loss or more, the tile says **Filled**: the last good state is held instead of waiting on a resend. |
| **Simulate a bad link** | Next to the meter | Forces the Filled label so you can see the state on a healthy network. The delay number stays the real measurement. The button says when the loss is simulated. |
| **Help me write** | Under the message box | Off until you turn it on. Suggest reads the open channel and your draft, then offers one message. **Use this** copies it into the box. Guide does not send it. |

Discord does not ship a first-party "help me write this message" agent. Discord's AI on a call is Krisp, which strips background noise from the microphone. A compose assistant is a Slack-style feature added here on purpose. It stays off until the toggle is on, and it only reads the channel you have open.

## What AI does not do here

AI cannot make a packet cross the network faster. A model can send less, or paint over a missing frame so the call does not wait for a resend. This repo does not include a neural video codec. That is a research project, and claiming "AI made the call faster" does not survive a technical interview. The meter shows the delay you actually have.

Guide calls OpenAI only when `OPENAI_API_KEY` is set. With no key, Brief, late join, @guide, and Help me write still run from the messages in the channel.

## Run

Node 22 or newer. The server uses Node's built-in SQLite.

```bash
npm install
npm run dev
```

Open http://127.0.0.1:5173

The login page is that address. The GitHub page has no login.

| Email | Username | Password |
| --- | --- | --- |
| yonis@discordai.dev | yonis | northline |
| mira@discordai.dev | mira | northline |
| devon@discordai.dev | devon | northline |

You can also click **Log in as yonis**. The password is a local demo account. Change it before you deploy this anywhere shared.

A `.env` file is optional. Copy `.env.example` if you want one.

| Variable | Purpose |
| --- | --- |
| `PORT` | API port. Default `4000`. The web app proxies `/api` and `/socket.io` to it. |
| `TOKEN_KEY` | Signs login tokens. The default is for this machine only. Set a long random value before any shared deploy. |
| `OPENAI_API_KEY` | Optional. When set, Guide uses this key for Brief, late join, @guide, and Help me write. |
| `OPENAI_MODEL` | Optional. Default `gpt-4o-mini`. |

Voice: open **Standup** or **Pair**, click **Join voice**, and join the same room from a second browser window. The delay number stays blank until a second peer connects, because there is no round trip to measure yet. The late-join card appears on the first join.

## Stack

- React 19, Redux Toolkit (`configureStore`, slices, typed hooks), Vite
- Express and Socket.IO
- WebRTC (`RTCPeerConnection`) for audio, with a STUN server only for finding a path
- SQLite in `server/data/`. That folder is gitignored
- Passwords are hashed with scrypt. Tokens are HMAC tokens that expire in seven days

The 2022 course this replaces used React 17, Create React App, a hand-rolled Redux store (`createStore`, `redux-thunk`, `redux-devtools-extension`), and Mongoose. None of that course code is in this repository.

## Layout of the code

```
server/src/index.ts    HTTP, Socket.IO, voice signaling
server/src/db.ts       users, servers, channels, messages, what you have already read
server/src/agent.ts    Brief, late join, @guide, and Help me write
server/src/auth.ts     passwords and tokens
web/src/voice.ts       WebRTC session and the loss meter stats
web/src/desk/          rail, channels, chat, members, voice stage
web/src/store.ts       Redux Toolkit slices
```

## Limits

- Audio is peer to peer. There is no media server in the middle, so this will not scale past a small room and it does not hide IP addresses.
- There is no camera stream. The Filled state holds the voice tile. It does not invent a video frame.
- There is no speech-to-text. Late join reads text messages you have not opened, which is the record the desk actually has.
- Stage channels, roles, bots, and end-to-end encryption are Discord features this app does not pretend to have.
