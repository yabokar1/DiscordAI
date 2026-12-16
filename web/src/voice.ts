import { RnnoiseWorkletNode, loadRnnoise } from "@sapphi-red/web-noise-suppressor"
import rnnoiseWorkletPath from "@sapphi-red/web-noise-suppressor/rnnoiseWorklet.js?url"
import rnnoiseWasmPath from "@sapphi-red/web-noise-suppressor/rnnoise.wasm?url"
import rnnoiseSimdPath from "@sapphi-red/web-noise-suppressor/rnnoise_simd.wasm?url"
import type { Socket } from "socket.io-client"
import { decodeFrame, encodeFrame, FRAME_H, FRAME_W, LATENT } from "./codec"

type Signal = { from: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }

type Peer = {
  pc: RTCPeerConnection
  audio: HTMLAudioElement
  queue: RTCIceCandidateInit[]
  channel: RTCDataChannel | null
  userId: string
}

const ice = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }

export type CodecReport = {
  rawBytes: number
  latentBytes: number
  psnr: number
  sent: boolean
  camera: boolean
  noiseReady: boolean
}

export class VoiceSession {
  private peers = new Map<string, Peer>()
  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private preview: HTMLVideoElement | null = null
  private stage: HTMLCanvasElement | null = null
  private sample: HTMLCanvasElement | null = null
  private neural: HTMLCanvasElement | null = null
  private remotes = new Map<string, HTMLCanvasElement>()
  private rawAnalyser: AnalyserNode | null = null
  private cleanAnalyser: AnalyserNode | null = null
  private dryGain: GainNode | null = null
  private wetGain: GainNode | null = null
  private noiseGain: GainNode | null = null
  private denoise: RnnoiseWorkletNode | null = null
  private timer = 0
  private generation = 0
  private wantNoise = true
  private wantRoom = false
  private noiseReady = false
  private cameraOn = false
  private latest: CodecReport | null = null
  private rawScratch = new Uint8Array(new ArrayBuffer(1024))
  private cleanScratch = new Uint8Array(new ArrayBuffer(1024))
  private onPeers: (event: { channelId: string; peers: { socketId: string; userId: string; username: string }[] }) => void
  private onJoined: (event: { socketId: string; userId: string; username: string }) => void
  private onLeft: (event: { socketId: string }) => void
  private onSignal: (event: Signal) => void

  constructor(private socket: Socket) {
    this.onPeers = (event) => {
      for (const peer of event.peers) this.ensure(peer.socketId, peer.userId)
    }
    this.onJoined = (event) => {
      void this.offer(event.socketId, event.userId)
    }
    this.onLeft = (event) => this.drop(event.socketId)
    this.onSignal = (event) => {
      void this.signal(event)
    }
    socket.on("voice:peers", this.onPeers)
    socket.on("voice:peer-joined", this.onJoined)
    socket.on("voice:peer-left", this.onLeft)
    socket.on("voice:signal", this.onSignal)
  }

  async join(channelId: string) {
    const generation = ++this.generation
    this.stream = await this.openMedia(generation)
    if (generation !== this.generation || !this.stream) return
    this.timer = window.setInterval(() => this.tick(), 200)
    this.socket.emit("voice:join", { channelId })
  }

  leave() {
    this.generation += 1
    window.clearInterval(this.timer)
    this.timer = 0
    for (const id of [...this.peers.keys()]) this.drop(id)
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    this.preview?.pause()
    this.preview = null
    this.denoise?.destroy()
    this.denoise = null
    void this.context?.close()
    this.context = null
    this.rawAnalyser = null
    this.cleanAnalyser = null
    this.dryGain = null
    this.wetGain = null
    this.noiseGain = null
    this.noiseReady = false
    this.cameraOn = false
    this.latest = null
    this.stage = null
    this.sample = null
    this.neural = null
    this.remotes.clear()
    this.socket.emit("voice:leave")
  }

  setMuted(muted: boolean) {
    this.stream?.getAudioTracks().forEach((track) => {
      track.enabled = !muted
    })
  }

  setDeafened(deafened: boolean) {
    for (const peer of this.peers.values()) peer.audio.muted = deafened
    if (deafened) this.setMuted(true)
  }

  setSuppressed(on: boolean) {
    this.wantNoise = on
    this.applyNoise()
  }

