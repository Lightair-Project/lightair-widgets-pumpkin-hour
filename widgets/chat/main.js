// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Pumpkin Hour's theme (spooky level, accent, plates) and icons, shared by every widget.
var PH = (function () {
  var root = document.documentElement;
  function rgb(hex) {
    var h = String(hex || '#FF8A1F').replace('#', '').trim();
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    if (!/^[0-9a-f]{6}$/i.test(h)) return [255, 138, 31];
    return [0, 2, 4].map(function (i) { return parseInt(h.substr(i, 2), 16); });
  }
  function lum(c) {
    var f = function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  }
  function theme(f) {
    var acc = f.accent || '#FF8A1F';
    var eerie = f.spooky === 'eerie';
    var o = (f.plateOpacity == null ? 95 : +f.plateOpacity) / 100;
    o = Math.max(0.5, Math.min(1, isNaN(o) ? 0.95 : o));
    var s = ((+f.textSize) || 100) / 100;
    var set = function (k, v) { root.style.setProperty(k, v); };
    set('--acc', acc);
    set('--ink', lum(rgb(acc)) > 0.18 ? '#1A0F2E' : '#F6F1FF');
    set('--tag', eerie ? '#8EF0B0' : '#FFD54A');
    set('--glow', eerie ? '30px' : '0px');
    set('--glow-chat', eerie ? '22px' : '0px');
    set('--glowc', 'rgba(142,240,176,.28)');
    set('--plate', 'rgba(' + (eerie ? '14,8,26' : '36,21,64') + ',' + o.toFixed(2) + ')');
    set('--s', String(s));
    root.classList.toggle('eerie', eerie);
  }
  Kit.onFields(theme);

  function svg(w, h, vb, inner, extra) {
    return '<svg class="gl" width="' + w + '" height="' + h + '" viewBox="' + vb + '" aria-hidden="true"' + (extra || '') + '>' + inner + '</svg>';
  }

  // small glyphs, drawn in the dark ink, for the round chips of the event log
  var chips = {
    follow: svg(22, 22, '0 0 64 66', '<path fill="#1A0F2E" d="M32 4c-14 0-22 10-22 24v34l8-6 7 6 7-6 7 6 7-6 8 6V28C62 14 46 4 32 4z"/>'),
    sub: svg(22, 22, '0 0 70 70', '<path fill="#1A0F2E" d="M35 5l8.6 18.4 20.2 2.4-14.9 13.9 3.9 20L35 49.9 17.2 59.7l3.9-20L6.2 25.8l20.2-2.4z"/>'),
    paid: svg(22, 22, '0 0 68 44', '<g fill="#1A0F2E"><ellipse cx="34" cy="22" rx="18" ry="16"/><path d="M16 22L2 10v24zM52 22l14-12v24z"/></g>'),
    cheer: svg(22, 22, '0 0 64 64', '<path fill="#1A0F2E" d="M32 3l6 22 22 7-22 6-6 23-6-23-22-6 22-7z"/>'),
    raid: svg(22, 22, '0 0 70 70', '<path fill="none" stroke="#1A0F2E" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" d="M10 14l22 21-22 21M36 14l22 21-22 21"/>'),
    redeem: svg(22, 22, '0 0 60 64', '<path fill="#1A0F2E" d="M18 2h16v14l14 28a8 8 0 01-7 12H11a8 8 0 01-7-12l14-28z" transform="translate(2 4)"/><path d="M14 40h30" stroke="var(--acc)" stroke-width="4"/>')
  };
  function chip(k) { return chips[k] || chips.follow; }

  // the big pumpkin badge of the alert card, with the glyph of its kind in the middle
  var glyphs = {
    follow: '<g transform="translate(-30 -34) scale(.94)"><path d="M32 4c-14 0-22 10-22 24v32l8-6 7 6 7-6 7 6 7-6 8 6V28C62 14 46 4 32 4z"/><circle cx="23" cy="26" r="4" fill="var(--acc)"/><circle cx="41" cy="26" r="4" fill="var(--acc)"/><path d="M24 38q8 7 16 0" stroke="var(--acc)" stroke-width="3" fill="none" stroke-linecap="round"/></g>',
    sub: '<g transform="translate(-36 -26) scale(1.1)"><path d="M33 8c-3 6-5 6-10 6-8 0-16 4-20 12 8-2 12 0 14 4 2-6 6-8 10-6 0 6 2 12 6 18 4-6 6-12 6-18 4-2 8 0 10 6 2-4 6-6 14-4C58 18 50 14 42 14c-5 0-7 0-9-6z" transform="translate(0 4)"/></g>',
    paid: '<g transform="translate(-34 -22)"><ellipse cx="34" cy="22" rx="18" ry="16"/><path d="M16 22L2 10v24zM52 22l14-12v24z"/><path d="M26 10q8 12 0 24M42 10q-8 12 0 24" stroke="var(--acc)" stroke-width="3" fill="none"/></g>',
    cheer: '<g transform="translate(-30 -32)"><path d="M12 22l14 4 6-8 6 8 14-4-6 14 6 14-14-2-6 8-6-8-14 2 6-14z" transform="scale(.9) translate(2 0)"/><circle cx="32" cy="32" r="3" fill="var(--acc)"/></g>',
    raid: '<g transform="translate(-34 -38)"><path d="M34 2L22 28H8l-4 12h60l-4-12H46z" transform="translate(0 6)"/><rect x="18" y="46" width="32" height="8" rx="3" transform="translate(0 6)" fill="#1A0F2E"/></g>',
    redeem: '<g transform="translate(-26 -36)"><path d="M18 2h16v14l14 28a8 8 0 01-7 12H11a8 8 0 01-7-12l14-28z" transform="scale(.92) translate(2 6)"/><path d="M12 38h28" stroke="var(--acc)" stroke-width="4"/></g>'
  };
  function badge(k) {
    return '<svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">' +
      '<path d="M72 22c0-12 6-18 16-20l3 7c-6 2-8 6-8 14z" fill="#5FA05A"/>' +
      '<ellipse cx="75" cy="84" rx="62" ry="54" fill="var(--acc)"/>' +
      '<path d="M75 30c-24 14-24 94 0 108M44 38c-22 18-20 78 2 96M106 38c22 18 20 78-2 96" fill="none" stroke="#0E081A" stroke-opacity=".22" stroke-width="5" stroke-linecap="round"/>' +
      '<g fill="#1A0F2E" transform="translate(75 84)">' + (glyphs[k] || glyphs.follow) + '</g></svg>';
  }

  // role badges beside a chat name
  var roles = {
    host: '<svg class="rb" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><ellipse cx="10" cy="11" rx="8" ry="7" fill="#FF8A1F"/><rect x="9" y="1" width="3" height="5" rx="1" fill="#5FA05A"/></svg>',
    mod: '<svg class="rb" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V4z" fill="#8EF0B0"/></svg>',
    sub: '<svg class="rb" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 1.5l2.5 5.5 6 .7-4.4 4.1 1.2 5.9L10 14.7l-5.3 3 1.2-5.9L1.5 7.7l6-.7z" fill="#FFD54A"/></svg>',
    vip: '<svg class="rb" width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2l7 8-7 8-7-8z" fill="#FF9DB3"/></svg>'
  };
  function role(b) { return roles[b] || ''; }

  // names that read on the violet plates
  var palette = ['#FFB257', '#8EF0B0', '#B8A2FF', '#FF9DB3', '#FFD54A'];
  function nameColour(n) {
    var h = 0, str = String(n || '');
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
    return palette[h % palette.length];
  }

  function monthsOf(text) {
    var m = /(\d+)\s*months?/i.exec(String(text || ''));
    return m ? parseInt(m[1], 10) : 0;
  }

  // the little ghost of the countdown, smiling (cute) or hollow-eyed (eerie)
  function ghost(w, h) {
    return '<svg width="' + w + '" height="' + h + '" viewBox="0 0 64 66" aria-hidden="true">' +
      '<path d="M32 4c-14 0-22 10-22 24v34l8-6 7 6 7-6 7 6 7-6 8 6V28C62 14 46 4 32 4z" fill="#F6F1FF"/>' +
      '<g class="gh-cute"><circle cx="23" cy="28" r="4" fill="#1A0F2E"/><circle cx="41" cy="28" r="4" fill="#1A0F2E"/><path d="M24 40q8 8 16 0" stroke="#1A0F2E" stroke-width="3.5" fill="none" stroke-linecap="round"/><circle cx="17" cy="38" r="4" fill="#FF9DB3" opacity=".7"/><circle cx="47" cy="38" r="4" fill="#FF9DB3" opacity=".7"/></g>' +
      '<g class="gh-eerie"><ellipse cx="23" cy="28" rx="4.5" ry="6.5" fill="#0E081A"/><ellipse cx="41" cy="28" rx="4.5" ry="6.5" fill="#0E081A"/><ellipse cx="32" cy="45" rx="5" ry="7" fill="#0E081A"/></g></svg>';
  }

  return { chip: chip, badge: badge, role: role, nameColour: nameColour, monthsOf: monthsOf, ghost: ghost };
})();

