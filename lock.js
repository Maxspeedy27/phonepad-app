// Unlocks the site. There is no "is the code right?" check to skip: the code is what decrypts the
// key, and everything else on this server is ciphertext. See gate/build.mjs in the main project.
'use strict';

(function () {
  if (window.top !== window.self) { document.documentElement.replaceChildren(); return; } // not inside other pages
  const $ = (id) => document.getElementById(id);
  const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const text = new TextEncoder();
  const lengthOfCode = 16;

  function say(t, bad) { $('msg').textContent = t; $('msg').className = bad ? 'bad' : ''; }
  async function get(url) {
    const r = await fetch(url);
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
  async function open(key, f, progress = () => {}) {
    const out = [];
    for (let i = 0; i < f.parts.length; i++) {
      const sealed = await (await get(f.parts[i].file)).arrayBuffer();
      out.push(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(f.parts[i].iv), additionalData: text.encode(`${f.name}|${i}|${f.parts.length}`) }, key, sealed));
      progress((i + 1) / f.parts.length);
    }
    return new Blob(out);
  }

  async function show(key, { pages, files }) {
    const plain = (p) => new TextDecoder().decode(bytes(pages[p].data));
    const urls = {};
    for (const p of Object.keys(pages)) {
      if (!/\.(html|css)$/.test(p)) urls[p] = URL.createObjectURL(new Blob([bytes(pages[p].data)], { type: pages[p].type }));
    }
    const css = plain('style.css').replace(/url\(([^)]+)\)/g, (m, u) => (urls[u] ? `url(${urls[u]})` : m));
    urls['style.css'] = URL.createObjectURL(new Blob([css], { type: 'text/css' }));

    const page = new DOMParser().parseFromString(plain('index.html'), 'text/html');
    const scripts = [...page.querySelectorAll('script')].map((s) => { s.remove(); return s.getAttribute('src'); });
    for (const e of page.querySelectorAll('link[rel=preload], meta')) e.remove();
    for (const a of ['src', 'href']) {
      for (const e of page.querySelectorAll(`[${a}]`)) if (urls[e.getAttribute(a)]) e.setAttribute(a, urls[e.getAttribute(a)]);
    }
    for (const b of page.querySelectorAll('[data-file]')) b.addEventListener('click', () => download(key, files[b.dataset.file], b));

    const style = page.querySelector('link[rel=stylesheet]');
    const styled = new Promise((done, fail) => { style.onload = done; style.onerror = fail; });
    document.querySelector('link[rel=stylesheet]').remove();
    document.title = page.title;
    document.body.replaceChildren();
    document.head.append(style);
    await styled;
    document.body.replaceWith(page.body);
    for (const s of scripts) {
      await new Promise((done, fail) => {
        const e = Object.assign(document.createElement('script'), { src: urls[s], onload: done, onerror: fail });
        document.body.append(e);
      });
    }
  }

  async function download(key, f, button) {
    if (button.getAttribute('aria-busy') === 'true') return;
    const note = button.querySelector('[data-size]'), before = note.textContent;
    button.setAttribute('aria-busy', 'true');
    note.textContent = '0%';
    try {
      const url = URL.createObjectURL(await open(key, f, (p) => { note.textContent = `${Math.round(p * 100)}%`; }));
      Object.assign(document.createElement('a'), { href: url, download: f.name }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      note.textContent = 'Saved';
    } catch (e) {
      note.textContent = 'Failed, try again';
    }
    button.removeAttribute('aria-busy');
    setTimeout(() => { note.textContent = before; }, 4000);
  }

  async function unlock(typed) {
    const code = typed.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== lengthOfCode) return say('The code has 16 letters and digits.', true);
    $('open').disabled = true;
    say('Checking the code…');
    let key = null;
    try {
      const info = await (await get('locks.json')).json();
      key = await contentKey(code, info);
      if (!key) { say('That code doesn\'t work. Check it, or ask for a new one.', true); }
      else {
        const site = JSON.parse(await (await open(key, info.bundle)).text());
        await show(key, site);
        return;
      }
    } catch (e) {
      const b = $('open');
      if (!b) throw e;
      say('Could not load the site. Check your connection and try again.', true);
    }
    $('open').disabled = false;
    $('code').focus();
  }

  if (!window.isSecureContext || !crypto.subtle) { say('Open this page over https in a current browser.', true); return; }
  $('form').addEventListener('submit', (e) => { e.preventDefault(); unlock($('code').value); });
  // A link can carry the code after the #; browsers never send that part to the server.
  // It is taken out of the address at once, so it isn't in view or bookmarked by accident.
  const linked = location.hash.slice(1);
  if (/^[A-Za-z0-9-]{16,19}$/.test(linked)) {
    history.replaceState(null, '', location.pathname);
    $('code').value = linked;
    unlock(linked);
  }
})();
