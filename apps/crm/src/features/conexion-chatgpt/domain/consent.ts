const chatGptCallback = 'https://chatgpt.com/connector_platform_oauth_redirect'

export function lexMcpOrigin(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && url.origin === value ? url.origin : null
  } catch {
    return null
  }
}

export function validConsentHandle(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9._~-]{16,200}$/.test(value)
}

export function chatGptRedirect(value: unknown): string | null {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    return url.origin + url.pathname === chatGptCallback &&
      !url.username &&
      !url.password &&
      !url.hash
      ? url.href
      : null
  } catch {
    return null
  }
}
