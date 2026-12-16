import { serverChosen, useAppDispatch, useAppSelector } from "../store"

export function Rail() {
  const dispatch = useAppDispatch()
  const servers = useAppSelector((state) => state.desk.servers)
  const active = useAppSelector((state) => state.desk.activeServerId)

  return (
    <nav className="rail" aria-label="Servers">
      {servers.map((server) => (
        <button
          key={server.id}
          className={server.id === active ? "server-btn active" : "server-btn"}
          style={{ background: server.color }}
          aria-label={server.name}
          aria-current={server.id === active}
          onClick={() => dispatch(serverChosen(server.id))}
        >
          <span className="server-pill" />
          {server.mark}
        </button>
      ))}
    </nav>
  )
}
