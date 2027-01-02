import json,urllib.request as u
def P(p,b,k=None):
    r=u.Request('http://localhost:4100'+p,json.dumps(b).encode(),{'Content-Type':'application/json',**({'Authorization':'Bearer '+k} if k else {})})
    try: x=u.urlopen(r); return x.status,json.load(x)
    except u.HTTPError as e: return e.code,json.load(e)
K='owner-test-key'; T=lambda a,**b:P('/api/tracker',{'action':a,**b},K)
def ck(n,c,*x): print('ok  ' if c else 'FAIL',n,*(x if not c else ()))
r=P('/api/auth',{'password':'OldCode'}); ck('old code opens review',r[0]==200 and r[1]['remaining']==4,r)
r=P('/api/auth',{'password':'oldcode','tool':'referral'}); ck('old code blocked from referral',r[0]==403,r)
base=dict(bizName='B',offer='o',idealReferral='i',customerName='Sarah',win='w',contactLink='c',thankYou='$25 off')
r=P('/api/referral',{**base,'password':'oldcode'}); ck('api blocks too',r[0]==403,r)
r=T('saveCode',isNew=True,code='newcode1',limit=2,tools=['referral','review'],label='X'); ck('create code',r[0]==200,r)
P('/_test',{'ai':'partial'}); r=P('/api/referral',{**base,'password':'newcode1'}); s=P('/_test',{'code':'newcode1'})[1]['session']; ck('bad AI not counted',r[0]==500 and json.loads(s)['used']==0,r,s)
P('/_test',{'ai':'fail'}); r=P('/api/referral',{**base,'password':'newcode1'}); ck('AI failure surfaces',r[0]==500,r)
P('/_test',{'ai':'ok'}); r=P('/api/referral',{**base,'password':'newcode1','regulated':True}); ck('referral',r[0]==200 and r[1]['remaining']==1,r)
q=P('/_test',{'code':'newcode1'})[1]; ck('regulated drops incentive', '$25' not in q['prompt']['messages'][0]['content']); ck('tools kept',json.loads(q['session'])['tools']==['review','referral'],q['session'])
r=P('/api/generate',{'password':'newcode1','bizName':'b','customerName':'c','service':'s','platform':'Google'}); s=json.loads(P('/_test',{'code':'newcode1'})[1]['session']); ck('review keeps tools and shares count',r[0]==200 and s=={'limit':2,'used':2,'tools':['review','referral'],'label':'X'},r,s)
r=P('/api/referral',{**base,'password':'newcode1'}); ck('locked',r[0]==403 and r[1].get('locked'),r)
ck('no key refused',P('/api/tracker',{'action':'list'})[0]==401); ck('wrong key',P('/api/tracker',{'action':'list'},'x')[0]==401)
c={'business':'Test <b>Co','start':'2026-11','end':'2027-02','setupFee':1250,'monthlyFee':2000,'regulated':True,'metrics':[{'id':'p','label':'Proposals','unit':'number','better':'up','baseline':25},{'id':'n','label':'No-shows','better':'down','baseline':4}],'leaks':{'conversion':{'active':True,'low':1,'high':2}}}
i=T('saveClient',client=c)[1]['id']
for m,p,n,a,b in(('2026-11',25,5,None,'none'),('2026-12',30,2,5000,'measured')): r=T('saveMonth',id=i,month=m,data={'values':{'p':p,'n':n,'zz':1},'leaks':{'conversion':{'basis':b,'amount':a}},'work':'did'}); ck('month',r[0]==200,r)
s=T('get',id=i)[1]['summary']; ck('math',s['fees']==5250 and s['measured']==5000 and [x['direction'] for x in s['metrics']]==['better','better'] and s['metrics'][0]['pct']==20.0,s)
s=T('get',id=i,upTo='2026-11')[1]['summary']; ck('nov math',s['fees']==3250 and [x['direction'] for x in s['metrics']]==['same','worse'],s)
s=T('get',id=i,upTo='2027-06')[1]['summary']; ck('fees stop at end',s['fees']==9250,s['fees'])
r=T('draftReport',id=i,month='2026-11'); f=P('/_test',{})[1]['prompt']['messages'][0]['content']; ck('nov report excludes dec','5000' not in f and '30' not in f.split('</facts>')[0].split('metrics')[1],r)
ck('draft needs month',T('draftReport',id=i,month='2027-01')[0]==400)
t=T('checkinLink',id=i)[1]['token']; r=P('/api/checkin',{'token':t}); ck('checkin view leaks nothing',r[0]==200 and 'baseline' not in json.dumps(r[1]),r)
r=P('/api/checkin',{'token':t,'month':'2026-12','values':{'p':'31','bad':9},'note':'<img src=x onerror=alert(1)>'}); g=T('get',id=i)[1]; ck('submit waits for review',g['submitted']['2026-12']['values']=={'p':31} and g['months']['2026-12']['values']['p']==30,g['submitted'])
T('checkinLink',id=i,off=True); ck('off link dead',P('/api/checkin',{'token':t})[0]==404)
ck('delete guarded',T('deleteClient',id=i,confirm='no')[0]==400); ck('delete',T('deleteClient',id=i,confirm='Test <b>Co')[0]==200 and T('list')[1]['clients']==[])
# --- numbers, backups and the Claude connector ---
c={'business':'Beta Co','start':'2026-11','end':'2027-02','setupFee':1250,'metrics':[{'id':'p','label':'Proposals','baseline':25},{'id':'q','label':'Meetings'}],'leaks':{'conversion':{'active':True}}}
i=T('saveClient',client=c)[1]['id']; t=T('checkinLink',id=i)[1]['token']
P('/api/checkin',{'token':t,'month':'2026-12','values':{'p':31}})
T('saveMonth',id=i,month='2026-12',data={'values':{'p':31,'q':4},'work':'Two sessions'},usedSubmission=True)
g=T('get',id=i)[1]; ck('client number labelled, mine not',g['months']['2026-12']['reported']==['p'] and [x['latest']['reported'] for x in g['summary']['metrics']]==[True,False],g['months'])
T('saveMonth',id=i,month='2026-12',data={'values':{'p':31,'q':5}}); ck('label survives another save',T('get',id=i)[1]['months']['2026-12']['reported']==['p'])
T('saveMonth',id=i,month='2026-12',data={'values':{'p':40,'q':5},'work':'Two sessions'}); ck('label drops when I change it',T('get',id=i)[1]['months']['2026-12']['reported']==[])
r=T('draftReport',id=i,month='2026-12'); ck('draft flags unknown number',r[0]==200 and '28' in r[1]['check'],r)
r=T('checkReport',id=i,month='2026-12',text='In December 2026 you sent 40 proposals, up 15 from 25, a 60% rise. You saved $1,200.00.'); ck('checker finds only the invented one',r[1]['check']==['1200'],r)
T('saveReport',id=i,month='2026-12',text='Hello',status='final')
B=T('backup')[1]['backup']; ck('backup has data, no links',B['clients'][0]['months']['2026-12']['values']=={'p':40,'q':5} and t not in json.dumps(B),B)
r=T('restore',backup=B); ck('restore never overwrites',r[1]=={'success':True,'added':0,'skipped':1},r)
T('deleteClient',id=i,confirm='Beta Co'); r=T('restore',backup=B); g=T('get',id=i)[1]; ck('restore brings it back',r[1]['added']==1 and g['months']['2026-12']['values']=={'p':40,'q':5} and g['reports']['2026-12']['status']=='final',(r,g))
ck('bad backup refused',T('restore',backup={'x':1})[0]==400)
r=P('/api/generate',{'password':'newcode1','bizName':'b','customerName':'c','service':'s','platform':'Yelp'}); ck('Yelp refused',r[0]==400,r)
def R(t,m,p=None,i=1):
    r=u.Request('http://localhost:4100/mcp/'+t,json.dumps({'jsonrpc':'2.0','method':m,'params':p or {},**({'id':i} if i else {})}).encode(),{'Content-Type':'application/json'})
    try: x=u.urlopen(r); b=x.read(); return x.status,json.loads(b) if b else None
    except u.HTTPError as e: return e.code,None
