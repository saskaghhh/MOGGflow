/* =========================================================
   snow.js — снегопад на canvas (чёрно-белая тема)
   ~120 снежинок: разный размер/скорость, колыхание, «тают» у низа.
   Часть крупных снежинок рисуется вытянутыми (эффект движения).
   Отключается при prefers-reduced-motion и на скрытой вкладке.
   ========================================================= */
(function () {
  'use strict';

  var canvas = document.getElementById('snowCanvas');
  if (!canvas) return;

  var ctx = canvas.getContext('2d');
  var flakes = [];
  var count = 120;                 // плотность снегопада
  var width = 0, height = 0;
  var rafId = null;
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function rand(min, max) { return Math.random() * (max - min) + min; }

  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function createFlakes() {
    flakes = [];
    for (var i = 0; i < count; i++) {
      var r = Math.pow(Math.random(), 1.6) * 4.2 + 1;   // мелких больше, крупных меньше
      flakes.push({
        x: Math.random() * (width || window.innerWidth),
        y: Math.random() * (height || window.innerHeight),
        r: r,
        speedY: rand(0.45, 1.2) + r * 0.35,             // крупные падают быстрее
        drift: rand(-0.4, 0.4),                          // боковое колыхание
        phase: rand(0, Math.PI * 2),
        phaseSpeed: rand(0.008, 0.024),
        alpha: rand(0.35, 0.95),
        streak: r > 2.6 && Math.random() < 0.55          // вытянутая «летящая» снежинка
      });
    }
  }

  // Тема: чёрная (белый снег) или белая (тёмный снег)
  function isLightTheme() {
    return document.documentElement && document.documentElement.getAttribute('data-theme') === 'light';
  }

  function drawFlake(f, light) {
    var color = light ? '17,17,17' : '255,255,255';
    ctx.beginPath();
    if (f.streak) {
      var h = f.r * 2.6;
      ctx.ellipse(f.x, f.y, f.r * 0.75, h, 0, 0, Math.PI * 2);
    } else {
      ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    }
    ctx.fillStyle = 'rgba(' + color + ',' + (light ? f.alpha * 0.55 : f.alpha) + ')';
    ctx.fill();

    // мягкое свечение у крупных снежинок
    if (f.r > 3.4) {
      var g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 2.6);
      g.addColorStop(0, 'rgba(' + color + ',' + (light ? 0.10 : 0.16) + ')');
      g.addColorStop(1, 'rgba(' + color + ',0)');
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * 2.6, 0, Math.PI * 2);
      ctx.fillStyle = g;
      ctx.fill();
    }
  }

  function tick() {
    if (!ctx) return;
    ctx.clearRect(0, 0, width, height);
    var light = isLightTheme();

    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];

      // падение + колыхание
      f.y += f.speedY;
      f.phase += f.phaseSpeed;
      f.x += Math.sin(f.phase) * f.drift;

      // снежинка «тает» у нижнего края и рождается заново сверху
      if (f.y - f.r * 2 > height) {
        f.y = -f.r * 3;
        f.x = Math.random() * width;
      }
      // заворачиваем по горизонтали
      if (f.x < -12) f.x = width + 12;
      if (f.x > width + 12) f.x = -12;

      drawFlake(f, light);
    }

    rafId = requestAnimationFrame(tick);
  }

  function start() {
    if (reduced) { if (ctx) ctx.clearRect(0, 0, width, height); return; }
    resize();
    if (!flakes.length) createFlakes();
    stop();
    tick();
  }

  function stop() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
  }

  // Перерисовка при ресайзе / повороте экрана
  var resizeTimer = null;
  window.addEventListener('resize', function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      resize();
      for (var i = 0; i < flakes.length; i++) {
        if (flakes[i].x > width) flakes[i].x = Math.random() * width;
        if (flakes[i].y > height) flakes[i].y = Math.random() * height;
      }
    }, 120);
  });

  // Реакция на смену системной настройки движения
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.addEventListener) {
      mq.addEventListener('change', function (e) {
        reduced = e.matches;
        if (reduced) stop(); else start();
      });
    }
  }

  // Пауза на скрытой вкладке — экономим батарею
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) stop(); else if (!reduced) start();
  });

  start();

  window.MoggSnow = { start: start, stop: stop, flakes: flakes };
})();
