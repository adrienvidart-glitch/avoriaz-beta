(()=>{
'use strict';
const C=window.AvzCloud,A=window.AvzOrga,$=id=>document.getElementById(id);
if(!C||!A||!$('alOpen'))return;
const d=document.createElement('dialog');
d.id='albert'; d.setAttribute('aria-labelledby','alTitle');
d.innerHTML=`
<div class="alTop"><button id="alClose" style="float:right">Fermer</button><h2 id="alTitle">Albert</h2><span>Conciergerie de l’Amara</span></div>
<div class="alBody">
<div class="controls">
<label>Journée <select id="alDay"></select></label>
<div class="tools"><button id="alLocal">Programme</button><button id="alNews">La Gazette</button></div>
<div id="alAI">
<textarea id="alQ" maxlength="400" rows="2" placeholder="Écris ta question ici…" aria-label="Question à Albert"></textarea>
<button id="alExample">Essayer « Bonjour Albert ! »</button><small>En demandant à Albert, tu envoies à Claude ta question ou ta mission selon le mode et un résumé du programme ou des scores. Évite les informations personnelles et les codes.</small>
<div class="tools"><button class="primary" data-mode="question">Demander</button><button id="alMic" hidden>Dicter</button><button data-mode="matin">Briefing</button><button data-mode="mission">Ma mission</button><button data-mode="awards">Discours</button><button data-mode="stats">Chiffres</button></div>
<small>Réponses IA à vérifier. Pour les pistes et les remontées, consulte les informations officielles.</small>
</div></div>
<div class="controls" id="alVoice" hidden>
<div class="tools" style="align-items:center"><button class="primary" id="alListen">Écouter</button><label><input id="alStyle" type="checkbox" style="width:auto"> Mode apéro</label></div>
<small>Voix IA · L’écoute envoie le texte à OpenAI. 8 générations par adulte et par jour. Réécoute gratuite dans ce lecteur.</small>
<div id="alVoiceInfo" role="status"></div><audio controls playsinline hidden id="alPlayer" style="width:100%"></audio></div>
<div aria-live="polite" id="alText"></div><div id="alEditions"></div>
<div id="alExport" hidden><div class="tools"><button id="alShare">Partager l’édition</button><button id="alPrint">Imprimer / PDF</button></div>
<label class="controls">Photos du livre, sur cet appareil uniquement <input type="file" id="alPhotos" multiple accept="image/jpeg,image/png,image/webp"></label></div>
<div id="alImages"></div></div>`;
document.body.append(d);
let seq=0,who='',speech,links=[],share='';
let busy=false,remember=null;
const controls=[...d.querySelectorAll('.controls button,.controls select,.controls textarea')];
function lock(v){
 busy=v;
 controls.forEach(b=>b.disabled=v);
 d.setAttribute('aria-busy',String(v));
}
function show(t){
 msg(t);
 if(d.open)requestAnimationFrame(()=>{if(d.open)d.scrollTop=Math.max(0,($('alVoice').hidden?$('alText'):$('alVoice')).offsetTop-d.querySelector('.alTop').offsetHeight-12)});
}
const msg=t=>$('alText').textContent=t;
let soundURL='',voiceSeq=0;
function silence(){
 voiceSeq++;
 const a=$('alPlayer');
 a.pause();a.removeAttribute('src');a.load();a.hidden=true;
 if(soundURL)URL.revokeObjectURL(soundURL);
 soundURL='';
 $('alVoice').hidden=true;$('alVoiceInfo').textContent='';
}
function vocal(text,kind){
 silence();
 if(!text||C.state().membership?.is_minor!==false)return;
 const btn=$('alListen'),a=$('alPlayer'),info=$('alVoiceInfo'),mode=$('alStyle');
 $('alVoice').hidden=false;btn.disabled=false;mode.disabled=false;
 mode.checked=kind==='awards';
 btn.textContent=kind==='gazette'?'🔊 Écouter la Gazette':kind==='mission'?'🔊 Écouter en privé':'🔊 Écouter Albert';
 const initial=btn.textContent;
 mode.onchange=()=>{silence();$('alVoice').hidden=false;btn.textContent=initial};
 btn.onclick=async()=>{
 if(btn.disabled)return;
 if(kind==='mission'&&!confirm('Cette lecture révélera ta mission à voix haute. Utilises-tu des écouteurs ou es-tu seul ?'))return;
 $('hymnAud')?.pause();
 if(soundURL){a.currentTime=0;try{await a.play()}catch{info.textContent='Touche ▶ dans le lecteur.'}return}
 const t=C.ticket(),n=++voiceSeq;
 const valid=()=>n===voiceSeq&&C.valid(t)&&d.open;
 btn.disabled=mode.disabled=true;info.textContent='Albert prépare la lecture…';
 let timer;
 try{
 const {data,error}=await Promise.race([
 C.client().functions.invoke('albert-voix',{body:{text:text.slice(0,1800),apero:mode.checked}}),
 new Promise((_,no)=>{timer=setTimeout(()=>no(Error()),70000)})]);
 if(!valid())return;
 if(error)throw error;
 if(!(data instanceof Blob)){info.textContent=data?.info||'Son indisponible.';return}
 soundURL=URL.createObjectURL(data.slice(0,data.size,'audio/mpeg'));a.src=soundURL;a.hidden=false;
 btn.textContent='↻ Réécouter';info.textContent='';a.load();
 try{await a.play()}catch{if(valid())info.textContent='Touche ▶ dans le lecteur pour démarrer.'}
 }catch{if(valid())info.textContent='Lecture indisponible. Le texte reste accessible.'}
 finally{clearTimeout(timer);if(valid())btn.disabled=mode.disabled=false}
 };
}

function clear(){
 silence();
 seq++;lock(false);speech?.abort();speech=null;msg('');share='';
 $('alEditions').replaceChildren();$('alExport').hidden=true;$('alImages').replaceChildren();
 $('alPhotos').value='';links.forEach(x=>URL.revokeObjectURL(x));links=[];
}
function reset(){remember=null;clear();$('alQ').value='';if(d.open)d.close()}
function state(){
 const m=C.state().membership,k=m?m.stay_id+'/'+m.link_id:'';
 if(k!==who){reset();who=k}
 $('alOpen').hidden=!m;$('alAI').hidden=m?.is_minor!==false;
}
C.on('state',state);state();
const day=()=>$('alDay').value;
const label=j=>new Date(j+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Paris'});
function programme(){
 clear();
 const m=C.state().membership;
 if(!m||A.stay()!==m.stay_id||!A.installed())return msg('Programme en attente de synchronisation.');
 const rows=A.events().filter(e=>A.evDate(e)===day()&&A.details(e.id).status!=='annule').map(e=>{
 const x=A.details(e.id);
 return [e.starts_at?A.toHM(e.starts_at):'Heure à préciser',e.title,x.place_name||e.location,x.family_id&&A.famName(x.family_id),x.status==='propose'&&'À confirmer'].filter(Boolean).join(' · ');
 });
 const items=A.rows('shopping_items').filter(i=>i.list==='courses'&&i.status==='a_acheter');
 msg(['Programme · '+label(day()),...rows.length?rows:['Pas de rendez-vous enregistré.'],items.length?'À acheter · '+items.map(i=>i.label).join(', '):'',navigator.onLine?'':'Hors connexion · dernière copie'].filter(Boolean).join('\n\n'));
}
$('alOpen').onclick=()=>{
 $('alDay').replaceChildren(...window.AvzV9.days().map(j=>new Option(label(j),j)));
 $('alDay').value=window.AvzV9.cur();d.showModal();programme();d.scrollTop=0;
 if(remember&&remember.j===day()&&remember.until>Date.now()){vocal(remember.spoken,remember.action);show(remember.text)}
};
$('alDay').onchange=$('alLocal').onclick=programme;
$('alClose').onclick=()=>d.close();d.onclose=()=>{if(d.open)return;clear();$('alQ').value=''};
$('alExample').onclick=()=>{$('alQ').value='Bonjour Albert ! Présente-toi à la tribu en deux phrases avec humour.';ask('question')};
async function ask(action){
 if(busy)return;
 clear();const t=C.ticket(),n=seq,j=day(),q=$('alQ').value.trim();
 if(action==='question'&&!q){$('alQ').focus();return msg('Écris ta question ou touche « Essayer ».')}
 if(!navigator.onLine)return msg('Hors connexion. Le bouton Programme reste disponible.');
 const weather=action==='matin'&&j===window.AvzV9.cur()?['stT','fCiel','wxState'].map(i=>$(i)?.textContent).filter(Boolean).join(' · '):'';
 $('alQ').blur();lock(true);remember=null;
 show('Albert prépare sa réponse…');
 let timeout;
 try{
 const {data,error}=await Promise.race([
 C.client().functions.invoke('albert',{body:{action,jour:j,q:action==='question'?q:undefined}}),
 new Promise((_,reject)=>{timeout=setTimeout(()=>reject(Error('delai')),42000)})
 ]);
 if(!C.valid(t)||n!==seq)return;
 if(error||!data)throw error||Error('vide');
 const text=[data.texte?'Albert · '+label(j):'Information',data.texte||data.info||'Réponse vide. Réessaie dans un instant.',weather,...(data.lines||[])].filter(Boolean).join('\n\n');
 const spoken=data.texte?[weather,action==='mission'?data.lines?.[0]:'',data.texte].filter(Boolean).join('. '):'';
 vocal(spoken,action);
 if(action!=='mission'&&data.texte)remember={j,text,spoken,action,until:Date.now()+180000};
 show(text);
 }catch(e){
 if(C.valid(t)&&seq===n)show(e?.context?.status===403?'Profil non autorisé. Vérifie le séjour partagé.':e?.message==='delai'?'Délai dépassé. Vérifie la connexion et réessaie.':'Impossible de joindre Albert. Le programme reste disponible.');
 }finally{clearTimeout(timeout);if(n===seq)lock(false)}
}
d.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>ask(b.dataset.mode));
$('alNews').onclick=async()=>{
 clear();const t=C.ticket(),n=seq,m=C.state().membership;
 msg('Ouverture des archives…');
 try{
 const {data,error}=await C.client().from('albert_editions').select('jour,texte').eq('stay_id',m.stay_id).order('jour');
 if(n!==seq||!C.valid(t))return;
 if(error)throw error;
 if(!data.length)return msg('Pas encore de Gazette. Parution prévue à 21 h 30 pendant le séjour.');
 msg('La Gazette de l’Amara · '+data.length+' édition(s)');
 for(const row of data){
 const a=document.createElement('article'),h=document.createElement('h3');
 h.textContent=label(row.jour);a.append(h,document.createTextNode(row.texte));$('alEditions').append(a);
 }
 const edition=data.find(r=>r.jour===day())||data[data.length-1];
 share='La Gazette de l’Amara · '+label(edition.jour)+'\n\n'+edition.texte;
 vocal(share,'gazette');show('La Gazette de l’Amara · Lecture du '+label(edition.jour));
 $('alShare').textContent='Partager · '+label(edition.jour);$('alExport').hidden=false;
 }catch{if(C.valid(t)&&n===seq)msg('Archives indisponibles. Vérifie la connexion et l’installation de la Gazette.')}
};
$('alShare').onclick=async()=>{try{if(navigator.share)await navigator.share({text:share});else{await navigator.clipboard.writeText(share);msg('Édition copiée.')}}catch(e){if(e.name!=='AbortError')msg('Partage indisponible sur cet appareil.')}};
$('alPhotos').onchange=e=>{
 links.forEach(x=>URL.revokeObjectURL(x));links=[];$('alImages').replaceChildren();
 for(const f of [...e.target.files].slice(0,12)){
 if(!/^image\/(jpeg|png|webp)$/.test(f.type))continue;
 const img=new Image();img.src=URL.createObjectURL(f);links.push(img.src);$('alImages').append(img);
 }
};
$('alPrint').onclick=()=>{d.close();d.show();document.body.classList.add('alBook');window.print()};
window.addEventListener('afterprint',()=>{if(document.body.classList.contains('alBook')){document.body.classList.remove('alBook');d.close();d.showModal()}});
window.addEventListener('pagehide',reset);
const Rec=window.SpeechRecognition||window.webkitSpeechRecognition;
if(Rec){
 $('alMic').hidden=false;
 $('alMic').onclick=()=>{
 if(!confirm('Le navigateur peut transmettre ta voix à son service de dictée. Continuer ?'))return;
 clear();const n=seq;speech=new Rec();speech.lang='fr-FR';
 speech.onresult=e=>{if(n===seq)$('alQ').value=e.results[0][0].transcript.slice(0,400)};
 speech.onerror=()=>{if(n===seq)msg('Dictée indisponible. Écris ta question.')};
 speech.start()
 }
}
})();
