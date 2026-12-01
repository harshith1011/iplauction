import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { getAuctionSetLabel } from '../data/auctionSets'

const squadCategories = ['Batter', 'Wicketkeeper', 'All-rounder', 'Bowler']

export default function TeamPurseBoard({ franchises, selectedFranchise }: { franchises: any[]; selectedFranchise: string | null }) {
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const selectedTeam = franchises.find(franchise => franchise.id === selectedTeamId)

  useEffect(() => {
    if (!selectedTeam) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedTeamId(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [selectedTeam])

  const teamPlayers = Array.isArray(selectedTeam?.squad) ? selectedTeam.squad : []
  const filteredGroups = squadCategories
    .map(category => ({
      category,
      players: teamPlayers.filter((player: any) => player.category === category),
    }))
    .filter(group => group.players.length > 0 && (categoryFilter === 'all' || group.category === categoryFilter))

  return (
    <>
      <section className="mb-6 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 shadow-xl">
        <div className="mb-4">
          <h2 className="text-sm font-bold uppercase tracking-wider text-slate-200">Teams & squads</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">Choose a team to view its roster, player roles, and purchase prices.</p>
        </div>
        <ul className="space-y-2">
          {franchises.map(franchise => {
            const isMine = franchise.id === selectedFranchise
            const squadCount = Number(franchise.squad_count ?? 0)
            const purse = Number(franchise.purse_remaining_cr ?? 0)
            const purseStart = Math.max(1, Number(franchise.purse_start_cr ?? 120))
            const pursePercentage = Math.min(100, Math.max(0, (purse / purseStart) * 100))
            return (
              <li key={franchise.id}>
                <button
                  type="button"
                  onClick={() => { setCategoryFilter('all'); setSelectedTeamId(franchise.id) }}
                  className={`w-full rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:bg-slate-800/90 ${
                    isMine
                      ? 'border-amber-400/40 bg-amber-400/10'
                      : 'border-white/5 bg-slate-950/60 hover:border-white/15'
                  }`}
                >
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className={`block truncate text-sm font-bold ${isMine ? 'text-amber-200' : 'text-white'}`}>
                        {franchise.short_code}{isMine ? ' · Your team' : ''}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-slate-500">{franchise.name}</span>
                    </span>
                    <span className="shrink-0 rounded-lg bg-slate-800 px-2 py-1 text-xs font-semibold text-slate-300">
                      {squadCount}/25
                    </span>
                  </span>
                  <span className="mt-3 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500">Purse remaining</span>
                    <span className="font-mono font-semibold text-emerald-200">₹{purse.toFixed(2)} Cr</span>
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-slate-800">
                    <span className="block h-full rounded-full bg-gradient-to-r from-emerald-500 to-amber-300" style={{ width: `${pursePercentage}%` }} />
                  </span>
                  <span className="mt-2 block text-right text-[10px] font-semibold uppercase tracking-wider text-amber-200/80">View squad →</span>
                </button>
              </li>
            )
          })}
        </ul>
        <p className="mt-4 text-center text-[10px] text-slate-500">Purse ₹120 Cr · Squad 18–25 · Max 8 overseas</p>
      </section>

      {selectedTeam && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/80 p-3 backdrop-blur-sm sm:p-6"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setSelectedTeamId(null)
          }}
        >
          <section role="dialog" aria-modal="true" aria-labelledby="team-roster-title" className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-3xl border border-white/10 bg-[#0b1020] text-white shadow-2xl">
            <header className="border-b border-white/10 bg-gradient-to-r from-amber-500/15 via-slate-900 to-slate-900 p-5 sm:p-7">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300">Team roster</p>
                  <h2 id="team-roster-title" className="mt-1 text-2xl font-black sm:text-3xl">
                    {selectedTeam.short_code}
                    <span className="ml-2 text-base font-semibold text-slate-300 sm:text-lg">{selectedTeam.name}</span>
                  </h2>
                  {selectedTeam.participant_name && (
                    <p className="mt-1 text-sm text-slate-400">Managed by {selectedTeam.participant_name}</p>
                  )}
                </div>
                <button type="button" onClick={() => setSelectedTeamId(null)} aria-label="Close team roster" className="rounded-xl border border-white/10 p-2 text-slate-300 transition hover:bg-white/10 hover:text-white">
                  <X size={20} aria-hidden="true" />
                </button>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Purse remaining</p>
                  <p className="mt-1 font-mono text-lg font-bold text-emerald-200">₹{Number(selectedTeam.purse_remaining_cr ?? 0).toFixed(2)} Cr</p>
                </div>
                <div className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Squad size</p>
                  <p className="mt-1 font-mono text-lg font-bold text-white">{Number(selectedTeam.squad_count ?? teamPlayers.length)}/25</p>
                </div>
              </div>
            </header>

            <div className="max-h-[calc(90vh-230px)] overflow-y-auto p-5 sm:p-7">
              <div className="mb-5 flex flex-wrap gap-2">
                {['all', ...squadCategories].map(category => {
                  const count = category === 'all'
                    ? teamPlayers.length
                    : teamPlayers.filter((player: any) => player.category === category).length
                  return (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setCategoryFilter(category)}
                      className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                        categoryFilter === category
                          ? 'border-amber-300 bg-amber-300 text-slate-950'
                          : 'border-white/10 bg-slate-900 text-slate-300 hover:border-white/20'
                      }`}
                    >
                      {category === 'all' ? 'All players' : category} <span className="ml-1 opacity-70">{count}</span>
                    </button>
                  )
                })}
              </div>

              {filteredGroups.length > 0 ? (
                <div className="space-y-5">
                  {filteredGroups.map(group => (
                    <section key={group.category}>
                      <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2">
                        <h3 className="text-xs font-bold uppercase tracking-wider text-amber-200">{group.category}s</h3>
                        <span className="text-xs text-slate-500">{group.players.length} players</span>
                      </div>
                      <ul className="grid gap-2 sm:grid-cols-2">
                        {group.players.map((player: any) => (
                          <li key={player.player_id} className="rounded-xl border border-white/5 bg-slate-900/70 p-3">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-white">{player.name}</p>
                                <p className="mt-1 text-[10px] text-slate-500">{getAuctionSetLabel(Number(player.auction_set))}</p>
                              </div>
                              <p className="shrink-0 text-right">
                                <span className="block font-mono text-sm font-bold text-emerald-200">₹{Number(player.purchase_price_cr).toFixed(2)} Cr</span>
                                <span className="text-[9px] uppercase tracking-wider text-slate-500">{player.acquisition_type}</span>
                              </p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-white/10 px-4 py-12 text-center">
                  <p className="font-semibold text-slate-300">{categoryFilter === 'all' ? 'No players on this roster yet' : `No ${categoryFilter.toLowerCase()}s on this roster`}</p>
                  <p className="mt-1 text-sm text-slate-500">Acquired players will appear here with their price.</p>
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </>
  )
}
