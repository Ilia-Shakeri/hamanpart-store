import { createServer as createHttpServer } from 'node:http'
import { readFileSync, statSync, realpathSync } from 'node:fs'
import { resolve, relative, sep, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
import { createStore, AppError, sha256 } from './store.mjs'
import * as valid from './validation.mjs'
import { createSession, hashPassword, verifyPassword, sessionUser, revokeSessions, sessionCookie, publicUser } from './auth.mjs'
import { createHostBoundary } from './hosts.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)),'..')
const MAX_BODY = 64 * 1024
const allowedLocalOrigins = ['http://localhost:8443','http://127.0.0.1:8443','http://localhost:5173','http://127.0.0.1:5173']
const MIME = { '.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.pdf':'application/pdf' }

const webOrigin = (value) => {
  let url
  try { url = new URL(value) } catch {}
  if (!url || !['http:','https:'].includes(url.protocol)) throw new Error(`ALLOWED_ORIGINS entry must be a full http(s) origin: ${value}`)
  return url.origin
}
const accepts = (header,type) => String(header || '').split(',').some((item) => {
  const [value,...params] = item.split(';').map((part) => part.trim())
  return type.test(value) && !params.some((param) => /^q=0(?:\.0*)?$/i.test(param))
})
const acceptsGzip = (req) => accepts(req.headers['accept-encoding'],/^gzip$/i)
// One IPv6 subscriber usually holds a whole /64, so limits count the network and not each address in it.
function clientNetwork(address) {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
  if (mapped) return mapped[1]
  if (isIP(address) !== 6) return address
  const [head,tail] = address.split('%')[0].split('::').map((part) => part ? part.split(':') : [])
  const groups = tail ? [...head,...Array(Math.max(0,8-head.length-tail.length)).fill('0'),...tail] : head
  return `${groups.slice(0,4).map((group) => Number.parseInt(group,16).toString(16)).join(':')}::/64`
}

function body(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) throw new AppError(415,'نوع درخواست باید JSON باشد.')
  if (Number(req.headers['content-length']) > MAX_BODY) { req.resume(); throw new AppError(413,'درخواست بزرگ است.') }
  return new Promise((resolveBody,reject) => {
    const chunks = []; let size = 0; let tooLarge = false
    req.on('data',(chunk) => { size += chunk.length; if (size > MAX_BODY) { if (!tooLarge) { tooLarge = true; reject(new AppError(413,'درخواست بزرگ است.')) } } else if (!tooLarge) chunks.push(chunk) })
    req.on('end',() => { if (tooLarge) return; try { resolveBody(valid.object(JSON.parse(Buffer.concat(chunks).toString('utf8')))) } catch (error) { reject(error instanceof AppError ? error : new AppError(400,'متن JSON درست نیست.')) } })
    req.on('error',reject)
    req.on('aborted',() => reject(new AppError(400,'درخواست قطع شد.')))
  })
}

