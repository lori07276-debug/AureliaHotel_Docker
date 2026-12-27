const pg=require('pg');
const crypto=require('node:crypto');
const {promisify}=require('node:util');
const scrypt=promisify(crypto.scrypt);
let pool;
function getPool(){
  // Netlify provisions this value after detecting the @netlify/database package.
  const url=globalThis.Netlify?.env?.get('NETLIFY_DB_URL')||process.env.NETLIFY_DB_URL||process.env.DATABASE_URL;
  if(!url)throw new Error('Netlify Database is not provisioned yet.');
  if(!pool){pg.types.setTypeParser(1082,v=>v);pool=new pg.Pool({connectionString:url,max:3,connectionTimeoutMillis:8000,idleTimeoutMillis:30000});}
  return pool;
}
async function hashPassword(p){const salt=crypto.randomBytes(16).toString('hex');return 'scrypt$'+salt+'$'+(await scrypt(p,salt,64)).toString('hex')}
async function verifyPassword(p,h){const [scheme,salt,hash]=String(h||'').split('$');if(scheme!=='scrypt'||!/^[a-f0-9]{32}$/.test(salt)||!/^[a-f0-9]{128}$/.test(hash))return false;return crypto.timingSafeEqual(await scrypt(p,salt,64),Buffer.from(hash,'hex'))}
function hashKey(s){return crypto.createHash('sha256').update(String(s)).digest('hex')}
async function newSession(db,u){
  const token=crypto.randomBytes(32).toString('base64url');
  await db.query('DELETE FROM app_sessions WHERE expires_at<=NOW() OR (user_id=$1 AND session_version<>$2)',[u.user_id,u.session_version]);
  await db.query("INSERT INTO app_sessions(token_hash,user_id,session_version,expires_at) VALUES ($1,$2,$3,NOW()+INTERVAL '8 hours')",[hashKey(token),u.user_id,u.session_version]);
  return token;
}
async function readSession(db,token){
 if(typeof token!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(token))return null;
 return (await db.query('SELECT user_id AS id,session_version AS version FROM app_sessions WHERE token_hash=$1 AND expires_at>NOW()',[hashKey(token)])).rows[0]||null;
}
async function endSession(db,token){if(typeof token==='string'&&/^[-_A-Za-z0-9]{43}$/.test(token))await db.query('DELETE FROM app_sessions WHERE token_hash=$1',[hashKey(token)])}
module.exports={getPool,hashPassword,verifyPassword,hashKey,newSession,readSession,endSession};
