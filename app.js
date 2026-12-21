"use strict";
/* ============ DATA LAYER (swap with server API later) ============ */
const KEY="yk2";
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
const fmt=n=>"₪"+(Math.round(n*100)/100).toFixed(2).replace(/\.00$/,"").replace(/(\.\d)0$/,"$1");
const DAYS=["ראשון","שני","שלישי","רביעי","חמישי","שישי","שבת"];
const ST={new:"חדשה",preparing:"בהכנה",out:"בדרך אליך",ready:"מוכנה לאיסוף",delivered:"נמסרה",cancelled:"בוטלה"};
const API="https://yarkania-api.idanatwork.workers.dev";
let DB={products:[],settings:{hours:[]},coupons:[],orders:[]};
let TOKEN=sessionStorage.getItem("ykt")||"";
async function api(method,path,body,auth){const h={"content-type":"application/json"};if(auth&&TOKEN)h.authorization="Bearer "+TOKEN;
 let r;try{r=await fetch(API+path,{method,headers:h,body:body?JSON.stringify(body):undefined})}catch(e){throw new Error("אין חיבור לשרת")}
 const j=await r.json().catch(()=>({}));if(r.status===401&&auth){TOKEN="";sessionStorage.removeItem("ykt")}
 if(!r.ok)throw new Error(j.error||"שגיאה");return j}
async function loadShop(){const j=await api("GET","/api/shop");DB.products=j.products;DB.settings=j.settings;for(const id of Object.keys(cart))if(!prod(id))delete cart[id];saveCart()}
async function loadAdmin(){const j=await api("GET","/api/admin/data",null,true);DB.products=j.products;DB.settings=j.settings;DB.orders=j.orders;DB.coupons=j.coupons;adminLoaded=true;if(typeof loadMarketData==="function")loadMarketData().catch(()=>{})}
let adminLoaded=false;
function save(){}
let cart={};try{cart=JSON.parse(localStorage.getItem("yk2cart")||"{}")}catch(e){}
let ck={coupon:"",mode:"delivery",slot:"",pay:"cash",subst:"call"};
function saveCart(){try{localStorage.setItem("yk2cart",JSON.stringify(cart))}catch(e){}}
const S=()=>DB.settings;
const prod=id=>DB.products.find(p=>p.id===id);
const month=new Date().getMonth()+1;
const inSeason=p=>p.months.includes(month);
const price=p=>+(p.price*(1-(p.sale||0))).toFixed(2);
const stepOf=p=>p.unit==="kg"?.5:1;
const lab=(p,q)=>p.unit==="kg"?q+" ק״ג":q+" יח׳";
function toast(t){const e=$("#toast");e.textContent=t;e.classList.add("on");clearTimeout(toast.t);toast.t=setTimeout(()=>e.classList.remove("on"),2000)}
/* ---- pricing ---- */
function totals(){
 let sub=0,list=0;for(const[id,q]of Object.entries(cart)){const p=prod(id);if(!p)continue;sub+=price(p)*q;list+=p.price*q}
 const c=ck.cdef&&ck.cdef.code===ck.coupon?ck.cdef:null;
 let cpn=0,cpnMsg="",shipFree=false;
 if(ck.coupon){if(!c)cpnMsg="קוד לא תקין";else if(sub<c.min)cpnMsg=`הקוד תקף מעל ${fmt(c.min)}`;else{if(c.type==="pct")cpn=sub*c.value/100;else if(c.type==="fix")cpn=Math.min(c.value,sub);else shipFree=true;cpnMsg="✓ הקוד הוחל"}}
 const after=sub-cpn;
 const fee=ck.mode==="pickup"||after<=0||after>=S().freeFrom||shipFree?0:S().fee;
 return{sub,list,sale:list-sub,cpn,cpnMsg,after,fee,total:after+fee,shipFree}}
/* ---- slots ---- */
function slotList(){
 const out=[],now=new Date();
 for(let i=0;i<5;i++){const d=new Date(now);d.setDate(now.getDate()+i);d.setHours(0,0,0,0);
  const label=(i===0?"היום":i===1?"מחר":"יום "+DAYS[d.getDay()])+" "+d.getDate()+"/"+(d.getMonth()+1);
  const rs=(S().hours[d.getDay()]||"").split(",").map(x=>x.trim()).filter(Boolean).map(x=>x.split("-").map(Number));
  out.push({label,closed:!rs.length,items:rs.map(([a,b])=>{const st=new Date(d);st.setHours(a);return{key:label+" · "+a+":00–"+b+":00",t:a+":00–"+b+":00",ok:st-now>S().lead*36e5}})})}
 return out}
/* ---- stock/orders ---- */
async function placeOrder(f){const body={name:f.name,phone:f.phone,addr:f.addr,note:f.note,mode:ck.mode,slot:ck.slot,pay:ck.pay,subst:ck.subst,coupon:ck.coupon,items:Object.entries(cart).map(([id,qty])=>({id,qty}))};
 const j=await api("POST","/api/order",body);const o=j.order;let mine=[];try{mine=JSON.parse(localStorage.getItem("yk3mine")||"[]")}catch(e){}
 mine.unshift(o);try{localStorage.setItem("yk3mine",JSON.stringify(mine.slice(0,10)))}catch(e){}
 cart={};saveCart();ck.coupon="";ck.cdef=null;ck.slot="";return o}
async function setStatus(num,s){try{await api("PUT","/api/admin/order/"+num+"/status",{status:s},true);await loadAdmin()}catch(e){toast(e.message)}}
const NEXT=o=>({new:"preparing",preparing:o.mode==="pickup"?"ready":"out",out:"delivered",ready:"delivered"}[o.status]);
const NEXTL={preparing:"התחל הכנה",out:"יצא למשלוח",ready:"מוכנה לאיסוף",delivered:"סמן כנמסרה"};
const dt=ts=>new Date(ts).toLocaleString("he-IL",{day:"numeric",month:"numeric",hour:"2-digit",minute:"2-digit"});
const stag=s=>`<span class="st ${s}">${ST[s]}</span>`;
const PAY={cash:"מזומן בקבלה",bit:"ביט / פייבוקס בקבלה",terminal:"אשראי במסוף השליח"};

/* ============ SHOP VIEWS ============ */
let cat="all",drawer=false;
const BOXES=[{n:"סל משפחתי שבועי",d:"הבסיס לשבוע: ירקות לסלט, בישול ופירות לילדים.",items:{tomato:2,cucumber:2,carrot:1.5,onion:1,lettuce:2,apple:2,banana:1.5,orange:2},disc:.10},
{n:"סל סלט טרי",d:"הכל לסלט ישראלי מושלם.",items:{tomato:1.5,cucumber:1.5,pepper:.5,lettuce:2,lemon:.5},disc:.08},
{n:"סל פירות העונה",d:"מה שהכי טעים עכשיו.",items:{orange:2,apple:1.5,pomegranate:1,strawberry:.5,pear:1},disc:.10},
{n:"סל בריאות ואורגני",d:"רק אורגני: ירוקים, שום ולימון.",items:{lettuce:2,broccoli:1,garlic:.25,lemon:1},disc:.05}];
function boxLive(b){return Object.entries(b.items).filter(([id])=>{const p=prod(id);return p&&p.active&&p.stock>0})}
function head(){const n=Object.keys(cart).length,t=totals();
 return `<div class="demo">אתר הדגמה · המחירים והמוצרים לדוגמה</div><div class="top"><a href="#/" class="logo" style="text-decoration:none">${esc(S().shop.slice(0,3))}<span>${esc(S().shop.slice(3))}</span></a><nav><a href="#/">החנות</a><a href="#/boxes">סלים מוכנים</a><a href="#/track">מעקב הזמנה</a><a href="#/about">אודות</a></nav><div class="sp"></div><button class="cartbtn" data-act="cart">🧺 הסל <b>${n}</b> ${n?fmt(t.total):""}</button></div>`}
