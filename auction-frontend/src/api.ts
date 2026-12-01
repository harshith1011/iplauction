const configuredBackendUrl = (import.meta.env['VITE_BACKEND_URL'] || '').trim()
const markdownUrl = configuredBackendUrl.match(/^\[[^\]]+\]\((https?:\/\/[^)]+)\)$/)?.[1]
const firstPlainUrl = configuredBackendUrl.match(/https?:\/\/[^)\]]+/)?.[0]
const backendUrl = markdownUrl || firstPlainUrl || configuredBackendUrl

if (backendUrl !== configuredBackendUrl) {
  console.warn('VITE_BACKEND_URL contains Markdown formatting; use the plain backend origin in the deployment settings.')
}

export const BACKEND_URL = backendUrl.replace(/\/+$/, '')

export const API_URL = `${BACKEND_URL}/api`

export function apiUrl(path: string) {
  return `${API_URL}/${path.replace(/^\/+/, '')}`
}
