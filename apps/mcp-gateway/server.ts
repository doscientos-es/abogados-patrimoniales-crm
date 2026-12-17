import { createGateway } from './gateway.mjs'

createGateway({
  upstream: process.env.LEX_GATEWAY_UPSTREAM ?? '',
  host: 'mcp.lex.eus',
  secret: process.env.LEX_OAUTH_GATEWAY_SECRET ?? '',
}).listen(Number(process.env.PORT ?? 3000), '0.0.0.0')