function foot(){return `<footer>${esc(S().shop)} · ${esc(S().addr)} · וואטסאפ ${esc(S().phone)}<br>אתר הדגמה · נבנה על ידי עידן בלומנפלד · תמונות: Wikimedia Commons · <a href="#/admin" style="opacity:.6">ניהול</a></footer>`}
function pcard(p){const q=cart[p.id]||0,pr=price(p),out=p.stock<=0;
 return `<div class="p"><div class="im"><img loading="lazy" src="${p.img}" alt="${esc(p.name)}"><a href="#/p/${p.id}" aria-label="${esc(p.name)}"></a><div class="badges">${out?`<span class="bg" style="background:#666">אזל</span>`:""}${p.sale?`<span class="bg sale">מבצע −${Math.round(p.sale*100)}%</span>`:""}${p.org?`<span class="bg org">אורגני</span>`:""}${inSeason(p)?`<span class="bg sea">בעונה</span>`:""}</div></div>
 <div class="bd"><h3><a class="lnk" href="#/p/${p.id}">${esc(p.name)}</a></h3><div class="or">${esc(p.origin)}</div><div class="pr"><b class="price">${fmt(pr)}</b>${p.sale?`<s>${fmt(p.price)}</s>`:""}<small>${p.unit==="kg"?"לק״ג":"ליחידה"}</small></div>
 <div class="qty">${out?`<button class="btn" disabled style="width:100%">אזל מהמלאי</button>`:q?`<div class="step"><button data-m="${p.id}">−</button><span>${lab(p,q)}</span><button data-a="${p.id}">+</button></div><b>${fmt(pr*q)}</b>`:`<button class="btn" data-a="${p.id}" style="width:100%">הוספה לסל</button>`}</div></div></div>`}
function vHome(){
 const q=($("#q")?.value||"").trim();
 return head()+`<section class="hero"><div class="in"><h1>הירקות והפירות הכי טריים,<br>עד הדלת שלכם</h1><p>קטיף יומי מהשוק, מחירים הוגנים ומשלוח באותו היום. מזמינים עד הצהריים – מקבלים בערב.</p><button class="cta" data-go="shop">להזמנה עכשיו</button><div class="perks"><span>🚚 משלוח חינם מעל ${fmt(S().freeFrom)}</span><span>🌱 מוצרים אורגניים</span><span>⏱ משלוח באותו יום</span></div></div></section>
 <div class="wrap"><h2 id="boxes">סלים מוכנים</h2><p class="sub">חוסכים זמן וכסף. כל סל מתמלא בלחיצה אחת.</p><div class="boxes">${BOXES.map((b,i)=>boxCard(b,i)).join("")}</div>
 <h2 id="shop">החנות</h2><p class="sub">🍊 ${DB.products.filter(p=>p.active&&inSeason(p)).length} מתוך ${DB.products.filter(p=>p.active).length} מוצרים בעונה החודש.</p>
 <div class="tools"><div class="tabs">${[["all","הכל"],["veg","ירקות"],["fruit","פירות"]].map(([k,n])=>`<button class="tab ${k===cat?"on":""}" data-cat="${k}">${n}</button>`).join("")}</div></div>
 <div class="tools"><input type="search" id="q" placeholder="🔍 חיפוש מוצר…" value="${esc(q)}"><select id="sort"><option value="def">מיון: מומלץ</option><option value="pa">מחיר: מהזול ליקר</option><option value="pd">מחיר: מהיקר לזול</option><option value="az">א׳–ת׳</option></select><label class="chk"><input type="checkbox" id="fSale">מבצעים</label><label class="chk"><input type="checkbox" id="fOrg">אורגני</label><label class="chk"><input type="checkbox" id="fSea">בעונה עכשיו</label><span class="sub" id="resCnt" style="margin:0"></span></div>
 <div class="grid" id="grid"></div>
 <h2>איך זה עובד</h2><div class="how"><div><b>1</b><h3>בוחרים</h3>מוסיפים לסל לפי משקל או ביחידות.</div><div><b>2</b><h3>קובעים זמן</h3>רק חלונות משלוח פנויים מוצגים.</div><div><b>3</b><h3>מקבלים</h3>אורזים בקפידה ומגיעים עד הבית, או אוספים מהחנות.</div></div></div>`+foot()}
function fillGrid(){
 const q=($("#q").value||"").trim(),sort=$("#sort").value;
 let L=DB.products.filter(p=>p.active&&(cat==="all"||p.cat===cat)&&(!q||p.name.includes(q))&&(!$("#fSale").checked||p.sale)&&(!$("#fOrg").checked||p.org)&&(!$("#fSea").checked||inSeason(p)));
 if(sort==="pa")L.sort((a,b)=>price(a)-price(b));else if(sort==="pd")L.sort((a,b)=>price(b)-price(a));else if(sort==="az")L.sort((a,b)=>a.name.localeCompare(b.name,"he"));else L.sort((a,b)=>(b.stock>0)-(a.stock>0)||b.pop-a.pop||b.sale-a.sale);
 $("#resCnt").textContent=L.length+" מוצרים";
 morph($("#grid"),L.length?L.map(pcard).join(""):`<div class="empty" style="grid-column:1/-1">לא נמצאו מוצרים 🌿</div>`)}
function boxCard(b,i){const it=boxLive(b);if(!it.length)return"";const sum=it.reduce((a,[id,q])=>a+price(prod(id))*q,0),fin=sum*(1-b.disc);
 return `<div class="box"><div class="ph">${it.slice(0,4).map(([id])=>`<img loading="lazy" decoding="async" src="${prod(id).img}" alt="">`).join("")}</div><div class="bd"><h3>${b.n}</h3><small>${b.d}</small><small>${it.map(([id])=>prod(id).name).join(" · ")}</small><div class="row"><div><div class="price">${fmt(fin)}</div><div class="save">חיסכון ${fmt(sum-fin)} (${Math.round(b.disc*100)}%)</div></div><button class="btn" data-box="${i}">הוספת הסל</button></div></div></div>`}
function vProduct(id){const p=prod(id);if(!p||!p.active)return head()+`<div class="page"><div class="empty">המוצר לא נמצא. <a href="#/">חזרה לחנות</a></div></div>`+foot();
 const q=cart[id]||0,pr=price(p),out=p.stock<=0,rel=DB.products.filter(x=>x.active&&x.cat===p.cat&&x.id!==id).slice(0,4);
 return head()+`<div class="page"><div class="crumbs"><a href="#/">החנות</a> › ${p.cat==="veg"?"ירקות":"פירות"} › ${esc(p.name)}</div>
 <div class="pd"><div class="big"><img loading="lazy" decoding="async" src="${p.img}" alt="${esc(p.name)}"><div class="badges">${p.sale?`<span class="bg sale">מבצע −${Math.round(p.sale*100)}%</span>`:""}${p.org?`<span class="bg org">אורגני</span>`:""}${inSeason(p)?`<span class="bg sea">בעונה</span>`:""}</div></div>
 <div><h1>${esc(p.name)}</h1><div class="or" style="color:var(--mut)">מקור: ${esc(p.origin)}</div><div class="pr2"><b>${fmt(pr)}</b>${p.sale?`<s>${fmt(p.price)}</s>`:""}<span style="color:var(--mut)">${p.unit==="kg"?"לק״ג":"ליחידה"}</span></div>
 <p style="font-size:17px;line-height:1.6">${esc(p.desc)}</p>
 <div class="kv"><span>זמינות</span><b style="color:${out?"var(--r)":p.stock<=10?"var(--o)":"var(--g)"}">${out?"אזל מהמלאי":p.stock<=10?`נשארו רק ${p.stock} ${p.unit==="kg"?"ק״ג":"יח׳"}`:"במלאי"}</b><span>עונה</span><b>${inSeason(p)?"בעונה עכשיו 🍊":"מחוץ לעונה (מיובא/מאוחסן)"}</b></div>
 <div class="buy">${out?`<button class="btn" disabled>אזל</button>`:`<div class="step"><button data-m="${p.id}">−</button><span>${q?lab(p,q):"0"}</span><button data-a="${p.id}">+</button></div><button class="btn" data-a="${p.id}" data-open="1">${q?"עדכון והמשך לסל":"הוספה לסל"}${q?` · ${fmt(pr*q)}`:""}</button>`}</div>
 <h3 style="margin-bottom:4px">לוח עונתיות</h3><div class="cal">${["ינו","פבר","מרץ","אפר","מאי","יוני","יולי","אוג","ספט","אוק","נוב","דצמ"].map((m,i)=>`<i class="${p.months.includes(i+1)?"on":""} ${i+1===month?"now":""}">${m}</i>`).join("")}</div>
 <h3 style="margin-bottom:6px">ערכים תזונתיים (ל-100 גרם)</h3><div class="chips"><span class="chip">${p.kcal} קלוריות</span><span class="chip">${esc(p.note)}</span></div></div></div>
 ${rel.length?`<h2>אולי יעניין אותך</h2><div class="grid">${rel.map(pcard).join("")}</div>`:""}</div>`+foot()}
