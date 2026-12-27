'use strict';
const {getPool,hashPassword,verifyPassword,hashKey,newSession,readSession,endSession}=require('./db.cjs');
class ApiError extends Error {constructor(m,s=400){super(m);this.status=s}}
const fail=(m,s)=>{throw new ApiError(m,s)};
const guard=v=>{if(!v)fail('You do not have permission for this action.',403)};
const str=(v,n,max=120,optional=false)=>{const s=typeof v==='string'?v.trim():'';if((!s&&!optional)||s.length>max)fail('Enter valid '+n+'.');return s};
const int=(v,n,min=1,max=2147483647)=>{const x=Number(v);if(!Number.isInteger(x)||x<min||x>max)fail(n+' must be a whole number from '+min+' to '+max+'.');return x};
const id=v=>int(v,'Record ID');
const choice=(v,opts,n)=>{if(!opts.includes(v))fail('Choose a valid '+n+'.');return v};
const bool=v=>{if(typeof v!=='boolean')fail('Choose a valid status.');return v};
const money=(v,n)=>{const s=String(v??'').trim();if(!/^\d{1,11}(\.\d{1,2})?$/.test(s)||Number(s)<=0||Number(s)>99999999999.99)fail('Enter a positive '+n+' with up to two decimals.');return s};
const cents=v=>Math.round(Number(v)*100);
const username=v=>{const s=String(v||'').trim().toLowerCase();if(!/^[a-z0-9._-]{2,60}$/.test(s))fail('Username must be 2–60 letters, numbers, dots, hyphens or underscores.');return s};
const password=v=>{if(typeof v!=='string'||v.length<8||v.length>128)fail('Password must be 8–128 characters.');return v};
const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)fail('Choose a valid date.');return v};
const today=()=>new Date(Date.now()+28800000).toISOString().slice(0,10);
const nights=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;
const image=v=>{if(v==null||v==='')return '';if(typeof v!=='string'||v.length>350000||!(/^(assets\/(room-(family|king|queen|suite|twin)|service-(breakfast|food|pool|spa)|lobby)\.jpg|data:image\/jpeg;base64,[A-Za-z0-9+/=]+)$/.test(v)))fail('Choose a valid photo (up to 250 KB).');return v};
const roles=['ADMIN','RECEPTIONIST','CUSTOMER'], methods=['CASH','GCASH','CARD','BANK TRANSFER'], categories=['SPA','FOOD','ROOM_SERVICE','RECREATION','OTHER'];
const query=async(d,s,a=[])=>{let i=0;return (await d.query(s.replace(/\?/g,()=>'$'+(++i)),a)).rows};
const one=async(d,s,a=[]) => (await query(d,s,a))[0];
const must=async(d,s,a,m='Record not found.')=>{const r=await one(d,s,a);if(!r)fail(m,404);return r};
const tx=async(pool,fn)=>{const c=await pool.connect();try{await c.query('BEGIN');const r=await fn(c);await c.query('COMMIT');return r}catch(e){await c.query('ROLLBACK');throw e}finally{c.release()}};
const clean=u=>({id:u.user_id,username:u.username,name:u.full_name,role:u.role,guest_id:u.guest_id});
const reply=(o,s=200)=>({statusCode:s,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'},body:JSON.stringify(o)});
const bookingSQL=`SELECT b.*,g.full_name AS guest,r.room_no,r.room_type,COALESCE(p.paid,0) AS paid,b.total-COALESCE(p.paid,0) AS balance FROM bookings b JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id LEFT JOIN (SELECT booking_id,SUM(amount) AS paid FROM payments GROUP BY booking_id)p ON p.booking_id=b.id`;
const paymentSQL=`SELECT p.id,p.booking_id,g.full_name AS guest,r.room_no,p.amount,p.method,to_char(p.paid_at AT TIME ZONE 'Asia/Manila','YYYY-MM-DD HH24:MI') AS paid_at FROM payments p JOIN bookings b ON b.id=p.booking_id JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id`;
const orderSQL=`SELECT o.*,g.full_name AS guest,r.room_no,s.service_name FROM service_orders o JOIN bookings b ON b.id=o.booking_id JOIN guests g ON g.id=b.guest_id JOIN rooms r ON r.id=b.room_id JOIN hotel_services s ON s.id=o.service_id`;
const roomSQL=`SELECT r.*,CASE WHEN r.operational_status='MAINTENANCE' THEN 'MAINTENANCE' WHEN EXISTS(SELECT 1 FROM bookings b WHERE b.room_id=r.id AND b.status='CHECKED_IN') THEN 'OCCUPIED' WHEN EXISTS(SELECT 1 FROM bookings b WHERE b.room_id=r.id AND b.status='CONFIRMED' AND (NOW() AT TIME ZONE 'Asia/Manila')::date>=b.check_in AND (NOW() AT TIME ZONE 'Asia/Manila')::date<b.check_out) THEN 'RESERVED' ELSE 'AVAILABLE' END AS status FROM rooms r`;
const paid=async(d,b)=>(await one(d,'SELECT COALESCE(SUM(amount),0) AS total FROM payments WHERE booking_id=?',[b])).total;
const lockBooking=(d,b)=>must(d,'SELECT * FROM bookings WHERE id=? FOR UPDATE',[b]);
const activeBooking=b=>['CONFIRMED','CHECKED_IN'].includes(b.status);
const authorize=(b,u,staff)=>guard(staff||b.guest_id===u.guest_id);
const overlap=(d,r,a,b)=>one(d,"SELECT id FROM bookings WHERE room_id=? AND status IN ('CONFIRMED','CHECKED_IN') AND check_in<?::date AND check_out>?::date LIMIT 1",[r,b,a]);
const stay=(a,b)=>{a=date(a);b=date(b);const n=nights(a,b);if(a<today()||n<1||n>365)fail('Choose today or a future check-in, with a stay of 1–365 nights.');return n};
const defaultRoom=t=>({ 'Deluxe Queen':'assets/room-queen.jpg','Premier King':'assets/room-king.jpg','Twin Suite':'assets/room-twin.jpg','Family Suite':'assets/room-family.jpg','Aurelia Suite':'assets/room-suite.jpg'})[t]||'assets/lobby.jpg';
const defaultService=t=>({SPA:'assets/service-spa.jpg',FOOD:'assets/service-food.jpg',ROOM_SERVICE:'assets/service-breakfast.jpg',RECREATION:'assets/service-pool.jpg'})[t]||'assets/lobby.jpg';
function makeHandler(poolFactory=getPool){return async event=>{
 if(event.httpMethod!=='POST')return reply({error:'POST required.'},405);
 try {
  let body;try{body=JSON.parse(event.body||'{}')}catch{fail('Invalid request.')}
  const {action,p={}}=body||{};if(typeof action!=='string'||!p||typeof p!=='object'||Array.isArray(p))fail('Invalid request.');
  const pool=poolFactory();
  if(action==='login'){
   const un=username(p.username),pw=typeof p.password==='string'?p.password:'';
   if(!pw||pw.length>128)fail('Incorrect username or password.',401);
   const k=hashKey((event.ip||'unknown')+'|'+un);
   const a=await one(pool,`INSERT INTO login_attempts(attempt_key,attempts) VALUES (?,1) ON CONFLICT(attempt_key) DO UPDATE SET attempts=CASE WHEN login_attempts.window_started<NOW()-INTERVAL '5 minutes' THEN 1 ELSE login_attempts.attempts+1 END,window_started=CASE WHEN login_attempts.window_started<NOW()-INTERVAL '5 minutes' THEN NOW() ELSE login_attempts.window_started END RETURNING attempts`,[k]);
   if(a.attempts>8)fail('Too many attempts. Wait five minutes.',429);
   const u=await one(pool,'SELECT * FROM users WHERE username=?',[un]);if(!u?.active||!await verifyPassword(pw,u.password))fail('Incorrect username or password.',401);
   await query(pool,'DELETE FROM login_attempts WHERE attempt_key=?',[k]);
   return reply({token:await newSession(pool,u),user:clean(u)});
  }
  const token=(event.headers?.authorization||event.headers?.Authorization||'').replace(/^Bearer /,'');
  const s=await readSession(pool,token);if(!s)fail('Please sign in again.',401);
  const u=await one(pool,'SELECT * FROM users WHERE user_id=?',[s.id]);
  if(!u?.active||u.session_version!==s.version)fail('Please sign in again.',401);
  const admin=u.role==='ADMIN',staff=admin||u.role==='RECEPTIONIST';
  const filter=staff?'':' WHERE b.guest_id=?',args=staff?[]:[u.guest_id];
  if(action==='logout'){await endSession(pool,token);return reply({ok:true})}
  if(action==='snapshot'){
   const [rooms,guests,users,bookings,services,orders,payments]=await Promise.all([
    query(pool,roomSQL+' ORDER BY room_no'),
    staff?query(pool,'SELECT * FROM guests ORDER BY full_name'):query(pool,'SELECT * FROM guests WHERE id=?',[u.guest_id]),
    admin?query(pool,'SELECT user_id AS id,username,full_name,role,guest_id,active FROM users ORDER BY username'):[],
    query(pool,bookingSQL+filter+' ORDER BY b.id DESC',args),
    query(pool,'SELECT * FROM hotel_services'+(admin?'':' WHERE active=true')+' ORDER BY category,service_name'),
    query(pool,orderSQL+filter+' ORDER BY o.id DESC',args),
    query(pool,paymentSQL+filter+' ORDER BY p.id DESC',args)
   ]);
   return reply({user:clean(u),rooms,guests,users,bookings,services,orders,payments,today:today()});
  }
  if(action==='available'){
   stay(p.check_in,p.check_out);const qty=int(p.occupants,'Occupants',1,100);
   return reply({rooms:await query(pool,`SELECT r.* FROM rooms r WHERE operational_status='ACTIVE' AND capacity>=? AND NOT EXISTS(SELECT 1 FROM bookings b WHERE b.room_id=r.id AND b.status IN ('CONFIRMED','CHECKED_IN') AND b.check_in<?::date AND b.check_out>?::date) ORDER BY room_no`,[qty,p.check_out,p.check_in])});
  }
  if(action==='report'){
   guard(staff);const a=date(p.from),b=date(p.to);if(b<a)fail('End date must not be before start date.');
   return reply({rows:await query(pool,`SELECT (paid_at AT TIME ZONE 'Asia/Manila')::date AS day,COUNT(*)::integer AS count,SUM(amount) AS total FROM payments WHERE (paid_at AT TIME ZONE 'Asia/Manila')::date BETWEEN ?::date AND ?::date GROUP BY day ORDER BY day`,[a,b])});
  }
  const result=await tx(pool,async d=>{
   const current=await must(d,'SELECT * FROM users WHERE user_id=? FOR UPDATE',[u.user_id]);if(!current.active||current.session_version!==s.version)fail('Please sign in again.',401);
   const k=p.id==null?0:id(p.id),out={ok:true};
   if(action==='password.change'){
    if(typeof p.current!=='string'||p.current.length>128||!await verifyPassword(p.current,current.password))fail('Current password is incorrect.');
    await query(d,'UPDATE users SET password=?,session_version=session_version+1 WHERE user_id=?',[await hashPassword(password(p.password)),u.user_id]);
    out.token=await newSession(d,{...u,session_version:u.session_version+1});
   }else if(action==='account.save'){
    guard(admin);const un=username(p.username),name=str(p.full_name,'full name'),role=choice(p.role,roles,'role'),guest=role==='CUSTOMER'?id(p.guest_id):null,enabled=bool(p.active);
    if(guest)await must(d,'SELECT id FROM guests WHERE id=?',[guest],'Guest not found.');
    if(k===u.user_id&&(!enabled||role!=='ADMIN'))fail('You cannot disable or demote your own account.');
    if(!k){out.id=(await one(d,'INSERT INTO users(username,full_name,role,guest_id,active,password) VALUES(?,?,?,?,?,?) RETURNING user_id',[un,name,role,guest,enabled,await hashPassword(password(p.password))])).user_id;}
    else{const target=await must(d,'SELECT * FROM users WHERE user_id=? FOR UPDATE',[k]);const hashed=p.password?await hashPassword(password(p.password)):target.password;
     await query(d,'UPDATE users SET username=?,full_name=?,role=?,guest_id=?,active=?,password=?,session_version=session_version+1 WHERE user_id=?',[un,name,role,guest,enabled,hashed,k]);
     if(k===u.user_id)out.token=await newSession(d,{...u,session_version:u.session_version+1});
    }
   }else if(action==='account.delete'){guard(admin);if(k===u.user_id)fail('You cannot delete your own account.');await must(d,'SELECT user_id FROM users WHERE user_id=?',[k]);await query(d,'DELETE FROM users WHERE user_id=?',[k]);}
   else if(action==='guest.save'){
    guard(staff);const name=str(p.full_name,'guest name'),phone=str(p.phone,'phone',40),email=str(p.email,'email',120,true),addr=str(p.address,'address',255,true);
    if(email&&!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))fail('Enter a valid email address.');
    if(k){await must(d,'SELECT id FROM guests WHERE id=?',[k]);await query(d,'UPDATE guests SET full_name=?,phone=?,email=?,address=? WHERE id=?',[name,phone,email,addr,k]);}else out.id=(await one(d,'INSERT INTO guests(full_name,phone,email,address) VALUES(?,?,?,?) RETURNING id',[name,phone,email,addr])).id;
   }else if(action==='guest.delete'){guard(staff);await must(d,'SELECT id FROM guests WHERE id=?',[k]);await query(d,'DELETE FROM guests WHERE id=?',[k]);}
   else if(action==='room.save'){
    guard(admin);const no=str(p.room_no,'room number',20),type=str(p.room_type,'room type',60),cap=int(p.capacity,'Capacity',1,100),rate=money(p.rate,'room rate'),status=choice(p.operational_status,['ACTIVE','MAINTENANCE'],'room status');if(Number(rate)>99999999)fail('Room rate is too high.');
    const photo=image(p.photo)||defaultRoom(type);
    if(k){await must(d,'SELECT id FROM rooms WHERE id=? FOR UPDATE',[k]);if(status==='MAINTENANCE'&&await one(d,"SELECT id FROM bookings WHERE room_id=? AND (status='CHECKED_IN' OR (status='CONFIRMED' AND check_out>?::date)) LIMIT 1",[k,today()]))fail('The room has active or future bookings.');
     if(await one(d,"SELECT id FROM bookings WHERE room_id=? AND occupants>? AND (status='CHECKED_IN' OR (status='CONFIRMED' AND check_out>?::date)) LIMIT 1",[k,cap,today()]))fail('Capacity would be below an existing reservation.');
     await query(d,'UPDATE rooms SET room_no=?,room_type=?,capacity=?,rate=?,operational_status=?,photo=? WHERE id=?',[no,type,cap,rate,status,photo,k]);
    }else out.id=(await one(d,'INSERT INTO rooms(room_no,room_type,capacity,rate,operational_status,photo) VALUES(?,?,?,?,?,?) RETURNING id',[no,type,cap,rate,status,photo])).id;
   }else if(action==='room.delete'){guard(admin);await must(d,'SELECT id FROM rooms WHERE id=?',[k]);await query(d,'DELETE FROM rooms WHERE id=?',[k]);}
   else if(action==='service.save'){
    guard(admin);const name=str(p.service_name,'service name'),cat=choice(p.category,categories,'category'),desc=str(p.description,'description',255,true),price=money(p.price,'price'),active=bool(p.active),photo=image(p.photo)||defaultService(cat);if(Number(price)>99999999)fail('Price is too high.');
    if(k){await must(d,'SELECT id FROM hotel_services WHERE id=?',[k]);await query(d,'UPDATE hotel_services SET service_name=?,category=?,description=?,price=?,active=?,photo=? WHERE id=?',[name,cat,desc,price,active,photo,k]);}
    else out.id=(await one(d,'INSERT INTO hotel_services(service_name,category,description,price,active,photo) VALUES(?,?,?,?,?,?) RETURNING id',[name,cat,desc,price,active,photo])).id;
   }else if(action==='service.delete'){guard(admin);await must(d,'SELECT id FROM hotel_services WHERE id=?',[k]);await query(d,'DELETE FROM hotel_services WHERE id=?',[k]);}
   else if(action==='booking.add'){
    const guest=staff?id(p.guest_id):u.guest_id,room=id(p.room_id),n=stay(p.check_in,p.check_out),qty=int(p.occupants,'Occupants',1,100);
    await must(d,'SELECT id FROM guests WHERE id=?',[guest],'Guest not found.');
    const r=await must(d,'SELECT * FROM rooms WHERE id=? FOR UPDATE',[room],'Room not found.');
    if(r.operational_status!=='ACTIVE')fail('Room is under maintenance.');if(qty>r.capacity)fail('Guest count exceeds room capacity.');
    if(await overlap(d,room,p.check_in,p.check_out))fail('The room is already reserved for these dates.',409);
    out.id=(await one(d,'INSERT INTO bookings(guest_id,room_id,check_in,check_out,occupants,nightly_rate,total,created_by) VALUES(?,?,?::date,?::date,?,?,?::numeric*?,?) RETURNING id',[guest,room,p.check_in,p.check_out,qty,r.rate,r.rate,n,u.user_id])).id;
   }else if(action==='booking.status'){
    const b=await lockBooking(d,k);authorize(b,u,staff);const target=choice(p.status,['CANCELLED','CHECKED_IN','CHECKED_OUT'],'booking status');
    if(target==='CANCELLED'){if(b.status!=='CONFIRMED')fail('Only confirmed reservations may be cancelled.');if(cents(await paid(d,k))>0)fail('Paid reservations cannot be cancelled here. Contact reception.');await query(d,"UPDATE service_orders SET status='CANCELLED' WHERE booking_id=? AND status='ORDERED'",[k]);await query(d,'UPDATE bookings SET total=nightly_rate*(check_out-check_in) WHERE id=?',[k]);}
    else if(target==='CHECKED_IN'){guard(staff);if(b.status!=='CONFIRMED'||today()<b.check_in||today()>=b.check_out)fail('Check-in is allowed during the scheduled stay.');await must(d,'SELECT id FROM rooms WHERE id=? FOR UPDATE',[b.room_id]);if(await one(d,"SELECT id FROM bookings WHERE room_id=? AND id<>? AND status='CHECKED_IN'",[b.room_id,k]))fail('The room is still occupied.');}
    else {guard(staff);if(b.status!=='CHECKED_IN')fail('Choose a checked-in reservation.');if(await one(d,"SELECT id FROM service_orders WHERE booking_id=? AND status='ORDERED'",[k]))fail('Complete or cancel pending services before check-out.');if(cents(await paid(d,k))<cents(b.total))fail('Settle the outstanding balance before check-out.');}
    await query(d,'UPDATE bookings SET status=? WHERE id=?',[target,k]);
   }else if(action==='order.add'){
    const b=await lockBooking(d,id(p.booking_id));authorize(b,u,staff);if(!activeBooking(b))fail('Choose an active reservation.');
    const dt=date(p.service_date),qty=int(p.quantity,'Quantity',1,100);if(dt<today()||dt<b.check_in||dt>=b.check_out)fail('Choose a service date today or later, within your stay.');
    const sv=await must(d,'SELECT * FROM hotel_services WHERE id=? FOR UPDATE',[id(p.service_id)]);if(!sv.active)fail('This service is currently unavailable.');
    const order=await one(d,'INSERT INTO service_orders(booking_id,service_id,service_date,quantity,unit_price,total,ordered_by) VALUES(?,?,?::date,?,?,?::numeric*?,?) RETURNING id,total',[b.id,sv.id,dt,qty,sv.price,sv.price,qty,u.user_id]);
    await query(d,'UPDATE bookings SET total=total+?::numeric WHERE id=?',[order.total,b.id]);out.id=order.id;
   }else if(action==='order.status'){
    const l=await must(d,'SELECT booking_id FROM service_orders WHERE id=?',[k]),b=await lockBooking(d,l.booking_id);authorize(b,u,staff);if(!activeBooking(b))fail('This reservation is no longer active.');
    const o=await must(d,'SELECT * FROM service_orders WHERE id=? FOR UPDATE',[k]);if(o.status!=='ORDERED')fail('Only pending services may be changed.');
    const status=choice(p.status,['COMPLETED','CANCELLED'],'order status');
    if(status==='COMPLETED'){guard(staff);if(b.status!=='CHECKED_IN'||today()<o.service_date)fail('The guest must be checked in and the service date reached.');}
    else{if(cents(await paid(d,b.id))>cents(b.total)-cents(o.total))fail('This service charge has already been paid. Contact reception.');await query(d,'UPDATE bookings SET total=total-?::numeric WHERE id=?',[o.total,b.id]);}
    await query(d,'UPDATE service_orders SET status=? WHERE id=?',[status,k]);
   }else if(action==='payment.add'){
    guard(staff);const b=await lockBooking(d,id(p.booking_id));if(!activeBooking(b))fail('Only confirmed or checked-in bookings accept payment.');
    const amount=money(p.amount,'payment amount'),method=choice(p.method,methods,'method');if(cents(amount)>cents(b.total)-cents(await paid(d,b.id)))fail('Payment exceeds the outstanding balance.');
    out.id=(await one(d,'INSERT INTO payments(booking_id,amount,method,received_by) VALUES(?,?,?,?) RETURNING id',[b.id,amount,method,u.user_id])).id;
   }else fail('Unknown action.',404);
   return out;
  });
  return reply(result);
 }catch(e){
  if(e instanceof ApiError)return reply({error:e.message},e.status);
  if(e.code==='23505')return reply({error:'A record with those details already exists.'},409);
  if(e.code==='23503')return reply({error:'This record is linked to existing records. Disable it or keep its history instead.'},409);
  if(e.code==='40P01'||e.code==='40001')return reply({error:'Another update occurred at the same time. Refresh and try again.'},409);
  console.error('Aurelia API error:',e.code||e.name,e.message);
  return reply({error:'Database or server is not ready. Check Netlify Database provisioning and function logs.'},503);
 }
}}
exports.makeHandler=makeHandler;exports.handler=makeHandler();
