# Stellt während einer laufenden Übertragung alles um und misst, was beim Gast wirklich ankommt
import subprocess,time,os,sys,json
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));procs=[];bad=[]
env={**os.environ,'DISPLAY':':78','REACHOVER_TEST':'signal=9001','NO_PROXY':'127.0.0.1','no_proxy':'127.0.0.1'}
run=lambda c,**k:procs.append(subprocess.Popen(c,env=env,cwd=R,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
HOOK="(()=>{const O=RTCPeerConnection;window.__pcs=[];window.RTCPeerConnection=function(c){const p=new O(c);__pcs.push(p);return p};window.RTCPeerConnection.prototype=O.prototype})()"
STAT="async()=>{const p=window.__pcs.at(-1),o={};const r=await p.getStats();r.forEach(s=>{if(s.type=='media-source'&&s.kind=='video')o.src=s.frames;if(s.type=='outbound-rtp'&&s.kind=='video'){o.enc=s.framesEncoded;o.h=s.frameHeight;o.bytes=s.bytesSent;o.target=s.targetBitrate;o.codec=r.get(s.codecId)?.mimeType;o.t=s.totalEncodeTime}});const e=p.getSenders()[0].getParameters().encodings[0];o.max=e.maxBitrate;o.fps=e.maxFramerate;o.at=performance.now();return o}"
def ok(n,c): print(('ok   ' if c else 'FEHL ')+n);bad.append(n) if not c else None
try:
  run(['Xvfb',':78','-screen','0','1920x1080x24','-extension','MIT-SHM']);run(['node','test/briefkasten.mjs','9001']);time.sleep(2)
  run(['node_modules/electron/dist/electron','--no-sandbox','--disable-gpu','--ohne-test','--remote-debugging-port=9334','.']);time.sleep(5)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp('http://127.0.0.1:9334').contexts[0].pages[0];h.evaluate(HOOK);errs=[]
    h.on('pageerror',lambda e:errs.append(str(e)));h.on('console',lambda m:errs.append(m.text[:200]) if m.type in('error','warning') else None)
    h.wait_for_selector('.src');h.screenshot(path='/tmp/b_setup.png');h.locator('.src').first.click();h.click('#start');h.wait_for_function("document.getElementById('status').textContent.startsWith('Bereit')")
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required']);g=b.new_context(viewport={'width':1280,'height':720}).new_page();g.on('pageerror',lambda e:errs.append('G '+str(e)))
    g.route('**/functions/v1/relay',lambda r:r.fulfill(json={'iceServers':[]},headers={'Access-Control-Allow-Origin':'*'}))
    g.goto('file://'+R+'/web/index.html#signal=9001');g.fill('#code',h.inner_text('#code'));g.fill('#name','R');g.click('#go');h.wait_for_selector('#ask:not([hidden])');h.click('#yes');g.wait_for_selector('#stage:not([hidden])',timeout=30000)
    c2=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=False,env=env,args=['--no-sandbox','--kiosk','--window-position=0,0','--window-size=1920,1080']);cp=c2.new_page(no_viewport=True);cp.goto('file://'+R+'/test/motion.html');time.sleep(8)
    def mess(n,sec=5,ruhe=3):
      time.sleep(ruhe);a=h.evaluate(STAT);d0=g.evaluate("document.getElementById('video').getVideoPlaybackQuality().totalVideoFrames");time.sleep(sec);z=h.evaluate(STAT);s=(z['at']-a['at'])/1000
      o=dict(h=z['h'],codec=z['codec'][6:],auf=round((z['src']-a['src'])/s),enc=round((z['enc']-a['enc'])/s),ms=round((z['t']-a['t'])/max(1,z['enc']-a['enc'])*1000,1),mbit=round((z['bytes']-a['bytes'])*8/s/1e6,1),max=z['max']/1e6,fps=z['fps'],gast=round((g.evaluate("document.getElementById('video').getVideoPlaybackQuality().totalVideoFrames")-d0)/s),bild=g.evaluate("document.getElementById('video').videoHeight"))
      print('  ',n,json.dumps(o),flush=True);return o
    def pick(pg,k,v):
      pg.evaluate("([k,v])=>{const e=document.querySelector(`#tune [data-set=${k}]`);e.value=v;e.dispatchEvent(new Event('change'))}",[k,str(v)])
    a=mess('Automatisch');ok('Automatik nicht unter 540p',a['h']>=540)
    h.evaluate("document.querySelector('#tune details').open=true")
    for v in(720,1080,540): pick(h,'height',v);o=mess(f'fest {v}p',3,2);ok(f'{v}p kommt an',o['bild']==v)
    for v in(30,60,120): pick(h,'fps',v);o=mess(f'540p {v} FPS',4,3);ok(f'FPS {v} gesetzt',o['fps']==v and (v!=30 or 24<=o['enc']<=32))
    pick(h,'fps',60);pick(h,'codec','vp8');o=mess('Prozessor',3);ok('VP8 aktiv',o['codec']=='VP8' and o['gast']>10);pick(h,'codec','h264');o=mess('Grafikkarte',3);ok('H264 aktiv',o['codec']=='H264' and o['gast']>10)
    pick(h,'codec','')
    for i,r in((1,1),(3,2),(10,10)): pick(h,'rate',i);o=mess(f'Bitrate {r}',4,3);ok(f'Bitrate {r} gesetzt',abs(o['max']-r)<.01 and o['mbit']<r*1.25)
    h.screenshot(path='/tmp/b_live.png')
    ok('Gast zeigt dieselbe Einstellung',g.evaluate("document.querySelector('#tune [data-set=height]').value+document.querySelector('#tune [data-set=fps]').value")=='54060')
    g.click('#picture');time.sleep(.3);g.screenshot(path='/tmp/b_gast.png');g.click("#tune [data-set=sharp]");o=mess('Gast wählt Scharf',5,8);ok('Gast kann umstellen',h.get_attribute("#tune [data-set=sharp]",'aria-pressed')=='true' and o['h']>=720)
    g.evaluate("document.querySelector('#tune details').open=true");pick(g,'height',720);o=mess('Gast wählt 720p',3,3);ok('Gast 720p',o['bild']==720)
    g.click("#tune [data-set=auto]");o=mess('zurück auf Automatisch',5,10);ok('wieder Automatik',o['h']>=540 and o['gast']>10)
    h.click('#end');time.sleep(1);h.screenshot(path='/tmp/b_ende.png')
    print('Meldungen',[e for e in errs if 'Failed to load' not in e][:10]);print('FEHLER:' if bad else 'alles gut',bad)
finally:
  for q in procs[::-1]: q.terminate()
sys.exit(1 if bad else 0)
