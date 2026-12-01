import { useEffect, useState } from 'react'
import RoomHistory from './RoomHistory'
import { apiUrl } from '../api'

type ActiveRoom = {
  room_id: string
  room_code: string
  mode: 'draft' | 'auction'
  status: string
  display_name: string
  short_code: string
  is_host: boolean
  updated_at: string
}

type Props = {
  token: string | null
  inviteCode: string
  onCreateRoom: () => void
  onJoinInvite: () => void
  onRejoin: (roomId: string) => Promise<void>
}

export default function RoomDashboard({ token, inviteCode, onCreateRoom, onJoinInvite, onRejoin }: Props) {
  const [rooms, setRooms] = useState<ActiveRoom[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [joiningRoomId, setJoiningRoomId] = useState('')
  const [historyOpen, setHistoryOpen] = useState(false)

  useEffect(() => {
    if (!token) {
      setRooms([])
      return
    }

    const controller = new AbortController()
    setLoading(true)
    setError('')
    fetch(apiUrl('participants/active-rooms'), {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then(async response => {
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.error || 'Could not load active rooms.')
        return payload as ActiveRoom[]
      })
      .then(setRooms)
      .catch(reason => {
        if (reason instanceof Error && reason.name !== 'AbortError') setError(reason.message)
      })
      .finally(() => setLoading(false))
    return () => controller.abort()
  }, [token])

  const rejoin = async (roomId: string) => {
    setJoiningRoomId(roomId)
    setError('')
    try {
      await onRejoin(roomId)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not rejoin this room.')
      setJoiningRoomId('')
    }
  }

  return (
    <main className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#172554_0%,_#0b1020_48%,_#070b14_100%)] px-4 py-10 text-white sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-600 text-xl font-black">IPL</div>
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">IPL auction rooms</p>
              <h1 className="text-2xl font-bold sm:text-3xl">Your room dashboard</h1>
            </div>
          </div>
          {token && (
            <button type="button" onClick={() => setHistoryOpen(true)} className="rounded-xl border border-white/10 bg-slate-900 px-4 py-2.5 text-sm font-semibold text-slate-200 hover:bg-slate-800">
              Completed history
            </button>
          )}
        </header>

        {inviteCode && (
          <section className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-400/20 bg-emerald-400/5 p-5">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-300">You’re invited</p>
              <p className="mt-1 text-sm text-slate-200">Room <span className="font-mono font-bold text-white">{inviteCode}</span> · choose to join from here.</p>
            </div>
            <button type="button" onClick={onJoinInvite} className="rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400">
              Join this room
            </button>
          </section>
        )}

        <section className="mb-8 grid gap-4 sm:grid-cols-2">
          <article className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-6">
            <h2 className="text-lg font-bold text-amber-100">Start a new room</h2>
            <p className="mt-2 min-h-12 text-sm leading-6 text-slate-400">Choose your team first, then select Draft or Live Auction. The host invite link appears after mode selection.</p>
            <button type="button" onClick={onCreateRoom} className="mt-5 rounded-xl bg-amber-400 px-5 py-3 font-bold text-slate-950 hover:bg-amber-300">
              Create new room
            </button>
          </article>
          <article className="rounded-2xl border border-white/10 bg-slate-900/80 p-6">
            <h2 className="text-lg font-bold">Join a room</h2>
            <p className="mt-2 min-h-12 text-sm leading-6 text-slate-400">Enter a host invite code or open an invite link to claim an available team in that room.</p>
            <button type="button" onClick={onJoinInvite} className="mt-5 rounded-xl border border-white/15 bg-slate-800 px-5 py-3 font-bold text-white hover:bg-slate-700">
              {inviteCode ? 'Continue with invite' : 'Join with invite'}
            </button>
          </article>
        </section>

        <section className="rounded-2xl border border-white/10 bg-slate-900/70 p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">Your active rooms</h2>
              <p className="mt-1 text-sm text-slate-400">Rejoin a room you previously entered in this browser.</p>
            </div>
          </div>
          {loading && <p className="py-6 text-center text-sm text-slate-400">Checking for active rooms…</p>}
          {error && <p role="alert" className="mb-4 rounded-xl border border-rose-400/20 bg-rose-400/10 p-3 text-sm text-rose-200">{error}</p>}
          {!loading && rooms.length === 0 && (
            <p className="rounded-xl border border-white/5 bg-slate-950/50 p-4 text-sm text-slate-400">
              {token ? 'No active rooms found. Completed rooms are available in your history.' : 'Rooms you join or create will appear here while they are active.'}
            </p>
          )}
          {!loading && rooms.length > 0 && (
            <ul className="space-y-3">
              {rooms.map(room => (
                <li key={room.room_id} className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-slate-950/60 p-4">
                  <div>
                    <p className="font-bold text-white">{room.short_code} · {room.display_name}{room.is_host ? ' · HOST' : ''}</p>
                    <p className="mt-1 text-xs text-slate-400">
                      {room.mode === 'draft' ? 'Draft' : 'Live Auction'} · {room.status.replace(/_/g, ' ')} · Updated {new Date(room.updated_at).toLocaleString()}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => rejoin(room.room_id)}
                    disabled={Boolean(joiningRoomId)}
                    className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-500 disabled:cursor-wait disabled:opacity-50"
                  >
                    {joiningRoomId === room.room_id ? 'Rejoining…' : 'Rejoin room'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {token && <RoomHistory open={historyOpen} token={token} onClose={() => setHistoryOpen(false)} />}
    </main>
  )
}