function vBoxes(){return head()+`<div class="page"><h1>סלים מוכנים</h1><div class="boxes">${BOXES.map((b,i)=>boxCard(b,i)).join("")}</div></div>`+foot()}
function vAbout(){return head()+`<div class="page" style="max-width:760px"><h1>אודות ${esc(S().shop)}</h1><p style="font-size:18px;line-height:1.8">חנות ירקות ופירות משפחתית. אנחנו קונים כל בוקר בשוק ומגישים לכם את התוצרת הטרייה ביותר, בלי פשרות. מזמינים באתר, בוחרים חלון משלוח, ומקבלים עד הבית. אפשר גם לאסוף מהחנות.</p><div class="panel"><h3>פרטי קשר</h3><div class="kv"><span>כתובת</span><b>${esc(S().addr)}</b><span>וואטסאפ</span><b>${esc(S().phone)}</b></div></div><div class="panel"><h3>שעות משלוח</h3><div class="kv">${DAYS.map((d,i)=>`<span>${d}</span><b>${(S().hours[i]||"").split(",").filter(Boolean).map(x=>x.replace("-","–")).join(" · ")||"סגור"}</b>`).join("")}</div></div></div>`+foot()}
/* ---- cart drawer ---- */
function drawerHtml(){const n=Object.keys(cart).length,t=totals();
 const body=!n?`<div class="empty">הסל ריק 🥬<br>הוסיפו כמה מוצרים או סל מוכן.</div>`:
 `<div class="prog">${t.after>=S().freeFrom?"🎉 משלוח חינם!":`עוד <b>${fmt(S().freeFrom-t.after)}</b> למשלוח חינם`}<div class="bar"><i style="width:${Math.min(100,t.after/S().freeFrom*100)}%"></i></div></div>`+
 Object.entries(cart).map(([id,q])=>{const p=prod(id);return `<div class="ci"><img loading="lazy" decoding="async" src="${p.img}" alt=""><div><a href="#/p/${id}" data-act="close"><b>${esc(p.name)}</b></a><br><small>${fmt(price(p))} ${p.unit==="kg"?"לק״ג":"ליח׳"}</small></div><div style="text-align:left"><div class="step"><button data-m="${id}">−</button><span>${lab(p,q)}</span><button data-a="${id}">+</button></div><b>${fmt(price(p)*q)}</b></div></div>`}).join("");
 return `<div class="ov on" data-act="close"></div><aside class="dr on"><header><h3>🧺 הסל שלך</h3><button class="x" data-act="close">×</button></header><div class="body">${body}</div>${n?`<footer>${sumHtml(t)}<a href="#/checkout" data-act="close"><button class="btn" style="width:100%;padding:13px;margin-top:8px" ${t.after<S().minOrder?"disabled":""}>${t.after<S().minOrder?`מינימום הזמנה ${fmt(S().minOrder)} (חסרים ${fmt(S().minOrder-t.after)})`:"לקופה"}</button></a></footer>`:""}</aside>`}
function sumHtml(t){return `<div class="tot"><span>סכום ביניים</span><span>${fmt(t.list)}</span></div>${t.sale>.005?`<div class="tot d"><span>מבצעים</span><span>−${fmt(t.sale)}</span></div>`:""}${t.cpn>0?`<div class="tot d"><span>קופון</span><span>−${fmt(t.cpn)}</span></div>`:""}<div class="tot"><span>${ck.mode==="pickup"?"איסוף עצמי":"משלוח"}</span><span>${t.after===0?"—":t.fee?fmt(t.fee):"חינם"}</span></div><div class="tot big"><span>לתשלום</span><span>${fmt(t.total)}</span></div>`}
/* ---- checkout ---- */
function vCheckout(){
 if(!Object.keys(cart).length)return head()+`<div class="page"><div class="empty">הסל ריק. <a href="#/">חזרה לחנות</a></div></div>`+foot();
 const t=totals(),sl=slotList(),v=window._cf||{};
 return head()+`<div class="page"><h1 style="margin-top:0">קופה</h1><div class="co"><div>
 <div class="panel"><h3>1. איך תרצו לקבל?</h3><div class="opt ${ck.mode==="delivery"?"on":""}" data-mode="delivery"><b>🚚 משלוח עד הבית</b><small>${t.after>=S().freeFrom?"חינם":fmt(S().fee)+" (חינם מעל "+fmt(S().freeFrom)+")"}</small></div><div class="opt ${ck.mode==="pickup"?"on":""}" data-mode="pickup"><b>🏪 איסוף עצמי מהחנות</b><small>חינם · ${esc(S().addr)}</small></div></div>
 <div class="panel"><h3>2. ${ck.mode==="pickup"?"מתי תאספו?":"חלון משלוח"}</h3>${sl.map(d=>`<div style="margin-bottom:10px"><b style="font-size:14px">${d.label}</b><div class="slots" style="margin-top:4px">${d.closed?`<small style="color:var(--mut)">סגור</small>`:d.items.map(s=>`<button class="slot ${ck.slot===s.key?"on":""}" data-slot="${esc(s.key)}" ${s.ok?"":"disabled"}><bdi dir="ltr">${s.t}</bdi></button>`).join("")}</div></div>`).join("")}<small style="color:var(--mut)">הזמנה מינימלית לשעת הכנה: ${S().lead} שעות מראש.</small></div>
 <div class="panel"><h3>3. פרטים</h3><div class="fl"><label>שם מלא<input id="f_name" value="${esc(v.name||"")}"></label><label>טלפון<input id="f_phone" type="tel" placeholder="05X-XXXXXXX" value="${esc(v.phone||"")}"></label>${ck.mode==="delivery"?`<label class="w">כתובת (רחוב, מספר, עיר)<input id="f_addr" value="${esc(v.addr||"")}"></label>`:""}<label class="w">הערות להזמנה<textarea id="f_note" rows="2" placeholder="קומה, קוד כניסה, העדפות…">${esc(v.note||"")}</textarea></label></div></div>
 <div class="panel"><h3>4. אם חסר מוצר</h3>${[["call","להתקשר אליי"],["swap","להחליף במוצר דומה"],["skip","להוריד מההזמנה"]].map(([k,n])=>`<div class="opt ${ck.subst===k?"on":""}" data-subst="${k}">${n}</div>`).join("")}</div>
 <div class="panel"><h3>5. תשלום</h3>${Object.entries(PAY).filter(([k])=>k!=="terminal"||ck.mode==="delivery").map(([k,n])=>`<div class="opt ${ck.pay===k?"on":""}" data-pay="${k}">${n}</div>`).join("")}<div class="opt dis">💳 כרטיס אשראי באתר <small>(בקרוב)</small></div></div></div>
 <div class="sticky"><div class="panel"><h3>סיכום הזמנה</h3>${Object.entries(cart).map(([id,q])=>{const p=prod(id);return `<div class="tot"><span>${esc(p.name)} <small style="color:var(--mut)">× ${lab(p,q)}</small></span><span>${fmt(price(p)*q)}</span></div>`}).join("")}<div class="sec" style="margin-top:10px"><div style="display:flex;gap:8px"><input type="text" id="cpn" placeholder="קוד קופון" value="${esc(ck.coupon)}" style="flex:1"><button class="btn alt" data-act="coupon">החל</button></div><div class="msg ${t.cpnMsg.startsWith("✓")?"ok":"err"}">${esc(t.cpnMsg||window._cmsg||"")}</div></div>${sumHtml(t)}<div class="msg err" id="cerr"></div><button class="btn" data-act="place" style="width:100%;padding:14px;margin-top:10px;font-size:17px">אישור הזמנה</button><small style="color:var(--mut);display:block;margin-top:8px">התשלום מתבצע בעת קבלת ההזמנה.</small></div></div></div></div>`+foot()}
