import { useEffect, useState } from 'react'

export default function RetentionSelection({ franchises, players, selectedFranchise, mySelections, onSelect }: {
  franchises: any[]
  players: any[]
  selectedFranchise: string | null
  mySelections: { [playerId: string]: 'retention' | 'rtm' }
  onSelect: (playerId: string, type: 'retention' | 'rtm') => void
}) {
  const [teamPlayers, setTeamPlayers] = useState<any[]>([])
  const [selections, setSelections] = useState<{ [playerId: string]: 'retention' | 'rtm' }>({})

  useEffect(() => {
    if (!selectedFranchise) { setTeamPlayers([]); setSelections({}); return }
    const fp = franchises.find(f => f.id === selectedFranchise)
    setTeamPlayers(players.filter((p: any) => p.previous_franchise === fp?.short_code && p.status === 'unsold'))
    setSelections(mySelections || {})
  }, [selectedFranchise, franchises, players, mySelections])

  const total = Object.values(selections).length
  const capped = Object.entries(selections).filter(([pid]) => teamPlayers.find((p: any) => p.id === pid)?.player_type === 'capped').length
  const uncapped = total - capped
  const canProceed = selectedFranchise != null

  return (
    <div className="space-y-6">
      <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="text-xl font-bold mb-1">Step 1: Retention & Right to Match (RTM)</h2>
            <p className="text-sm text-slate-400">Pick up to 6 players to keep. Max 5 capped, max 2 uncapped (Indian only). The rest enter the auction pool.</p>
          </div>
          <div className="flex gap-3">
            <div className="px-3 py-1.5 rounded-lg bg-slate-800 text-sm">
              <div className="text-slate-400 text-xs">Total</div><div className="font-bold text-white">{total}/6</div>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-800 text-sm">
              <div className="text-slate-400 text-xs">Capped</div><div className="font-bold text-white">{capped}/5</div>
            </div>
            <div className="px-3 py-1.5 rounded-lg bg-slate-800 text-sm">
              <div className="text-slate-400 text-xs">Uncapped</div><div className="font-bold text-white">{uncapped}/2</div>
            </div>
          </div>
        </div>

        <p className="mb-6 rounded-lg border border-white/10 bg-slate-950/50 px-4 py-3 text-sm text-slate-300">
          Your registered franchise: <strong className="text-amber-300">{franchises.find(f => f.id === selectedFranchise)?.short_code ?? '—'}</strong>
        </p>

        {selectedFranchise && (
          <>
            <div className="mb-4 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30">
              <div className="font-bold text-amber-400 mb-1">Selection Cap</div>
              <div className="text-sm text-amber-200">Total {total}/6 &nbsp;•&nbsp; Capped {capped}/5 &nbsp;•&nbsp; Uncapped {uncapped}/2</div>
              <div className="text-xs text-amber-300 mt-1">Uncapped retentions must be Indian players.</div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800">
                    <th className="py-3 px-4 text-xs font-semibold text-slate-400 uppercase">Player</th>
                    <th className="py-3 px-4 text-xs font-semibold text-slate-400 uppercase">Type</th>
                    <th className="py-3 px-4 text-xs font-semibold text-slate-400 uppercase">Origin</th>
                    <th className="py-3 px-4 text-xs font-semibold text-slate-400 uppercase">Listed IPL Price</th>
                    <th className="py-3 px-4 text-xs font-semibold text-slate-400 uppercase text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {teamPlayers.map(p => {
                    const sel = selections[p.id]
                    const isCapped = p.player_type === 'capped'
                    const isUncappedIndian = p.player_type === 'uncapped' && p.origin === 'Indian'
                    const canRetain = (sel === 'retention') ||
                      (!sel && total < 6 &&
                        ((isCapped && capped < 5) || (isUncappedIndian && uncapped < 2)))
                    const canRtm = (sel === 'rtm') ||
                      (!sel && total < 6 && p.previous_franchise &&
                        ((isCapped && capped < 5) || (isUncappedIndian && uncapped < 2)))

                    return (
                      <tr key={p.id} className="border-b border-slate-800 hover:bg-slate-800/30 transition">
                        <td className="py-3 px-4">
                          <div className="font-medium">{p.name}</div>
                          <div className="text-xs text-slate-500">{p.category}</div>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-1 rounded text-xs ${isCapped ? 'bg-blue-500/20 text-blue-400' : 'bg-emerald-500/20 text-emerald-400'}`}>
                            {isCapped ? 'Capped' : 'Uncapped'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`text-xs ${p.origin === 'Indian' ? 'text-slate-300' : 'text-purple-400'}`}>{p.origin}</span>
                        </td>
                        <td className="py-3 px-4 font-mono text-sm">₹{Number(p.current_ipl_price_cr ?? 0.3).toFixed(2)} Cr</td>
                        <td className="py-3 px-4 text-right">
                          {!sel && canRetain && (
                            <button onClick={() => onSelect(p.id, 'retention')} className="mr-2 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs rounded transition">Retain</button>
                          )}
                          {!sel && canRtm && (
                            <button onClick={() => onSelect(p.id, 'rtm')} className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-white text-xs rounded transition">RTM</button>
                          )}
                          {sel === 'retention' && <span className="px-2 py-1 bg-emerald-900/50 text-emerald-400 text-xs rounded border border-emerald-500/30">RETAINED</span>}
                          {sel === 'rtm' && <span className="px-2 py-1 bg-amber-900/50 text-amber-400 text-xs rounded border border-amber-500/30">RTM</span>}
                          {!sel && !canRetain && !canRtm && <span className="text-xs text-slate-500">—</span>}
                        </td>
                      </tr>
                    )
                  })}
                  {teamPlayers.length === 0 && (
                    <tr><td colSpan={5} className="py-8 text-center text-slate-500">No players available for this franchise.</td></tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="mt-6 flex justify-end">
              <button
                onClick={() => { /* move to auction */ }}
                disabled={!canProceed}
                className="px-6 py-2.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-semibold disabled:opacity-50 disabled:cursor-not-allowed transition"
              >
                Confirm & Go to Auction
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