// Pumpkin Hour chat: a bubble per message, newest at the bottom, the broadcaster's outlined in
// the accent, role badges, emotes and deletions.
var list = document.getElementById('list');
var allMsgs = [];

function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  var nm = Kit.name(e).toLowerCase(), lg = (e.user.login || '').toLowerCase();
  return hidden.indexOf(nm) < 0 && hidden.indexOf(lg) < 0;
}

function row(e, f) {
  var d = document.createElement('div');
  var b = Kit.badge(e);
  d.className = 'msg' + (b === 'host' ? ' bc' : '');
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id || '';
  var pre = '';
  if (f.showPlatform !== false && e.platform) pre += '<img class="pf" alt="" src="' + Kit.icon(e.platform) + '">';
  if (f.showBadges !== false && b) pre += PH.role(b);
  var name = Kit.name(e);
  var colour = f.ownColours && e.user.color ? Kit.esc(e.user.color) : PH.nameColour(name);
  d.innerHTML = pre + '<span class="nm" style="color:' + colour + '">' + Kit.esc(name) + '</span> ' + Kit.message(e, '30px');
  return d;
}

// the column grows from the bottom, so drop the oldest while it no longer fits
function fit(max) {
  while (list.children.length > max) list.removeChild(list.firstChild);
  var room = document.documentElement.clientHeight - 20;
  while (list.children.length > 1 && list.offsetHeight > room) list.removeChild(list.firstChild);
}

