(() => {
'use strict';
const C=window.AvzCloud,S=window.AvzShared,V=window.AvzV9;
if(!C||!S||!V)return;
const $=id=>document.getElementById(id);
const home=document.createElement('div'),dialog=document.createElement('dialog');
home.id='live11'; home.hidden=true;
home.innerHTML=`<div class="summit"><div><small>La tribu en direct</small><h2 id="liveTitle"></h2><small id="liveHint"></small></div>
<button id="wallOpen">Voir le mur</button></div><div class="rendez" aria-label="Les rendez-vous d’Albert">
<button id="wake"><small>8 h</small>Le réveil d’Albert</button>
<button id="return11"><small>16 h 30</small>Retour des héros</button>
<button id="evening"><small>19 h</small>La Gazette de l’apéro</button></div>`;
$('hymn').before(home);
dialog.id='mur11';dialog.setAttribute('aria-labelledby','wallTitle');
dialog.innerHTML=`<header><button id="leave11">Fermer</button><small class="kicker">Avoriaz · L’Amara</small><h2 id="wallTitle">Mur de la tribu</h2></header>
<section class="recap" hidden id="recap11"></section>
<form id="post11"><label for="story11"><b>Ton moment fort du jour ?</b></label>
<textarea id="story11" maxlength="500" rows="2" placeholder="Sur la piste, dans le train ou à table…"></textarea>
<label>Photo ou vidéo · 25 Mo max pour une vidéo<input type="file" id="photo11" accept="image/*,video/mp4,video/quicktime,video/webm,.mov,.mp4,.webm"></label>
<small>Visible par toute la tribu. La photo reste aussi dans Souvenirs. Demande l’accord des personnes filmées ou photographiées. Vidéos MP4, MOV ou WebM.</small>
<div class="row"><small id="date11"></small><button class="publish">Publier</button></div></form>
<div class="row"><b id="total11"></b><button id="reload11">Actualiser</button></div>
<details id="activity111" hidden></details><div id="feed11"></div><div role="status" id="info11"></div>`;
document.body.append(dialog);
const zone='Europe/Paris',fmt=new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}),
clock=new Intl.DateTimeFormat('fr-FR',{timeZone:zone,hour:'2-digit',minute:'2-digit'}),
date=x=>fmt.format(new Date(x)),time=x=>clock.format(new Date(x)),
dayLabel=x=>new Date(x).toLocaleDateString('fr-FR',{day:'numeric',month:'long',timeZone:zone});
const esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
let m,key='',rows=[],ready=false,fault=false,seen='',busy=false,seq=0,evening=false,postDay,shown='',pendingPhoto;
const posts=()=>rows.filter(r=>r.kind==='post');
const bucket=()=>C.client().storage.from('avoriaz-videos');
const personName=r=>S.person(r.author_id)?.display_name||S.person(r.author_id)?.first_name||'Membre de la tribu';
const author=r=>'<span data-member="'+r.id+'">'+esc(personName(r))+'</span>';
const notice=document.createElement('button');
notice.type='button';notice.id='news111';notice.hidden=true;notice.setAttribute('aria-live','polite');
document.body.append(notice);
const actionLabel=r=>({post:r.video_path?'a publié une vidéo':r.photo_id?'a publié une photo':'a publié un message',reply:'a commenté',heart:'a réagi ❤️',laugh:'a réagi 😂',cup:'a réagi 🏆'})[r.kind];
const describe=r=>personName(r)+' '+actionLabel(r);
const unread=()=>rows.filter(r=>m&&r.created_at>seen&&r.author_id!==m.participant_id);
function alertWall(){
 const events=unread();
 notice.hidden=!events.length||dialog.open||!m;
 if(events.length){
 const label='🔔 '+describe(events[0])+(events.length>1?' · +'+(events.length-1):'');
 if(notice.textContent!==label)notice.textContent=label;
 }
}
function jump(id){
 const target=$('wall-'+id);
 if(!target)return;
 target.scrollIntoView({block:'center'});
 target.classList.add('flash111');setTimeout(()=>target.classList.remove('flash111'),2400);
}
notice.onclick=()=>{
 const r=unread()[0];if(!r||!m)return;
 openWall();jump(r.parent_id||r.id);
};
dialog.addEventListener('close',()=>{
 dialog.querySelectorAll('video').forEach(v=>v.pause());
 alertWall();
});
function activity(){
 const box=$('activity111');
 const recent=rows.slice(0,8);
 box.hidden=!recent.length;
 box.innerHTML='<summary>Dernières activités · Qui a fait quoi ?</summary>'+recent.map(r=>'<button data-jump="'+(r.parent_id||r.id)+'">'+time(r.created_at)+' · '+esc(describe(r))+'</button>').join('');
}
$('activity111').onclick=e=>{if(e.target.dataset.jump)jump(e.target.dataset.jump)};
const types={'video/mp4':'mp4','video/quicktime':'mov','video/webm':'webm'};
async function playVideo(b){
 const t=C.ticket(),p=rows.find(x=>x.id===b.dataset.play);
 if(!p?.video_path)return;
 b.disabled=true;b.textContent='Ouverture…';
 try{
 const {data,error}=await bucket().createSignedUrl(p.video_path,900);
 if(error)throw error;
 if(!C.valid(t)||!b.isConnected||!dialog.open)return;
 const player=document.createElement('video');
 player.controls=true;player.playsInline=true;player.preload='metadata';
 player.onerror=()=>{player.replaceWith(b);b.textContent='Lecture impossible · Réessayer'};
 player.src=data.signedUrl;b.replaceWith(player);
 player.play().catch(()=>{});
 }catch{b.textContent='Vidéo indisponible · Réessayer'}
 finally{b.disabled=false;if(b.textContent==='Ouverture…')b.textContent='▶ Lire la vidéo'}
}

