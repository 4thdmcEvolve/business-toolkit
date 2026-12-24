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
for _ in range(20): P('/api/auth',{'password':'wrong'})
ck('code guessing blocked',P('/api/auth',{'password':'oldcode'})[0]==429)
for _ in range(9): P('/api/tracker',{'action':'list'},'bad')
ck('lockout',P('/api/tracker',{'action':'list'},K)[0]==429)
