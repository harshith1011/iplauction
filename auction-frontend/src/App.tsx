import { useEffect, useState, useCallback } from 'react'
import { useSocket } from './components/SocketProvider'
import AuctionBoard from './components/AuctionBoard'
import DraftBoard from './components/DraftBoard'
import PlayerPool from './components/PlayerPool'
import TeamPurseBoard from './components/TeamPurseBoard'
import Chat from './components/Chat'
import ModeSelector from './components/ModeSelector'
import RetentionSelection from './components/RetentionSelection'
import ParticipantLobby from './components/ParticipantLobby'
import RoomDashboard from './components/RoomDashboard'
import RoomHistory from './components/RoomHistory'
import { API_URL } from './api'

const API = API_URL
const CLIENT_ID_KEY = 'auctionClientId'

type AuctionOutcomeNotice =
  | { type: 'sold'; playerName: string; winner: string; winnerName?: string | null; price: number }
  | { type: 'unsold'; playerName: string }

function getInviteCodeFromUrl() {
  const routeMatch = window.location.pathname.match(/^\/join\/([^/]+)\/?$/i)
  return routeMatch?.[1] ?? new URLSearchParams(window.location.search).get('room') ?? ''
}

function getRoomCodeFromUrl() {
  return window.location.pathname.match(/^\/room\/([^/]+)\/?$/i)?.[1] ?? ''
}

function getInitialView(): 'dashboard' | 'lobby' {
  if (window.location.pathname === '/create' || window.location.pathname === '/join') return 'lobby'
  return 'dashboard'
}

function navigateTo(path: string, replace = false) {
  if (`${window.location.pathname}${window.location.search}` !== path) {
    if (replace) window.history.replaceState({}, '', path)
    else window.history.pushState({}, '', path)
  }
}

function getClientId() {
  const saved = localStorage.getItem(CLIENT_ID_KEY)
  if (saved && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(saved)) return saved
  const bytes = new Uint8Array(16)
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256) })
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  const clientId = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  localStorage.setItem(CLIENT_ID_KEY, clientId)
  return clientId
}

