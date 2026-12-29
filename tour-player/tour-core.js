/* mHome 3D-тур: чистая логика (без DOM и WebGL), проверяется тестами Node.js.
   Мировая система: правая, Z вверх, единицы метры. yaw: 0 = +X, против часовой (как cameras[].yaw_deg).
   Азимут панорамы: 0 = +Y, 90 = +X, по часовой (как safe_seam_azimuth_deg).
   Крен камеры (roll) равен нулю на уровне математики: вектор "вправо" всегда горизонтален (right.z === 0). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.TourCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var PI = Math.PI, TAU = 2 * Math.PI;
  var DEG = PI / 180;
  var MODES = ['walk', 'dollhouse', 'plan'];
  var MODE_LABELS = { walk: 'Прогулка 360°', dollhouse: 'Кукольный домик 3D', plan: '2D-план' };
  var DOLLHOUSE_STYLE_LABELS = { textured: 'Текстуры 360°', clean: 'Чистый 3D-макет' };
  var MAX_PANOS = 8;
  var MAX_DH_SLOTS = 4;
  var STEP_MS = 750; // шаг между точками: 650..800 мс
  var MODE_MS = 950;

  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeInOutCubic(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function smoothstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function wrapPi(a) { a = (a + PI) % TAU; if (a < 0) a += TAU; return a - PI; }
  function lerpAngle(a, b, t) { return a + wrapPi(b - a) * t; }
  function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  function norm(a) { var l = Math.sqrt(dot(a, a)) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }

  /* Лист (y вниз, мм) -> локальные мм (правая система, y вверх) по sheet_transform_v1. */
  function sheetToLocal(p, tf) {
    var th = tf.rotation_deg * DEG, c = Math.cos(th), s = Math.sin(th);
    var dx = p[0] - tf.origin_mm[0], dy = -(p[1] - tf.origin_mm[1]);
    return [dx * c + dy * s, -dx * s + dy * c];
  }

  /* Базис камеры. right.z === 0 всегда: горизонт ровный, крена нет. */
  function cameraBasis(yaw, pitch) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    var f = [cp * cy, cp * sy, sp];
    var r = [sy, -cy, 0];
    var u = [-cy * sp, -sy * sp, cp];
    return { fwd: f, right: r, up: u };
  }

  function perspective(fovY, aspect, n, f) {
    var t = 1 / Math.tan(fovY / 2), nf = 1 / (n - f);
    return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]);
  }
  function viewMatrix(pos, yaw, pitch) {
    var b = cameraBasis(yaw, pitch), r = b.right, u = b.up, f = b.fwd;
    return new Float32Array([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0,
      -dot(r, pos), -dot(u, pos), dot(f, pos), 1]);
  }
  function mul4(a, b) { // a * b, column-major
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }
  function viewProjection(cam, aspect) {
    return mul4(perspective(cam.fovY * DEG, aspect, 0.05, 80), viewMatrix(cam.pos, cam.yaw, cam.pitch));
  }
  /* Проекция мировой точки в пиксели; null если позади камеры. */
  function projectPoint(p, cam, w, h) {
    var m = viewProjection(cam, w / h);
    var x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12];
    var y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13];
    var wv = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
    if (wv <= 1e-6) return null;
    return [(x / wv * 0.5 + 0.5) * w, (1 - (y / wv * 0.5 + 0.5)) * h, wv];
  }
  /* Луч через пиксель экрана. */
  function rayFromScreen(px, py, w, h, cam) {
    var b = cameraBasis(cam.yaw, cam.pitch), t = Math.tan(cam.fovY * DEG / 2), a = w / h;
    var nx = (px / w) * 2 - 1, ny = 1 - (py / h) * 2;
    var d = norm([b.fwd[0] + b.right[0] * nx * t * a + b.up[0] * ny * t,
      b.fwd[1] + b.right[1] * nx * t * a + b.up[1] * ny * t,
      b.fwd[2] + b.right[2] * nx * t * a + b.up[2] * ny * t]);
    return { origin: cam.pos.slice(), dir: d };
  }
  function intersectPlaneZ(ray, z) {
    if (Math.abs(ray.dir[2]) < 1e-9) return null;
    var t = (z - ray.origin[2]) / ray.dir[2];
    if (t <= 0) return null;
    return { t: t, point: [ray.origin[0] + ray.dir[0] * t, ray.origin[1] + ray.dir[1] * t, z] };
  }
  /* Попадание луча в диск-маркер на полу (Z = floorZ). */
  function hitMarker(ray, markers, radius, floorZ) {
    var hit = intersectPlaneZ(ray, floorZ || 0);
    if (!hit) return null;
    var best = null, bd = Infinity;
    for (var i = 0; i < markers.length; i++) {
      var m = markers[i], dx = hit.point[0] - m.pos[0], dy = hit.point[1] - m.pos[1], d = Math.sqrt(dx * dx + dy * dy);
      if (d <= radius && d < bd) { bd = d; best = { id: m.id, index: i, distance: d, point: hit.point }; }
    }
    return best;
  }
  function pointInPolygon(p, poly) {
    var inside = false;
    for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if (((yi > p[1]) !== (yj > p[1])) && (p[0] < (xj - xi) * (p[1] - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  /* Поза орбиты кукольного домика. */
  function orbitPose(o) {
    var ce = Math.cos(o.elev), se = Math.sin(o.elev);
    return {
      pos: [o.target[0] + o.dist * ce * Math.cos(o.az), o.target[1] + o.dist * ce * Math.sin(o.az), o.target[2] + o.dist * se],
      yaw: wrapPi(o.az + PI), pitch: -o.elev, fovY: o.fovY || 45
    };
  }

  /* Миникарта: мир (м) -> пиксели canvas, ось Y перевернута (север вверх). */
  function makeMapTransform(bounds, w, h, pad) {
    pad = pad == null ? 12 : pad;
    var bw = Math.max(bounds.maxX - bounds.minX, 1e-6), bh = Math.max(bounds.maxY - bounds.minY, 1e-6);
    var s = Math.min((w - 2 * pad) / bw, (h - 2 * pad) / bh);
    var ox = (w - bw * s) / 2 - bounds.minX * s, oy = (h + bh * s) / 2 + bounds.minY * s;
    return {
      scale: s,
      toCanvas: function (p) { return [p[0] * s + ox, oy - p[1] * s]; },
      toWorld: function (c) { return [(c[0] - ox) / s, (oy - c[1]) / s]; }
    };
  }
  /* Веер взгляда: углы дуги canvas (по часовой от +x, y вниз). */
  function radarFan(yaw, fovY, aspect) {
    var half = Math.atan(Math.tan(fovY * DEG / 2) * aspect);
    return { a0: -(yaw + half), a1: -(yaw - half), half: half };
  }
  function nearestPoint(points, wp, maxDist) {
    var best = null, bd = Infinity;
    for (var i = 0; i < points.length; i++) {
      var dx = points[i].pos[0] - wp[0], dy = points[i].pos[1] - wp[1], d = Math.sqrt(dx * dx + dy * dy);
      if (d < bd && d <= maxDist) { bd = d; best = points[i]; }
    }
    return best;
  }

  /* Азимут панорамы (0=+Y, по часовой) из yaw (0=+X, против часовой). */
  function yawToAzimuth(yaw) { return wrapPi(PI / 2 - yaw); }
  function azimuthToYaw(az) { return wrapPi(PI / 2 - az); }
  /* Соответствие луча и пикселя equirect (для тестов, зеркало GLSL). */
  function equirectUV(dir, centerAzimuth) {
    var l = Math.sqrt(dot(dir, dir));
    var az = Math.atan2(dir[0], dir[1]);
    var u = (az - centerAzimuth) / TAU + 0.5; u -= Math.floor(u);
    var v = 0.5 - Math.asin(clamp(dir[2] / l, -1, 1)) / PI;
    return [u, v];
  }

  /* Выбор до 4 ближайших готовых панорам квартиры для проекции в Кукольном домике 3D. */
  function selectDollhousePanos(points, readyMap, cam, orbitTarget, focusPointId, maxSlots) {
    maxSlots = maxSlots || MAX_DH_SLOTS;
    var candidates = (points || []).filter(function (p) {
      if (!p || !p.pano) return false;
      return !readyMap || !!readyMap[p.id];
    });
    if (!candidates.length) return [];

    var lookPt = orbitTarget ? [orbitTarget[0], orbitTarget[1], orbitTarget[2] || 0.8] : [0, 0, 0.8];
    if (cam && cam.pos) {
      var b = cameraBasis(cam.yaw || 0, cam.pitch || 0);
      var hit = intersectPlaneZ({ origin: cam.pos, dir: b.fwd }, 0.8);
      if (hit && Math.hypot(hit.point[0] - lookPt[0], hit.point[1] - lookPt[1]) < 25) {
        lookPt = hit.point;
      }
    }

    var scored = candidates.map(function (p) {
      var dLook = Math.hypot(p.pos[0] - lookPt[0], p.pos[1] - lookPt[1]);
      var dCam = (cam && cam.pos) ? Math.hypot(p.pos[0] - cam.pos[0], p.pos[1] - cam.pos[1], (p.pos[2] || 1.5) - cam.pos[2]) : 0;
      var priority = (focusPointId && p.id === focusPointId) ? -1000 : 0;
      return { point: p, score: priority + dLook + 0.22 * dCam };
    });
    scored.sort(function (a, b) { return a.score - b.score; });

    // Сначала берем по одной лучшей панораме из разных комнат, затем добираем остаток
    var chosen = [], usedRooms = {}, rest = [];
    for (var i = 0; i < scored.length; i++) {
      var pt = scored[i].point;
      var rk = pt.room_id || pt.id;
      if (!usedRooms[rk] && chosen.length < maxSlots) {
        usedRooms[rk] = true;
        chosen.push(pt);
      } else {
        rest.push(pt);
      }
    }
    for (var j = 0; j < rest.length && chosen.length < maxSlots; j++) {
      chosen.push(rest[j]);
    }
    return chosen;
  }

  /* ---------- Состояние тура ---------- */
  function createTour(cfg) {
    var points = cfg.points.slice(0, cfg.maxPoints || 32).map(function (p) {
      return {
        id: p.id, name: p.name, room_id: p.room_id, status: p.status || (p.pano ? 'ready' : 'pending'),
        pano: p.pano || null, pos: p.pos.slice(), yaw: p.yaw || 0, centerAzimuth: p.centerAzimuth || 0
      };
    });
    var byId = {}; points.forEach(function (p) { byId[p.id] = p; });
    var bounds = cfg.bounds;
    var target = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2, (cfg.height || 2.6) * 0.3];
    var radius = Math.sqrt(Math.pow(bounds.maxX - bounds.minX, 2) + Math.pow(bounds.maxY - bounds.minY, 2)) / 2;
    var orbit = { az: -PI / 2 - 0.35, elev: 45 * DEG, dist: radius / Math.tan(22.5 * DEG) * 1.12 + 1, target: target, fovY: 45 };
    var firstId = cfg.startId && byId[cfg.startId] ? cfg.startId : points[0].id;
    var first = byId[firstId];
    // По умолчанию в Кукольном домике включены "Текстуры 360°", если не переопределено явно
    var dhTexInit = cfg.dollhouseTextures != null ? !!cfg.dollhouseTextures : true;
    var tour = {
      points: points, byId: byId, bounds: bounds, height: cfg.height || 2.6, orbit: orbit,
      mode: 'walk', pointId: firstId, flight: null, hover: null,
      dollhouseTextures: dhTexInit,
      cam: { pos: first.pos.slice(), yaw: first.yaw, pitch: 0, fovY: 70 },
      walkFov: 70, log: []
    };

    function pointPose(p) { return { pos: p.pos.slice(), yaw: p.yaw, pitch: 0, fovY: tour.walkFov }; }
    function curPose() { return { pos: tour.cam.pos.slice(), yaw: tour.cam.yaw, pitch: tour.cam.pitch, fovY: tour.cam.fovY }; }
    function startFlight(kind, from, to, dur, now, extra) {
      tour.flight = Object.assign({ kind: kind, from: from, to: to, t0: now, dur: dur, t: 0, e: 0, done: false }, extra || {});
      tour.hover = null;
      tour.log.push(kind);
    }
    function endFlight() {
      var f = tour.flight; tour.flight = null;
      if (f) { tour.cam = { pos: f.to.pos.slice(), yaw: f.to.yaw, pitch: f.to.pitch, fovY: f.to.fovY }; }
    }

    tour.setDollhouseTextures = function (enabled) {
      tour.dollhouseTextures = !!enabled;
      return tour.dollhouseTextures;
    };
    tour.toggleDollhouseTextures = function () {
      tour.dollhouseTextures = !tour.dollhouseTextures;
      return tour.dollhouseTextures;
    };

    tour.setMode = function (mode, now) {
      if (MODES.indexOf(mode) < 0) throw new Error('Неизвестный режим: ' + mode);
      now = now || 0;
      if (mode === tour.mode && !tour.flight) return false;
      var prev = tour.mode;
      if (tour.flight) endFlight();
      tour.mode = mode;
      if (mode === 'dollhouse' && prev === 'walk') {
        startFlight('rise', curPose(), orbitPose(orbit), MODE_MS, now, { pointId: tour.pointId });
      } else if (mode === 'walk' && prev === 'dollhouse') {
        var p = byId[tour.pointId];
        startFlight('dive', curPose(), pointPose(p), MODE_MS, now, { pointId: p.id });
      } else if (mode === 'dollhouse') {
        tour.cam = orbitPose(orbit);
      } else if (mode === 'walk') {
        var q = byId[tour.pointId]; tour.cam = pointPose(q);
      }
      return true;
    };

    tour.goTo = function (id, now) {
      var p = byId[id]; if (!p) throw new Error('Нет такой точки: ' + id);
      now = now || 0;
      if (tour.flight) endFlight();
      var prevMode = tour.mode;
      if (prevMode === 'walk') {
        if (id === tour.pointId) return false;
        var from = curPose(), a = byId[tour.pointId];
        var dx = p.pos[0] - a.pos[0], dy = p.pos[1] - a.pos[1];
        var travelYaw = Math.hypot(dx, dy) > 1e-6 ? Math.atan2(dy, dx) : from.yaw;
        var to = { pos: p.pos.slice(), yaw: travelYaw, pitch: from.pitch * 0.4, fovY: tour.walkFov };
        startFlight('step', from, to, STEP_MS, now, { fromId: a.id, toId: p.id, pointId: p.id });
        tour.pointId = id;
      } else {
        tour.mode = 'walk';
        tour.pointId = id;
        var look = tour.cam.yaw;
        var to2 = { pos: p.pos.slice(), yaw: look, pitch: 0, fovY: tour.walkFov };
        startFlight('dive', curPose(), to2, MODE_MS, now, { pointId: id });
      }
      return true;
    };

    tour.update = function (now) {
      var f = tour.flight;
      if (!f) return;
      var t = clamp((now - f.t0) / f.dur, 0, 1), e = easeInOutCubic(t);
      f.t = t; f.e = e;
      var yawE = f.kind === 'step' ? easeInOutCubic(clamp(t / 0.6, 0, 1)) : e;
      tour.cam = {
        pos: [lerp(f.from.pos[0], f.to.pos[0], e), lerp(f.from.pos[1], f.to.pos[1], e), lerp(f.from.pos[2], f.to.pos[2], e)],
        yaw: lerpAngle(f.from.yaw, f.to.yaw, yawE), pitch: lerp(f.from.pitch, f.to.pitch, e), fovY: lerp(f.from.fovY, f.to.fovY, e)
      };
      if (t >= 1) { f.done = true; endFlight(); }
    };

    tour.drag = function (dxPx, dyPx) {
      if (tour.flight || tour.mode === 'plan') return;
      if (tour.mode === 'walk') {
        tour.cam.yaw = wrapPi(tour.cam.yaw - dxPx * 0.0045 * (tour.cam.fovY / 70));
        tour.cam.pitch = clamp(tour.cam.pitch - dyPx * 0.0045 * (tour.cam.fovY / 70), -85 * DEG, 85 * DEG);
      } else {
        orbit.az = wrapPi(orbit.az - dxPx * 0.006);
        orbit.elev = clamp(orbit.elev + dyPx * 0.005, 12 * DEG, 88 * DEG);
        tour.cam = orbitPose(orbit);
      }
    };
    tour.zoom = function (delta) {
      if (tour.flight || tour.mode === 'plan') return;
      if (tour.mode === 'walk') {
        tour.walkFov = clamp(tour.walkFov + delta * 0.04, tour.zoomMin || 40, tour.zoomMax || 88);
        tour.cam.fovY = tour.walkFov;
      } else {
        orbit.dist = clamp(orbit.dist * (1 + delta * 0.0012), radius * 0.7 + 1, radius * 6 + 4);
        tour.cam = orbitPose(orbit);
      }
    };
    tour.setView = function (yaw, pitch) { tour.cam.yaw = wrapPi(yaw); tour.cam.pitch = clamp(pitch, -85 * DEG, 85 * DEG); };

    /* Параметры отрисовки кадра (чистая функция состояния). */
    tour.renderParams = function (readyMap, focusPointId) {
      var f = tour.flight, cur = byId[tour.pointId];
      var hasPano = function (p) { return !!(p && p.pano); };
      var anyReadyPano = points.some(function (p) { return hasPano(p) && (!readyMap || !!readyMap[p.id]); });
      var dhActive = !!(tour.dollhouseTextures && anyReadyPano);
      var P = {
        srcA: null, srcB: null, mix: 0, panoWeight: 0,
        dhTexturesEnabled: !!tour.dollhouseTextures,
        dhWeight: 0,
        dhPoints: [],
        doorAlpha: 1.0,
        stepTranslucentDoors: false,
        drawMesh: false, drawCeiling: true, markers: false, pins: false, plan: tour.mode === 'plan'
      };
      if (f) {
        P.drawMesh = true;
        if (f.kind === 'step') {
          var a = byId[f.fromId], b = byId[f.toId];
          P.srcA = hasPano(a) ? a.id : null;
          P.srcB = hasPano(b) ? b.id : null;
          P.mix = f.e;
          P.panoWeight = 1;
          P.stepTranslucentDoors = true;
          P.doorAlpha = 0.16 * (1 - 0.85 * Math.sin(f.e * PI));
        } else if (f.kind === 'rise') {
          var s = byId[f.pointId];
          P.srcA = hasPano(s) ? s.id : null;
          P.panoWeight = hasPano(s) ? 1 - smoothstep(0, 0.5, f.e) : 0;
          P.drawCeiling = f.e < 0.55;
          if (dhActive) {
            P.dhWeight = smoothstep(0.35, 0.92, f.e);
            P.dhPoints = selectDollhousePanos(points, readyMap, tour.cam, orbit.target, focusPointId || tour.pointId, MAX_DH_SLOTS);
          }
          P.pins = f.e > 0.6;
        } else if (f.kind === 'dive') {
          var d = byId[f.pointId];
          P.srcA = hasPano(d) ? d.id : null;
          P.panoWeight = hasPano(d) ? smoothstep(0.5, 1, f.e) : 0;
          P.drawCeiling = f.e > 0.45;
          if (dhActive) {
            P.dhWeight = 1 - smoothstep(0.08, 0.62, f.e);
            P.dhPoints = selectDollhousePanos(points, readyMap, tour.cam, orbit.target, f.pointId, MAX_DH_SLOTS);
          }
          P.pins = f.e < 0.4;
        }
        return P;
      }
      if (tour.mode === 'walk') {
        P.srcA = hasPano(cur) ? cur.id : null; P.panoWeight = P.srcA ? 1 : 0;
        P.drawMesh = !P.srcA; P.markers = true;
      } else if (tour.mode === 'dollhouse') {
        P.drawMesh = true; P.drawCeiling = false; P.pins = true;
        if (dhActive) {
          P.dhWeight = 1;
          P.dhPoints = selectDollhousePanos(points, readyMap, tour.cam, orbit.target, focusPointId || null, MAX_DH_SLOTS);
        }
      }
      return P;
    };
    return tour;
  }

  return {
    PI: PI, TAU: TAU, DEG: DEG, MODES: MODES, MODE_LABELS: MODE_LABELS,
    DOLLHOUSE_STYLE_LABELS: DOLLHOUSE_STYLE_LABELS, MAX_PANOS: MAX_PANOS, MAX_DH_SLOTS: MAX_DH_SLOTS,
    STEP_MS: STEP_MS, MODE_MS: MODE_MS,
    clamp: clamp, lerp: lerp, easeInOutCubic: easeInOutCubic, smoothstep: smoothstep, wrapPi: wrapPi, lerpAngle: lerpAngle,
    dot: dot, cross: cross, norm: norm,
    sheetToLocal: sheetToLocal, cameraBasis: cameraBasis, perspective: perspective, viewMatrix: viewMatrix, mul4: mul4,
    viewProjection: viewProjection, projectPoint: projectPoint, rayFromScreen: rayFromScreen, intersectPlaneZ: intersectPlaneZ,
    hitMarker: hitMarker, pointInPolygon: pointInPolygon, orbitPose: orbitPose, makeMapTransform: makeMapTransform,
    radarFan: radarFan, nearestPoint: nearestPoint, yawToAzimuth: yawToAzimuth, azimuthToYaw: azimuthToYaw,
    equirectUV: equirectUV, selectDollhousePanos: selectDollhousePanos, createTour: createTour
  };
});
