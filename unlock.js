// The downloads are encrypted, and the access code is what decrypts them. There is no "is the code
// right?" check to skip. gate/build.mjs in the main project makes the encrypted files.
'use strict';

(function () {
  const $ = (id) => document.getElementById(id);
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const text = new TextEncoder();
  const buttons = [...document.querySelectorAll('[data-file]')];
  let key = null, files = null, waiting = null, busy = false;

  function say(t, bad) { $('code-msg').textContent = t; $('code-msg').classList.toggle('bad', !!bad); }
  async function get(url, cache) {
    const r = await fetch(url, { cache });
    if (!r.ok) throw new Error(`network ${r.status}`);
    return r;
  }

  async function contentKey(code, info) {
    const base = await crypto.subtle.importKey('raw', text.encode(code), 'PBKDF2', false, ['deriveKey']);
    for (const l of info.locks) {
      const wrap = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: bytes(l.salt), iterations: info.iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      let raw;
      try { raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(l.iv) }, wrap, bytes(l.key)); }
      catch (e) { continue; } // not this code's lock
      return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    }
    return null;
  }

  /** Fetches and decrypts one file. A changed, missing or swapped chunk makes decrypt throw. */
  async function open(k, f, progress = () => {}) {
    const out = [];
    for (let i = 0; i < f.parts.length; i++) {
      const sealed = await (await get(f.parts[i].file)).arrayBuffer();
      out.push(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(f.parts[i].iv), additionalData: text.encode(`${f.name}|${i}|${f.parts.length}`) }, k, sealed));
      progress((i + 1) / f.parts.length);
    }
    return new Blob(out);
  }

  async function download(b) {
    if (b.getAttribute('aria-busy') === 'true') return;
    const f = files[b.dataset.file], note = b.querySelector('[data-size]'), before = note.textContent;
    b.setAttribute('aria-busy', 'true');
    note.textContent = '0%';
    try {
      const url = URL.createObjectURL(await open(key, f, (p) => { note.textContent = `${Math.round(p * 100)}%`; }));
      Object.assign(document.createElement('a'), { href: url, download: f.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      note.textContent = 'Saved';
    } catch (e) {
      note.textContent = 'Failed, try again';
    }
    b.removeAttribute('aria-busy');
    setTimeout(() => { note.textContent = before; }, 4000);
  }

  async function unlock(typed) {
    if (busy || key) return;
    const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 16) { say('The code has 16 letters and digits.', true); return; }
    busy = $('code-open').disabled = true;
    say('Checking the code…');
    try {
      const info = await (await get('locks.json', 'no-cache')).json();
      const k = await contentKey(code, info);
      if (!k) say('That code doesn\'t work. Check it, or ask for a new one.', true);
      else {
        files = JSON.parse(await (await open(k, info.list)).text());
        key = k;
        $('code').value = '';
        $('code-row').hidden = true;
        $('download').classList.add('open');
        say(waiting ? 'Unlocked. Your download is starting.' : 'Unlocked. Pick a file.');
        if (waiting) download(waiting);
      }
    } catch (e) {
      say('Could not check the code. Reload the page and try again.', true);
    }
    busy = $('code-open').disabled = false;
  }

  for (const b of buttons) b.addEventListener('click', () => {
    if (key) { download(b); return; }
    waiting = b; // starts by itself once the code is in
    say(`Enter your access code to download ${b.querySelector('strong').textContent}.`);
    $('code').focus();
  });

  if (!window.isSecureContext || !crypto.subtle) { say('To download, open this page over https in a current browser.', true); return; }
  $('code-form').addEventListener('submit', (e) => { e.preventDefault(); unlock($('code').value); });
  // A link can carry the code after the #; browsers never send that part to the server.
  // It is taken out of the address at once, so it isn't in view or bookmarked by accident.
  const linked = location.hash.slice(1);
  if (/^([A-Za-z0-9]{4}-){3}[A-Za-z0-9]{4}$/.test(linked)) {
    history.replaceState(null, '', location.pathname);
    $('download').scrollIntoView({ behavior: 'instant' });
    unlock(linked);
  }
})();