function readForm(){window._cf={name:$("#f_name")?.value||"",phone:$("#f_phone")?.value||"",addr:$("#f_addr")?.value||"",note:$("#f_note")?.value||""}}
async function submitOrder(){readForm();const f=window._cf,t=totals();let e="";
 if(t.after<S().minOrder)e=`מינימום הזמנה ${fmt(S().minOrder)}`;
 else if(!ck.slot)e="בחרו חלון זמן";else if(f.name.trim().length<2)e="נא למלא שם";else if(!/^05\d{8}$/.test(f.phone.replace(/[-\s]/g,"")))e="מספר טלפון לא תקין";else if(ck.mode==="delivery"&&f.addr.trim().length<5)e="נא למלא כתובת";
 for(const[id,q]of Object.entries(cart)){const p=prod(id);if(!p||p.stock<q){e=`${p?p.name:"מוצר"}: אין מספיק מלאי`;break}}
 if(e){$("#cerr").textContent=e;return}
 f.phone=f.phone.replace(/[-\s]/g,"");const btn=$('[data-act="place"]');btn.disabled=true;btn.textContent="שולח…";
 try{const o=await placeOrder(f);window._cf=null;location.hash="#/order/"+o.num}
 catch(err){btn.disabled=false;btn.textContent="אישור הזמנה";$("#cerr").textContent=err.message;try{await loadShop()}catch(x){}}}
function waLink(o){const lines=o.items.map(i=>`• ${i.name} – ${i.unit==="kg"?i.qty+" ק״ג":i.qty+" יח׳"}`).join("\n");
 const txt=`הזמנה #${o.num} מהאתר 🥕\nשם: ${o.name}\nטלפון: ${o.phone}\n${o.mode==="pickup"?"איסוף עצמי":"כתובת: "+o.addr}\nזמן: ${o.slot}\n\n${lines}\n\nסה״כ: ${fmt(o.total)} (${PAY[o.pay]})${o.note?"\nהערות: "+o.note:""}`;
 return "https://wa.me/"+S().phone+"?text="+encodeURIComponent(txt)}
function trackSteps(o){const flow=o.mode==="pickup"?["new","preparing","ready","delivered"]:["new","preparing","out","delivered"];const idx=flow.indexOf(o.status);
 if(o.status==="cancelled")return `<div class="prog" style="background:#fde8e5">ההזמנה בוטלה.</div>`;
 return `<div class="steps">${flow.map((s,i)=>`<div class="${i<=idx?"on":""}">${ST[s]}</div>`).join("")}</div>`}
function orderCard(o){return `<div class="panel"><div class="row2" style="justify-content:space-between"><h3 style="margin:0">הזמנה #${o.num}</h3>${stag(o.status)}</div>${trackSteps(o)}<div class="kv"><span>${o.mode==="pickup"?"איסוף":"משלוח"}</span><b><bdi dir="ltr">${esc(o.slot)}</bdi></b>${o.mode==="delivery"?`<span>כתובת</span><b>${esc(o.addr)}</b>`:""}<span>תשלום</span><b>${PAY[o.pay]}</b></div>${o.items.map(i=>`<div class="tot"><span>${esc(i.name)} × ${i.unit==="kg"?i.qty+" ק״ג":i.qty+" יח׳"}</span><span>${fmt(i.price*i.qty)}</span></div>`).join("")}${o.disc?`<div class="tot d"><span>קופון ${esc(o.coupon)}</span><span>−${fmt(o.disc)}</span></div>`:""}<div class="tot"><span>משלוח</span><span>${o.fee?fmt(o.fee):"חינם"}</span></div><div class="tot big"><span>סה״כ</span><span>${fmt(o.total)}</span></div></div>`}
function mineOrders(){try{return JSON.parse(localStorage.getItem("yk3mine")||"[]")}catch(e){return[]}}
async function refreshOrder(num){const o=mineOrders().find(o=>o.num===+num);if(!o)return;try{const j=await api("GET",`/api/track?num=${o.num}&phone=${o.phone}`);const m=mineOrders().map(x=>x.num===o.num?j.order:x);localStorage.setItem("yk3mine",JSON.stringify(m));if(j.order.status!==o.status&&location.hash.startsWith("#/order/"))render()}catch(e){}}
function vOrder(num){const o=mineOrders().find(o=>o.num===+num);if(!o)return head()+`<div class="page"><div class="empty">הזמנה לא נמצאה במכשיר הזה. אפשר לחפש ב<a href="#/track">מעקב הזמנה</a>.</div></div>`+foot();
 return head()+`<div class="page" style="max-width:720px"><div class="ok"><div style="font-size:46px">✅</div><h1>תודה ${esc(o.name.split(" ")[0])}, ההזמנה התקבלה!</h1><p>מספר הזמנה <b>#${o.num}</b>. שמרו אותו למעקב.</p><a href="${waLink(o)}" target="_blank" rel="noopener"><button class="btn" style="padding:12px 22px">שליחת ההזמנה לחנות בוואטסאפ 💬</button></a><p style="font-size:13px;color:var(--mut)">בגרסה המלאה ההזמנה נשלחת לחנות אוטומטית. בהדגמה היא נשמרת בדפדפן, ואפשר לראות אותה בעמוד הניהול.</p></div><div style="height:16px"></div>${orderCard(o)}<a href="#/"><button class="btn alt">חזרה לחנות</button></a></div>`+foot()}
function vTrack(){const r=window._trk;return head()+`<div class="page" style="max-width:620px"><h1>מעקב הזמנה</h1><div class="panel"><div class="fl"><label>מספר הזמנה<input id="t_num" inputmode="numeric"></label><label>טלפון<input id="t_ph" type="tel"></label></div><button class="btn" data-act="track" style="margin-top:10px">חיפוש</button><div class="msg err" id="terr"></div></div>${r?orderCard(r):""}</div>`+foot()}