  setRoomNoise(on: boolean) {
    this.wantRoom = on
    if (this.noiseGain) this.noiseGain.gain.value = on ? 0.85 : 0
  }

  levels() {
    return { raw: this.rms(this.rawAnalyser, this.rawScratch), clean: this.rms(this.cleanAnalyser, this.cleanScratch) }
  }

  report() {
    return this.latest
  }

  paintStage(canvas: HTMLCanvasElement, frozen: boolean) {
    if (frozen || !this.stage) return
    const ctx = canvas.getContext("2d")
    ctx?.drawImage(this.stage, 0, 0, canvas.width, canvas.height)
  }

  paintNeural(canvas: HTMLCanvasElement) {
    if (!this.neural) return
    const ctx = canvas.getContext("2d")
    ctx?.drawImage(this.neural, 0, 0, canvas.width, canvas.height)
  }

  paintRemote(userId: string, canvas: HTMLCanvasElement) {
    const source = this.remotes.get(userId)
    if (!source) return false
    const ctx = canvas.getContext("2d")
    ctx?.drawImage(source, 0, 0, canvas.width, canvas.height)
    return true
  }

  close() {
    this.leave()
    this.socket.off("voice:peers", this.onPeers)
    this.socket.off("voice:peer-joined", this.onJoined)
    this.socket.off("voice:peer-left", this.onLeft)
    this.socket.off("voice:signal", this.onSignal)
  }

  async stats() {
    let rttMs: number | null = null
    let lost = 0
    let received = 0
    for (const peer of this.peers.values()) {
      const report = await peer.pc.getStats()
      report.forEach((stat) => {
        if (stat.type === "candidate-pair" && stat.state === "succeeded" && "currentRoundTripTime" in stat) {
          const seconds = stat.currentRoundTripTime
          if (typeof seconds === "number") rttMs = Math.round(seconds * 1000)
        }
        if (stat.type === "inbound-rtp" && "kind" in stat && (stat.kind === "audio" || stat.kind === "video")) {
          if (typeof stat.packetsLost === "number") lost += stat.packetsLost
          if (typeof stat.packetsReceived === "number") received += stat.packetsReceived
        }
      })
    }
    const total = lost + received
    const lossPct = total > 0 ? Math.round((lost / total) * 100) : null
    return { rttMs, lossPct, filled: lossPct !== null && lossPct >= 5 }
  }

  private async openMedia(generation: number) {
    const context = new AudioContext({ sampleRate: 48000 })
    this.context = context
    await Promise.race([context.resume(), wait(800)])
    const mix = context.createGain()
    mix.channelCount = 1
    mix.channelCountMode = "explicit"
    const dest = context.createMediaStreamDestination()
    this.rawAnalyser = context.createAnalyser()
    this.cleanAnalyser = context.createAnalyser()
    this.rawAnalyser.fftSize = 1024
    this.cleanAnalyser.fftSize = 1024
    this.dryGain = context.createGain()
    this.wetGain = context.createGain()
    this.noiseGain = context.createGain()
    this.noiseGain.gain.value = this.wantRoom ? 0.85 : 0
    this.dryGain.gain.value = 1
    this.wetGain.gain.value = 0

    const noise = context.createBufferSource()
    noise.buffer = roomNoise(context)
    noise.loop = true
    noise.connect(this.noiseGain).connect(mix)
    noise.start()

    const mic = await media({ audio: { channelCount: 1 }, video: false })
    if (generation !== this.generation) {
      mic?.getTracks().forEach((track) => track.stop())
      void context.close()
      if (this.context === context) this.context = null
      return null
    }
    if (mic) {
      context.createMediaStreamSource(mic).connect(mix)
    } else {
      const osc = context.createOscillator()
      const silent = context.createGain()
      silent.gain.value = 0
      osc.connect(silent).connect(mix)
      osc.start()
    }

    mix.connect(this.rawAnalyser)
    this.rawAnalyser.connect(this.dryGain).connect(this.cleanAnalyser)
    this.wetGain.connect(this.cleanAnalyser)
    this.cleanAnalyser.connect(dest)

    void this.attachDenoiser(context, generation)

    this.stage = document.createElement("canvas")
    this.stage.width = 320
    this.stage.height = 240
    this.sample = document.createElement("canvas")
    this.sample.width = FRAME_W
    this.sample.height = FRAME_H
    this.neural = document.createElement("canvas")
    this.neural.width = FRAME_W
    this.neural.height = FRAME_H
    this.drawStage(0)

    let videoTrack: MediaStreamTrack
    const camera = await media({ audio: false, video: { width: 320, height: 240 } })
    if (generation !== this.generation) {
      camera?.getTracks().forEach((track) => track.stop())
      void context.close()
      if (this.context === context) this.context = null
      return null
    }
    if (camera) {
      this.cameraOn = true
      this.preview = document.createElement("video")
      this.preview.srcObject = camera
      this.preview.muted = true
      await this.preview.play().catch(() => undefined)
      videoTrack = camera.getVideoTracks()[0]
    } else {
      this.cameraOn = false
      videoTrack = this.stage.captureStream(12).getVideoTracks()[0]
    }

    return new MediaStream([dest.stream.getAudioTracks()[0], videoTrack])
  }

