(function (root) {
  'use strict';

  var MODES = {
    normal: { delay: 0.0666, loop: 6, loopExtra: 2, speed: 1, quickStopSpeed: 1 },
    quick: { delay: 0.0666, loop: 1, loopExtra: 0, speed: 1.5, quickStopSpeed: 1 }
  };
  var LINE_LOOPS = 3, LINE_AWAIT = 3;
  var BLEND = ['source-over', 'lighter', 'multiply', 'screen'];
  var recent = [];

  function paylines(C, R) {
    var out = [], seen = {}, rows = [], mid = Math.floor((R - 1) / 2);
    var add = function (f) {
      var line = [];
      for (var c = 0; c < C; c++) line.push(Math.max(0, Math.min(R - 1, Math.round(f(c, C > 1 ? c / (C - 1) : 0)))));
      var k = line.join(',');
      if (!seen[k]) { seen[k] = true; out.push(line); }
    };
    for (var r = 0; r < R; r++) rows.push(r);
    rows.sort(function (a, b) { return Math.abs(a - mid) - Math.abs(b - mid) || a - b; });
    rows.forEach(function (r) { add(function () { return r; }); });
    if (R > 1 && C > 2) {
      add(function (c, u) { return (R - 1) * (1 - Math.abs(2 * u - 1)); });
      add(function (c, u) { return (R - 1) * Math.abs(2 * u - 1); });
      add(function (c, u) { return u * (R - 1); });
      add(function (c, u) { return (1 - u) * (R - 1); });
      rows.forEach(function (a) { rows.forEach(function (b) { if (a !== b) add(function (c) { return c === 0 || c === C - 1 ? a : b; }); }); });
    }
    return out;
  }

  function drawable(img) { return !!img && (img instanceof HTMLCanvasElement || img instanceof ImageBitmap || img instanceof HTMLImageElement); }

  var Tex = null;
  function texClass(spine) {
    if (!Tex) Tex = class extends spine.Texture { setFilters() {} setWraps() {} dispose() {} };
    return Tex;
  }
  function loadData(spine, sp) {
    var T = texClass(spine);
    var atlas = new spine.TextureAtlas(sp.atlasText);
    atlas.pages.forEach(function (p) { p.setTexture(new T((sp.images && sp.images[p.name]) || { width: p.width || 1, height: p.height || 1 })); });
    return new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(sp.jsonText);
  }
  function tick(spine, sk, st, dt) {
    st.update(dt);
    st.apply(sk);
    sk.updateWorldTransform(spine.Physics ? spine.Physics.update : undefined);
  }

  function blurOf(cache, img) {
    if (cache.has(img)) return cache.get(img);
    var sp = Math.round(0.16 * img.height);
    var c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height + 2 * sp;
    var x = c.getContext('2d');
    x.globalAlpha = 0.3;
    for (var k = -3; k <= 3; k++) x.drawImage(img, 0, sp + k * sp / 3);
    var out = { canvas: c, pad: sp };
    cache.set(img, out);
    return out;
  }

  function run(o) {
    var spine = o.spine, g = o.geometry, mode = MODES[o.quick ? 'quick' : 'normal'];
    var rowSp = o.spines.filter(function (s) { return /^animation_reel_\d+_rows$/.test(s.name); })[0];
    if (!rowSp) throw new Error('немає спайна animation_reel_' + g.R + '_rows');
    var rowData = loadData(spine, rowSp);
    if (!rowData.findAnimation('spin_start')) rowData.animations.push(new spine.Animation('spin_start', [], 0));
    ['spin_loop', 'spin_stop'].forEach(function (n) { if (!rowData.findAnimation(n)) throw new Error(rowSp.name + ' без анімації ' + n); });
    var symData = {};
    o.spines.forEach(function (s) { var m = /^animation_symbol_(.+)$/.exec(s.name); if (m && o.symbols.indexOf(m[1]) !== -1) symData[m[1]] = loadData(spine, s); });
    var pick = function () { return o.symbols[Math.floor(Math.random() * o.symbols.length)]; };

    var lines = paylines(g.C, g.R), minLen = Math.min(3, g.C);
    var special = function (n) { return /scatter|bonus|blank/.test(n); };
    var wild = function (n) { return /wild/.test(n); };
    var any = function (list) { return list[Math.floor(Math.random() * list.length)]; };
    var final = [];
    for (var c = 0; c < g.C; c++) { final.push([]); for (var r = 0; r < g.R; r++) final[c].push(pick()); }

    function plant() {
      var pays = o.symbols.filter(function (n) { return !special(n) && !wild(n); });
      if (!pays.length || !lines.length) return;
      var roll = Math.random(), want = Math.min(lines.length, roll < 0.5 ? 1 : roll < 0.8 ? 2 : 3);
      var fixed = {}, used = [], taken = [];
      for (var tries = 0; tries < 60 && used.length < want; tries++) {
        var line = any(lines);
        if (taken.indexOf(line) !== -1) continue;
        var fresh = pays.filter(function (n) { return used.indexOf(n) === -1 && recent.indexOf(n) === -1; });
        if (!fresh.length) fresh = pays.filter(function (n) { return used.indexOf(n) === -1; });
        var sym = any(fresh.length ? fresh : pays);
        var len = minLen + Math.floor(Math.pow(Math.random(), 2) * (g.C - minLen + 1));
        var ok = true;
        for (var c = 0; c < len; c++) { var f = fixed[c + ':' + line[c]]; if (f && f !== sym) ok = false; }
        if (!ok) continue;
        for (c = 0; c < len; c++) { fixed[c + ':' + line[c]] = sym; final[c][line[c]] = sym; }
        var next = len + ':' + line[len], others = o.symbols.filter(function (n) { return n !== sym && !wild(n); });
        if (len < g.C && !fixed[next] && others.length && (final[len][line[len]] === sym || wild(final[len][line[len]]))) final[len][line[len]] = any(others);
        used.push(sym);
        taken.push(line);
      }
      recent = used;
    }
    function evaluate() {
      var out = [];
      lines.forEach(function (line, id) {
        var base = null, n = 0;
        for (var c = 0; c < g.C; c++) {
          var s = final[c][line[c]];
          if (special(s)) break;
          if (!wild(s)) { if (base === null) base = s; else if (s !== base) break; }
          n++;
        }
        if (n >= minLen) out.push({ id: id + 1, sym: base || final[0][line[0]], line: line, cells: line.slice(0, n).map(function (row, c) { return c + ':' + row; }) });
      });
      return out;
    }
    var wins = [];
    if (o.win && g.C >= 2) { plant(); wins = evaluate(); }

    function cellAnim(sym, anim) {
      var d = symData[sym];
      if (!d || !d.findAnimation(anim)) return null;
      var sk = new spine.Skeleton(d);
      sk.setToSetupPose();
      var st = new spine.AnimationState(new spine.AnimationStateData(d));
      st.setAnimation(0, anim, false);
      return { sk: sk, st: st, end: d.findAnimation(anim).duration };
    }

    var reels = [];
    for (c = 0; c < g.C; c++) {
      var sk = new spine.Skeleton(rowData);
      sk.setToSetupPose();
      var st = new spine.AnimationState(new spine.AnimationStateData(rowData));
      st.timeScale = mode.speed;
      var cells = [{ name: pick(), blur: false, anim: null }];
      for (r = 0; r < g.R; r++) cells.push({ name: o.start[c][r], blur: false, anim: null });
      var reel = { c: c, sk: sk, st: st, cells: cells, t0: c * mode.delay, started: false, loops: 0, seq: mode.loop + c * mode.loopExtra, stopping: false, done: false };
      st.addListener(listener(reel));
      reels.push(reel);
    }

    function listener(reel) {
      return {
        event: function (entry, ev) {
          var i = ev.intValue || 0;
          var cell = reel.cells[i];
          if (!cell) return;
          if (ev.data.name === 'onOffScreen') { cell.name = pick(); cell.blur = true; cell.anim = null; }
          else if (ev.data.name === 'onFinalSymbol') {
            cell.name = i > 0 ? final[reel.c][i - 1] : pick();
            cell.blur = false;
            cell.anim = i > 0 ? cellAnim(cell.name, 'stop') : null;
          }
        },
        complete: function (entry) {
          var n = entry.animation.name;
          if (n === 'spin_loop') {
            reel.loops += 1;
            if (slam) reel.st.timeScale = mode.quickStopSpeed;
            if (reel.loops > reel.seq) {
              reel.stopping = true;
              reel.st.setAnimation(0, 'spin_stop', false).trackTime = entry.trackTime % entry.animation.duration;
            }
          } else if (n === 'spin_stop') reel.done = true;
        }
      };
    }

    function quickStop() {
      if (slam || reels.every(function (reel) { return reel.stopping; })) return;
      slam = true;
      var most = Math.max.apply(null, reels.map(function (reel) { return reel.loops; }));
      reels.forEach(function (reel) { reel.seq = (most || 1) + reel.c; });
      notify();
    }

    var t = 0, last = 0, raf = 0, stopped = false, phase = 'spin', slam = false, shown = 'spin';
    var blurCache = new Map();

    function status() {
      if (stopped || phase === 'idle') return 'idle';
      if (phase === 'win') return 'win';
      return slam || reels.every(function (reel) { return reel.stopping; }) ? 'stopping' : 'spin';
    }
    function notify() {
      var s = status();
      if (s === shown) return;
      shown = s;
      if (o.onState) o.onState(s);
    }

    function drawImg(x, img, cx, cy, w, h, blur) {
      if (!img) return;
      if (blur) {
        var b = blurOf(blurCache, img);
        var k = h / img.height;
        x.drawImage(b.canvas, cx - w / 2, -cy - h / 2 - b.pad * k, w, h + 2 * b.pad * k);
      } else x.drawImage(img, cx - w / 2, -cy - h / 2, w, h);
    }
    var verts = [];
    function mapTex(x, img, uv, i, j, k) {
      var W = img.width, H = img.height, v = verts;
      var sx = uv[2 * i] * W, sy = uv[2 * i + 1] * H;
      var s1x = uv[2 * j] * W - sx, s1y = uv[2 * j + 1] * H - sy, s2x = uv[2 * k] * W - sx, s2y = uv[2 * k + 1] * H - sy;
      var det = s1x * s2y - s2x * s1y;
      if (Math.abs(det) < 1e-9) return false;
      var d1x = v[2 * j] - v[2 * i], d1y = v[2 * j + 1] - v[2 * i + 1], d2x = v[2 * k] - v[2 * i], d2y = v[2 * k + 1] - v[2 * i + 1];
      var a = (d1x * s2y - d2x * s1y) / det, c = (d2x * s1x - d1x * s2x) / det;
      var b = (d1y * s2y - d2y * s1y) / det, d = (d2y * s1x - d1y * s2x) / det;
      x.transform(a, b, c, d, v[2 * i] - a * sx - c * sy, v[2 * i + 1] - b * sx - d * sy);
      return true;
    }
    function texRect(x, img, uv, ids, pad) {
      var xs = ids.map(function (i) { return uv[2 * i] * img.width; }), ys = ids.map(function (i) { return uv[2 * i + 1] * img.height; });
      var x0 = Math.max(0, Math.min.apply(null, xs) - pad), y0 = Math.max(0, Math.min.apply(null, ys) - pad);
      var x1 = Math.min(img.width, Math.max.apply(null, xs) + pad), y1 = Math.min(img.height, Math.max.apply(null, ys) + pad);
      if (x1 > x0 && y1 > y0) x.drawImage(img, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    }
    function drawSkel(x, sk, ox, oy) {
      var base = x.globalAlpha, v = verts, clipEnd = null;
      x.save();
      x.transform(1, 0, 0, -1, ox, -oy);
      sk.drawOrder.forEach(function (slot) {
        var att = slot.bone.active ? slot.getAttachment() : null;
        if (att instanceof spine.ClippingAttachment) {
          if (!clipEnd) {
            att.computeWorldVertices(slot, 0, att.worldVerticesLength, v, 0, 2);
            x.save();
            x.beginPath();
            for (var n = 0; n < att.worldVerticesLength; n += 2) x[n ? 'lineTo' : 'moveTo'](v[n], v[n + 1]);
            x.closePath();
            x.clip();
            clipEnd = att.endSlot;
          }
        } else if (att instanceof spine.RegionAttachment || att instanceof spine.MeshAttachment) {
          if (att.sequence) att.sequence.apply(slot, att);
          var img = att.region && att.region.texture && att.region.texture.getImage();
          var alpha = sk.color.a * slot.color.a * att.color.a;
          if (drawable(img) && alpha > 0) {
            x.globalAlpha = base * alpha;
            x.globalCompositeOperation = BLEND[slot.data.blendMode] || 'source-over';
            if (att instanceof spine.RegionAttachment) {
              att.computeWorldVertices(slot, v, 0, 2);
              x.save();
              if (mapTex(x, img, att.uvs, 0, 1, 2)) texRect(x, img, att.uvs, [0, 1, 2, 3], 0);
              x.restore();
            } else {
              att.computeWorldVertices(slot, 0, att.worldVerticesLength, v, 0, 2);
              var tr = att.triangles;
              for (var t = 0; t < tr.length; t += 3) {
                var ids = [tr[t], tr[t + 1], tr[t + 2]];
                var cx = (v[2 * ids[0]] + v[2 * ids[1]] + v[2 * ids[2]]) / 3, cy = (v[2 * ids[0] + 1] + v[2 * ids[1] + 1] + v[2 * ids[2] + 1]) / 3;
                x.save();
                x.beginPath();
                ids.forEach(function (id, m) {
                  var dx = v[2 * id] - cx, dy = v[2 * id + 1] - cy, l = Math.hypot(dx, dy) || 1;
                  x[m ? 'lineTo' : 'moveTo'](v[2 * id] + dx / l, v[2 * id + 1] + dy / l);
                });
                x.closePath();
                x.clip();
                if (mapTex(x, img, att.uvs, ids[0], ids[1], ids[2])) texRect(x, img, att.uvs, ids, 1);
                x.restore();
              }
            }
          }
        }
        if (clipEnd && slot.data === clipEnd) { x.restore(); clipEnd = null; }
      });
      if (clipEnd) x.restore();
      x.restore();
    }

    var show = null;
    function lit(c, i) { return !!(show && phase === 'win' && show.on[c + ':' + (i - 1)]); }

    function cellsLayer(x) {
      var w = g.gridW + 2 * g.margin, h = g.gridH + 2 * g.margin;
      x.save();
      x.beginPath();
      x.rect(-w / 2, -h / 2, w, h);
      x.clip();
      reels.forEach(function (reel) {
        for (var i = phase === 'idle' ? 1 : 0; i < reel.cells.length; i++) {
          var cell = reel.cells[i];
          var bone = reel.sk.findBone('slot_' + i);
          var slot = reel.sk.findSlot('slot_' + i);
          if (!bone || !slot) continue;
          var ox = g.reelX[reel.c] + bone.worldX, oy = bone.worldY;
          var a = slot.color.a;
          if (a <= 0) continue;
          x.save();
          x.globalAlpha = a;
          if (phase === 'win' && !lit(reel.c, i)) x.filter = 'brightness(0.63)';
          if (cell.anim) drawSkel(x, cell.anim.sk, ox, oy);
          else {
            var bl = cell.blur && o.blur ? o.blur(cell.name) : null;
            if (bl) drawImg(x, bl.img, ox, oy, bl.width, bl.height, false);
            else { var s = o.size(cell.name); drawImg(x, o.art(cell.name), ox, oy, s.width, s.height, cell.blur && !o.blur); }
          }
          x.restore();
        }
      });
      x.restore();
      if (phase === 'win' && show && show.stage === 'line') {
        var pts = wins[show.idx].line.map(function (row, c) { return [g.reelX[c], g.slotY[row + 1]]; });
        x.save();
        x.globalAlpha = Math.min(1, show.t / 0.15) * (0.75 + 0.25 * Math.sin(show.t * 6));
        x.lineCap = 'round';
        x.lineJoin = 'round';
        x.beginPath();
        x.moveTo(pts[0][0] - 0.5 * g.W, -pts[0][1]);
        pts.forEach(function (p) { x.lineTo(p[0], -p[1]); });
        x.lineTo(pts[pts.length - 1][0] + 0.5 * g.W, -pts[pts.length - 1][1]);
        x.strokeStyle = 'rgba(255,255,255,0.9)';
        x.lineWidth = 0.075 * Math.min(g.W, g.H);
        x.stroke();
        x.strokeStyle = o.lineColor;
        x.lineWidth = 0.045 * Math.min(g.W, g.H);
        x.stroke();
        x.restore();
      }
    }

    function cellsOf(list) {
      var on = {};
      list.forEach(function (w) { w.cells.forEach(function (k) { on[k] = true; }); });
      return on;
    }
    function stage(name, on, anim, min) {
      var longest = 0;
      reels.forEach(function (reel) {
        for (var i = 1; i < reel.cells.length; i++) {
          var cell = reel.cells[i];
          cell.anim = anim && on[reel.c + ':' + (i - 1)] ? cellAnim(cell.name, anim) : null;
          if (cell.anim) longest = Math.max(longest, cell.anim.end);
        }
      });
      show.stage = name;
      show.on = on;
      show.t = 0;
      show.until = Math.max(longest, min);
    }
    function lineStage(idx) {
      show.idx = idx;
      stage('line', cellsOf([wins[idx]]), 'win_idle', 1);
    }
    function startWin() {
      phase = 'win';
      show = { loop: 0, idx: 0 };
      stage('all', cellsOf(wins), 'win', 0.6);
    }
    function advance() {
      if (show.stage === 'all') { lineStage(0); return true; }
      if (show.stage === 'line' && show.idx + 1 < wins.length) { lineStage(show.idx + 1); return true; }
      if (show.stage === 'line' && show.loop + 1 < LINE_LOOPS) { stage('pause', cellsOf(wins), null, LINE_AWAIT); return true; }
      if (show.stage === 'pause') { show.loop += 1; lineStage(0); return true; }
      finish();
      return false;
    }

    function finish() {
      stopped = true;
      cancelAnimationFrame(raf);
      reels.forEach(function (reel) { reel.cells.forEach(function (cell) { cell.anim = null; cell.blur = false; }); });
      phase = 'idle';
      o.paint(cellsLayer);
      notify();
      if (o.onEnd) o.onEnd(final.map(function (col) { return col.slice(); }));
    }

    function frame(now) {
      if (stopped) return;
      var dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      t += dt;
      reels.forEach(function (reel) {
        var rdt = reel.started ? dt : 0;
        if (!reel.started && t >= reel.t0) {
          reel.started = true;
          reel.st.setAnimation(0, 'spin_start', false);
          reel.st.addAnimation(0, 'spin_loop', true, 0);
          rdt = t - reel.t0;
        }
        tick(spine, reel.sk, reel.st, rdt);
        reel.cells.forEach(function (cell) {
          var a = cell.anim;
          if (!a) return;
          tick(spine, a.sk, a.st, dt);
          if (a.st.tracks[0] && a.st.tracks[0].trackTime >= a.end) cell.anim = null;
        });
      });
      if (phase === 'spin' && reels.every(function (reel) { return reel.done; }) && reels.every(function (reel) { return reel.cells.every(function (cell) { return !cell.anim; }); })) {
        if (wins.length) startWin();
        else { finish(); return; }
      } else if (phase === 'win') {
        show.t += dt;
        if (show.t >= show.until && !advance()) return;
      }
      o.paint(cellsLayer);
      notify();
      raf = requestAnimationFrame(frame);
    }

    o.paint(cellsLayer);
    raf = requestAnimationFrame(frame);

    return {
      quickStop: quickStop,
      skip: function () { if (phase === 'win' && !stopped) finish(); },
      cancel: function () { stopped = true; cancelAnimationFrame(raf); },
      get running() { return !stopped; },
      get phase() { return phase; },
      get state() { return status(); }
    };
  }

  root.SpineKitSpin = { run: run, MODES: MODES };
})(typeof window !== 'undefined' ? window : globalThis);
