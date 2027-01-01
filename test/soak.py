# Dauertest: python3 test/soak.py <sekunden> [turn-ip] ; misst jede Stufe
import subprocess,time,os,sys,json
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));SEK=int(sys.argv[1]);ip=sys.argv[2] if len(sys.argv)>2 else '';procs=[]
env={**os.environ,'DISPLAY':':77','REACHOVER_TEST':'signal=9000','NO_PROXY':'127.0.0.1','no_proxy':'127.0.0.1'}
run=lambda c,**k:procs.append(subprocess.Popen(c,env=env,cwd=R,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
HOOK="(()=>{const O=RTCPeerConnection;window.__pcs=[];window.RTCPeerConnection=function(c){const p=new O(FORCE?{...c,iceTransportPolicy:'relay'}:c);__pcs.push(p);return p};window.RTCPeerConnection.prototype=O.prototype})()"
STAT="async()=>{const p=window.__pcs.at(-1);const o={};if(!p)return o;const r=await p.getStats();r.forEach(s=>{if(s.type=='media-source'&&s.kind=='video')o.src=s.framesPerSecond;if(s.type=='outbound-rtp'&&s.kind=='video'){o.enc=s.framesPerSecond;o.h=s.frameHeight;o.lim=s.qualityLimitationReason;o.tgt=Math.round(s.targetBitrate/1e5)/10;o.key=s.keyFramesEncoded;o.pli=s.pliCount;o.nack=s.nackCount;o.sent=s.bytesSent}if(s.type=='inbound-rtp'&&s.kind=='video'){o.rec=s.framesReceived;o.dec=s.framesDecoded;o.drop=s.framesDropped;o.lost=s.packetsLost;o.fps=s.framesPerSecond;o.freeze=s.freezeCount}if(s.type=='candidate-pair'&&s.nominated){o.bw=Math.round((s.availableOutgoingBitrate||0)/1e5)/10;o.rtt=Math.round(s.currentRoundTripTime*1000)}});return o}"
try:
  run(['Xvfb',':77','-screen','0','1280x720x24','-extension','MIT-SHM']);run(['node','test/briefkasten.mjs','9000']);time.sleep(2)
  run(['node_modules/electron/dist/electron','--no-sandbox','--disable-gpu','--remote-debugging-port=9333','.']);time.sleep(5)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp('http://127.0.0.1:9333').contexts[0].pages[0];
    if os.environ.get('SET'): h.evaluate("s=>localStorage.setItem('ro-set',s)",os.environ['SET']);h.reload()
    else: h.evaluate("localStorage.removeItem('ro-set')");h.reload()
    h.evaluate(HOOK.replace('FORCE','false'));h.wait_for_selector('.src');time.sleep(1);h.locator('.src').first.click();h.click('#start')
    h.on('console',lambda m:print('   [app]',m.text[:200]) if 'Failed to load' not in m.text and 'Vorrang' not in m.text else None)
    h.wait_for_function("document.getElementById('status').textContent.startsWith('Bereit')")
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required']);g=b.new_context(viewport={'width':1280,'height':720}).new_page()
    g.add_init_script(HOOK.replace('FORCE','true' if ip else 'false'))
    srv=[{'urls':'turn:'+ip+':3478','username':'test','credential':'geheim'}] if ip else []
    g.route('**/functions/v1/relay',lambda r:r.fulfill(json={'iceServers':srv},headers={'Access-Control-Allow-Origin':'*'}))
    g.goto('file://'+R+'/web/index.html#signal=9000');g.fill('#code',h.inner_text('#code'));g.fill('#name','R');g.click('#go');h.wait_for_selector('#ask:not([hidden])');h.click('#yes');g.wait_for_selector('#stage:not([hidden])',timeout=30000)
    c2=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=False,env=env,args=['--no-sandbox','--kiosk','--window-position=0,0','--window-size=1280,720']);cp=c2.new_page(no_viewport=True);cp.goto('file://'+R+'/test/motion.html'+('#rauschen' if 'rauschen' in sys.argv else ''))
    t=time.time();prev={};ev=[(30,'Aufnahme abgerissen',lambda:h.evaluate("__pcs.at(-1).getSenders()[0].replaceTrack(null)")),(55,'Leitung 9 s tot',lambda:os.system('pkill -STOP turnserver; (sleep 9; pkill -CONT turnserver) &'))] if 'stoeren' in sys.argv else []
    while time.time()-t<SEK:
      if ev and time.time()-t>ev[0][0]: print('>>>',ev[0][1]);ev.pop(0)[2]()
      time.sleep(5);a=h.evaluate(STAT);c=g.evaluate(STAT);a['mbit']=round((a.get('sent',0)-prev.get('sent',0))*8/5e6,1);d=(c.get('dec') or 0)-prev.get('dec',0);prev={'sent':a.get('sent',0),'dec':c.get('dec') or 0};a.pop('sent',None)
      print(f"{time.time()-t:4.0f}s Bild/s {d/5:5.1f} | Host",json.dumps(a),'| Gast',json.dumps({k:c.get(k) for k in('rec','drop','lost','freeze')}),flush=True)
finally:
  for q in procs[::-1]: q.terminate()
