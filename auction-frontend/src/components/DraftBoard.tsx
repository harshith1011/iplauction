import { useEffect, useState } from 'react'
import { getAuctionSetLabel } from '../data/auctionSets'

type Prop = {
  players: any[]
  franchises: any[]
  onPick: (playerId: string) => void
  socketConnected: boolean
  statusMessage: string
  statusType: 'info' | 'success' | 'error'
  onStartAuction: () => void
  myFranchise: string | null
  isHost: boolean
}

export default function DraftBoard({ players, franchises, onPick, socketConnected, statusMessage, statusType, onStartAuction, myFranchise, isHost }: Prop) {
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null)

  const myTeam = franchises.find(f => f.id === myFranchise)

  const available = players
    .filter((p: any) => p.status === 'unsold')
    .filter((p: any) => filter === 'all' || p.category === filter)
    .filter((p: any) => p.name.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a: any, b: any) => Number(a.auction_set) - Number(b.auction_set) || Number(a.auction_order) - Number(b.auction_order))
  const availableGroups = Array.from(new Set(available.map((player: any) => Number(player.auction_set))))
    .map(auctionSet => ({
      auctionSet,
      players: available.filter((player: any) => Number(player.auction_set) === auctionSet),
    }))
  const selectedPlayer = players.find(p => p.id === selectedPlayerId && p.status === 'unsold')
  const selectedPrice = selectedPlayer ? Number(selectedPlayer.current_ipl_price_cr ?? 0.3) : 0
  const mySquadCount = Number(myTeam?.squad_count ?? 0)
  const draftReserve = Math.max(0, 18 - mySquadCount) * 0.3
  const maxDraftPrice = Math.max(0, Number(myTeam?.purse_remaining_cr ?? 0) - draftReserve)
  const insufficientPurse = Boolean(selectedPlayer && myTeam && selectedPrice > maxDraftPrice + 0.000001)
  const pickDisabled = !selectedPlayer || !myTeam || !socketConnected || insufficientPurse

  useEffect(() => {
    if (selectedPlayerId && !players.some(p => p.id === selectedPlayerId && p.status === 'unsold')) {
      setSelectedPlayerId(null)
    }
  }, [players, selectedPlayerId])

  return (
    <div className="overflow-hidden bg-slate-900/80 border border-white/10 rounded-3xl shadow-2xl shadow-black/20">
      <div className="p-6 sm:p-7 border-b border-white/10 bg-gradient-to-r from-amber-500/10 via-transparent to-transparent">
        <div className="flex items-center justify-between gap-4">
        <div>
          <span className="text-xs uppercase tracking-[0.2em] text-amber-300 font-semibold">SHARED OPEN DRAFT</span>
          <div className="flex items-center gap-2 mt-1">
            <span className="text-3xl font-bold text-white">Choose your players</span>
          </div>
        </div>
        <span className={`px-3 py-1 rounded-full text-xs font-bold ${
          socketConnected ? 'bg-emerald-400/15 text-emerald-200 border border-emerald-300/30' : 'bg-slate-800 text-slate-300 border border-white/10'
        }`}>
          {socketConnected ? 'LIVE · ALL TEAMS' : 'RECONNECTING'}
        </span>
      </div>
      </div>

      <div className="p-6 sm:p-7">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
          <div className="rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3">
            <div className="text-xs text-slate-500 uppercase tracking-wider">Your registered team</div>
            <div className="mt-1 font-bold text-white">
              {myTeam ? `${myTeam.short_code}${myTeam.participant_name ? ` (${myTeam.participant_name})` : ''}` : 'Join the room first'}
            </div>
          </div>
          <div className="rounded-xl border border-white/10 bg-slate-950/70 px-4 py-3">
            <div className="text-xs text-slate-500 uppercase tracking-wider">Shared draft</div>
            <div className="mt-1 font-bold text-white">Any team can pick any available player</div>
            <div className="mt-1 text-xs text-slate-400">A successful pick is claimed once and appears for everyone.</div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 mb-3">
          <div>
            <label htmlFor="draft-player-search" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">2. Choose a player</label>
            <input
              id="draft-player-search"
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search all available players..."
              className="w-full sm:w-72 rounded-xl border border-white/10 bg-slate-950 px-3 py-2.5 text-sm text-white placeholder:text-slate-600 outline-none focus:border-amber-400"
            />
          </div>
          <span className="text-xs text-slate-500">{available.length} available</span>
        </div>
        <div className="flex flex-wrap gap-2 mb-4">
          {['all', 'Batter', 'Bowler', 'All-rounder', 'Wicketkeeper'].map(cat => (
            <button key={cat} onClick={() => setFilter(cat)} className={`px-3 py-1.5 rounded-full text-xs font-medium transition ${filter === cat ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-400 border border-white/5 hover:text-white'}`}>{cat}</button>
          ))}
        </div>
        <p className="mb-3 text-xs text-slate-500">Players are grouped by their supplied set. Draft picks use the supplied current IPL price.</p>

        <div className="max-h-[560px] overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/40 p-2">
          {availableGroups.map(group => (
            <section key={group.auctionSet} className="mb-4 last:mb-0">
              <h3 className="sticky top-0 z-10 rounded-lg bg-slate-900 px-3 py-2 text-xs font-bold uppercase tracking-wider text-amber-200">
                {getAuctionSetLabel(group.auctionSet)}
              </h3>
              <div className="grid grid-cols-1 gap-2 p-1 xl:grid-cols-2">
                {group.players.map((p: any) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlayerId(p.id)}
                    disabled={!myTeam}
                    aria-pressed={selectedPlayerId === p.id}
                    className={`w-full text-left flex items-center justify-between gap-3 px-3 py-3 rounded-xl border transition ${
                      selectedPlayerId === p.id
                        ? 'border-amber-300/60 bg-amber-400/10 ring-1 ring-amber-400/20'
                        : 'border-white/5 bg-slate-900/70 hover:border-white/15 hover:bg-slate-800/80'
                    } disabled:cursor-not-allowed disabled:opacity-40`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className={`text-xs font-bold ${p.is_marquee ? 'text-amber-400' : 'text-slate-600'}`}>{p.is_marquee ? '★' : '•'}</span>
                        <span className="font-medium text-sm truncate">{p.name}</span>
                      </div>
                      <div className="text-xs text-slate-500 mt-1">{p.category} · {p.origin} · {p.player_type}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-white">₹{Number(p.current_ipl_price_cr ?? 0.3).toFixed(2)} Cr</div>
                      <div className="text-[10px] text-slate-600 mt-1">DRAFT PRICE</div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
          {available.length === 0 && (
            <div className="col-span-full px-3 py-12 text-center text-slate-500">
              {search ? 'No players match your search.' : 'No players available to draft.'}
            </div>
          )}
        </div>

        <div className="mt-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-slate-400 min-h-5">
            {selectedPlayer ? (
              <>
                Selected: <span className="font-semibold text-white">{selectedPlayer.name}</span>
                <span className="text-slate-500"> · ₹{selectedPrice.toFixed(2)} Cr IPL price</span>
                {insufficientPurse && <span className="mt-1 block text-rose-300">Not enough purse. Maximum affordable player price: ₹{maxDraftPrice.toFixed(2)} Cr.</span>}
              </>
            ) : 'Select a player to review your pick.'}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <button
              onClick={() => selectedPlayer && onPick(selectedPlayer.id)}
              disabled={pickDisabled}
              className="px-5 py-3 rounded-xl bg-amber-400 text-slate-950 font-bold text-sm shadow-lg shadow-amber-950/20 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {!socketConnected ? 'Reconnecting…' : !myTeam ? 'Choose a team first' : !selectedPlayer ? 'Choose a player first' : insufficientPurse ? 'Insufficient purse' : 'Confirm draft pick'}
            </button>
            {isHost ? (
              <button
                onClick={onStartAuction}
                disabled={!socketConnected}
                className="px-5 py-3 rounded-xl border border-white/10 bg-slate-800 text-white font-semibold text-sm transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Finish draft · Start live auction
              </button>
            ) : (
              <span className="self-center text-xs text-slate-500">The host will move everyone to the live auction.</span>
            )}
          </div>
        </div>
        {statusMessage && (
          <p role="status" className={`mt-3 text-sm ${statusType === 'error' ? 'text-rose-300' : statusType === 'success' ? 'text-emerald-300' : 'text-slate-400'}`}>
            {statusMessage}
          </p>
        )}
      </div>
    </div>
  )
}
