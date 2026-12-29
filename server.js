'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new DatabaseSync(process.env.DB_FILE || path.join(DATA_DIR, 'socialboost.sqlite'));
db.exec(`PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS businesses(id TEXT PRIMARY KEY, owner_id TEXT REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, category TEXT NOT NULL, city TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '', image TEXT NOT NULL DEFAULT '', featured INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', price REAL NOT NULL DEFAULT 0, image TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS promotions(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', cta TEXT NOT NULL DEFAULT 'Learn more', budget REAL NOT NULL DEFAULT 0, location TEXT NOT NULL DEFAULT '', status TEXT NOT NULL CHECK(status IN ('draft','published')), ends_at TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, promotion_id TEXT REFERENCES promotions(id) ON DELETE SET NULL, kind TEXT NOT NULL CHECK(kind IN ('impression','click','enquiry')), created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS saved_businesses(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(user_id,business_id));
CREATE TABLE IF NOT EXISTS enquiries(id TEXT PRIMARY KEY, business_id TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
CREATE INDEX IF NOT EXISTS events_business_kind ON events(business_id,kind);
CREATE INDEX IF NOT EXISTS promotions_business_status ON promotions(business_id,status);`);
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const passHash = (password, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
function validPassword(password, stored) {
  try { const [salt, hash] = stored.split(':'); const actual = crypto.scryptSync(password, salt, 64); return crypto.timingSafeEqual(actual, Buffer.from(hash, 'hex')); } catch { return false; }
}
function seed() {
  // Clean fictitious records created by the earlier prototype build.
  for (const businessId of ['biz-adunni','biz-thirdwave','biz-kora','biz-ayaskin']) {
    db.prepare('DELETE FROM businesses WHERE id=?').run(businessId);
  }
  db.prepare('DELETE FROM users WHERE email=?').run('demo@socialboost.local');
}

seed();
const MIME = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png'};
const send = (res, status, data, headers={}) => { res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin',...headers}); res.end(JSON.stringify(data)); };
const fail = (res,status,message) => send(res,status,{error:message});
function readBody(req) { return new Promise((resolve,reject)=>{ let text=''; req.on('data',c=>{text+=c; if(text.length>1_000_000){reject(new Error('Request body too large')); req.destroy();}}); req.on('end',()=>{try{resolve(text?JSON.parse(text):{});}catch{reject(new Error('Invalid JSON body'));}}); req.on('error',reject); }); }
function cookie(req,name) { const part=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'=')); return part?decodeURIComponent(part.slice(name.length+1)):''; }
function currentUser(req) { const token=cookie(req,'sb_session'); if(!token) return null; const row=db.prepare('SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?').get(crypto.createHash('sha256').update(token).digest('hex'),now()); return row||null; }
const setSession = (res,userId) => { const token=crypto.randomBytes(32).toString('hex'); db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'),userId,new Date(Date.now()+7*86400000).toISOString()); res.setHeader('Set-Cookie',`sb_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800${process.env.NODE_ENV==='production'?'; Secure':''}`); };
const ownedBusiness = (userId,businessId) => db.prepare('SELECT * FROM businesses WHERE id=? AND owner_id=?').get(businessId,userId);
const trim = (x,max=500) => typeof x==='string'?x.trim().slice(0,max):'';
const rate = new Map();
const eventRate = new Map();
async function api(req,res,url) {
  const method=req.method, p=url.pathname;
  if (method==='GET' && p==='/api/health') return send(res,200,{ok:true,app:'SocialBoost',database:'sqlite'});
  if (method==='POST' && (p==='/api/login'||p==='/api/signup')) {
    const ip=req.socket.remoteAddress||'local'; const n=rate.get(ip)||{count:0,start:Date.now()}; if(Date.now()-n.start>60000){n.count=0;n.start=Date.now();} n.count++; rate.set(ip,n); if(n.count>12) return fail(res,429,'Please wait a minute and try again.');
    const b=await readBody(req), email=trim(b.email,200).toLowerCase(), password=typeof b.password==='string'?b.password:'';
    if(p==='/api/signup') { const name=trim(b.name,80); if(!name||!/^\S+@\S+\.\S+$/.test(email)||password.length<10) return fail(res,400,'Enter a name, valid email and password of at least 10 characters.'); if(db.prepare('SELECT id FROM users WHERE email=?').get(email)) return fail(res,409,'That email is already registered.'); const uid=id(); db.prepare('INSERT INTO users(id,name,email,password_hash) VALUES(?,?,?,?)').run(uid,name,email,passHash(password)); setSession(res,uid); return send(res,201,{user:{id:uid,name,email}}); }
    const user=db.prepare('SELECT * FROM users WHERE email=?').get(email); if(!user||!validPassword(password,user.password_hash)) return fail(res,401,'Email or password did not match.'); setSession(res,user.id); return send(res,200,{user:{id:user.id,name:user.name,email:user.email}});
  }
  if (method==='POST' && p==='/api/logout') { const token=cookie(req,'sb_session'); if(token) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(crypto.createHash('sha256').update(token).digest('hex')); res.setHeader('Set-Cookie','sb_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'); return send(res,200,{ok:true}); }
  const user=currentUser(req);
  if(method==='GET'&&p==='/api/me') return user?send(res,200,{user}):fail(res,401,'Sign in to continue.');
  if(method==='GET'&&/^\/api\/businesses\/[^/]+$/.test(p)) { const bid=p.split('/').pop(), business=db.prepare(`SELECT b.id,b.name,b.category,b.city,b.description,b.phone,b.email,b.website,b.image,(SELECT COUNT(*) FROM products p WHERE p.business_id=b.id) product_count FROM businesses b WHERE b.id=?`).get(bid); if(!business) return fail(res,404,'Business not found.'); const products=db.prepare('SELECT id,name,description,price,image FROM products WHERE business_id=? ORDER BY name').all(bid); return send(res,200,{business,products}); }
  if(method==='GET'&&p==='/api/businesses') {
    const q=trim(url.searchParams.get('q')||'',100).toLowerCase(), category=trim(url.searchParams.get('category')||'',80);
    let rows=db.prepare(`SELECT b.id,b.name,b.category,b.city,b.description,b.phone,b.email,b.website,b.image,b.featured,(SELECT COUNT(*) FROM products p WHERE p.business_id=b.id) product_count,CASE WHEN b.owner_id=? THEN 1 ELSE 0 END is_mine,CASE WHEN EXISTS(SELECT 1 FROM saved_businesses s WHERE s.user_id=? AND s.business_id=b.id) THEN 1 ELSE 0 END saved FROM businesses b WHERE (?='' OR lower(b.name||' '||b.category||' '||b.city) LIKE ?) AND (?='' OR b.category=?) ORDER BY b.featured DESC,b.name`).all(user?.id||'',user?.id||'',q,`%${q}%`,category,category);
    return send(res,200,{businesses:rows});
  }
  if(method==='GET'&&p==='/api/discover-promotions') { const rows=db.prepare(`SELECT p.id,p.business_id,p.title,p.description,p.cta,p.location,p.ends_at,b.name business_name,b.category,b.city,b.image FROM promotions p JOIN businesses b ON b.id=p.business_id WHERE p.status='published' AND (p.ends_at IS NULL OR p.ends_at>=date('now')) ORDER BY p.created_at DESC`).all(); return send(res,200,{promotions:rows}); }
  if(method==='POST'&&p==='/api/enquiries') { const b=await readBody(req), businessId=trim(b.businessId,80), name=trim(b.name,80), email=trim(b.email,200).toLowerCase(), message=trim(b.message,1500); if(!db.prepare('SELECT id FROM businesses WHERE id=?').get(businessId)||!name||!/^\S+@\S+\.\S+$/.test(email)||message.length<4) return fail(res,400,'Add your name, a valid email and a message.'); db.prepare('INSERT INTO enquiries(id,business_id,name,email,message) VALUES(?,?,?,?,?)').run(id(),businessId,name,email,message); db.prepare('INSERT INTO events(id,business_id,kind,created_at) VALUES(?,?,?,?)').run(id(),businessId,'enquiry',now()); return send(res,201,{ok:true,message:'Enquiry sent to the business.'}); }
  if(method==='POST'&&p==='/api/events') { const ip=req.socket.remoteAddress||'local', record=eventRate.get(ip)||{count:0,start:Date.now()}; if(Date.now()-record.start>60000){record.count=0;record.start=Date.now();} if(++record.count>240){eventRate.set(ip,record);return fail(res,429,'Interaction rate limit reached.');} eventRate.set(ip,record); const b=await readBody(req), businessId=trim(b.businessId,80); if(!['impression','click'].includes(b.kind)||!db.prepare('SELECT id FROM businesses WHERE id=?').get(businessId)) return fail(res,400,'Invalid interaction.'); const promo=b.promotionId?db.prepare('SELECT id FROM promotions WHERE id=? AND business_id=?').get(trim(b.promotionId,80),businessId):null; db.prepare('INSERT INTO events(id,business_id,promotion_id,kind,created_at) VALUES(?,?,?,?,?)').run(id(),businessId,promo?.id||null,b.kind,now()); return send(res,201,{ok:true}); }
  if(!user) return fail(res,401,'Sign in to continue.');
  if(method==='GET'&&p==='/api/dashboard') {
    const business=db.prepare('SELECT b.*,(SELECT COUNT(*) FROM products p WHERE p.business_id=b.id) product_count FROM businesses b WHERE owner_id=? ORDER BY created_at LIMIT 1').get(user.id);
    if(!business) return send(res,200,{business:null,stats:{impressions:0,clicks:0,enquiries:0,active:0},promotions:[]});
    const stats={}; for(const kind of ['impression','click','enquiry']) stats[kind==='impression'?'impressions':kind==='click'?'clicks':'enquiries']=db.prepare('SELECT COUNT(*) n FROM events WHERE business_id=? AND kind=?').get(business.id,kind).n;
    stats.active=db.prepare("SELECT COUNT(*) n FROM promotions WHERE business_id=? AND status='published'").get(business.id).n;
    const promotions=db.prepare(`SELECT p.*,(SELECT COUNT(*) FROM events e WHERE e.promotion_id=p.id AND e.kind='impression') impressions,(SELECT COUNT(*) FROM events e WHERE e.promotion_id=p.id AND e.kind='click') clicks FROM promotions p WHERE p.business_id=? ORDER BY p.created_at DESC LIMIT 5`).all(business.id);
    return send(res,200,{business,stats,promotions});
  }
  if(method==='GET'&&p==='/api/promotions') { const rows=db.prepare(`SELECT p.*,(SELECT COUNT(*) FROM events e WHERE e.promotion_id=p.id AND e.kind='impression') impressions,(SELECT COUNT(*) FROM events e WHERE e.promotion_id=p.id AND e.kind='click') clicks FROM promotions p JOIN businesses b ON b.id=p.business_id WHERE b.owner_id=? ORDER BY p.created_at DESC`).all(user.id); return send(res,200,{promotions:rows}); }
  if(method==='GET'&&p==='/api/products') { const business=ownedBusiness(user.id,trim(url.searchParams.get('businessId')||'',80)); if(!business) return fail(res,404,'Business not found.'); return send(res,200,{products:db.prepare('SELECT * FROM products WHERE business_id=? ORDER BY name').all(business.id)}); }
  if(method==='POST'&&p==='/api/products') { const b=await readBody(req), business=ownedBusiness(user.id,trim(b.businessId,80)), name=trim(b.name,120), description=trim(b.description,500), price=Number(b.price)||0, image=trim(b.image,500); if(!business||name.length<2||price<0) return fail(res,400,'Choose your business, enter a product name and a valid price.'); if(image&&!/^https:\/\//i.test(image)) return fail(res,400,'Product image must use an https URL.'); const pid=id(); db.prepare('INSERT INTO products(id,business_id,name,description,price,image) VALUES(?,?,?,?,?,?)').run(pid,business.id,name,description,price,image); return send(res,201,{product:db.prepare('SELECT * FROM products WHERE id=?').get(pid)}); }
  if(method==='POST'&&p==='/api/businesses') { const b=await readBody(req), name=trim(b.name,100), category=trim(b.category,80), city=trim(b.city,80), description=trim(b.description,800), image=trim(b.image,500); if(name.length<2||!category||!city) return fail(res,400,'Business name, category and city are required.'); if(image&&!/^https:\/\//i.test(image)) return fail(res,400,'Cover image must use an https URL.'); const bid=id(); db.prepare('INSERT INTO businesses(id,owner_id,name,category,city,description,phone,email,website,image) VALUES(?,?,?,?,?,?,?,?,?,?)').run(bid,user.id,name,category,city,description,trim(b.phone,40),trim(b.email,200),trim(b.website,300),image); return send(res,201,{business:db.prepare('SELECT * FROM businesses WHERE id=?').get(bid)}); }
  if(method==='PATCH'&&p.startsWith('/api/businesses/')) { const bid=p.split('/').pop(), row=ownedBusiness(user.id,bid); if(!row) return fail(res,404,'Business not found.'); const b=await readBody(req), fields=['name','category','city','description','phone','email','website','image'], values=[]; for(const f of fields) if(b[f]!==undefined) values.push([f,trim(b[f],f==='description'?800:500)]); if(b.image&&!/^https:\/\//i.test(b.image)) return fail(res,400,'Cover image must use an https URL.'); if(values.length) db.prepare(`UPDATE businesses SET ${values.map(([f])=>f+'=?').join(',')} WHERE id=?`).run(...values.map(x=>x[1]),bid); return send(res,200,{business:db.prepare('SELECT * FROM businesses WHERE id=?').get(bid)}); }
  if(method==='GET'&&p==='/api/insights') { const biz=db.prepare('SELECT id,name FROM businesses WHERE owner_id=? ORDER BY created_at LIMIT 1').get(user.id); if(!biz) return send(res,200,{business:null,stats:{impressions:0,clicks:0,enquiries:0},promotions:[]}); const since=new Date(Date.now()-7*86400000).toISOString(); const stats={}; for(const [kind,key] of [['impression','impressions'],['click','clicks'],['enquiry','enquiries']]) stats[key]=db.prepare('SELECT COUNT(*) n FROM events WHERE business_id=? AND kind=? AND created_at>=?').get(biz.id,kind,since).n; const promotions=db.prepare(`SELECT p.id,p.title,p.status,(SELECT COUNT(*) FROM events e WHERE e.promotion_id=p.id AND e.kind='impression' AND e.created_at>=?) impressions,(SELECT COUNT(*) FROM events e WHERE e.promotion_id=p.id AND e.kind='click' AND e.created_at>=?) clicks FROM promotions p WHERE p.business_id=? ORDER BY impressions DESC`).all(since,since,biz.id); return send(res,200,{business:biz,stats,promotions}); }
  if(method==='POST'&&p==='/api/promotions') { const b=await readBody(req), business=ownedBusiness(user.id,trim(b.businessId,80)), title=trim(b.title,120), description=trim(b.description,500), status=b.status==='published'?'published':'draft', budget=Number(b.budget)||0; if(!business||title.length<4) return fail(res,400,'Choose your business and enter a promotion title.'); if(budget<0||budget>100000000) return fail(res,400,'Enter a valid budget.'); const pid=id(); db.prepare('INSERT INTO promotions(id,business_id,title,description,cta,budget,location,status,ends_at) VALUES(?,?,?,?,?,?,?,?,?)').run(pid,business.id,title,description,trim(b.cta,60)||'Learn more',budget,trim(b.location,80)||business.city,status,trim(b.endsAt,20)||null); return send(res,201,{promotion:db.prepare('SELECT * FROM promotions WHERE id=?').get(pid)}); }
  if(method==='PATCH'&&p.startsWith('/api/promotions/')) { const pid=p.split('/').pop(), promo=db.prepare('SELECT p.* FROM promotions p JOIN businesses b ON b.id=p.business_id WHERE p.id=? AND b.owner_id=?').get(pid,user.id); if(!promo) return fail(res,404,'Promotion not found.'); const b=await readBody(req); if(!['draft','published'].includes(b.status)) return fail(res,400,'Status must be draft or published.'); db.prepare('UPDATE promotions SET status=? WHERE id=?').run(b.status,pid); return send(res,200,{promotion:db.prepare('SELECT * FROM promotions WHERE id=?').get(pid)}); }
  if(method==='POST'&&p.startsWith('/api/saved/')) { const bid=p.split('/').pop(); if(!db.prepare('SELECT id FROM businesses WHERE id=?').get(bid)) return fail(res,404,'Business not found.'); const exists=db.prepare('SELECT 1 FROM saved_businesses WHERE user_id=? AND business_id=?').get(user.id,bid); if(exists) db.prepare('DELETE FROM saved_businesses WHERE user_id=? AND business_id=?').run(user.id,bid); else db.prepare('INSERT INTO saved_businesses(user_id,business_id) VALUES(?,?)').run(user.id,bid); return send(res,200,{saved:!exists}); }
  return fail(res,404,'Route not found.');
}
const server=http.createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  res.setHeader('X-Frame-Options','DENY');
  if(url.pathname.startsWith('/api/')) { try { await api(req,res,url); } catch(e) { console.error(e); if(!res.headersSent) fail(res,e.message==='Invalid JSON body'?400:500,e.message==='Invalid JSON body'?'Invalid JSON body':'Something went wrong.'); } return; }
  let pathname=decodeURIComponent(url.pathname); if(pathname==='/') pathname='/index.html'; const file=path.resolve(PUBLIC,'.'+pathname); if(!file.startsWith(PUBLIC+path.sep)) return fail(res,403,'Forbidden.');
  fs.readFile(file,(err,buf)=>{ if(err) return fail(res,404,'Not found.'); res.writeHead(200,{'Content-Type':MIME[path.extname(file)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Content-Security-Policy':"default-src 'self'; img-src 'self' data: https:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"}); res.end(buf); });
});
const port=Number(process.env.PORT)||3000;
server.listen(port,'0.0.0.0',()=>console.log(`SocialBoost running at http://localhost:${port}`));