export default function App() {
  const socket = useSocket()
  const [franchises, setFranchises] = useState<any[]>([])
  const [players, setPlayers] = useState<any[]>([])
  const [auction, setAuction] = useState<any>(null)
  const [view, setView] = useState<'dashboard' | 'lobby' | 'mode' | 'retention' | 'draft' | 'auction'>(getInitialView)
  const [lobbyMode, setLobbyMode] = useState<'create' | 'join'>('create')
  const [inviteCode, setInviteCode] = useState(getInviteCodeFromUrl)
  const [selectedFranchise, setSelectedFranchise] = useState<string | null>(null)
  const [identity, setIdentity] = useState<any>(null)
  const [sessionLoading, setSessionLoading] = useState(true)
  const [hostAvailable, setHostAvailable] = useState(false)
  const [roomRequired, setRoomRequired] = useState(false)
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState('')
  const [franchiseLoadError, setFranchiseLoadError] = useState('')
  const [inviteStatus, setInviteStatus] = useState('')
  const [auctionPlayerId, setAuctionPlayerId] = useState<string | null>(null)
  const [draftStatus, setDraftStatus] = useState('')
  const [draftStatusType, setDraftStatusType] = useState<'info' | 'success' | 'error'>('info')
  const [auctionNotice, setAuctionNotice] = useState('')
  const [auctionOutcome, setAuctionOutcome] = useState<AuctionOutcomeNotice | null>(null)
  const [mySelections, setMySelections] = useState<{ [playerId: string]: 'retention' | 'rtm' }>({})
  const [historyOpen, setHistoryOpen] = useState(false)
  const [inviteOrigin, setInviteOrigin] = useState(window.location.origin)
  const [networkAddressResolved, setNetworkAddressResolved] = useState(
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
  )
  const [networkAddressAvailable, setNetworkAddressAvailable] = useState(false)

  useEffect(() => {
    if (!auctionOutcome) return
    const timer = window.setTimeout(() => setAuctionOutcome(null), 6000)
    return () => window.clearTimeout(timer)
  }, [auctionOutcome])

  const fetchAll = useCallback(async () => {
    const storedToken = identity?.token ?? localStorage.getItem('auctionParticipantToken')
    const token = inviteCode
      ? identity?.room_code?.toUpperCase() === inviteCode.toUpperCase() ? storedToken : null
      : storedToken
    const headers = token ? { Authorization: `Bearer ${token}` } : undefined
    const getJson = async (url: string) => {
      const scopedUrl = !token && inviteCode
        ? `${url}${url.includes('?') ? '&' : '?'}roomCode=${encodeURIComponent(inviteCode)}`
        : url
      const response = await fetch(scopedUrl, { headers })
      if (!response.ok) throw new Error(`Request failed (${response.status}): ${url}`)
      return response.json()
    }
    const [franchiseResult, auctionResult] = await Promise.allSettled([
      getJson(`${API}/franchises`),
      getJson(`${API}/auction/state`),
    ])
    if (franchiseResult.status === 'rejected') {
      const message = franchiseResult.reason instanceof Error
        ? franchiseResult.reason.message
        : 'Could not load franchises.'
      setFranchiseLoadError(message)
      throw franchiseResult.reason
    }
    if (!Array.isArray(franchiseResult.value)) {
      const message = 'The server returned an invalid franchise list.'
      setFranchiseLoadError(message)
      throw new Error(message)
    }
    const f = franchiseResult.value
    setFranchises(f)
    setFranchiseLoadError(f.length === 0
      ? 'No franchises are configured for the default room. Restart the backend to provision its default teams.'
      : '')
    if (auctionResult.status === 'rejected') throw auctionResult.reason
    const a = auctionResult.value
    const pageSize = 300
    const p: any[] = []
    let offset = 0
    while (true) {
      const page = await getJson(`${API}/players?limit=${pageSize}&offset=${offset}`)
      p.push(...page)
      if (page.length < pageSize) break
      offset += pageSize
    }
    setPlayers(p)
    setAuction(a)
  }, [identity?.token, inviteCode])

  useEffect(() => {
    fetchAll().catch(error => console.error('Could not load auction data', error))
  }, [fetchAll])

  useEffect(() => {
    if (view !== 'lobby') return
    fetchAll().catch(error => console.error('Could not refresh auction data for the lobby', error))
  }, [fetchAll, view])

  useEffect(() => {
    const onPopState = () => {
      if (window.location.pathname === '/create') {
        setLobbyMode('create')
        setView('lobby')
      } else if (window.location.pathname === '/join') {
        setLobbyMode('join')
        setView('lobby')
      } else if (getInviteCodeFromUrl()) {
        setInviteCode(getInviteCodeFromUrl())
        setView('dashboard')
      } else if (getRoomCodeFromUrl()) {
        setView('dashboard')
      } else {
        setView('dashboard')
      }
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(() => {
    if (!['localhost', '127.0.0.1'].includes(window.location.hostname)) return
    let active = true
    fetch(`${API}/network-address`)
      .then(async response => {
        if (!response.ok) throw new Error('Could not find a shareable network address.')
        return response.json()
      })
      .then(({ address }: { address: string | null }) => {
        if (!active) return
        setNetworkAddressAvailable(Boolean(address))
        if (address) {
          const port = window.location.port ? `:${window.location.port}` : ''
          setInviteOrigin(`${window.location.protocol}//${address}${port}`)
        }
      })
      .catch(error => console.error('Could not find a LAN invite address', error))
      .finally(() => { if (active) setNetworkAddressResolved(true) })
    return () => { active = false }
  }, [])

  useEffect(() => {
    let active = true
    const loadParticipant = async () => {
      try {
        const roomInviteCode = inviteCode
        const roomCode = getRoomCodeFromUrl()
        const statusRoomCode = roomInviteCode || roomCode
        const statusUrl = statusRoomCode
          ? `${API}/participants/status?roomCode=${encodeURIComponent(statusRoomCode)}`
          : `${API}/participants/status`
        const statusResponse = await fetch(statusUrl)
        if (!statusResponse.ok) throw new Error('Could not check the auction room.')
        const status = await statusResponse.json()
        if (active) {
          setHostAvailable(Boolean(status.hostAvailable))
          setRoomRequired(Boolean(status.roomRequired))
        }

        const token = localStorage.getItem('auctionParticipantToken')
        if (!token) {
          if (roomCode && active) {
            navigateTo('/', true)
            setView('dashboard')
          }
          return
        }
        const response = await fetch(`${API}/participants/me`, {
          headers: { Authorization: `Bearer ${token}`, 'X-Client-Id': getClientId() },
        })
        if (!response.ok) {
          localStorage.removeItem('auctionParticipantToken')
          if (roomCode && active) navigateTo('/', true)
          return
        }
        const participant = await response.json()
        if (active) {
          setIdentity({ ...participant, token })
          setSelectedFranchise(participant.franchise_id)
          if (roomCode && participant.room_code?.toUpperCase() !== roomCode.toUpperCase()) {
            navigateTo('/', true)
            setView('dashboard')
          } else {
            setView(getInitialView())
          }
        }
      } catch (error) {
        if (active) setJoinError(error instanceof Error ? error.message : 'Could not load your participant session.')
      } finally {
        if (active) setSessionLoading(false)
      }
    }
    loadParticipant()
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!socket?.connected || !identity?.token) return
    socket.emit('joinAuction', { token: identity.token })
  }, [socket, identity])

  useEffect(() => {
    if (!socket) return
    const onDraftPicked = (event: any) => {
      setDraftStatus(`${event.franchise} picked ${event.player.name}.`)
      setDraftStatusType('success')
      fetchAll()
    }
    const onSocketError = (event: { message?: string }) => {
      setDraftStatus(event.message || 'The draft pick could not be completed.')
      setDraftStatusType('error')
      setAuctionNotice(event.message || 'Auction action failed.')
    }
    const onBidPlaced = (event: any) => {
      setAuctionNotice(`${event.franchise} (${event.participantName}) bids ₹${Number(event.amount).toFixed(2)} Cr`)
      fetchAll()
    }
    const onPlayerSold = (event: any) => {
      const winner = event.winnerName ? `${event.winner} (${event.winnerName})` : event.winner
      setAuctionNotice(`${winner} wins ${event.player.name} for ₹${Number(event.price).toFixed(2)} Cr`)
      setAuctionOutcome({
        type: 'sold',
        playerName: event.player.name,
        winner: event.winner,
        winnerName: event.winnerName,
        price: Number(event.price),
      })
      fetchAll()
    }
    const onAuctionState = (state: any) => {
      fetchAll()
      if (view !== 'dashboard' && view !== 'lobby' && state.status !== 'completed' &&
          (state.mode === 'draft' || state.status !== 'idle' || state.auto_advance || !identity?.is_host)) {
        setView(state.mode === 'draft' ? 'draft' : 'auction')
      }
    }
    const onModeChanged = (event: { mode: 'draft' | 'auction' }) => {
      if (view !== 'dashboard' && view !== 'lobby') setView(event.mode)
      fetchAll()
    }
    const onAuctionStarted = () => {
      if (view !== 'dashboard' && view !== 'lobby') setView('auction')
      fetchAll()
    }
    const onPlayerUnsold = (event: { player?: { name?: string } }) => {
      const playerName = event.player?.name
      if (playerName) {
        setAuctionOutcome({ type: 'unsold', playerName })
        setAuctionNotice(`${playerName} went unsold and will not return to the available pool.`)
      }
      fetchAll()
    }
    const onParticipantsUpdated = () => {
      fetchAll()
      fetch(`${API}/participants/status`, {
        headers: { Authorization: `Bearer ${identity?.token}` },
      })
        .then(response => response.ok ? response.json() : null)
        .then(status => {
          if (status) {
            setHostAvailable(Boolean(status.hostAvailable))
            setRoomRequired(Boolean(status.roomRequired))
          }
        })
        .catch(error => console.error('Could not refresh participant status', error))
    }
    socket.on('bidPlaced', onBidPlaced)
    socket.on('playerSold', onPlayerSold)
    socket.on('playerUnsold', onPlayerUnsold)
    socket.on('auctionStarted', onAuctionStarted)
    socket.on('rtmAskPrevious', () => fetchAll())
    socket.on('rtmFinalRaise', () => fetchAll())
    socket.on('rtmMatchOrDecline', () => fetchAll())
    socket.on('franchiseUpdated', () => fetchAll())
    socket.on('auctionCompleted', () => fetchAll())
    socket.on('modeChanged', onModeChanged)
    socket.on('auctionState', onAuctionState)
    socket.on('draftPicked', onDraftPicked)
    socket.on('participantsUpdated', onParticipantsUpdated)
    socket.on('error', onSocketError)
    return () => {
      socket.off('bidPlaced', onBidPlaced); socket.off('playerSold', onPlayerSold); socket.off('playerUnsold', onPlayerUnsold)
      socket.off('auctionStarted', onAuctionStarted); socket.off('rtmAskPrevious'); socket.off('rtmFinalRaise')
      socket.off('rtmMatchOrDecline'); socket.off('franchiseUpdated'); socket.off('auctionCompleted')
      socket.off('modeChanged', onModeChanged); socket.off('auctionState', onAuctionState)
      socket.off('draftPicked', onDraftPicked)
      socket.off('participantsUpdated', onParticipantsUpdated)
      socket.off('error', onSocketError)
    }
  }, [socket, fetchAll, identity?.is_host, identity?.token, view])

  const selectRetention = async (playerId: string, type: 'retention' | 'rtm') => {
    if (!selectedFranchise) return alert('Your registered team is not available yet.')
    const actual = prompt('Actual salary (₹ Cr, leave blank for slab):')
    try {
      const response = await fetch(`${API}/retention/select`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${identity?.token}` },
        body: JSON.stringify({ franchiseId: selectedFranchise, playerId, type, actualSalaryCr: actual ? parseFloat(actual) : undefined }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Retention selection failed.')
      setMySelections(prev => ({ ...prev, [playerId]: type }))
      await fetchAll()
    } catch (error) {
      setAuctionNotice(error instanceof Error ? error.message : 'Retention selection failed.')
    }
  }

  const setMode = (mode: 'draft' | 'auction') => {
    if (!identity?.is_host || auction?.status === 'completed') return
    if (auction?.mode !== mode) socket?.emit('setMode', { mode })
    if (mode === 'auction') {
      setAuctionPlayerId(players.find(p => p.status === 'unsold')?.id ?? null)
    }
    setView(mode === 'draft' ? 'draft' : 'auction')
  }

  const joinRoom = async (name: string, franchiseId: string, claimHost: boolean, roomCode: string) => {
    setJoining(true)
    setJoinError('')
    try {
      const response = await fetch(`${API}/participants/join`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          franchiseId,
          shortCode: franchises.find(team => team.id === franchiseId)?.short_code,
          claimHost,
          roomCode,
          clientId: getClientId(),
        }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Could not join the room.')
      localStorage.setItem('auctionParticipantToken', result.token)
      setIdentity(result)
      setSelectedFranchise(result.franchise_id)
      setAuctionOutcome(null)
      setHostAvailable(false)
      setInviteCode('')
      const joinedRoomCode = result.room_code || roomCode
      if (joinedRoomCode) navigateTo(`/room/${encodeURIComponent(joinedRoomCode)}`, true)
      setView('mode')
      await fetchAll()
    } catch (error) {
      setJoinError(error instanceof Error ? error.message : 'Could not join the room.')
    } finally {
      setJoining(false)
    }
  }

  const hostControl = (action: 'start' | 'stop' | 'setTimer' | 'pause' | 'resume' | 'conclude', seconds?: number) => {
    if (!identity?.is_host || !socket?.connected || auction?.status === 'completed') return
    socket.emit('hostAuctionControl', { action, seconds })
    if (action === 'start') setView('auction')
  }

  const inviteLink = identity?.room_code
    ? `${inviteOrigin}/join/${encodeURIComponent(identity.room_code)}`
    : ''
  const copyInvite = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink)
      setInviteStatus('Invite link copied.')
    } catch {
      setInviteStatus('Could not copy. Select and copy the invite link.')
    }
  }

  const createAnotherRoom = () => {
    setInviteCode('')
    setAuctionOutcome(null)
    navigateTo('/')
    setView('dashboard')
  }

  const rejoinRoom = async (roomId: string) => {
    const token = identity?.token ?? localStorage.getItem('auctionParticipantToken')
    if (!token) throw new Error('Your participant session expired. Join the room with its invite link.')
    const response = await fetch(`${API}/participants/active-rooms/${encodeURIComponent(roomId)}/rejoin`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
    const result = await response.json()
    if (!response.ok) throw new Error(result.error || 'Could not rejoin the active room.')
    localStorage.setItem('auctionParticipantToken', result.token)
    setIdentity(result)
    setSelectedFranchise(result.franchise_id)
    setInviteCode('')
    setAuctionOutcome(null)
    if (result.room_code) navigateTo(`/room/${encodeURIComponent(result.room_code)}`)
    setView(result.mode === 'draft' ? 'draft' : 'auction')
  }

  const activePlayer = auction?.current_player
    ?? players.find(p => p.id === auction?.current_player_id)
    ?? players.find(p => p.id === auctionPlayerId && p.status === 'unsold')
    ?? players.find(p => p.status === 'unsold')
    ?? null
  const gameModeSelected = view === 'draft' || view === 'auction'

  if (sessionLoading) {
    return <div className="min-h-screen flex items-center justify-center bg-[#070b14] text-slate-300">Loading auction room…</div>
  }
  if (view === 'dashboard') {
    return (
      <RoomDashboard
        token={identity?.token ?? null}
        inviteCode={inviteCode}
        onCreateRoom={() => { setInviteCode(''); setLobbyMode('create'); setJoinError(''); navigateTo('/create'); setView('lobby') }}
        onJoinInvite={() => {
          if (inviteCode && identity?.room_code?.toUpperCase() === inviteCode.toUpperCase()) {
            navigateTo(`/room/${encodeURIComponent(inviteCode)}`)
            setInviteCode('')
            setView(auction?.mode === 'draft' ? 'draft' : 'auction')
            return
          }
          setLobbyMode('join')
          setJoinError('')
          if (inviteCode) navigateTo(`/join/${encodeURIComponent(inviteCode)}`)
          else navigateTo('/join')
          setView('lobby')
        }}
        onRejoin={rejoinRoom}
      />
    )
  }
  if (!identity || view === 'lobby') {
    return (
      <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#172554_0%,_#0b1020_48%,_#070b14_100%)] text-white">
        <ParticipantLobby
          franchises={franchises}
          franchiseLoadError={franchiseLoadError}
          hostAvailable={hostAvailable}
          roomRequired={roomRequired}
          inviteCode={inviteCode}
          joining={joining}
          error={joinError}
          initialMode={lobbyMode}
          onBack={() => {
            navigateTo('/', true)
            setView('dashboard')
          }}
          onJoin={joinRoom}
        />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_#172554_0%,_#0b1020_48%,_#070b14_100%)] text-white">
      <header className="sticky top-0 z-20 border-b border-white/10 px-4 sm:px-6 py-4 flex items-center justify-between bg-[#0b1020]/90 backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-gradient-to-br from-amber-400 to-orange-600 rounded-xl flex items-center justify-center text-white font-black text-xl shadow-lg shadow-orange-950/40">IPL</div>
          <div>
            <h1 className="text-lg font-bold tracking-tight">MEGA AUCTION 2027</h1>
            <p className="text-xs text-[#94a3b8]">
              {identity.short_code} ({identity.display_name}){identity.is_host ? ' · HOST' : ''} • Draft + Live Auction
            </p>
            {auction?.host && (
              <p className="mt-1 text-xs font-medium text-amber-200">
                Host: {auction.host.short_code} ({auction.host.display_name})
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-2">
          {view === 'mode' && (
            <>
              <button onClick={() => setView('retention')} className="px-4 py-2 rounded-lg text-sm font-medium transition bg-[#1f2937] text-white border border-amber-500/50">Retention / RTM</button>
              <button onClick={() => setView('mode')} className="px-4 py-2 rounded-lg text-sm font-medium transition bg-amber-600 text-white">Choose Mode</button>
            </>
          )}
          {view !== 'mode' && (
            <button onClick={() => setView('mode')} className="px-4 py-2 rounded-lg text-sm font-medium transition bg-[#1f2937] text-white hover:bg-[#334155] border border-[#334155]">Back to Mode</button>
          )}
          <button onClick={() => setHistoryOpen(true)} className="px-4 py-2 rounded-lg text-sm font-medium transition bg-[#1f2937] text-white hover:bg-[#334155] border border-[#334155]">History</button>
          <button onClick={createAnotherRoom} className="px-4 py-2 rounded-lg text-sm font-medium transition bg-amber-500/10 text-amber-200 hover:bg-amber-500/20 border border-amber-400/30">Dashboard</button>
        </div>
      </header>

      <div className="px-6 pb-12 lg:pr-[390px]">
        {identity.is_host && gameModeSelected && (
          <div className="mx-auto mt-6 flex max-w-7xl flex-wrap items-center gap-2 rounded-2xl border border-amber-400/20 bg-amber-400/5 p-4">
            <span className="mr-auto text-xs font-bold uppercase tracking-wider text-amber-300">Host settings</span>
            {inviteLink && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="sr-only" htmlFor="auction-invite-link">Auction invite link</label>
                <input id="auction-invite-link" readOnly value={inviteLink} className="max-w-[20rem] rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-xs text-slate-300" />
                <button onClick={copyInvite} disabled={!networkAddressResolved} className="rounded-lg border border-amber-300/30 px-3 py-2 text-xs font-bold text-amber-200 disabled:cursor-wait disabled:opacity-50">Copy invite</button>
                {inviteStatus && <span role="status" className="text-xs text-slate-300">{inviteStatus}</span>}
                {['localhost', '127.0.0.1'].includes(window.location.hostname) && (
                  <span className="basis-full text-xs text-slate-400">
                    {!networkAddressResolved
                      ? 'Preparing a link for devices on your local network…'
                      : networkAddressAvailable
                        ? 'Invite works for devices on the same local network.'
                        : 'No local network address found; this localhost link only works on this computer.'}
                  </span>
                )}
              </div>
            )}
            {auction?.status !== 'completed' && (
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-300">
                Bid timer
                <select
                  value={auction?.bid_timer_seconds ?? 15}
                  onChange={event => hostControl('setTimer', Number(event.target.value))}
                  disabled={!socket?.connected}
                  className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white disabled:opacity-40"
                >
                  {[5, 10, 15].map(seconds => <option key={seconds} value={seconds}>{seconds}s</option>)}
                </select>
              </label>
            )}
            {view === 'auction' && (
              <>
                {auction?.status === 'completed' ? (
                  <p className="basis-full rounded-lg border border-rose-400/20 bg-rose-400/5 p-3 text-sm text-rose-200">
                    Auction concluded. This room cannot be restarted. Create a new room from the dashboard to play again.
                  </p>
                ) : (
                  <>
                    <button
                      onClick={() => hostControl(auction?.auto_advance ? 'stop' : 'start')}
                      disabled={!socket?.connected || (!auction?.auto_advance && (auction?.status === 'paused' || auction?.status === 'rtm'))}
                      className={`rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-40 ${auction?.auto_advance ? 'bg-rose-700' : 'bg-emerald-600'}`}
                    >
                      {auction?.auto_advance ? 'Stop auction' : 'Start auction'}
                    </button>
                    {auction?.auto_advance && (
                      <span className="basis-full text-xs text-slate-400">Players advance automatically. Stop ends the queue after the current player finishes.</span>
                    )}
                    <button onClick={() => hostControl('pause')} disabled={!socket?.connected || auction?.status === 'paused'} className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-slate-950 disabled:opacity-40">Pause</button>
                    <button onClick={() => hostControl('resume')} disabled={!socket?.connected || auction?.status !== 'paused'} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Resume</button>
                    <button onClick={() => hostControl('conclude')} disabled={!socket?.connected} className="rounded-lg bg-rose-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">Conclude auction</button>
                  </>
                )}
              </>
            )}
          </div>
        )}
        {view === 'mode' && (
          <div className="max-w-2xl mx-auto">
            <ModeSelector
              onSetMode={setMode}
              currentMode={auction?.mode}
              canSetMode={Boolean(identity.is_host && auction?.status === 'idle' && !auction?.current_player_id)}
              auctionCompleted={auction?.status === 'completed'}
            />
          </div>
        )}
        {view === 'retention' && (
          <div className="max-w-6xl mx-auto">
            <RetentionSelection
              franchises={franchises}
              players={players}
              selectedFranchise={selectedFranchise}
              mySelections={mySelections}
              onSelect={selectRetention}
            />
          </div>
        )}
        {view === 'draft' && (
          <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8">
                <DraftBoard
                  players={players}
                  franchises={franchises}
                  socketConnected={Boolean(socket?.connected)}
                  statusMessage={draftStatus}
                  statusType={draftStatusType}
                  onStartAuction={() => setMode('auction')}
                  isHost={Boolean(identity.is_host)}
                  onPick={(pid: string) => {
                    if (!socket?.connected) {
                      setDraftStatus('Connection lost. Reconnect before confirming your pick.')
                      setDraftStatusType('error')
                      return
                    }
                    if (!selectedFranchise) {
                      setDraftStatus('Choose a team before confirming your pick.')
                      setDraftStatusType('error')
                      return
                    }
                    const player = players.find(p => p.id === pid)
                    setDraftStatus(`Submitting ${player?.name ?? 'your player'}...`)
                    setDraftStatusType('info')
                    socket?.emit('draftPick', { playerId: pid })
                  }}
                  myFranchise={selectedFranchise}
                />
              </div>
              <div className="lg:col-span-4">
                <TeamPurseBoard franchises={franchises} selectedFranchise={selectedFranchise} />
                <PlayerPool players={players} auction={auction} />
              </div>
            </div>
          </div>
        )}
        {view === 'auction' && (
          <div className="max-w-7xl mx-auto">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8">
                <AuctionBoard
                  auction={auction}
                  player={activePlayer}
                  outcomeNotice={auctionOutcome}
                  franchises={franchises}
                  onBid={(amt: number) => {
                    if (!socket?.connected) {
                      setAuctionNotice('Connection lost. Reconnect before placing a bid.')
                      return
                    }
                    if (!selectedFranchise) {
                      setAuctionNotice('Select your team before placing a bid.')
                      return
                    }
                    if (!auction?.current_player_id) {
                      setAuctionNotice('Start bidding on a player first.')
                      return
                    }
                    socket?.emit('bid', { playerId: auction.current_player_id, amount: amt })
                  }}
                  onStart={() => {
                    const playerId = auction?.current_player_id || activePlayer?.id
                    if (!socket?.connected) {
                      setAuctionNotice('Connection lost. Reconnect before starting the auction.')
                      return
                    }
                    if (!playerId) {
                      setAuctionNotice('Select a player first.')
                      return
                    }
                    socket?.emit('startBidding', { playerId })
                  }}
                  onNotice={auctionNotice}
                  socketConnected={Boolean(socket?.connected)}
                  onRtmDecide={(decision: 'use' | 'skip') => {
                    if (!auction?.current_player_id || !selectedFranchise) return
                    socket?.emit('rtmDecide', { playerId: auction.current_player_id, decision })
                  }}
                  onRtmRaise={(amount: number) => {
                    if (!auction?.current_player_id || !selectedFranchise) return
                    socket?.emit('rtmRaise', { playerId: auction.current_player_id, amount })
                  }}
                  onRtmFinalDecide={(decision: 'match' | 'decline') => {
                    if (!auction?.current_player_id || !selectedFranchise) return
                    socket?.emit('rtmFinalDecide', { playerId: auction.current_player_id, decision })
                  }}
                  myFranchise={selectedFranchise}
                  isHost={Boolean(identity.is_host)}
                />
                <Chat
                  socket={socket}
                  selectedFranchise={selectedFranchise}
                  authToken={identity.token}
                  inlineOnMobile
                />
              </div>
              <div className="lg:col-span-4">
                <TeamPurseBoard franchises={franchises} selectedFranchise={selectedFranchise} />
                <PlayerPool
                  players={players}
                  auction={auction}
                  selectedPlayerId={auction?.current_player_id || activePlayer?.id || auctionPlayerId}
                  onSelect={setAuctionPlayerId}
                />
              </div>
            </div>
          </div>
        )}

        {view !== 'auction' && (
          <Chat
            socket={socket}
            selectedFranchise={selectedFranchise}
            authToken={identity.token}
          />
        )}
        <RoomHistory open={historyOpen} token={identity.token} onClose={() => setHistoryOpen(false)} />
      </div>
    </div>
  )
}
