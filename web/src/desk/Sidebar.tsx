import { channelChosen, clearSession, deafSet, loggedOut, micSet, useAppDispatch, useAppSelector } from "../store"
import { GearIcon, HashIcon, HeadphoneIcon, MicIcon, MicOffIcon, VolumeIcon } from "../icons"

type Props = { onVoiceLeave: () => void }

export function Sidebar({ onVoiceLeave }: Props) {
  const dispatch = useAppDispatch()
  const desk = useAppSelector((state) => state.desk)
  const user = useAppSelector((state) => state.session.user)
  const server = desk.servers.find((item) => item.id === desk.activeServerId)
  const channels = desk.channels.filter((item) => item.serverId === desk.activeServerId)
  const voiceChannel = desk.channels.find((item) => item.id === desk.voiceChannelId)

  function logout() {
    onVoiceLeave()
    clearSession()
    dispatch(loggedOut())
  }

  return (
    <aside className="sidebar">
      <header className="server-name">{server?.name}</header>
      <div className="channel-scroll">
        <p className="channel-label">Text channels</p>
        {channels
          .filter((channel) => channel.kind === "text")
          .map((channel) => (
            <button
              key={channel.id}
              className={channel.id === desk.activeChannelId ? "channel active" : "channel"}
              onClick={() => dispatch(channelChosen(channel.id))}
            >
              <HashIcon />
              <span>{channel.name}</span>
            </button>
          ))}
        <p className="channel-label">Voice channels</p>
        {channels
          .filter((channel) => channel.kind === "voice")
          .map((channel) => (
            <div key={channel.id} className="voice-block">
              <button
                className={channel.id === desk.activeChannelId ? "channel active" : "channel"}
                onClick={() => dispatch(channelChosen(channel.id))}
              >
                <VolumeIcon />
                <span>{channel.name}</span>
              </button>
              <ul className="voice-names">
                {(desk.voice[channel.id] ?? []).map((person) => (
                  <li key={person.userId}>{person.username}</li>
                ))}
              </ul>
            </div>
          ))}
      </div>
      {voiceChannel && (
        <div className="voice-status">
          <div>
            <strong>Voice connected</strong>
            <span>{voiceChannel.name}</span>
          </div>
          <button className="disconnect" type="button" onClick={onVoiceLeave} aria-label="Disconnect">
            Disconnect
          </button>
        </div>
      )}
      <footer className="user-panel">
        <span className="avatar self">{user?.username.slice(0, 1).toUpperCase()}</span>
        <div>
          <strong>{user?.username}</strong>
          <span>{desk.voiceChannelId ? "In voice" : "Online"}</span>
        </div>
        <button
          type="button"
          aria-label={desk.muted ? "Unmute" : "Mute"}
          disabled={!desk.voiceChannelId}
          onClick={() => dispatch(micSet(!desk.muted))}
        >
          {desk.muted ? <MicOffIcon /> : <MicIcon />}
        </button>
        <button
          type="button"
          aria-label={desk.deafened ? "Undeafen" : "Deafen"}
          className={desk.deafened ? "hot" : undefined}
          disabled={!desk.voiceChannelId}
          onClick={() => dispatch(deafSet(!desk.deafened))}
        >
          <HeadphoneIcon />
        </button>
        <button type="button" aria-label="Log out" title="Log out" onClick={logout}>
          <GearIcon />
        </button>
      </footer>
    </aside>
  )
}
