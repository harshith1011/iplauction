import { getAuctionSetLabel } from '../data/auctionSets'

export default function PlayerPool({ players, auction, selectedPlayerId, onSelect }: {
  players: any[]
  auction: any
  selectedPlayerId?: string | null
  onSelect?: (playerId: string) => void
}) {
  const unsold = players
    .filter((p: any) => p.status === 'unsold')
    .sort((a: any, b: any) => Number(a.auction_set) - Number(b.auction_set) || Number(a.auction_order) - Number(b.auction_order))
  const passed = players.filter((p: any) => p.status === 'passed')
  const playerGroups = Array.from(new Set(unsold.map((player: any) => Number(player.auction_set))))
    .map(auctionSet => ({
      auctionSet,
      players: unsold.filter((player: any) => Number(player.auction_set) === auctionSet),
    }))
  const current = auction?.current_player_id

  return (
    <div className="bg-slate-900/70 border border-white/10 rounded-2xl p-5 mt-6">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h2 className="text-sm font-bold text-white uppercase tracking-wider">Available player pool</h2>
          <p className="text-xs text-slate-500 mt-1">{unsold.length} players remaining</p>
        </div>
        <span className="rounded-full bg-slate-800 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">Live</span>
      </div>
      <div className="overflow-y-auto max-h-[600px]">
        <div className="space-y-4">
          {playerGroups.map(group => (
            <section key={group.auctionSet}>
              <h3 className="sticky top-0 z-10 mb-1 rounded bg-slate-900 px-2 py-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-200">
                {getAuctionSetLabel(group.auctionSet)}
              </h3>
              <div className="space-y-1">
          {group.players.map((p: any) => (
            <button
              type="button"
              key={p.id}
              onClick={() => onSelect?.(p.id)}
              disabled={!onSelect || auction?.status === 'bidding' || auction?.status === 'rtm'}
              aria-pressed={selectedPlayerId === p.id}
              className={`w-full text-left flex items-center justify-between px-3 py-2.5 rounded-lg border transition disabled:cursor-default ${
                current === p.id
                  ? 'bg-blue-500/10 border-blue-500/50'
                  : selectedPlayerId === p.id
                    ? 'bg-amber-500/10 border-amber-400/50'
                    : 'bg-slate-800/40 border-slate-700/50 hover:bg-slate-800/80'
              }`}
            >
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-bold ${p.is_marquee ? 'text-amber-400' : 'text-slate-400'}`}>{p.is_marquee ? '★' : '•'}</span>
                  <span className="font-medium text-sm truncate">{p.name}</span>
                </div>
                <div className="text-xs text-slate-500">{p.category} • {p.origin} • {p.player_type}</div>
                <div className="text-xs text-slate-500 font-mono">Auction opens at ₹0.30 Cr</div>
              </div>
              <div className="text-right ml-3">
                <div className="font-mono text-sm font-bold text-slate-200">₹0.30</div>
                {current === p.id && <span className="text-[10px] bg-blue-600 text-white px-1.5 py-0.5 rounded">LIVE</span>}
                {selectedPlayerId === p.id && current !== p.id && <span className="text-[10px] text-amber-300">SELECTED</span>}
              </div>
            </button>
          ))}
              </div>
            </section>
          ))}
          {passed.length > 0 && (
            <section className="border-t border-white/10 pt-4">
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-amber-200">Unsold players</h3>
                <span className="text-[10px] font-semibold text-slate-500">{passed.length}</span>
              </div>
              <ul className="space-y-1">
                {passed.map((p: any) => (
                  <li key={p.id} className="flex items-center justify-between rounded-lg border border-amber-500/10 bg-amber-500/5 px-3 py-2">
                    <span className="truncate text-sm text-slate-300">{p.name}</span>
                    <span className="ml-3 shrink-0 rounded bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-200">UNSOLD</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {unsold.length === 0 && <div className="px-3 py-8 text-center text-xs text-slate-500">No players left in the pool.</div>}
        </div>
      </div>
    </div>
  )
}
