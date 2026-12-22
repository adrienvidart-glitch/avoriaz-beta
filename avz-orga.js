/* Avoriaz v10.1 · Plannings et organisation pratique · interface
 * Lit et écrit uniquement par AvzOrga (avz-orga-data.js). Rendu à la demande de la vue visible.
 * Toute action prend un ticket de profil ; une réponse arrivée après un changement de profil
 * n'affiche rien (pas même un message).
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const A = () => window.AvzOrga, V9 = () => window.AvzV9, Nav = () => window.AvzNav, Cloud = () => window.AvzCloud;
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  };
  const VIEWS = ['agenda', 'ski', 'retour', 'ou', 'jeunes', 'aperos', 'restos', 'repas', 'courses', 'comptes', 'admin'];
  const U = { filter: LS.get('avz10-ag-filtre', 'tous'), mode: LS.get('avz10-ag-mode', 'jour'), meal: 'diner', list: 'courses', cmode: 'personne', jtab: 'jour' };
  const KIND = { esf: ['🎿', 'Cours ESF'], repas: ['🍽️', 'Repas'], activite: ['⭐', 'Activité'], rdv: ['📍', 'Rendez-vous'], transport: ['🚐', 'Transport'], autre: ['•', 'Autre'],
    apero: ['🥂', 'Apéro'], restaurant: ['🍴', 'Restaurant'], activite_jeunes: ['🎳', 'Petits adultes'], groupe_ski: ['⛷️', 'Groupe de ski'], reveillon: ['🎆', 'Réveillon'] };
  const AUD = { tous: 'Tous', adultes: 'Adultes', petits_adultes: 'Petits adultes' };
  const RS = { oui: 'Je viens', non: 'Sans moi', a_confirmer: 'À confirmer' };
  const OU = [['pistes', 'Sur les pistes'], ['appartement', 'À l’appart'], ['restaurant', 'Au resto'], ['pause', 'En pause'], ['activite', 'En activité'], ['rentre', 'Rentré'], ['autre', 'Autre']];
  const JEUNES_CAT = ['Cours ESF', 'Ski', 'Aquariaz', 'Bowling', 'Patinoire', 'Cinéma', 'Shopping', 'Repas', 'Soirée entre petits adultes', 'Activité'];

  // ------------------------------------------------------------ outils d'affichage
  function toast(txt) { const t = $('ctoast'); if (!t) return; t.textContent = txt; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 3400); }
  const fail = e => { if (!A().isObsolete(e)) toast((e && e.message) || 'Une erreur inattendue est survenue.'); };
  const done = r => { if (r && r.queued) toast('Enregistré sur ce téléphone : envoi dès le retour du réseau.'); return r; };
  const cur = () => (V9() ? V9().cur() : null);
  const dayLabel = d => { try { return V9().dayLabel(d); } catch (e) { return d; } };
  const stayDays = () => (V9() ? V9().days() : []);
  const hm = iso => A().parisHM(iso);
  const me = () => A().me();
  const pn = id => esc(A().pname(id));
  const card = (inner, cls) => `<div class="oc${cls ? ' ' + cls : ''}">${inner}</div>`;
  const wa = (text, label) => `<a class="wa" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${esc(label || 'Relancer sur WhatsApp')}</a>`;
  const btn = (oa, label, data, cls) => `<button type="button" class="${cls || ''}" data-oa="${oa}"${Object.entries(data || {}).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('')}>${label}</button>`;
  const opt = (list, v) => list.map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(v == null ? '' : v) ? ' selected' : ''}>${esc(l)}</option>`).join('');
  const majors = () => A().people().filter(p => p.kind !== 'enfant');
  const peopleOpts = (list, v, none) => (none ? `<option value="">${esc(none)}</option>` : '') + opt(list.map(p => [p.id, p.display_name]), v);
  const dayOpts = v => opt(stayDays().map(d => [d, dayLabel(d)]), v);
  const euros = c => (c == null || c === '' ? '' : (c / 100).toFixed(2).replace('.', ','));
  const ago = iso => { const m = Math.round((Date.now() - Date.parse(iso)) / 60000); return m < 1 ? 'à l’instant' : m < 60 ? 'il y a ' + m + ' min' : m < 1440 ? 'il y a ' + Math.floor(m / 60) + ' h' : 'il y a ' + Math.floor(m / 1440) + ' j'; };
  function download(name, text, type) {
    const b = new Blob([text], { type: type || 'text/plain' }), a = document.createElement('a');
    a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function armed(b, label) { if (b.dataset.armed) return true; b.dataset.armed = '1'; const o = b.textContent; b.textContent = label || 'Confirmer ?'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = o; } }, 3000); return false; }

  // ------------------------------------------------------------ feuille (formulaires)
  function sheet(title, html) {
    let s = $('orSheet'); if (!s) { s = document.createElement('div'); s.id = 'orSheet'; document.body.appendChild(s); }
    s.innerHTML = `<div class="orsh" role="dialog" aria-modal="true" aria-label="${esc(title)}"><button type="button" class="orsh-x" data-oa="close">Fermer</button><h3>${esc(title)}</h3>${html}</div>`;
    s.hidden = false; document.body.classList.add('ornoscroll');
    const f = s.querySelector('input,select,textarea'); if (f && !('ontouchstart' in window)) f.focus();
  }
  function closeSheet() { const s = $('orSheet'); if (s) { s.hidden = true; s.innerHTML = ''; } document.body.classList.remove('ornoscroll'); }
  const F = {
    text: (k, l, v, o) => `<label class="f">${l}<input type="text" name="${k}" value="${esc(v)}" maxlength="${(o && o.max) || 120}"${o && o.ph ? ` placeholder="${esc(o.ph)}"` : ''}${o && o.req ? ' required' : ''}${o && o.mode ? ` inputmode="${o.mode}"` : ''}></label>`,
    area: (k, l, v, o) => `<label class="f">${l}<textarea name="${k}" maxlength="${(o && o.max) || 1000}" rows="2"${o && o.ph ? ` placeholder="${esc(o.ph)}"` : ''}>${esc(v)}</textarea></label>`,
    time: (k, l, v) => `<label class="f">${l}<input type="time" name="${k}" value="${esc(v)}"></label>`,
    num: (k, l, v, o) => `<label class="f">${l}<input type="number" name="${k}" value="${esc(v)}" min="${(o && o.min) || 0}" max="${(o && o.max) || 999}" inputmode="numeric"></label>`,
    money: (k, l, v) => `<label class="f">${l}<input type="text" name="${k}" value="${esc(v)}" inputmode="decimal" placeholder="0,00"></label>`,
    sel: (k, l, v, list) => `<label class="f">${l}<select name="${k}">${opt(list, v)}</select></label>`,
    raw: (k, l, html) => `<label class="f">${l}<select name="${k}">${html}</select></label>`,
    check: (k, l, v) => `<label class="ck"><input type="checkbox" name="${k}"${v ? ' checked' : ''}> ${l}</label>`
  };
  function vals(form) {
    const o = {};
    form.querySelectorAll('input,select,textarea').forEach(el => {
      if (!el.name) return;
      if (el.type === 'checkbox' && el.dataset.multi) { (o[el.name] = o[el.name] || []); if (el.checked) o[el.name].push(el.value); }
      else if (el.type === 'checkbox') o[el.name] = el.checked;
      else o[el.name] = el.value.trim();
    });
    return o;
  }
  const nz = v => (v === '' || v == null ? null : v);
  const int = v => (v === '' || v == null || isNaN(+v) ? null : Math.round(+v));

  // ------------------------------------------------------------ portes d'entrée
  function gate(root) {
    const st = Cloud() ? Cloud().state() : {};
    if (!st.configured || !st.membership) {
      root.innerHTML = card(`<p><b>Disponible avec le séjour partagé.</b></p><p class="fine">Reliez ce téléphone à votre profil avec votre code d’invitation personnel, dans La Tribu, rubrique Groupe.</p><div class="acts">${btn('goGroupe', 'Ouvrir Groupe')}</div>`);
      return false;
    }
    const inst = A().installed();
    if (inst === false) { root.innerHTML = card(`<p><b>${esc(A().MSG.NON_INSTALLE)}</b></p><p class="fine">L’administrateur installe le script avoriaz_v10_009_organisation.sql dans Supabase.</p>`); return false; }
    if (inst === null) { root.innerHTML = card('<p>Chargement des plannings…</p>'); return false; }
    return true;
  }

  // ------------------------------------------------------------ événements : carte commune
  function counts(ev) {
    const rs = A().rsvps(ev.id), yes = rs.filter(r => A().attending(r, ev));
    return { rs, yes, no: rs.filter(r => r.status === 'non'), maybe: rs.filter(r => r.status === 'a_confirmer' || r.status === 'invite'),
             waiting: rs.filter(r => r.status === 'oui' && !A().attending(r, ev) && r.parent_ok !== false), refused: rs.filter(r => r.status === 'oui' && r.parent_ok === false) };
  }
  function whoCanAnswer() {
    const m = me(); if (!m) return [];
    return [m].concat(A().minorsOf(m));
  }
  function rsvpRow(ev) {
    const det = A().details(ev.id);
    if (det.status === 'annule') return '';
    return whoCanAnswer().map(pid => {
      const r = A().myRsvp(ev.id, pid), st = r ? r.status : null;
      const who = pid === me() ? '' : `<span class="who">${pn(pid)}</span>`;
      let par = '';
      if (r && r.status === 'oui' && det.needs_parent_ok && A().person(pid) && A().person(pid).kind === 'enfant') {
        par = r.parent_ok === true ? '<span class="ok">Validé par le parent</span>' : r.parent_ok === false ? '<span class="ko">Refusé par le parent</span>' : '<span class="wait">En attente de validation parentale</span>';
        if (A().isGuardianOf(pid) && r.parent_ok !== true) par += btn('parent', 'Valider', { id: ev.id, pid, v: 1 }, 'sm go');
        if (A().isGuardianOf(pid) && r.parent_ok !== false) par += btn('parent', 'Refuser', { id: ev.id, pid, v: 0 }, 'sm');
      }
      return `<div class="rsvp">${who}${Object.entries(RS).map(([k, l]) => `<button type="button" class="sm" data-oa="rsvp" data-id="${ev.id}" data-pid="${pid}" data-v="${k}" aria-pressed="${st === k}">${l}</button>`).join('')}${par}</div>`;
    }).join('');
  }
  function waReminder(ev, extra) {
    const c = counts(ev), d = A().evDate(ev);
    const pending = c.maybe.map(r => A().pname(r.participant_id));
    return [`Rappel : ${ev.title}`, `${dayLabel(d)}${ev.starts_at ? ' à ' + hm(ev.starts_at) : ''}${ev.location ? ', ' + ev.location : ''}`, extra || '',
      `Répondez dans l’appli Avoriaz : Je viens, Sans moi ou À confirmer.`, pending.length ? 'Pas encore de réponse : ' + pending.join(', ') : ''].filter(Boolean).join('\n');
  }
  function evCard(ev, o) {
    o = o || {};
    const det = A().details(ev.id), [ico, kl] = KIND[ev.kind] || KIND.autre, c = counts(ev);
    const time = ev.starts_at ? hm(ev.starts_at) + (ev.ends_at ? ' – ' + hm(ev.ends_at) : '') : 'Horaire libre';
    const badges = [det.audience !== 'tous' ? `<span class="bdg">${AUD[det.audience]}</span>` : '', det.status === 'propose' ? '<span class="bdg warm">Proposé</span>' : '', det.status === 'annule' ? '<span class="bdg ko">Annulé</span>' : '', ev._pending ? '<span class="bdg">En attente d’envoi</span>' : ''].join('');
    const conflict = A().conflictsFor(me()).some(([a, b]) => a.id === ev.id || b.id === ev.id) ? '<p class="warn">Chevauche un autre rendez-vous auquel vous venez.</p>' : '';
    const meta = [ev.location ? esc(ev.location) : '', det.subgroup ? 'Sous-groupe : ' + esc(det.subgroup) : '', det.budget_cents && ev.kind !== 'restaurant' ? 'Budget ' + A().money(+det.budget_cents) : '', det.return_at ? 'Retour ' + hm(det.return_at) : ''].filter(Boolean).join(' · ');
    const edit = A().canEditEvent(ev) ? btn('edit', 'Modifier', { id: ev.id }, 'sm') : '';
    return `<article class="oc ev${det.status === 'annule' ? ' off' : ''}" data-ev="${ev.id}">
      <div class="evh"><span class="ico" aria-hidden="true">${ico}</span><div><b>${esc(ev.title)}</b><small>${o.day ? esc(dayLabel(A().evDate(ev))) + ' · ' : ''}${time} · ${kl}</small></div>${badges}</div>
      ${meta ? `<p class="fine">${meta}</p>` : ''}${o.body || ''}${conflict}
      <p class="fine cnt">${c.yes.length ? c.yes.length + ' ' + (c.yes.length > 1 ? 'viennent' : 'vient') : 'Personne n’a encore confirmé'}${c.maybe.length ? ' · ' + c.maybe.length + ' sans réponse ferme' : ''}${c.no.length ? ' · ' + c.no.length + ' absent' + (c.no.length > 1 ? 's' : '') : ''}${c.waiting.length ? ' · ' + c.waiting.length + ' en attente d’un parent' : ''}</p>
      ${rsvpRow(ev)}
      <div class="acts">${edit}${btn('invite', 'Inviter', { id: ev.id }, 'sm')}${wa(waReminder(ev), 'Relance WhatsApp')}</div>
    </article>`;
  }

  // ------------------------------------------------------------ formulaire d'événement (tous les plannings)
  function eventForm(kind, id, preset) {
    const ev = id ? A().event(id) : null, det = id ? A().details(id) : {}, p = Object.assign({}, preset || {});
    const k = ev ? ev.kind : kind;
    // Valeurs affichées à l'ouverture : base de la fusion champ par champ (conflit si quelqu'un modifie entre-temps).
    U.snap = ev ? Object.assign({ kind: ev.kind, title: ev.title, starts_at: ev.starts_at, ends_at: ev.ends_at, location: ev.location, notes: ev.notes, day: A().evDate(ev) }, det) : null;
    const day = ev ? A().evDate(ev) : (p.day || cur());
    const major = A().isMajor(me());
    let h = `<form id="orForm" data-form="event" data-kind="${k}" data-id="${id || ''}">`;
    if (!ev && kind === 'autre') h += F.sel('kind', 'Type', 'rdv', [['rdv', 'Rendez-vous'], ['activite', 'Activité'], ['esf', 'Cours ESF'], ['transport', 'Transport'], ['reveillon', 'Réveillon'], ['autre', 'Autre']]);
    if (k === 'activite_jeunes' && !ev) h += F.sel('cat', 'Catégorie', p.title || 'Activité', JEUNES_CAT.map(x => [x, x]));
    h += F.text('title', 'Titre', ev ? ev.title : (p.title || ({ apero: 'Apéro', restaurant: 'Restaurant', repas: 'Dîner' }[k] || '')), { req: 1 });
    h += `<div class="row2">${F.raw('day', 'Jour', dayOpts(day))}${F.time('start', 'Début', ev && ev.starts_at ? A().toHM(ev.starts_at) : (p.start || ''))}${F.time('end', 'Fin', ev && ev.ends_at ? A().toHM(ev.ends_at) : '')}</div>`;
    if (k !== 'restaurant') h += F.text('location', k === 'apero' ? 'Lieu' : 'Lieu', ev ? ev.location : (p.location || ''), { max: 200 });
    if (k === 'apero') {
      h += F.raw('family_id', 'Famille organisatrice', `<option value="">À définir</option>` + opt(A().families().map(f => [f.id, f.name]), det.family_id || (A().person(me()) || {}).family_id));
      h += `<div class="row2">${F.text('apartment', 'Appartement', det.apartment, { max: 80 })}${F.text('theme', 'Thème', det.theme)}</div>`;
      h += F.area('drinks', 'Boissons', det.drinks) + F.area('food', 'Accompagnements', det.food);
    }
    if (k === 'restaurant') {
      h += `<div class="row2">${F.sel('meal', 'Repas', det.meal || p.meal || 'diner', [['dejeuner', 'Déjeuner'], ['diner', 'Dîner']])}${F.sel('place_kind', 'Lieu', det.place_kind || 'restaurant', [['restaurant', 'Restaurant'], ['appartement', 'Appartement']])}</div>`;
      h += F.text('place_name', 'Nom', det.place_name) + F.text('address', 'Adresse', det.address, { max: 300 });
      h += `<div class="row2">${F.text('phone', 'Téléphone', det.phone, { max: 30, mode: 'tel' })}${F.text('lat', 'Latitude', det.lat, { mode: 'decimal', ph: '46.19' })}${F.text('lon', 'Longitude', det.lon, { mode: 'decimal', ph: '6.77' })}</div>`;
      h += `<div class="row2">${F.raw('booker_id', 'Responsable de la réservation', peopleOpts(majors(), det.booker_id || me(), 'À définir'))}${F.num('covers', 'Couverts', det.covers, { max: 200 })}</div>`;
      h += `<div class="row2">${F.money('budget', 'Budget prévu (€)', euros(det.budget_cents))}${F.money('deposit', 'Acompte (€)', euros(det.deposit_cents))}${F.raw('deposit_payer', 'Acompte payé par', peopleOpts(majors(), det.deposit_payer, 'Personne'))}</div>`;
      if (!ev || A().canEditEvent(ev)) h += F.text('confirmation', 'Confirmation de réservation (privée)', ev ? A().secret(ev.id) : '', { max: 200, ph: 'Visible du responsable et de l’admin' });
      h += F.area('comment', 'Commentaires', det.comment);
    }
    if (k === 'repas') h += `<div class="row2">${F.sel('meal', 'Repas', det.meal || p.meal || 'diner', [['dejeuner', 'Déjeuner'], ['diner', 'Dîner']])}${F.num('guests', 'Convives', det.guests != null ? det.guests : A().people().length, { max: 200 })}</div>` + F.area('menu', 'Menu', det.menu);
    if (k === 'activite_jeunes' || k === 'activite') {
      h += `<div class="row2">${F.text('subgroup', 'Sous-groupe', det.subgroup, { max: 80 })}${F.money('budget', 'Budget (€)', euros(det.budget_cents))}${F.time('return', 'Heure de retour', det.return_at ? A().toHM(det.return_at) : '')}</div>`;
      h += F.check('needs_parent_ok', 'Validation parentale des mineurs', ev ? det.needs_parent_ok : true);
    }
    if (major && k !== 'activite_jeunes') h += F.sel('audience', 'Pour', det.audience || p.audience || 'tous', [['tous', 'Tous'], ['adultes', 'Adultes'], ['petits_adultes', 'Petits adultes']]);
    if (ev) h += F.sel('status', 'Statut', det.status, major || ev.created_by === me() ? [['propose', 'Proposé'], ['confirme', 'Confirmé'], ['annule', 'Annulé']] : [[det.status, det.status]]);
    h += `<div class="row2">${F.num('reminder_min', 'Rappel (minutes avant)', det.reminder_min != null ? det.reminder_min : (k === 'apero' ? 30 : ''), { max: 1440 })}</div>`;
    h += F.area('notes', 'Notes', ev ? ev.notes : '', { max: 2000 });
    if (!ev) h += F.sel('invite', 'Inviter', p.invite || (k === 'apero' || k === 'repas' ? 'tous' : k === 'activite_jeunes' ? 'petits' : 'aucun'), [['aucun', 'Personne pour l’instant'], ['tous', 'Tout le groupe'], ['adultes', 'Les adultes'], ['petits', 'Les petits adultes'], ['famille', 'Ma famille']]);
    h += `<div class="acts"><button type="submit" class="go">${ev ? 'Enregistrer' : 'Créer'}</button>${ev && A().canEditEvent(ev) ? btn('evDel', 'Supprimer', { id: ev.id }) : ''}</div></form>`;
    sheet(ev ? 'Modifier' : ({ apero: 'Organiser un apéro', restaurant: 'Nouvelle réservation', repas: 'Planifier un repas', activite_jeunes: 'Proposer une activité' }[k] || 'Nouveau rendez-vous'), h);
  }
  function inviteList(mode) {
    const ps = A().people();
    if (mode === 'tous') return ps.map(p => p.id);
    if (mode === 'adultes') return ps.filter(p => p.kind === 'adulte').map(p => p.id);
    if (mode === 'petits') return ps.filter(p => A().isPetit(p.id)).map(p => p.id);
    if (mode === 'famille') { const f = (A().person(me()) || {}).family_id; return ps.filter(p => p.family_id && p.family_id === f).map(p => p.id); }
    return [];
  }
  async function saveEvent(form) {
    const v = vals(form), id = form.dataset.id || null;
    const kind = v.kind || form.dataset.kind;
    const title = v.title || v.cat || '';
    if (!title) { toast(A().MSG.TITRE_REQUIS); return; }
    const starts = v.start ? A().parisISO(v.day, v.start) : null;
    let ends = v.end ? A().parisISO(v.day, v.end) : null;
    if (starts && ends && Date.parse(ends) <= Date.parse(starts)) ends = new Date(Date.parse(ends) + 864e5).toISOString();
    const evF = { kind, title, starts_at: starts, ends_at: ends, location: nz(v.location), notes: nz(v.notes), day: v.day };
    const det = {};
    const set = (k, val) => { if (val !== undefined) det[k] = val; };
    set('reminder_min', 'reminder_min' in v ? int(v.reminder_min) : undefined);
    if ('audience' in v) set('audience', v.audience);
    if ('status' in v) set('status', v.status);
    ['family_id', 'apartment', 'theme', 'drinks', 'food', 'meal', 'place_kind', 'place_name', 'address', 'phone', 'booker_id', 'deposit_payer', 'comment', 'menu', 'subgroup'].forEach(k => { if (k in v) set(k, nz(v[k])); });
    if ('lat' in v) set('lat', v.lat ? +String(v.lat).replace(',', '.') : null);
    if ('lon' in v) set('lon', v.lon ? +String(v.lon).replace(',', '.') : null);
    if ('covers' in v) set('covers', int(v.covers));
    if ('guests' in v) set('guests', int(v.guests));
    if ('budget' in v) { const c = v.budget ? A().cents(v.budget) : null; if (v.budget && c == null) { toast('Budget : montant invalide.'); return; } set('budget_cents', c); }
    if ('deposit' in v) { const c = v.deposit ? A().cents(v.deposit) : null; if (v.deposit && c == null) { toast('Acompte : montant invalide.'); return; } set('deposit_cents', c); }
    if ('return' in v) set('return_at', v.return ? A().parisISO(v.day, v.return) : null);
    if ('needs_parent_ok' in v) set('needs_parent_ok', !!v.needs_parent_ok);
    const st = A().stay();
    try {
      if (!id) {
        const nid = A().uuid();
        done(await A().call('plan_create', { p_stay: st, p_id: nid, p_event: evF, p_details: det }));
        const list = inviteList(v.invite);
        if (list.length) await A().call('rsvp_invite', { p_event: nid, p_participants: list }).catch(fail);
        if (v.confirmation) await A().call('event_secret_set', { p_event: nid, p_confirmation: v.confirmation }).catch(fail);
      } else {
        const ev = A().event(id), d0 = A().details(id);
        const curV = U.snap || Object.assign({ kind: ev.kind, title: ev.title, starts_at: ev.starts_at, ends_at: ev.ends_at, location: ev.location, notes: ev.notes, day: A().evDate(ev) }, d0);
        const changes = {}, base = {};
        const same = (a, b) => { if ((a == null || a === '') && (b == null || b === '')) return true; if (/^\d{4}-\d\d-\d\dT/.test(String(a)) && /^\d{4}-\d\d-\d\dT/.test(String(b))) return Date.parse(a) === Date.parse(b); return String(a) === String(b); };
        Object.entries(Object.assign({}, evF, det)).forEach(([k, val]) => { if (k === 'day' && evF.starts_at) return; if (!same(curV[k], val)) { changes[k] = val; base[k] = curV[k] == null ? null : curV[k]; } });
        if (Object.keys(changes).length) done(await A().call('plan_save', { p_event: id, p_changes: changes, p_base: base }));
        if ('confirmation' in v && (v.confirmation || null) !== (A().secret(id) || null)) await A().call('event_secret_set', { p_event: id, p_confirmation: v.confirmation || null }).catch(fail);
      }
      closeSheet(); render();
    } catch (e) { fail(e); }
  }

  // ------------------------------------------------------------ AUJOURD'HUI : cartes d'accueil
  function homeCards() {
    const el = $('homeCards'); if (!el) return;
    const st = Cloud() ? Cloud().state() : {};
    if (!st.membership || A().installed() !== true) { el.innerHTML = ''; return; }
    const now = Date.now(), out = [];
    const nx = A().next(e => A().matches(e, 'moi') || A().details(e.id).audience === 'tous');
    if (nx) out.push(`<button type="button" class="hc" data-oa="go" data-v="agenda"><span>Prochain rendez-vous</span><b>${esc(nx.title)}</b><small>${esc(dayLabel(A().evDate(nx)))} · ${hm(nx.starts_at)}${nx.location ? ' · ' + esc(nx.location) : ''}</small><em data-cd="${esc(nx.starts_at)}">${A().countdown(Date.parse(nx.starts_at) - now)}</em></button>`);
    const ap = A().next(e => e.kind === 'apero');
    if (ap) { const d = A().details(ap.id); out.push(`<button type="button" class="hc apero" data-oa="go" data-v="aperos"><span>Prochain apéro</span><b>${esc(d.theme || ap.title)}</b><small>${esc(dayLabel(A().evDate(ap)))} · ${hm(ap.starts_at)}${d.family_id ? ' · ' + esc(A().famName(d.family_id) || '') : ''}${d.apartment ? ' · appart. ' + esc(d.apartment) : ''}</small><em data-cd="${esc(ap.starts_at)}">${A().countdown(Date.parse(ap.starts_at) - now)}</em></button>`); }
    const rp = A().myReturn(cur()), ri = A().returnInfo(rp);
    if (ri && ri.leaveAt) out.push(`<button type="button" class="hc ret" data-oa="go" data-v="retour"><span>Il est temps de rentrer</span><b>Départ conseillé ${hm(new Date(ri.leaveAt).toISOString())}</b><small>${ri.why === 'dernière remontée' ? 'Limité par la dernière remontée' : 'Pour être rentré à l’heure'}${ri.liftMissing ? ' · horaire de remontée non renseigné' : ''}</small><em data-cd="${new Date(ri.leaveAt).toISOString()}">${A().countdown(ri.leaveAt - now)}</em></button>`);
    const pr = A().rows('presence').find(x => x.participant_id === me());
    out.push(`<button type="button" class="hc ou" data-oa="go" data-v="ou"><span>Vous êtes où ?</span><b>${pr && pr.status ? esc((OU.find(o => o[0] === pr.status) || ['', ''])[1]) : 'Statut non indiqué'}</b><small>${pr && pr.sector ? esc(pr.sector) + ' · ' : ''}${pr ? ago(pr.updated_at) : 'Indiquez-le en un geste'}</small></button>`);
    const pend = pendingValidations();
    if (pend.length) out.push(`<button type="button" class="hc warnc" data-oa="go" data-v="jeunes"><span>Validation parentale</span><b>${pend.length} inscription${pend.length > 1 ? 's' : ''} à valider</b><small>${pend.map(x => esc(A().pname(x.r.participant_id)) + ' : ' + esc(x.ev.title)).join(' · ')}</small></button>`);
    const q = A().pending();
    el.innerHTML = `<div class="hcs">${out.join('')}</div>${q ? `<p class="fine">${q} modification${q > 1 ? 's' : ''} en attente d’envoi (hors réseau).</p>` : ''}`;
  }
  function pendingValidations() {
    return A().events().flatMap(ev => A().rsvps(ev.id).filter(r => r.status === 'oui' && r.parent_ok == null && A().details(ev.id).needs_parent_ok && A().isGuardianOf(r.participant_id)).map(r => ({ ev, r })));
  }

  // ------------------------------------------------------------ AGENDA
  function rAgenda(root) {
    if (!gate(root)) return;
    const f = U.filter, mode = U.mode, all = A().events().filter(e => A().matches(e, f));
    const chips = [['tous', 'Tous'], ['adultes', 'Adultes'], ['petits', 'Petits adultes'], ['moi', 'Moi']].map(([k, l]) => `<button type="button" class="chip" data-oa="filter" data-v="${k}" aria-pressed="${f === k}">${l}</button>`).join('');
    const modes = [['jour', 'Jour'], ['semaine', 'Semaine']].map(([k, l]) => `<button type="button" class="chip" data-oa="mode" data-v="${k}" aria-pressed="${mode === k}">${l}</button>`).join('');
    const conf = A().conflictsFor(me()).concat(...A().minorsOf(me()).map(id => A().conflictsFor(id).map(x => x.concat([id]))));
    const nx = A().next(e => A().matches(e, f));
    let h = `<h2>Agenda</h2><p class="lead">Un seul agenda pour tout le séjour : apéros, restaurants, repas, activités et cours.</p>
      <div class="chips">${chips}</div><div class="chips">${modes}${btn('newEv', '+ Ajouter', {}, 'chip go')}${btn('icsAll', 'Exporter vers mon calendrier', {}, 'chip')}</div>`;
    if (nx) h += card(`<p class="fine">Prochain</p><b>${esc(nx.title)}</b> · ${esc(dayLabel(A().evDate(nx)))} à ${hm(nx.starts_at)} <em class="cd" data-cd="${esc(nx.starts_at)}">${A().countdown(Date.parse(nx.starts_at) - Date.now())}</em>`, 'next');
    if (conf.length) h += card(`<p class="warn"><b>Conflits horaires</b></p>${conf.map(c => `<p class="fine">${c[2] ? pn(c[2]) + ' : ' : ''}${esc(c[0].title)} (${hm(c[0].starts_at)}) et ${esc(c[1].title)} (${hm(c[1].starts_at)})</p>`).join('')}`, 'alert');
    if (mode === 'jour') {
      const d = cur(), list = all.filter(e => A().evDate(e) === d);
      const slot = e => { if (!e.starts_at) return 'Horaire libre'; const x = +A().toHM(e.starts_at).slice(0, 2); return x < 12 ? 'Matin' : x < 18 ? 'Après-midi' : 'Soirée'; };
      h += `<h3 class="dh">${esc(dayLabel(d))}</h3>`;
      if (!list.length) h += '<p class="fine">Rien de prévu ce jour avec ce filtre.</p>';
      ['Matin', 'Après-midi', 'Soirée', 'Horaire libre'].forEach(s => { const l = list.filter(e => slot(e) === s); if (l.length) h += `<h4 class="sl">${s}</h4>` + l.map(e => evCard(e)).join(''); });
    } else {
      stayDays().forEach(d => { const l = all.filter(e => A().evDate(e) === d); h += `<h3 class="dh">${esc(dayLabel(d))}</h3>` + (l.length ? l.map(e => evCard(e)).join('') : '<p class="fine">Rien de prévu.</p>'); });
    }
    root.innerHTML = h;
  }

  // ------------------------------------------------------------ APÉROS
  function rAperos(root) {
    if (!gate(root)) return;
    const ap = A().events().filter(e => e.kind === 'apero'), live = ap.filter(e => A().details(e.id).status !== 'annule');
    const done = new Set(live.map(e => A().details(e.id).family_id).filter(Boolean));
    const nx = A().next(e => e.kind === 'apero');
    let h = `<h2>Apéros</h2><p class="lead">Une famille organise, tout le monde contribue.</p>`;
    if (nx) h += card(`<p class="fine">Prochain apéro</p><b>${esc(A().details(nx.id).theme || nx.title)}</b> · ${esc(dayLabel(A().evDate(nx)))} à ${hm(nx.starts_at)} <em class="cd" data-cd="${esc(nx.starts_at)}">${A().countdown(Date.parse(nx.starts_at) - Date.now())}</em>`, 'next');
    h += card(`<p class="fine">Familles ayant déjà organisé</p><div class="chips">${A().families().map(f => `<span class="chip ${done.has(f.id) ? 'okc' : ''}">${done.has(f.id) ? '✓ ' : ''}${esc(f.name)}</span>`).join('') || '<span class="fine">Aucune famille enregistrée.</span>'}</div>`);
    h += `<div class="acts">${btn('newEv', 'Organiser un apéro', { kind: 'apero' }, 'go')}</div>`;
    stayDays().forEach(d => {
      const l = ap.filter(e => A().evDate(e) === d);
      h += `<h3 class="dh">${esc(dayLabel(d))}</h3>` + (l.length ? l.map(e => evCard(e, { body: aperoBody(e) })).join('') : '<p class="fine">Pas d’apéro prévu.</p>');
    });
    root.innerHTML = h;
  }
  function aperoBody(ev) {
    const d = A().details(ev.id);
    const info = [d.family_id ? 'Organisé par ' + esc(A().famName(d.family_id) || '') : '', d.apartment ? 'Appartement ' + esc(d.apartment) : '', d.theme ? 'Thème : ' + esc(d.theme) : '', d.reminder_min != null ? 'Rappel ' + d.reminder_min + ' min avant' : ''].filter(Boolean).join(' · ');
    return `${info ? `<p class="fine">${info}</p>` : ''}${d.drinks ? `<p><b>Boissons</b> : ${esc(d.drinks)}</p>` : ''}${d.food ? `<p><b>Accompagnements</b> : ${esc(d.food)}</p>` : ''}${itemsBlock(ev)}`;
  }
  function itemsBlock(ev) {
    const its = A().items(ev.id), ST = { a_prevoir: 'À prévoir', prevu: 'Prévu', apporte: 'Apporté' };
    const rows = its.map(it => `<li><span><b>${esc(it.label)}</b>${it.qty ? ' · ' + esc(it.qty) : ''}<small>${it.bringer_id ? 'apporté par ' + pn(it.bringer_id) : 'personne pour l’instant'}</small></span>
      <span class="ia">${it.bringer_id ? '' : btn('itemTake', 'Je m’en charge', { id: it.id }, 'sm')}${btn('itemSt', ST[it.status] || it.status, { id: it.id }, 'sm')}${it.shopping_item_id ? '<span class="fine">🛒 aux courses</span>' : btn('itemShop', '🛒 Aux courses', { id: it.id }, 'sm')}${btn('itemDel', '✕', { id: it.id }, 'sm')}</span></li>`).join('');
    return `<div class="items"><p class="fine"><b>Qui apporte quoi</b></p><ul>${rows || '<li class="fine">Rien encore : ajoutez ce que vous apportez.</li>'}</ul>
      <form class="add" data-form="item" data-ev="${ev.id}"><input name="label" placeholder="Ex. chips, vin blanc" maxlength="120" aria-label="Apport"><input name="qty" placeholder="Qté" maxlength="40" aria-label="Quantité" class="q"><select name="category" aria-label="Type">${opt([['accompagnement', 'À grignoter'], ['boisson', 'Boisson'], ['autre', 'Autre']], 'accompagnement')}</select><button type="submit" class="sm go">Ajouter</button></form></div>`;
  }

  // ------------------------------------------------------------ RESTAURANTS
  function rRestos(root) {
    if (!gate(root)) return;
    const list = A().events().filter(e => e.kind === 'restaurant' && (A().details(e.id).meal || 'diner') === U.meal);
    let h = `<h2>Restaurants</h2><p class="lead">Réservations, réponses de chacun et addition vers les comptes.</p>
      <div class="chips">${[['dejeuner', 'Déjeuners'], ['diner', 'Dîners']].map(([k, l]) => `<button type="button" class="chip" data-oa="meal" data-v="${k}" aria-pressed="${U.meal === k}">${l}</button>`).join('')}${btn('newEv', '+ Réservation', { kind: 'restaurant', meal: U.meal }, 'chip go')}</div>`;
    stayDays().forEach(d => { const l = list.filter(e => A().evDate(e) === d); if (l.length) h += `<h3 class="dh">${esc(dayLabel(d))}</h3>` + l.map(e => evCard(e, { body: restoBody(e) })).join(''); });
    if (!list.length) h += '<p class="fine">Aucune réservation pour l’instant.</p>';
    root.innerHTML = h;
  }
  function restoBody(ev) {
    const d = A().details(ev.id), c = counts(ev);
    const byG = g => c.yes.filter(r => A().group(r.participant_id) === g).map(r => pn(r.participant_id));
    const answered = new Set(c.rs.map(r => r.participant_id));
    const silent = A().people().filter(p => !answered.has(p.id)).map(p => p.id);
    const undecided = c.maybe.map(r => r.participant_id).concat(d.audience === 'tous' ? silent : []);
    const gap = d.covers != null && c.yes.length !== +d.covers ? `<p class="warn">Écart : ${d.covers} couverts réservés pour ${c.yes.length} personne${c.yes.length > 1 ? 's' : ''} qui ${c.yes.length > 1 ? 'viennent' : 'vient'}.</p>` : '';
    const map = d.lat != null && d.lon != null ? `https://www.openstreetmap.org/?mlat=${d.lat}&mlon=${d.lon}#map=17/${d.lat}/${d.lon}` : d.address ? `https://www.openstreetmap.org/search?query=${encodeURIComponent(d.address + ' Avoriaz')}` : null;
    const secret = A().secret(ev.id);
    const line = [d.place_kind === 'appartement' ? 'À l’appartement' : esc(d.place_name || ''), d.address ? esc(d.address) : '', d.phone ? `<a href="tel:${esc(d.phone.replace(/[^0-9+]/g, ''))}">${esc(d.phone)}</a>` : '', map ? `<a href="${map}" target="_blank" rel="noopener">Voir sur la carte</a>` : ''].filter(Boolean).join(' · ');
    const money = [d.booker_id ? 'Réservé par ' + pn(d.booker_id) : 'Responsable à définir', d.covers != null ? d.covers + ' couverts' : '', d.budget_cents ? 'budget ' + A().money(+d.budget_cents) : '', d.deposit_cents ? 'acompte ' + A().money(+d.deposit_cents) + (d.deposit_payer ? ' payé par ' + pn(d.deposit_payer) : '') : ''].filter(Boolean).join(' · ');
    let h = `<p>${line}</p><p class="fine">${money}</p>${secret ? `<p class="fine">Confirmation : <b>${esc(secret)}</b></p>` : ''}${d.comment ? `<p class="fine">${esc(d.comment)}</p>` : ''}${gap}
      <div class="grid2"><p><b>Adultes</b><br>${byG('adulte').join(', ') || 'personne'}</p><p><b>Petits adultes</b><br>${byG('petit').join(', ') || 'personne'}</p><p><b>Enfants</b><br>${byG('enfant').join(', ') || 'personne'}</p>
      <p><b>Absents</b><br>${c.no.map(r => pn(r.participant_id)).join(', ') || 'personne'}</p><p><b>Indécis</b><br>${undecided.map(pn).join(', ') || 'personne'}</p></div>`;
    if (A().canCompta()) h += d.expense_id ? '<p class="fine okt">Addition transférée aux comptes.</p>' : btn('bill', 'Transférer l’addition aux comptes', { id: ev.id }, 'sm');
    return h;
  }

  // ------------------------------------------------------------ REPAS
  function rRepas(root) {
    if (!gate(root)) return;
    const meals = A().events().filter(e => e.kind === 'repas');
    let h = `<h2>Repas</h2><p class="lead">Menus, responsable cuisine, équipe vaisselle et nombre de convives.</p>`;
    stayDays().forEach(d => {
      h += `<h3 class="dh">${esc(dayLabel(d))}</h3>`;
      [['dejeuner', 'Déjeuner'], ['diner', 'Dîner']].forEach(([m, l]) => {
        const evs = meals.filter(e => A().evDate(e) === d && (A().details(e.id).meal || 'diner') === m);
        h += evs.length ? evs.map(e => evCard(e, { body: mealBody(e) })).join('') : `<div class="oc empty"><span>${l} : rien de prévu</span>${btn('newEv', 'Planifier', { kind: 'repas', meal: m, day: d, start: m === 'diner' ? '19:30' : '12:30' }, 'sm')}</div>`;
      });
    });
    root.innerHTML = h;
  }
  function mealBody(ev) {
    const d = A().details(ev.id), rl = A().roles(ev.id);
    const team = r => rl.filter(x => x.role === r).map(x => pn(x.participant_id)).join(', ') || 'personne';
    const mine = r => rl.some(x => x.role === r && x.participant_id === me());
    const assign = A().isMajor(me()) ? `<form class="add" data-form="role" data-ev="${ev.id}"><select name="pid" aria-label="Personne">${peopleOpts(A().people(), '', 'Désigner…')}</select><select name="role" aria-label="Rôle">${opt([['cuisine', 'en cuisine'], ['vaisselle', 'à la vaisselle']], 'cuisine')}</select><button type="submit" class="sm">Ajouter</button></form>` : '';
    return `${d.menu ? `<p><b>Menu</b> : ${esc(d.menu)}</p>` : ''}<p class="fine">${d.guests != null ? d.guests + ' convives prévus · ' : ''}${counts(ev).yes.length} inscrits</p>
      <p><b>Cuisine</b> : ${team('cuisine')} ${btn('role', mine('cuisine') ? 'Je ne cuisine plus' : 'Je cuisine', { id: ev.id, pid: me(), role: 'cuisine', on: mine('cuisine') ? 0 : 1 }, 'sm')}</p>
      <p><b>Vaisselle</b> : ${team('vaisselle')} ${btn('role', mine('vaisselle') ? 'Je me retire' : 'Je fais la vaisselle', { id: ev.id, pid: me(), role: 'vaisselle', on: mine('vaisselle') ? 0 : 1 }, 'sm')}</p>${assign}
      <form class="add" data-form="shopFrom" data-ev="${ev.id}"><input name="label" placeholder="Ajouter aux courses pour ce repas" maxlength="120" aria-label="Produit"><button type="submit" class="sm">🛒 Ajouter</button></form>`;
  }

  // ------------------------------------------------------------ COURSES ET INVENTAIRE
  function rCourses(root) {
    if (!gate(root)) return;
    const L = U.list, list = A().rows('shopping_items').filter(x => x.list === L);
    const cats = {}; list.forEach(x => { (cats[x.category || 'Divers'] = cats[x.category || 'Divers'] || []).push(x); });
    let h = `<h2>Courses</h2><p class="lead">Liste partagée en temps réel, inventaire et attribution des achats.</p>
      <div class="chips">${[['courses', 'À acheter'], ['stock', 'Inventaire']].map(([k, l]) => `<button type="button" class="chip" data-oa="list" data-v="${k}" aria-pressed="${L === k}">${l}</button>`).join('')}</div>
      <form class="add big" data-form="shop" data-list="${L}"><input name="label" placeholder="${L === 'stock' ? 'Produit en stock' : 'Produit à acheter'}" maxlength="120" required aria-label="Produit"><input name="qty" placeholder="Qté" inputmode="decimal" class="q" aria-label="Quantité"><input name="unit" placeholder="Unité" maxlength="20" class="q" aria-label="Unité"><input name="category" placeholder="Rayon" maxlength="40" class="q" aria-label="Rayon" list="orCats"><button type="submit" class="go">Ajouter</button></form>
      <datalist id="orCats">${['Boissons', 'Apéro', 'Frais', 'Fruits et légumes', 'Épicerie', 'Boulangerie', 'Hygiène', 'Divers'].map(c => `<option value="${c}">`).join('')}</datalist>`;
    if (L === 'courses') { const left = list.filter(x => x.status !== 'achete').length; h += `<p class="fine">${left} produit${left > 1 ? 's' : ''} à acheter · ${list.length - left} acheté${list.length - left > 1 ? 's' : ''}</p>`; }
    Object.keys(cats).sort().forEach(c => {
      h += `<h4 class="sl">${esc(c)}</h4><ul class="shop">` + cats[c].sort((a, b) => (a.status === 'achete') - (b.status === 'achete') || String(a.label).localeCompare(b.label)).map(x => {
        const ev = x.event_id ? A().event(x.event_id) : null;
        const q = x.qty != null ? (+x.qty).toLocaleString('fr-FR') + (x.unit ? ' ' + esc(x.unit) : '') : (x.unit ? esc(x.unit) : '');
        if (L === 'stock') return `<li><span><b>${esc(x.label)}</b><small>${q || 'quantité non renseignée'}</small></span><span class="ia">${btn('shopQty', '−', { id: x.id, d: -1 }, 'sm')}${btn('shopQty', '+', { id: x.id, d: 1 }, 'sm')}${btn('shopBuy', 'À racheter', { id: x.id }, 'sm')}${btn('shopDel', '✕', { id: x.id }, 'sm')}</span></li>`;
        return `<li class="${x.status === 'achete' ? 'done' : ''}"><label class="ck"><input type="checkbox" data-oc="shopSt" data-id="${x.id}"${x.status === 'achete' ? ' checked' : ''}> <b>${esc(x.label)}</b></label><small>${q}${q ? ' · ' : ''}${x.assigned_to ? 'acheté par ' + pn(x.assigned_to) : 'personne n’est désigné'}${ev ? ' · pour ' + esc(ev.title) : ''}</small>
          <span class="ia">${x.assigned_to === me() ? '' : btn('shopTake', 'Je prends', { id: x.id }, 'sm')}${btn('shopDel', '✕', { id: x.id }, 'sm')}</span></li>`;
      }).join('') + '</ul>';
    });
    if (!list.length) h += '<p class="fine">La liste est vide.</p>';
    root.innerHTML = h;
  }

  // ------------------------------------------------------------ COMPTES
  function rComptes(root) {
    if (!gate(root)) return;
    if (!A().canCompta()) { root.innerHTML = `<h2>Comptes</h2>` + card('<p><b>Accès réservé aux adultes autorisés.</b></p><p class="fine">L’administrateur peut vous donner l’accès dans les paramètres.</p>'); return; }
    const bal = A().balances(), fam = A().familyBalances(), plan = A().settlePlan(bal), s = A().settings();
    const exps = A().rows('expenses').sort((a, b) => String(b.spent_on || b.created_at || '').localeCompare(String(a.spent_on || a.created_at || '')));
    const total = exps.reduce((t, e) => t + +e.amount_cents, 0);
    let h = `<h2>Comptes</h2><p class="lead">Dépenses communes, calculs au centime, remboursements optimisés.</p>
      <div class="chips">${[['personne', 'Par personne'], ['famille', 'Par famille']].map(([k, l]) => `<button type="button" class="chip" data-oa="cmode" data-v="${k}" aria-pressed="${U.cmode === k}">${l}</button>`).join('')}${btn('expNew', '+ Dépense', {}, 'chip go')}${btn('csv', 'Export CSV', {}, 'chip')}</div>
      <p class="fine">Total des dépenses : <b>${A().money(total)}</b></p>`;
    const rows = U.cmode === 'famille' ? Object.values(fam).map(x => [esc(x.name), x]) : Object.values(bal).map(x => [pn(x.participant_id), x]);
    h += card(`<p class="fine"><b>Soldes</b> (positif : on lui doit ; négatif : doit au groupe)</p><ul class="bal">${rows.sort((a, b) => b[1].net - a[1].net).map(([n, x]) => `<li><span>${n}<small>payé ${A().money(x.paid)} · part ${A().money(x.share)}</small></span><b class="${x.net > 0 ? 'pos' : x.net < 0 ? 'neg' : ''}">${A().money(x.net)}</b></li>`).join('') || '<li class="fine">Aucune dépense.</li>'}</ul>`);
    h += card(`<p class="fine"><b>Remboursements optimisés</b> (${plan.length} virement${plan.length > 1 ? 's' : ''})</p><ul class="bal">${plan.map(t => `<li><span>${pn(t.from)} → ${pn(t.to)}</span><b>${A().money(t.amount)}</b>${btn('settle', 'Fait', { from: t.from, to: t.to, amt: t.amount }, 'sm')}</li>`).join('') || '<li class="fine">Tout le monde est à l’équilibre.</li>'}</ul>`);
    h += `<h3 class="dh">Dépenses</h3><ul class="exp">${exps.map(e => `<li><span><b>${esc(e.label)}</b><small>${e.spent_on ? esc(dayLabel(e.spent_on)) + ' · ' : ''}${e.kind === 'acompte' ? 'acompte · ' : ''}payé par ${pn(e.paid_by)} · ${e.split_mode === 'familles' ? 'par famille' : 'par personne'} · ${A().rows('expense_shares').filter(x => x.expense_id === e.id).length} pers.${e._pending ? ' · en attente d’envoi' : ''}</small></span><b>${A().money(+e.amount_cents)}</b><span class="ia">${btn('expEdit', 'Modifier', { id: e.id }, 'sm')}${btn('expDel', '✕', { id: e.id }, 'sm')}</span></li>`).join('') || '<li class="fine">Aucune dépense.</li>'}</ul>`;
    const st = A().rows('settlements');
    if (st.length) h += `<h3 class="dh">Remboursements effectués</h3><ul class="exp">${st.map(x => `<li><span>${pn(x.from_id)} → ${pn(x.to_id)}<small>${x.paid_on ? esc(x.paid_on) : ''}</small></span><b>${A().money(+x.amount_cents)}</b>${btn('setDel', '✕', { id: x.id }, 'sm')}</li>`).join('')}</ul>`;
    h += card(`<form data-form="coef"><p class="fine"><b>Coefficients</b> : un adulte compte 1.</p><div class="row2">${F.text('young', 'Jeune adulte', String(s.young_weight).replace('.', ','), { mode: 'decimal' })}${F.text('child', 'Enfant', String(s.child_weight).replace('.', ','), { mode: 'decimal' })}</div><button type="submit" class="sm">Enregistrer</button></form>`);
    root.innerHTML = h;
  }
  function expenseForm(id) {
    const e = id ? A().rows('expenses').find(x => x.id === id) : null;
    const inc = e ? new Set(A().rows('expense_shares').filter(x => x.expense_id === id).map(x => x.participant_id)) : null;
    const ps = A().people();
    sheet(e ? 'Modifier la dépense' : 'Nouvelle dépense', `<form id="orForm" data-form="expense" data-id="${id || ''}" data-version="${e ? e.version : ''}">
      ${F.text('label', 'Libellé', e ? e.label : '', { req: 1 })}
      <div class="row2">${F.money('amount', 'Montant (€)', e ? euros(+e.amount_cents) : '')}${F.raw('paid_by', 'Payé par', peopleOpts(majors(), e ? e.paid_by : me()))}</div>
      <div class="row2">${F.raw('spent_on', 'Jour', dayOpts(e ? e.spent_on : cur()))}${F.sel('kind', 'Type', e ? e.kind : 'depense', [['depense', 'Dépense'], ['acompte', 'Acompte']])}${F.sel('split_mode', 'Répartition', e ? e.split_mode : 'individus', [['individus', 'Par personne (coefficients)'], ['familles', 'Par famille (parts égales)']])}</div>
      <fieldset class="who"><legend>Qui partage ? (décochez pour exclure)</legend>${ps.map(p => `<label class="ck"><input type="checkbox" name="people" value="${p.id}" data-multi="1"${!inc || inc.has(p.id) ? ' checked' : ''}> ${esc(p.display_name)}</label>`).join('')}</fieldset>
      <div class="acts"><button type="submit" class="go">${e ? 'Enregistrer' : 'Ajouter'}</button></div></form>`);
  }

  // ------------------------------------------------------------ SKI : groupes
  function rSki(root) {
    if (!gate(root)) return;
    const d = cur(), dId = A().dayIdOf(d), ch = A().rows('ski_choices').filter(c => c.day_id === dId);
    const g = A().skiGroups(d);
    let h = `<h2>Groupes de ski</h2><p class="lead">${esc(dayLabel(d))} : chacun choisit son envie du jour, l’appli propose des groupes.</p>`;
    h += whoCanAnswer().map(pid => { const c = ch.find(x => x.participant_id === pid);
      return card(`<p><b>${pid === me() ? 'Mon envie du jour' : pn(pid)}</b></p><div class="styles">${A().STYLES.map(([k, l, i]) => `<button type="button" data-oa="ski" data-pid="${pid}" data-v="${k}" aria-pressed="${c && c.style === k}"><span>${i}</span>${l}</button>`).join('')}</div>`); }).join('');
    h += `<h3 class="dh">Groupes proposés</h3>`;
    if (!g.groups.length) h += '<p class="fine">Les propositions apparaissent dès que des choix sont faits.</p>';
    [['matin', 'Matin (hors cours ESF)'], ['apres', 'Après-midi']].forEach(([s, l]) => {
      const gs = g.groups.filter(x => x.slot === s); if (!gs.length) return;
      h += `<h4 class="sl">${l}</h4>` + gs.map(x => card(`<b>${x.icon} ${esc(x.name)}</b><p>${x.members.map(id => pn(id) + (A().person(id).ski_level ? ' <small>(' + esc(A().person(id).ski_level) + ')</small>' : '')).join(', ')}</p>${x.warning ? `<p class="warn">${esc(x.warning)}</p>` : ''}`)).join('');
    });
    const txt = ['Groupes de ski, ' + dayLabel(d)].concat(g.groups.map(x => `${x.slotLabel} · ${x.name} : ${x.members.map(A().pname).join(', ')}`), g.esf.length ? ['En cours ESF le matin : ' + g.esf.map(A().pname).join(', ')] : [], g.resting.length ? ['Au repos : ' + g.resting.map(A().pname).join(', ')] : []).join('\n');
    h += `<p class="fine">${g.esf.length ? 'En cours ESF le matin : ' + g.esf.map(pn).join(', ') + '. ' : ''}${g.resting.length ? 'Au repos : ' + g.resting.map(pn).join(', ') + '. ' : ''}${g.missing.length ? 'Sans choix : ' + g.missing.map(pn).join(', ') + '.' : ''}</p>`;
    if (g.groups.length) h += `<div class="acts">${wa(txt, 'Partager les groupes')}</div>`;
    root.innerHTML = h;
  }

  // ------------------------------------------------------------ SKI : il est temps de rentrer
  function rRetour(root) {
    if (!gate(root)) return;
    const d = cur(), dId = A().dayIdOf(d), lifts = A().rows('lift_hours').filter(l => l.day_id === dId).sort((a, b) => String(a.closes_at).localeCompare(b.closes_at));
    let h = `<h2>Il est temps de rentrer</h2><p class="lead">${esc(dayLabel(d))} : heure de retour, trajet, marge et dernière remontée.</p>`;
    h += card(`<p class="fine"><b>Dernières remontées</b> : l’appli n’invente jamais un horaire. Renseignez-le d’après le panneau au départ ou le site officiel ; une autre personne peut le vérifier.</p>
      <ul class="lifts">${lifts.map(l => `<li><span><b>${esc(l.lift_name)}</b> · ${hm(l.closes_at)}<small>${l.status === 'verifie' ? '✓ vérifié par ' + pn(l.verified_by) : 'renseigné par ' + pn(l.entered_by)}${l.source ? ' · ' + esc(l.source) : ''}</small></span><span class="ia">${l.status !== 'verifie' && l.entered_by !== me() && A().isMajor(me()) ? btn('liftOk', 'Vérifié', { id: l.id }, 'sm') : ''}${l.entered_by === me() || A().isAdmin() ? btn('liftDel', '✕', { id: l.id }, 'sm') : ''}</span></li>`).join('') || '<li class="fine">Aucun horaire renseigné pour ce jour.</li>'}</ul>
      ${A().isMajor(me()) ? `<form class="add" data-form="lift"><input name="name" placeholder="Remontée" maxlength="80" required aria-label="Remontée"><input type="time" name="time" required aria-label="Heure de fermeture"><input name="source" placeholder="Source (panneau, site…)" maxlength="200" aria-label="Source"><button type="submit" class="sm go">Renseigner</button></form>` : ''}`);
    whoCanAnswer().forEach(pid => {
      const rp = A().rows('return_plans').find(r => r.day_id === dId && r.participant_id === pid), ri = A().returnInfo(rp);
      const res = ri && ri.leaveAt ? `<p class="big2">Départ conseillé : <b>${hm(new Date(ri.leaveAt).toISOString())}</b> <em class="cd" data-cd="${new Date(ri.leaveAt).toISOString()}">${A().countdown(ri.leaveAt - Date.now())}</em></p><p class="fine">${ri.why === 'dernière remontée' ? 'C’est la dernière remontée qui décide.' : 'Pour être rentré à l’heure souhaitée.'}${ri.liftMissing ? ' Aucune remontée choisie : vérifiez son horaire sur place.' : ''}</p>` : rp ? '<p class="fine">Indiquez une heure de retour ou une remontée.</p>' : '';
      h += card(`<p><b>${pid === me() ? 'Mon retour' : 'Retour de ' + pn(pid)}</b></p>${res}
        <form data-form="ret" data-pid="${pid}"><div class="row2">${F.time('target', 'Rentré à', rp && rp.target_at ? A().toHM(rp.target_at) : '')}${F.num('travel', 'Trajet (min)', rp ? rp.travel_min : 20, { max: 240 })}${F.num('margin', 'Marge (min)', rp ? rp.margin_min : 15, { max: 120 })}</div>
        ${F.raw('lift', 'Dernière remontée à prendre', `<option value="">Aucune ou non renseignée</option>` + opt(lifts.map(l => [l.id, l.lift_name + ' · ' + hm(l.closes_at) + (l.status === 'verifie' ? ' ✓' : '')]), rp ? rp.lift_id : ''))}
        ${F.text('esf', 'Contrainte ESF', rp ? rp.esf_note : '', { max: 200, ph: 'Ex. cours jusqu’à 16 h au Snow Park' })}
        <div class="acts"><button type="submit" class="go sm">Enregistrer</button>${ri && ri.leaveAt ? btn('retIcs', 'Ajouter au calendrier', { pid }, 'sm') : ''}</div></form>`);
    });
    const others = A().rows('return_plans').filter(r => r.day_id === dId && whoCanAnswer().indexOf(r.participant_id) < 0).map(r => [r, A().returnInfo(r)]).filter(x => x[1] && x[1].leaveAt);
    if (others.length) h += card(`<p class="fine"><b>Le reste du groupe</b></p><ul class="bal">${others.sort((a, b) => a[1].leaveAt - b[1].leaveAt).map(([r, i]) => `<li><span>${pn(r.participant_id)}</span><b>${hm(new Date(i.leaveAt).toISOString())}</b></li>`).join('')}</ul>`);
    h += `<div class="acts">${'Notification' in window && Notification.permission !== 'granted' ? btn('notif', 'Activer les alertes à 30 et 15 minutes') : '<p class="fine">Alertes à 30 et 15 minutes avant le départ conseillé, tant que l’appli est ouverte.</p>'}</div>`;
    root.innerHTML = h;
  }

  // ------------------------------------------------------------ SKI : vous êtes où ?
  function rOu(root) {
    if (!gate(root)) return;
    const pres = A().rows('presence'), gps = A().gps();
    let h = `<h2>Vous êtes où ?</h2><p class="lead">Statut volontaire. Position GPS seulement si vous la partagez, effacée au bout de 30 minutes, sans historique.</p>`;
    whoCanAnswer().forEach(pid => {
      const p = pres.find(x => x.participant_id === pid);
      h += card(`<p><b>${pid === me() ? 'Mon statut' : pn(pid)}</b>${p ? ` <small class="fine">${ago(p.updated_at)}</small>` : ''}</p><div class="chips">${OU.map(([k, l]) => `<button type="button" class="chip" data-oa="ou" data-pid="${pid}" data-v="${k}" aria-pressed="${!!(p && p.status === k)}">${l}</button>`).join('')}</div>
        <form class="add" data-form="sector" data-pid="${pid}"><input name="sector" value="${esc(p && p.sector)}" placeholder="Secteur (ex. Lindarets, Snow Park)" maxlength="80" aria-label="Secteur"><button type="submit" class="sm">OK</button>${p ? btn('ouClear', 'Effacer', { pid }, 'sm') : ''}</form>`);
    });
    const mine = gps.find(g => g.participant_id === me());
    h += card(mine ? `<p>Votre position est partagée jusqu’à <b>${hm(mine.expires_at)}</b>.</p>${btn('gpsStop', 'Arrêter le partage', {}, 'go')}` : `<p class="fine">Partage ponctuel, sur demande, pour vous retrouver.</p>${btn('gpsAsk', 'Partager ma position 30 minutes')}`);
    const byId = {}; gps.forEach(g => { byId[g.participant_id] = g; });
    const list = A().people().map(pp => [pp, pres.find(x => x.participant_id === pp.id)]).filter(([pp, p]) => p || byId[pp.id]);
    h += `<h3 class="dh">Le groupe</h3><ul class="bal">${list.map(([pp, p]) => { const g = byId[pp.id];
      return `<li><span><b>${esc(pp.display_name)}</b><small>${p && p.status ? esc((OU.find(o => o[0] === p.status) || ['', ''])[1]) : ''}${p && p.sector ? ' · ' + esc(p.sector) : ''}${p ? ' · ' + ago(p.updated_at) : ''}</small></span>${g ? `<a href="https://www.openstreetmap.org/?mlat=${g.lat}&mlon=${g.lon}#map=16/${g.lat}/${g.lon}" target="_blank" rel="noopener">Position (jusqu’à ${hm(g.expires_at)})</a>` : ''}</li>`; }).join('') || '<li class="fine">Personne n’a encore indiqué où il est.</li>'}</ul>`;
    root.innerHTML = h;
  }

  // ------------------------------------------------------------ PETITS ADULTES
  function rJeunes(root) {
    if (!gate(root)) return;
    const d = cur(), all = A().events().filter(e => e.kind === 'activite_jeunes' || A().details(e.id).audience === 'petits_adultes');
    const pend = pendingValidations();
    const petits = A().people().filter(p => A().isPetit(p.id));
    let h = `<h2>Petits adultes</h2><p class="lead">L’espace des petits adultes : propositions, inscriptions, sondages et soirées. ${petits.length ? 'Membres : ' + petits.map(p => esc(p.display_name)).join(', ') + '.' : ''}</p>`;
    if (pend.length) h += card(`<p class="warn"><b>À valider en tant que parent</b></p>${pend.map(x => `<p>${pn(x.r.participant_id)} : ${esc(x.ev.title)} (${esc(dayLabel(A().evDate(x.ev)))}${x.ev.starts_at ? ' à ' + hm(x.ev.starts_at) : ''})${A().details(x.ev.id).return_at ? ', retour ' + hm(A().details(x.ev.id).return_at) : ''} ${btn('parent', 'Valider', { id: x.ev.id, pid: x.r.participant_id, v: 1 }, 'sm go')}${btn('parent', 'Refuser', { id: x.ev.id, pid: x.r.participant_id, v: 0 }, 'sm')}</p>`).join('')}`, 'alert');
    h += `<div class="chips">${[['jour', 'Le programme'], ['sondages', 'Sondages']].map(([k, l]) => `<button type="button" class="chip" data-oa="jtab" data-v="${k}" aria-pressed="${U.jtab === k}">${l}</button>`).join('')}${btn('newEv', '+ Proposer', { kind: 'activite_jeunes' }, 'chip go')}</div>`;
    if (U.jtab === 'sondages') { root.innerHTML = h + polls(); return; }
    h += `<div class="chips">${JEUNES_CAT.map(c => btn('newEv', esc(c), { kind: 'activite_jeunes', title: c }, 'chip')).join('')}</div>`;
    const list = all.filter(e => A().evDate(e) === d);
    const slot = e => { if (!e.starts_at) return 'Matin'; const x = +A().toHM(e.starts_at).slice(0, 2); return x < 12 ? 'Matin' : x < 18 ? 'Après-midi' : 'Soirée'; };
    h += `<h3 class="dh">${esc(dayLabel(d))}</h3>`;
    ['Matin', 'Après-midi', 'Soirée'].forEach(s => { const l = list.filter(e => slot(e) === s); h += `<h4 class="sl">${s}</h4>` + (l.length ? l.map(e => evCard(e, { body: jeunesBody(e) })).join('') : '<p class="fine">Rien de prévu.</p>'); });
    const props = all.filter(e => A().details(e.id).status === 'propose' && A().evDate(e) !== d);
    if (props.length) h += `<h3 class="dh">Autres propositions</h3>` + props.map(e => evCard(e, { day: 1, body: jeunesBody(e) })).join('');
    root.innerHTML = h;
  }
  function jeunesBody(ev) {
    const d = A().details(ev.id), c = counts(ev);
    const par = d.needs_parent_ok ? `<p class="fine">Validation parentale requise pour les mineurs${c.waiting.length ? ' : en attente pour ' + c.waiting.map(r => pn(r.participant_id)).join(', ') : ''}${c.refused.length ? ' · refusée pour ' + c.refused.map(r => pn(r.participant_id)).join(', ') : ''}.</p>` : '';
    return `${c.yes.length ? `<p class="fine">Inscrits : ${c.yes.map(r => pn(r.participant_id)).join(', ')}</p>` : ''}${par}`;
  }
  function polls() {
    const ps = A().rows('polls').sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    const opts = A().rows('poll_options'), votes = A().rows('poll_votes');
    let h = card(`<form data-form="poll"><p><b>Nouveau sondage</b></p>${F.text('q', 'Question', '', { max: 200, req: 1, ph: 'Ex. Que fait-on jeudi soir ?' })}${F.area('opts', 'Choix (un par ligne)', '', { max: 1000, ph: 'Bowling\nPatinoire\nCinéma' })}<div class="row2">${F.sel('aud', 'Pour', 'petits_adultes', [['petits_adultes', 'Petits adultes'], ['tous', 'Tout le groupe']])}${F.check('multi', 'Plusieurs choix possibles', false)}</div><button type="submit" class="go sm">Lancer</button></form>`);
    h += ps.map(p => {
      const os = opts.filter(o => o.poll_id === p.id), n = new Set(votes.filter(v => v.poll_id === p.id).map(v => v.participant_id)).size;
      const open = p.status === 'ouvert' && (!p.closes_at || Date.parse(p.closes_at) > Date.now());
      const can = p.created_by === me() || A().isMajor(me()) || A().isAdmin();
      const ev = p.event_id ? A().event(p.event_id) : null;
      return card(`<p><b>${esc(p.question)}</b> <small class="fine">par ${pn(p.created_by)} · ${n} votant${n > 1 ? 's' : ''}${p.multi ? ' · plusieurs choix' : ''}${p.status !== 'ouvert' ? ' · ' + (p.status === 'converti' ? 'devenu un événement' : 'clos') : ''}</small></p>
        <ul class="poll">${os.map(o => { const vs = votes.filter(v => v.option_id === o.id), mine = vs.some(v => v.participant_id === me());
          return `<li><button type="button" data-oa="vote" data-poll="${p.id}" data-opt="${o.id}" data-on="${mine ? 0 : 1}" aria-pressed="${mine}"${open && !o._pending && !p._pending ? '' : ' disabled'}>${esc(o.label)}</button><span class="bar3"><i style="width:${n ? Math.round(vs.length / n * 100) : 0}%"></i></span><small>${vs.length ? vs.length + ' · ' + vs.map(v => pn(v.participant_id)).join(', ') : 'Aucun vote'}</small>${open && can && !o._pending && !p._pending ? btn('pollEv', 'En faire un événement', { poll: p.id, opt: o.id }, 'sm') : ''}</li>`; }).join('')}</ul>
        ${open ? `<form class="add" data-form="pollOpt" data-poll="${p.id}"><input name="label" placeholder="Autre idée" maxlength="120" aria-label="Autre choix"><button type="submit" class="sm">Ajouter</button>${p.created_by === me() || A().isAdmin() ? btn('pollClose', 'Clore', { poll: p.id }, 'sm') : ''}</form>` : ''}
        ${ev ? `<p class="fine okt">Événement : ${esc(ev.title)}, ${esc(dayLabel(A().evDate(ev)))}${ev.starts_at ? ' à ' + hm(ev.starts_at) : ''}</p>` : ''}`);
    }).join('');
    return h || '<p class="fine">Aucun sondage.</p>';
  }

  // ------------------------------------------------------------ PARAMÈTRES ADMINISTRATEUR
  function rAdmin(root) {
    if (!gate(root)) return;
    if (!A().isAdmin()) { root.innerHTML = '<h2>Paramètres</h2>' + card('<p>Réservé à l’administrateur du séjour.</p>'); return; }
    const kids = A().people().filter(p => p.kind === 'enfant'), maj = majors();
    root.innerHTML = `<h2>Paramètres administrateur</h2><p class="lead">Contrôlés côté serveur : seul l’administrateur peut les changer.</p>
      ${card(`<p><b>Invitations, appareils et profils</b></p><p class="fine">Codes d’invitation, révocation, changement de téléphone.</p><div class="acts">${btn('goGroupe', 'Ouvrir Groupe')}</div>`)}
      ${card(`<p><b>Petits adultes mineurs</b></p><p class="fine">Les jeunes adultes (majeurs) en font toujours partie. Cochez les mineurs qui rejoignent leur espace.</p>${kids.map(p => `<label class="ck"><input type="checkbox" data-oc="petit" data-pid="${p.id}"${A().isPetit(p.id) ? ' checked' : ''}> ${esc(p.display_name)}</label>`).join('') || '<p class="fine">Aucun mineur dans le séjour.</p>'}`)}
      ${card(`<p><b>Accès à la comptabilité</b></p><p class="fine">Réservé aux majeurs que vous autorisez (l’administrateur y a toujours accès).</p>${maj.filter(p => p.id !== me()).map(p => `<label class="ck"><input type="checkbox" data-oc="compta" data-pid="${p.id}"${A().rows('compta_members').some(x => x.participant_id === p.id) ? ' checked' : ''}> ${esc(p.display_name)}</label>`).join('')}`)}
      ${card(`<p><b>Export du séjour</b></p><p class="fine">Toutes les données partagées (profils, plans, carnets, plannings, comptes) en un fichier JSON. Les positions GPS éphémères ne sont pas exportées.</p><div class="acts">${btn('export', 'Exporter le séjour')}</div>`)}`;
  }

  // ------------------------------------------------------------ rendu
  function current() { return Nav() ? Nav().current() : null; }
  function render() {
    if (!A()) return;
    const v = current();
    homeCards();
    const adm = $('admBtn'); if (adm) adm.hidden = !(A().isAdmin() && A().installed() === true);
    if (VIEWS.indexOf(v) < 0) return;
    const root = $('o-' + v); if (!root) return;
    if (root.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { render.later = true; return; }
    const y = window.scrollY;
    ({ agenda: rAgenda, aperos: rAperos, restos: rRestos, repas: rRepas, courses: rCourses, comptes: rComptes, ski: rSki, retour: rRetour, ou: rOu, jeunes: rJeunes, admin: rAdmin })[v](root);
    window.scrollTo(0, y);
  }
  let raf = 0;
  const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };

  // ------------------------------------------------------------ actions
  async function act(b) {
    const a = b.dataset.oa, d = b.dataset, st = A().stay();
    try {
      switch (a) {
        case 'close': closeSheet(); return;
        case 'go': if (Nav()) Nav().show(d.v); return;
        case 'goGroupe': closeSheet(); if (Nav()) Nav().show('groupe'); return;
        case 'filter': U.filter = d.v; LS.set('avz10-ag-filtre', d.v); render(); return;
        case 'mode': U.mode = d.v; LS.set('avz10-ag-mode', d.v); render(); return;
        case 'meal': U.meal = d.v; render(); return;
        case 'list': U.list = d.v; render(); return;
        case 'cmode': U.cmode = d.v; render(); return;
        case 'jtab': U.jtab = d.v; render(); return;
        case 'newEv': eventForm(d.kind || 'autre', null, { meal: d.meal, day: d.day, start: d.start, title: d.title }); return;
        case 'edit': eventForm(null, d.id); return;
        case 'evDel': if (!armed(b, 'Supprimer vraiment ?')) return; done(await A().call('plan_delete', { p_event: d.id })); closeSheet(); render(); return;
        case 'rsvp': done(await A().call('rsvp_set', { p_event: d.id, p_participant: d.pid, p_status: d.v })); return;
        case 'parent': done(await A().call('rsvp_parent', { p_event: d.id, p_child: d.pid, p_ok: d.v === '1' })); return;
        case 'invite': {
          const ev = A().event(d.id);
          sheet('Inviter', `<form id="orForm" data-form="invite" data-id="${d.id}"><p class="fine">${esc(ev ? ev.title : '')}</p>${F.sel('who', 'Qui ?', 'tous', [['tous', 'Tout le groupe'], ['adultes', 'Les adultes'], ['petits', 'Les petits adultes'], ['famille', 'Ma famille'], ['choix', 'Choisir…']])}
            <fieldset class="who"><legend>Ou choisir</legend>${A().people().map(p => `<label class="ck"><input type="checkbox" name="people" value="${p.id}" data-multi="1"> ${esc(p.display_name)}</label>`).join('')}</fieldset><div class="acts"><button type="submit" class="go">Inviter</button>${ev ? wa(waReminder(ev), 'Prévenir sur WhatsApp') : ''}</div></form>`);
          return;
        }
        case 'itemTake': { const it = A().rows('event_items').find(x => x.id === d.id); done(await A().call('item_save', { p_id: d.id, p_event: it.event_id, p_changes: { bringer_id: me(), status: 'prevu' }, p_base: { bringer_id: it.bringer_id || null, status: it.status } })); return; }
        case 'itemSt': { const it = A().rows('event_items').find(x => x.id === d.id), n = { a_prevoir: 'prevu', prevu: 'apporte', apporte: 'a_prevoir' }[it.status] || 'prevu'; done(await A().call('item_save', { p_id: d.id, p_event: it.event_id, p_changes: { status: n }, p_base: { status: it.status } })); return; }
        case 'itemShop': done(await A().call('item_to_shopping', { p_item: d.id, p_shopping_id: A().uuid() })); toast('Ajouté à la liste de courses.'); return;
        case 'itemDel': if (!armed(b, '?')) return; done(await A().call('item_delete', { p_id: d.id })); return;
        case 'shopTake': { const x = A().rows('shopping_items').find(y => y.id === d.id); done(await A().call('shopping_save', { p_id: d.id, p_stay: st, p_changes: { assigned_to: me() }, p_base: { assigned_to: x.assigned_to || null } })); return; }
        case 'shopQty': { const x = A().rows('shopping_items').find(y => y.id === d.id), q = Math.max(0, (+x.qty || 0) + +d.d); done(await A().call('shopping_save', { p_id: d.id, p_stay: st, p_changes: { qty: q }, p_base: { qty: x.qty == null ? null : +x.qty } })); return; }
        case 'shopBuy': { const x = A().rows('shopping_items').find(y => y.id === d.id); done(await A().call('shopping_save', { p_id: A().uuid(), p_stay: st, p_changes: { label: x.label, unit: x.unit || null, category: x.category || null, list: 'courses' }, p_base: {} })); toast('Ajouté à la liste de courses.'); return; }
        case 'shopDel': if (!armed(b, '?')) return; done(await A().call('shopping_delete', { p_id: d.id })); return;
        case 'role': done(await A().call('meal_role_set', { p_event: d.id, p_participant: d.pid, p_role: d.role, p_on: d.on === '1' })); return;
        case 'vote': done(await A().call('poll_vote', { p_poll: d.poll, p_option: d.opt, p_on: d.on === '1' })); return;
        case 'pollClose': done(await A().call('poll_close', { p_poll: d.poll }).catch(e => { throw e; })); return;
        case 'pollEv': sheet('En faire un événement', `<form id="orForm" data-form="pollEv" data-poll="${d.poll}" data-opt="${d.opt}"><div class="row2">${F.raw('day', 'Jour', dayOpts(cur()))}${F.time('start', 'Heure', '20:30')}</div>${F.text('location', 'Lieu', '', { max: 200 })}<p class="fine">Ceux qui ont choisi cette option sont inscrits automatiquement.</p><div class="acts"><button type="submit" class="go">Créer l’événement</button></div></form>`); return;
        case 'ou': { const p = A().rows('presence').find(x => x.participant_id === d.pid); done(await A().call('presence_set', { p_stay: st, p_participant: d.pid, p_status: d.v, p_sector: p ? p.sector : null, p_note: p ? p.note : null })); return; }
        case 'ouClear': done(await A().call('presence_set', { p_stay: st, p_participant: d.pid, p_status: null, p_sector: null, p_note: null })); return;
        case 'gpsAsk': sheet('Partager ma position', `<p>Votre position actuelle sera visible des membres du séjour pendant <b>30 minutes</b>, puis effacée automatiquement. Aucun historique n’est conservé, et vous pouvez arrêter à tout moment.</p><div class="acts">${btn('gpsGo', 'J’accepte, partager', {}, 'go')}${btn('close', 'Annuler')}</div>`); return;
        case 'gpsGo': {
          if (!navigator.geolocation) { toast('Ce téléphone ne donne pas sa position.'); return; }
          b.disabled = true; b.textContent = 'Localisation…';
          navigator.geolocation.getCurrentPosition(async pos => {
            try { await A().shareGps(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy, 30); closeSheet(); toast('Position partagée 30 minutes.'); render(); } catch (e) { fail(e); closeSheet(); }
          }, () => { toast('Position refusée ou indisponible : rien n’a été partagé.'); closeSheet(); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
          return;
        }
        case 'gpsStop': await A().stopGps(); toast('Partage arrêté.'); render(); return;
        case 'ski': { const c = A().rows('ski_choices').find(x => x.day_id === A().dayIdOf(cur()) && x.participant_id === d.pid); done(await A().call('ski_choice_set', { p_stay: st, p_day: cur(), p_participant: d.pid, p_style: c && c.style === d.v ? null : d.v })); return; }
        case 'liftOk': await A().direct('lift_hour_verify', { p_id: d.id }); render(); return;
        case 'liftDel': if (!armed(b, '?')) return; await A().direct('lift_hour_delete', { p_id: d.id }); render(); return;
        case 'retIcs': {
          const rp = A().rows('return_plans').find(r => r.day_id === A().dayIdOf(cur()) && r.participant_id === d.pid), ri = A().returnInfo(rp);
          if (!ri || !ri.leaveAt) return;
          const s = new Date(ri.leaveAt).toISOString();
          download('avoriaz-retour-' + cur() + '.ics', A().ics([{ uid: 'retour-' + cur() + '-' + d.pid, title: 'Il est temps de rentrer' + (d.pid === me() ? '' : ' (' + A().pname(d.pid) + ')'), start: s, end: new Date(ri.leaveAt + 15 * 60000).toISOString(), description: ri.why === 'dernière remontée' ? 'Dernière remontée : ' + (ri.lift ? ri.lift.lift_name + ' à ' + hm(ri.lift.closes_at) : '') : 'Pour être rentré à l’heure souhaitée', alarms: [30, 15] }], 'Avoriaz : retour'), 'text/calendar');
          return;
        }
        case 'icsAll': {
          const list = A().events().filter(e => A().matches(e, U.filter) && e.starts_at && A().details(e.id).status !== 'annule').map(e => ({ uid: e.id, title: e.title, start: e.starts_at, end: e.ends_at, location: e.location, description: e.notes, alarms: A().details(e.id).reminder_min ? [A().details(e.id).reminder_min] : [] }));
          download('avoriaz-agenda.ics', A().ics(list, 'Avoriaz'), 'text/calendar'); return;
        }
        case 'notif': if ('Notification' in window) { const p = await Notification.requestPermission(); toast(p === 'granted' ? 'Alertes activées.' : 'Alertes non autorisées : les rappels restent visibles dans l’appli.'); render(); } return;
        case 'bill': {
          const ev = A().event(d.id), det = A().details(d.id), c = counts(ev);
          sheet('Transférer l’addition', `<form id="orForm" data-form="bill" data-id="${d.id}"><p class="fine">${esc(ev.title)} · ${c.yes.length} convive${c.yes.length > 1 ? 's' : ''} (réponses « Je viens »)${det.deposit_cents ? ' · acompte de ' + A().money(+det.deposit_cents) + ' déduit' : ''}</p><div class="row2">${F.money('amount', 'Addition totale (€)', '')}${F.raw('payer', 'Réglée par', peopleOpts(majors(), me()))}</div><div class="acts"><button type="submit" class="go">Transférer</button></div></form>`);
          return;
        }
        case 'expNew': expenseForm(null); return;
        case 'expEdit': expenseForm(d.id); return;
        case 'expDel': if (!armed(b, '?')) return; done(await A().call('expense_delete', { p_id: d.id })); return;
        case 'setDel': if (!armed(b, '?')) return; done(await A().call('settlement_delete', { p_id: d.id })); return;
        case 'settle': done(await A().call('settlement_save', { p_stay: st, p_id: A().uuid(), p_from: d.from, p_to: d.to, p_amount_cents: +d.amt, p_paid_on: null, p_note: null })); toast('Remboursement enregistré.'); return;
        case 'csv': download('avoriaz-comptes.csv', A().csv(), 'text/csv;charset=utf-8'); return;
        case 'export': {
          const [a1, a2] = await Promise.all([A().direct('export_stay', { p_stay: st }), A().direct('export_organisation', { p_stay: st })]);
          download('avoriaz-sejour-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify({ sejour: a1, organisation: a2 }, null, 1), 'application/json');
          return;
        }
        default: return;
      }
    } catch (e) { fail(e); }
  }
  async function submit(f) {
    const k = f.dataset.form, v = vals(f), st = A().stay();
    try {
      switch (k) {
        case 'event': await saveEvent(f); return;
        case 'item': if (!v.label) return; done(await A().call('item_save', { p_id: A().uuid(), p_event: f.dataset.ev, p_changes: { label: v.label, qty: nz(v.qty), category: v.category }, p_base: {} })); f.reset(); return;
        case 'shop': {
          if (!v.label) return; const q = v.qty ? +String(v.qty).replace(',', '.') : null; if (v.qty && !(q >= 0)) { toast('Quantité invalide.'); return; }
          done(await A().call('shopping_save', { p_id: A().uuid(), p_stay: st, p_changes: { label: v.label, qty: q, unit: nz(v.unit), category: nz(v.category), list: f.dataset.list }, p_base: {} })); f.reset(); return;
        }
        case 'shopFrom': if (!v.label) return; done(await A().call('shopping_save', { p_id: A().uuid(), p_stay: st, p_changes: { label: v.label, list: 'courses', event_id: f.dataset.ev }, p_base: {} })); f.reset(); toast('Ajouté à la liste de courses.'); return;
        case 'role': if (!v.pid) return; done(await A().call('meal_role_set', { p_event: f.dataset.ev, p_participant: v.pid, p_role: v.role, p_on: true })); return;
        case 'invite': {
          const list = v.who === 'choix' ? (v.people || []) : inviteList(v.who);
          if (!list.length) { toast('Personne à inviter.'); return; }
          done(await A().call('rsvp_invite', { p_event: f.dataset.id, p_participants: list })); closeSheet(); toast('Invitations envoyées dans l’appli.'); return;
        }
        case 'poll': {
          const os = (v.opts || '').split('\n').map(x => x.trim()).filter(Boolean);
          if (!v.q) { toast(A().MSG.QUESTION_REQUISE); return; }
          done(await A().call('poll_create', { p_stay: st, p_id: A().uuid(), p_question: v.q, p_audience: v.aud, p_multi: !!v.multi, p_options: os, p_closes_at: null })); f.reset(); return;
        }
        case 'pollOpt': if (!v.label) return; done(await A().call('poll_option_add', { p_poll: f.dataset.poll, p_id: A().uuid(), p_label: v.label })); f.reset(); return;
        case 'pollEv': {
          const s = A().parisISO(v.day, v.start); if (!s) { toast('Heure invalide.'); return; }
          await A().direct('poll_to_event', { p_poll: f.dataset.poll, p_option: f.dataset.opt, p_event_id: A().uuid(), p_starts_at: s, p_ends_at: null, p_location: nz(v.location) });
          closeSheet(); await A().load().catch(() => {}); if (window.AvzShared) await window.AvzShared.load().catch(() => {}); toast('Événement créé.'); render(); return;
        }
        case 'sector': { const p = A().rows('presence').find(x => x.participant_id === f.dataset.pid); done(await A().call('presence_set', { p_stay: st, p_participant: f.dataset.pid, p_status: p ? p.status : null, p_sector: nz(v.sector), p_note: p ? p.note : null })); return; }
        case 'lift': {
          const s = A().parisISO(cur(), v.time); if (!s || !v.name) { toast('Remontée et heure requises.'); return; }
          await A().direct('lift_hour_save', { p_stay: st, p_id: A().uuid(), p_day: cur(), p_lift_name: v.name, p_closes_at: s, p_source: nz(v.source) }); f.reset(); render(); return;
        }
        case 'ret': {
          const data = { target_at: v.target ? A().parisISO(cur(), v.target) : null, travel_min: int(v.travel) == null ? 20 : int(v.travel), margin_min: int(v.margin) == null ? 15 : int(v.margin), lift_id: nz(v.lift), esf_note: nz(v.esf) };
          done(await A().call('return_plan_save', { p_stay: st, p_day: cur(), p_participant: f.dataset.pid, p_data: data })); toast('Retour enregistré.'); render(); return;
        }
        case 'expense': {
          const amt = A().cents(v.amount); if (!v.label || !amt) { toast('Libellé et montant requis.'); return; }
          if (!(v.people || []).length) { toast(A().MSG.AUCUN_PARTICIPANT); return; }
          done(await A().call('expense_save', { p_stay: st, p_id: f.dataset.id || A().uuid(), p_data: { label: v.label, amount_cents: amt, paid_by: v.paid_by, spent_on: v.spent_on, kind: v.kind, split_mode: v.split_mode }, p_participants: v.people, p_weights: null, p_version: f.dataset.version ? +f.dataset.version : null }));
          closeSheet(); render(); return;
        }
        case 'coef': {
          const y = +String(v.young).replace(',', '.'), c = +String(v.child).replace(',', '.');
          if (!(y >= 0 && y <= 1.5 && c >= 0 && c <= 1.5)) { toast('Coefficients entre 0 et 1,5.'); return; }
          await A().direct('compta_settings_save', { p_stay: st, p_young: y, p_child: c }); toast('Coefficients enregistrés.'); render(); return;
        }
        case 'bill': {
          const amt = A().cents(v.amount); if (!amt) { toast(A().MSG.MONTANT_INVALIDE); return; }
          const r = await A().direct('restaurant_to_compta', { p_event: f.dataset.id, p_bill_id: A().uuid(), p_deposit_id: A().uuid(), p_amount_cents: amt, p_payer: v.payer, p_label: null });
          closeSheet(); await A().load().catch(() => {}); toast('Addition transférée : ' + (r && r.convives ? r.convives + ' convives.' : 'fait.')); render(); return;
        }
        default: return;
      }
    } catch (e) { fail(e); }
  }
  async function change(el) {
    const st = A().stay(), d = el.dataset;
    try {
      if (d.oc === 'shopSt') { const x = A().rows('shopping_items').find(y => y.id === d.id); done(await A().call('shopping_save', { p_id: d.id, p_stay: st, p_changes: { status: el.checked ? 'achete' : 'a_acheter', assigned_to: el.checked && !x.assigned_to ? me() : x.assigned_to || null }, p_base: { status: x.status, assigned_to: x.assigned_to || null } })); }
      if (d.oc === 'petit') await A().direct('petit_adulte_set', { p_stay: st, p_participant: d.pid, p_on: el.checked });
      if (d.oc === 'compta') await A().direct('compta_grant', { p_stay: st, p_participant: d.pid, p_on: el.checked });
    } catch (e) { fail(e); render(); }
  }

  // ------------------------------------------------------------ rappels (apéros, rendez-vous, retour)
  const K_NOTIF = 'avz10-orga-rappels';
  function notify(key, title, body) {
    const id = A().state().ident; if (!id) return;
    const seen = LS.get(K_NOTIF, {}); if (seen.ident !== id) { seen.ident = id; seen.k = {}; }
    if (seen.k[key]) return; seen.k[key] = Date.now(); LS.set(K_NOTIF, seen);
    toast(title + (body ? ' : ' + body : ''));
    try { if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body: body || '', icon: 'icon-192.png', tag: key }); } catch (e) {}
  }
  function tick() {
    document.querySelectorAll('[data-cd]').forEach(el => { const t = Date.parse(el.dataset.cd); if (t) el.textContent = A().countdown(t - Date.now()); });
    if (!A() || !A().me() || A().installed() !== true) return;
    const now = Date.now();
    A().events().forEach(ev => {
      const det = A().details(ev.id); if (!ev.starts_at || det.reminder_min == null || det.status === 'annule') return;
      const r = A().myRsvp(ev.id), mine = ev.created_by === me() || (r && r.status === 'oui');
      const t = Date.parse(ev.starts_at), at = t - det.reminder_min * 60000;
      if (mine && now >= at && now < t) notify('ev-' + ev.id + '-' + det.reminder_min, (ev.kind === 'apero' ? 'Apéro' : 'Rappel') + ' à ' + hm(ev.starts_at), ev.title + (ev.location ? ', ' + ev.location : ''));
    });
    whoCanAnswer().forEach(pid => {
      const rp = A().rows('return_plans').find(x => x.day_id === A().dayIdOf(A().parisDate(new Date().toISOString())) && x.participant_id === pid), ri = A().returnInfo(rp);
      if (!ri || !ri.leaveAt) return;
      [30, 15].forEach(m => { if (now >= ri.leaveAt - m * 60000 && now < ri.leaveAt) notify('ret-' + rp.id + '-' + m, 'Il est temps de rentrer' + (pid === me() ? '' : ' (' + A().pname(pid) + ')'), 'Départ conseillé à ' + hm(new Date(ri.leaveAt).toISOString()) + ', dans ' + m + ' minutes au plus'); });
    });
  }

  // ------------------------------------------------------------ styles
  function css() {
    if ($('orCss')) return;
    const s = document.createElement('style'); s.id = 'orCss';
    s.textContent = `
.oc{border:1.5px solid var(--line);border-radius:14px;padding:14px 16px;margin:12px 0;background:var(--bg)}
.oc.next{background:var(--warm)}.oc.alert{border-color:var(--red)}.oc.off{opacity:.6}.oc.empty{display:flex;justify-content:space-between;align-items:center;gap:8px;color:var(--mute);padding:8px 14px}
.oc p{margin:6px 0}.oc .fine{margin:4px 0}
.evh{display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap}.evh>div{flex:1 1 180px}.evh b{display:block;font-family:"Barlow Condensed",sans-serif;font-size:22px;line-height:1.15}.evh small{color:var(--mute);font-size:14px}
.ico{font-size:24px;line-height:1.2;width:32px;text-align:center}
.bdg{font-size:12px;font-weight:600;padding:2px 8px;border-radius:10px;background:var(--m1,#dde9f7);color:var(--ink)}.bdg.warm{background:#ffe4a8;color:#4a3300}.bdg.ko{background:var(--red);color:#fff}
.rsvp{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-top:8px}.rsvp .who{font-weight:600;min-width:70px}
button.sm{min-height:40px;padding:6px 11px;font-size:15px}
button[aria-pressed=true]{background:var(--tab);border-color:var(--tab);color:#fff}
.ok{color:#1b8a4b;font-weight:600;font-size:14px}.ko{color:var(--red);font-weight:600;font-size:14px}.wait{color:#a86a00;font-weight:600;font-size:14px}.okt{color:#1b8a4b}
.warn{color:var(--red);font-weight:600}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.chip{min-height:40px;padding:6px 13px;border-radius:20px;font-size:15px;border:1.5px solid var(--line);display:inline-flex;align-items:center;background:var(--bg)}
.chip.go{background:var(--red);border-color:var(--red);color:#fff}.chip.okc{border-color:#1b8a4b;color:#1b8a4b;font-weight:600}
.dh{font-family:"Barlow Condensed",sans-serif;font-size:24px;margin:22px 0 4px}.sl{margin:14px 0 4px;color:var(--mute);font-size:14px;text-transform:uppercase;letter-spacing:.05em}
.cd{font-style:normal;font-weight:700;color:var(--tab)}
.items ul,.shop,.bal,.exp,.lifts,.poll{list-style:none;padding:0;margin:6px 0}
.items li,.shop li,.bal li,.exp li,.lifts li{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding:8px 0;border-bottom:1px solid var(--line)}
.items li>span:first-child,.bal li>span:first-child,.exp li>span:first-child,.lifts li>span:first-child{flex:1 1 160px}
li small,.shop small{display:block;color:var(--mute);font-size:13px}.shop li{display:grid;grid-template-columns:1fr auto;gap:2px 8px}.shop li small{grid-column:1}.shop li .ia{grid-column:2;grid-row:1/span 2}
.shop li.done b{text-decoration:line-through;color:var(--mute)}
.ia{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.bal b.pos{color:#1b8a4b}.bal b.neg{color:var(--red)}
.add{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}.add input,.add select{flex:1 1 120px;min-height:44px;border:1.5px solid var(--line);border-radius:10px;padding:6px 10px;background:var(--bg)}.add .q{flex:0 1 90px}
.grid2{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:4px 14px}.grid2 p{margin:4px 0;font-size:15px}
.styles{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.styles button{display:grid;justify-items:center;gap:2px;min-height:64px;font-size:14px}.styles span{font-size:22px}
.poll li{display:grid;grid-template-columns:minmax(110px,auto) 1fr;gap:4px 10px;align-items:center;padding:6px 0}.poll li small,.poll li button.sm{grid-column:1/-1}
.bar3{height:10px;border-radius:5px;background:var(--line);overflow:hidden}.bar3 i{display:block;height:100%;background:var(--tab)}
.big2{font-size:19px}
.hcs{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin:16px 0}
.hc{display:grid;gap:2px;text-align:left;padding:12px 14px;border-radius:14px;border:1.5px solid var(--line);background:var(--bg);min-height:84px}
.hc span{font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--mute);font-weight:600}.hc b{font-family:"Barlow Condensed",sans-serif;font-size:22px;line-height:1.1}.hc small{color:var(--mute);font-weight:500}.hc em{font-style:normal;font-weight:700;color:var(--tab)}
.hc.apero{background:var(--warm)}.hc.ret{border-color:var(--tab)}.hc.warnc{border-color:var(--red)}
.f{display:grid;gap:4px;font-size:14px;font-weight:600;color:var(--mute);margin:8px 0}.f input,.f select,.f textarea{min-height:44px;border:1.5px solid var(--line);border-radius:10px;padding:8px 10px;font-weight:400;color:var(--ink);background:var(--bg);width:100%}
.row2{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:0 10px}
.ck{display:flex;align-items:center;gap:8px;min-height:44px;font-weight:500}.ck input{width:22px;height:22px}
fieldset.who{border:1.5px solid var(--line);border-radius:10px;margin:8px 0;padding:6px 10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr))}
#orSheet{position:fixed;inset:0;z-index:20;display:flex;align-items:flex-end;justify-content:center;background:rgba(8,16,28,.5)}
#orSheet[hidden]{display:none}
#orSheet .orsh{position:relative;width:100%;max-width:640px;max-height:90vh;overflow:auto;padding:18px max(18px,env(safe-area-inset-left)) calc(22px + env(safe-area-inset-bottom));border-radius:18px 18px 0 0;background:var(--bg);color:var(--ink);box-shadow:0 -10px 30px rgba(0,0,0,.25)}
#orSheet h3{font-family:"Barlow Condensed",sans-serif;font-size:28px;margin:0 90px 6px 0}
#orSheet .orsh-x{position:absolute;right:12px;top:12px;min-height:40px;padding:6px 12px;font-size:15px}
body.ornoscroll{overflow:hidden}
#subnav{display:flex;gap:6px;padding:0 max(16px,env(safe-area-inset-left)) 10px;overflow-x:auto;scrollbar-width:none}#subnav::-webkit-scrollbar{display:none}
#subnav[hidden]{display:none}
#subnav button{flex:none;min-height:38px;padding:5px 13px;border-radius:19px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.4);color:#fff;font-size:15px}
#subnav button[aria-current=page]{background:#fff;color:#10243d;border-color:#fff}
@media(max-width:440px){.bar .r1r>span{display:none}}
#admBtn{min-height:34px;padding:3px 10px;border-radius:17px;border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.14);color:#fff;font-size:15px}
`;
    document.head.appendChild(s);
  }

  // ------------------------------------------------------------ démarrage
  function init() {
    if (!A()) return;
    css();
    document.addEventListener('click', e => { const b = e.target.closest('[data-oa]'); if (b && !b.disabled) { e.preventDefault(); act(b); } });
    document.addEventListener('submit', e => { const f = e.target.closest('form[data-form]'); if (f && (f.id === 'orForm' || f.closest('#orSheet') || VIEWS.some(v => f.closest('#o-' + v)))) { e.preventDefault(); submit(f); } });
    document.addEventListener('change', e => { const el = e.target; if (el && el.dataset && el.dataset.oc) change(el); });
    document.addEventListener('focusout', () => { setTimeout(() => { if (render.later && !(document.activeElement && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) { render.later = false; render(); } }, 50); });
    $('admBtn') && $('admBtn').addEventListener('click', () => Nav() && Nav().show('admin'));
    A().on('data', soon); A().on('identity', () => { closeSheet(); U.jtab = 'jour'; soon(); });
    A().on('queue', soon);
    A().on('conflict', c => toast('Modifié entre-temps par quelqu’un d’autre : ' + c.conflicts.map(x => x.field).join(', ') + ' (sa version est conservée).'));
    A().on('error', list => toast('Un envoi en attente a été refusé : ' + list.map(x => x.error.message).join(' ; ')));
    if (window.AvzShared) window.AvzShared.on('data', soon);
    if (Cloud()) Cloud().on('state', soon);
    addEventListener('avz-view', soon); addEventListener('avz-day', soon);
    setInterval(tick, 30000); setTimeout(tick, 2000);
    setInterval(() => { if (current() === 'ou') A().refreshGps().catch(() => {}); }, 60000);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else setTimeout(init, 0);
  window.AvzOrgaUI = { render, closeSheet };
})();