t=T('setConnector')[1]['token']; C=lambda n,**a:R(t,'tools/call',{'name':n,'arguments':a})[1]['result']
ck('connector hides money','1250' not in C('list_clients')['content'][0]['text'])
C('submit_month',client='beta co',month='2027-01',check_these='s',work='W',numbers={'p':1}); g=T('get',id=i)[1]; ck('connector waits for review','2027-01' in g['drafted'] and '2027-01' not in g['months'])
T('setConnector',off=True); ck('connector turns off',R(t,'ping')[0]==404)
# --- client page ---
import base64
from datetime import date
def V(t,**b): return P('/api/checkin',{'token':t,**b})
c={'business':'Harbor Test Co','contact':'Dana Reed','start':'2026-10','end':'2027-03','signed':'2026-09-28','setupFee':7771,'monthlyFee':8882,'baselineNote':'SECRETBASE','metrics':[{'id':'p','label':'Proposals','baseline':6663,'target':6664}],'leaks':{'conversion':{'active':True,'low':5551,'high':5552}}}
h=T('saveClient',client=c)[1]['id']; o=T('saveClient',client={**c,'business':'Other Co'})[1]['id']; ck('start month required',T('saveClient',client={'business':'X'})[0]==400)
t=T('checkinLink',id=h)[1]['token']; ot=T('checkinLink',id=o)[1]['token']; ck('link is long',len(t)==32)
T('saveMonth',id=h,month='2026-10',data={'values':{'p':4443},'leaks':{'conversion':{'basis':'measured','amount':3332,'note':'SECRETLEAK'}},'work':'SECRETWORK'})
T('saveReport',id=h,month='2026-10',text='## The Short Version\nOctober final.',notes='SECRETNOTE',status='final'); T('saveReport',id=h,month='2026-11',text='SECRETDRAFT',status='draft'); T('saveReport',id=o,month='2026-10',text='SECRETOTHER',status='final')
V(t,month='2026-10',values={'p':1},note='SECRETSENT')
v=V(t)[1]; j=json.dumps(v); ck('client sees only the Final month',[r['month'] for r in v['reports']]==['2026-10'],v['reports'])
ck('nothing private in the reply','SECRET' not in j and not any(n in j for n in('7771','8882','6663','6664','5551','5552','4443','3332')),j)
ck('reply has only the agreed fields',set(v)=={'success','business','term','metrics','months','month','reports','documents','invoices','stage','findings'} and v['findings'] is None and set(v['reports'][0])=={'month','text','finalized'},list(v))
T('saveReport',id=h,month='2026-10',text='SECRETEDIT',status='draft'); ck('editing keeps the last Final',V(t)[1]['reports'][0]['text'].endswith('October final.')); g=T('get',id=h)[1]['reports']['2026-10']; ck('notes kept when not sent',g['notes']=='SECRETNOTE',g)
T('saveReport',id=h,month='2026-10',text='New October.',status='final'); ck('new Final replaces it',V(t)[1]['reports'][0]['text']=='New October.')
T('hideReport',id=h,month='2026-10',hidden=True); a=V(t)[1]['reports']; T('hideReport',id=h,month='2026-10',hidden=False); ck('hide and show',a==[] and len(V(t)[1]['reports'])==1)
for n in('## Notes for Brandon\n- x','**Notes for Brandon:** x','Private notes to Brandon'): ck('notes block Final',T('saveReport',id=h,month='2026-12',text='Hello\n'+n,status='final')[0]==400,n)
P('/_test',{'put':['evolve:reports:'+h,'2026-11',json.dumps({'text':'Old one.\n## Notes for Brandon\nSECRETOLD','status':'final','updatedAt':'2026-12-01T00:00:00Z'})]}); ck('old Final with notes stays hidden','SECRETOLD' not in json.dumps(V(t)[1]) and len(V(t)[1]['reports'])==1); g=T('get',id=h)[1]['reports']['2026-11']; ck('its notes move to the private box',g['text']=='Old one.' and g['notes']=='SECRETOLD' and g['blocked'],g)
P('/_test',{'put':['evolve:reports:'+h,'2026-11',json.dumps({'text':'Old clean.','status':'final','updatedAt':'2026-12-01T00:00:00Z'})]}); r=[x['text'] for x in V(t)[1]['reports']]; ck('old Final shows, newest first',r==['Old clean.','New October.'],r); T('saveReport',id=h,month='2026-11',text='SECRETEDIT2',status='draft'); ck('old Final survives an edit',V(t)[1]['reports'][0]['text']=='Old clean.')
P('/_test',{'ai':'notes'}); r=T('draftReport',id=h,month='2026-10')[1]; P('/_test',{'ai':'ok'}); ck('AI notes split out','Brandon' not in r['text'] and r['notes']=='- Check the date.' and r['text'].endswith('Go.'),r)
pdf=base64.b64encode(b'%PDF-1.4 hello').decode(); r=T('addFile',id=h,kind='Signed contract',name='Contract / 2026',data=pdf); d=V(t)[1]['documents']; ck('document listed',len(d)==1 and d[0]['name']=='Contract 2026',d)
f=V(t,file=d[0]['id']); ck('document opens',f[0]==200 and f[1]['data']==pdf and f[1]['name']=='Contract 2026.pdf',f); ck('not through another client',V(ot,file=d[0]['id'])[0]==404 and V(ot)[1]['documents']==[])
ck('bad files refused',T('addFile',id=h,kind='Plan',name='x',data=base64.b64encode(b'<html>').decode())[0]==400)
ck('bad invoice links refused',all(T('addInvoice',id=h,name='I',url=q)[0]==400 for q in('javascript:alert(1)','http://a.com','x')))
T('addInvoice',id=h,name='Invoice 1',url='https://example.com/pay'); x=[q for q in T('get',id=h)[1]['shared'] if q.get('url')][0]; T('setPaid',id=h,doc=x['id'],paid=True); q=V(t)[1]['invoices']; ck('invoice shows as paid',q[0]['paid'] and q[0]['url']=='https://example.com/pay' and set(q[0])=={'id','name','url','paid','added'},q)
y=date.today(); n=y.year*12+y.month-1; mm=lambda k:'%d-%02d'%(k//12,k%12+1); v=V(t)[1]; want=[mm(k) for k in range(min(n,2027*12+2),2026*12+8,-1)]; ck('months run from the first month',v['months']==want and v['month']==(mm(n-1) if mm(n-1) in want else want[0]),v['months'])
ck('month outside the contract refused',V(t,month='2026-09',values={'p':1})[0]==400)
B=T('backup')[1]['backup']; T('removeShared',id=h,doc=d[0]['id']); ck('removed document is gone',V(t,file=d[0]['id'])[0]==404)
T('deleteClient',id=h,confirm='Harbor Test Co'); ck('deleted client link dead',V(t)[0]==404); T('restore',backup=B); t2=T('checkinLink',id=h)[1]['token']; v=V(t2)[1]; ck('restore keeps Finals, notes and invoices',len(v['reports'])==2 and len(v['invoices'])==1 and v['term']['signed']=='2026-09-28' and v['reports'][0]['text']=='Old clean.',v)
t3=T('checkinLink',id=h)[1]['token']; ck('replaced link dies, new one works',V(t2)[0]==404 and V(t3)[0]==200); T('checkinLink',id=h,off=True); ck('turned off link dies',V(t3)[0]==404)
# --- Begin stage ---
c={'stage':'begin','business':'Begin Test Co','contact':'Lee Park','start':'2026-10','setupFee':7771,'metrics':[{'id':'p','label':'SECRETMETRIC','baseline':6663}],'leaks':{'conversion':{'active':True,'low':9216,'high':15360},'retention':{'active':True,'low':4320,'high':4320},'trust_visibility':{'active':True},'pricing_margin':{'active':False,'low':1111,'high':2222}}}
h=T('saveClient',client=c)[1]['id']; t=T('checkinLink',id=h)[1]['token']; v=V(t)[1]; j=json.dumps(v)
ck('Begin client sees no numbers until shared',v['stage']=='begin' and v['findings'] is None and '9216' not in j and 'SECRET' not in j and v['months']==[] and v['reports']==[],v)
ck('Begin client cannot send months',V(t,month='2026-10',values={'p':1})[0]==400)
T('shareFindings',id=h); f=V(t)[1]['findings']; ck('shared findings add up',f['low']==13536 and f['high']==19680 and [x['label'] for x in f['items']]==['Conversion','Retention','Trust and Visibility'] and f['items'][2]['low'] is None,f); ck('inactive category and fee stay private',not any(n in json.dumps(V(t)[1]) for n in('1111','2222','7771')))
g=T('get',id=h)[1]['client']; g['leaks']['conversion']['high']=99999; T('saveClient',id=h,client=g); ck('edits wait for a new share',V(t)[1]['findings']['high']==19680); T('shareFindings',id=h); ck('new share shows',V(t)[1]['findings']['high']==104319)
T('addFile',id=h,kind='Begin findings',name='Findings',data=pdf); g=T('get',id=h)[1]['client']; g['stage']='evolve'; g['end']='2027-03'; T('saveClient',id=h,client=g); v=V(t)[1]; ck('moving to Evolve keeps link, findings and files',v['stage']=='evolve' and v['findings']['high']==104319 and len(v['documents'])==1 and '2026-10' in v['months'] and len(v['metrics'])==1,v)
B=T('backup')[1]['backup']; T('deleteClient',id=h,confirm='Begin Test Co'); T('restore',backup=B); t=T('checkinLink',id=h)[1]['token']; ck('restore keeps shared findings',V(t)[1]['findings']['high']==104319)
T('shareFindings',id=h,off=True); ck('findings can be hidden',V(t)[1]['findings'] is None); ck('older clients count as Evolve',V(T('checkinLink',id=o)[1]['token'])[1]['stage']=='evolve')
# --- client activity ---
def W(i): return T('get',id=i)[1]['views']
h=T('saveClient',client={'business':'Activity Test Co','start':'2026-10'})[1]['id']; T('saveReport',id=h,month='2026-10',text='Hi.',status='final'); T('saveReport',id=h,month='2026-11',text='Draft.',status='draft')
T('addFile',id=h,kind='Plan',name='Plan',data=pdf); T('addInvoice',id=h,name='Inv',url='https://example.com/p'); t=T('checkinLink',id=h)[1]['token']
row=lambda:[x for x in T('list')[1]['clients'] if x['id']==h][0]
ck('nothing opened at first',W(h)=={} and row()['opened'] is None and row()['linkAt'])
V(t,own=True); ck('own visits are not counted',W(h)=={}); V(t); V(t); w=W(h); ck('opens are recorded, repeats count once',w['open']['n']==1 and row()['opened']==w['open']['last'],w)
v=V(t)[1]; V(t,seen='report',key='2026-10'); V(t,seen='report',key='2026-11'); V(t,file=v['documents'][0]['id']); V(t,seen='invoice',key=v['invoices'][0]['id']); V(t,seen='findings'); V(t,seen='invoice',key='nope1234'); V(t,seen='x',key='y')
ck('reports, files and invoices are recorded, nothing else',sorted(W(h))==sorted(['open','report:2026-10','file:'+v['documents'][0]['id'],'invoice:'+v['invoices'][0]['id']]),list(W(h))); ck('client reply has no activity in it','views' not in v and 'first' not in json.dumps(v))
old=json.dumps({'n':1,'first':'2026-12-01T00:00:00.000Z','last':'2026-12-01T00:00:00.000Z'}); P('/_test',{'put':['evolve:views:'+h,'open',old]}); V(t); w=W(h)['open']; ck('later visit counts again',w['n']==2 and w['first'].startswith('2026-12-01'),w)
M=lambda:P('/_test',{})[1]['mails']
ck('no alert without a key',M()==[]); P('/_test',{'brevo':'good'}); V(t); V(t); e=M(); ck('one alert, to Brandon only, without the link',len(e)==1 and e[0]['to']==[{'email':'brandon@4thdmc.com'}] and t not in json.dumps(e) and 'Activity Test Co opened' in e[0]['subject'],e)
t=T('checkinLink',id=h)[1]['token']; V(t); ck('a new link alerts again and counts again',len(M())==2 and W(h)['open']['n']==3); P('/_test',{'brevo':'bad'}); t=T('checkinLink',id=h)[1]['token']; ck('a failed alert never breaks the page',V(t)[0]==200); P('/_test',{'brevo':''})
g=T('get',id=h)[1]['client']; T('saveClient',id=h,client=g); ck('saving setup keeps the link date',row()['linkAt'] and V(t)[0]==200); T('deleteClient',id=h,confirm='Activity Test Co')
for _ in range(20): P('/api/auth',{'password':'wrong'})
ck('code guessing blocked',P('/api/auth',{'password':'oldcode'})[0]==429)
for _ in range(9): P('/api/tracker',{'action':'list'},'bad')
ck('lockout',P('/api/tracker',{'action':'list'},K)[0]==429)
