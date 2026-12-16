import type { Socket } from "socket.io-client"

type Signal = { from: string; description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }

type Peer = { pc: RTCPeerConnection; audio: HTMLAudioElement; queue: RTCIceCandidateInit[] }

const ice = { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }

export class VoiceSession {
  private peers = new Map<string, Peer>()
  private stream: MediaStream | null = null
  private context: AudioContext | null = null
  private onPeers: (event: { channelId: string; peers: { socketId: string; userId: string; username: string }[] }) => void
  private onJoined: (event: { socketId: string; userId: string; username: string }) => void
  private onLeft: (event: { socketId: string }) => void
  private onSignal: (event: Signal) => void

  constructor(private socket: Socket) {
    this.onPeers = (event) => {
      for (const peer of event.peers) this.ensure(peer.socketId)
    }
    this.onJoined = (event) => {
      void this.offer(event.socketId)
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
    this.stream = await this.microphone()
    this.socket.emit("voice:join", { channelId })
  }

  leave() {
    for (const id of [...this.peers.keys()]) this.drop(id)
    this.stream?.getTracks().forEach((track) => track.stop())
    this.stream = null
    void this.context?.close()
    this.context = null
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

  close() {
    this.leave()
    this.socket.off("voice:peers", this.onPeers)
    this.socket.off("voice:peer-joined", this.onJoined)
    this.socket.off("voice:peer-left", this.onLeft)
    this.socket.off("voice:signal", this.onSignal)
  }

  private async microphone() {
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
    } catch {
      const context = new AudioContext()
      this.context = context
      const dest = context.createMediaStreamDestination()
      const osc = context.createOscillator()
      const gain = context.createGain()
      gain.gain.value = 0
      osc.connect(gain).connect(dest)
      osc.start()
      return dest.stream
    }
  }

  private ensure(id: string) {
    const existing = this.peers.get(id)
    if (existing) return existing
    const pc = new RTCPeerConnection(ice)
    const audio = new Audio()
    audio.autoplay = true
    const peer: Peer = { pc, audio, queue: [] }
    this.stream?.getTracks().forEach((track) => pc.addTrack(track, this.stream as MediaStream))
    pc.onicecandidate = (event) => {
      if (event.candidate) this.socket.emit("voice:signal", { to: id, candidate: event.candidate })
    }
    pc.ontrack = (event) => {
      audio.srcObject = event.streams[0]
      void audio.play().catch(() => undefined)
    }
    this.peers.set(id, peer)
    return peer
  }

  private async offer(id: string) {
    const peer = this.ensure(id)
    const description = await peer.pc.createOffer()
    await peer.pc.setLocalDescription(description)
    this.socket.emit("voice:signal", { to: id, description: peer.pc.localDescription })
  }

  private async signal(event: Signal) {
    const peer = this.ensure(event.from)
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
        if (stat.type === "inbound-rtp" && "kind" in stat && stat.kind === "audio") {
          if (typeof stat.packetsLost === "number") lost += stat.packetsLost
          if (typeof stat.packetsReceived === "number") received += stat.packetsReceived
        }
      })
    }
    const total = lost + received
    const lossPct = total > 0 ? Math.round((lost / total) * 100) : null
    return { rttMs, lossPct, filled: lossPct !== null && lossPct >= 5 }
  }

  private drop(id: string) {
    const peer = this.peers.get(id)
    if (!peer) return
    peer.pc.close()
    peer.audio.srcObject = null
    this.peers.delete(id)
  }
}
