export const BACKEND_URL = (import.meta.env['VITE_BACKEND_URL'] || '').replace(/\/+$/, '')

export const API_URL = `${BACKEND_URL}/api`

export function apiUrl(path: string) {
  return `${API_URL}/${path.replace(/^\/+/, '')}`
}
