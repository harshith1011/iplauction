import { useEffect, useRef, useState } from 'react'
import { Gavel } from 'lucide-react'

type Prop = {
  auction: any
  player: any
  outcomeNotice:
    | { type: 'sold'; playerName: string; winner: string; winnerName?: string | null; price: number }
    | { type: 'unsold'; playerName: string }
    | null
  franchises: any[]
  onBid: (amount: number) => void
  onStart: () => void
  onNotice: string
  onRtmDecide: (decision: 'use' | 'skip') => void
  onRtmRaise: (amount: number) => void
  onRtmFinalDecide: (decision: 'match' | 'decline') => void
  myFranchise: string | null
  isHost: boolean
  socketConnected: boolean
}

export default function AuctionBoard({ auction, player, outcomeNotice, franchises, onBid, onStart, onNotice, onRtmDecide, onRtmRaise, onRtmFinalDecide, myFranchise, isHost, socketConnected }: Prop) {
  const [bidAmount, setBidAmount] = useState('')
  const [rtmAmount, setRtmAmount] = useState('')
  const [seconds, setSeconds] = useState(0)
  const [timerSoundEnabled, setTimerSoundEnabled] = useState(false)
  const [timerSoundError, setTimerSoundError] = useState('')
  const audioContextRef = useRef<AudioContext | null>(null)

  useEffect(() => {
    const updateCountdown = () => {
      if (auction?.timer_ends_at) {
        const remaining = Math.ceil((new Date(auction.timer_ends_at).getTime() - Date.now()) / 1000)
        setSeconds(Math.max(0, remaining))
      } else {
        setSeconds(0)
      }
    }
    updateCountdown()
    const timer = setInterval(updateCountdown, 1000)
    return () => clearInterval(timer)
  }, [auction?.timer_ends_at])

  useEffect(() => {
    const context = audioContextRef.current
    if (!timerSoundEnabled || seconds < 1 || seconds >= 5 || !context || context.state !== 'running') return

    const oscillator = context.createOscillator()
    const gain = context.createGain()
    const startAt = context.currentTime
    oscillator.type = 'sine'
    oscillator.frequency.setValueAtTime(seconds === 1 ? 880 : 660, startAt)
    gain.gain.setValueAtTime(0.0001, startAt)
    gain.gain.exponentialRampToValueAtTime(0.12, startAt + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.13)
    oscillator.connect(gain)
    gain.connect(context.destination)
    oscillator.start(startAt)
    oscillator.stop(startAt + 0.13)
  }, [seconds, timerSoundEnabled])

  useEffect(() => () => {
    const context = audioContextRef.current
    audioContextRef.current = null
    if (context && context.state !== 'closed') void context.close()
  }, [])

  const toggleTimerSound = async () => {
    if (timerSoundEnabled) {
      setTimerSoundEnabled(false)
      const context = audioContextRef.current
      audioContextRef.current = null
      if (context && context.state !== 'closed') await context.close()
      return
    }

    const AudioContextConstructor = window.AudioContext
    if (!AudioContextConstructor) {
      setTimerSoundError('Countdown sounds are not supported by this browser.')
      return
    }
    try {
      const context = new AudioContextConstructor()
      await context.resume()
      audioContextRef.current = context
      setTimerSoundError('')
      setTimerSoundEnabled(true)
    } catch (error) {
      setTimerSoundError(error instanceof Error ? error.message : 'Could not enable countdown sounds.')
    }
  }

  const myTeam = franchises.find(f => f.id === myFranchise)
  const bidder = franchises.find(f => f.id === player?.current_bidder_id)
  const isCurrentBidder = Boolean(myFranchise && player?.current_bidder_id === myFranchise)
  const prev = franchises.find(f => f.id === player?.previous_franchise_id)
  const teamLabel = (team: any) => team ? `${team.short_code}${team.participant_name ? ` (${team.participant_name})` : ''}` : ''
  const minInc = (b: number) => (b < 1 ? 0.05 : b < 2 ? 0.10 : b < 5 ? 0.20 : 0.25)
  const baseCr = player ? 0.3 : 0
  const liveBid = player?.current_bid_cr ?? auction?.current_bid_cr
  const isLiveBid = ['bidding', 'paused', 'rtm'].includes(auction?.status)
  const currentBid = isLiveBid && liveBid != null ? Number(liveBid) : baseCr
  const hasBidder = Boolean(player?.current_bidder_id)
  const nextBid = hasBidder ? Number((currentBid + minInc(currentBid)).toFixed(2)) : baseCr
  const squadCount = Number(myTeam?.squad_count ?? 0)
  const minimumReserve = Math.max(0, 18 - squadCount) * 0.3
  const maxAffordableBid = Math.max(0, Number(myTeam?.purse_remaining_cr ?? 0) - minimumReserve)
  const cannotAffordMinimum = Boolean(myTeam && auction?.status === 'bidding' && nextBid > maxAffordableBid + 0.000001)
  const customBid = Number(bidAmount)
  const customBidInvalid = !Number.isFinite(customBid) || customBid < nextBid || customBid > maxAffordableBid

  return (
    <div className="bg-slate-900/50 border border-slate-800 rounded-2xl p-6 shadow-xl">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <span className="text-xs uppercase tracking-wider text-slate-400 font-semibold">LIVE AUCTION — SET {player?.auction_set ?? 1}</span>
          <div className="flex items-center gap-2 mt-1">
            <span className={`text-3xl font-mono font-bold ${seconds > 0 ? 'text-amber-400' : 'text-slate-500'}`}>{seconds > 0 ? String(seconds).padStart(2, '0') : '--'}</span>
            <span className="text-xs text-slate-500">sec</span>
            <button
              type="button"
              onClick={() => { void toggleTimerSound() }}
              aria-pressed={timerSoundEnabled}
              className={`ml-2 rounded-lg border px-2.5 py-1 text-[10px] font-semibold transition ${
                timerSoundEnabled
                  ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
                  : 'border-white/10 bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              {timerSoundEnabled ? 'Sound on' : 'Enable sound'}
            </button>
          </div>
          {timerSoundError && <p role="alert" className="mt-1 text-[10px] text-rose-300">{timerSoundError}</p>}
        </div>
        <span className={`px-3 py-1 rounded-full text-xs font-bold ${auction?.status === 'bidding' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40' : auction?.status === 'rtm' ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40' : 'bg-slate-800 text-slate-400 border border-slate-700'}`}>
          {auction?.status === 'bidding' ? 'BIDDING' : auction?.status === 'rtm' ? 'RTM' : 'IDLE'}
        </span>
      </div>

      {outcomeNotice && (
        <div role="status" aria-live="assertive" className={`mb-5 flex items-center gap-4 rounded-2xl border-2 px-5 py-4 shadow-lg ${
          outcomeNotice.type === 'sold'
            ? 'border-emerald-300/50 bg-gradient-to-r from-emerald-500/20 via-emerald-400/10 to-amber-400/10 shadow-emerald-950/30'
            : 'border-amber-300/50 bg-gradient-to-r from-amber-500/20 via-amber-400/10 to-slate-400/10 shadow-amber-950/30'
        }`}>
          <div className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full ring-1 ${
            outcomeNotice.type === 'sold'
              ? 'bg-emerald-300/20 text-emerald-100 ring-emerald-200/40'
              : 'bg-amber-300/20 text-amber-100 ring-amber-200/40'
          }`}>
            <Gavel size={22} aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className={`text-sm font-black uppercase tracking-[0.14em] ${
              outcomeNotice.type === 'sold' ? 'text-emerald-200' : 'text-amber-200'
            }`}>
              {outcomeNotice.type === 'sold'
                ? `${outcomeNotice.winner}${outcomeNotice.winnerName ? ` (${outcomeNotice.winnerName})` : ''} wins the bid!`
                : 'Player went unsold'}
            </p>
            <p className="mt-1 truncate text-base font-bold text-white">
              <span className="rounded-md bg-amber-300/15 px-1.5 py-0.5 text-amber-200">{outcomeNotice.playerName}</span>
              <span className="ml-2 text-slate-200">
                {outcomeNotice.type === 'sold'
                  ? `sold for ₹${outcomeNotice.price.toFixed(2)} Cr`
                  : 'will not return to the available pool'}
              </span>
            </p>
          </div>
        </div>
      )}

      {/* RTM panel */}
      {auction?.status === 'rtm' && prev && bidder && (
        <div className="mb-5 p-4 rounded-xl bg-amber-900/20 border border-amber-500/30">
          <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider mb-2">RTM — Right to Match (2025 Rule)</h3>
          <p className="text-sm text-amber-200 mb-3">
            Highest bid <span className="font-bold">₹{currentBid.toFixed(2)} Cr</span> by <span className="font-bold text-white">{teamLabel(bidder)}</span>.{' '}
            Previous franchise: <span className="font-bold text-white">{teamLabel(prev)}</span>.
          </p>
          <p className="text-sm text-slate-400 mb-3">Previous franchise, use RTM?</p>
          <div className="flex gap-3">
            <button onClick={() => onRtmDecide('use')} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-2 rounded-lg font-semibold">Use RTM</button>
            <button onClick={() => onRtmDecide('skip')} className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 py-2 rounded-lg font-semibold">Skip</button>
          </div>
        </div>
      )}

      {/* Player info + bid controls */}
      <div className="mb-5 grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="order-1 rounded-xl border border-amber-400/40 bg-gradient-to-br from-amber-400/10 to-slate-800/40 p-4">
          <div className="text-xs text-slate-400">PLAYER</div>
          <div className="mt-1 text-2xl font-black leading-tight text-amber-100 sm:text-lg">{player?.name}</div>
          <div className="text-xs text-slate-500">{player?.category} • {player?.origin} • {player?.player_type}</div>
          <div className="text-xs text-slate-500">Auction opens at ₹{baseCr.toFixed(2)} Cr</div>
          {player?.is_marquee && <span className="mt-1 inline-block text-[10px] bg-amber-500 text-slate-900 font-bold px-2 py-0.5 rounded">★ MARQUEE</span>}
        </div>
        <div className="order-2 rounded-xl border border-blue-400/50 bg-gradient-to-r from-blue-900/50 to-indigo-900/40 p-4">
          <div className="text-xs text-blue-400">{hasBidder ? 'CURRENT BID' : 'OPENING PRICE'}</div>
          <div className="mt-1 text-4xl font-black tracking-tight text-white sm:text-2xl">₹{currentBid.toFixed(2)} Cr</div>
          {bidder && <div className="text-xs text-blue-300">by {teamLabel(bidder)}</div>}
        </div>
        <div className="order-4 rounded-xl border border-emerald-500/40 bg-emerald-900/30 p-3 md:order-3">
          <div className="text-xs text-emerald-400">YOUR PURSE</div>
          <div className="font-bold text-2xl text-white">₹{Number(myTeam?.purse_remaining_cr ?? 0).toFixed(2)} Cr</div>
          <div className="text-xs text-emerald-300">Squad {squadCount}/25</div>
        </div>
        <div className="order-5 rounded-xl border border-purple-500/40 bg-purple-900/30 p-3 md:order-4">
          <div className="text-xs text-purple-400">MIN INCREMENT</div>
          <div className="font-bold text-white">+₹{minInc(currentBid).toFixed(2)} Cr</div>
        </div>
        <div className="order-3 flex flex-col justify-center rounded-xl border border-slate-700 bg-slate-800 p-3 md:order-5">
          <button
            onClick={() => onBid(nextBid)}
            disabled={!myTeam || !socketConnected || isCurrentBidder || cannotAffordMinimum || auction?.status !== 'bidding' || seconds <= 0}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-blue-600 py-4 text-lg font-black text-white shadow-lg shadow-blue-950/40 transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50 sm:py-3 sm:text-base"
          >
            <Gavel size={17} aria-hidden="true" />
            Bid ₹{nextBid.toFixed(2)} Cr
          </button>
          <span className="mt-2 text-center text-[10px] text-slate-500">
            {!socketConnected
              ? 'Reconnecting…'
              : isCurrentBidder
                ? 'Your team is currently leading'
                : cannotAffordMinimum
                  ? `Not enough purse · max ₹${maxAffordableBid.toFixed(2)} Cr`
                  : seconds <= 0
                  ? 'Bidding closed'
                  : 'Minimum valid raise'}
          </span>
        </div>
      </div>

      <div className="mb-5">
        <label className="block text-xs font-semibold text-slate-400 mb-2">Your Bid (₹ Cr)</label>
        <div className="flex gap-3">
          <input
            type="number"
            step="any"
            min={nextBid}
            disabled={!myTeam || !socketConnected || isCurrentBidder || cannotAffordMinimum || auction?.status !== 'bidding' || seconds <= 0}
            className="flex-1 border rounded-lg px-3 py-2.5 text-sm focus:ring-2 focus:ring-blue-500 outline-none bg-slate-800"
            placeholder="e.g. 10.5" value={bidAmount} onChange={e => setBidAmount(e.target.value)} />
          <button
            onClick={() => { const v = parseFloat(bidAmount); if (Number.isFinite(v) && v >= nextBid) onBid(v) }}
            disabled={!bidAmount || customBidInvalid || !myTeam || !socketConnected || isCurrentBidder || auction?.status !== 'bidding' || seconds <= 0}
            className={`px-5 py-2.5 rounded-lg font-semibold transition disabled:opacity-50 disabled:cursor-not-allowed ${!bidAmount || customBidInvalid || !myTeam || !socketConnected || isCurrentBidder || auction?.status !== 'bidding' || seconds <= 0 ? 'bg-slate-700 text-slate-400' : 'bg-blue-600 hover:bg-blue-500 text-white'}`}
          >
            <span className="flex items-center gap-2"><Gavel size={15} aria-hidden="true" /> Custom bid</span>
          </button>
        </div>
        <p className="text-xs text-slate-500 mt-1">Purse guardrail enforced: must reserve ₹0.30 Cr per remaining squad slot.</p>
        {cannotAffordMinimum && (
          <p role="alert" className="mt-2 text-sm text-rose-300">
            Not enough money to place this bid. Your team can bid up to ₹{maxAffordableBid.toFixed(2)} Cr.
          </p>
        )}
      </div>

      <div className="flex gap-3 mb-6">
        {auction?.status === 'idle' && auction?.auto_advance && (
          <p className="flex-1 rounded-xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-center text-sm text-amber-100">
            Next player coming up…
          </p>
        )}
        {isHost && auction?.status === 'idle' && !auction?.auto_advance && player && (
          <button onClick={onStart} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-3 rounded-xl font-bold">Start Bidding</button>
        )}
        {auction?.status === 'bidding' && (
          <p className="flex-1 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-center text-sm text-emerald-200">
            Live bidding · the {auction?.bid_timer_seconds ?? 15}-second clock resets after every valid bid
          </p>
        )}
      </div>
      {onNotice && <p role="status" className="mb-4 text-sm text-slate-300">{onNotice}</p>}

      {/* RTM: highest bidder final raise */}
      {auction?.status === 'rtm' && myFranchise && bidder?.id === myFranchise && (
        <div className="mt-5 p-4 rounded-xl bg-indigo-900/20 border border-indigo-500/30">
          <div className="text-xs font-bold text-indigo-400 uppercase tracking-wider mb-2">Your Final Raise (Highest Bidder)</div>
          <div className="flex gap-3">
            <input className="flex-1 border rounded-lg px-3 py-2.5 text-sm bg-slate-800" placeholder="Raise to (₹ Cr)" value={rtmAmount} onChange={e => setRtmAmount(e.target.value)} />
            <button onClick={() => { const v = parseFloat(rtmAmount); if (v) onRtmRaise(v) }} className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-semibold">Raise</button>
          </div>
        </div>
      )}

      {/* RTM: previous franchise match/decline */}
      {auction?.status === 'rtm' && myFranchise && prev?.id === myFranchise && (
        <div className="mt-5 p-4 rounded-xl bg-rose-900/20 border border-rose-500/30">
          <div className="text-xs font-bold text-rose-400 uppercase tracking-wider mb-2">Match or Decline?</div>
          <div className="flex gap-3">
            <button onClick={() => onRtmFinalDecide('match')} className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white py-2.5 rounded-lg font-semibold">Match ₹{(Number(rtmAmount || currentBid)).toFixed(2)}</button>
            <button onClick={() => onRtmFinalDecide('decline')} className="flex-1 bg-slate-700 hover:bg-slate-600 text-slate-200 py-2.5 rounded-lg font-semibold">Decline</button>
          </div>
        </div>
      )}
    </div>
  )
}