/* ============ ADMIN ============ */
const isAdmin=()=>!!TOKEN;
const ADM_ICONS={
 "":"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><rect x='3' y='3' width='7' height='7' rx='1.5'/><rect x='14' y='3' width='7' height='7' rx='1.5'/><rect x='3' y='14' width='7' height='7' rx='1.5'/><rect x='14' y='14' width='7' height='7' rx='1.5'/></svg>",
 orders:"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z'/><path d='m3.3 7 8.7 5 8.7-5'/><path d='M12 22V12'/></svg>",
 prices:"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><line x1='12' y1='2' x2='12' y2='22'/><path d='M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'/></svg>",
 products:"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z'/><path d='M3 6h18'/><path d='M16 10a4 4 0 0 1-8 0'/></svg>",
 coupons:"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z'/><line x1='7' y1='7' x2='7.01' y2='7'/></svg>",
 settings:"<svg viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><circle cx='12' cy='12' r='3'/><path d='M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'/></svg>",
};
const ADM_TITLES={"":"דשבורד",orders:"הזמנות",prices:"מחירון יומי",products:"מוצרים",coupons:"קופונים",settings:"הגדרות"};
function aside(cur){const nw=DB.orders.filter(o=>o.status==="new").length;
 const L=[["","דשבורד"],["orders","הזמנות",nw],["prices","מחירון יומי"],["products","מוצרים"],["coupons","קופונים"],["settings","הגדרות"]];
 return `<div class="side"><div class="logo">ניהול · <span>${esc(S().shop)}</span></div>${L.map(([k,n,b])=>`<a href="#/admin${k?"/"+k:""}" class="${cur===k?"on":""}"><span class="si">${ADM_ICONS[k]}</span><span class="sl">${n}</span>${b?`<b>${b}</b>`:""}</a>`).join("")}<div class="side-sp"></div><a href="#/">← לאתר</a><a href="#" data-act="logout">יציאה</a></div>`}
function admMobChrome(cur){const nw=DB.orders.filter(o=>o.status==="new").length;
 const tabs=[["","דשבורד"],["orders","הזמנות",nw],["prices","מחירים"],["products","מוצרים"],["settings","הגדרות"]];
 return `<header class="adm-mob-top"><div class="logo">ניהול · <span>${esc(S().shop)}</span></div><span class="adm-mob-title">${ADM_TITLES[cur]||"ניהול"}</span><a href="#/" class="adm-mob-back">לאתר ←</a></header>
 <nav class="adm-mob-nav" aria-label="ניווט ניהול">${tabs.map(([k,n,b])=>`<a href="#/admin${k?"/"+k:""}" class="${cur===k||(k==="settings"&&cur==="coupons")?"on":""}"><span class="mi">${ADM_ICONS[k]}${b?`<b>${b}</b>`:""}</span><span>${n}</span></a>`).join("")}</nav>`}
function vAdmin(sub,arg){
 if(!isAdmin())return `<div class="login"><div class="logo">ניהול ${esc(S().shop||"ירקניה")}</div><p style="color:var(--mut)">כניסה לצוות החנות</p><input type="password" id="apw" placeholder="סיסמה" style="width:100%;margin-bottom:10px"><button class="btn" data-act="login" style="width:100%">כניסה</button><div class="msg err" id="lerr"></div></div>`;
 let h="";
 if(sub==="orders")h=aOrders();else if(sub==="prices")h=aPrices();else if(sub==="products")h=arg?aProdEdit(arg):aProducts();else if(sub==="coupons")h=aCoupons();else if(sub==="settings")h=aSettings();else h=aDash();
 return `<div class="adm">${admMobChrome(sub||"")}${aside(sub||"")}<div class="main">${h}</div></div>`}
const isToday=ts=>new Date(ts).toDateString()===new Date().toDateString();
function aDash(){
 const act=DB.orders.filter(o=>o.status!=="cancelled"),today=act.filter(o=>isToday(o.ts));
 const days=[...Array(7)].map((_,i)=>{const d=new Date();d.setDate(d.getDate()-6+i);const s=act.filter(o=>new Date(o.ts).toDateString()===d.toDateString()).reduce((a,o)=>a+o.total,0);return{l:d.getDate()+"/"+(d.getMonth()+1),s}});
 const mx=Math.max(1,...days.map(d=>d.s));
 const cnt={};act.forEach(o=>o.items.forEach(i=>cnt[i.id]=(cnt[i.id]||0)+i.qty));
 const top=Object.entries(cnt).sort((a,b)=>b[1]-a[1]).slice(0,5);
 const low=DB.products.filter(p=>p.active&&p.stock<=10);
 const w=act.filter(o=>Date.now()-o.ts<7*864e5);
 return `<div class="row2" style="justify-content:space-between;margin-bottom:16px"><h1 style="margin:0">דשבורד</h1><a href="#/admin/prices" class="btn" style="text-decoration:none">עדכון מחירים יומי ←</a></div><div class="kpis"><div class="kpi"><small>הזמנות היום</small><b>${today.length}</b></div><div class="kpi"><small>מחזור היום</small><b>${fmt(today.reduce((a,o)=>a+o.total,0))}</b></div><div class="kpi"><small>מחזור 7 ימים</small><b>${fmt(w.reduce((a,o)=>a+o.total,0))}</b></div><div class="kpi"><small>ממתינות לטיפול</small><b style="color:var(--r)">${DB.orders.filter(o=>o.status==="new").length}</b></div><div class="kpi"><small>ממוצע להזמנה</small><b>${fmt(w.length?w.reduce((a,o)=>a+o.total,0)/w.length:0)}</b></div></div>
 <div class="two"><div class="panel"><h3>מחזור 7 ימים אחרונים</h3><div class="chart">${days.map(d=>`<div><span>${d.s?Math.round(d.s):""}</span><i style="height:${d.s/mx*100}%"></i><span>${d.l}</span></div>`).join("")}</div></div>
 <div class="panel"><h3>המוצרים הנמכרים ביותר</h3>${top.map(([id,q],i)=>{const p=prod(id);return p?`<div class="tot"><span>${i+1}. ${esc(p.name)}</span><b>${q} ${p.unit==="kg"?"ק״ג":"יח׳"}</b></div>`:""}).join("")}<h3 style="margin-top:16px">מלאי נמוך (${low.length})</h3>${low.length?low.map(p=>`<div class="tot"><a href="#/admin/products/${p.id}">${esc(p.name)}</a><b style="color:${p.stock<=0?"var(--r)":"var(--o)"}">${p.stock<=0?"אזל":p.stock}</b></div>`).join(""):"הכל במלאי"}</div></div>
 <h3>הזמנות אחרונות</h3>${ordersTable(DB.orders.slice(0,6))}`}
function ordersTable(L){return `<div class="tw"><table class="t"><tr><th>#</th><th>לקוח</th><th>זמן</th><th class="hm">סוג</th><th>סכום</th><th>סטטוס</th></tr>${L.map(o=>`<tr class="click" data-ord="${o.num}"><td>${o.num}</td><td>${esc(o.name)}</td><td>${dt(o.ts)}</td><td class="hm">${o.mode==="pickup"?"איסוף":"משלוח"}</td><td>${fmt(o.total)}</td><td>${stag(o.status)}</td></tr>`).join("")||`<tr><td colspan="6" style="text-align:center;color:var(--mut)">אין הזמנות</td></tr>`}</table></div>`}
let ofilter="all",oq="";
function aOrders(){const c=s=>DB.orders.filter(o=>s==="all"||o.status===s).length;
 const L=DB.orders.filter(o=>(ofilter==="all"||o.status===ofilter)&&(!oq||String(o.num).includes(oq)||o.name.includes(oq)||o.phone.includes(oq)));
 return `<h1>הזמנות</h1><div class="tabs" style="margin-bottom:10px">${["all","new","preparing","out","ready","delivered","cancelled"].map(s=>`<button class="tab ${ofilter===s?"on":""}" data-of="${s}">${s==="all"?"הכל":ST[s]} (${c(s)})</button>`).join("")}</div><div class="row2" style="margin-bottom:12px"><input type="search" id="oq" placeholder="חיפוש לפי מספר, שם או טלפון" value="${esc(oq)}" style="flex:1;min-width:200px"><button class="btn alt" data-act="csv">ייצוא CSV</button></div>${ordersTable(L)}`}
