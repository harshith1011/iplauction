export default function ModeSelector({ onSetMode, currentMode, canSetMode, auctionCompleted }: { onSetMode: (mode: 'draft' | 'auction') => void; currentMode: any; canSetMode: boolean; auctionCompleted?: boolean }) {
  return (
    <div className="bg-[#111827] border border-[#1f2937] rounded-2xl p-8 shadow-2xl text-center">
      <div className="inline-block mb-6 px-4 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-bold uppercase tracking-wider">
        Select Game Mode
      </div>
      <h2 className="text-2xl font-bold mb-2">Draft or Auction?</h2>
      <p className="text-[#94a3b8] mb-10 max-w-md mx-auto">Choose how to build your squad. In Draft, all teams can claim available players at the same time. In Auction, players go under the hammer with live bidding.</p>

      <div className="flex flex-col gap-4 max-w-md mx-auto">
        <button
          onClick={() => onSetMode('draft')}
          disabled={!canSetMode}
          className={`w-full py-4 rounded-xl font-bold text-lg transition border disabled:cursor-not-allowed disabled:opacity-40 ${currentMode === 'draft' ? 'bg-amber-600 border-amber-400 text-white shadow-[0_0_20px_rgba(245,158,11,0.3)]' : 'bg-[#1f2937] border-[#334155] text-[#94a3b8] hover:bg-[#334155] hover:text-white'}`}
        >
          <span className="flex items-center justify-center gap-2">
            <span className="text-2xl">📋</span> Draft Mode
          </span>
          <span className="text-xs text-amber-300/80 mt-1 block">Teams can claim multiple players from the shared pool</span>
        </button>
        <button
          onClick={() => onSetMode('auction')}
          disabled={!canSetMode}
          className={`w-full py-4 rounded-xl font-bold text-lg transition border disabled:cursor-not-allowed disabled:opacity-40 ${currentMode === 'auction' ? 'bg-blue-600 border-blue-400 text-white shadow-[0_0_20px_rgba(59,130,246,0.3)]' : 'bg-[#1f2937] border-[#334155] text-[#94a3b8] hover:bg-[#334155] hover:text-white'}`}
        >
          <span className="flex items-center justify-center gap-2">
            <span className="text-2xl">🔨</span> Live Auction Mode
          </span>
          <span className="text-xs text-blue-300/80 mt-1 block">Players come under the hammer — highest bid wins</span>
        </button>
      </div>
      <p className="mt-8 text-xs text-[#64748b]">
        {auctionCompleted
          ? 'This auction has been concluded and cannot be restarted. Create a new room from the dashboard to play again.'
          : canSetMode
            ? 'Tip: You can run a Draft first, then switch to Auction for the remaining players.'
            : 'Waiting for the host to choose a game mode.'}
      </p>
    </div>
  )
}
