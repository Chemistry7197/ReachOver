# Leistungstest-Ablauf und Fortsetzen nach Neustart
import subprocess,time,os,json,tempfile
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));procs=[]
env={**os.environ,'DISPLAY':':79','REACHOVER_TEST':'signal=9002','NO_PROXY':'127.0.0.1','no_proxy':'127.0.0.1'}
run=lambda c,**k:procs.append(subprocess.Popen(c,env=env,cwd=R,stdout=open('/tmp/tempo.log','a'),stderr=subprocess.STDOUT)) or procs[-1]
open('/tmp/tempo.log','w').close()
try:
  run(['Xvfb',':79','-screen','0','1920x1080x24','-extension','MIT-SHM']);run(['node','test/briefkasten.mjs','9002']);time.sleep(2)
  ud=tempfile.mkdtemp();A=['node_modules/electron/dist/electron','--no-sandbox','--disable-gpu','--remote-debugging-port=9335','--user-data-dir='+ud,'.'];k=run(A);time.sleep(5)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp('http://127.0.0.1:9335').contexts[0].pages[0];h.wait_for_selector('.src');h.screenshot(path='/tmp/t0.png');t=time.time();h.click('#tempo-go')
    time.sleep(4);h.screenshot(path='/tmp/t1.png');subprocess.run(['import','-window','root','/tmp/t1root.png'],env=env) if os.path.exists('/usr/bin/import') else None
    try: h.wait_for_function("document.getElementById('tempo').hidden",timeout=90000);print('fertig nach',round(time.time()-t),'s:',h.inner_text('#tempo-r'));h.screenshot(path='/tmp/t2.png')
    except Exception as e: print('Fenster weg (Neustart?)',str(e)[:80])
  J=json.load(open(ud+'/tempo.json'));print('gewählt',J['use'],'| Dauer',round(J['at']/1000-t),'s');[print('  ',a) for a in J['all']]
  subprocess.run(['pkill','-f',ud]);time.sleep(2)
  # Fortsetzen
  run(A+['--weiter=screen:379:0']);time.sleep(5)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp('http://127.0.0.1:9335').contexts[0].pages[0];time.sleep(3);print('Quellen',h.locator('.src').evaluate_all('a=>a.map(x=>x.dataset.id)'),'| Status:',h.inner_text('#status'),'|',h.inner_text('#error'))
    i=h.locator('.src').first.get_attribute('data-id')
  subprocess.run(['pkill','-f',ud]);time.sleep(2);run(A+['--weiter='+i]);time.sleep(6)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp('http://127.0.0.1:9335').contexts[0].pages[0];time.sleep(3);print('Fortgesetzt | Status:',h.inner_text('#status'),'|',h.inner_text('#error'),'| Bilder:',h.evaluate('1'))
finally:
  subprocess.run(['pkill','-f',ud])
  for q in procs[::-1]: q.terminate()