function orderDrawer(num){const o=DB.orders.find(o=>o.num===num);if(!o)return"";const nx=NEXT(o);
 return `<div class="drawer2" data-act="closeo"><div class="in" onclick="event.stopPropagation()"><div class="row2" style="justify-content:space-between"><h2 style="margin:0">הזמנה #${o.num}</h2><button class="x" data-act="closeo">×</button></div>${stag(o.status)}<div class="kv" style="margin-top:12px"><span>לקוח</span><b>${esc(o.name)}</b><span>טלפון</span><b><a href="tel:${o.phone}">${o.phone}</a></b><span>${o.mode==="pickup"?"איסוף":"כתובת"}</span><b>${o.mode==="pickup"?"מהחנות":esc(o.addr)}</b><span>זמן</span><b><bdi dir="ltr">${esc(o.slot||"—")}</bdi></b><span>תשלום</span><b>${PAY[o.pay]}</b><span>אם חסר</span><b>${{call:"להתקשר",swap:"להחליף",skip:"להוריד"}[o.subst]}</b>${o.note?`<span>הערות</span><b>${esc(o.note)}</b>`:""}</div>
 ${o.items.map(i=>`<div class="tot"><span>${esc(i.name)} × ${i.unit==="kg"?i.qty+" ק״ג":i.qty+" יח׳"}</span><span>${fmt(i.price*i.qty)}</span></div>`).join("")}${o.disc?`<div class="tot d"><span>קופון ${esc(o.coupon)}</span><span>−${fmt(o.disc)}</span></div>`:""}<div class="tot"><span>משלוח</span><span>${o.fee?fmt(o.fee):"חינם"}</span></div><div class="tot big"><span>סה״כ</span><span>${fmt(o.total)}</span></div>
 <h4>היסטוריה</h4>${o.hist.map(h=>`<div class="tot"><span>${ST[h.s]}</span><small>${dt(h.t)}</small></div>`).join("")}
 <div class="row2 noprint" style="margin-top:14px">${nx?`<button class="btn" data-setst="${o.num}:${nx}">${NEXTL[nx]}</button>`:""}${o.status!=="cancelled"&&o.status!=="delivered"?`<button class="btn alt" data-setst="${o.num}:cancelled" style="color:var(--r)">ביטול הזמנה</button>`:""}<a href="https://wa.me/972${o.phone.slice(1)}" target="_blank" rel="noopener"><button class="btn alt">וואטסאפ ללקוח</button></a><button class="btn alt" data-act="print">הדפסה</button></div></div></div>`}
function aProducts(){return `<div class="row2" style="justify-content:space-between;margin-bottom:14px"><h1 style="margin:0">מוצרים (${DB.products.length})</h1><div class="row2"><a href="#/admin/prices" class="btn alt" style="text-decoration:none">ניהול מחירון יומי</a><a href="#/admin/products/new" class="btn" style="text-decoration:none">+ מוצר חדש</a></div></div><div class="tw"><table class="t"><tr><th class="hm"></th><th>שם</th><th>מחיר</th><th class="hm">תמחור</th><th>מבצע %</th><th>מלאי</th><th>פעיל</th><th></th></tr>${DB.products.map(p=>`<tr><td class="hm"><img loading="lazy" decoding="async" src="${p.img}" alt=""></td><td><b>${esc(p.name)}</b><br><small style="color:var(--mut)">${p.cat==="veg"?"ירק":"פרי"} · ${p.unit==="kg"?"לק״ג":"ליחידה"}</small></td><td><input class="sm" type="number" step="0.1" min="0" value="${p.price}" data-f="price:${p.id}"></td><td class="hm"><a href="#/admin/prices" style="text-decoration:none">${typeof productPricingBadge==="function"?productPricingBadge(p):""}</a></td><td><input class="sm" type="number" min="0" max="90" value="${Math.round((p.sale||0)*100)}" data-f="sale:${p.id}"></td><td><input class="sm" type="number" min="0" step="${stepOf(p)}" value="${p.stock}" data-f="stock:${p.id}" style="${p.stock<=10?"border-color:var(--o)":""}"></td><td><input type="checkbox" ${p.active?"checked":""} data-f="active:${p.id}"></td><td class="row2"><a href="#/admin/products/${p.id}"><button class="btn alt">עריכה</button></a></td></tr>`).join("")}</table></div><small style="color:var(--mut)">שינויים בטבלה נשמרים מיד.</small>`}
function aProdEdit(id){const isNew=id==="new",p=isNew?{id:"",name:"",cat:"veg",price:0,unit:"kg",origin:"",org:false,months:[],kcal:0,note:"",desc:"",stock:0,sale:0,img:"img/market.jpg",active:true,pop:0}:prod(id);if(!p)return `<div class="empty">לא נמצא</div>`;
 window._ed=window._ed&&window._ed.__id===id?window._ed:{...JSON.parse(JSON.stringify(p)),__id:id};const e=window._ed;
 return `<a href="#/admin/products">← חזרה</a><h1>${isNew?"מוצר חדש":"עריכת "+esc(p.name)}</h1><div class="panel"><div class="fl"><label>שם<input id="e_name" value="${esc(e.name)}"></label><label>מקור<input id="e_origin" value="${esc(e.origin)}"></label><label>קטגוריה<select id="e_cat"><option value="veg" ${e.cat==="veg"?"selected":""}>ירקות</option><option value="fruit" ${e.cat==="fruit"?"selected":""}>פירות</option></select></label><label>יחידת מכירה<select id="e_unit"><option value="kg" ${e.unit==="kg"?"selected":""}>לק״ג</option><option value="unit" ${e.unit==="unit"?"selected":""}>ליחידה</option></select></label><label>מחיר ₪<input id="e_price" type="number" step="0.1" value="${e.price}"></label><label>מבצע %<input id="e_sale" type="number" min="0" max="90" value="${Math.round((e.sale||0)*100)}"></label><label>מלאי<input id="e_stock" type="number" min="0" step="0.5" value="${e.stock}"></label><label>קלוריות ל-100 גרם<input id="e_kcal" type="number" value="${e.kcal}"></label><label class="w">תיאור<textarea id="e_desc" rows="3">${esc(e.desc)}</textarea></label><label class="w">הערה תזונתית<input id="e_note" value="${esc(e.note)}"></label><label class="w">חודשי עונה (מופרדים בפסיק, 1-12)<input id="e_months" value="${e.months.join(",")}"></label><label class="chk w" style="flex-direction:row"><input type="checkbox" id="e_org" ${e.org?"checked":""}>מוצר אורגני</label><label class="w">תמונה<input type="file" id="e_file" accept="image/*"></label><div class="w"><img id="e_prev" src="${e.img}" style="max-width:220px;border-radius:12px" alt=""></div></div><div class="row2" style="margin-top:12px"><button class="btn" data-act="saveprod">שמירה</button>${isNew?"":`<button class="btn alt" data-act="delprod" style="color:var(--r)">מחיקת מוצר</button>`}</div><div class="msg err" id="eerr"></div></div>`}