  private async attachDenoiser(context: AudioContext, generation: number) {
    try {
      const wasmBinary = await loadRnnoise({ url: rnnoiseWasmPath, simdUrl: rnnoiseSimdPath })
      if (generation !== this.generation || !this.rawAnalyser || !this.cleanAnalyser) return
      await context.audioWorklet.addModule(rnnoiseWorkletPath)
      if (generation !== this.generation || !this.rawAnalyser || !this.cleanAnalyser) return
      const node = new RnnoiseWorkletNode(context, { maxChannels: 1, wasmBinary })
      this.rawAnalyser.connect(node)
      node.connect(this.wetGain as GainNode)
      this.denoise = node
      this.noiseReady = true
      this.applyNoise()
    } catch {
      this.noiseReady = false
    }
  }

  private applyNoise() {
    if (!this.dryGain || !this.wetGain) return
    const on = this.wantNoise && this.noiseReady
    this.dryGain.gain.value = on ? 0 : 1
    this.wetGain.gain.value = on ? 1 : 0
  }

  private drawStage(seconds: number) {
    const stage = this.stage
    if (!stage) return
    const ctx = stage.getContext("2d")
    if (!ctx) return
    if (this.preview && this.preview.readyState >= 2) {
      ctx.drawImage(this.preview, 0, 0, stage.width, stage.height)
      return
    }
    const sky = ctx.createLinearGradient(0, 0, 0, stage.height)
    sky.addColorStop(0, "#243056")
    sky.addColorStop(1, "#12141a")
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, stage.width, stage.height)
    const x = stage.width * (0.5 + 0.32 * Math.sin(seconds))
    const y = stage.height * (0.46 + 0.16 * Math.cos(seconds * 0.7))
    ctx.fillStyle = "#5865f2"
    ctx.beginPath()
    ctx.arc(x, y, 36, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = "#23a559"
    ctx.fillRect(24, stage.height - 48, 72, 18)
  }

  private tick() {
    void this.context?.resume()
    if (!this.stage || !this.neural) return
    this.drawStage(performance.now() / 1000)
    const ctx = this.sample?.getContext("2d")
    if (!ctx || !this.sample) return
    ctx.drawImage(this.stage, 0, 0, FRAME_W, FRAME_H)
    const pixels = ctx.getImageData(0, 0, FRAME_W, FRAME_H)
    const encoded = encodeFrame(pixels.data)
    const neuralCtx = this.neural.getContext("2d")
    neuralCtx?.putImageData(frameImage(encoded.recon), 0, 0)
    let sent = false
    for (const peer of this.peers.values()) {
      const channel = peer.channel
      if (!channel || channel.readyState !== "open" || channel.bufferedAmount > 80_000) continue
      channel.send(packet(encoded.latent))
      sent = true
    }
    this.latest = {
      rawBytes: encoded.rawBytes,
      latentBytes: encoded.latentBytes,
      psnr: encoded.psnr,
      sent,
      camera: this.cameraOn,
      noiseReady: this.noiseReady,
    }
  }

  private rms(analyser: AnalyserNode | null, scratch: Uint8Array<ArrayBuffer>) {
    if (!analyser) return 0
    analyser.getByteTimeDomainData(scratch)
    let sum = 0
    for (const value of scratch) {
      const sample = (value - 128) / 128
      sum += sample * sample
    }
    return Math.sqrt(sum / scratch.length)
  }

