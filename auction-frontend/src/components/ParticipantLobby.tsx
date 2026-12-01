import { FormEvent, useEffect, useState } from 'react'
import { apiUrl } from '../api'

type Props = {
  franchises: any[]
  franchiseLoadError: string
  hostAvailable: boolean
  roomRequired: boolean
  inviteCode: string
  joining: boolean
  error: string
  initialMode?: 'create' | 'join'
  onBack?: () => void
  onJoin: (name: string, franchiseId: string, claimHost: boolean, roomCode: string) => void
}

export default function ParticipantLobby({ franchises, franchiseLoadError, inviteCode, joining, error, initialMode, onBack, onJoin }: Props) {
  const [name, setName] = useState('')
  const [franchiseId, setFranchiseId] = useState('')
  const [roomMode, setRoomMode] = useState<'create' | 'join'>(initialMode ?? (inviteCode ? 'join' : 'create'))
  const [roomCode, setRoomCode] = useState(inviteCode)
  const [roomFranchises, setRoomFranchises] = useState(franchises)
  const [teamLoadError, setTeamLoadError] = useState('')

  useEffect(() => {
    if (roomMode !== 'join' || !roomCode.trim()) {
      setRoomFranchises(franchises)
      setTeamLoadError('')
      return
    }

    const controller = new AbortController()
    setRoomFranchises([])
    setTeamLoadError('')
    fetch(apiUrl(`franchises?roomCode=${encodeURIComponent(roomCode.trim())}`), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Could not load teams for this invite code.')
        return response.json()
      })
      .then(setRoomFranchises)
      .catch(error => {
        if (error instanceof Error && error.name === 'AbortError') return
        setTeamLoadError(error instanceof Error ? error.message : 'Could not load teams for this room.')
      })

    return () => controller.abort()
  }, [franchises, roomCode, roomMode])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (name.trim() && franchiseId) {
      onJoin(name.trim(), franchiseId, roomMode === 'create', roomMode === 'create' ? '' : roomCode.trim())
    }
  }

  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-10">
      <form onSubmit={submit} className="w-full max-w-lg rounded-3xl border border-white/10 bg-slate-900/90 p-8 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-400 to-orange-600 text-xl font-black">IPL</div>
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">IPL auction rooms</p>
            <h1 className="text-2xl font-bold">{roomMode === 'create' ? 'Create a new room' : 'Join a room'}</h1>
          </div>
        </div>
        {onBack && (
          <button type="button" onClick={onBack} className="mb-4 text-sm font-semibold text-amber-200 hover:text-amber-100">
            ← Back to dashboard
          </button>
        )}
        <div className="mb-5 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-slate-950/60 p-1">
          <button type="button" onClick={() => { setRoomMode('create'); setFranchiseId('') }} className={`rounded-lg px-3 py-2 text-sm font-bold ${roomMode === 'create' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'}`}>
            Create new room
          </button>
          <button type="button" onClick={() => { setRoomMode('join'); setFranchiseId('') }} className={`rounded-lg px-3 py-2 text-sm font-bold ${roomMode === 'join' ? 'bg-amber-400 text-slate-950' : 'text-slate-400'}`}>
            Join with invite
          </button>
        </div>
        <p className="mb-6 text-sm leading-6 text-slate-400">
          {roomMode === 'create'
            ? 'A fresh room starts with all players available, 10 unclaimed teams, and ₹120 Cr per team. Choose a team to create it, then choose Draft or Live Auction to reveal the host invite link.'
            : inviteCode
              ? 'You came through an invite. Choose your name and an available team to enter this room.'
              : 'Enter the host’s room code, then claim one available team. Your seat remains yours if you disconnect.'}
        </p>
        {roomMode === 'join' && (
          inviteCode
            ? <p className="mb-4 rounded-xl border border-emerald-400/20 bg-emerald-400/5 px-4 py-3 text-sm text-emerald-200">Invite detected · Room {inviteCode}</p>
            : <label className="mb-4 block">
                <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">Host invite code</span>
                <input
                  value={roomCode}
                  onChange={event => { setRoomCode(event.target.value.toUpperCase()); setFranchiseId('') }}
                  maxLength={24}
                  required
                  autoComplete="off"
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-4 py-3 uppercase tracking-widest text-white outline-none focus:border-amber-400"
                  placeholder="Paste the code from your host"
                />
              </label>
        )}
        <label className="mb-4 block">
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">Your name</span>
          <input
            value={name}
            onChange={event => setName(event.target.value)}
            maxLength={50}
            required
            autoComplete="name"
            className="w-full rounded-xl border border-white/10 bg-slate-950 px-4 py-3 text-white outline-none focus:border-amber-400"
            placeholder="e.g. Alex"
          />
        </label>
        <label className="mb-5 block">
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wider text-slate-400">Franchise</span>
          <select
            value={franchiseId}
            onChange={event => setFranchiseId(event.target.value)}
            required
            className="w-full rounded-xl border border-white/10 bg-slate-950 px-4 py-3 text-white outline-none focus:border-amber-400"
          >
            <option value="">Select an available team</option>
            {roomFranchises.length === 0 && (
              <option value="" disabled>
                No franchises are available for this room
              </option>
            )}
            {roomFranchises.map(team => (
              <option key={team.id} value={team.id} disabled={roomMode === 'join' && Boolean(team.participant_name)}>
                {team.short_code}{roomMode === 'join' && team.participant_name ? ` (${team.participant_name}) — claimed` : ''}
              </option>
            ))}
          </select>
        </label>
        {roomMode === 'create' && franchiseLoadError && (
          <p role="alert" className="mb-4 text-sm text-rose-300">{franchiseLoadError}</p>
        )}
        {roomMode === 'create' && (
          <p className="mb-5 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-xs text-amber-100">
            You will be the host. Only the host can start, pause, or conclude the auction.
          </p>
        )}
        {(error || teamLoadError) && <p role="alert" className="mb-4 text-sm text-rose-300">{error || teamLoadError}</p>}
        <button
          type="submit"
          disabled={joining || !name.trim() || !franchiseId || (roomMode === 'join' && !roomCode.trim())}
          className="w-full rounded-xl bg-amber-400 px-5 py-3 font-bold text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {joining ? (roomMode === 'create' ? 'Creating room…' : 'Joining room…') : roomMode === 'create' ? 'Create room' : 'Enter auction room'}
        </button>
      </form>
    </main>
  )
}