function aCoupons(){return `<h1>קופונים</h1><div class="tw"><table class="t"><tr><th>קוד</th><th>סוג</th><th>ערך</th><th>מינימום</th><th>פעיל</th><th></th></tr>${DB.coupons.map((c,i)=>`<tr><td><b>${esc(c.code)}</b></td><td>${{pct:"אחוז",fix:"סכום קבוע",ship:"משלוח חינם"}[c.type]}</td><td>${c.type==="pct"?c.value+"%":c.type==="fix"?fmt(c.value):"—"}</td><td>${fmt(c.min)}</td><td><input type="checkbox" ${c.active?"checked":""} data-cact="${i}"></td><td><button class="btn alt" data-cdel="${i}" style="color:var(--r)">מחיקה</button></td></tr>`).join("")}</table></div><div class="panel" style="margin-top:16px"><h3>קופון חדש</h3><div class="fl"><label>קוד<input id="c_code" placeholder="SUMMER15"></label><label>סוג<select id="c_type"><option value="pct">אחוז הנחה</option><option value="fix">סכום קבוע</option><option value="ship">משלוח חינם</option></select></label><label>ערך<input id="c_val" type="number" value="10"></label><label>הזמנה מינימלית ₪<input id="c_min" type="number" value="0"></label></div><button class="btn" data-act="addcpn" style="margin-top:10px">הוספה</button><div class="msg err" id="cerr2"></div></div>`}
function aSettings(){const s=S();return `<h1>הגדרות</h1><div class="panel"><h3>פרטי החנות</h3><div class="fl"><label>שם החנות<input id="s_shop" value="${esc(s.shop)}"></label><label>וואטסאפ (בפורמט 9725XXXXXXXX)<input id="s_phone" value="${esc(s.phone)}"></label><label class="w">כתובת<input id="s_addr" value="${esc(s.addr)}"></label></div></div><div class="panel"><h3>משלוחים</h3><div class="fl"><label>מינימום הזמנה ₪<input id="s_min" type="number" value="${s.minOrder}"></label><label>משלוח חינם מעל ₪<input id="s_free" type="number" value="${s.freeFrom}"></label><label>דמי משלוח ₪<input id="s_fee" type="number" value="${s.fee}"></label><label>שעות הכנה מראש<input id="s_lead" type="number" value="${s.lead}"></label></div></div><div class="panel"><h3>חלונות משלוח לפי יום</h3><small style="color:var(--mut)">פורמט: 9-12,12-15. ריק = סגור.</small><div class="fl" style="margin-top:8px">${DAYS.map((d,i)=>`<label>${d}<input id="s_h${i}" value="${esc(s.hours[i])}"></label>`).join("")}</div></div><div class="panel"><h3>אבטחה</h3><div class="fl"><label>סיסמת ניהול חדשה (ריק = ללא שינוי, לפחות 8 תווים)<input id="s_pw" type="password" autocomplete="new-password"></label></div></div><div class="row2"><button class="btn" data-act="savesettings">שמירה</button><button class="btn alt" data-act="refresh">רענון נתונים</button></div>`}
function csv(){const rows=[["מספר","תאריך","לקוח","טלפון","סוג","סכום","סטטוס","תשלום"],...DB.orders.map(o=>[o.num,new Date(o.ts).toISOString().slice(0,16),o.name,o.phone,o.mode,o.total,ST[o.status],PAY[o.pay]])];
 const b=new Blob(["\ufeff"+rows.map(r=>r.map(x=>`"${String(x).replace(/"/g,'""')}"`).join(",")).join("\n")],{type:"text/csv"});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="orders.csv";a.click()}

/* ============ ROUTER + EVENTS ============ */
let openOrd=null;
/* ---- in-place DOM patching: no flashes, no image reloads ---- */
function morph(a,html){const t=document.createElement("template");t.innerHTML=html;sync(a,t.content)}
function sameEl(x,y){return x.nodeType===y.nodeType&&(x.nodeType!==1||x.tagName===y.tagName)}
function syncAttrs(a,b){for(const at of [...a.attributes])if(!b.hasAttribute(at.name))a.removeAttribute(at.name);for(const at of [...b.attributes])if(a.getAttribute(at.name)!==at.value)a.setAttribute(at.name,at.value)}
function sync(a,b){if(a.id==="grid"&&!b.childNodes.length&&a.childNodes.length)return;
 const ac=[...a.childNodes],bc=[...b.childNodes];
 bc.forEach((n,i)=>{const o=ac[i];
  if(!o){a.appendChild(document.importNode(n,true));return}
  if(!sameEl(o,n)){a.replaceChild(document.importNode(n,true),o);return}
  if(n.nodeType!==1){if(o.nodeValue!==n.nodeValue)o.nodeValue=n.nodeValue;return}
  syncAttrs(o,n);const tg=o.tagName,act=document.activeElement===o;
  if(tg==="TEXTAREA"){if(!act)o.value=n.textContent;return}
  if(tg==="INPUT"){if(!act){if(o.type==="checkbox"||o.type==="radio")o.checked=n.hasAttribute("checked");else o.value=n.getAttribute("value")||""}return}
  sync(o,n);
  if(tg==="SELECT"&&!act){const sel=[...n.options].findIndex(x=>x.hasAttribute("selected"));if(sel>=0)o.selectedIndex=sel}});
 while(a.childNodes.length>bc.length)a.removeChild(a.lastChild)}
