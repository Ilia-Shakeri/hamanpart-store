import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {spawn,spawnSync,execFile} from 'node:child_process'
import {mkdtempSync,rmSync,readdirSync,readFileSync,mkdirSync,copyFileSync,writeFileSync,statSync,cpSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {resolveConfig,isFileLoadingAllowed,normalizePath} from 'vite'
import {DatabaseSync} from 'node:sqlite'
import {createStore} from '../server/store.mjs'
import {supportedNode,demoPort,runLocal,sameSite} from '../scripts/run-local.mjs'

const quiet=()=>{}
const repo=resolve(import.meta.dirname,'..')
function fixture(t,{dist=false}={}){
  const root=mkdtempSync(join(tmpdir(),'autokala-launcher-'))
  t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:10,retryDelay:100}))
  if(dist){mkdirSync(join(root,'dist'));writeFileSync(join(root,'dist/index.html'),'<!doctype html><title>launcher fixture</title><div id="root"></div>')}
  return root
}
async function freePort(){
  const server=createServer()
  server.listen(0,'127.0.0.1');await once(server,'listening')
  const port=server.address().port
  await new Promise(done=>server.close(done))
  return port
}

test('launcher rejects unsupported runtimes and unsafe port input',()=>{
  for(const version of ['20.19.0','22.22.9'])assert.equal(supportedNode(version),false)
  for(const version of ['22.23.0','24.1.0'])assert.equal(supportedNode(version),true)
  for(const value of ['0','-1','3001 & echo bad','65536','3.1','03001',''])assert.throws(()=>demoPort(value))
  assert.equal(demoPort('3001'),3001)
})

test('launcher starts loopback demo with sample data and no automatic admin; repeat reuses it',async t=>{
  const rootDir=fixture(t,{dist:true})
  const result=await runLocal({rootDir,port:await freePort(),dbPath:':memory:',open:false,build:false,log:quiet})
  t.after(()=>result.app.close())
  assert.equal(result.reused,false)
  assert.equal(result.app.server.address().address,'127.0.0.1')
  const db=result.app.store.db
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,30)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='customer'").get().n,6)
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").get().n,0)
  assert.equal(await sameSite(result.port,rootDir),true)
  const reused=await runLocal({rootDir,port:result.port,dbPath:':memory:',open:false,build:false,log:quiet})
  assert.equal(reused.reused,true)
  assert.equal(reused.app,null)
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM orders').get().n,30)
  assert.equal((await fetch(`http://127.0.0.1:${result.port}/api/admin/orders`)).status,404)
})

test('launcher leaves occupied unrelated server alive and selects next free port',async t=>{
  const occupied=createServer((req,res)=>res.end('another service'))
  occupied.listen(0,'127.0.0.1');await once(occupied,'listening')
  t.after(()=>new Promise(done=>occupied.close(done)))
  const port=occupied.address().port
  const result=await runLocal({rootDir:fixture(t,{dist:true}),port,dbPath:':memory:',open:false,build:false,log:quiet})
  t.after(()=>result.app.close())
  assert.equal(result.reused,false)
  assert.ok(result.port>port&&result.port<=port+9)
  assert.equal(await (await fetch(`http://127.0.0.1:${port}`)).text(),'another service')
})

test('matching health without the current frontend build is never reused',async t=>{
  let port
  const wrong=createServer((req,res)=>{
    res.setHeader('Content-Type','application/json')
    res.end(req.url==='/health/ready'?JSON.stringify({ready:true,staticBuilt:true}):req.url==='/api/context'?JSON.stringify({isAdminHost:false,publicOrigin:`http://127.0.0.1:${port}`}):'old build')
  })
  wrong.listen(0,'127.0.0.1');await once(wrong,'listening');port=wrong.address().port
  t.after(()=>new Promise(done=>wrong.close(done)))
  assert.equal(await sameSite(port,fixture(t,{dist:true})),false)
})

