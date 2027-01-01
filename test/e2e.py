import subprocess,time,os,json,struct,sys
from playwright.sync_api import sync_playwright
R=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));D=':77';procs=[]
env={**os.environ,'DISPLAY':D,'REACHOVER_TEST':'signal=9000','NO_PROXY':'127.0.0.1,localhost','no_proxy':'127.0.0.1,localhost'}
def run(c,**k): p=subprocess.Popen(c,env=env,cwd=R,**k);procs.append(p);return p
log=open('/tmp/el.log','w+')
try:
  run(['Xvfb',D,'-screen','0','1280x720x24','-extension','MIT-SHM']);run(['node','test/briefkasten.mjs','9000'],stdout=subprocess.DEVNULL);time.sleep(2)
  run(['node_modules/electron/dist/electron','--no-sandbox','--disable-gpu','--remote-debugging-port=9333','.'],stdout=log,stderr=subprocess.STDOUT);time.sleep(5)
  with sync_playwright() as p:
    h=p.chromium.connect_over_cdp('http://127.0.0.1:9333').contexts[0].pages[0]
    errs=[];h.on('pageerror',lambda e:errs.append('H '+str(e)));h.on('console',lambda m:errs.append('H '+m.text) if m.type in('error','warning') else None)
    h.wait_for_selector('.src');time.sleep(.5);print('Quellen',h.locator('.src span').all_inner_texts())
    h.locator('.src').first.click();h.screenshot(path='/tmp/h1.png');h.click('#start');
    h.wait_for_function("document.getElementById('status').textContent.startsWith('Bereit')",timeout=15000);code=h.inner_text('#code');print('Code',code)
    b=p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--autoplay-policy=no-user-gesture-required'])
    def guest(**k):
      c=b.new_context(**k);g=c.new_page();g.on('pageerror',lambda e:errs.append('G '+str(e)));g.on('console',lambda m:errs.append('G '+m.text) if m.type=='error' else None)
      g.goto('file://'+R+'/web/index.html#signal=9000');return g
    def join(g,cd,n='Max'):
      g.fill('#code',cd);g.fill('#name',n);g.click('#go') if not g.evaluate("document.body.classList.contains('touch')") else g.tap('#go')
    k_touch=False
    g=guest(viewport={'width':1280,'height':720});g.screenshot(path='/tmp/g1.png')
    join(g,'AAAA-2222');g.wait_for_function("document.getElementById('msg').className=='err'",timeout=20000);print('falscher Code:',g.inner_text('#msg'))
    gx=guest();join(gx,code,'Weg');h.wait_for_selector('#ask:not([hidden])');gx.evaluate("WebSocket.prototype.send=()=>{}");gx.close() # verschwindet ohne Abschied
    t=time.time();join(g,code);h.wait_for_function("document.getElementById('who').textContent=='Max'&&!document.getElementById('ask').hidden",timeout=15000);print('Nachrücken nach s',round(time.time()-t,1));h.screenshot(path='/tmp/h2.png')
    h.click('#no');g.wait_for_function("document.getElementById('msg').textContent.includes('abgelehnt')");print('ablehnen ok');time.sleep(15.5)
    join(g,code);h.wait_for_selector('#ask:not([hidden])');h.click('#yes')
    g.wait_for_selector('#stage:not([hidden])',timeout=20000);print('verbunden')
    g2=guest();join(g2,code,'Zweiter');g2.wait_for_function("document.getElementById('msg').textContent.includes('schon jemand')");print('zweiter Gast abgewiesen')
    clk=run(['node_modules/electron/dist/electron','--no-sandbox','--window-position=0,0','--kiosk','file://'+R+'/test/clock.html'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL) if 0 else None
    c2=p.chromium.launch(executable_path='/usr/bin/google-chrome',headless=False,env=env,args=['--no-sandbox','--kiosk','--window-position=0,0','--window-size=1280,720'])
    cp=c2.new_page(no_viewport=True);cp.goto('file://'+R+'/test/clock.html');time.sleep(7)
    lat=g.evaluate("""()=>new Promise(res=>{const v=document.getElementById('video'),c=document.createElement('canvas');c.width=1280;c.height=720;const x=c.getContext('2d',{willReadFrequently:true});const o=[];
      const W=v.videoWidth,H=v.videoHeight;
      const f=()=>{const now=Date.now()%65536;x.drawImage(v,0,0,1280,720);let t=0,ok=true;for(let i=0;i<16;i++){const p=x.getImageData(i*80+40,350,1,1).data[0];if(p>70&&p<185)ok=false;if(p>127)t|=1<<i}
      if(ok)o.push((now-t+65536)%65536);if(o.length<200)v.requestVideoFrameCallback(f);else{o.sort((a,b)=>a-b);res({median:o[100],p95:o[190],W,H})}};v.requestVideoFrameCallback(f);setTimeout(()=>res({n:o.length,o:o.slice(0,20),W,H}),20000)})""")
    print('Verbunden nach ms',g.evaluate('window.reachConnectMs'));print('Bild-Verzögerung ms',lat);print(json.dumps(g.evaluate('window.reachStats')))
    g.screenshot(path='/tmp/g2.png')
    # Eingaben
    def inputs(): log.flush();return [bytes.fromhex(l.split()[1]) for l in open('/tmp/el.log') if l.startswith('INPUT ')]
    n=len(inputs());g.mouse.move(600,400);g.mouse.down();g.mouse.up();time.sleep(.8);print('Maus gefangen',g.evaluate("document.pointerLockElement?.id"))
    for i in range(1,51): g.mouse.move(600+i*4,400-i*2)
    g.keyboard.down('w');time.sleep(.2);g.keyboard.up('w');g.mouse.down();g.mouse.up();g.mouse.wheel(0,100);time.sleep(.6)
    I=inputs()[n:];mv=[struct.unpack_from('<ii',b,8) for b in I if b[0]==0 and struct.unpack_from('<I',b,20)[0]==1]
    print('Bewegung Summe',sum(m[0] for m in mv),sum(m[1] for m in mv),'in',len(mv),'Paketen; Rest',[(b[0],b[10] if b[0] else struct.unpack_from('<i',b,16)[0],hex(struct.unpack_from('<I',b,12 if b[0] else 20)[0])) for b in I if not(b[0]==0 and b[20]==1 and b[21]==0)])
    g.keyboard.down('a');time.sleep(.2);n=len(inputs())
    h.uncheck('#ctl');time.sleep(.5);print('nach Steuerung aus:',[hex(struct.unpack_from('<I',b,12)[0]) for b in inputs()[n:]],'| Gast sieht:',g.inner_text('#info'))
    n=len(inputs());g.keyboard.down('d');time.sleep(.3);print('durchgekommen ohne Erlaubnis:',len(inputs())-n)
    h.check('#ctl');time.sleep(1.5);h.screenshot(path='/tmp/h3.png')
    h.click('#kick');g.wait_for_selector('#joinview:not([hidden])');print('getrennt:',g.inner_text('#msg'))
    # Handy
    k_touch=True;m=guest(**{k:v for k,v in p.devices['Pixel 7 landscape'].items() if k!='default_browser_type'});join(m,code,'Handy')
    h.wait_for_selector('#ask:not([hidden])');h.click('#yes');m.wait_for_selector('#stage:not([hidden])',timeout=20000);time.sleep(3);m.screenshot(path='/tmp/m1.png')
    n=len(inputs());m.locator('.tb',has_text='Sprung').dispatch_event('pointerdown',{'pointerId':1,'pointerType':'touch'}) if 0 else m.locator('.tb',has_text='Sprung').tap();time.sleep(.4);print('Touch Sprung',[(b[10],b[12]) for b in inputs()[n:]])
    bb=m.locator('#pad').bounding_box();cd=m.context.new_cdp_session(m);n=len(inputs())
    sb=m.locator('.stick').bounding_box();cx,cy=sb['x']+68,sb['y']+68
    cd.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':cx,'y':cy,'id':1}]});cd.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':cx,'y':cy-50,'id':1}]});time.sleep(.2)
    cd.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':cx,'y':cy-50,'id':1},{'x':450,'y':120,'id':2}]});cd.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':cx,'y':cy-50,'id':1},{'x':500,'y':120,'id':2}]});time.sleep(.2)
    cd.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});time.sleep(.4)
    print('Touch laufen+umsehen',[(b[0],b[10] if b[0] else struct.unpack_from('<i',b,8)[0],b[12] if b[0] else '') for b in inputs()[n:]])
    m.evaluate("document.getElementById('kind').value='race';document.getElementById('kind').dispatchEvent(new Event('change'))");time.sleep(.3);m.screenshot(path='/tmp/m_race.png')
    n=len(inputs());gb=m.locator('.gas').bounding_box();wb=m.locator('.wheel').bounding_box();gx,gy=gb['x']+40,gb['y']+60;wx,wy=wb['x']+wb['width']/2,wb['y']+50
    T=lambda t,pts:cd.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':pts})
    G={'x':gx,'y':gy,'id':1};T('touchStart',[G]);T('touchStart',[G,{'x':wx,'y':wy,'id':2}]);T('touchMove',[G,{'x':wx+wb['width']*.14,'y':wy,'id':2}]);time.sleep(1);m.screenshot(path='/tmp/m_race2.png');half=inputs()[n:]
    T('touchMove',[G,{'x':wx-wb['width']*.4,'y':wy,'id':2}]);time.sleep(.5);full=inputs()[n+len(half):];T('touchEnd',[]);time.sleep(.3)
    c=lambda L,k,u:sum(1 for b in L if b[0]==1 and b[10]==k and bool(b[12]&2)==u)
    print('Forza: Gas gedrückt',c(half,0x11,False),'| leicht rechts: D getippt',c(half,0x20,False),'x pro s | voll links: A',c(full,0x1e,False),'x gedrückt, D los | am Ende alles los:',c(inputs()[n:],0x11,True)==1 and c(inputs()[n:],0x1e,True)==c(inputs()[n:],0x1e,False) and c(inputs()[n:],0x20,True)==c(inputs()[n:],0x20,False))
    for k in('walk','jump','shooter'): m.evaluate(f"document.getElementById('kind').value='{k}';document.getElementById('kind').dispatchEvent(new Event('change'))");time.sleep(.2);m.screenshot(path=f'/tmp/m_{k}.png')
    m.locator('#quick').tap();time.sleep(.3);n=len(inputs());vb=m.locator('#video').bounding_box();m.touchscreen.tap(vb['x']+vb['width']/2,vb['y']+vb['height']/2);time.sleep(.4);print('Menü antippen: Klick',[(b[0],hex(b[20]|b[21]<<8)) for b in inputs()[n:]]);m.screenshot(path='/tmp/m_menu.png');m.locator('#quick').tap()
    # Optionen-Menü und Tasten verschieben
    m.evaluate("document.getElementById('kind').value='race';document.getElementById('kind').dispatchEvent(new Event('change'))")
    m.locator('#menu').tap();time.sleep(.4);m.screenshot(path='/tmp/m_opt.png');m.locator('#edit').tap();time.sleep(.3)
    g0=m.locator('.gas').bounding_box();T('touchStart',[{'x':g0['x']+40,'y':g0['y']+60,'id':1}]);T('touchMove',[{'x':g0['x']-20,'y':g0['y']+30,'id':1}]);n=len(inputs());T('touchEnd',[]);time.sleep(.2);m.screenshot(path='/tmp/m_edit.png');m.locator('#done').tap();time.sleep(.2)
    g1=m.locator('.gas').bounding_box();print('Gas verschoben um',round(g1['x']-g0['x']),round(g1['y']-g0['y']),'| dabei gedrückt:',len(inputs())-n)
    # Gerät merken: trennen, mit Merken verbinden, danach ohne Nachfrage
    h.click('#kick');m.wait_for_selector('#joinview:not([hidden])');join(m,code,'Handy');h.wait_for_selector('#ask:not([hidden])');h.check('#keep');h.screenshot(path='/tmp/h_ask.png');h.click('#yes');m.wait_for_selector('#stage:not([hidden])',timeout=20000);time.sleep(1)
    h.click('#kick');m.wait_for_selector('#joinview:not([hidden])');time.sleep(.6);h.screenshot(path='/tmp/h_qr.png');t=time.time();m.reload();print('Code nach Neuladen noch da:',m.input_value('#code'));m.tap('#go');m.wait_for_selector('#stage:not([hidden])',timeout=20000);print('gemerkt: ohne Nachfrage verbunden in s',round(time.time()-t,1),'| Frage sichtbar:',h.is_visible('#ask'))
    # Fremder mit geklauter Kennung, aber ohne Schlüssel
    h.click('#kick');m.wait_for_selector('#joinview:not([hidden])');idk=m.evaluate("Object.values(JSON.parse(localStorage['ro-keys']))[0].id")
    x=guest(viewport={'width':900,'height':600});k_touch=False;x.evaluate("([c,i])=>localStorage.setItem('ro-keys',JSON.stringify({[c]:{id:i,key:'ab'.repeat(32)}}))",[code.replace('-',''),idk]);join(x,code,'Dieb');time.sleep(4);print('Dieb mit Kennung:',x.inner_text('#msg')[:60],'| Bild:',x.is_visible('#stage'),'| Host:',h.inner_text('#status')[:50]);x.close()
    # Controller am Gast
    k_touch=True;m.evaluate("window.fake={connected:true,id:'Testpad',axes:[0,0,0,0],buttons:Array.from({length:17},()=>({value:0,pressed:false}))};navigator.getGamepads=()=>[window.fake]");m.tap('#go');m.wait_for_selector('#stage:not([hidden])',timeout=20000);time.sleep(1);n=len(inputs());m.evaluate("fake.buttons[7].value=1;fake.axes[0]=-1");time.sleep(.5);m.evaluate("fake.buttons[7].value=0;fake.axes[0]=0");time.sleep(.3);print('Controller im Rennen:',[(b[10],'los' if b[12]&2 else 'an') for b in inputs()[n:]],'| Touch-Tasten ausgeblendet:',not m.is_visible('#pad'));m.evaluate("fake.connected=false")
    # Abriss: gemerktes Gerät kommt von selbst zurück
    # Panik-Kürzel
    subprocess.run(['xdotool','key','ctrl+alt+x'],env=env);time.sleep(1.5);print('Not-Stopp:',h.inner_text('#error'),'|',m.inner_text('#msg'))
    print('Fehler',errs)

finally:
  for q in procs[::-1]: q.terminate()
