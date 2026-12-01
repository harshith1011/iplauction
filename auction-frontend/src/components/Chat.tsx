import { useEffect, useState, useCallback, useRef } from 'react'
import { apiUrl } from '../api'

export default function Chat({ socket, selectedFranchise, authToken, inlineOnMobile = false }: {
  socket: any
  selectedFranchise: string | null
  authToken: string
  inlineOnMobile?: boolean
}) {
  const [messages, setMessages] = useState<any[]>([])
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const messagesEnd = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    try {
      const response = await fetch(apiUrl('chat'), {
        headers: { Authorization: `Bearer ${authToken}` },
      })
      if (!response.ok) throw new Error(`Chat history request failed (${response.status})`)
      const data = await response.json()
      setMessages(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chat history')
    }
  }, [authToken])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (!socket) return
    const onMessage = (message: any) => setMessages(prev => [...prev, message].slice(-100))
    const onSocketError = (event: { message?: string }) => setError(event.message || 'Chat message failed')
    socket.on('chatMessage', onMessage)
    socket.on('error', onSocketError)
    return () => {
      socket.off('chatMessage', onMessage)
      socket.off('error', onSocketError)
    }
  }, [socket])

  useEffect(() => {
    messagesEnd.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const send = () => {
    const message = input.trim()
    if (!message) return
    if (!selectedFranchise) {
      setError('Join with a team before chatting.')
      return
    }
    if (!socket?.connected) {
      setError('Chat is reconnecting. Please try again in a moment.')
      return
    }
    socket.emit('chatMessage', { message })
    setInput('')
    setError('')
  }

  return (
    <>
      {!inlineOnMobile && (
        <button
          type="button"
          onClick={() => setIsOpen(open => !open)}
          aria-expanded={isOpen}
          aria-controls="auction-chat-panel"
          className="fixed bottom-4 right-4 z-50 rounded-full border border-amber-300/40 bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 shadow-xl shadow-black/40 lg:hidden"
        >
          {isOpen ? 'Close chat' : `Team chat${messages.length ? ` · ${messages.length}` : ''}`}
        </button>
      )}
      <section
        id="auction-chat-panel"
        className={inlineOnMobile
          ? 'mt-5 flex h-[min(60vh,480px)] min-h-[320px] w-full flex-col overflow-hidden rounded-3xl border border-white/10 bg-slate-900/95 shadow-2xl shadow-black/50 backdrop-blur-xl lg:fixed lg:bottom-4 lg:left-auto lg:right-4 lg:top-24 lg:z-40 lg:mt-0 lg:h-auto lg:min-h-0 lg:w-[360px]'
          : `${isOpen ? 'flex' : 'hidden'} fixed bottom-20 left-3 right-3 z-40 h-[min(70vh,620px)] flex-col overflow-hidden rounded-3xl border border-white/10 bg-slate-900/95 shadow-2xl shadow-black/50 backdrop-blur-xl lg:bottom-4 lg:left-auto lg:right-4 lg:top-24 lg:flex lg:h-auto lg:w-[360px]`}
      >
      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.65)]" />
            <h2 className="font-bold text-sm">Room chat</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500">Live with every team in this room</p>
        </div>
        <button
          type="button"
          onClick={() => setIsOpen(false)}
          aria-label="Close chat"
          className="rounded-lg px-2 py-1 text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
        >
          ×
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-4 text-sm">
        {messages.map((m, index) => (
          <div key={m.id ?? `${m.created_at}-${index}`} className="flex gap-3 rounded-xl border border-white/5 bg-slate-950/50 px-3 py-2.5">
            <span className="shrink-0 rounded-md bg-amber-400/10 px-2 py-1 text-[10px] h-fit font-black tracking-wide text-amber-300">
              {m.franchise ? `${m.franchise} (${m.sender_name})` : m.sender_name}
            </span>
            <span className="min-w-0 break-words text-sm text-slate-300">{m.message}</span>
          </div>
        ))}
        {messages.length === 0 && <p className="py-12 text-center text-sm text-slate-600">No messages yet. Start the conversation between teams.</p>}
        <div ref={messagesEnd} />
      </div>
      <div className="shrink-0 border-t border-white/10 p-4">
        {error && <p role="alert" className="text-xs text-rose-300 mb-2">{error}</p>}
        <div className="flex gap-2">
          <input
            value={input}
            maxLength={500}
            onChange={e => setInput(e.target.value)}
            placeholder="Message the other teams..."
            onKeyDown={e => e.key === 'Enter' && send()}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950 px-4 py-3 text-sm text-white placeholder:text-slate-600 outline-none focus:border-amber-400"
          />
          <button onClick={send} disabled={!input.trim()} className="rounded-xl bg-amber-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:opacity-40">Send</button>
        </div>
      </div>
      </section>
    </>
  )
}
