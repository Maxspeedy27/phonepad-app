// PhonePad web pad: icons and drawing, shared by the pad (pad.js) and the layout editor (editor.js).
'use strict';

(function () {
  const P = window.PhonePad;
  const { ACT } = P;

  // Line icons on a 24 x 24 grid, by button id. A button without one shows its label large.
  const HAND = 'M8 13V6.5a1.5 1.5 0 0 1 3 0V11V5a1.5 1.5 0 0 1 3 0v6V6.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6c-3 0-4-1.5-6.5-5.5a1.4 1.4 0 0 1 2.3-1.6L8 14';
  const ICONS = {
    esc: 'M5 7h14M5 12h14M5 17h14',
    map: 'M9 4 3.5 6.5v13L9 17l6 3 5.5-2.5v-13L15 7zM9 4v13M15 7v13',
    bag: 'M6 10a6 6 0 0 1 12 0v10H6zM9 4.5a3 3 0 0 1 6 0M9 14h6v3H9z',
    fireMode: 'M5 19h3v-8q0-3-1.5-5Q5 8 5 11zM10.5 19h3v-8q0-3-1.5-5q-1.5 2-1.5 5zM16 19h3v-8q0-3-1.5-5Q16 8 16 11z',
    freeLook: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
    leanLeft: 'M18 19v-4a7 7 0 0 0-7-7H5M9 4 5 8l4 4',
    leanRight: 'M6 19v-4a7 7 0 0 1 7-7h6M15 4l4 4-4 4',
    sprint: 'M14.5 2.7a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM13 8.5 10 14l4 3v4M10 14l-2 3H4.5M13 8.5 8.5 9 7 12M13 8.5l2.5 3H19',
    car: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M6.5 16v2.5M17.5 16v2.5',
    interact: HAND,
    ads: 'M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM12 2v6M12 16v6M2 12h6M16 12h6',
    reload: 'M19 12a7 7 0 1 1-2.5-5.4M17 2.5V7h-4.5',
    fire: 'M9 20h6v-9q0-5-3-8-3 3-3 8zM9 16.5h6',
    prone: 'M5 10.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM8.5 13.5l6.5 1h6M8.5 13.5 10 17H6.5',
    crouch: 'M13 3.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM12 9.5l-3 5h6v5M9 14.5l-2 5H4M12 9.5l4 2.5',
    jump: 'M12 17V4M7 9l5-5 5 5M6 21h12',
    exit: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
    horn: 'M4 10v4h3l7 4V6l-7 4zM17 9.5a4 4 0 0 1 0 5',
    boost: 'M6 12l6-6 6 6M6 18l6-6 6 6',
    brake: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM10 9v6M14 9v6',
    pad: 'M7 8h10a5 5 0 0 1 0 10q-1.5 0-3-2h-4q-1.5 2-3 2A5 5 0 0 1 7 8zM8 11v4M6 13h4M16 13h.01',
    hold: HAND,
    close: 'M7 7l10 10M17 7 7 17',
  };
  const paths = {};
  for (const id of Object.keys(ICONS)) paths[id] = new Path2D(ICONS[id]);

  /** Accent colours as r,g,b. */
  const THEMES = { orange: '236,122,60', red: '236,84,84', green: '64,180,124', blue: '76,146,255', violet: '158,120,255' };
  const FONT = '-apple-system, system-ui, sans-serif';
  const white = (a) => `rgba(255,255,255,${a})`;

  class Painter {
    constructor(canvas, safe) {
      this.canvas = canvas;
      this.safe = safe;
      this.ctx = canvas.getContext('2d');
      this.accent = THEMES.orange;
      this.labels = true;
      this.measure();
    }

    /** Fits the canvas to the window; rect is the part clear of the notch and the home indicator. */
    measure() {
      const dpr = window.devicePixelRatio || 1;
      this.canvas.width = Math.round(innerWidth * dpr);
      this.canvas.height = Math.round(innerHeight * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const r = this.safe.getBoundingClientRect();
      this.rect = { x: r.left, y: r.top, w: Math.max(1, r.width), h: Math.max(1, r.height) };
    }

    color(a) { return `rgba(${this.accent},${a})`; }

    clear() {
      this.ctx.globalAlpha = 1;
      this.ctx.fillStyle = '#0e1013';
      this.ctx.fillRect(0, 0, innerWidth, innerHeight);
    }

    text(t, x, y, size, alpha, weight = 500) {
      const c = this.ctx;
      c.font = `${weight} ${size}px ${FONT}`;
      c.fillStyle = white(alpha);
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(t, x, y);
    }

    circle(x, y, r) {
      this.ctx.beginPath();
      this.ctx.arc(x, y, r, 0, Math.PI * 2);
    }

    /** marked: an extra ring (the scope is up). */
    button(b, { on = false, marked = false } = {}) {
      const c = this.ctx, { rect } = this;
      const x = rect.x + b.cx * rect.w, y = rect.y + b.cy * rect.h;
      const r = b.radius;
      const strong = b.action === ACT.FIRE;
      c.globalAlpha = b.alpha;
      this.circle(x, y, r);
      c.fillStyle = on ? this.color(0.9) : strong ? this.color(0.22) : white(0.08);
      c.fill();
      c.lineWidth = marked ? 4 : 1.5;
      c.strokeStyle = marked ? this.color(1) : on ? white(0.9) : strong ? this.color(0.85) : white(0.26);
      c.stroke();

      const path = paths[b.id];
      if (!path) {
        this.text(b.label, x, y, r * 0.8, 0.95, 600);
      } else {
        const label = this.labels && r >= 20;
        const size = r * (label ? 0.88 : 1.1);
        c.save();
        c.translate(x - size / 2, y - size / 2 - (label ? r * 0.2 : 0));
        c.scale(size / 24, size / 24);
        c.lineWidth = 1.8;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.strokeStyle = white(0.95);
        c.stroke(path);
        c.restore();
        if (label) this.text(b.label, x, y + r * 0.56, Math.max(8, Math.min(12, r * 0.32)), 0.75, 600);
      }
      c.globalAlpha = 1;
    }

    /** origin: where the ring is, knob: -1..1 on each axis (up = +), held: a finger is on it. */
    stick(s, origin, knob, held) {
      const c = this.ctx, { x, y } = origin, r = s.radius;
      c.globalAlpha = s.alpha;
      this.circle(x, y, r);
      c.fillStyle = white(held ? 0.07 : 0.04);
      c.fill();
      c.lineWidth = 1.5;
      c.strokeStyle = white(held ? 0.45 : 0.22);
      c.stroke();
      // Small arrows for the four directions; the ones being pushed light up.
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const lit = held && knob.x * dx + knob.y * dy > 0.35;
        const px = x + dx * r * 0.8, py = y - dy * r * 0.8, a = r * 0.08;
        c.beginPath();
        c.moveTo(px - dy * a - dx * a, py - dx * a + dy * a);
        c.lineTo(px + dx * a * 0.6, py - dy * a * 0.6);
        c.lineTo(px + dy * a - dx * a, py + dx * a + dy * a);
        c.lineWidth = 2;
        c.lineCap = 'round';
        c.strokeStyle = lit ? this.color(1) : white(0.4);
        c.stroke();
      }
      this.circle(x + knob.x * r, y - knob.y * r, r * 0.4);
      c.fillStyle = held ? this.color(0.9) : white(0.14);
      c.fill();
      c.globalAlpha = 1;
    }

    /** A rounded note centred at (x, y), with a coloured dot when dot is given. */
    pill(t, x, y, dot) {
      const c = this.ctx, size = 12, h = 24, pad = 11, gap = dot ? 13 : 0;
      c.font = `500 ${size}px ${FONT}`;
      const w = c.measureText(t).width + pad * 2 + gap;
      const left = x - w / 2, top = y - h / 2, r = h / 2;
      c.beginPath();
      c.moveTo(left + r, top);
      c.arc(left + w - r, y, r, -Math.PI / 2, Math.PI / 2);
      c.arc(left + r, y, r, Math.PI / 2, Math.PI * 1.5);
      c.fillStyle = 'rgba(30,33,39,0.92)';
      c.fill();
      if (dot) { this.circle(left + pad + 3, y, 3.5); c.fillStyle = dot; c.fill(); }
      this.text(t, x + gap / 2, y, size, 0.85);
    }
  }

  window.PadDraw = { Painter, THEMES, ICONS };
})();