function addDom(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = row(e, f);
  if (animate) d.classList.add('new');
  list.appendChild(d);
  fit(Math.max(1, +f.maxMessages || 7));
  var life = +f.lifetime || 0;
  if (life > 0) {
    setTimeout(function () {
      d.classList.add('gone');
      setTimeout(function () { if (d.parentNode) d.remove(); }, 350);
    }, life * 1000);
  }
}

function rebuild() {
  var f = Kit.fields();
  if (+f.lifetime > 0) return;
  list.innerHTML = '';
  var max = Math.max(1, +f.maxMessages || 7);
  allMsgs.filter(function (e) { return shown(e, f); }).slice(-max).forEach(function (e) { list.appendChild(row(e, f)); });
  fit(max);
}

function removeDeleted(e) {
  var k = e.kind || {};
  allMsgs = allMsgs.filter(function (x) {
    return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
  });
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
}

lightair.on('load', function (api) {
  allMsgs = (api.recents || []).filter(function (e) { return Kit.kind(e) === 'message'; });
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) rebuild();
});

lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') { removeDeleted(e); return; }
  if (Kit.kind(e) === 'message') {
    allMsgs.push(e);
    if (allMsgs.length > 100) allMsgs.shift();
    addDom(e, true);
  }
});

Kit.onFields(rebuild);
