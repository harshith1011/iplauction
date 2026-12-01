import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { io, Socket } from 'socket.io-client'

const BACKEND_URL = import.meta.env['VITE_BACKEND_URL'] || window.location.origin

export const SocketContext = createContext<{ socket: Socket | null }>({ socket: null })

export function SocketProvider({ children }: { children: ReactNode }) {
  const [socket, setSocket] = useState<Socket | null>(null)

  useEffect(() => {
    const s = io(BACKEND_URL, { transports: ['polling', 'websocket'] })
    s.on('connect', () => {
      setSocket(s)
    })
    s.on('disconnect', () => setSocket(null))
    return () => { s.disconnect(); setSocket(null) }
  }, [])

  return <SocketContext.Provider value={{ socket }}>{children}</SocketContext.Provider>
}

export function useSocket() {
  const ctx = useContext(SocketContext)
  if (!ctx) throw new Error('useSocket must be used within SocketProvider')
  return ctx.socket
}
