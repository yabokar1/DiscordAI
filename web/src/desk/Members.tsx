import { useAppSelector } from "../store"

function hue(name: string) {
  return [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360
}

export function Members() {
  const desk = useAppSelector((state) => state.desk)
  const members = desk.members.filter((member) => member.serverId === desk.activeServerId)
  const agents = members.filter((member) => member.agent === 1)
  const humans = members.filter((member) => member.agent !== 1)
  const online = humans.filter((member) => desk.online.includes(member.id))
  const offline = humans.filter((member) => !desk.online.includes(member.id))

  return (
    <aside className="members" aria-label="Members">
      <Group title={`Agents — ${agents.length}`} people={agents} agent />
      <Group title={`Online — ${online.length}`} people={online} />
      <Group title={`Offline — ${offline.length}`} people={offline} dim />
    </aside>
  )
}

function Group({
  title,
  people,
  agent = false,
  dim = false,
}: {
  title: string
  people: { id: string; username: string }[]
  agent?: boolean
  dim?: boolean
}) {
  if (!people.length) return null
  return (
    <section>
      <h3>{title}</h3>
      <ul>
        {people.map((person) => (
          <li key={person.id} className={dim ? "dim" : undefined}>
            <span
              className={agent ? "avatar agent" : "avatar"}
              style={agent ? undefined : { background: `hsl(${hue(person.username)} 42% 38%)` }}
            >
              {agent ? "G" : person.username.slice(0, 1).toUpperCase()}
            </span>
            {person.username}
            {agent && <em>AGENT</em>}
          </li>
        ))}
      </ul>
    </section>
  )
}
