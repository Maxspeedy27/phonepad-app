// PhonePad web pad: everything that is not drawing or touch handling.
// A port of the Android app's Protocol.kt, PadState.kt, PadLayout.kt, TapGesture.kt and LinkStats.kt.
// Plain script, so it runs on a page served over http from the PC (no modules, no build step),
// and loads in Node for the tests in ../webtest.
'use strict';

(function (root) {
  // ---- SHA-256 and HMAC. Safari only offers crypto.subtle on https pages, and this page is
  // served over http from the PC, so the hash is done here.

  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const W = new Uint32Array(64);
  const ror = (x, n) => (x >>> n) | (x << (32 - n));

  function sha256(msg) {
    const len = msg.length;
    const padded = ((len + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(padded);
    buf.set(msg);
    buf[len] = 0x80;
    const dv = new DataView(buf.buffer);
    dv.setUint32(padded - 8, Math.floor(len / 0x20000000));
    dv.setUint32(padded - 4, (len << 3) >>> 0);
    const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    for (let off = 0; off < padded; off += 64) {
      for (let i = 0; i < 16; i++) W[i] = dv.getUint32(off + i * 4);
      for (let i = 16; i < 64; i++) {
        const a = W[i - 15], b = W[i - 2];
        W[i] = (W[i - 16] + (ror(a, 7) ^ ror(a, 18) ^ (a >>> 3)) + W[i - 7] + (ror(b, 17) ^ ror(b, 19) ^ (b >>> 10))) >>> 0;
      }
      let a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (let i = 0; i < 64; i++) {
        const t1 = (h + (ror(e, 6) ^ ror(e, 11) ^ ror(e, 25)) + ((e & f) ^ (~e & g)) + K[i] + W[i]) >>> 0;
        const t2 = ((ror(a, 2) ^ ror(a, 13) ^ ror(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
    }
    const out = new Uint8Array(32);
    const odv = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) odv.setUint32(i * 4, H[i]);
    return out;
  }

  function hmacSha256(key, msg) {
    let k = key.length > 64 ? sha256(key) : key;
    const inner = new Uint8Array(64 + msg.length);
    const outer = new Uint8Array(64 + 32);
    for (let i = 0; i < 64; i++) {
      const b = i < k.length ? k[i] : 0;
      inner[i] = b ^ 0x36;
      outer[i] = b ^ 0x5c;
    }
    inner.set(msg, 64);
    outer.set(sha256(inner), 64);
    return sha256(outer);
  }

  // ---- Frames and replies (see the README for the byte layout).

  const ACT = {
    FIRE: 0, ADS: 1, JUMP: 2, CROUCH: 3, PRONE: 4, RELOAD: 5, INTERACT: 6, SPRINT: 7,
    LEAN_LEFT: 8, LEAN_RIGHT: 9, WEAPON1: 10, WEAPON2: 11, PISTOL: 12, MELEE: 13, THROWABLE: 14,
    FIRE_MODE: 15, FREE_LOOK: 16, INVENTORY: 17, MAP: 18, ESCAPE: 19, NONE: -1,
  };
  const MODE = { FOOT: 0, VEHICLE: 1, MENU: 2 };
  const bit = (action) => (action < 0 ? 0 : (1 << action) >>> 0);

  /** Uppercase letters and digits only, the same rule the receiver uses. */
  const normalizeCode = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

  /** The HMAC key for a pairing code: its normalized ASCII bytes. */
  function keyFromCode(code) {
    const s = normalizeCode(code);
    const k = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) k[i] = s.charCodeAt(i);
    return k;
  }

  /** The 36-byte frame: header, input, then the first 8 bytes of HMAC-SHA256 over bytes 0..27. */
  function encodeFrame(key, s, session, seq) {
    const b = new Uint8Array(36);
    const dv = new DataView(b.buffer);
    dv.setUint8(0, 1);
    dv.setUint8(1, s.mode);
    dv.setUint16(2, 0, true);
    dv.setUint32(4, session >>> 0, true);
    dv.setUint32(8, seq >>> 0, true);
    dv.setUint32(12, s.buttons >>> 0, true);
    dv.setInt16(16, s.moveX, true);
    dv.setInt16(18, s.moveY, true);
    dv.setInt32(20, s.lookX, true);
    dv.setInt32(24, s.lookY, true);
    b.set(hmacSha256(key, b.subarray(0, 28)).subarray(0, 8), 28);
    return b;
  }

  /** The receiver's 24-byte reply, or null if it is not one signed with this key. */
  function decodeReply(key, b) {
    if (b.length !== 24 || b[0] !== 1 || b[1] !== 0x80) return null;
    const tag = hmacSha256(key, b.subarray(0, 16));
    let diff = 0;
    for (let i = 0; i < 8; i++) diff |= tag[i] ^ b[16 + i];
    if (diff !== 0) return null;
    const dv = new DataView(b.buffer, b.byteOffset, 24);
    return { session: dv.getUint32(4, true), seq: dv.getUint32(8, true), receiverMicros: dv.getUint16(2, true) };
  }

  // ---- The input the next frame carries.

  class PadState {
    constructor() {
      this.mode = MODE.FOOT;
      this.buttons = 0;
      this.moveX = 0;
      this.moveY = 0;
      this.lookX = 0;
      this.lookY = 0;
      // Fractions of a mouse count not yet sent, so slow finger movement still adds up.
      this.restX = 0;
      this.restY = 0;
      // A short press on top of the held buttons, for trackpad clicks.
      this.pulseMask = 0;
      this.pulseUntil = 0;
    }

    /** Stick position, each axis -1..1 with up = +. Values outside the unit circle are pulled onto it. */
    setMove(x, y) {
      const len = Math.hypot(x, y);
      const scale = len > 1 ? 1 / len : 1;
      const axis = (v) => Math.trunc(Math.max(-1, Math.min(1, v)) * 32767);
      this.moveX = axis(x * scale);
      this.moveY = axis(y * scale);
    }

    /** Adds look movement in mouse counts (right = +, down = +). Totals wrap like the receiver's int math. */
    addLook(dx, dy) {
      this.restX += dx;
      this.restY += dy;
      const wx = Math.trunc(this.restX);
      const wy = Math.trunc(this.restY);
      this.restX -= wx;
      this.restY -= wy;
      this.lookX = (this.lookX + wx) | 0;
      this.lookY = (this.lookY + wy) | 0;
    }

    pulse(mask, untilMs) {
      this.pulseMask = mask;
      this.pulseUntil = untilMs;
    }

    /** Lets go of every button and centres the stick. Look totals are kept: they are positions, not presses. */
    releaseAll() {
      this.buttons = 0;
      this.pulseMask = 0;
      this.moveX = 0;
      this.moveY = 0;
    }

    snapshot(nowMs) {
      const held = nowMs < this.pulseUntil ? (this.buttons | this.pulseMask) >>> 0 : this.buttons;
      return { mode: this.mode, buttons: held, moveX: this.moveX, moveY: this.moveY, lookX: this.lookX, lookY: this.lookY };
    }
  }

  // ---- Layouts: the same buttons as the apps, sizes in CSS pixels (which match points and dp).

  const B = (id, action, label, cx, cy, radius, opts = {}) => Object.assign({ id, action, label, cx, cy, radius }, opts);
  const menuKeys = () => [
    B('esc', ACT.ESCAPE, 'Esc', 0.05, 0.11, 22, { menuKey: true }),
    B('map', ACT.MAP, 'Map', 0.135, 0.11, 22, { menuKey: true }),
    B('bag', ACT.INVENTORY, 'Bag', 0.22, 0.11, 22, { menuKey: true }),
  ];
  const BACK = -2;
  const LAYOUTS = {
    [MODE.FOOT]: menuKeys().concat([
      B('fireMode', ACT.FIRE_MODE, 'Mode', 0.31, 0.11, 22),
      B('weapon1', ACT.WEAPON1, '1', 0.395, 0.11, 22),
      B('weapon2', ACT.WEAPON2, '2', 0.48, 0.11, 22),
      B('pistol', ACT.PISTOL, '3', 0.565, 0.11, 22),
      B('melee', ACT.MELEE, '4', 0.65, 0.11, 22),
      B('throwable', ACT.THROWABLE, '5', 0.735, 0.11, 22),
      B('freeLook', ACT.FREE_LOOK, 'Eye', 0.94, 0.13, 26, { aims: true }),
      B('leanLeft', ACT.LEAN_LEFT, 'Q', 0.05, 0.36, 24),
      B('leanRight', ACT.LEAN_RIGHT, 'E', 0.14, 0.36, 24),
      B('sprint', ACT.SPRINT, 'Run', 0.24, 0.36, 24, { latch: true }),
      B('car', ACT.NONE, 'Car', 0.33, 0.36, 24, { goTo: MODE.VEHICLE }),
      B('interact', ACT.INTERACT, 'F', 0.73, 0.40, 26),
      B('ads', ACT.ADS, 'ADS', 0.94, 0.40, 30, { gyro: true }),
      B('reload', ACT.RELOAD, 'R', 0.73, 0.64, 26),
      B('fire', ACT.FIRE, 'Fire', 0.86, 0.62, 44, { aims: true, gyro: true }),
      B('prone', ACT.PRONE, 'Prone', 0.73, 0.89, 26),
      B('crouch', ACT.CROUCH, 'Crouch', 0.83, 0.89, 26),
      B('jump', ACT.JUMP, 'Jump', 0.94, 0.86, 30),
    ]),
    // PUBG's vehicle keys are the on-foot keys, so these buttons send the same action bits.
    [MODE.VEHICLE]: menuKeys().concat([
      B('exit', ACT.INTERACT, 'Exit F', 0.70, 0.40, 28, { goTo: MODE.FOOT }),
      B('horn', ACT.FIRE, 'Horn', 0.72, 0.86, 28),
      B('boost', ACT.SPRINT, 'Boost', 0.86, 0.62, 40),
      B('brake', ACT.JUMP, 'Brake', 0.94, 0.86, 30),
    ]),
    // Everything that is not a button is a trackpad: tap = left click, two-finger tap = right click.
    [MODE.MENU]: menuKeys().concat([
      B('pad', ACT.NONE, 'Pad', 0.94, 0.13, 26, { goTo: BACK }),
      B('hold', ACT.FIRE, 'Hold', 0.94, 0.86, 30),
    ]),
  };
  /** Leaves the pad (there is no back button on an iPhone). Held, so a tap mid-fight doesn't close it. */
  const CLOSE = B('close', ACT.NONE, 'Hold', 0.84, 0.11, 18);
  const CLOSE_HOLD_MS = 600;
  const STICK_ZONE = 0.45;
  const STICK_RADIUS = 60;
  const SLOP = 1.15;
  const MIN_RADIUS = 16, MAX_RADIUS = 90, MIN_ALPHA = 0.15;
  /** Where the move stick rests. A floating stick jumps to the thumb; a fixed one stays here. */
  const STICK = B('stick', ACT.NONE, 'Stick', 0.2, 0.7, STICK_RADIUS);

  // ---- The player's own layout: { mode: { button id: { cx, cy, radius, alpha, hidden } } }.
  // Only looks and places are stored; what a button does always comes from the code above.

  function customised(b, saved) {
    const s = saved && typeof saved === 'object' ? saved : {};
    const num = (v, lo, hi, fallback) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : fallback);
    return Object.assign({}, b, {
      cx: num(s.cx, 0, 1, b.cx),
      cy: num(s.cy, 0, 1, b.cy),
      radius: num(s.radius, MIN_RADIUS, MAX_RADIUS, b.radius),
      alpha: num(s.alpha, MIN_ALPHA, 1, 1),
      // The way out of the pad can't be hidden.
      hidden: s.hidden === true && b.id !== 'close' && b.id !== 'stick',
    });
  }
  /** Every button of a layout with the player's changes, hidden ones included (marked hidden). */
  function buildLayout(mode, custom) {
    const m = (custom && custom[mode]) || {};
    return LAYOUTS[mode].concat([CLOSE]).map((b) => customised(b, m[b.id]));
  }
  function buildStick(mode, custom) { return customised(STICK, ((custom && custom[mode]) || {}).stick); }
  /** The centre nearest to (x, y) that keeps a whole button on a pad of w x h, as fractions. */
  function keepInside(x, y, radius, w, h) {
    const fit = (v, size) => (size <= radius * 2 ? size / 2 : Math.max(radius, Math.min(size - radius, v)));
    return { cx: fit(x, w) / w, cy: fit(y, h) / h };
  }

  /** The button under (x, y), or null; when touch areas overlap, the nearer centre (relative to size) wins. */
  function buttonAt(buttons, x, y, width, height) {
    let best = null, bestRatio = Infinity;
    for (const b of buttons) {
      const ratio = Math.hypot(x - b.cx * width, y - b.cy * height) / b.radius;
      if (ratio <= SLOP && ratio < bestRatio) { best = b; bestRatio = ratio; }
    }
    return best;
  }

  /** Stick output for a finger (dx, dy) from where it touched down: each axis -1..1, up = +. */
  function stickValue(dx, dy, radius = STICK_RADIUS) {
    const len = Math.hypot(dx, dy);
    const scale = len > radius ? 1 / len : 1 / radius;
    return { x: dx * scale, y: -dy * scale };
  }

  /** Which layout shows. Changes only from the player's own taps, never from anything read from the game. */
  function modeState(layout = MODE.FOOT, returnTo = MODE.FOOT, opener = ACT.NONE) {
    return { layout, returnTo, opener };
  }
  function afterTap(m, b) {
    const back = () => modeState(m.returnTo, m.returnTo);
    if (b.menuKey && m.layout !== MODE.MENU) return modeState(MODE.MENU, m.layout, b.action);
    // Esc closes any game screen; Tab or M closes its own screen and swaps to the other one.
    if (b.menuKey) return b.action === m.opener || b.action === ACT.ESCAPE ? back() : modeState(m.layout, m.returnTo, b.action);
    if (b.goTo === BACK) return back();
    if (b.goTo !== undefined) return modeState(b.goTo, b.goTo);
    return m;
  }

  /** Tells taps from drags on the menu trackpad: one finger = left click, two = right click. */
  class TapGesture {
    constructor(slop, maxMs = TapGesture.MAX_MS) {
      this.slop = slop;
      this.maxMs = maxMs;
      this.start = 0;
      this.down = 0;
      this.most = 0;
      this.spoiled = false;
    }
    fingerDown(now) {
      if (this.down === 0) { this.start = now; this.most = 0; this.spoiled = false; }
      this.down++;
      this.most = Math.max(this.most, this.down);
    }
    fingerMoved(distance) { if (distance > this.slop) this.spoiled = true; }
    fingerUp(now) {
      if (this.down === 0) return ACT.NONE;
      this.down--;
      if (this.down > 0 || this.spoiled || now - this.start > this.maxMs) return ACT.NONE;
      return this.most === 1 ? ACT.FIRE : this.most === 2 ? ACT.ADS : ACT.NONE;
    }
    cancel() { this.down = 0; this.spoiled = true; }
  }
  TapGesture.MAX_MS = 250;

  // ---- Gyro aim.

  /**
   * Gyro rates around the phone's own x and y axes (counter-clockwise positive) -> look rates on
   * screen, in the same unit. angle is how far the phone is turned counter-clockwise, in degrees
   * (window.orientation). Same mapping as GyroAim.kt and GyroMath in the iPhone app.
   */
  function screenRates(angle, wx, wy) {
    const a = ((angle % 360) + 360) % 360;
    const [up, right] = a === 90 ? [wx, -wy] : a === 180 ? [-wy, -wx] : a === 270 ? [-wx, wy] : [wy, wx];
    return { right: -up, down: -right };
  }

  // ---- The status line.

  class LinkStats {
    constructor() { this.roundTrips = []; this.micros = []; this.last = null; }
    record(roundTripMs, receiverMicros, now) { this.roundTrips.push(roundTripMs); this.micros.push(receiverMicros); this.last = now; }
    take() {
      const median = (v) => (v.length ? v.slice().sort((a, b) => a - b)[v.length >> 1] : 0);
      const s = { replies: this.roundTrips.length, roundTripMs: median(this.roundTrips), receiverMicros: median(this.micros), lastReply: this.last };
      this.roundTrips = [];
      this.micros = [];
      return s;
    }
  }

  function statusLine(target, framesSent, sendError, s, now) {
    if (framesSent === 0) return `Can't reach the PC at ${target}: ${sendError || 'connecting…'}`;
    if (s.replies > 0) return `PC connected over Wi-Fi · round trip ${s.roundTripMs.toFixed(1)} ms · PC ${s.receiverMicros} µs`;
    if (s.lastReply === null) return `Sending to ${target} · no answer yet: check the pairing code`;
    return `No answer from the PC for ${Math.floor((now - s.lastReply) / 1000)} s: check the receiver`;
  }

  const api = {
    sha256, hmacSha256, ACT, MODE, bit, normalizeCode, keyFromCode, encodeFrame, decodeReply, PadState,
    LAYOUTS, CLOSE, CLOSE_HOLD_MS, STICK_ZONE, STICK_RADIUS, BACK, MIN_RADIUS, MAX_RADIUS, MIN_ALPHA, buildLayout, buildStick, keepInside, buttonAt, stickValue, modeState, afterTap,
    TapGesture, screenRates, LinkStats, statusLine,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PhonePad = api;
})(typeof window !== 'undefined' ? window : globalThis);
