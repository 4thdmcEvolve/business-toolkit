// Runs the whole site on this computer with a pretend database and pretend AI. No real keys or data.
// Start: node test/server.mjs   Then in another window: python3 test/checks.py
import http from 'http';import fs from 'fs';import path from 'path';
const R=path.resolve(path.dirname(new URL(import.meta.url).pathname),'..');
process.env.KV_REST_API_URL='https://fake.upstash.io';process.env.KV_REST_API_TOKEN='x';process.env.ANTHROPIC_API_KEY='k';
if(!process.env.NOKEY)process.env.TRACKER_ADMIN_KEY='owner-test-key';
const db=new Map(); globalThis.db=db; let aiMode='ok'; const prompts=[],mails=[];
db.set('session:oldcode',JSON.stringify({limit:5,used:1}));
const cmd=([c,...a])=>{c=c.toLowerCase();const k=a[0];switch(c){
case'get':return db.get(k)??null;case'set':db.set(k,String(a[1]));return'OK';case'incr':{const n=Number(db.get(k)||0)+1;db.set(k,String(n));return n}
case'expire':return 1;case'del':{let n=0;a.forEach(x=>n+=db.delete(x));return n}
case'sadd':{const s=db.get(k)||new Set();a.slice(1).forEach(x=>s.add(x));db.set(k,s);return 1}case'srem':db.get(k)?.delete(a[1]);return 1;case'smembers':return[...(db.get(k)||[])];
case'hset':{const h=db.get(k)||new Map();for(let i=1;i<a.length;i+=2)h.set(a[i],String(a[i+1]));db.set(k,h);return 1}case'hget':return db.get(k)?.get(a[1])??null;case'hdel':db.get(k)?.delete(a[1]);return 1;case'hgetall':return[...(db.get(k)||new Map())].flat();
case'hkeys':return[...(db.get(k)||new Map()).keys()];case'scan':return['0',[...db.keys()].filter(x=>x.startsWith('session:'))];case'type':return typeof db.get(k)==='string'?'string':'hash';}throw Error(c)};
const b64=v=>v;
globalThis.fetch=async(u,o)=>{u=String(u);const J=(x,s=200)=>new Response(JSON.stringify(x),{status:s});
 if(u.includes('upstash')){const b=JSON.parse(o.body);if(u.includes('pipeline'))return J(b.map(x=>({result:b64(cmd(x))})));return J({result:b64(cmd(b))})}
 if(u.includes('anthropic')){const p=JSON.parse(o.body);prompts.push(p);if(aiMode==='fail')return J({error:{message:'model not found'}},404);
  const ref=p.messages[0].content.includes('EIGHT PIECES');let t=ref?'```json\n'+JSON.stringify({textVersion:"Hi Sarah, glad we got your hot water back the same day. Know a homeowner with an older water heater? Pass along 423-555-0100, no pressure at all.",emailSubject:"A quick favor, Sarah",emailVersion:"Sarah,\n\nIt was good to get your hot water back & running.",socialPost:"We are looking to meet homeowners.",socialMessage:"Hi Sarah!",verbalScript:"Sarah, quick question.\nIf they say: I can't think of anyone. No problem.",forwardBlurb:"Dana fixed mine the same afternoon.",followUp:"No rush, Sarah."})+'\n```':"## The Short Version\nWe trained the team.\n## Your Numbers\n- Proposals sent: 28\n<script>alert(1)</script>";
  if(p.messages[0].content.includes('review request messages'))t='{"textVersion":"a","emailVersion":"b"}';if(aiMode==='notes')t='## The Short Version\nHi.\n## Next Month\nGo.\n\n## Notes for Brandon\n- Check the date.';if(aiMode==='partial')t='{"textVersion":"x"}';return J({content:[{type:'text',text:t}],stop_reason:'end_turn'})}
 if(u.includes('api.brevo.com')){mails.push(JSON.parse(o.body));return J({},process.env.BREVO_API_KEY==='bad'?401:201)}
 throw Error('net '+u)};
const H={};for(const f of['auth','generate','referral','tracker','checkin','mcp'])H[f]=(await import(R+'/api/'+f+'.js')).default;
http.createServer(async(q,s)=>{const p=q.url.split('?')[0];
 if(p==='/_test'){const c=[];for await(const x of q)c.push(x);const b=JSON.parse(Buffer.concat(c));if(b.ai)aiMode=b.ai;if('brevo'in b){if(b.brevo)process.env.BREVO_API_KEY=b.brevo;else delete process.env.BREVO_API_KEY}if(b.put){const h=db.get(b.put[0])||new Map();h.set(b.put[1],b.put[2]);db.set(b.put[0],h)}s.end(JSON.stringify({mails,prompt:prompts.at(-1),session:db.get('session:'+b.code)}));return}
 const mm=p.match(/^\/mcp\/([\w-]+)$/);if(mm)q.url='/api/mcp?token='+mm[1];
 const m=(mm?'/api/mcp':p).match(/^\/api\/(\w+)$/);
 if(m&&H[m[1]]){const c=[];for await(const x of q)c.push(x);try{q.body=JSON.parse(Buffer.concat(c)||'{}')}catch{q.body={}}s.status=x=>(s.statusCode=x,s);s.json=x=>{s.setHeader('content-type','application/json');s.end(JSON.stringify(x))};return H[m[1]](q,s)}
 const h=p.match(/^\/(toolkit|referral|tracker|checkin)\/?$/);s.setHeader('content-type','text/html');s.end(fs.readFileSync(path.join(R,(h?h[1]:'index')+'.html')))}).listen(+process.env.PORT||4100);
