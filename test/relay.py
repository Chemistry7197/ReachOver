# Nur über den eingetragenen Ausweichserver: alle direkten Wege werden verworfen
import subprocess,time,os,sys
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));ip=sys.argv[1];procs=[]
env={**os.environ,'DISPLAY':':77','REACHOVER_TEST':'signal=9000','NO_PROXY':'127.0.0.1','no_proxy':'127.0.0.1'}
run=lambda c,**k:procs.append(subprocess.Popen(c,env=env,cwd=R,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL))
try:
  run(['Xvfb',':77','-screen','0','1280x720x24','-extension','MIT-SHM']);run(['node_modules/.bin/peerjs','--host','127.0.0.1','--port','9000','--path','/']);time.sleep(2)
  run(['node_modules/electron/dist/electron','--no-sandbox','--disable-gpu','--remote-debugging-port=9333','.']);time.sleep(5)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp('http://127.0.0.1:9333').contexts[0].pages[0];h.locator('.src').first.click();h.click('#start')
    h.wait_for_function("document.getElementById('status').textContent.startsWith('Bereit')")
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    for mit in (False,True):
      g=b.new_context().new_page()
      g.add_init_script("const a=RTCPeerConnection.prototype.setLocalDescription;const O=RTCPeerConnection;window.RTCPeerConnection=function(c){return new O({...c,iceTransportPolicy:'relay'})};window.RTCPeerConnection.prototype=O.prototype;")
      g.goto('file://'+R+'/web/index.html#signal=9000');t=time.time()
      if mit: g.click('summary');g.fill('[name=url]',ip+':3478');g.fill('[name=user]','test');g.fill('[name=pass]','geheim')
      g.fill('#code',h.inner_text('#code'));g.fill('#name','R');g.click('#go');h.wait_for_selector('#ask:not([hidden])');h.click('#yes')
      try: g.wait_for_selector('#stage:not([hidden])',timeout=40000 if mit else 32000);time.sleep(3);print('mit Ausweichserver' if mit else 'ohne','-> verbunden',round(time.time()-t-3,1),'s |',g.inner_text('#stats'))
      except Exception: 
        print('mit' if mit else 'ohne Ausweichserver','-> nicht verbunden |',g.inner_text('#msg'),'| Hilfe offen:',g.evaluate("document.getElementById('relay').open"));g.screenshot(path='/tmp/noway.png')
      g.close();time.sleep(1)
finally:
  for q in procs[::-1]: q.terminate()