const message=s=>$('info11').textContent=s;
const reactions={heart:'❤️',laugh:'😂',cup:'🏆'};
function mark(){
 if(!rows.length)return;
 seen=rows[0].created_at;
 try{localStorage.setItem(key,seen)}catch{}
}
function update(){
 alertWall();
 if(!m)return;
 const now=Date.now(),today=date(now),hm=time(now);
 const count=rows.filter(r=>r.created_at>seen&&r.author_id!==m.participant_id).length;
 const n=posts().filter(p=>date(p.created_at)===today).length;
 $('liveTitle').textContent='Salut '+m.display_name+' !';
 $('liveHint').textContent=!navigator.onLine?'Hors connexion · dernière lecture':fault?'Mur à actualiser':!ready?'Le mur se prépare…':n?n+' moment'+(n>1?'s':'')+' partagé'+(n>1?'s':'')+' aujourd’hui':'Qui lance la journée ?';
 $('wallOpen').textContent=count?('Mur · '+count+(count>1?' nouveautés':' nouveauté')):'Voir le mur';
 const active=hm<'16:30'?'wake':hm<'19:00'?'return11':'evening';
 for(const id of ['wake','return11','evening'])$(id).setAttribute('aria-current',String(active===id));
}
function sync(){
 const next=C.state().membership,k=next?'mur11:'+next.stay_id+':'+next.link_id:'';
 m=next;
 if(k===key)return;
 seq++; key=k;rows=[];seen='';ready=fault=busy=false;shown='';pendingPhoto=null;
 dialog.close();$('post11').reset();$('feed11').replaceChildren();$('recap11').replaceChildren();message('');
 home.hidden=!m;$('activity111').replaceChildren();alertWall();if(!m)return;
 try{seen=localStorage.getItem(key)||''}catch{}
 update();load();
}
async function load(force=false){
 if(!m)return;
 if(!navigator.onLine){update();message('Hors connexion. Réessaie quand le réseau revient.');return}
 const q=++seq;
 try{
 const {data,error}=await C.client().from('tribu_wall').select('id,author_id,created_at,kind,body,parent_id,photo_id,video_path').eq('stay_id',m.stay_id).order('created_at',{ascending:false}).limit(1000);
 if(q!==seq)return;
 if(error)throw error;
 rows=data;ready=true;fault=false;
 if(dialog.open){
 if(!force&&($('feed11').contains(document.activeElement)||$('feed11').querySelector('video')||[...$('feed11').querySelectorAll('input')].some(i=>i.value))){if(shown!==signature())message('Du nouveau sur le mur. Termine ta réponse puis actualise.')}
 else {render(force);mark()}
 }
 }catch{if(q===seq){fault=true;message('Mur indisponible. Réessaie avec Actualiser.')}}finally{if(q===seq)update()}
}
function recap(){
 const el=$('recap11');el.hidden=!evening;
 if(!evening)return;
 const list=posts().filter(r=>date(r.created_at)===postDay);
 const people=new Set(list.map(r=>r.author_id)).size;
 el.innerHTML='<h3>La Gazette de l’apéro</h3><small>'+dayLabel(postDay)+' · En direct du mur</small>'+
 (list.length?'<p>'+people+' correspondant'+(people>1?'s':'')+' sur le terrain. Voici les dernières dépêches avant de passer à table.</p>'+
 list.slice(0,4).reverse().map(r=>'<p><b>'+author(r)+'</b> · '+esc(r.body||'Une photo à découvrir sur le mur')+'</p>').join(''):
 '<p>La rédaction attend vos exploits. Les chutes sans témoin comptent aussi.</p>')+
 '<small>Édition complète prévue à 21 h 30 pendant le séjour.</small><button id="archives11">Gazette et audio disponibles</button>';
 $('archives11').onclick=()=>albert(true);
}
function signature(){return rows.map(r=>r.id).join(',')}
function render(force){
 activity();
 recap();
 if(!force&&shown===signature())return;
 shown=signature();
 const all=posts();
 $('total11').textContent=all.length+' publication'+(all.length===1?'':'s');
 const del=r=>m.is_admin||m.participant_id===r.author_id?'<button data-remove="'+r.id+'">Retirer</button>':'';
 $('feed11').innerHTML=all.map(p=>{
 const children=rows.filter(x=>x.parent_id===p.id);
 return '<article id="wall-'+p.id+'"><div class="row"><b>'+author(p)+'</b><small>'+dayLabel(p.created_at)+' · '+time(p.created_at)+'</small>'+del(p)+'</div>'+
 (p.video_path?'<button class="watch111" data-play="'+p.id+'">▶ Lire la vidéo</button>':'')+(p.body?'<p>'+esc(p.body)+'</p>':'')+(p.photo_id?'<div data-picture="'+p.photo_id+'">Chargement de la photo…</div>':'')+
 '<div class="row">'+Object.entries(reactions).map(([k,v])=>{
 const matches=children.filter(x=>x.kind===k);
 return '<button data-react="'+k+'" data-post="'+p.id+'" aria-pressed="'+matches.some(x=>x.author_id===m.participant_id)+'">'+v+' '+matches.length+'</button>'
 }).join('')+'</div>'+Object.entries(reactions).map(([k,v])=>{
 const names=children.filter(x=>x.kind===k).map(author);
 return names.length?'<small class="who111">'+v+' '+names.join(', ')+'</small>':'';
 }).join('')+children.filter(x=>x.kind==='reply').reverse().map(x=>'<p class="reply"><b>'+author(x)+'</b> · '+time(x.created_at)+' · '+esc(x.body)+' '+del(x)+'</p>').join('')+
 '<form data-reply="'+p.id+'"><input required maxlength="240" aria-label="Répondre à '+esc(personName(p))+'" placeholder="Un commentaire ?"><button>Répondre</button></form></article>';
 }).join('')||(ready?'À toi d’ouvrir le bal !':'');
 pictures();
}
async function pictures(){
 if(!dialog.open||!S.active())return;
 const t=C.ticket();
 for(const node of dialog.querySelectorAll('[data-picture]')){
 if(!C.valid(t)||!dialog.open||!node.isConnected)return;
 const ph=S.data().photos.find(p=>p.id===node.dataset.picture);
 if(!ph){node.textContent='Photo en attente de synchronisation.';continue}
 if(node.querySelector('img'))continue;
 try{
 const img=new Image();img.loading='lazy';img.alt='Photo de la tribu';
 img.src=await S.photoUrl(ph);
 if(C.valid(t)&&node.isConnected)node.replaceChildren(img);
 }catch{node.textContent='Photo indisponible. Actualise le mur.'}
 }
}
function openWall(mode){
 if(dialog.open)return;
 if(!m)return;
 evening=mode==='apero';postDay=date(Date.now());
 if(!V.days().includes(postDay))postDay=V.cur();
 $('date11').textContent=dayLabel(postDay);
 message('');render(true);dialog.showModal();dialog.scrollTop=0;mark();update();load();
 if(mode==='story')$('story11').focus();
}
function albert(news){
 if(!m)return;
 dialog.close();$('alOpen').click();
 const today=date(Date.now());
 if(V.days().includes(today)){$('alDay').value=today;$('alDay').onchange()}
 if(news)$('alNews').click();
 else if(m.is_minor===false){
 const btn=document.querySelector('#albert [data-mode="matin"]');btn?.focus();
 }
}
$('wake').onclick=()=>albert(false);
$('return11').onclick=()=>openWall('story');
$('evening').onclick=()=>openWall('apero');
$('wallOpen').onclick=()=>openWall();
$('leave11').onclick=()=>dialog.close();
$('reload11').onclick=()=>{message('');load(true);S.load().catch(()=>{})};
async function change(action){
 if(busy||!m)return;
 if(!navigator.onLine){message('Hors connexion. Ton texte reste ici, réessaie plus tard.');return}
 const t=C.ticket(),table=()=>C.client().from('tribu_wall');
 busy=true;seq++;message('Envoi…');
 const controls=[...dialog.querySelectorAll('button:not(#leave11),textarea,input')];
 controls.forEach(b=>b.disabled=true);
 const check=async request=>{
 const {error,data}=await request.select('id').single();
 if(error||!data||!C.valid(t))throw Error();
 };
 const add=x=>check(table().insert({...x,author_id:m.participant_id,stay_id:m.stay_id}));
 const remove=id=>check(table().delete().eq('id',id));
 try{
 await action(add,remove,t);
 if(!C.valid(t))return;
 message('');await load(true);
 }catch{if(C.valid(t))message(pendingPhoto?'Photo dans Souvenirs. Publication non confirmée, actualise avant de réessayer.':'Envoi non confirmé. Actualise avant de réessayer.')}
 finally{controls.forEach(b=>b.disabled=false);if(C.valid(t))busy=false}
}
$('photo11').onchange=()=>{pendingPhoto=null};
$('post11').onsubmit=e=>{
 e.preventDefault();
 const body=$('story11').value.trim(),file=$('photo11').files[0];
 if(!body&&!file)return message('Écris un mot ou choisis une photo ou vidéo.');
 const mime=file&&(file.type||({'mov':'video/quicktime','mp4':'video/mp4','webm':'video/webm'})[file.name.split('.').pop().toLowerCase()]);
 if(file&&!mime?.startsWith('image/')&&!types[mime])return message('Choisis une image ou une vidéo MP4, MOV ou WebM.');
 if(types[mime]&&file.size>26214400)return message('Vidéo trop lourde. Raccourcis-la à 25 Mo maximum.');
 change(async(add,remove,t)=>{
 if(file&&types[mime]){
 const path=m.stay_id+'/'+m.participant_id+'/'+crypto.randomUUID()+'.'+types[mime];
 message('Envoi de la vidéo… Garde cette fenêtre ouverte.');
 const {error}=await bucket().upload(path,file,{contentType:mime,upsert:false,cacheControl:'60'});
 if(error||!C.valid(t))throw Error();
 try{await add({kind:'post',body:body||'🎬 Vidéo de la tribu',video_path:path})}
 catch(err){
 if(C.valid(t)){
 const check=await C.client().from('tribu_wall').select('id').eq('video_path',path);
 if(!check.error&&!check.data.length&&C.valid(t))await bucket().remove([path]);
 }
 throw err;
 }
 pendingPhoto=null;$('post11').reset();return;
 }
 if(file&&!pendingPhoto){
 if(!S.active())throw Error();
 const ph=await S.uploadPhoto(file,postDay,null);
 if(!C.valid(t))return;
 pendingPhoto=ph.id;
 }
 await add({kind:'post',body,photo_id:pendingPhoto});
 pendingPhoto=null;$('post11').reset();
 });
};
$('feed11').onsubmit=e=>{
 e.preventDefault();const f=e.target,body=f.querySelector('input').value.trim();
 if(body)change(add=>add({kind:'reply',body,parent_id:f.dataset.reply}));
};
$('feed11').onclick=e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.play)return playVideo(b);
 const {react,post,remove}=b.dataset;
 if(remove&&confirm('Retirer du mur ? Les réponses associées seront supprimées. Les photos restent dans Souvenirs.'))change(async(a,del,t)=>{
 const path=rows.find(x=>x.id===remove)?.video_path;
 await del(remove);
 if(path&&C.valid(t)){
 const {error}=await bucket().remove([path]);
 if(error)alert('Publication retirée. Le fichier vidéo reste à nettoyer dans le stockage privé.');
 }
 });
 if(react){
 const found=rows.find(x=>x.kind===react&&x.parent_id===post&&x.author_id===m.participant_id);
 change((add,del)=>found?del(found.id):add({kind:react,parent_id:post}));
 }
};
C.on('state',sync);S.on('data',()=>{
 update();
 if(dialog.open){
 for(const el of dialog.querySelectorAll('[data-member]')){
 const r=rows.find(x=>x.id===el.dataset.member);
 if(r)el.textContent=personName(r);
 }
 activity();pictures();
 }
 });sync();
function refresh(){if(m&&!document.hidden&&!busy){update();load()}}
addEventListener('online',refresh);addEventListener('offline',update);
document.addEventListener('visibilitychange',refresh);
setInterval(refresh,15000);
})();
