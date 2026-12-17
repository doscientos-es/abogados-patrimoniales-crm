import { describe, expect, it } from 'vitest'

import { chatGptRedirect, lexMcpOrigin, validConsentHandle } from './consent'

describe('Conexión privada a ChatGPT', () => {
  it('acepta solo el retorno exacto de ChatGPT', () => {
    const callback = 'https://chatgpt.com/connector_platform_oauth_redirect?code=fake&state=fake'
    expect(chatGptRedirect(callback)).toBe(callback)
    expect(chatGptRedirect(callback.replace('chatgpt.com', 'chatgpt.com.example'))).toBeNull()
    expect(chatGptRedirect(callback.replace('https:', 'http:'))).toBeNull()
    expect(chatGptRedirect(callback.replace('/connector_', '/callback/connector_'))).toBeNull()
    expect(chatGptRedirect(callback + '#fragment')).toBeNull()
    expect(chatGptRedirect(callback.replace('https://', 'https://user@'))).toBeNull()
  })

  it('el origen configurado no contiene credenciales, directivas ni rutas', () => {
    expect(lexMcpOrigin('https://mcp.lex.example')).toBe('https://mcp.lex.example')
    for (const candidate of [
      'http://mcp.lex.example',
      'https://user@mcp.lex.example',
      'https://mcp.lex.example/consent',
      'https://mcp.lex.example?query=1',
      'https://mcp.lex.example; connect-src *',
    ])
      expect(lexMcpOrigin(candidate)).toBeNull()
    expect(validConsentHandle('a'.repeat(16))).toBe(true)
    expect(validConsentHandle('https://another.example/')).toBe(false)
  })
})
