// A replay of the live site for load measurements (`app.load.mjs`): every host the app talks to is answered by one local
// HTTP/2 server. The app's own files come from a build (`dist`), compressed as Cloudflare sends them; everything else
// (`/v1/...` and other hosts) from a recording in `test-results/replay`, which a first run fills from the real
// services. In front of it a local proxy, the only one the browser knows, adds a round trip; the bodies go out through one
// bandwidth shared by every connection, a host's more urgent answers first (the request's `priority`, as Cloudflare
// orders them), the hosts taking turns. So the workers' and the service worker's requests are slowed as the page's are
// (CDP's throttling only slows the page's).
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http2 from 'node:http2'
import net from 'node:net'
import path from 'node:path'
import zlib from 'node:zlib'
import { root } from './harness.mjs'

export const APP_HOST = 'shamayim.nehoraihadad.com'
const STORE = path.join(root, 'test-results/replay')
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json', '.bin': 'application/octet-stream' }

/** A certificate for this run only (the browser is told its key's hash, nothing else is trusted). */
function certificate() {
  fs.mkdirSync(STORE, { recursive: true })
  const key = path.join(STORE, 'key.pem'), cert = path.join(STORE, 'cert.pem')
  if (!fs.existsSync(cert)) {
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '30',
      '-subj', '/CN=replay.test', '-addext', `subjectAltName=DNS:${APP_HOST}`], { stdio: 'ignore' })
  }
  const spki = new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({ type: 'spki', format: 'der' })
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert), hash: crypto.createHash('sha256').update(spki).digest('base64') }
}

/** The build's own `_headers`: the cache rule of a path (Cloudflare's `*` at the end of a rule's path only). */
function cacheRules(dist) {
  const file = path.join(dist, '_headers'), rules = []
  if (fs.existsSync(file)) for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const value = /^\s+Cache-Control:\s*(.+)$/i.exec(line)?.[1]
    if (value) rules.at(-1).value = value
    else if (line.startsWith('/')) rules.push({ path: line.trim() })
  }
  return (pathname) => rules.find((r) => r.value && (r.path.endsWith('*') ? pathname.startsWith(r.path.slice(0, -1)) : r.path === pathname))?.value
    ?? 'public, max-age=0, must-revalidate'
}

/** Static files of a build, compressed once. */
function files(dist) {
  const cache = new Map(), cacheOf = cacheRules(dist)
  return (pathname) => {
    if (cache.has(pathname)) return cache.get(pathname)
    let file = path.join(dist, pathname === '/' ? 'index.html' : pathname)
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html')
    const type = TYPES[path.extname(file)] ?? 'application/octet-stream'
    let body = fs.readFileSync(file)
    const zip = /text|json|svg|javascript/.test(type) && body.length > 200
    if (zip) body = zlib.zstdCompressSync(body, { params: { [zlib.constants.ZSTD_c_compressionLevel]: 3 } })
    const entry = { status: 200, body, headers: { 'content-type': type, ...(zip ? { 'content-encoding': 'zstd' } : {}),
      etag: `"${crypto.createHash('md5').update(body).digest('hex')}"`,
      'cache-control': cacheOf(pathname) } }
    cache.set(pathname, entry)
    return entry
  }
}

/** Sends bodies at `kbps` in all (0: at once): the hosts in turn, within a host the most urgent answer first, in order. */
function scheduler(kbps) {
  if (!kbps) return (host, _, res, body) => res.end(body)
  const PIECE = 4096
  const hosts = new Map()
  let turn = 0, freeAt = 0, timer
  const pump = () => {
    timer = undefined
    while (hosts.size) {
      const now = performance.now()
      if (freeAt > now + 2) { timer = setTimeout(pump, freeAt - now); return }
      const names = [...hosts.keys()], name = names[turn++ % names.length], queue = hosts.get(name)
      // RFC 9218: the most urgent; among those, whole answers in the order asked, the incremental ones sharing.
      const urgency = Math.min(...queue.map((job) => job.urgency))
      const level = queue.filter((job) => job.urgency === urgency)
      const sharing = level.filter((job) => job.incremental)
      const whole = level.find((job) => !job.incremental)
      const lanes = whole ? [whole, ...sharing] : sharing
      const next = lanes[turn % lanes.length]
      const part = next.body.subarray(next.at, next.at + PIECE)
      next.at += PIECE
      if (next.at >= next.body.length || next.res.destroyed) {
        next.res.end(part)
        queue.splice(queue.indexOf(next), 1)
        if (!queue.length) hosts.delete(name)
      } else next.res.write(part)
      freeAt = Math.max(freeAt, now) + (part.length * 8) / kbps
    }
  }
  return (host, priority, res, body) => {
    if (!hosts.has(host)) hosts.set(host, [])
    hosts.get(host).push({ ...priority, res, body, at: 0 })
    if (!timer) pump()
  }
}

