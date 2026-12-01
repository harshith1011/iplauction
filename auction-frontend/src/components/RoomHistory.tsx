import { useEffect, useState } from 'react'
import { apiUrl } from '../api'

type RoomResult = {
  room_id: string
  completed_at: string
  participant_name: string
  participant_team: string
  result: {
    mode?: string
    host?: { name?: string; team?: string } | null
    sold_count?: number
    unsold_count?: number
    teams?: Array<{
      name: string
      short_code: string
      purse_remaining_cr: number
      players: Array<{
        name: string
        category?: string
        origin?: string
        acquisition_type?: string
        price_cr: number
      }>
    }>
  }
}

type Props = {
  open: boolean
  token: string
  onClose: () => void
}

export default function RoomHistory({ open, token, onClose }: Props) {
  const [rooms, setRooms] = useState<RoomResult[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    setLoading(true)
    setError('')
    fetch(apiUrl('participants/history'), {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async response => {
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Could not load room history.')
        return payload as RoomResult[]
      })
      .then(setRooms)
      .catch(reason => {
        if (reason instanceof Error && reason.name !== 'AbortError') setError(reason.message)
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [open, token])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4" onMouseDown={event => {
      if (event.target === event.currentTarget) onClose()
    }}>
      <section role="dialog" aria-modal="true" aria-labelledby="room-history-title" className="max-h-[90vh] w-full max-w-5xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 p-5 text-white shadow-2xl sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <h2 id="room-history-title" className="text-xl font-bold">Completed room history</h2>
            <p className="mt-1 text-sm text-slate-400">Your five most recent completed rooms saved in this browser.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close room history" className="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 hover:bg-white/10">Close</button>
        </div>
        {loading && <p className="py-8 text-center text-slate-400">Loading history…</p>}
        {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/10 p-4 text-sm text-rose-200">{error}</p>}
        {!loading && !error && rooms.length === 0 && (
          <p className="rounded-xl border border-white/10 bg-white/5 p-5 text-sm text-slate-300">No completed rooms yet. Completed rooms you play in this browser will appear here.</p>
        )}
        {!loading && !error && rooms.length > 0 && (
          <div className="space-y-3">
            {rooms.map(room => (
              <details key={room.room_id} className="group rounded-xl border border-white/10 bg-white/[0.03]">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 p-4">
                  <span>
                    <span className="font-bold text-amber-200">{room.participant_team} · {room.participant_name}</span>
                    <span className="ml-2 text-xs uppercase text-slate-400">{room.result?.mode ?? 'auction'}</span>
                    <span className="mt-1 block text-xs text-slate-400">{new Date(room.completed_at).toLocaleString()} · Room {room.room_id.slice(0, 8)}</span>
                  </span>
                  <span className="text-right text-xs text-slate-400">
                    {room.result?.sold_count ?? 0} sold · {room.result?.unsold_count ?? 0} unsold
                    <span className="ml-2 text-amber-300 group-open:hidden">View results ↓</span>
                    <span className="ml-2 hidden text-amber-300 group-open:inline">Hide results ↑</span>
                  </span>
                </summary>
                <div className="border-t border-white/10 p-4">
                  <p className="mb-3 text-xs text-slate-400">
                    Host: {room.result?.host ? `${room.result.host.team ?? ''} (${room.result.host.name ?? 'Unknown'})` : 'Not recorded'}
                  </p>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {(room.result?.teams ?? []).map(team => (
                      <article key={team.short_code} className="rounded-lg border border-white/10 bg-slate-900 p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <h3 className="font-bold">{team.short_code}</h3>
                          <span className="text-xs text-emerald-300">₹{Number(team.purse_remaining_cr).toFixed(2)} Cr left</span>
                        </div>
                        <ul className="space-y-1 text-xs text-slate-300">
                          {team.players.map((player, index) => (
                            <li key={`${team.short_code}-${player.name}-${index}`} className="flex justify-between gap-2">
                              <span>{player.name}</span>
                              <span className="shrink-0 text-amber-200">₹{Number(player.price_cr).toFixed(2)} Cr</span>
                            </li>
                          ))}
                          {team.players.length === 0 && <li className="text-slate-500">No players selected</li>}
                        </ul>
                      </article>
                    ))}
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
