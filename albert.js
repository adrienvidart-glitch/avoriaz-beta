(()=>{
'use strict';
const C=window.AvzCloud,A=window.AvzOrga,$=id=>document.getElementById(id);
if(!C||!A||!$('alOpen'))return;
const d=document.createElement('dialog');
d.id='albert'; d.setAttribute('aria-labelledby','alTitle');
d.innerHTML=`
<div class="alTop"><button id="alClose" aria-label="Fermer">×</button><button id="alInfo" aria-label="Aide et confidentialité" aria-expanded="false">ⓘ</button><h2 id="alTitle">Albert</h2><button id="alDate" aria-label="Changer de journée"></button><select hidden id="alDay" aria-label="Journée"></select></div>
<div class="alBody">
<div hidden id="alHelp">Conciergerie de l’Amara · Essaie « Ma mission », « Briefing », « Chiffres », « Discours » ou « Fais-nous un quiz ». Pour un rendez-vous, précise la date et l’heure puis confirme le brouillon. Pour la mémoire, écris « Aide » ou « Nouvelle conversation ». Les trois derniers échanges peuvent être conservés 20 min. Les réponses IA sont à vérifier, surtout pour les pistes et les remontées.</div>
<div id="alLog" role="log" aria-label="Conversation"></div>
<div aria-live="polite" id="alText"></div>
<div class="controls" id="alVoice" hidden>
<div class="tools" style="align-items:center"><button class="primary" id="alListen">Écouter</button><label><input id="alStyle" type="checkbox" style="width:auto"> Mode apéro</label></div>
<small>Voix IA · L’écoute envoie le texte à OpenAI. 8 générations par adulte et par jour. Réécoute gratuite dans ce lecteur.</small>
<div id="alVoiceInfo" role="status"></div><audio controls playsinline hidden id="alPlayer" style="width:100%"></audio></div>
<div id="alEditions"></div><div id="alExport" hidden><div class="tools"><button id="alShare">Partager l’édition</button><button id="alPrint">Imprimer / PDF</button></div>
<label class="controls">Photos du livre, sur cet appareil uniquement <input type="file" id="alPhotos" multiple accept="image/jpeg,image/png,image/webp"></label></div>
<div id="alImages"></div></div>
<div class="alFoot controls">
<div class="quick"><button id="alLocal">Programme</button><button id="alStory">Ma journée</button><button id="alNews">Gazette</button></div>
<div id="alAI">
<div id="alDraft" hidden>Récit à relire avant confirmation <button id="alCancel">Annuler</button></div>
<div class="compose"><textarea id="alQ" maxlength="400" rows="1" placeholder="Demande à Albert…" aria-label="Message à Albert"></textarea>
<button id="alMic" aria-label="Dicter" hidden>🎙️</button><button class="primary" id="alSend" aria-label="Envoyer">↑</button></div>
<small>Claude peut recevoir ton message et un résumé du séjour. Évite les codes et données personnelles.</small></div></div>
`;
document.body.append(d);
let seq=0,who='',speech,links=[],share='';
let busy=false;
const controls=[...d.querySelectorAll('.controls button,.controls select,.controls textarea')];
function lock(v){
 busy=v;
 controls.forEach(b=>b.disabled=v);
 $('alDate').disabled=v;$('alDay').disabled=v;d.setAttribute('aria-busy',String(v));
}
const show=t=>speak(t);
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
 controller?.abort();controller=null;seq++;lock(false);speech?.abort();speech=null;msg('');share='';
 $('alEditions').replaceChildren();$('alExport').hidden=true;$('alImages').replaceChildren();
 $('alPhotos').value='';links.forEach(x=>URL.revokeObjectURL(x));links=[];
}
function reset(){fresh();$('alQ').value='';if(d.open)d.close()}
function state(){
 const m=C.state().membership,k=m?m.stay_id+'/'+m.link_id+'/'+m.participant_id+'/'+m.is_minor:'';
 if(k!==who){reset();who=k}
 $('alStory').hidden=m?.is_minor!==false;$('alOpen').hidden=!m;$('alAI').hidden=m?.is_minor!==false;
}

const day=()=>$('alDay').value;
const label=j=>new Date(j+'T12:00:00Z').toLocaleDateString('fr-FR',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Paris'});
const V=window.AvzV9, today=()=>A.parisDate(Date.now());
let last='',draft=false,controller,privateTurn=false;
const adult=()=>C.state().membership?.is_minor===false;
const norm=q=>q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const dateAt=n=>new Date(Date.parse(today()+'T12:00Z')+n*86400000).toISOString().slice(0,10);
function choose(j){
 $('alDay').value=j;$('alDate').textContent=label(j)+'  ▾';
 $('alDay').hidden=true;$('alDate').hidden=false;
}
function bubble(t,mine=false){
 if(!t)return;
 const b=document.createElement('div');b.className=mine?'mine':'theirs';b.textContent=t;
 const log=$('alLog');log.append(b);
 while(log.childElementCount>12)log.firstChild.remove();
}
function speak(t){msg(t);requestAnimationFrame(()=>{if(d.open)$('alText').scrollIntoView({block:'nearest'})})}
function begin(q){
 if(!privateTurn)bubble($('alText').textContent);else if($('alLog').lastElementChild?.classList.contains('mine'))$('alLog').lastElementChild.remove();
 privateTurn=false;clear();bubble(q,true);
}
function story(v){
 draft=v;$('alDraft').hidden=!v;$('alQ').maxLength=v?387:400;
 $('alQ').placeholder=v?'Un moment fort, une anecdote…':'Demande à Albert…';
}
function fresh(){
 clear();$('alLog').replaceChildren();last='';privateTurn=false;story(false);
 $('alQ').value='';$('alHelp').hidden=true;$('alInfo').setAttribute('aria-expanded','false');
}
function ready(){return A.installed()&&A.stay()===C.state().membership?.stay_id}
function events(j){return ready()?A.events().filter(e=>A.evDate(e)===j&&A.details(e.id).status!=='annule'):[]}
function line(e){
 const x=A.details(e.id),place=x.place_name||e.location;
 return [e.starts_at?A.toHM(e.starts_at):'Heure à préciser',e.title,
 place&&!norm(e.title).includes(norm(place))&&place,x.family_id&&A.famName(x.family_id),x.status==='propose'&&'À confirmer'].filter(Boolean).join(' · ');
}
function greet(){
 const hour=Number(A.toHM(new Date().toISOString()).slice(0,2));
 const name=ready()&&A.person(C.state().membership?.participant_id)?.first_name;
 const next=events(day()).find(e=>e.starts_at&&Date.parse(e.starts_at)>Date.now());
 speak((hour>=18?'Bonsoir':'Bonjour')+(name?' '+name:'')+' ! '+(next?'Prochain rendez-vous\n'+line(next):'Albert à ton service. Les skis sont rangés, les anecdotes beaucoup moins.')+(!navigator.onLine?'\nHors ligne · dernière copie':''));
}
function local(type,j){
 last=type;
 if(!V.days().includes(j))return speak('Cette date est en dehors du séjour.');
 choose(j);
 if(!ready())return speak('Programme en attente de synchronisation.');
 const rows=events(j).filter(e=>{
 const meal=A.details(e.id).meal||'diner';
 if(type==='diner'||type==='dejeuner')return ['restaurant','repas'].includes(e.kind)&&meal===type;
 if(type==='apero')return e.kind==='apero';
 if(type==='soir')return e.starts_at&&A.toHM(e.starts_at)>='17:00';
 return true;
 }).map(line);
 if(type==='programme'){
 const items=A.rows('shopping_items').filter(i=>i.list==='courses'&&i.status==='a_acheter');
 if(items.length)rows.push('À acheter · '+items.map(i=>i.label).join(', '));
 }
 const text=label(j)+'\n'+(rows.join('\n')||'Aucun rendez-vous correspondant dans le planning.');
 speak(text+(navigator.onLine?'':'\nHors ligne · dernière copie'));
}
function route(q){
 const k=norm(q).replace(/^albert /,'');
 const relative=k.match(/\b(apres demain|demain|hier|aujourd hui|ce soir|ce midi)\b/);
 const j=relative?dateAt(({'apres demain':2,demain:1,hier:-1})[relative[1]]||0):day();
 const key=k.replace(/\b(apres demain|demain|hier|aujourd hui|ce soir|ce midi)\b/,'').trim().replace(/^et /,'');
 if(relative&&(!key||key==='et')&&(last||key!=='et'))return local(last||(k==='ce soir'?'soir':'programme'),j);
 if(/^(programme|planning|agenda|le programme|mon programme|quel est le programme|on fait quoi|qu est ce qu on fait|les rendez vous)$/.test(key))return local(k.includes('ce soir')?'soir':'programme',j);
 if(/^(ou mange on|on mange ou|ou mange t on|ou est ce qu on mange|on dine ou|on mange a quelle heure|c est ou le resto|quel resto|quel restaurant|restaurant|resto|le resto|diner|dejeuner|a quelle heure on mange|a quelle heure est le diner)$/.test(key))return local(/midi|dejeuner/.test(k)?'dejeuner':'diner',j);
 if(/^(a quelle heure est l apero|apero|l apero|apero chez qui|ou est l apero|c est ou l apero|on prend l apero ou)$/.test(key))return local('apero',j);
 last='';
 if(/^(lis moi |ouvre )?(la )?gazette$/.test(k))return news(/^lis/.test(k));
 if(/^(ma journee|raconter ma journee|je veux raconter ma journee)$/.test(k))return startStory();
 const cache=window.AvzTribu?.cache?.();
 if(/^(qui est en tete|classement|qui gagne|le classement)$/.test(k)&&cache?.defis?.scores?.people?.length)
 return speak('Dernier classement synchronisé\n'+[...cache.defis.scores.people].sort((a,b)=>b.total-a.total).slice(0,3).map(p=>p.name+' · '+p.total+' pts').join('\n'));
 if(/^(chiffres|statistiques|stats)$/.test(k)&&cache?.counters?.length)return speak('Derniers chiffres synchronisés\n'+cache.counters.map(c=>c.label+' · '+c.total).join('\n'));
 const action=({briefing:'matin','ma mission':'mission','mission secrete':'mission',discours:'awards',chiffres:'stats',statistiques:'stats',stats:'stats'})[k];
 return ask(typeof action==='string'?action:'question',q);
}
function startStory(){
 if(!adult())return;
 if($('alQ').value.trim())return speak('Envoie ou efface ton message avant de commencer un récit.');
 story(true);$('alQ').focus();
}
$('alStory').onclick=startStory;
$('alCancel').onclick=()=>{story(false);$('alQ').value=''};
$('alInfo').onclick=()=>{const h=$('alHelp');h.hidden=!h.hidden;$('alInfo').setAttribute('aria-expanded',String(!h.hidden));if(!h.hidden)h.scrollIntoView()};
$('alDate').onclick=()=>{$('alDate').hidden=true;$('alDay').hidden=false;$('alDay').focus()};
$('alOpen').onclick=()=>{
 if(!C.state().membership)return;
 fresh();$('alDay').replaceChildren(...V.days().map(j=>new Option(label(j),j)));
 choose(V.cur());d.showModal();greet();
};
$('alDay').onchange=()=>{choose(day());last='';begin('Programme');local('programme',day())};
$('alLocal').onclick=()=>{begin('Programme');local('programme',day())};
$('alClose').onclick=()=>d.close();d.onclose=()=>{if(!d.open)fresh()};
$('alSend').onclick=()=>{
 const q=$('alQ').value.trim();if(busy||!adult()||!q)return;
 if(draft&&q.length>387)return speak('Raccourcis ton récit à 387 caractères.');
 const text=draft?'Ma journée : '+q:q;
 if(!draft&&['nouvelle conversation','oublie tout','efface ma memoire'].includes(norm(q)))fresh();
 $('alQ').value='';story(false);begin(text);
 if(text!==q){last='';ask('question',text)}else route(text);
};
$('alQ').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('alSend').click()}};
async function readStream(response,n,t){
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
 let buffer='',answer='';
 for(;;){
 const {done,value}=await reader.read();if(done)throw Error('interrompu');
 if(seq!==n||!C.valid(t)){await reader.cancel();throw Error('obsolete')}
 buffer+=value;
 const lines=buffer.split('\n');buffer=lines.pop();
 for(const l of lines){
 if(!l.startsWith('data: '))continue;
 const part=JSON.parse(l.slice(6));
 if(part.error)throw Error('interrompu');
 if(part.final)return part.final;
 if(part.delta){answer+=part.delta;msg(answer);if(answer===part.delta)$('alText').scrollIntoView({block:'nearest'})}
 }
 }
}
async function ask(action,q){
 if(!navigator.onLine){$('alQ').value=q;return speak('Hors ligne. Le programme reste disponible.')}
 const t=C.ticket(),n=seq,j=day();
 privateTurn=action==='mission'||/^(ma journee|mon recit|suite |mes souvenirs|retiens |pour la gazette)/.test(norm(q));lock(true);speak('Albert écrit…');
 controller=new AbortController();
 const active=controller;const timeout=setTimeout(()=>active.abort(),35000);
 try{
 const res=await C.client().functions.invoke('albert',{body:{action,jour:j,q:action==='question'?q:undefined,progressif:typeof TextDecoderStream!=='undefined'},signal:controller.signal});
 if(!C.valid(t)||seq!==n)return;
 if(res.error)throw res.error;
 const data=res.data instanceof Response?await readStream(res.data,n,t):res.data;
 if(!C.valid(t)||seq!==n)return;
 if(!data)throw Error();
 const notes=(data.lines||[]).filter(l=>action!=='question'||!data.texte||l.includes('non mémorisée'));
 const text=[data.texte||data.info||'Réponse vide.',...notes].join('\n\n');
 speak(text);
 if(data.texte)vocal(action==='mission'?[data.lines?.[0],data.texte].filter(Boolean).join('. '):data.texte,action);
 else $('alQ').value=q;
 }catch(e){
 if(C.valid(t)&&seq===n){$('alQ').value=q;speak(e?.context?.status===403?'Profil non autorisé.':'Réponse interrompue. Vérifie ta connexion avant de réessayer.')}
 }finally{clearTimeout(timeout);if(n===seq){controller=null;lock(false)}}
}
$('alNews').onclick=()=>{begin('La Gazette');news(false)};
async function news(listen){
 last='';
 clear();const t=C.ticket(),n=seq,m=C.state().membership;
 speak('Ouverture des archives…');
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
 vocal(share,'gazette');if(listen&&adult()&&confirm('Envoyer cette édition à OpenAI pour une lecture vocale ?'))$('alListen').click();show('La Gazette de l’Amara · Lecture du '+label(edition.jour));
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
 const n=seq;speech=new Rec();speech.lang='fr-FR';
 speech.onresult=e=>{if(n===seq)$('alQ').value=e.results[0][0].transcript.slice(0,draft?387:400)};
 speech.onerror=()=>{if(n===seq)msg('Dictée indisponible. Écris ta question.')};
 speech.start()
 }
}
C.on('state',state);state();
})();