test('first demo seed preserves existing data and makes a restorable backup',async t=>{
  const root=fixture(t,{dist:true})
  const dbPath=join(root,'store.sqlite')
  const store=createStore({dbPath})
  store.db.prepare("INSERT INTO users(name,email,password_hash,role,created_at) VALUES (?,?,?,?,?)").run('Owner','owner@example.test','unusable','admin',new Date().toISOString())
  store.close()
  const umask=process.umask(0o022)
  t.after(()=>process.umask(umask))
  const result=await runLocal({rootDir:root,port:await freePort(),dbPath,open:false,build:false,log:quiet})
  try{
    assert.equal(result.app.store.db.prepare("SELECT COUNT(*) AS n FROM users WHERE role='admin'").get().n,1)
    const backups=readdirSync(join(root,'backups'))
    assert.equal(backups.length,1)
    if(process.platform!=='win32'){
      assert.equal(process.umask(),0o022)
      assert.equal(statSync(join(root,'backups')).mode&0o777,0o700)
      assert.equal(statSync(join(root,'backups',backups[0])).mode&0o777,0o600)
    }
    const backup=new DatabaseSync(join(root,'backups',backups[0]),{readOnly:true})
    try{
      assert.equal(backup.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
      assert.equal(backup.prepare('SELECT COUNT(*) AS n FROM users').get().n,1)
      assert.equal(backup.prepare('SELECT COUNT(*) AS n FROM orders').get().n,0)
    }finally{backup.close()}
  }finally{await result.app.close()}
})

test('the local demo database is readable by its owner only, even in an open data folder',{skip:process.platform==='win32'&&'POSIX file modes'},async t=>{
  const root=fixture(t,{dist:true}),data=join(root,'server/data')
  const umask=process.umask(0o022)
  t.after(()=>process.umask(umask))
  mkdirSync(data,{recursive:true})
  assert.equal(statSync(data).mode&0o777,0o755)
  const result=await runLocal({rootDir:root,port:await freePort(),open:false,build:false,log:quiet})
  try{
    assert.equal(process.umask(),0o022)
    for(const file of ['store.sqlite','store.sqlite-wal'])assert.equal(statSync(join(data,file)).mode&0o077,0,file)
  }finally{await result.app.close()}
})

test('commands that other files import still run when started through a linked folder',{timeout:60000},t=>{
  const root=fixture(t),real=join(root,'real'),linked=join(root,'linked')
  for(const folder of ['server','scripts'])cpSync(join(repo,folder),join(real,folder),{recursive:true,filter:path=>path===join(repo,folder)||path.endsWith('.mjs')})
  symlinkSync(real,linked,'junction')
  const run=(script,...args)=>spawnSync(process.execPath,['--no-warnings',join(linked,script),...args],{cwd:root,encoding:'utf8',timeout:25000,env:{...process.env,NODE_ENV:'',DB_PATH:join(root,'store.sqlite')}})
  const demo=run('server/demo.mjs')
  assert.equal(demo.status,0,demo.stderr)
  assert.equal(JSON.parse(demo.stdout).inserted,true)
  const local=run('scripts/run-local.mjs','--unknown')
  assert.equal(local.status,1)
  assert.match(local.stderr,/Usage/)
})

// Runs the real scripts/dev.mjs from a folder whose API and Vite are stand-ins that only wait.
function devFixture(t,{api='',vite=''}={}){
  const root=fixture(t)
  for(const folder of ['scripts','server','node_modules/vite/bin'])mkdirSync(join(root,folder),{recursive:true})
  copyFileSync(join(repo,'scripts/dev.mjs'),join(root,'scripts/dev.mjs'))
  const child=(name,extra)=>`console.log('${name}:'+process.pid+':'+process.env.PORT);setInterval(()=>{},1000);${extra}`
  writeFileSync(join(root,'server/index.mjs'),child('api',api))
  writeFileSync(join(root,'node_modules/vite/bin/vite.js'),child('vite',vite))
  const {PORT,API_PORT,...env}=process.env
  return (extra={})=>{
    const dev=spawn(process.execPath,[join(root,'scripts/dev.mjs')],{cwd:root,env:{...env,...extra},stdio:['ignore','pipe','pipe']})
    let output='',errors=''
    const started=new Promise(done=>dev.stdout.on('data',chunk=>{output+=chunk;if(/api:\d+:\d+\r?\n/.test(output)&&/vite:\d+:\d+\r?\n/.test(output))done()}))
    dev.stderr.on('data',chunk=>{errors+=chunk})
    const closed=once(dev,'exit').then(([code])=>code)
    const pids=()=>[...output.matchAll(/(?:api|vite):(\d+):/g)].map(match=>Number(match[1]))
    t.after(()=>{for(const pid of [dev.pid,...pids()])try{process.kill(pid,'SIGKILL')}catch{}})
    return {dev,started,closed,pids,output:()=>output,errors:()=>errors}
  }
}
const alive=pid=>{try{process.kill(pid,0);return true}catch{return false}}

test('dev launcher separates the two ports and reports a crash of either child',{timeout:30000},async t=>{
  const exited=devFixture(t,{vite:'process.exit(3)'})()
  assert.equal(await exited.closed,3)
  assert.deepEqual(exited.pids().filter(alive),[])
  for(const name of ['api','vite']){
    const run=devFixture(t)({API_PORT:'3901'})
    await run.started
    assert.match(run.output(),/api:\d+:3901/)
    assert.match(run.output(),/vite:\d+:8443/)
    process.kill(Number(run.output().match(new RegExp(`${name}:(\\d+)`))[1]),'SIGKILL')
    assert.equal(await run.closed,1,name)
    assert.deepEqual(run.pids().filter(alive),[],name)
  }
})

test('dev launcher stops both children on interrupt, terminate and hangup',{timeout:30000,skip:process.platform==='win32'&&'Windows cannot deliver these signals'},async t=>{
  for(const signal of ['SIGINT','SIGTERM','SIGHUP']){
    const run=devFixture(t)()
    await run.started
    run.dev.kill(signal)
    assert.equal(await run.closed,0,signal)
    assert.equal(run.pids().length,2)
    assert.deepEqual(run.pids().filter(alive),[],signal)
  }
})

test('dev launcher names API_PORT when both ports match and starts nothing',{timeout:30000},async t=>{
  const run=devFixture(t)({PORT:'3001'})
  assert.equal(await run.closed,1)
  assert.match(run.errors(),/API_PORT/)
  assert.deepEqual(run.pids(),[])
})

test('dev server refuses databases, backups, server files and env files',async()=>{
  const config=await resolveConfig({configFile:join(repo,'vite.config.ts'),root:repo,logLevel:'silent'},'serve')
  const allowed=path=>isFileLoadingAllowed(config,normalizePath(join(repo,path)))
  for(const path of ['server/data/store.sqlite','server/data/store.sqlite-wal','server/app.mjs','backups/manual.sqlite','backups/note.txt','copy.sqlite','deploy/production.env','.env','.env.local','certificate.pem','.git/config'])assert.equal(allowed(path),false,path)
  for(const path of ['src/main.tsx','index.html','public/favicon.svg','src/server/example.ts','deploy/production.env.example'])assert.equal(allowed(path),true,path)
})

test('benchmark stays under the request limit and keeps an existing report',async t=>{
  const root=fixture(t),report=join(root,'report.json')
  let status=200,calls=0
  const api=createServer((req,res)=>{calls++;res.statusCode=status;res.end(JSON.stringify({products:[]}))})
  api.listen(0,'127.0.0.1');await once(api,'listening')
  t.after(()=>new Promise(done=>{api.closeAllConnections();api.close(done)}))
  const bench=(requests,...args)=>new Promise(done=>execFile(process.execPath,[join(repo,'scripts/benchmark.mjs'),`http://127.0.0.1:${api.address().port}`,...args],{env:{...process.env,BENCH_REQUESTS:String(requests)}},(error,stdout,stderr)=>done({code:error?.code??0,stderr})))
  const large=await bench(281)
  assert.equal(large.code,1);assert.match(large.stderr,/BENCH_REQUESTS/)
  writeFileSync(report,'historical')
  const kept=await bench(20,report)
  assert.equal(kept.code,1);assert.match(kept.stderr,/--overwrite/)
  assert.equal(readFileSync(report,'utf8'),'historical')
  assert.equal(calls,0)
  await bench(20,report,'--overwrite')
  assert.equal(JSON.parse(readFileSync(report,'utf8')).requests,20)
  assert.equal(calls,30)
  status=429
  const limited=await bench(20)
  assert.equal(limited.code,1);assert.match(limited.stderr,/۳۰۰/)
})
