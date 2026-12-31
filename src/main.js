import { W, P, D, A, L3, R, Te, IC, ART, AV, BR } from './data.js';

const svg=(k,par)=>par.insertAdjacentHTML('beforeend','<svg class="i" viewBox="0 0 48 48" aria-hidden="true">'+IC[k]+'</svg>');
let only=false;
const minDate=()=>{const d=new Date(),x=Te.find(v=>v[0]===S.te);if(x&&x[7]===1)d.setDate(d.getDate()+1);return d.toLocaleDateString('en-CA')};
let L=0;
try{L=+localStorage.getItem('fixit-lang')||0}catch(e){}
let S={},sort='near';
const t=k=>W[k][L],m=document.getElementById('m');
const h=(tag,text,par=m,cls)=>{const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;par.appendChild(e);return e};
const btn=(text,fn,par=m,cls)=>{const b=h('button',text,par,cls);b.type='button';b.onclick=fn;return b};
const nav=p=>{if(location.hash==='#'+p)draw();else location.hash=p};
const keep=fn=>{const y=scrollY;fn();draw();scrollTo(0,y)};
const choices=(list,key,label)=>{const g=h('div','',m,'grid');list.forEach(v=>{const b=btn(label(v),()=>keep(()=>{S[key]=v;if(key==='d'){delete S.p;delete S.te}}),g,S[key]===v?'on':'');b.setAttribute('aria-pressed',S[key]===v)})};
const km=a=>{const x=A[a],y=A[S.a];return Math.hypot((x[0]-y[0])*111,(x[1]-y[1])*108)};
const cost=x=>{const parts=Math.round(D[S.d][3]*x[4]/50)*50,lab=Math.round(500*x[4]/10)*10;return{parts,lab,total:parts+lab+150}};
const rs=n=>'₹'+n.toLocaleString('en-IN');
const name=x=>['Technician','तकनीशियन','ತಂತ್ರಜ್ಞ'][L]+' '+x[0];
function bar(back,label,ok,next){const e=h('p','');e.id='err';e.setAttribute('role','alert');const b=h('div','',m,'bar');btn(t('back'),()=>nav(back),b);if(next)btn(label,()=>ok()?nav(next):e.textContent=t('need'),b,'main')}
const field=(type,label,key)=>{h('h3',label);const i=h(type==='textarea'?'textarea':'input');if(type==='date'){i.type=type;i.min=minDate()}i.setAttribute('aria-label',label);i.value=S[key]||'';i.oninput=()=>S[key]=i.value};
function draw(){
let p=location.hash.slice(1)||'home';
if(p!=='home'&&p!=='book'){if(S.d==null)p='book';else if(p!=='brand'&&!S.br)p='brand';else if(p!=='brand'&&p!=='area'&&!S.a)p='area';else if(p!=='brand'&&p!=='area'&&p!=='problem'&&(!S.p||(S.p==='oth'&&!(S.other||'').trim())))p='problem';else if((p==='pickup'||p==='done')&&S.te==null)p='technicians';else if(p==='done'&&!(S.addr&&S.date))p='pickup'}
m.textContent='';document.documentElement.lang=['en','hi','kn'][L];
const pages=['book','brand','area','problem','technicians','pickup'],at=pages.indexOf(p);if(at>=0){const s=h('div','',m,'steps'),names=[['Device','डिवाइस','ಸಾಧನ'],['Brand','ब्रांड','ಬ್ರ್ಯಾಂಡ್'],['Area','इलाका','ಪ್ರದೇಶ'],['Problem','समस्या','ಸಮಸ್ಯೆ'],['Technician','तकनीशियन','ತಂತ್ರಜ್ಞ'],['Pickup','पिकअप','ಪಿಕಪ್']],val=[S.d!=null&&D[S.d][1][L],S.br==='Other'?P.oth[L]:S.br,S.a,S.p&&P[S.p][L],S.te&&S.te,S.date];names.forEach((n,i)=>{const b=btn(n[L]+'\n'+(val[i]||'–'),()=>nav(pages[i]),s,i<=at?'f':'');b.disabled=i>at;if(i===at)b.setAttribute('aria-current','step')})}
if(p==='home'){const x=h('div','',m,'hero');h('h1',t('hero'),x);h('p',t('sub'),x);btn(t('book'),()=>{S={};nav('book')},x,'main');x.firstChild.parentNode.insertAdjacentHTML('beforeend','');const left=h('div','',x);[...x.children].slice(0,-1).forEach(e=>left.appendChild(e));x.insertAdjacentHTML('beforeend',ART);
h('h3',t('dev'));const quick=h('div','',m,'grid');D.forEach((d,i)=>{const b=btn('',()=>keep(()=>{S={d:i}}),quick,S.d===i?'on':'');svg('d'+i,b);h('span',d[1][L],b)});if(S.d!=null){const bb=h('div','',m,'bar');bb.style.justifyContent='flex-end';btn(t('next')+' →',()=>nav('book'),bb,'main')}
const g=h('div','',m,'grid');g.style.marginTop='20px';['🛡️','🧾','🚚','✅'].forEach((ic,i)=>{const c=h('div','',g,'box');svg('f'+i,c);h('b',t('f'+(i+1)),c)});
h('h3',''+t('book'));const how=h('div','',m,'how');['dev','prob','tech','when','f4'].forEach((k,i)=>{const c=h('div','',how);h('b',i+1,c);h('span',t(k),c)});
const end=h('div','',m,'end');h('h2',['Broken things deserve better solutions.','ख़राब चीज़ों को बेहतर समाधान चाहिए।','ಕೆಟ್ಟ ವಸ್ತುಗಳಿಗೆ ಉತ್ತಮ ಪರಿಹಾರ ಬೇಕು.'][L],end);btn(t('book')+' →',()=>{S={};nav('book')},end,'main')}
else if(p==='book'){h('h2',t('dev'));const g=h('div','',m,'grid');D.forEach((d,i)=>{const b=btn('',()=>keep(()=>{if(S.d!==i){delete S.p;delete S.te;delete S.br}S.d=i}),g,S.d===i?'on':'');svg('d'+i,b);h('span',d[1][L],b)});
bar('home',t('next'),()=>S.d!=null,'brand')}
else if(p==='brand'){h('h2',D[S.d][1][L]+': '+['Choose the brand','ब्रांड चुनें','ಬ್ರ್ಯಾಂಡ್ ಆಯ್ಕೆಮಾಡಿ'][L]);choices(BR[S.d].concat('Other'),'br',v=>v==='Other'?P.oth[L]:v);bar('book',t('next'),()=>S.br,'area')}
else if(p==='area'){h('h2',t('area'));choices(Object.keys(A),'a',v=>''+v);bar('brand',t('next'),()=>S.a,'problem')}
else if(p==='problem'){h('h2',D[S.d][1][L]+': '+t('prob'));choices([...D[S.d][2].split(' '),'oth'],'p',k=>P[k][L]);if(S.p==='oth')field('textarea',t('desc'),'other');bar('area',t('next'),()=>S.p&&(S.p!=='oth'||(S.other||'').trim()),'technicians')}
else if(p==='technicians'){h('h2',t('tech'));const s=h('div','',m,'bar');s.style.cssText='justify-content:flex-start;margin:0 0 16px;flex-wrap:wrap';['near','cheap'].forEach(k=>btn(t(k),()=>keep(()=>sort=k),s,sort===k?'on':''));btn(['Show available only','केवल उपलब्ध दिखाएँ','ಲಭ್ಯರನ್ನು ಮಾತ್ರ ತೋರಿಸಿ'][L],()=>keep(()=>only=!only),s,only?'on':'');
const g=h('div','',m,'grid');[...Te].filter(x=>!only||x[7]<2).sort((a,b)=>sort==='near'?km(a[1])-km(b[1]):a[4]-b[4]).forEach(x=>{const c=h('div','',g,'box'),q=cost(x);if(Te.every(v=>km(x[1])<=km(v[1])))h('span',''+['Nearest','सबसे पास','ಅತಿ ಹತ್ತಿರ'][L],c,'tag');if(Te.every(v=>x[4]<=v[4]))h('span',''+['Lowest price','सबसे कम कीमत','ಕಡಿಮೆ ಬೆಲೆ'][L],c,'tag');h('h2',''+name(x),c);h('b','★ '+x[5]+' ✓ '+t('f1'),c);const av=h('p','● '+AV[x[7]][L],c);av.style.cssText='font-weight:700;color:'+AV[x[7]][3];
h('p',''+x[1]+', '+km(x[1]).toFixed(1)+' '+t('km'),c);h('p',t('exp')+': '+x[2],c);h('p',t('speak')+': '+x[3].map(i=>L3[i]).join(', '),c);
h('p',t('parts')+': '+rs(q.parts),c);h('p',t('lab')+': '+rs(q.lab),c);h('p',t('f3')+': '+rs(150),c);h('h3',t('total')+': '+rs(q.total),c);
const d=h('details','',c);h('summary',t('rev'),d);x[6].forEach(i=>h('p','“'+R[i][L]+'”',d));
const b=btn(t('pick'),()=>keep(()=>S.te=x[0]),c,S.te===x[0]?'on':'main');b.setAttribute('aria-pressed',S.te===x[0]);if(S.te===x[0])c.style.borderColor='var(--g)';b.style.marginTop='12px';b.disabled=x[7]===2});bar('problem',t('next'),()=>S.te!=null,'pickup')}
else if(p==='pickup'){h('h2',t('when'));h('p',''+S.a);field('text',t('addr'),'addr');field('date',t('date'),'date');bar('technicians',t('ok'),()=>(S.addr||'').trim()&&S.date>=minDate(),'done')}
else{const x=Te.find(v=>v[0]===S.te),c=h('div','',m,'box');svg('ok',c);h('h2',t('done'),c);[D[S.d][1][L]+' · '+(S.br==='Other'?P.oth[L]:S.br),S.p==='oth'?S.other:P[S.p][L],name(x),t('total')+': '+rs(cost(x).total),S.addr+', '+S.a,S.date,t('f4')].forEach(v=>h('p',v,c));btn(t('home'),()=>{S={};nav('home')},c,'main')}
const n=h('p',t('demo'));n.style.cssText='margin-top:28px;font-size:13px'}
const sel=document.getElementById('lang');
sel.value=L;
sel.onchange=()=>{L=+sel.value;try{localStorage.setItem('fixit-lang',L)}catch(e){}keep(()=>{})};
addEventListener('hashchange',()=>{draw();scrollTo(0,0);m.classList.remove('in');void m.offsetWidth;m.classList.add('in')});
draw();
