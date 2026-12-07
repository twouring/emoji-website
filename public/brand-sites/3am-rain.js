/* 三點水 3AM — 首圖雨滴（Sam 12/8）：只有水滴、不加霧面；水滴大小與形狀不規則。
   畫在 <canvas class="mt cis-rain"> 上，折射底下的料理照（.tam-hero__photo img）。
   靜止水滴＋少數滑落水滴（走走停停、留下細小水痕、會吸走經過的水滴）＋偶爾落下的新水滴。
   prefers-reduced-motion：只畫一張靜止畫面。離開畫面時暫停。無相依套件。 */
(function () {
  var RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
  function rng(s) { s = s % 2147483647 || 1; return function () { return (s = s * 16807 % 2147483647) / 2147483647; }; }

  function init() {
    var cv = document.querySelector('canvas.cis-rain');
    var img = document.querySelector('.tam-hero__photo img');
    var box = document.querySelector('.tam-hero__photo');
    if (!cv || !img || !box || !cv.getContext) return;
    var ctx = cv.getContext('2d'), R = rng(20261208);
    var W = 1, H = 1, D = 1, K = 1, scene, base, bx, sliders = [], vis = true, last = 0, land = 0, t = 0, started = false;

    /* ---------- 形狀：不規則、下緣較重、偶爾兩滴相連 ---------- */
    function size() {
      var u = R();
      var s = u < .45 ? .5 + R() * 1.6 : u < .72 ? 2 + R() * 3 : u < .9 ? 4.5 + R() * 5 : u < .97 ? 9 + R() * 6 : 14 + R() * 9;
      return s * K;
    }
    function shape(r) {
      var n = 8 + Math.floor(R() * 6), irr = r > 3 * K ? .34 : .14, ph = R() * 6.3, pts = [];
      for (var i = 0; i < n; i++) {
        var a = i / n * Math.PI * 2, s = Math.sin(a);
        var q = 1 + (R() - .5) * irr + Math.sin(a * 2 + ph) * irr * .4 + Math.sin(a * 3 + ph * 1.7) * irr * .2;
        if (s > 0) q *= 1 + .16 * s;
        pts.push([Math.cos(a) * r * q, s * r * q]);
      }
      return pts;
    }
    function makeDrop(x, y, r) {
      r = r || size();
      var d = { x: x, y: y, r: r, pts: shape(r), e: 1 + R() * R() * .55, a: .72 + R() * .28,
        hx: -(.18 + R() * .22), hy: -(.22 + R() * .28), hs: .1 + R() * .12, hr: R() * 1.2 - .6, mag: 1.8 + R() * 1.6 };
      if (r > 3.5 * K && R() < .34) {   // 兩滴相連
        var rr = r * (.45 + R() * .35), ang = R() * Math.PI * 2;
        d.m = { dx: Math.cos(ang) * r * .85, dy: Math.sin(ang) * r * .85 * d.e, pts: shape(rr) };
      }
      return d;
    }
    function trace(c, cx, cy, pts, sy) {
      var n = pts.length, p0 = pts[n - 1], p1 = pts[0];
      c.moveTo(cx + (p0[0] + p1[0]) / 2, cy + (p0[1] + p1[1]) / 2 * sy);
      for (var i = 0; i < n; i++) {
        var a = pts[i], b = pts[(i + 1) % n];
        c.quadraticCurveTo(cx + a[0], cy + a[1] * sy, cx + (a[0] + b[0]) / 2, cy + (a[1] + b[1]) / 2 * sy);
      }
      c.closePath();
    }
    function path(c, d, e) {
      c.beginPath(); trace(c, d.x, d.y, d.pts, e);
      if (d.m) trace(c, d.x + d.m.dx, d.y + d.m.dy, d.m.pts, e);
    }

    /* ---------- 繪製：折射（上下顛倒、放大的背景）＋邊緣暗、下緣透光、不規則高光 ---------- */
    function drawDrop(c, d, stretch, live) {
      var e = d.e * (stretch || 1), r = d.r;
      c.save(); c.globalAlpha = d.a;
      if (r < 2 * K) {   // 細小水珠：只要一點陰影與一點亮
        path(c, d, e); c.fillStyle = 'rgba(0,0,0,.2)'; c.fill();
        c.beginPath(); c.arc(d.x + r * d.hx, d.y + r * d.hy, Math.max(.4, r * .42), 0, 7);
        c.fillStyle = 'rgba(255,250,240,.38)'; c.fill(); c.restore(); return;
      }
      c.save(); path(c, d, e); c.clip();
      var sp = r * d.mag, w = r * 1.25, h = r * 1.25 * e;
      c.translate(d.x, d.y); c.scale(1, -1); if (!live) c.filter = 'blur(' + (r * .06).toFixed(2) + 'px) saturate(1.08)';
      c.drawImage(scene, d.x - sp, d.y - sp, sp * 2, sp * 2, -w, -h, w * 2, h * 2);
      c.filter = 'none'; c.setTransform(1, 0, 0, 1, 0, 0);
      var ext = r * (d.m ? 2.2 : 1.2);
      var g = c.createRadialGradient(d.x - r * .12, d.y - r * .2 * e, r * .15, d.x, d.y, ext * e);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(.6, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.4)');
      c.fillStyle = g; c.fillRect(d.x - ext * 2, d.y - ext * 2 * e, ext * 4, ext * 4 * e);
      var g2 = c.createLinearGradient(0, d.y + r * .25 * e, 0, d.y + r * 1.15 * e);
      g2.addColorStop(0, 'rgba(255,238,210,0)'); g2.addColorStop(1, 'rgba(255,238,210,.1)');
      c.fillStyle = g2; c.fillRect(d.x - ext * 2, d.y, ext * 4, ext * 2 * e);
      c.restore();
      c.beginPath(); c.ellipse(d.x + r * .04, d.y + r * .1 * e, r * .78, r * .78 * e, 0, .18 * Math.PI, .82 * Math.PI);
      c.lineWidth = Math.max(.5, r * .08); c.strokeStyle = 'rgba(255,244,226,.18)'; c.stroke();
      var hx = d.x + r * d.hx, hy = d.y + r * d.hy * e, hs = r * d.hs;
      var hg = c.createRadialGradient(hx, hy, 0, hx, hy, hs * 1.6);
      hg.addColorStop(0, 'rgba(255,255,255,.85)'); hg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = hg; c.beginPath(); c.ellipse(hx, hy, hs * 1.6, hs * (.7 + Math.abs(d.hr) * .5), d.hr, 0, 7); c.fill();
      c.restore();
    }

    /* ---------- 場景：把料理照依 object-fit: cover 畫到與畫布同座標 ---------- */
    function buildScene() {
      var cr = cv.getBoundingClientRect(), pr = box.getBoundingClientRect();
      scene = document.createElement('canvas'); scene.width = W; scene.height = H;
      var nw = img.naturalWidth, nh = img.naturalHeight;
      if (!nw || !nh) return;
      var bw = pr.width * D, bh = pr.height * D, s = Math.max(bw / nw, bh / nh), dw = nw * s, dh = nh * s;
      var op = getComputedStyle(img).objectPosition.split(' ');
      var px = (parseFloat(op[0]) || 50) / 100, py = (parseFloat(op[1]) || 50) / 100;
      scene.getContext('2d').drawImage(img, (pr.left - cr.left) * D + (bw - dw) * px, (pr.top - cr.top) * D + (bh - dh) * py, dw, dh);
    }
    function newSlider(initial) {
      var r = (5.5 + R() * 7) * K;
      var s = makeDrop(W * (.06 + R() * .9), initial ? H * (.05 + R() * .55) : -r * 3, r);
      s.m = null; s.v = 0; s.vt = (35 + R() * 110) * H / 1000; s.wait = initial ? 1 + R() * 4 : R() * 1.5;
      s.acc = 0; s.ph = R() * 6.3; return s;
    }
    function build() {
      var cr = cv.getBoundingClientRect();
      D = Math.min(devicePixelRatio || 1, 1.25);
      W = cv.width = Math.max(1, Math.round(cr.width * D)); H = cv.height = Math.max(1, Math.round(cr.height * D));
      K = Math.max(W, H) / 1500 * 1.5;
      buildScene();
      base = document.createElement('canvas'); base.width = W; base.height = H; bx = base.getContext('2d');
      var n = Math.round(W * H / (1500 * 1000) * 230), list = [], cl = [];
      for (var c0 = 0; c0 < 7; c0++) cl.push([R() * W, R() * H, (80 + R() * 220) * K]);
      for (var i = 0; i < n; i++) {
        if (R() < .55) { var C = cl[Math.floor(R() * cl.length)], ang = R() * 6.3, dist = Math.pow(R(), 1.6) * C[2];
          list.push(makeDrop(C[0] + Math.cos(ang) * dist, C[1] + Math.sin(ang) * dist)); }
        else list.push(makeDrop(R() * W, R() * H));
      }
      for (i = 0; i < n * 1.4; i++) { var C2 = cl[Math.floor(R() * cl.length)], a2 = R() * 6.3, d2 = Math.pow(R(), .8) * C2[2] * 1.3;
        list.push(makeDrop(C2[0] + Math.cos(a2) * d2, C2[1] + Math.sin(a2) * d2, (.35 + R() * .9) * K)); }
      list.sort(function (a, b) { return a.r - b.r; }).forEach(function (d) { drawDrop(bx, d); });
      sliders = []; for (i = 0; i < 4; i++) sliders.push(newSlider(true));
      frame(0); cv.classList.add('is-on');
    }

    /* ---------- 動畫 ---------- */
    function step(dt) {
      t += dt; land -= dt;
      if (land <= 0) { land = 1.4 + R() * 2.6; drawDrop(bx, makeDrop(R() * W, R() * H)); }
      for (var i = 0; i < sliders.length; i++) {
        var s = sliders[i];
        if (s.wait > 0) { s.wait -= dt; s.v *= .8; continue; }
        s.v += (s.vt - s.v) * Math.min(1, dt * 2.5);
        if (R() < dt * .22) { s.wait = .4 + R() * 2.2; s.vt = (35 + R() * 110) * H / 1000; }
        var dy = s.v * dt; s.y += dy; s.x += Math.sin(t * 1.3 + s.ph) * .35 * K * dt * 10 * (R() - .3);
        s.acc += dy;
        bx.save(); bx.globalCompositeOperation = 'destination-out';
        bx.beginPath(); bx.ellipse(s.x, s.y, s.r * .95, s.r * 1.15, 0, 0, 7); bx.fill(); bx.restore();
        while (s.acc > s.r * .7) {
          s.acc -= s.r * .7;
          if (R() < .75) drawDrop(bx, makeDrop(s.x + (R() - .5) * s.r * .5, s.y - s.r * (1.3 + R() * .4), s.r * (.1 + R() * .22)));
        }
        if (s.y - s.r * 3 > H) sliders[i] = newSlider(false);
      }
    }
    function frame(now) {
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(base, 0, 0);
      for (var i = 0; i < sliders.length; i++) {
        var s = sliders[i];
        drawDrop(ctx, s, 1 + Math.min(.45, s.v / (H * .25)), true);
      }
    }
    function loop(now) {
      var dt = Math.min(.05, (now - (last || now)) / 1000); last = now;
      if (vis && !document.hidden) { step(dt); frame(now); }
      requestAnimationFrame(loop);
    }
    function go() {
      if (started) return; started = true;
      build();
      if (!RM) requestAnimationFrame(loop);
      if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; }).observe(cv);
      var to; addEventListener('resize', function () { clearTimeout(to); to = setTimeout(function () { var w = Math.round(cv.getBoundingClientRect().width * D); if (Math.abs(w - W) > 4) build(); }, 300); });
    }
    if (img.complete && img.naturalWidth) go(); else img.addEventListener('load', go, { once: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
