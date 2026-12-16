# DiscordAI

DiscordAI is a small team desk with the same shape as Discord: a server rail, text channels, voice rooms, and a member list. It is a portfolio project. It is not Discord, and it does not use Discord's name, logo, or servers.

The point of the project is the architecture of a call, and the features on the voice room: late join, the loss meter, noise suppression, and a neural picture codec.

## Standup

![Standup after joining voice: late join, noise bars, and the neural codec](docs/standup.png)

This is Standup just after **Join voice**. Guide's card is labeled LATE JOIN and lists what was decided in the text channels you have not opened yet: ship the conditional update today, leave Redis for Thursday, and keep Brief manual. Noise suppression is on. **Picture** is a generated frame because that machine had no camera, and **Neural** is the codec's reconstruction. The line under them is the real size: 20.3 KB of raw pixels, 3.4 KB of latent, 27 dB from the picture. Delay is blank until a second person joins the room.

## Accounts

The desk is behind a login. Passwords are hashed with scrypt. A signed token lasts seven days and is sent on every request and on the socket.

| Action | What you enter | What happens |
| --- | --- | --- |
| **Log in** | Email or username, and a password | Opens the desk. **Log in as yonis** fills the demo account. |
| **Sign up** | Username, email, password, confirm password | Creates the account and opens the desk. The username is 3–20 letters, numbers, or underscores. The password is at least 8 characters. A taken email or username is rejected. |

New accounts join both servers, DiscordAI and Lab.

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
| **Loss meter** | The voice room, once you have joined | Delay is the real WebRTC round-trip time in milliseconds. Loss is the share of inbound audio and video packets that never arrived. At 5% loss or more, the tile says **Filled** and holds the last picture. |
| **Simulate a bad link** | Next to the meter | Holds the last picture and shows the Filled label on a healthy network. The delay number stays the real measurement. |
| **Suppress noise** | The voice room | RNNoise, a recurrent speech model, runs on the mic in an AudioWorklet. Before is the mic. After is what the room hears. **Add room noise** mixes hiss in before the model so the two bars separate in a quiet room. |
| **Neural codec** | The voice room, Picture and Neural | A small autoencoder compresses each frame into 8×8 patches of 32 numbers. Both sides share the trained weights. The latent is sent on a WebRTC data channel when someone else is in the room. The line under the pictures is the raw size, the latent size, and how far the reconstruction is from the picture, in dB. |
| **Help me write** | Under the message box | Off until you turn it on. Suggest writes a message you can send. Ask for a greeting to the other people, then **Use this**. Enter posts a finished message. An instruction such as "write a greeting" is not posted. Guide does not send it. |

Discord does not ship a first-party "help me write this message" agent. Discord's AI on a call is Krisp, which strips background noise from the microphone. A compose assistant is a Slack-style feature added here on purpose. It stays off until the toggle is on, and it only reads the channel you have open.

## What the models do, and what they do not

The noise model is [RNNoise](https://github.com/xiph/rnnoise), the open recurrent network that does the same job as Krisp: keep a voice, turn down everything else. It runs in the page. It does not change the delay number.

The video model is a one-hidden-layer autoencoder trained for this repo (`web/src/codec.ts`, weights in `web/src/codec-weights.ts`). A 96×72 frame is about 20 KB of raw pixels. The latent is about 3.4 KB. Reconstruction error on the pictures it was trained around is roughly 25 dB, which means you can see the shape and not a sharp face. A normal video codec still wins on quality per byte. That is why the tile shows the picture, and the Neural canvas is the experiment with the numbers on it.

Neither model makes a packet cross the network faster. The codec sends less. The Filled state keeps the last picture so the tile does not wait on a resend. The delay on the meter is still the measured round trip. If that number is blank, a second person has not joined, so there is no round trip yet.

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
- WebRTC (`RTCPeerConnection`) for audio and a picture, with a STUN server only for finding a path
- RNNoise in an AudioWorklet for the mic
- A small neural frame codec on a WebRTC data channel
- SQLite in `server/data/`. That folder is gitignored
- Passwords are hashed with scrypt. Tokens are HMAC tokens that expire in seven days

The 2022 course this replaces used React 17, Create React App, a hand-rolled Redux store (`createStore`, `redux-thunk`, `redux-devtools-extension`), and Mongoose. None of that course code is in this repository.

## Layout of the code

```
server/src/index.ts    HTTP, Socket.IO, voice signaling
server/src/db.ts       users, servers, channels, messages, what you have already read
server/src/agent.ts    Brief, late join, @guide, and Help me write
server/src/auth.ts     passwords and tokens
web/src/voice.ts       WebRTC session, noise graph, loss meter
web/src/codec.ts       neural frame codec
web/src/codec-weights.ts trained weights for that codec
web/src/desk/          rail, channels, chat, members, voice stage
web/src/store.ts       Redux Toolkit slices
```

## Limits

- Audio and video are peer to peer. There is no media server in the middle, so this will not scale past a small room and it does not hide IP addresses.
- If the browser has no camera, the moving picture is generated in the page. The codec and the hold-frame still run on it.
- The neural codec is a teaching model. It is slower to look at than the picture itself, and it does not replace the browser's video codec on the live tile.
- There is no speech-to-text. Late join reads text messages you have not opened, which is the record the desk actually has.
- Stage channels, roles, bots, and end-to-end encryption are Discord features this app does not pretend to have.