/** Service time of a recorded answer (ms), before the network's own. */
const THINK_MS = 60

export async function startReplay(dist, { rttMs = 150, kbps = 1638, record = false } = {}) {
  const { key, cert, hash } = certificate()
  const file = files(dist)
  const log = []
  const missing = new Set()
  const answer = async (url, range) => {
    const id = crypto.createHash('sha1').update(`${url}|${range ?? ''}`).digest('hex')
    const meta = path.join(STORE, `${id}.json`), bin = path.join(STORE, `${id}.bin`)
    if (!fs.existsSync(meta)) {
      if (!record) { missing.add(url); return { status: 504, headers: {}, body: Buffer.alloc(0) } }
      // curl follows the session's proxy and its CA.
      const head = path.join(STORE, `${id}.head`)
      let status = 504
      try {
        status = Number(execFileSync('curl', ['-s', '--max-time', '40', '-H', `Origin: https://${APP_HOST}`, ...(range ? ['-H', `Range: ${range}`] : []),
          '-D', head, '-o', bin, '-w', '%{http_code}', url]).toString()) || 504
      } catch { fs.writeFileSync(bin, '') }
      const headers = {}
      if (fs.existsSync(head)) {
        for (const line of fs.readFileSync(head, 'utf8').split(/\r?\n/)) {
          const at = line.indexOf(':')
          const name = line.slice(0, at).toLowerCase()
          if (/^(content-type|content-range|cache-control|x-fetched-at|x-[\w-]+|access-control-expose-headers)$/.test(name)) headers[name] = line.slice(at + 1).trim()
        }
        fs.rmSync(head)
      }
      if (!fs.existsSync(bin)) fs.writeFileSync(bin, '')
      fs.writeFileSync(meta, JSON.stringify({ url, range, status, headers }))
    }
    const { status, headers } = JSON.parse(fs.readFileSync(meta))
    let body = fs.readFileSync(bin)
    if (/json|text/.test(headers['content-type'] ?? '') && body.length > 200 && !range) {
      body = zlib.zstdCompressSync(body)
      headers['content-encoding'] = 'zstd'
    }
    await new Promise((resolve) => setTimeout(resolve, THINK_MS))
    return { status, headers, body }
  }
  const send = scheduler(kbps)
  const server = http2.createSecureServer({ key, cert, allowHTTP1: true }, async (req, res) => {
    const host = req.headers[':authority'] ?? req.headers.host
    const url = new URL(req.url, `https://${host}`)
    try {
      const own = host === APP_HOST && !url.pathname.startsWith('/v1/')
      let { status, headers, body } = own ? file(url.pathname) : await answer(url.href, req.headers.range)
      if (own && req.headers['if-none-match'] === headers.etag) { status = 304; body = Buffer.alloc(0) }
      log.push({ url: url.href, bytes: body.length, t: Date.now(), status })
      res.writeHead(status, { ...headers, 'content-length': body.length, 'access-control-allow-origin': '*', 'timing-allow-origin': '*' })
      if (req.method === 'HEAD' || !body.length) return void res.end()
      const priority = req.headers.priority ?? ''
      log.at(-1).priority = priority
      send(host, { urgency: Number(/u=(\d)/.exec(priority)?.[1] ?? 3), incremental: /\bi\b/.test(priority) }, res, body)
    } catch (error) {
      if (!res.headersSent) res.writeHead(500)
      res.end()
      if (record) console.error(url.href, String(error))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const inner = server.address().port

  // The link: half a round trip each way.
  const sockets = new Set()
  const link = net.createServer((client) => {
    const upstream = net.connect(inner, '127.0.0.1')
    for (const s of [client, upstream]) { sockets.add(s); s.setNoDelay(true); s.on('error', () => {}); s.on('close', () => { sockets.delete(s); client.destroy(); upstream.destroy() }) }
    // The browser takes the link for its proxy: every CONNECT, whatever its host, is this server (a round trip, as a
    // direct connection's TCP handshake would be).
    let tunnel = false
    client.on('data', (chunk) => {
      if (tunnel) return void setTimeout(() => upstream.write(chunk), rttMs / 2)
      tunnel = true
      setTimeout(() => client.write('HTTP/1.1 200 OK\r\n\r\n'), rttMs)
    })
    upstream.on('data', (chunk) => setTimeout(() => client.write(chunk), rttMs / 2))
  })
  await new Promise((resolve) => link.listen(0, '127.0.0.1', resolve))
  return {
    port: link.address().port, hash, log, missing,
proxy: { server: `http://127.0.0.1:${link.address().port}` }, args: [`--ignore-certificate-errors-spki-list=${hash}`],
    close: () => { for (const s of sockets) s.destroy(); link.close(); server.close() },
  }
}