  private ensure(id: string, userId: string) {
    const existing = this.peers.get(id)
    if (existing) {
      existing.userId = userId
      return existing
    }
    const pc = new RTCPeerConnection(ice)
    const audio = new Audio()
    audio.autoplay = true
    const peer: Peer = { pc, audio, queue: [], channel: null, userId }
    this.stream?.getTracks().forEach((track) => pc.addTrack(track, this.stream as MediaStream))
    pc.onicecandidate = (event) => {
      if (event.candidate) this.socket.emit("voice:signal", { to: id, candidate: event.candidate })
    }
    pc.ontrack = (event) => {
      if (event.track.kind === "audio") {
        audio.srcObject = event.streams[0] ?? new MediaStream([event.track])
        void audio.play().catch(() => undefined)
      }
    }
    pc.ondatachannel = (event) => this.bindChannel(peer, event.channel)
    this.peers.set(id, peer)
    return peer
  }

  private bindChannel(peer: Peer, channel: RTCDataChannel) {
    peer.channel = channel
    channel.binaryType = "arraybuffer"
    channel.onmessage = (event) => {
      const recon = decodeFrame(readPacket(event.data as ArrayBuffer))
      let canvas = this.remotes.get(peer.userId)
      if (!canvas) {
        canvas = document.createElement("canvas")
        canvas.width = FRAME_W
        canvas.height = FRAME_H
        this.remotes.set(peer.userId, canvas)
      }
      canvas.getContext("2d")?.putImageData(frameImage(recon), 0, 0)
    }
  }

  private async offer(id: string, userId: string) {
    const peer = this.ensure(id, userId)
    if (!peer.channel) this.bindChannel(peer, peer.pc.createDataChannel("codec"))
    const description = await peer.pc.createOffer()
    await peer.pc.setLocalDescription(description)
    this.socket.emit("voice:signal", { to: id, description: peer.pc.localDescription })
  }

  private async signal(event: Signal) {
    const peer = this.ensure(event.from, "")
    if (event.description) {
      await peer.pc.setRemoteDescription(event.description)
      for (const candidate of peer.queue) await peer.pc.addIceCandidate(candidate)
      peer.queue = []
      if (event.description.type === "offer") {
        const answer = await peer.pc.createAnswer()
        await peer.pc.setLocalDescription(answer)
        this.socket.emit("voice:signal", { to: event.from, description: peer.pc.localDescription })
      }
    } else if (event.candidate) {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(event.candidate)
      else peer.queue.push(event.candidate)
    }
  }

  private drop(id: string) {
    const peer = this.peers.get(id)
    if (!peer) return
    peer.pc.close()
    peer.audio.srcObject = null
    this.remotes.delete(peer.userId)
    this.peers.delete(id)
  }
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function media(constraints: MediaStreamConstraints) {
  return Promise.race([
    navigator.mediaDevices.getUserMedia(constraints).catch(() => null),
    wait(2500).then(() => null),
  ])
}

function frameImage(data: Uint8ClampedArray) {
  const copy = new Uint8ClampedArray(new ArrayBuffer(data.length))
  copy.set(data)
  return new ImageData(copy, FRAME_W, FRAME_H)
}

function roomNoise(context: AudioContext) {
  const length = context.sampleRate
  const buffer = context.createBuffer(1, length, context.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < length; i++) {
    const hiss = (Math.random() * 2 - 1) * 0.55
    const tone =
      Math.sin((2 * Math.PI * 170 * i) / context.sampleRate) * 0.12 +
      Math.sin((2 * Math.PI * 340 * i) / context.sampleRate) * 0.05
    data[i] = hiss + tone
  }
  return buffer
}

function packet(latent: Int8Array) {
  const bytes = new Uint8Array(8 + latent.length)
  const view = new DataView(bytes.buffer)
  view.setUint16(0, FRAME_W)
  view.setUint16(2, FRAME_H)
  view.setUint16(4, LATENT)
  view.setUint16(6, latent.length)
  bytes.set(new Uint8Array(latent.buffer, latent.byteOffset, latent.byteLength), 8)
  return bytes
}

function readPacket(buffer: ArrayBuffer) {
  const view = new DataView(buffer)
  const length = view.getUint16(6)
  return new Int8Array(buffer, 8, length)
}