export function createApp({ dbPath, seed, reservationTtlMs = 24*60*60*1000, shutdownGraceMs = 5000, distPath = resolve(root,'dist'), allowedOrigins = (process.env.ALLOWED_ORIGINS || '').split(','), production = process.env.NODE_ENV === 'production', inquiryMode = process.env.INQUIRY_MODE !== 'false', trustProxy = process.env.TRUST_PROXY === 'true', secureCookies = process.env.SECURE_COOKIES === 'true', publicHost = process.env.PUBLIC_HOST, adminHost = process.env.ADMIN_HOST, logger = console } = {}) {
  const hostBoundary = createHostBoundary({ publicHost,adminHost,production,secureCookies })
  const originAllowlist = new Set([...allowedOrigins.map((value) => value.trim()).filter(Boolean).map(webOrigin),...(!production ? allowedLocalOrigins : [])])
  if (production && seed) throw new Error('Production cannot seed a demo catalog.')
  const store = createStore({ dbPath, seed: seed ?? !production, reservationTtlMs })
  if (production && (store.settings().demo !== false || store.db.prepare("SELECT 1 FROM meta WHERE key='demo_content_v1'").get())) {
    store.close()
    throw new Error('Production requires a separate database without demo data.')
  }
  store.db.function('fold',{deterministic:true},valid.fold)
  // A real (non-demo) database stays closed even when NODE_ENV is missing.
  const checkoutOpen = !inquiryMode && !production && store.settings().demo !== false
  const newsletterOpen = inquiryMode || checkoutOpen
  const publicSettings = config => ({
    ...config, checkoutOpen, inquiryMode, newsletterOpen,
    ...(inquiryMode ? { contactPhone: config.contactPhone || '09123273969' } : {})
  })
  const budgets = new Map()
  const visits = new Map()
  const files = new Map()
  const trustedProxy = (req) => trustProxy && ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
  let catalogCache
  const invalidate = () => { catalogCache = undefined }
  let cleanupFailed = false
  const sweepReservations = () => {
    try { if (store.expireReservations()) invalidate(); cleanupFailed = false }
    catch (error) { cleanupFailed = true; invalidate(); throw error }
  }
  const tidyReservations = () => { try { sweepReservations() } catch (error) { logger.error?.('Reservation cleanup failed:',error.message) } }
  // After a failure reads stop trying, so a locked database cannot slow every visitor; the timer retries.
  const sweepForRead = () => { if (!cleanupFailed) tidyReservations() }
  tidyReservations()
  const expiryTimer = setInterval(tidyReservations,Math.min(60000,Math.max(50,Math.floor(reservationTtlMs/2)))).unref()
  const pageOrders = (url,userId = null) => {
    const readPage = (key,fallback,max) => {
      const input = url.searchParams.get(key)
      if (input === null) return fallback
      if (!/^\d+$/.test(input)) throw new AppError(400,'صفحه‌بندی درست نیست.')
      return valid.integer(Number(input),'صفحه‌بندی',key === 'limit' ? 1 : 0,max)
    }
    const limit = readPage('limit',200,200)
    const offset = readPage('offset',0,1000000)
    const clauses = []
    const args = []
    if (userId !== null) { clauses.push('user_id=?'); args.push(userId) }
    const query = valid.searchTerm(url.searchParams.get('query') ?? '')
    if (query) {
      clauses.push("fold(id || ' ' || json_extract(customer,'$.name') || ' ' || json_extract(customer,'$.email') || ' ' || json_extract(customer,'$.phone')) LIKE ? ESCAPE '\\'")
      args.push(`%${query.replace(/[\\%_]/g,'\\$&')}%`)
    }
    const status = valid.text(url.searchParams.get('status') ?? '','وضعیت',0,30)
    if (status && status !== 'all') {
      if (!['pending_payment','paid','processing','shipped','completed','cancelled'].includes(status)) throw new AppError(400,'وضعیت درست نیست.')
      clauses.push('status=?'); args.push(status)
    }
    const where = clauses.length ? ` WHERE ${clauses.join(' AND ')}` : ''
    const total = store.db.prepare(`SELECT COUNT(*) AS count FROM orders${where}`).get(...args).count
    const orders = store.db.prepare(`SELECT * FROM orders${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`).all(...args,limit,offset).map(store.order)
    return {orders,pagination:{total,limit,offset,hasMore:offset+orders.length<total}}
  }
  let prunedAt = 0
  const rateLimit = (key,max,windowMs,table = budgets) => {
    const now = Date.now()
    let entry = table.get(key)
    if (!entry || entry.until <= now) {
      table.delete(key)
      if (table.size >= 10000 && now-prunedAt >= 1000) { prunedAt = now; for (const map of [budgets,visits]) for (const [id,old] of map) if (old.until <= now) map.delete(id) }
      if (table.size >= 20000) {
        // Only the general visit count may be dropped early: a flood of addresses must not clear login counters.
        if (table !== visits) throw new AppError(503,'سرور شلوغ است. کمی بعد تلاش کنید.')
        visits.delete(visits.keys().next().value)
      }
      entry = {count:0,until:now+windowMs}; table.set(key,entry)
    }
    if (++entry.count > max) {
      const error = new AppError(429,'درخواست زیاد است. کمی بعد تلاش کنید.')
      error.headers = {'Retry-After':String(Math.max(1,Math.ceil((entry.until-now)/1000)))}
      throw error
    }
    return entry
  }
  const write = (res,status,bytes,extra) => {
    res.writeHead(status,{ 'Content-Type':'application/json; charset=utf-8','Content-Length':bytes.length,'Cache-Control':'no-store',...extra })
    res.end(bytes)
  }
  const send = (res,status,value,extra = {}) => write(res,status,Buffer.from(JSON.stringify(value)),extra)
  // Compression is opt-in per route. A response that carries a receipt token must keep using send().
  const sendCompressed = (req,res,bytes,extra = {},gzip = () => gzipSync(bytes)) => {
    const compress = bytes.length > 1024 && acceptsGzip(req)
    write(res,200,compress ? gzip() : bytes,{...extra,'Vary':'Accept-Encoding',...(compress ? {'Content-Encoding':'gzip'} : {})})
  }
  const admin = (user) => { if (!user) throw new AppError(401,'ابتدا وارد شوید.','session_required'); if (user.role !== 'admin') throw new AppError(403,'این بخش برای مدیر است.') }
  const clientAddress = (req) => {
    const remote = req.socket.remoteAddress || 'unknown'
    if (!trustedProxy(req)) return clientNetwork(remote)
    // A single trusted loopback proxy appends the real peer address last.
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').at(-1)?.trim()
    return clientNetwork(isIP(forwarded || '') ? forwarded : remote)
  }
  const checkOrigin = (req,isAdminHost) => {
    if (req.headers['sec-fetch-site'] === 'cross-site') throw new AppError(403,'مبدأ درخواست مجاز نیست.')
    const origin = req.headers.origin
    if (!origin) return
    const protocol = secureCookies || (trustedProxy(req) && req.headers['x-forwarded-proto'] === 'https') || req.socket.encrypted ? 'https' : 'http'
    const ownOrigin = new URL(`${protocol}://${req.headers.host}`).origin
    if (origin !== ownOrigin && (isAdminHost || !originAllowlist.has(origin))) throw new AppError(403,'مبدأ درخواست مجاز نیست.')
  }
  const writeProduct = (input,existing) => {
    let id = existing?.id
    const p = valid.product(input)
    const category = store.db.prepare('SELECT id FROM categories WHERE title=?').get(p.category) ?? store.db.prepare('SELECT id FROM categories WHERE fold(title)=? ORDER BY id').get(valid.fold(p.category))
    if (!category) throw new AppError(400,'دسته پیدا نشد.')
    // Databases from before this check may hold codes that differ only in case; those products stay editable.
    if (p.sku !== existing?.sku && store.db.prepare('SELECT 1 FROM products WHERE fold(sku)=? AND id<>?').get(valid.fold(p.sku),id ?? 0)) throw new AppError(409,'کد کالا تکراری است.')
    const priceMode = p.price === null ? 2 : Number(p.priceVisible)
    const values = [p.name,p.sku,p.brand,p.price ?? 1,p.oldPrice,priceMode,category.id,p.label,p.visual,p.color,p.description,p.stock,JSON.stringify(p.vehicles)]
    if (id) store.db.prepare('UPDATE products SET name=?,sku=?,brand=?,price=?,old_price=?,price_mode=?,category_id=?,label=?,visual=?,color=?,description=?,stock=?,vehicles=? WHERE id=?').run(...values,id)
    else id = Number(store.db.prepare('INSERT INTO products(name,sku,brand,price,old_price,price_mode,category_id,label,visual,color,description,stock,vehicles) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(...values).lastInsertRowid)
    invalidate()
    return store.product(store.db.prepare(`${store.productQuery} WHERE p.id=?`).get(id))
  }
  const handler = async (req,res) => {
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('X-Frame-Options','DENY')
    res.setHeader('Referrer-Policy','strict-origin-when-cross-origin')
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=()')
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
    if (secureCookies || (trustedProxy(req) && req.headers['x-forwarded-proto'] === 'https') || req.socket.encrypted) res.setHeader('Strict-Transport-Security','max-age=31536000')
    let route = ''
    try {
      const cookieSecure = secureCookies || Boolean(req.socket.encrypted) || (trustedProxy(req) && req.headers['x-forwarded-proto'] === 'https')
      const context = hostBoundary(req,cookieSecure ? 'https' : 'http')
      const { isAdminHost } = context
      if (isAdminHost || !checkoutOpen) res.setHeader('X-Robots-Tag','noindex, nofollow')
      let url
      try { url = new URL(req.url,'http://localhost') } catch { throw new AppError(400,'نشانی درست نیست.') }
      const path = route = url.pathname
      const method = req.method
      const reading = method === 'GET' || method === 'HEAD'
      let decodedPath
      try { decodedPath = decodeURIComponent(path) } catch { throw new AppError(400,'نشانی درست نیست.') }
      if (!isAdminHost && /^\/(?:admin(?:\/|$)|api\/admin(?:\/|$))/i.test(decodedPath)) throw new AppError(404,'مسیر پیدا نشد.')
      if (path === '/health/live' && reading) return send(res,200,{ live:true })
      if (path === '/health/ready' && reading) {
        let readable = false
        try { store.settings(); for (const table of ['products','orders']) store.db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get(); readable = true } catch (error) { logger.error?.('Database not readable:',error.message) }
        let staticBuilt = false
        try { staticBuilt = statSync(resolve(distPath,'index.html')).isFile() } catch {}
        const ready = readable && (!production || staticBuilt)
        return send(res,ready ? 200 : 503,{ready,staticBuilt})
      }
      if (!path.startsWith('/api/')) return serveStatic(req,res,path)
      const ip = clientAddress(req)
      rateLimit(ip,300,60000,visits)
      if (!reading) checkOrigin(req,isAdminHost)
      const user = sessionUser(store,req,isAdminHost,cookieSecure)
      if (isAdminHost && method === 'POST' && ['/api/orders','/api/subscribe'].includes(path)) throw new AppError(404,'مسیر پیدا نشد.')
      if (method === 'POST' && ((!checkoutOpen && ['/api/quote','/api/orders','/api/auth/register'].includes(path)) || (!newsletterOpen && path === '/api/subscribe'))) {
        if (isAdminHost && path === '/api/auth/register') throw new AppError(404,'مسیر پیدا نشد.')
        throw new AppError(503,'ثبت سفارش و عضویت آنلاین هنوز فعال نیست.','checkout_closed')
      }
      if (path === '/api/context' && method === 'GET') return send(res,200,context)
      if (path === '/api/catalog' && reading) {
        sweepForRead()
        if (!catalogCache) {
          const catalog = store.catalog()
          const products = catalog.products.map(product => inquiryMode && !product.priceVisible
            ? { ...product, price: null, oldPrice: null }
            : product)
          const articles = store.db.prepare('SELECT id,title,summary,body,published_at AS publishedAt FROM articles WHERE published_at IS NOT NULL ORDER BY published_at DESC,id DESC LIMIT 20').all()
          const bytes = Buffer.from(JSON.stringify({ ...catalog, products, articles, settings: publicSettings(catalog.settings) }))
          // Weak, because the plain and the compressed body share it.
          catalogCache = {bytes,etag:`W/"${sha256(bytes)}"`}
        }
        const cache = catalogCache
        const headers = {'ETag':cache.etag,'Cache-Control':'no-cache','Vary':'Accept-Encoding'}
        if (req.headers['if-none-match'] === cache.etag) { res.writeHead(304,headers); return res.end() }
        return sendCompressed(req,res,cache.bytes,headers,() => cache.gzip ??= gzipSync(cache.bytes))
      }
      if (path === '/api/session' && method === 'GET') return send(res,200,{user,isAdminHost})
      if ((path === '/api/auth/register' || path === '/api/auth/login') && method === 'POST') {
        if (isAdminHost && path.endsWith('/register')) throw new AppError(404,'مسیر پیدا نشد.')
        const surface = isAdminHost ? 'admin' : 'shop'
        const spent = [rateLimit(`auth:${surface}:${ip}`,15,15*60000)]
        const input = await body(req)
        const email = valid.email(input.email)
        const password = valid.password(input.password)
        spent.push(rateLimit(`email:${surface}:${sha256(email)}`,20,15*60000))
        let row
        if (path.endsWith('/register')) {
          const name = valid.text(input.name,'نام',2,120)
          const passwordHash = await hashPassword(password)
          try { const result = store.db.prepare('INSERT INTO users(name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)').run(name,email,passwordHash,'customer',new Date().toISOString()); row = store.db.prepare('SELECT * FROM users WHERE id=?').get(result.lastInsertRowid) }
          catch (error) { if (error.message.includes('UNIQUE')) throw new AppError(409,'ثبت حساب انجام نشد. ایمیل را بررسی کنید.'); throw error }
        } else {
          row = store.db.prepare('SELECT * FROM users WHERE email=?').get(email)
          if (!(await verifyPassword(password,row?.password_hash)) || row.role !== (isAdminHost ? 'admin' : 'customer')) throw new AppError(401,'ایمیل یا رمز درست نیست.')
          for (const budget of spent) budget.count--
        }
        revokeSessions(store,req,isAdminHost,cookieSecure)
        const token = createSession(store,row.id,isAdminHost)
        return send(res,path.endsWith('/register') ? 201 : 200,{user:publicUser(row)},{'Set-Cookie':sessionCookie(token,cookieSecure,isAdminHost)})
      }
      if (path === '/api/auth/logout' && method === 'POST') {
        await body(req)
        revokeSessions(store,req,isAdminHost,cookieSecure)
        return send(res,200,{ok:true},{'Set-Cookie':sessionCookie('',cookieSecure,isAdminHost)})
      }
      if (path === '/api/quote' && method === 'POST') { const input = await body(req); sweepForRead(); return send(res,200,store.quote(valid.items(input.items))) }
      if (path === '/api/orders' && method === 'POST') {
        rateLimit(`order:${ip}`,20,60000)
        const input = await body(req)
        const idempotencyKey = valid.text(input.idempotencyKey,'کلید سفارش',16,128)
        if (!/^[a-zA-Z0-9_-]+$/.test(idempotencyKey)) throw new AppError(400,'کلید سفارش درست نیست.')
        const expectedTotal = input.expectedTotal === undefined ? undefined : valid.integer(input.expectedTotal,'مبلغ تأییدشده',1,Number.MAX_SAFE_INTEGER)
        if (input.ownerId !== undefined && (input.ownerId === null ? null : valid.integer(input.ownerId,'شناسه حساب',1,Number.MAX_SAFE_INTEGER)) !== (user?.id ?? null)) throw new AppError(409,'حساب کاربری تغییر کرده است. دوباره وارد شوید یا بدون حساب ادامه دهید.','owner_mismatch')
        sweepReservations()
        const result = store.createOrder({items:valid.items(input.items),customer:valid.customer(input.customer),note:valid.text(input.note ?? '','یادداشت',0,1000),idempotencyKey,expectedTotal},user?.id ?? null)
        invalidate()
        return send(res,201,{order:result.order,receiptToken:result.receiptToken},result.replayed ? {'Idempotency-Replayed':'true'} : {})
      }
      if (path === '/api/orders' && method === 'GET') {
        if (!user) throw new AppError(401,'ابتدا وارد شوید.','session_required')
        sweepForRead()
        return send(res,200,pageOrders(url,user.id))
      }
      const orderMatch = /^\/api\/orders\/([A-Z0-9-]{10,40})$/.exec(path)
      if (orderMatch && method === 'GET') {
        sweepForRead()
        const row = store.db.prepare('SELECT * FROM orders WHERE id=?').get(orderMatch[1])
        const provided = String(req.headers['x-receipt-token'] || '')
        const actual = store.receiptToken(orderMatch[1])
        const validReceipt = /^[A-Za-z0-9_-]{43}$/.test(provided) && timingSafeEqual(Buffer.from(provided),Buffer.from(actual))
        if (!row || !(user && (user.role === 'admin' || user.id === row.user_id)) && !validReceipt) throw new AppError(404,'سفارش پیدا نشد.')
        return send(res,200,{order:store.order(row)})
      }
      if (path === '/api/subscribe' && method === 'POST') {
        rateLimit(`subscribe:${ip}`,5,60000)
        const input = await body(req)
        if (input.consent !== true) throw new AppError(400,'رضایت دریافت خبر لازم است.')
        store.db.prepare('INSERT INTO subscribers(phone,consent_at) VALUES (?,?) ON CONFLICT(phone) DO NOTHING').run(valid.phone(input.phone),new Date().toISOString())
        return send(res,201,{ok:true,message:'شماره ثبت شد. ارسال پیام هنوز فعال نیست.'})
      }
      if (path.startsWith('/api/admin/')) {
        admin(user)
        if (path === '/api/admin/subscribers' && method === 'GET') {
          const offset = valid.integer(Number(url.searchParams.get('offset') ?? '0'),'ردیف',0,1000000)
          const rows = store.db.prepare('SELECT id,phone,consent_at AS consentAt FROM subscribers ORDER BY id DESC LIMIT 51 OFFSET ?').all(offset)
          return send(res,200,{subscribers:rows.slice(0,50),hasMore:rows.length > 50})
        }
        if (path === '/api/admin/articles' && method === 'GET') {
          const offset = valid.integer(Number(url.searchParams.get('offset') ?? '0'),'ردیف',0,1000000)
          const rows = store.db.prepare('SELECT id,title,summary,body,published_at AS publishedAt FROM articles ORDER BY id DESC LIMIT 31 OFFSET ?').all(offset)
          return send(res,200,{articles:rows.slice(0,30),hasMore:rows.length > 30})
        }
        const articleMatch = /^\/api\/admin\/articles\/(\d+)$/.exec(path)
        if ((path === '/api/admin/articles' && method === 'POST') || (articleMatch && method === 'PATCH')) {
          const entry = valid.article(await body(req))
          const updated = new Date().toISOString()
          if (articleMatch) {
            const id = valid.integer(Number(articleMatch[1]),'شناسه مطلب',1,2147483647)
            const result = store.db.prepare('UPDATE articles SET title=?,summary=?,body=?,updated_at=?,published_at=CASE WHEN ?=1 THEN COALESCE(published_at,?) ELSE NULL END WHERE id=?').run(entry.title,entry.summary,entry.body,updated,Number(entry.published),updated,id)
            if (!result.changes) throw new AppError(404,'مطلب پیدا نشد.')
          } else {
            store.db.prepare('INSERT INTO articles(title,summary,body,updated_at,published_at) VALUES (?,?,?,?,?)').run(entry.title,entry.summary,entry.body,updated,entry.published ? updated : null)
          }
          invalidate()
          return send(res,articleMatch?200:201,{ok:true})
        }
        if (path === '/api/admin/overview' && method === 'GET') {
          sweepForRead()
          const metrics = {revenue:store.db.prepare("SELECT COALESCE(SUM(total),0) AS n FROM orders WHERE status IN ('paid','processing','shipped','completed')").get().n,orders:store.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,lowStock:store.db.prepare('SELECT COUNT(*) AS n FROM products WHERE stock<=5').get().n,customers:store.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='customer'").get().n,subscribers:store.db.prepare('SELECT COUNT(*) AS n FROM subscribers').get().n}
          const cutoff = new Date(Date.now()+3.5*60*60*1000); cutoff.setUTCDate(cutoff.getUTCDate()-29)
          const reports = {byStatus:store.db.prepare('SELECT status,COUNT(*) AS count,SUM(total) AS total FROM orders GROUP BY status ORDER BY status').all(),byDay:store.db.prepare("SELECT date(created_at,'+03:30') AS date,COUNT(*) AS count,SUM(CASE WHEN status IN ('paid','processing','shipped','completed') THEN total ELSE 0 END) AS total FROM orders WHERE date(created_at,'+03:30')>=? GROUP BY date(created_at,'+03:30') ORDER BY date").all(cutoff.toISOString().slice(0,10))}
          const catalog = store.catalog()
          return sendCompressed(req,res,Buffer.from(JSON.stringify({metrics,...pageOrders(url),reports,products:catalog.products,categories:catalog.categories,demo:catalog.settings.demo,settings:publicSettings(catalog.settings)})))
        }
        if (path === '/api/admin/orders' && method === 'GET') { sweepForRead(); return sendCompressed(req,res,Buffer.from(JSON.stringify(pageOrders(url)))) }
        if (path === '/api/admin/products' && method === 'POST') return send(res,201,{product:writeProduct(await body(req))})
        const productMatch = /^\/api\/admin\/products\/(\d+)$/.exec(path)
        if (productMatch && method === 'PATCH') {
          const id = valid.integer(Number(productMatch[1]),'شناسه کالا',1,2147483647)
          const input = await body(req)
          const existing = store.product(store.db.prepare(`${store.productQuery} WHERE p.id=?`).get(id))
          if (!existing) throw new AppError(404,'کالا پیدا نشد.')
          if ('expectedStock' in input && valid.integer(input.expectedStock,'موجودی قبلی',0,Number.MAX_SAFE_INTEGER) !== existing.stock) throw new AppError(409,'موجودی تغییر کرده؛ کالا را تازه کنید و دوباره ویرایش کنید.','stale_product')
          return send(res,200,{product:writeProduct({...existing,...input},existing)})
        }
        const adminOrderMatch = /^\/api\/admin\/orders\/([A-Z0-9-]{10,40})$/.exec(path)
        if (adminOrderMatch && method === 'PATCH') {
          const input = await body(req)
          const status = valid.text(input.status,'وضعیت',1,30)
          if (!checkoutOpen && status === 'paid') throw new AppError(409,'تأیید پرداخت در حالت پیش از فروش فعال نیست.','status_conflict')
          sweepReservations()
          const changed = store.transitionOrder(adminOrderMatch[1],status,user.id)
          invalidate()
          return send(res,200,{order:changed})
        }
        if (path === '/api/admin/categories' && method === 'POST') {
          const input = await body(req)
          const title = valid.categoryTitle(input.title)
          const icon = valid.text(input.icon,'نشان',1,20)
          if (!valid.visuals.has(icon)) throw new AppError(400,'نشان درست نیست.')
          if (store.db.prepare('SELECT 1 FROM categories WHERE fold(title)=?').get(valid.fold(title))) throw new AppError(409,'دسته تکراری است.')
          const result = store.db.prepare('INSERT INTO categories(title,icon) VALUES (?,?)').run(title,icon)
          invalidate()
          return send(res,201,{category:{id:Number(result.lastInsertRowid),title,icon,count:0}})
        }
        if (path === '/api/admin/settings' && method === 'PATCH') {
          const input = await body(req)
          const config = {...store.settings()}
          if ('storeName' in input) config.storeName = valid.text(input.storeName,'نام فروشگاه',2,80)
          if ('shippingFee' in input) config.shippingFee = valid.integer(input.shippingFee,'هزینه ارسال',0,10000000)
          if ('freeShippingThreshold' in input) config.freeShippingThreshold = input.freeShippingThreshold === null ? null : valid.integer(input.freeShippingThreshold,'آستانه ارسال رایگان',1,1000000000)
          if ('contactEmail' in input) config.contactEmail = input.contactEmail === '' ? '' : valid.email(input.contactEmail)
          if ('contactPhone' in input) config.contactPhone = input.contactPhone === '' ? '' : valid.contactPhone(input.contactPhone)
          for (const [key,label,max] of [['shippingMethod','روش ارسال',120],['shippingPolicy','شرایط ارسال',2000],['returnsPolicy','شرایط بازگشت',2000],['contactAddress','نشانی فروشگاه',500]]) {
            if (key in input) config[key] = valid.text(input[key],label,0,max)
          }
          if (['demo','checkoutOpen','inquiryMode','newsletterOpen','paymentMode'].some(key=>Object.hasOwn(input,key))) throw new AppError(400,'وضعیت فروش از این مسیر تغییر نمی‌کند.')
          store.setSettings(config); invalidate(); return send(res,200,{settings:publicSettings(config)})
        }
      }
      throw new AppError(404,'مسیر پیدا نشد.')
    } catch (error) {
      const expected = error instanceof AppError
      if (!expected) logger.error?.(`Request failed: ${req.method} ${route}`,error.stack)
      if (res.headersSent) res.end()
      else if (expected) send(res,error.status,{error:error.message,...(error.code ? {code:error.code} : {})},error.headers)
      else send(res,500,{error:'خطای سرور. دوباره تلاش کنید.'})
    }
  }
  function serveStatic(req,res,path) {
    if (!['GET','HEAD'].includes(req.method)) { const error = new AppError(405,'روش درخواست مجاز نیست.'); error.headers = {'Allow':'GET, HEAD'}; throw error }
    let decoded
    try { decoded = decodeURIComponent(path) } catch { throw new AppError(400,'نشانی درست نیست.') }
    if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').some((part) => part.startsWith('.'))) throw new AppError(404,'مسیر پیدا نشد.')
    const base = resolve(distPath)
    let target = resolve(base,`.${decoded}`)
    if (!target.startsWith(base+sep) && target !== base) throw new AppError(404,'مسیر پیدا نشد.')
    if (!extname(target)) {
      if (!accepts(req.headers.accept || '*/*',/^(?:text\/html|text\/\*|\*\/\*)$/i)) throw new AppError(404,'مسیر پیدا نشد.')
      target = resolve(base,'index.html')
    }
    let stat
    try { stat = statSync(target); const real = realpathSync(target); if (!real.startsWith(realpathSync(base)+sep) || !stat.isFile()) throw new Error('outside root') } catch { throw new AppError(404,'فایل پیدا نشد. ساخت پروژه را اجرا کنید.') }
    let entry = files.get(target)
    if (!entry || entry.mtime !== stat.mtimeMs) {
      const bytes = readFileSync(target)
      const type = MIME[extname(target)] || 'application/octet-stream'
      entry = { bytes,type,mtime:stat.mtimeMs,etag:`"${sha256(bytes)}"`,gzip:bytes.length > 1024 && /(?:text\/|javascript|json|svg)/.test(type) ? gzipSync(bytes) : null }
      if (files.size > 100) files.clear()
      if (bytes.length < 2*1024*1024) files.set(target,entry)
    }
    const headers = {'Content-Type':entry.type,'ETag':entry.etag,'Cache-Control':/^(?:assets\/|products\/[\w-]+-[0-9a-f]{10}\.jpg$)/.test(relative(base,target).replaceAll(sep,'/')) ? 'public, max-age=31536000, immutable' : 'no-cache','Vary':'Accept-Encoding'}
    if (req.headers['if-none-match'] === entry.etag) { res.writeHead(304,headers); return res.end() }
    const compress = entry.gzip && acceptsGzip(req)
    const bytes = compress ? entry.gzip : entry.bytes
    if (compress) headers['Content-Encoding'] = 'gzip'
    res.writeHead(200,{...headers,'Content-Length':bytes.length})
    res.end(req.method === 'HEAD' ? undefined : bytes)
  }
  const server = createHttpServer(handler)
  server.requestTimeout = 15000
  server.headersTimeout = 10000
  server.keepAliveTimeout = 5000
  server.maxHeadersCount = 60
  return {server,store,handler,async close() { clearInterval(expiryTimer); if (server.listening) await new Promise((done,reject) => { const grace = setTimeout(() => server.closeAllConnections(),shutdownGraceMs); server.close((error) => { clearTimeout(grace); error ? reject(error) : done() }); server.closeIdleConnections() }); store.close() }}
}