function render(){const y=window.scrollY,f={};["q","sort"].forEach(k=>{const e=document.getElementById(k);if(e)f[k]=e.value});["fSale","fOrg","fSea"].forEach(k=>{const e=document.getElementById(k);if(e)f[k]=e.checked});const ap=document.getElementById("app");ap.style.minHeight=ap.offsetHeight+"px";const hs=location.hash;_render();for(const k in f){const e=document.getElementById(k);if(e){if(typeof f[k]==="boolean")e.checked=f[k];else e.value=f[k]}}if(f.q!==undefined||f.sort!==undefined||f.fSale!==undefined){if(document.getElementById("grid"))fillGrid()}document.documentElement.classList.toggle("lock",!!(drawer||openOrd||(typeof prUI!=="undefined"&&prUI.modal)));if(hs===lastH)window.scrollTo(0,y);setTimeout(()=>{ap.style.minHeight=""},350)}
function _render(){
 const h=location.hash.replace(/^#\/?/,""),[a,b,c]=h.split("/");const app=$("#app");
 if(a==="admin"){if(isAdmin()&&!adminLoaded){app.innerHTML='<div class="login">טוען…</div>';loadAdmin().then(render).catch(()=>{TOKEN="";render()});return}app.innerHTML=vAdmin(b||"",c)+(openOrd?orderDrawer(openOrd):"");return}
 let v;
 if(a==="p")v=vProduct(b);else if(a==="checkout")v=vCheckout();else if(a==="order"){v=vOrder(b);setTimeout(()=>refreshOrder(b),0)}else if(a==="track")v=vTrack();else if(a==="about")v=vAbout();else if(a==="boxes")v=vBoxes();else v=vHome();
 morph(app,v+(drawer?drawerHtml():""));
 if(!a||a==="")fillGrid();
}
let lastH=location.hash;
function bump(){const b=document.querySelector(".cartbtn");if(b){b.classList.remove("bump");void b.offsetWidth;b.classList.add("bump")}}
window.addEventListener("hashchange",()=>{setTimeout(()=>{const a=document.getElementById("app");a.classList.remove("enter");void a.offsetWidth;a.classList.add("enter")},0);drawer=false;openOrd=null;window._ed=null;if(typeof prUI!=="undefined")prUI.modal="";if(lastH.split("/")[0]!==location.hash.split("/")[0]||true)window.scrollTo(0,0);lastH=location.hash;render()});
function add(id,d){const p=prod(id);let q=Math.max(0,+((cart[id]||0)+d*stepOf(p)).toFixed(2));if(q>p.stock){q=p.stock;toast("זה כל המלאי שיש ("+lab(p,p.stock)+")")}if(q)cart[id]=q;else delete cart[id];saveCart();render();bump()}
async function run(f){try{await f()}catch(e){toast(e.message||"שגיאה");$("#eerr")&&($("#eerr").textContent=e.message)}}
document.addEventListener("click",e=>{
 const t=e.target.closest("[data-a],[data-m],[data-cat],[data-box],[data-act],[data-go],[data-mode],[data-slot],[data-subst],[data-pay],[data-ord],[data-of],[data-setst],[data-cdel]");if(!t)return;
 const d=t.dataset;
 if(d.a){add(d.a,1);if(d.open)drawer=true,render()}else if(d.m)add(d.m,-1);
 else if(d.cat){cat=d.cat;render()}
 else if(d.go){document.getElementById("shop").scrollIntoView({behavior:"smooth"})}
 else if(d.box!==undefined){const b=BOXES[d.box];boxLive(b).forEach(([id,q])=>{const p=prod(id);cart[id]=Math.min(p.stock,+((cart[id]||0)+q).toFixed(2))});saveCart();drawer=true;render();toast("נוסף: "+b.n)}
 else if(d.mode){readForm();ck.mode=d.mode;if(d.mode==="pickup"&&ck.pay==="terminal")ck.pay="cash";render()}
 else if(d.slot){readForm();ck.slot=d.slot;render()}
 else if(d.subst){readForm();ck.subst=d.subst;render()}
 else if(d.pay){readForm();ck.pay=d.pay;render()}
 else if(d.ord){openOrd=+d.ord;render()}
 else if(d.of){ofilter=d.of;render()}
 else if(d.setst){const[n,s]=d.setst.split(":");run(async()=>{await setStatus(+n,s);render()})}
 else if(d.cdel){run(async()=>{await api("DELETE","/api/admin/coupon/"+encodeURIComponent(DB.coupons[+d.cdel].code),null,true);await loadAdmin();render()})}
 else switch(d.act){
  case"cart":drawer=true;render();break;case"close":drawer=false;if(!t.closest("a")){const dr=document.querySelector(".dr.on");if(dr){dr.classList.add("out");const ov=document.querySelector(".ov.on");ov&&ov.classList.add("out");setTimeout(render,200)}else render()}else setTimeout(render,0);break;
  case"coupon":run(async()=>{readForm();const code=$("#cpn").value.trim().toUpperCase();window._cmsg="";if(!code){ck.coupon="";ck.cdef=null}else{const j=await api("POST","/api/coupon",{code});if(j.ok){ck.coupon=code;ck.cdef=j.coupon}else{ck.coupon="";ck.cdef=null;window._cmsg="קוד קופון לא תקין"}}render()});break;
  case"place":submitOrder();break;
  case"track":run(async()=>{const n=+$("#t_num").value,ph=$("#t_ph").value.replace(/[-\s]/g,"");try{const j=await api("GET",`/api/track?num=${n}&phone=${ph}`);window._trk=j.order;render()}catch(err){window._trk=null;render();$("#terr").textContent=err.message}});break;
  case"login":run(async()=>{try{const j=await api("POST","/api/admin/login",{pw:$("#apw").value});TOKEN=j.token;sessionStorage.setItem("ykt",TOKEN);adminLoaded=false;render()}catch(err){$("#lerr").textContent=err.message}});break;
  case"logout":e.preventDefault();api("POST","/api/admin/logout",{},true).catch(()=>{});TOKEN="";adminLoaded=false;sessionStorage.removeItem("ykt");location.hash="#/";break;
  case"refresh":run(async()=>{await loadAdmin();render();toast("עודכן ✓")});break;
  case"closeo":openOrd=null;render();break;case"print":window.print();break;case"csv":csv();break;
  case"saveprod":run(saveProd);break;
  case"delprod":if(confirm("למחוק את המוצר?"))run(async()=>{await api("DELETE","/api/admin/product/"+window._ed.__id,null,true);window._ed=null;await loadAdmin();location.hash="#/admin/products"});break;
  case"addcpn":run(async()=>{const code=$("#c_code").value.trim().toUpperCase();if(!/^[A-Z0-9]{3,16}$/.test(code)){$("#cerr2").textContent="קוד: 3-16 אותיות באנגלית/ספרות";return}if(DB.coupons.some(c=>c.code===code)){$("#cerr2").textContent="הקוד קיים";return}await api("POST","/api/admin/coupon",{code,type:$("#c_type").value,value:+$("#c_val").value,min:+$("#c_min").value},true);await loadAdmin();render()});break;
  case"savesettings":run(async()=>{const b={shop:$("#s_shop").value,phone:$("#s_phone").value,addr:$("#s_addr").value,minOrder:+$("#s_min").value,freeFrom:+$("#s_free").value,fee:+$("#s_fee").value,lead:+$("#s_lead").value,hours:DAYS.map((_,i)=>$("#s_h"+i).value)};const pw=$("#s_pw").value;if(pw)b.newpw=pw;await api("PUT","/api/admin/settings",b,true);await loadAdmin();toast("נשמר ✓");render()});break;
 }
});
document.addEventListener("change",e=>{const t=e.target;
 if(t.dataset.f){const[k,id]=t.dataset.f.split(":");const v=k==="active"?t.checked:k==="sale"?Math.min(90,Math.max(0,+t.value))/100:Math.max(0,+t.value);run(async()=>{await api("PUT","/api/admin/product/"+id,{[k]:v},true);await loadAdmin();toast("נשמר ✓");render()})}
 else if(t.dataset.cact){const c=DB.coupons[+t.dataset.cact];run(async()=>{await api("POST","/api/admin/coupon",{...c,active:t.checked},true);await loadAdmin()})}
 else if(t.id==="e_file"&&t.files[0]){const r=new FileReader();r.onload=()=>{const im=new Image();im.onload=()=>{const c=document.createElement("canvas"),k=Math.min(1,700/Math.max(im.width,im.height));c.width=im.width*k;c.height=im.height*k;c.getContext("2d").drawImage(im,0,0,c.width,c.height);window._ed.img=c.toDataURL("image/jpeg",.8);$("#e_prev").src=window._ed.img};im.src=r.result};r.readAsDataURL(t.files[0])}
 else if(["sort","fSale","fOrg","fSea"].includes(t.id))fillGrid();
});
document.addEventListener("input",e=>{if(e.target.id==="q")fillGrid();if(e.target.id==="oq"){oq=e.target.value;const p=e.target.selectionStart;render();const n=$("#oq");n.focus();n.setSelectionRange(p,p)}});
async function saveProd(){const e=window._ed,g=i=>$("#e_"+i).value;const isNew=e.__id==="new";
 const name=g("name").trim();if(name.length<2)throw new Error("נא למלא שם");if(!(+g("price")>0))throw new Error("מחיר חייב להיות גדול מ-0");
 let img=e.img;if(img&&img.startsWith("data:")){const j=await api("POST","/api/admin/image",{data:img},true);img=j.url}
 const body={name,origin:g("origin"),cat:g("cat"),unit:g("unit"),price:+g("price"),sale:Math.min(90,Math.max(0,+g("sale")))/100,stock:Math.max(0,+g("stock")),kcal:+g("kcal"),desc:g("desc"),note:g("note"),months:g("months").split(",").map(x=>+x.trim()).filter(x=>x>=1&&x<=12),org:$("#e_org").checked,img,active:e.active!==false};
 await api(isNew?"POST":"PUT","/api/admin/product"+(isNew?"":"/"+e.__id),body,true);window._ed=null;await loadAdmin();toast("נשמר ✓");location.hash="#/admin/products"}
async function boot(){$("#app").innerHTML='<div class="login" style="margin-top:30vh">טוען את החנות…</div>';
 try{await loadShop();render()}catch(err){$("#app").innerHTML=`<div class="login" style="margin-top:20vh"><h2>החנות לא זמינה כרגע</h2><p>${esc(err.message)}</p><button class="btn" onclick="boot()">נסו שוב</button></div>`}}
setInterval(()=>{if(isAdmin()&&adminLoaded&&location.hash.startsWith("#/admin")&&!openOrd&&!document.activeElement?.matches("input,textarea,select")&&!location.hash.includes("products/")&&!(location.hash.includes("/prices")&&typeof prUI!=="undefined"&&(prUI.modal||prUI.applying||prUI.selected.size)))loadAdmin().then(render).catch(()=>{})},30000);
boot();

["load","error"].forEach(ev=>document.addEventListener(ev,e=>{const i=e.target;if(i&&i.tagName==="IMG")i.classList.add("ld")},true));
