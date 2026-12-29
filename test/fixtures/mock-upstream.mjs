// Manual/automation fixture: a tiny OpenAI-compatible upstream for trying API Share without real keys.
import http from 'node:http'

const port = Number(process.argv[2] || 48765)
const host = process.argv[3] || '127.0.0.1'
const expectedKey = process.env.MOCK_UPSTREAM_KEY || 'sk-mock-upstream'

const server = http.createServer(async (req, res) => {
  if (req.headers.authorization !== `Bearer ${expectedKey}`) {
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'invalid upstream key', type: 'authentication_error' } }))
    return
  }
  const url = new URL(req.url || '/', 'http://localhost')
  if (req.method === 'GET' && url.pathname === '/v1/models') {
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      object: 'list',
      data: [
        { id: 'mock-chat', object: 'model', created: 0, owned_by: 'mock' },
        { id: 'mock-vision', object: 'model', created: 0, owned_by: 'mock' },
      ],
    }))
    return
  }
  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    let body = {}
    try { body = JSON.parse(raw) } catch { /* handled below */ }
    if (!body || typeof body.model !== 'string') {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: { message: 'missing model' } }))
      return
    }
    const text = `mock upstream received model=${body.model}`
    if (body.stream === true) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', 'connection': 'keep-alive' })
      const frames = [
        { id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: { role: 'assistant', content: text.slice(0, 18) }, finish_reason: null }] },
        { id: 'chatcmpl-mock', object: 'chat.completion.chunk', created: 0, model: body.model, choices: [{ index: 0, delta: { content: text.slice(18) }, finish_reason: 'stop' }] },
      ]
      for (const frame of frames) {
        res.write(`data: ${JSON.stringify(frame)}\n\n`)
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      res.end('data: [DONE]\n\n')
      return
    }
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({
      id: 'chatcmpl-mock',
      object: 'chat.completion',
      created: 0,
      model: body.model,
      choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 5, completion_tokens: 6, total_tokens: 11 },
    }))
    return
  }
  res.writeHead(404, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ error: { message: 'not found' } }))
})

server.listen(port, host, () => {
  console.log(`mock upstream listening on http://${host}:${port}/v1 (key ${expectedKey})`)
})
