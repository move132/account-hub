interface Envelope<T = Record<string, unknown>> {
  code: number
  success: boolean
  data: T
  msg: string
  ts: number
}

export class ApiError extends Error {
  readonly status: number
  errorCode?: string
  requestId?: string
  details?: unknown

  constructor(response: Envelope<unknown>, status = response.code) {
    super(response.msg)
    this.status = status
    const data = response.data && typeof response.data === "object" ? response.data as Record<string, unknown> : {}
    this.errorCode = typeof data.error_code === "string" ? data.error_code : undefined
    this.requestId = typeof data.request_id === "string" ? data.request_id : undefined
    this.details = data.details
  }
}

const SESSION_EXPIRED_ERROR_CODES = new Set(["AUTH_REQUIRED", "SESSION_INVALID"])

type SessionExpiredListener = (error: ApiError) => void
const sessionExpiredListeners = new Set<SessionExpiredListener>()

export function isSessionExpiredError(error: unknown): error is ApiError {
  return (
    error instanceof ApiError &&
    error.status === 401 &&
    typeof error.errorCode === "string" &&
    SESSION_EXPIRED_ERROR_CODES.has(error.errorCode)
  )
}

export function subscribeSessionExpired(listener: SessionExpiredListener) {
  sessionExpiredListeners.add(listener)
  return () => {
    sessionExpiredListeners.delete(listener)
  }
}

function notifySessionExpired(error: ApiError) {
  if (!isSessionExpiredError(error)) return
  for (const listener of sessionExpiredListeners) {
    listener(error)
  }
}

function csrfToken() {
  if (typeof document === "undefined") return ""
  return document.cookie
    .split("; ")
    .find((entry) => entry.startsWith("account_csrf="))
    ?.split("=")
    .slice(1)
    .join("=") ?? ""
}

function formatUuid(bytes: Uint8Array) {
  const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("")
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createRequestId() {
  const cryptoApi = globalThis.crypto
  if (typeof cryptoApi?.randomUUID === "function") {
    return cryptoApi.randomUUID()
  }

  const bytes = new Uint8Array(16)
  if (typeof cryptoApi?.getRandomValues === "function") {
    cryptoApi.getRandomValues(bytes)
  }
  else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  return formatUuid(bytes)
}

function request(path: string, init: RequestInit): Promise<Response> {
  const headers = new Headers(init.headers)
  const method = (init.method ?? "GET").toUpperCase()
  if (!(init.body instanceof FormData) && init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }
  if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
    headers.set("X-CSRF-Token", csrfToken())
  }
  return fetch(path, { ...init, headers, credentials: "include" })
}

export async function api<T = Record<string, unknown>>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await request(path, init)
  const text = await response.text()
  let envelope: Envelope<T> | null = null
  try {
    envelope = JSON.parse(text) as Envelope<T>
  } catch {
    envelope = null
  }
  if (!envelope || typeof envelope.success !== "boolean") {
    // Proxies can return HTML, plain text or an empty body. Pollers still
    // need the status, and the response body should not reach the UI.
    throw new ApiError({
      code: response.status,
      success: false,
      data: null,
      msg: `服务器响应异常（HTTP ${response.status}）`,
      ts: Date.now(),
    })
  }
  if (!response.ok || !envelope.success) {
    const error = new ApiError(envelope, response.status)
    notifySessionExpired(error)
    throw error
  }
  return envelope.data
}

export function saveBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

export async function downloadApiFile(path: string, init: RequestInit = {}, fallbackFilename = "download.bin") {
  const response = await request(path, init)
  if (!response.ok) {
    try {
      const envelope = (await response.json()) as Envelope
      const error = new ApiError(envelope, response.status)
      notifySessionExpired(error)
      throw error
    } catch (error) {
      if (error instanceof ApiError) throw error
      throw new Error(`下载失败（HTTP ${response.status}）`)
    }
  }
  const disposition = response.headers.get("Content-Disposition") ?? ""
  const encoded = disposition.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  const plain = disposition.match(/filename="?([^";]+)"?/i)?.[1]
  let filename = fallbackFilename
  try {
    filename = encoded ? decodeURIComponent(encoded) : plain || fallbackFilename
  } catch {
    filename = plain || fallbackFilename
  }
  filename = filename.split(/[\\/]/).pop()?.replace(/[\u0000-\u001f]/g, "") || fallbackFilename
  return { blob: await response.blob(), filename }
}

export function jsonBody(value: unknown): Pick<RequestInit, "body"> {
  return { body: JSON.stringify(value) }
}

export function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    return error.requestId ? `${error.message} · ${error.requestId}` : error.message
  }
  return error instanceof Error ? error.message : "操作失败"
}
