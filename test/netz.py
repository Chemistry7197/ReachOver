# Misst eine Übertragung über nachgebaute Leitungen: python3 test/netz.py <szenario> <sekunden>
import subprocess,time,os,sys,json,re
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));procs=[]
S={'dsl':[[0,10,15,150,0]],'eng':[[0,3,20,250,0]],'wlan':[[0,20,10,100,.03]],'handy':[[0,6,40,400,.01],[30,2,60,600,.02],[60,8,40,400,.01]],'aussetzer':[[0,6,20,200,0],[30,0,20,200,0],[38,6,20,200,0]],'kurz':[[0,8,20,200,0],[25,0,20,200,0],[27,8,20,200,0],[50,0,20,200,0],[52,8,20,200,0]],'gut':[[0,80,8,100,0]],'umweg':[[0,12,24,120,.005]]}
n=sys.argv[1];SEK=int(sys.argv[2]);hoch='laut' in sys.argv;P=9100+list(S).index(n)*10;disp=f':{80+list(S).index(n)}'
env={**os.environ,'DISPLAY':disp,'REACHOVER_TEST':f'signal={P}','NO_PROXY':'127.0.0.1','no_proxy':'127.0.0.1'}
run=lambda c,**k:procs.append(subprocess.Popen(c,env=env,cwd=R,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
HOOK="(()=>{const O=RTCPeerConnection;window.__pcs=[];window.RTCPeerConnection=function(c){const p=new O({...c,iceServers:[]});__pcs.push(p);const add=p.addIceCandidate.bind(p);let done=false;p.addIceCandidate=async(c)=>{if(!c||!c.candidate||done)return;done=true;return add({...c,candidate:'candidate:1 1 udp 2122260223 127.0.0.1 PORT typ host generation 0',sdpMid:c.sdpMid,sdpMLineIndex:c.sdpMLineIndex,usernameFragment:undefined})};return p};window.RTCPeerConnection.prototype=O.prototype;for(const k of ['generateCertificate'])window.RTCPeerConnection[k]=O[k]})()"
STAT="async()=>{const p=window.__pcs.at(-1),o={};if(!p)return o;const r=await p.getStats();r.forEach(s=>{if(s.type=='outbound-rtp'&&s.kind=='video'){o.h=s.frameHeight;o.sent=s.bytesSent;o.tgt=+((s.targetBitrate||0)/1e6).toFixed(1);o.c=(r.get(s.codecId)?.mimeType||'').slice(6)}if(s.type=='inbound-rtp'&&s.kind=='video'){o.dec=s.framesDecoded;o.lost=s.packetsLost;o.frz=s.freezeCount;o.fd=s.totalFreezesDuration;o.h=s.frameHeight}if(s.type=='candidate-pair'&&s.nominated){o.rtt=Math.round(s.currentRoundTripTime*1000);o.bw=+((s.availableOutgoingBitrate||0)/1e6).toFixed(1)}});const e=p.getSenders()[0]?.getParameters().encodings?.[0];if(e)o.max=+(e.maxBitrate/1e6).toFixed(1);return o}"
try:
  run(['Xvfb',disp,'-screen','0','1280x720x24','-extension','MIT-SHM']);run(['node','test/briefkasten.mjs',str(P)]);run(['node','test/leitung.mjs',str(P+1),str(P+2),json.dumps(S[n])]);time.sleep(2)
  run(['node_modules/electron/dist/electron','--no-sandbox','--disable-gpu','--ohne-test',f'--user-data-dir=/tmp/ud{P}{os.getpid()}',f'--remote-debugging-port={P+3}','.']);time.sleep(5)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp(f'http://127.0.0.1:{P+3}').contexts[0].pages[0];h.evaluate(HOOK.replace('PORT',str(P+1)));h.wait_for_selector('.src');h.locator('.src').first.click();h.click('#start')
    if hoch: h.on('console',lambda m:print('   [app]',m.text[:200]))
    h.wait_for_function("document.getElementById('status').textContent.startsWith('Bereit')")
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required']);g=b.new_context(viewport={'width':1280,'height':720}).new_page();g.add_init_script(HOOK.replace('PORT',str(P+2)))
    g.route('**/functions/v1/relay',lambda r:r.fulfill(json={'iceServers':[]},headers={'Access-Control-Allow-Origin':'*'}))
    g.goto('file://'+R+f'/web/index.html#signal={P}');g.fill('#code',h.inner_text('#code'));g.fill('#name','R');g.click('#go');h.wait_for_selector('#ask:not([hidden])');h.click('#yes');g.wait_for_selector('#stage:not([hidden])',timeout=30000)
    c2=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=False,env=env,args=['--no-sandbox','--kiosk','--window-position=0,0','--window-size=1280,720']);cp=c2.new_page(no_viewport=True);cp.goto('file://'+R+'/test/motion.html'+('#rauschen' if 'rauschen' in sys.argv else ''))
    t=time.time();pa={};pc={};rows=[]
    while time.time()-t<SEK:
      time.sleep(5);a=h.evaluate(STAT);c=g.evaluate(STAT);d=lambda x,y,k:(x.get(k) or 0)-(y.get(k) or 0)
      row=(round(time.time()-t),max(0,d(c,pc,'dec')/5),c.get('h') or 0,d(a,pa,'sent')*8/5e6,d(c,pc,'lost'),a.get('rtt'),d(c,pc,'fd'));pa,pc=a,c;rows.append(row)
      if hoch: print(f"{row[0]:>4}s {row[1]:>4.0f} FPS {row[2]:>4}p {a.get('c')} gesendet {row[3]:4.1f} Obergrenze {a.get('max')} Ziel {a.get('tgt')} Schätzung {a.get('bw')} verloren {row[4]:>3} Ping {row[5]} steht {row[6]:.1f}s",flush=True)
    L=rows[1:];m=lambda i:sum(r[i] for r in L)/len(L)
    print(f"{n:<10} FPS {m(1):4.0f} (schlechteste 5 s {min(r[1] for r in L):3.0f})  Höhe {m(2):4.0f}p  {m(3):4.1f} Mbit  Ping {m(5):4.0f} ms  eingefroren {sum(r[6] for r in L):4.1f} s",flush=True)
finally:
  for q in procs[::-1]: q.terminate()
