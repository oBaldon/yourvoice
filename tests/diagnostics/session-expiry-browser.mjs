// Diagnostic only: isolated rendezvous, per-page TCP signaling proxies and fake audio.
// Requires a prior npm run build and a locally installed Chrome/Chromium.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as tcpServer, connect as tcpConnect } from 'node:net';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createInterface } from 'node:readline';
import { createRendezvousServer } from '../../apps/rendezvous/dist/server.js';
import { RoomStore } from '../../apps/rendezvous/dist/room-store.js';

// Test-only observer: call the original method unchanged and retain identifiers in memory.
const removals = new Set();
const originalRemovePeer = RoomStore.prototype.removePeer;
RoomStore.prototype.removePeer = function(roomId, peerId) {
  const removed = originalRemovePeer.call(this, roomId, peerId);
  if (removed) removals.add(`${roomId}:${peerId}`);
  return removed;
};

const timeout = 15000;
const manual = process.argv.includes('--manual');
const grace = manual ? 15000 : 3000;
const dir = await mkdtemp(join(tmpdir(), 'yourvoice-expiry-'));
const children = [];
const servers = [];
const clients = [];
async function listen(server) {
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  servers.push(server);
  return server.address().port;
}
async function waitFor(fn, label, ms = timeout) {
  const end = Date.now() + ms;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch (error) { last = error.message; }
    await sleep(100);
  }
  throw new Error(`Timed out: ${label}; last=${JSON.stringify(last)}`);
}
class CDP {
  constructor(socket) { this.socket = socket; this.id = 0; this.pending = new Map(); socket.addEventListener('message', e => { const m = JSON.parse(e.data); if (!m.id) return; const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); }); }
  static async open(url) { const s = new WebSocket(url); await new Promise((resolve, reject) => { s.addEventListener('open', resolve, {once:true}); s.addEventListener('error', reject, {once:true}); }); const c = new CDP(s); clients.push(c); return c; }
  call(method, params = {}) { return new Promise((resolve, reject) => { const id = ++this.id; this.pending.set(id, {resolve,reject}); this.socket.send(JSON.stringify({id,method,params})); }); }
  async eval(expression) { const r = await this.call('Runtime.evaluate', {expression, awaitPromise:true, returnByValue:true}); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text); return r.result.value; }
  close() { this.socket.close(); }
}
function proxy(target) {
  let blocked = false;
  const active = new Set();
  const server = tcpServer(incoming => {
    if (blocked) { incoming.destroy(); return; }
    const upstream = tcpConnect(target, '127.0.0.1');
    active.add(incoming); active.add(upstream);
    incoming.on('error', () => {}); upstream.on('error', () => {});
    incoming.on('close', () => { active.delete(incoming); upstream.destroy(); });
    upstream.on('close', () => { active.delete(upstream); incoming.destroy(); });
    incoming.pipe(upstream).pipe(incoming);
  });
  return {server, block() { blocked = true; for (const s of active) { if (!s.destroyed) s.resetAndDestroy(); } }, unblock() { blocked = false; }};
}
const injection = port => `(() => {
  const NativeSocket = window.WebSocket;
  const NativePeer = window.RTCPeerConnection;
  window.__diag = { received: [], sent: [], peers: [], sockets: [] };
  window.WebSocket = class extends NativeSocket {
    constructor(url, protocols) {
      const u = new URL(url); u.hostname = '127.0.0.1'; u.port = '${port}';
      super(u.toString(), protocols); window.__diag.sockets.push(this);
      this.addEventListener('message', e => { try { const m = JSON.parse(e.data); if(m.type==='room.created'||m.type==='room.joined') window.__diag.membership = [m.payload.roomId,m.payload.peerId]; window.__diag.received.push({type:m.type, reason:m.type==='peer.left'?m.payload.reason:undefined, code:m.type==='error'?m.payload.code:undefined}); } catch {} });
    }
    send(data) { try { window.__diag.sent.push(JSON.parse(data).type); } catch {} return super.send(data); }
  };
  window.RTCPeerConnection = class extends NativePeer { constructor(...args) { super(...args); window.__diag.peers.push(this); } };
})();`;
async function page(browser, webPort, proxyPort) {
  const {targetId} = await browser.call('Target.createTarget', {url:'about:blank'});
  const targets = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
  const c = await CDP.open(targets.find(t => t.id === targetId).webSocketDebuggerUrl); c.targetId = targetId;
  await c.call('Page.enable');
  await c.call('Runtime.enable');
  await c.call('Page.addScriptToEvaluateOnNewDocument', {source:injection(proxyPort)});
  await c.call('Page.navigate', {url:`http://127.0.0.1:${webPort}/`});
  await waitFor(() => c.eval("!!document.querySelector('#create') && !!window.__diag"), 'page ready');
  return c;
}
async function state(c) {
  return c.eval(`(async () => { const p=window.__diag.peers; let received=0; for(const peer of p) if(peer.connectionState==='connected') for(const s of (await peer.getStats()).values()) if(s.type==='inbound-rtp' && s.kind==='audio') received += s.packetsReceived || 0; return {openSockets:window.__diag.sockets.filter(s=>s.readyState===1).length, status:document.querySelector('#status').textContent, advanced:document.querySelector('#advanced').textContent, peerStates:p.map(x=>x.connectionState), received, sent:window.__diag.sent, events:window.__diag.received}; })()`);
}
async function membership(c) { const m = await c.eval('window.__diag.membership'); assert.ok(m); return m.join(':'); }
async function connected(c) { return (await state(c)).peerStates.includes('connected'); }
async function hasEvent(c,type,value) { return (await state(c)).events.some(e=>e.type===type && (!value || e.reason===value || e.code===value)); }
async function assertInviteRejected(port, invite) {
  const roomId = new URL(invite).searchParams.get('room');
  assert.ok(roomId);
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  try {
    await new Promise((resolve, reject) => { ws.addEventListener('open',resolve,{once:true}); ws.addEventListener('error',reject,{once:true}); });
    const response = new Promise((resolve,reject) => {
      const timer=setTimeout(()=>reject(new Error('join probe timeout')),5000);
      ws.addEventListener('message', e=>{ clearTimeout(timer); resolve(JSON.parse(e.data)); },{once:true});
    });
    ws.send(JSON.stringify({protocolVersion:'0.4.0',messageId:'msg_invite_probe_01',type:'room.join',payload:{roomId}}));
    const message=await response;
    assert.equal(message.type,'error');
    assert.equal(message.payload.code,'room_not_found');
  } finally { ws.close(); }
}
async function assertPacketsContinue(host,guest,label) {
  const h=await state(host), g=await state(guest);
  await sleep(800);
  assert.ok((await state(host)).received>h.received && (await state(guest)).received>g.received, label);
}
let debugPort;
try {
  const rendezvous = createRendezvousServer({buildVersion:'diagnostic', reconnectGraceMs:grace, roomTtlMs:60000, maxPeersPerRoom:2});
  const rvPort = await listen(rendezvous);
  const reserve = tcpServer(); const webPort = await listen(reserve); await new Promise(r=>reserve.close(r));
  const web = spawn(process.execPath, ['apps/web/scripts/serve.mjs'], {env:{...process.env, WEB_HOST:'127.0.0.1', WEB_PORT:String(webPort), STUN_URLS:''}, stdio:'ignore'}); children.push(web);
  await waitFor(async()=> (await fetch(`http://127.0.0.1:${webPort}/`)).ok, 'web server');
  const chromeArgs = ['--no-first-run','--no-default-browser-check','--disable-background-networking','--autoplay-policy=no-user-gesture-required','--remote-debugging-port=0',`--user-data-dir=${dir}`,'about:blank'];
  if (!manual) chromeArgs.unshift('--headless=new','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream');
  const chrome = spawn(process.env.CHROME_BIN || 'google-chrome', chromeArgs, {stdio:'ignore'}); children.push(chrome);
  const portText = await waitFor(async()=>readFile(join(dir,'DevToolsActivePort'),'utf8'), 'Chrome DevTools');
  const [port, browserPath] = portText.trim().split('\n'); debugPort = Number(port);
  const browser = await CDP.open(`ws://127.0.0.1:${port}${browserPath}`);
  if (manual) {
    const hostProxy=proxy(rvPort), guestProxy=proxy(rvPort);
    const host=await page(browser,webPort,await listen(hostProxy.server));
    const guest=await page(browser,webPort,await listen(guestProxy.server));
    console.log('Two test tabs opened in an isolated Chrome profile. First tab: host; second tab: guest.');
    console.log('Commands: host off | host on | guest off | guest on | status | probe | host fail | guest fail | quit');
    console.log('Use the UI to create/join; grant microphones. Status contains no room IDs, tokens, SDP or candidate bodies.');
    for await (const line of createInterface({input:process.stdin, crlfDelay:Infinity})) {
      const command=line.trim();
      if(command==='quit') break;
      if(command==='host off') hostProxy.block();
      else if(command==='host on') hostProxy.unblock();
      else if(command==='guest off') guestProxy.block();
      else if(command==='guest on') guestProxy.unblock();
      else if(command==='probe') { try { const invite=await host.eval("document.querySelector('#invite').value"); await assertInviteRejected(rvPort,invite); console.log('Old invite rejected'); } catch { console.log('Old invite rejection not confirmed'); } }
      else if(command==='host fail' || command==='guest fail') { const target=command.startsWith('host')?host:guest; await target.eval("(() => { const p=window.__diag.peers.find(p=>p.connectionState==='connected'); if(!p) throw new Error('No connected peer'); Object.defineProperty(p,'connectionState',{configurable:true,get:()=> 'failed'}); p.dispatchEvent(new Event('connectionstatechange')); })()"); console.log('Simulated failure event; underlying network was not interrupted'); }
      else if(command==='status') { const hm=await host.eval('window.__diag.membership'), gm=await guest.eval('window.__diag.membership'); console.log(JSON.stringify({host:await state(host),guest:await state(guest),serverRemoved:{host:hm ? removals.has(hm.join(':')) : false,guest:gm ? removals.has(gm.join(':')) : false}})); }
      else { console.log('Unknown command'); continue; }
      if(!['status','probe','host fail','guest fail'].includes(command)) console.log(`Applied: ${command}`);
    }
    hostProxy.block(); guestProxy.block();
  } else {
  async function scenario(name, kind) {
    const hostProxy=proxy(rvPort), guestProxy=proxy(rvPort);
    const hp=await listen(hostProxy.server), gp=await listen(guestProxy.server);
    const host=await page(browser,webPort,hp), guest=await page(browser,webPort,gp);
    await host.eval("document.querySelector('#create').click()");
    const invite=await waitFor(()=>host.eval("document.querySelector('#invite').value"), `${name}: invite`);
    await guest.eval(`document.querySelector('#room').value=${JSON.stringify(invite)}; document.querySelector('#join').click()`);
    try { await waitFor(async()=>await connected(host) && await connected(guest), `${name}: media connected`); } catch (error) { console.error(JSON.stringify({host:await state(host),guest:await state(guest)})); throw error; }
    await waitFor(async()=> (await state(host)).received>0 && (await state(guest)).received>0, `${name}: audio packets`);
    const hostMembership=await membership(host), guestMembership=await membership(guest);
    const beforeHost=await state(host), beforeGuest=await state(guest);
    if(kind==='short') {
      guestProxy.block(); await sleep(500);
      assert.ok((await state(host)).received>beforeHost.received && (await state(guest)).received>beforeGuest.received, `${name}: audio packets continued during signaling outage`);
      guestProxy.unblock();
      await waitFor(()=>hasEvent(guest,'room.resumed'), `${name}: resume`);
      assert.ok((await state(host)).peerStates.includes('connected')); assert.ok((await state(guest)).peerStates.includes('connected'));
      assert.equal((await state(host)).events.some(e=>e.type==='peer.left'),false);
      assert.equal(removals.has(guestMembership),false, `${name}: membership was not removed`);
    } else if(kind==='staggered') {
      hostProxy.block();
      await sleep(1900);
      guestProxy.block();
      await waitFor(()=>removals.has(hostMembership), `${name}: host server removal`);
      assert.equal(removals.has(guestMembership),false, `${name}: guest still resumable`);
      await assertInviteRejected(rvPort, invite);
      guestProxy.unblock();
      await waitFor(()=>hasEvent(guest,'room.resumed'), `${name}: guest resumes`);
      assert.match((await state(guest)).status, /automatic recovery unavailable/);
      hostProxy.unblock();
      await waitFor(()=>hasEvent(host,'error','resume_rejected'), `${name}: host resume rejected`);
      await assertPacketsContinue(host,guest,`${name}: audio continues`);
    } else if(kind==='leave' || kind==='host-close') {
      const closer=kind==='leave'?guest:host, remaining=kind==='leave'?host:guest;
      await closer.eval("document.querySelector('#close').click()");
      await waitFor(()=>kind==='leave' ? hasEvent(remaining,'peer.left','leave') : hasEvent(remaining,'room.closed'), `${name}: voluntary event`);
      assert.ok(!(await state(remaining)).peerStates.includes('connected'));
    } else if(kind==='guest' || kind==='host' || kind==='failure') {
      const guestExpires=kind!=='host';
      const isolated=guestExpires?guest:host, other=guestExpires?host:guest, p=guestExpires?guestProxy:hostProxy;
      p.block();
      await sleep(700);
      assert.ok((await state(host)).received>beforeHost.received && (await state(guest)).received>beforeGuest.received, `${name}: audio packets continued during signaling outage`);
      await waitFor(()=>removals.has(guestExpires?guestMembership:hostMembership), `${name}: server removal`);
      try { await waitFor(()=>hasEvent(other,'peer.left','disconnect_timeout'), `${name}: server expiry`); } catch (error) { console.error(JSON.stringify({host:await state(host),guest:await state(guest)})); throw error; }
      assert.ok((await state(other)).peerStates.includes('connected'), `${name}: peer retained`);
      await assertInviteRejected(rvPort, invite);
      await assertPacketsContinue(host,guest,`${name}: audio continues after expiry`);
      if(kind==='guest') {
        await other.eval("(() => { const s=window.__diag.sockets.find(s=>s.readyState===1); s.dispatchEvent(new MessageEvent('message',{data:JSON.stringify({protocolVersion:'0.4.0',messageId:'msg_simulated_ttl',type:'room.closed',payload:{roomId:window.__diag.membership[0],reason:'expired'}})})); })()");
        await assertPacketsContinue(host,guest,`${name}: audio continues after simulated room TTL event`);
      }
      p.unblock();
      await waitFor(()=>hasEvent(isolated,'error','resume_rejected'), `${name}: rejected resume`);
      assert.equal((await state(isolated)).sent.filter(t=>t==='room.join').length,guestExpires?1:0);
      await assertPacketsContinue(host,guest,`${name}: audio continues after rejected resume`);
      assert.match((await state(other)).status, /automatic recovery unavailable/);
      assert.match((await state(isolated)).status, /automatic recovery unavailable/);
      if(kind==='failure') {
        await host.eval("(() => { const p=window.__diag.peers.find(p=>p.connectionState==='connected'); Object.defineProperty(p,'connectionState',{configurable:true,get:()=> 'failed'}); p.dispatchEvent(new Event('connectionstatechange')); })()");
        assert.match((await state(host)).status, /Media failed; automatic recovery unavailable/);
        await host.eval("document.querySelector('#close').click()");
        await waitFor(async()=> (await state(host)).status==='Closed', `${name}: user closes`);
        await host.eval("document.querySelector('#create').click()");
        await waitFor(async()=> (await state(host)).events.filter(e=>e.type==='room.created').length===2, `${name}: user creates a fresh session`);
      }
    } else {
      hostProxy.block(); guestProxy.block();
      // Observe actual removals on the server; elapsed time alone is not proof.
      await waitFor(()=>removals.has(hostMembership) && removals.has(guestMembership), `${name}: both server removals`);
      await assertInviteRejected(rvPort, invite);
      hostProxy.unblock(); guestProxy.unblock();
      await waitFor(async()=>await hasEvent(host,'error','resume_rejected') && await hasEvent(guest,'error','resume_rejected'), `${name}: both resumes rejected`);
      assert.equal((await state(host)).sent.filter(t=>t==='room.join').length,0);
      assert.equal((await state(guest)).sent.filter(t=>t==='room.join').length,1);
      const h1=await state(host), g1=await state(guest); await sleep(800);
      assert.ok((await state(host)).received>h1.received && (await state(guest)).received>g1.received, `${name}: audio packets continued after rejection`);
    }
    await sleep(600);
    const h=await state(host), g=await state(guest);
    assert.ok(h.openSockets<=1 && g.openSockets<=1, `${name}: no duplicate open signaling sockets at snapshot`);
    assert.ok(h.peerStates.filter(s=>s==='connected').length<=1 && g.peerStates.filter(s=>s==='connected').length<=1, `${name}: no duplicate connected peers at snapshot`);
    if (['short','guest','host','both','staggered'].includes(kind)) {
      assert.equal(h.peerStates.length,beforeHost.peerStates.length,`${name}: no host peer reconstruction`);
      assert.equal(g.peerStates.length,beforeGuest.peerStates.length,`${name}: no guest peer reconstruction`);
    }
    assert.equal(h.sent.filter(t=>t==='room.join').length,0, `${name}: no host auto-join`);
    assert.equal(g.sent.filter(t=>t==='room.join').length,1, `${name}: no extra guest join`);
    console.log(JSON.stringify({scenario:name,before:{hostPackets:beforeHost.received,guestPackets:beforeGuest.received},host:h,guest:g}));
    host.close(); guest.close(); hostProxy.block(); guestProxy.block();
    await browser.call('Target.closeTarget',{targetId:host.targetId}); await browser.call('Target.closeTarget',{targetId:guest.targetId});
  }
  for (const [name,kind] of [['short','short'],['guest-expired','guest'],['host-expired','host'],['both-expired','both'],['staggered-expiry','staggered'],['voluntary-leave','leave'],['voluntary-host-close','host-close'],['media-failure','failure']]) await scenario(name,kind);
  }
} finally {
  for(const c of clients) c.close();
  for(const child of children) child.kill('SIGTERM');
  for(const server of servers) server.close();
  await sleep(500);
  await rm(dir,{recursive:true,force:true});
}
