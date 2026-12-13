/* mHome 3D-тур (W6): составные низкополигональные 3D-силуэты мебели, кухни, сантехники и дверей.
   Работает в браузере (root.FurnitureMeshes) и в CommonJS Node.js.
   Локальная система предмета (метры):
     X: [-w/2, +w/2] ширина;
     Y: [-d/2, +d/2] глубина, где -Y это перед (лицо/фасад), +Y это спинка (к стене);
     Z: [0, h] высота от нижней отметки z0.
   Угол поворота yaw_deg: 0 = -Y, против часовой стрелки вокруг +Z. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./tour-core.js'));
  } else {
    root.FurnitureMeshes = factory(root.TourCore);
  }
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  var DEG = Core.DEG;
  var TAU = Core.TAU;

  var PALETTE = {
    boucleMilk: [0.92, 0.89, 0.84],
    boucleSeat: [0.90, 0.87, 0.81],
    bouclePillowA: [0.85, 0.80, 0.73],
    bouclePillowB: [0.95, 0.93, 0.89],
    sofaShadow: [0.23, 0.21, 0.20],

    frenchOak: [0.69, 0.53, 0.37],
    frenchOakEdge: [0.58, 0.43, 0.29],
    darkVeneer: [0.36, 0.27, 0.20],

    chairShell: [0.76, 0.72, 0.67],
    chairSeat: [0.80, 0.76, 0.71],
    workChairShell: [0.66, 0.63, 0.59],
    darkLeg: [0.20, 0.19, 0.18],

    travertine: [0.84, 0.79, 0.71],
    travertineCol: [0.77, 0.72, 0.64],
    bookCover: [0.88, 0.85, 0.80],
    bookSpine: [0.28, 0.31, 0.34],

    deskWhite: [0.93, 0.92, 0.90],
    deskFrame: [0.85, 0.84, 0.81],
    laptopSilver: [0.77, 0.79, 0.82],
    laptopKey: [0.22, 0.23, 0.25],
    takkuStem: [0.26, 0.26, 0.28],
    takkuShade: [0.97, 0.94, 0.85],

    rugBase: [0.78, 0.74, 0.68],
    rugBorder: [0.71, 0.67, 0.61],
    rugAccent: [0.83, 0.80, 0.74],

    joinerySatin: [0.91, 0.90, 0.87],
    joineryUpper: [0.93, 0.92, 0.89],
    joineryCarcass: [0.83, 0.81, 0.78],
    joinerySeam: [0.64, 0.62, 0.59],
    toeKick: [0.19, 0.19, 0.20],
    calacatta: [0.94, 0.92, 0.90],
    calacattaVein: [0.71, 0.63, 0.64],
    sinkDark: [0.17, 0.18, 0.19],
    applianceGlass: [0.11, 0.12, 0.14],
    applianceRim: [0.28, 0.29, 0.31],
    hobRing: [0.25, 0.22, 0.22],
    ledWarm: [0.98, 0.93, 0.80],

    ceramicWhite: [0.96, 0.96, 0.97],
    ceramicInner: [0.90, 0.91, 0.93],
    vanityBody: [0.87, 0.84, 0.80],
    mirrorSilver: [0.85, 0.90, 0.94],
    mirrorBack: [0.72, 0.74, 0.75],
    showerTile: [0.82, 0.80, 0.77],
    showerFloor: [0.77, 0.75, 0.72],
    showerGlass: [0.66, 0.85, 0.91],
    laundryWhite: [0.92, 0.92, 0.93],
    blackMetal: [0.15, 0.16, 0.17],
    chromeMetal: [0.78, 0.80, 0.82],

    bedHeadboard: [0.84, 0.80, 0.75],
    bedBase: [0.80, 0.76, 0.70],
    mattress: [0.96, 0.95, 0.93],
    bedThrow: [0.69, 0.64, 0.57],

    artFrame: [0.24, 0.22, 0.20],
    artCanvas: [0.89, 0.86, 0.81],
    artShape: [0.66, 0.58, 0.49],

    doorLeaf: [0.91, 0.90, 0.87],
    doorFrame: [0.86, 0.85, 0.82],
    doorInset: [0.85, 0.84, 0.81]
  };

  function createCollector() {
    return { pos: [], nrm: [], col: [], room: [] };
  }

  function finishCollector(c) {
    return {
      pos: new Float32Array(c.pos),
      nrm: new Float32Array(c.nrm),
      col: new Float32Array(c.col),
      room: new Float32Array(c.room),
      count: c.pos.length / 3
    };
  }

  function appendMeshData(dst, src) {
    if (!src || !src.count) return;
    for (var i = 0; i < src.pos.length; i++) {
      dst.pos.push(src.pos[i]);
      dst.nrm.push(src.nrm[i]);
      dst.col.push(src.col[i]);
    }
    for (var j = 0; j < src.room.length; j++) dst.room.push(src.room[j]);
  }

  function emitTri(target, a, b, c, hintN, col, roomIdx) {
    var e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    var e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    var cr = Core.cross(e1, e2);
    var area2 = Math.hypot(cr[0], cr[1], cr[2]);
    if (!(area2 > 1e-10)) return;
    var n = hintN ? Core.norm(hintN) : [cr[0] / area2, cr[1] / area2, cr[2] / area2];
    var nl = Math.hypot(n[0], n[1], n[2]);
    if (!(nl > 1e-8)) n = [cr[0] / area2, cr[1] / area2, cr[2] / area2];
    if (Core.dot(cr, n) < 0) {
      var tmp = b; b = c; c = tmp;
    }
    var verts = [a, b, c];
    var ri = Number.isFinite(roomIdx) ? roomIdx : -1;
    for (var i = 0; i < 3; i++) {
      target.pos.push(verts[i][0], verts[i][1], verts[i][2]);
      target.nrm.push(n[0], n[1], n[2]);
      target.col.push(col[0], col[1], col[2]);
      target.room.push(ri);
    }
  }

  function emitQuad(target, a, b, c, d, n, col, roomIdx) {
    emitTri(target, a, b, c, n, col, roomIdx);
    emitTri(target, a, c, d, n, col, roomIdx);
  }

  function makeLocalCtx(cx, cy, z0, yawRad, roomIdx, opaque, glass) {
    var cosY = Math.cos(yawRad), sinY = Math.sin(yawRad);
    function P(lx, ly, lz) {
      return [cx + lx * cosY - ly * sinY, cy + lx * sinY + ly * cosY, z0 + lz];
    }
    function N(nx, ny, nz) {
      return Core.norm([nx * cosY - ny * sinY, nx * sinY + ny * cosY, nz]);
    }
    function tri(a, b, c, ln, col, isGlass) {
      var dst = isGlass ? glass : opaque;
      var wn = ln ? N(ln[0], ln[1], ln[2]) : null;
      emitTri(dst, P(a[0], a[1], a[2]), P(b[0], b[1], b[2]), P(c[0], c[1], c[2]), wn, col, roomIdx);
    }
    function quad(a, b, c, d, ln, col, isGlass) {
      var dst = isGlass ? glass : opaque;
      var wn = ln ? N(ln[0], ln[1], ln[2]) : null;
      var wa = P(a[0], a[1], a[2]), wb = P(b[0], b[1], b[2]), wc = P(c[0], c[1], c[2]), wd = P(d[0], d[1], d[2]);
      emitQuad(dst, wa, wb, wc, wd, wn, col, roomIdx);
      if (isGlass) {
        var backN = wn ? [-wn[0], -wn[1], -wn[2]] : null;
        emitQuad(dst, wa, wd, wc, wb, backN, col, roomIdx);
      }
    }
    function box(x0, x1, y0, y1, lz0, lz1, col, opts) {
      if (x1 - x0 <= 1e-5 || y1 - y0 <= 1e-5 || lz1 - lz0 <= 1e-5) return;
      opts = opts || {};
      var isG = !!opts.glass;
      var topCol = opts.topCol || col;
      var frontCol = opts.frontCol || col;
      var sideCol = opts.sideCol || col;
      // Верх (+Z)
      if (!opts.skipTop) {
        quad([x0, y0, lz1], [x1, y0, lz1], [x1, y1, lz1], [x0, y1, lz1], [0, 0, 1], topCol, isG);
      }
      // Низ (-Z): пропускаем если стоит прямо на полу
      if (!opts.skipBottom && (lz0 > 0.004 || isG)) {
        quad([x0, y1, lz0], [x1, y1, lz0], [x1, y0, lz0], [x0, y0, lz0], [0, 0, -1], sideCol, isG);
      }
      // Перед (-Y)
      quad([x0, y0, lz0], [x1, y0, lz0], [x1, y0, lz1], [x0, y0, lz1], [0, -1, 0], frontCol, isG);
      // Спинка (+Y)
      quad([x1, y1, lz0], [x0, y1, lz0], [x0, y1, lz1], [x1, y1, lz1], [0, 1, 0], sideCol, isG);
      // Лево (-X)
      quad([x0, y1, lz0], [x0, y0, lz0], [x0, y0, lz1], [x0, y1, lz1], [-1, 0, 0], sideCol, isG);
      // Право (+X)
      quad([x1, y0, lz0], [x1, y1, lz0], [x1, y1, lz1], [x1, y0, lz1], [1, 0, 0], sideCol, isG);
    }
    function bevelBox(x0, x1, y0, y1, lz0, lz1, bxy, bz, col, skipBot) {
      var wx = x1 - x0, wy = y1 - y0, wz = lz1 - lz0;
      if (wx <= 1e-5 || wy <= 1e-5 || wz <= 1e-5) return;
      bxy = Math.min(bxy, wx * 0.32, wy * 0.32);
      bz = Math.min(bz, wz * 0.45);
      var zm = lz1 - bz;
      // Нижняя прямая часть
      if (zm - lz0 > 1e-5) {
        quad([x0, y0, lz0], [x1, y0, lz0], [x1, y0, zm], [x0, y0, zm], [0, -1, 0], col, false);
        quad([x1, y1, lz0], [x0, y1, lz0], [x0, y1, zm], [x1, y1, zm], [0, 1, 0], col, false);
        quad([x0, y1, lz0], [x0, y0, lz0], [x0, y0, zm], [x0, y1, zm], [-1, 0, 0], col, false);
        quad([x1, y0, lz0], [x1, y1, lz0], [x1, y1, zm], [x1, y0, zm], [1, 0, 0], col, false);
      }
      if (!skipBot && lz0 > 0.004) {
        quad([x0, y1, lz0], [x1, y1, lz0], [x1, y0, lz0], [x0, y0, lz0], [0, 0, -1], col, false);
      }
      var ix0 = x0 + bxy, ix1 = x1 - bxy, iy0 = y0 + bxy, iy1 = y1 - bxy;
      // Верхняя площадка
      quad([ix0, iy0, lz1], [ix1, iy0, lz1], [ix1, iy1, lz1], [ix0, iy1, lz1], [0, 0, 1], col, false);
      // 4 скоса фаски
      quad([x0, y0, zm], [x1, y0, zm], [ix1, iy0, lz1], [ix0, iy0, lz1], [0, -bz, bxy], col, false);
      quad([x1, y1, zm], [x0, y1, zm], [ix0, iy1, lz1], [ix1, iy1, lz1], [0, bz, bxy], col, false);
      quad([x0, y1, zm], [x0, y0, zm], [ix0, iy0, lz1], [ix0, iy1, lz1], [-bz, 0, bxy], col, false);
      quad([x1, y0, zm], [x1, y1, zm], [ix1, iy1, lz1], [ix1, iy0, lz1], [bz, 0, bxy], col, false);
    }
    function cylinderZ(cxL, cyL, rxBot, ryBot, rxTop, ryTop, lz0, lz1, segs, col, opts) {
      opts = opts || {};
      segs = Math.max(4, segs || 16);
      var topCol = opts.topCol || col;
      var sideCol = opts.sideCol || col;
      var capTop = opts.capTop !== false;
      var capBot = opts.capBot != null ? opts.capBot : (lz0 > 0.004);
      for (var i = 0; i < segs; i++) {
        var a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
        var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        var b0 = [cxL + rxBot * c0, cyL + ryBot * s0, lz0];
        var b1 = [cxL + rxBot * c1, cyL + ryBot * s1, lz0];
        var t1 = [cxL + rxTop * c1, cyL + ryTop * s1, lz1];
        var t0 = [cxL + rxTop * c0, cyL + ryTop * s0, lz1];
        var am = (a0 + a1) * 0.5;
        var nz = ((rxBot - rxTop) / Math.max(lz1 - lz0, 1e-4)) * 0.5;
        quad(b0, b1, t1, t0, [Math.cos(am) / Math.max(rxTop + rxBot, 1e-4), Math.sin(am) / Math.max(ryTop + ryBot, 1e-4), nz], sideCol, false);
        if (capTop && rxTop > 1e-5 && ryTop > 1e-5) {
          tri([cxL, cyL, lz1], t0, t1, [0, 0, 1], topCol, false);
        }
        if (capBot && rxBot > 1e-5 && ryBot > 1e-5) {
          tri([cxL, cyL, lz0], b1, b0, [0, 0, -1], sideCol, false);
        }
      }
    }
    function taperedLeg(xBot, yBot, xTop, yTop, rBot, rTop, lz0, lz1, segs, col) {
      segs = Math.max(4, segs || 6);
      for (var i = 0; i < segs; i++) {
        var a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
        var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        var b0 = [xBot + rBot * c0, yBot + rBot * s0, lz0];
        var b1 = [xBot + rBot * c1, yBot + rBot * s1, lz0];
        var t1 = [xTop + rTop * c1, yTop + rTop * s1, lz1];
        var t0 = [xTop + rTop * c0, yTop + rTop * s0, lz1];
        var am = (a0 + a1) * 0.5;
        quad(b0, b1, t1, t0, [Math.cos(am), Math.sin(am), 0.12], col, false);
      }
    }
    function frontDiskY(cxL, yFace, czL, rOuter, rInner, depth, segs, rimCol, glassCol) {
      segs = Math.max(8, segs || 12);
      var yOut = yFace - depth;
      for (var i = 0; i < segs; i++) {
        var a0 = (i / segs) * TAU, a1 = ((i + 1) / segs) * TAU;
        var c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
        // Внешний обод люка (выступает вперед к -Y)
        var ob0 = [cxL + rOuter * c0, yFace, czL + rOuter * s0];
        var ob1 = [cxL + rOuter * c1, yFace, czL + rOuter * s1];
        var of1 = [cxL + rOuter * c1, yOut, czL + rOuter * s1];
        var of0 = [cxL + rOuter * c0, yOut, czL + rOuter * s0];
        var if1 = [cxL + rInner * c1, yOut, czL + rInner * s1];
        var if0 = [cxL + rInner * c0, yOut, czL + rInner * s0];
        var am = (a0 + a1) * 0.5;
        quad(ob0, ob1, of1, of0, [Math.cos(am), -0.25, Math.sin(am)], rimCol, false);
        quad(if0, if1, of1, of0, [0, -1, 0], rimCol, false);
        tri([cxL, yOut + depth * 0.35, czL], if1, if0, [0, -1, 0], glassCol, false);
      }
    }
    return {
      P: P, N: N, tri: tri, quad: quad, box: box, bevelBox: bevelBox,
      cylinderZ: cylinderZ, taperedLeg: taperedLeg, frontDiskY: frontDiskY
    };
  }

  function classifyAsset(assetId, item) {
    var s = String(assetId || '').toUpperCase();
    var slot = String((item && item.slot_id) || '').toUpperCase();
    var combined = s + ' ' + slot;
    if (/SOFA/.test(combined)) return 'SOFA';
    if (/DINING-TABLE/.test(combined)) return 'DINING-TABLE';
    if (/WORK-CHAIR/.test(combined)) return 'WORK-CHAIR';
    if (/DINING-CHAIR|CHAIR/.test(combined)) return 'DINING-CHAIR';
    if (/COFFEE/.test(combined)) return 'COFFEE';
    if (/TAKKU/.test(combined)) return 'TAKKU';
    if (/DESK/.test(combined)) return 'DESK';
    if (/RUG/.test(combined)) return 'RUG';
    if (/KITCHEN/.test(combined) && !/LED/.test(combined)) return 'KITCHEN';
    if (/MIRROR/.test(combined)) return 'MIRROR';
    if (/VANITY/.test(combined)) return 'VANITY';
    if (/TOILET/.test(combined)) return 'TOILET';
    if (/FLUSH/.test(combined)) return 'FLUSH';
    if (/SHOWER-SCREEN/.test(combined)) return 'SHOWER-SCREEN';
    if (/SHOWER-TRAY|WALK-IN-SHOWER/.test(combined)) return 'SHOWER-TRAY';
    if (/SHOWER-DRAIN/.test(combined)) return 'SHOWER-DRAIN';
    if (/SHOWER/.test(combined)) return 'SHOWER';
    if (/LAUNDRY/.test(combined)) return 'LAUNDRY';
    if (/TOWEL/.test(combined)) return 'TOWEL';
    if (/NIGHTSTAND|BED-CLUSTER/.test(combined)) return 'NIGHTSTAND';
    if (/BED-POUF|POUF/.test(combined)) return 'POUF';
    if (/(^|[^A-Z])BED([^A-Z]|$)/.test(combined)) return 'BED';
    if (/HALLWAY-UNIT|PARAM-HALL/.test(combined)) return 'HALLWAY-UNIT';
    if (/WARDROBE|STORAGE/.test(combined)) return 'WARDROBE';
    if (/CONSOLE/.test(combined)) return 'CONSOLE';
    if (/(^|[^A-Z])TV([^A-Z]|$)/.test(combined)) return 'TV';
    if (/ART/.test(combined)) return 'ART';
    if (/BOOKS/.test(combined)) return 'BOOKS';
    if (/PENDANT/.test(combined)) return 'PENDANT';
    if (/SCONCE/.test(combined)) return 'SCONCE';
    if (/SPOT/.test(combined)) return 'SPOT';
    if (/TRACK|CEILING|LED/.test(combined)) return 'TRACK';
    if (/MIXER/.test(combined)) return 'MIXER';
    if (/HOOKS/.test(combined)) return 'HOOKS';
    if (/BATH-ZARA/.test(combined)) return 'BATH-ACCESSORY';
    return 'GENERIC';
  }

  /* ---------- Генераторы силуэтов по категориям ---------- */

  function buildSofa(ctx, w, d, h) {
    var armW = Core.clamp(w * 0.11, 0.16, 0.26);
    var backD = Core.clamp(d * 0.24, 0.20, 0.28);
    var legH = 0.035;
    var baseH = Core.clamp(h * 0.24, 0.16, 0.22);
    var seatTop = Core.clamp(h * 0.54, 0.40, 0.46);
    var armTop = Core.clamp(h * 0.74, 0.56, 0.64);
    // Теневой подрамник и мягкое основание
    ctx.box(-w * 0.46, w * 0.46, -d * 0.45, d * 0.46, 0, legH, PALETTE.sofaShadow, { skipBottom: true });
    ctx.bevelBox(-w / 2, w / 2, -d / 2, d / 2, legH, baseH, 0.025, 0.02, PALETTE.boucleMilk, true);
    // Спинка вдоль +Y
    ctx.bevelBox(-w / 2 + armW * 0.35, w / 2 - armW * 0.35, d / 2 - backD, d / 2, baseH - 0.01, h, 0.045, 0.045, PALETTE.boucleMilk, true);
    // 2 скругленных подлокотника по бокам
    ctx.bevelBox(-w / 2, -w / 2 + armW, -d / 2, d / 2, baseH - 0.01, armTop, 0.04, 0.045, PALETTE.boucleMilk, true);
    ctx.bevelBox(w / 2 - armW, w / 2, -d / 2, d / 2, baseH - 0.01, armTop, 0.04, 0.045, PALETTE.boucleMilk, true);
    // Подушки сиденья с фаской (2 или 3 в зависимости от ширины)
    var innerW = w - 2 * armW;
    var nSeats = w >= 2.5 ? 3 : 2;
    var gap = 0.014;
    var sw = (innerW - gap * (nSeats - 1)) / nSeats;
    for (var i = 0; i < nSeats; i++) {
      var sx0 = -innerW / 2 + i * (sw + gap);
      ctx.bevelBox(sx0, sx0 + sw, -d / 2 + 0.015, d / 2 - backD + 0.02, baseH - 0.005, seatTop, 0.035, 0.035, PALETTE.boucleSeat, true);
    }
    // Декоративные подушки у спинки и подлокотников
    var pw = Math.min(0.42, innerW * 0.26), pd = 0.14, ph = Math.min(h * 0.94, seatTop + 0.30);
    var py1 = d / 2 - backD + 0.01;
    ctx.bevelBox(-innerW / 2 + 0.03, -innerW / 2 + 0.03 + pw, py1 - pd, py1, seatTop - 0.01, ph, 0.03, 0.035, PALETTE.bouclePillowA, true);
    ctx.bevelBox(innerW / 2 - 0.03 - pw, innerW / 2 - 0.03, py1 - pd, py1, seatTop - 0.01, ph, 0.03, 0.035, PALETTE.bouclePillowB, true);
    if (innerW > 1.3) {
      ctx.bevelBox(-pw * 0.42, pw * 0.42, py1 - pd * 0.95, py1, seatTop - 0.01, ph - 0.04, 0.028, 0.03, PALETTE.bouclePillowA, true);
    }
  }

  function buildDiningTable(ctx, w, d, h) {
    var topThick = 0.032; // строго 32 мм по ТЗ
    var zUnder = Math.max(0.1, h - topThick);
    var rx = w / 2, ry = d / 2;
    // Круглая/овальная столешница теплого французского дуба (24 сегмента)
    ctx.cylinderZ(0, 0, rx, ry, rx, ry, zUnder, h, 24, PALETTE.frenchOak, {
      topCol: PALETTE.frenchOak,
      sideCol: PALETTE.frenchOakEdge,
      capBot: true
    });
    // Кольцевое подстолье
    ctx.cylinderZ(0, 0, rx * 0.62, ry * 0.62, rx * 0.64, ry * 0.64, zUnder - 0.055, zUnder, 12, PALETTE.frenchOakEdge, {
      capTop: false,
      capBot: true
    });
    // 4 сужающиеся книзу ножки
    var legAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
    for (var i = 0; i < 4; i++) {
      var a = legAngles[i], ca = Math.cos(a), sa = Math.sin(a);
      ctx.taperedLeg(
        rx * 0.72 * ca, ry * 0.72 * sa,
        rx * 0.54 * ca, ry * 0.54 * sa,
        0.019, 0.032, 0, zUnder - 0.01, 6, PALETTE.frenchOakEdge
      );
    }
  }

  function buildChair(ctx, w, d, h, isWork) {
    var seatZ0 = Core.clamp(h * 0.52, 0.40, 0.45);
    var seatZ1 = seatZ0 + 0.055;
    var shellCol = isWork ? PALETTE.workChairShell : PALETTE.chairShell;
    var seatCol = isWork ? PALETTE.workChairShell : PALETTE.chairSeat;
    // Мягкое скругленное сиденье
    ctx.cylinderZ(0, -d * 0.03, w * 0.44, d * 0.43, w * 0.46, d * 0.45, seatZ0, seatZ1, 14, seatCol, { capBot: true });
    // Изогнутая полукруглая спинка-ракушка вдоль задней стороны (+Y) с переходом в подлокотники
    var segs = 7;
    var rOutX = w * 0.48, rOutY = d * 0.47;
    var thick = 0.042;
    var rInX = Math.max(0.08, rOutX - thick), rInY = Math.max(0.08, rOutY - thick);
    for (var i = 0; i < segs; i++) {
      var t0 = i / segs, t1 = (i + 1) / segs;
      var a0 = -0.10 * Math.PI + t0 * 1.20 * Math.PI;
      var a1 = -0.10 * Math.PI + t1 * 1.20 * Math.PI;
      // Плавный подъем высоты спинки к центру (+Y, sin = 1)
      var h0 = seatZ1 + (h - seatZ1) * (0.35 + 0.65 * Math.max(0, Math.sin(a0)));
      var h1 = seatZ1 + (h - seatZ1) * (0.35 + 0.65 * Math.max(0, Math.sin(a1)));
      var ox0 = rOutX * Math.cos(a0), oy0 = rOutY * Math.sin(a0);
      var ox1 = rOutX * Math.cos(a1), oy1 = rOutY * Math.sin(a1);
      var ix0 = rInX * Math.cos(a0), iy0 = rInY * Math.sin(a0);
      var ix1 = rInX * Math.cos(a1), iy1 = rInY * Math.sin(a1);
      var am = (a0 + a1) * 0.5;
      // Внешняя стенка ракушки
      ctx.quad([ox0, oy0, seatZ0 + 0.02], [ox1, oy1, seatZ0 + 0.02], [ox1, oy1, h1], [ox0, oy0, h0], [Math.cos(am), Math.sin(am), 0.05], shellCol, false);
      // Внутренняя стенка ракушки
      ctx.quad([ix1, iy1, seatZ1 - 0.01], [ix0, iy0, seatZ1 - 0.01], [ix0, iy0, h0], [ix1, iy1, h1], [-Math.cos(am), -Math.sin(am), 0.08], seatCol, false);
      // Верхний кант спинки
      ctx.quad([ix0, iy0, h0], [ox0, oy0, h0], [ox1, oy1, h1], [ix1, iy1, h1], [0, 0, 1], shellCol, false);
      if (i === 0) {
        ctx.quad([ix0, iy0, seatZ1 - 0.01], [ox0, oy0, seatZ0 + 0.02], [ox0, oy0, h0], [ix0, iy0, h0], [Math.sin(a0), -Math.cos(a0), 0], shellCol, false);
      }
      if (i === segs - 1) {
        ctx.quad([ox1, oy1, seatZ0 + 0.02], [ix1, iy1, seatZ1 - 0.01], [ix1, iy1, h1], [ox1, oy1, h1], [-Math.sin(a1), Math.cos(a1), 0], shellCol, false);
      }
    }
    // 4 ножки
    var signs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    if (isWork) {
      // Центральная опора + 4 наклонных луча к полу
      ctx.cylinderZ(0, 0, 0.024, 0.024, 0.028, 0.028, 0.14, seatZ0, 8, PALETTE.darkLeg, { capTop: false, capBot: false });
      for (var k = 0; k < 4; k++) {
        var sx = signs[k][0], sy = signs[k][1];
        ctx.taperedLeg(sx * w * 0.38, sy * d * 0.38, sx * 0.03, sy * 0.03, 0.016, 0.020, 0, 0.16, 5, PALETTE.darkLeg);
      }
    } else {
      for (var j = 0; j < 4; j++) {
        var lx = signs[j][0], ly = signs[j][1];
        ctx.taperedLeg(lx * w * 0.38, ly * d * 0.38, lx * w * 0.28, ly * d * 0.28, 0.013, 0.020, 0, seatZ0 + 0.01, 5, PALETTE.darkLeg);
      }
    }
  }

  function buildCoffeeTable(ctx, w, d, h, hasSeparateBooks) {
    var topThick = Core.clamp(h * 0.095, 0.028, 0.038);
    var zTop0 = Math.max(0.08, h - topThick);
    // Овальная травертиновая столешница (24 сегмента)
    ctx.cylinderZ(0, 0, w * 0.49, d * 0.49, w * 0.49, d * 0.49, zTop0, h, 24, PALETTE.travertine, {
      topCol: PALETTE.travertine,
      sideCol: PALETTE.travertineCol,
      capBot: true
    });
    // 2 цилиндрические опоры-колонны
    var majorX = w >= d;
    var sep = (majorX ? w : d) * 0.24;
    var colR = Math.min(w, d) * 0.16;
    if (majorX) {
      ctx.cylinderZ(-sep, 0, colR, colR, colR * 0.94, colR * 0.94, 0, zTop0, 14, PALETTE.travertineCol, { capTop: false, capBot: false });
      ctx.cylinderZ(sep, 0, colR, colR, colR * 0.94, colR * 0.94, 0, zTop0, 14, PALETTE.travertineCol, { capTop: false, capBot: false });
    } else {
      ctx.cylinderZ(0, -sep, colR, colR, colR * 0.94, colR * 0.94, 0, zTop0, 14, PALETTE.travertineCol, { capTop: false, capBot: false });
      ctx.cylinderZ(0, sep, colR, colR, colR * 0.94, colR * 0.94, 0, zTop0, 14, PALETTE.travertineCol, { capTop: false, capBot: false });
    }
    // Декоративная книга сверху (если нет отдельного ассета BOOKS над столиком)
    if (!hasSeparateBooks) {
      var bw = Math.min(0.22, w * 0.32), bd = Math.min(0.17, d * 0.26);
      ctx.box(-bw * 0.5, bw * 0.5, -bd * 0.5, bd * 0.5, h, h + 0.026, PALETTE.bookCover, {
        frontCol: PALETTE.bookSpine,
        skipBottom: true
      });
    }
  }

  function addTakkuMushroomLamp(ctx, cxL, cyL, baseZ, lampH) {
    var rBase = 0.055;
    var rStem = 0.013;
    var rShade = 0.125;
    var stemTop = baseZ + lampH * 0.78;
    var topZ = baseZ + lampH;
    ctx.cylinderZ(cxL, cyL, rBase, rBase, rBase * 0.9, rBase * 0.9, baseZ, baseZ + 0.014, 12, PALETTE.takkuStem, { capBot: false });
    ctx.cylinderZ(cxL, cyL, rStem, rStem, rStem, rStem, baseZ + 0.014, stemTop, 10, PALETTE.takkuStem, { capTop: false, capBot: false });
    // Широкая шляпка-грибок Takku
    ctx.cylinderZ(cxL, cyL, rShade, rShade, rShade * 0.58, rShade * 0.58, stemTop - 0.015, topZ - 0.018, 16, PALETTE.takkuShade, { capTop: false, capBot: true });
    ctx.cylinderZ(cxL, cyL, rShade * 0.58, rShade * 0.58, 0.01, 0.01, topZ - 0.018, topZ, 16, PALETTE.takkuShade, { capTop: true, capBot: false });
  }

  function buildDesk(ctx, w, d, h, hasSeparateTakku) {
    var topThick = 0.032;
    var drawerH = 0.058;
    var legT = 0.034;
    // Тонкая белая столешница и скрытый подстольный ящик
    ctx.box(-w / 2, w / 2, -d / 2, d / 2, h - topThick, h, PALETTE.deskWhite, {});
    ctx.box(-w / 2 + legT, w / 2 - legT, -d / 2 + 0.025, d * 0.35, h - topThick - drawerH, h - topThick, PALETTE.deskFrame, {
      frontCol: PALETTE.deskWhite
    });
    // Две боковые опоры-рамы с нижней перекладиной
    ctx.box(-w / 2 + 0.012, -w / 2 + 0.012 + legT, -d * 0.44, d * 0.44, 0, h - topThick, PALETTE.deskFrame, { skipBottom: true });
    ctx.box(w / 2 - 0.012 - legT, w / 2 - 0.012, -d * 0.44, d * 0.44, 0, h - topThick, PALETTE.deskFrame, { skipBottom: true });
    ctx.box(-w / 2 + 0.012 + legT, w / 2 - 0.012 - legT, d * 0.34, d * 0.39, 0.14, 0.18, PALETTE.deskFrame, {});
    // Закрытый серебристый ноутбук по центру ближе к переднему краю (-Y)
    var lw = Math.min(0.34, w * 0.32), ld = Math.min(0.24, d * 0.42);
    var ly0 = -d * 0.36;
    ctx.bevelBox(-lw / 2, lw / 2, ly0, ly0 + ld, h, h + 0.014, 0.008, 0.004, PALETTE.laptopSilver, true);
    ctx.box(-lw * 0.12, lw * 0.12, ly0 - 0.001, ly0 + 0.006, h + 0.006, h + 0.010, PALETTE.laptopKey, { skipBottom: true });
    // Настольная лампа-грибок Takku на углу стола (если нет отдельного дочернего ассета TAKKU)
    if (!hasSeparateTakku) {
      addTakkuMushroomLamp(ctx, w * 0.32, d * 0.22, h, 0.34);
    }
  }

  function buildTakkuSet(ctx, w, d, h) {
    var lampH = Core.clamp(h, 0.28, 0.40);
    addTakkuMushroomLamp(ctx, -w * 0.15, 0, 0, lampH);
    // Декоративный настольный лоток/блокнот рядом с лампой
    if (w > 0.24) {
      ctx.box(w * 0.06, w * 0.42, -d * 0.32, d * 0.32, 0, 0.022, PALETTE.bookCover, {
        frontCol: PALETTE.bookSpine,
        skipBottom: true
      });
    }
  }

  function buildRug(ctx, w, d, h) {
    var rh = Math.min(Math.max(h, 0.010), 0.014); // тонкий ковер ~12 мм
    var b = Math.min(0.11, Math.min(w, d) * 0.08);
    // Основной скошенный контур ковра
    ctx.bevelBox(-w / 2, w / 2, -d / 2, d / 2, 0, rh, 0.025, rh * 0.45, PALETTE.rugBorder, true);
    // Внутренние геометрические меланжевые полосы без Z-fighting (+0.8 мм ступенька ворса)
    var ix = w / 2 - b, iy = d / 2 - b;
    if (ix > 0.12 && iy > 0.12) {
      ctx.box(-ix, ix, -iy, iy, rh, rh + 0.0008, PALETTE.rugBase, { skipBottom: true });
      ctx.box(-ix * 0.65, ix * 0.65, -iy * 0.72, -iy * 0.10, rh + 0.0008, rh + 0.0015, PALETTE.rugAccent, { skipBottom: true });
      ctx.box(-ix * 0.65, ix * 0.65, iy * 0.08, iy * 0.72, rh + 0.0008, rh + 0.0015, PALETTE.rugBorder, { skipBottom: true });
    }
  }

  function buildKitchenStandaloneItem(ctx, w, d, h) {
    // Универсальный составной кухонный гарнитур, если передан одним item с KITCHEN
    var toeH = 0.10, toeRecess = 0.06;
    var baseTop = Math.min(0.86, h * 0.34);
    var workTop = Math.min(0.90, baseTop + 0.04);
    var nicheTop = Math.min(1.50, h * 0.60);
    var upperSplit = Math.min(2.20, h * 0.85);
    var tallW = w > 1.6 ? Math.min(0.60, w * 0.25) : 0;
    var workX0 = -w / 2, workX1 = w / 2 - tallW;

    // Цоколь с отступом
    ctx.box(-w / 2 + 0.01, w / 2 - 0.01, -d / 2 + toeRecess, d / 2, 0, toeH, PALETTE.toeKick, { skipBottom: true });
    // Пенал с духовкой и СВЧ справа (если позволяет ширина)
    if (tallW > 0.35) {
      var tx0 = workX1 + 0.003, tx1 = w / 2;
      ctx.box(tx0, tx1, -d / 2, d / 2, toeH, h, PALETTE.joinerySatin, { sideCol: PALETTE.joineryCarcass });
      if (h > 1.85) {
        ctx.box(tx0 + 0.02, tx1 - 0.02, -d / 2 - 0.006, -d / 2 + 0.002, 0.90, 1.48, PALETTE.applianceGlass, {});
        ctx.box(tx0 + 0.06, tx1 - 0.06, -d / 2 - 0.022, -d / 2 - 0.010, 1.43, 1.45, PALETTE.chromeMetal, {});
        ctx.box(tx0 + 0.02, tx1 - 0.02, -d / 2 - 0.006, -d / 2 + 0.002, 1.50, 1.86, PALETTE.applianceGlass, {});
      }
    }
    // Нижние базы с фасадами
    var workW = workX1 - workX0;
    var nBases = Math.max(1, Math.round(workW / 0.65));
    var bw = workW / nBases;
    for (var i = 0; i < nBases; i++) {
      var bx0 = workX0 + i * bw + 0.002, bx1 = workX0 + (i + 1) * bw - 0.002;
      ctx.box(bx0, bx1, -d / 2, d / 2, toeH, baseTop, PALETTE.joinerySatin, { sideCol: PALETTE.joineryCarcass });
    }
    // Мраморная столешница и фартук Calacatta
    ctx.box(workX0, workX1, -d / 2 - 0.012, d / 2, baseTop, workTop, PALETTE.calacatta, { sideCol: PALETTE.calacattaVein });
    if (nicheTop > workTop + 0.1) {
      ctx.box(workX0, workX1, d / 2 - 0.022, d / 2, workTop, nicheTop, PALETTE.calacatta, { frontCol: PALETTE.calacatta });
    }
    // Темная мойка + смеситель и темная варочная панель
    if (workW > 0.9) {
      var sx = workX0 + workW * 0.25;
      ctx.box(sx - 0.22, sx + 0.22, -d * 0.30, d * 0.26, workTop, workTop + 0.006, PALETTE.sinkDark, { skipBottom: true });
      ctx.cylinderZ(sx, d * 0.32, 0.014, 0.014, 0.012, 0.012, workTop, workTop + 0.24, 8, PALETTE.blackMetal, {});
      ctx.box(sx - 0.01, sx + 0.01, d * 0.14, d * 0.32, workTop + 0.22, workTop + 0.24, PALETTE.blackMetal, {});
      var hx = workX0 + workW * 0.75;
      ctx.box(hx - 0.24, hx + 0.24, -d * 0.34, d * 0.28, workTop, workTop + 0.006, PALETTE.applianceGlass, { skipBottom: true });
    }
    // Средний и верхний ярусы шкафов до потолка
    if (h > nicheTop + 0.2) {
      var midTop = Math.min(upperSplit, h);
      ctx.box(workX0, workX1, d / 2 - Math.min(0.36, d * 0.62), d / 2, nicheTop, midTop, PALETTE.joineryUpper, { sideCol: PALETTE.joineryCarcass });
      if (h > midTop + 0.05) {
        ctx.box(workX0, workX1, -d / 2, d / 2, midTop + 0.003, h, PALETTE.joinerySatin, { sideCol: PALETTE.joineryCarcass });
      }
    }
  }

  function buildVanity(ctx, w, d, h) {
    // Подвесная/напольная тумба + накладная чаша раковины
    var topThick = 0.028;
    var bodyTop = Math.max(0.05, h - topThick);
    var gapZ = bodyTop * 0.5;
    // Нижний и верхний ящики тумбы с теневым рустом
    ctx.box(-w / 2, w / 2, -d / 2 + 0.008, d / 2, 0, bodyTop, PALETTE.joineryCarcass, {});
    ctx.box(-w / 2 + 0.004, w / 2 - 0.004, -d / 2, -d / 2 + 0.018, 0.004, gapZ - 0.004, PALETTE.vanityBody, {});
    ctx.box(-w / 2 + 0.004, w / 2 - 0.004, -d / 2, -d / 2 + 0.018, gapZ + 0.004, bodyTop - 0.004, PALETTE.vanityBody, {});
    // Каменная столешница Calacatta
    ctx.box(-w / 2 - 0.004, w / 2 + 0.004, -d / 2 - 0.006, d / 2, bodyTop, h, PALETTE.calacatta, {});
    // Накладная овальная керамическая чаша раковины сверху
    var bowlH = 0.115;
    var bx = -w * 0.06, by = -d * 0.02;
    var rx = Math.min(0.26, w * 0.34), ry = Math.min(0.165, d * 0.36);
    ctx.cylinderZ(bx, by, rx * 0.86, ry * 0.86, rx, ry, h, h + bowlH, 16, PALETTE.ceramicWhite, {
      topCol: PALETTE.ceramicInner,
      capBot: false
    });
    // Донный клапан внутри чаши
    ctx.cylinderZ(bx, by, 0.024, 0.024, 0.024, 0.024, h + bowlH, h + bowlH + 0.004, 10, PALETTE.blackMetal, { capBot: false });
  }

  function buildMirror(ctx, w, d, h) {
    var backD = Math.max(0.010, d * 0.45);
    // Подложка с теплым кантом подсветки
    ctx.box(-w * 0.47, w * 0.47, d / 2 - backD, d / 2, h * 0.02, h * 0.98, PALETTE.ledWarm, {});
    // Тонкое светлое зеркальное полотно на стене
    ctx.box(-w / 2, w / 2, -d / 2, d / 2 - backD * 0.5, 0, h, PALETTE.mirrorSilver, {
      sideCol: PALETTE.mirrorBack,
      topCol: PALETTE.mirrorBack
    });
  }

  function buildToilet(ctx, w, d, h, hasSeparateFlush) {
    // Пристенный узел крепления у +Y + скругленная подвесная чаша + крышка
    var zBot = h < 0.45 ? 0.065 : 0.05;
    var backBlockD = d * 0.28;
    ctx.box(-w * 0.44, w * 0.44, d / 2 - backBlockD, d / 2, zBot, h * 0.96, PALETTE.ceramicWhite, {});
    // Подвесная овальная чаша
    var bowlCY = -d * 0.05;
    ctx.cylinderZ(0, bowlCY, w * 0.34, d * 0.34, w * 0.48, d * 0.45, zBot, h - 0.032, 14, PALETTE.ceramicWhite, {
      topCol: PALETTE.ceramicInner,
      capBot: true
    });
    // Сиденье/крышка сверху с мягкой фаской
    ctx.cylinderZ(0, bowlCY, w * 0.48, d * 0.45, w * 0.47, d * 0.44, h - 0.032, h, 14, PALETTE.ceramicWhite, {
      capBot: false
    });
    // Если отдельно нет FLUSH, добавляем аккуратную клавишу смыва на стене выше чаши
    if (!hasSeparateFlush) {
      ctx.box(-0.11, 0.11, d / 2 - 0.018, d / 2, h + 0.52, h + 0.67, PALETTE.chromeMetal, {});
      ctx.cylinderZ(-0.035, d / 2 - 0.020, 0.022, 0.004, 0.022, 0.004, h + 0.57, h + 0.62, 10, PALETTE.blackMetal, {});
      ctx.cylinderZ(0.035, d / 2 - 0.020, 0.015, 0.004, 0.015, 0.004, h + 0.58, h + 0.61, 10, PALETTE.blackMetal, {});
    }
  }

  function buildFlushPlate(ctx, w, d, h) {
    ctx.box(-w / 2, w / 2, -d / 2 + 0.004, d / 2, 0, h, PALETTE.chromeMetal, {});
    var rBig = Math.min(w, h) * 0.19, rSm = rBig * 0.68;
    ctx.frontDiskY(-w * 0.16, -d / 2 + 0.004, h * 0.5, rBig, rBig * 0.85, 0.005, 12, PALETTE.blackMetal, PALETTE.chromeMetal);
    ctx.frontDiskY(w * 0.18, -d / 2 + 0.004, h * 0.5, rSm, rSm * 0.82, 0.005, 10, PALETTE.blackMetal, PALETTE.chromeMetal);
  }

  function buildShowerTray(ctx, w, d, h) {
    var trayH = Math.max(h, 0.045);
    var curbW = Math.min(0.070, Math.min(w, d) * 0.12);
    var floorH = Math.max(0.018, trayH - 0.022);
    // Утопленное дно строительного поддона
    ctx.box(-w / 2 + curbW, w / 2 - curbW, -d / 2 + curbW, d / 2 - curbW, 0, floorH, PALETTE.showerFloor, { skipBottom: true });
    // 4 бортика по периметру
    ctx.box(-w / 2, w / 2, -d / 2, -d / 2 + curbW, 0, trayH, PALETTE.showerTile, { skipBottom: true });
    ctx.box(-w / 2, w / 2, d / 2 - curbW, d / 2, 0, trayH, PALETTE.showerTile, { skipBottom: true });
    ctx.box(-w / 2, -w / 2 + curbW, -d / 2 + curbW, d / 2 - curbW, 0, trayH, PALETTE.showerTile, { skipBottom: true });
    ctx.box(w / 2 - curbW, w / 2, -d / 2 + curbW, d / 2 - curbW, 0, trayH, PALETTE.showerTile, { skipBottom: true });
  }

  function buildShowerDrain(ctx, w, d, h) {
    ctx.box(-w / 2, w / 2, -d / 2, d / 2, 0, Math.max(h, 0.008), PALETTE.chromeMetal, { skipBottom: true });
  }

  function buildShowerScreen(ctx, w, d, h) {
    // Черный пристенный/напольный профиль + полупрозрачная стеклянная перегородка в буфер glass!
    var prof = 0.022;
    var glassT = Math.min(Math.max(d * 0.35, 0.010), 0.014);
    ctx.box(-w / 2, w / 2, -prof * 0.5, prof * 0.5, 0, prof, PALETTE.blackMetal, { skipBottom: true });
    ctx.box(w / 2 - prof, w / 2, -prof * 0.5, prof * 0.5, prof, h, PALETTE.blackMetal, {});
    // Верхняя штанга жесткости
    ctx.box(-w / 2, w / 2, -prof * 0.4, prof * 0.4, h - prof * 0.8, h, PALETTE.blackMetal, {});
    // Стеклянное полотно в буфер glass
    ctx.box(-w / 2 + 0.004, w / 2 - prof, -glassT / 2, glassT / 2, prof, h - prof * 0.8, PALETTE.showerGlass, { glass: true });
  }

  function buildShowerSystem(ctx, w, d, h) {
    // Смеситель, вертикальная штанга и верхняя круглая лейка тропического душа
    var backY = d / 2 - 0.03;
    ctx.box(-0.11, 0.11, backY - 0.06, d / 2, 0.15, 0.22, PALETTE.blackMetal, {});
    ctx.cylinderZ(0, backY, 0.012, 0.012, 0.012, 0.012, 0.20, h - 0.04, 8, PALETTE.blackMetal, {});
    // Горизонтальный кронштейн к тропической лейке
    ctx.box(-0.014, 0.014, -d * 0.25, backY, h - 0.055, h - 0.030, PALETTE.blackMetal, {});
    ctx.cylinderZ(0, -d * 0.22, 0.13, 0.13, 0.13, 0.13, h - 0.075, h - 0.055, 14, PALETTE.blackMetal, { capBot: true });
  }

  function buildLaundryColumn(ctx, w, d, h) {
    // Колонна стиральной (снизу) и сушильной (сверху) машин с двумя темными круглыми люками
    var midZ = h * 0.49;
    var shelfH = 0.032;
    ctx.bevelBox(-w / 2, w / 2, -d / 2 + 0.018, d / 2, 0, midZ - shelfH / 2, 0.015, 0.012, PALETTE.laundryWhite, true);
    // Разделительная выдвижная полка
    ctx.box(-w / 2 - 0.003, w / 2 + 0.003, -d / 2 + 0.010, d / 2, midZ - shelfH / 2, midZ + shelfH / 2, PALETTE.applianceRim, {});
    ctx.bevelBox(-w / 2, w / 2, -d / 2 + 0.018, d / 2, midZ + shelfH / 2, h, 0.015, 0.015, PALETTE.laundryWhite, true);
    // Панели управления с шайбами программ
    var ctrlH = 0.09;
    ctx.box(-w * 0.46, w * 0.46, -d / 2 + 0.010, -d / 2 + 0.020, midZ - shelfH / 2 - ctrlH - 0.02, midZ - shelfH / 2 - 0.02, PALETTE.applianceGlass, {});
    ctx.box(-w * 0.46, w * 0.46, -d / 2 + 0.010, -d / 2 + 0.020, h - ctrlH - 0.025, h - 0.025, PALETTE.applianceGlass, {});
    // 2 круглых темных люка на переднем фасаде (-Y)
    var rOuter = Math.min(w, h * 0.45) * 0.36;
    var rInner = rOuter * 0.78;
    ctx.frontDiskY(0, -d / 2 + 0.018, midZ * 0.44, rOuter, rInner, 0.028, 14, PALETTE.applianceRim, PALETTE.applianceGlass);
    ctx.frontDiskY(0, -d / 2 + 0.018, midZ + (h - midZ) * 0.44, rOuter, rInner, 0.028, 14, PALETTE.applianceRim, PALETTE.applianceGlass);
  }

  function buildTowelRail(ctx, w, d, h) {
    // Вертикальная лесенка полотенцесушителя с боковыми стойками и 6 перекладинами
    var railR = 0.015;
    var yRail = -d * 0.20;
    var xLeft = -w / 2 + 0.025, xRight = w / 2 - 0.025;
    ctx.cylinderZ(xLeft, yRail, railR, railR, railR, railR, 0, h, 8, PALETTE.blackMetal, {});
    ctx.cylinderZ(xRight, yRail, railR, railR, railR, railR, 0, h, 8, PALETTE.blackMetal, {});
    // Кронштейны к стене (+Y)
    var mounts = [h * 0.12, h * 0.88];
    for (var m = 0; m < mounts.length; m++) {
      var mz = mounts[m];
      ctx.box(xLeft - 0.012, xLeft + 0.012, yRail, d / 2, mz - 0.012, mz + 0.012, PALETTE.blackMetal, {});
      ctx.box(xRight - 0.012, xRight + 0.012, yRail, d / 2, mz - 0.012, mz + 0.012, PALETTE.blackMetal, {});
    }
    var nBars = Math.max(4, Math.min(7, Math.round(h / 0.17)));
    for (var i = 0; i < nBars; i++) {
      var bz = h * (0.10 + 0.80 * (i / (nBars - 1)));
      ctx.box(xLeft, xRight, yRail - 0.012, yRail + 0.012, bz - 0.010, bz + 0.010, PALETTE.blackMetal, {});
    }
  }

  function buildWardrobeUnit(ctx, w, d, h, isHallway) {
    var toeH = h > 1.2 ? 0.07 : 0.04;
    // Утопленный цоколь и основной корпус
    ctx.box(-w / 2 + 0.008, w / 2 - 0.008, -d / 2 + 0.035, d / 2, 0, toeH, PALETTE.toeKick, { skipBottom: true });
    ctx.box(-w / 2, w / 2, -d / 2 + 0.018, d / 2, toeH, h, PALETTE.joineryCarcass, {
      frontCol: PALETTE.joinerySeam
    });
    if (isHallway && w > 0.95) {
      // Комбинированный блок прихожей: слева открытая мягкая банкетка с нишей, справа шкаф с рустами
      var splitX = -w / 2 + w * 0.42;
      // Мягкая банкетка + ниша с деревянной отделкой
      ctx.box(-w / 2 + 0.018, splitX - 0.006, -d / 2 + 0.004, d / 2 - 0.018, toeH, 0.45, PALETTE.frenchOak, {});
      ctx.bevelBox(-w / 2 + 0.024, splitX - 0.012, -d / 2 + 0.010, d * 0.38, 0.45, 0.51, 0.02, 0.02, PALETTE.boucleMilk, true);
      if (h > 2.1) {
        ctx.box(-w / 2 + 0.004, splitX - 0.004, -d / 2, -d / 2 + 0.020, 2.05, h - 0.004, PALETTE.joinerySatin, {});
      }
      // Высокая створка шкафа справа
      ctx.box(splitX + 0.004, w / 2 - 0.004, -d / 2, -d / 2 + 0.020, toeH + 0.004, h - 0.004, PALETTE.joinerySatin, {});
      ctx.box(splitX + 0.018, splitX + 0.032, -d / 2 - 0.010, -d / 2 + 0.002, 0.85, 1.35, PALETTE.blackMetal, {});
      return;
    }
    // Вертикальные створки фасадов с теневыми рустами и профильными ручками
    var nDoors = Math.max(1, Math.round(w / 0.50));
    var dw = w / nDoors;
    var hasUpperSeam = h > 2.15;
    var upperZ = h - 0.42;
    for (var i = 0; i < nDoors; i++) {
      var x0 = -w / 2 + i * dw + 0.004, x1 = -w / 2 + (i + 1) * dw - 0.004;
      if (hasUpperSeam) {
        ctx.box(x0, x1, -d / 2, -d / 2 + 0.020, toeH + 0.004, upperZ - 0.004, PALETTE.joinerySatin, {});
        ctx.box(x0, x1, -d / 2, -d / 2 + 0.020, upperZ + 0.004, h - 0.004, PALETTE.joineryUpper, {});
      } else {
        ctx.box(x0, x1, -d / 2, -d / 2 + 0.020, toeH + 0.004, h - 0.004, PALETTE.joinerySatin, {});
      }
      // Тонкая черная вертикальная ручка у стыка створок
      var hx = (i % 2 === 0) ? (x1 - 0.026) : (x0 + 0.014);
      if (nDoors === 1) hx = x1 - 0.030;
      if (h > 0.9) {
        ctx.box(hx, hx + 0.012, -d / 2 - 0.010, -d / 2 + 0.002, Math.min(0.85, h * 0.35), Math.min(1.25, h * 0.60), PALETTE.blackMetal, {});
      }
    }
  }

  function buildBed(ctx, w, d, h) {
    // Кровать спальни (для двушек Листа 23): мягкое изголовье у +Y, основание, матрас, плед и 2 подушки
    var headD = Core.clamp(d * 0.08, 0.11, 0.18);
    var headH = Math.max(h, 0.88);
    var legH = 0.045;
    var baseTop = Core.clamp(h * 0.40, 0.26, 0.32);
    var matTop = Core.clamp(h * 0.68, 0.46, 0.54);
    // Ножки/теневое основание
    ctx.box(-w * 0.45, w * 0.45, -d * 0.46, d * 0.46, 0, legH, PALETTE.sofaShadow, { skipBottom: true });
    // Мягкое изголовье с фаской вдоль +Y
    ctx.bevelBox(-w / 2, w / 2, d / 2 - headD, d / 2, legH, headH, 0.035, 0.04, PALETTE.bedHeadboard, true);
    // Мягкая царга-основание кровати
    ctx.bevelBox(-w * 0.48, w * 0.48, -d / 2, d / 2 - headD + 0.02, legH, baseTop, 0.025, 0.02, PALETTE.bedBase, true);
    // Упругий белый матрас
    var mw = w * 0.44;
    ctx.bevelBox(-mw, mw, -d * 0.47, d / 2 - headD - 0.01, baseTop - 0.01, matTop, 0.035, 0.035, PALETTE.mattress, true);
    // Плед-покрывало в изножье (-Y)
    ctx.bevelBox(-mw - 0.012, mw + 0.012, -d * 0.48, -d * 0.04, baseTop + 0.04, matTop + 0.018, 0.025, 0.018, PALETTE.bedThrow, true);
    // 2 пушистые подушки у изголовья (+Y)
    var pw = mw * 0.86, py1 = d / 2 - headD - 0.02, py0 = py1 - 0.34;
    ctx.bevelBox(-mw + 0.04, -0.03, py0, py1, matTop - 0.005, matTop + 0.14, 0.04, 0.04, PALETTE.bouclePillowB, true);
    ctx.bevelBox(0.03, mw - 0.04, py0, py1, matTop - 0.005, matTop + 0.14, 0.04, 0.04, PALETTE.bouclePillowB, true);
  }

  function buildNightstand(ctx, w, d, h) {
    // Прикроватная тумба в темном шпоне с ящиком и каменной крышкой
    var topT = 0.022;
    var legH = h > 0.38 ? 0.08 : 0;
    if (legH > 0) {
      ctx.box(-w * 0.42, w * 0.42, -d * 0.40, d * 0.40, 0, legH, PALETTE.blackMetal, { skipBottom: true });
    }
    ctx.box(-w / 2, w / 2, -d / 2 + 0.012, d / 2, legH, h - topT, PALETTE.darkVeneer, {});
    ctx.box(-w / 2 + 0.005, w / 2 - 0.005, -d / 2, -d / 2 + 0.014, legH + 0.006, h - topT - 0.006, PALETTE.frenchOakEdge, {});
    ctx.box(-w / 2, w / 2, -d / 2, d / 2, h - topT, h, PALETTE.calacatta, {});
  }

  function buildConsole(ctx, w, d, h) {
    var mid = 0;
    ctx.box(-w / 2, w / 2, -d / 2 + 0.012, d / 2, 0, h, PALETTE.darkVeneer, {});
    ctx.box(-w / 2 + 0.004, mid - 0.003, -d / 2, -d / 2 + 0.014, 0.005, h - 0.005, PALETTE.frenchOakEdge, {});
    ctx.box(mid + 0.003, w / 2 - 0.004, -d / 2, -d / 2 + 0.014, 0.005, h - 0.005, PALETTE.frenchOakEdge, {});
  }

  function buildTv(ctx, w, d, h) {
    var screenT = Math.min(d, 0.026);
    var bezel = 0.012;
    ctx.box(-w * 0.22, w * 0.22, screenT * 0.5, d / 2, h * 0.28, h * 0.72, PALETTE.blackMetal, {});
    ctx.box(-w / 2, w / 2, -d / 2, -d / 2 + screenT, 0, h, PALETTE.blackMetal, {});
    ctx.box(-w / 2 + bezel, w / 2 - bezel, -d / 2 - 0.002, -d / 2 + 0.002, bezel, h - bezel, PALETTE.applianceGlass, {});
  }

  function buildArt(ctx, w, d, h) {
    var fr = 0.024;
    ctx.box(-w / 2, w / 2, -d / 2, d / 2, 0, h, PALETTE.artFrame, {});
    ctx.box(-w / 2 + fr, w / 2 - fr, -d / 2 - 0.002, -d / 2 + 0.004, fr, h - fr, PALETTE.artCanvas, {});
    // Минималистичная архитектурная композиция на холсте
    ctx.box(-w * 0.24, w * 0.20, -d / 2 - 0.004, -d / 2 - 0.001, h * 0.22, h * 0.74, PALETTE.artShape, {});
  }

  function buildBooks(ctx, w, d, h) {
    var h1 = h * 0.56;
    ctx.box(-w / 2, w / 2, -d / 2, d / 2, 0, h1, PALETTE.bookCover, { frontCol: PALETTE.bookSpine, skipBottom: true });
    ctx.box(-w * 0.42, w * 0.42, -d * 0.42, d * 0.42, h1, h, PALETTE.bouclePillowA, { frontCol: PALETTE.darkVeneer, skipBottom: true });
  }

  function buildPendant(ctx, w, d, h) {
    var rShade = Math.min(w, d) / 2;
    var shadeH = Math.min(0.22, h * 0.28);
    // Потолочная чашка + тонкий шнур + плафон
    ctx.cylinderZ(0, 0, 0.055, 0.055, 0.055, 0.055, h - 0.025, h, 10, PALETTE.deskWhite, { capTop: false, capBot: true });
    ctx.cylinderZ(0, 0, 0.005, 0.005, 0.005, 0.005, shadeH, h - 0.025, 6, PALETTE.blackMetal, { capTop: false, capBot: false });
    ctx.cylinderZ(0, 0, rShade, rShade, rShade * 0.28, rShade * 0.28, 0, shadeH, 16, PALETTE.takkuShade, {
      topCol: PALETTE.frenchOakEdge,
      capBot: true
    });
  }

  function buildSpot(ctx, w, d, h) {
    var r = Math.max(0.038, Math.min(w, d) / 2);
    ctx.cylinderZ(0, 0, r, r, r, r, Math.max(0, h - 0.022), h, 10, PALETTE.deskWhite, {
      capTop: false,
      capBot: true,
      topCol: PALETTE.ledWarm
    });
    ctx.cylinderZ(0, 0, r * 0.68, r * 0.68, r * 0.68, r * 0.68, Math.max(0, h - 0.025), Math.max(0.003, h - 0.021), 10, PALETTE.ledWarm, {
      capTop: false,
      capBot: true
    });
  }

  function buildTrack(ctx, w, d, h) {
    ctx.box(-w / 2, w / 2, -d / 2, d / 2, Math.max(0, h - 0.028), h, PALETTE.blackMetal, {});
    var nSpots = Math.max(2, Math.min(4, Math.round(w / 0.7)));
    for (var i = 0; i < nSpots; i++) {
      var sx = -w * 0.36 + (nSpots > 1 ? (w * 0.72 * i) / (nSpots - 1) : 0);
      ctx.cylinderZ(sx, 0, 0.022, 0.022, 0.022, 0.022, 0, Math.max(0.03, h - 0.024), 8, PALETTE.blackMetal, { capTop: false, capBot: true });
    }
  }

  function buildSconce(ctx, w, d, h) {
    ctx.box(-w * 0.35, w * 0.35, d / 2 - 0.025, d / 2, h * 0.35, h * 0.65, PALETTE.blackMetal, {});
    ctx.cylinderZ(0, -d * 0.08, w * 0.42, w * 0.42, w * 0.42, w * 0.42, 0, h, 12, PALETTE.takkuShade, { capTop: true, capBot: true });
  }

  function buildMixer(ctx, w, d, h) {
    var r = Math.min(0.022, w * 0.42);
    ctx.cylinderZ(0, d * 0.25, r, r, r * 0.9, r * 0.9, 0, h, 8, PALETTE.blackMetal, {});
    ctx.box(-r * 0.7, r * 0.7, -d * 0.42, d * 0.25, h * 0.76, h * 0.88, PALETTE.blackMetal, {});
  }

  function buildHooks(ctx, w, d, h) {
    ctx.box(-w / 2, w / 2, d / 2 - 0.018, d / 2, h * 0.30, h * 0.70, PALETTE.frenchOak, {});
    var n = Math.max(3, Math.round(w / 0.09));
    for (var i = 0; i < n; i++) {
      var hx = -w * 0.38 + (w * 0.76 * i) / Math.max(1, n - 1);
      ctx.box(hx - 0.008, hx + 0.008, -d / 2, d / 2 - 0.018, h * 0.38, h * 0.56, PALETTE.blackMetal, {});
      ctx.box(hx - 0.008, hx + 0.008, -d / 2, -d / 2 + 0.012, h * 0.56, h * 0.76, PALETTE.blackMetal, {});
    }
  }

  function buildBathAccessory(ctx, w, d, h) {
    ctx.box(-w / 2, w / 2, -d / 2, d / 2, 0, 0.014, PALETTE.travertine, { skipBottom: true });
    ctx.cylinderZ(-w * 0.22, 0, 0.032, 0.032, 0.030, 0.030, 0.014, h * 0.82, 10, PALETTE.ceramicWhite, {});
    ctx.cylinderZ(-w * 0.22, 0, 0.010, 0.010, 0.010, 0.010, h * 0.82, h, 8, PALETTE.blackMetal, {});
    ctx.cylinderZ(w * 0.22, 0, 0.030, 0.030, 0.032, 0.032, 0.014, h * 0.62, 10, PALETTE.ceramicWhite, {});
  }

  /* ---------- Сборка модульных рядов (KITCHEN, WARDROBE, HALL) ---------- */

  function buildKitchenModularRun(run, ceilH, roomIdx, opaque, glass) {
    var modules = run.modules || [];
    if (!modules.length) return [];
    var portal = run.portal_spec || {};
    var toeSpec = run.toe_kick || { height_mm: 100, recess_mm: 60 };
    var toeH = (toeSpec.height_mm != null ? toeSpec.height_mm : 100) / 1000;
    var toeRecess = (toeSpec.recess_mm != null ? toeSpec.recess_mm : 60) / 1000;
    var baseZ1 = ((portal.base_mm && portal.base_mm[1]) || 860) / 1000;
    var topZ0 = ((portal.countertop_mm && portal.countertop_mm[0]) || 860) / 1000;
    var topZ1 = ((portal.countertop_mm && portal.countertop_mm[1]) || 900) / 1000;
    var nicheZ1 = ((portal.work_niche_mm && portal.work_niche_mm[1]) || 1500) / 1000;
    var midZ0 = ((portal.middle_mm && portal.middle_mm[0]) || 1500) / 1000;
    var midZ1 = ((portal.middle_mm && portal.middle_mm[1]) || 2200) / 1000;
    var midDepth = ((portal.middle_mm && portal.middle_mm[2]) || 360) / 1000;
    var upZ0 = ((portal.upper_mm && portal.upper_mm[0]) || 2200) / 1000;
    var upZ1 = Math.min(ceilH, ((portal.upper_mm && portal.upper_mm[1]) || (ceilH * 1000)) / 1000);
    var upDepth = ((portal.upper_mm && portal.upper_mm[2]) || 600) / 1000;
    var ovenZ0 = (portal.oven_z_mm || 902) / 1000;
    var mwZ0 = (portal.microwave_z_mm || 1500) / 1000;

    var rings = [];
    modules.forEach(function (m) {
      var mw = (m.width_mm || 0) / 1000, md = (m.depth_mm || 0) / 1000, mh = (m.height_mm || 0) / 1000;
      if (!(mw > 0 && md > 0 && mh > 0)) return;
      var mp = m.position_xyz_mm || [m.position_mm[0], m.position_mm[1], m.z_bottom_mm || 0];
      var cx = mp[0] / 1000, cy = mp[1] / 1000, mz0 = (m.z_bottom_mm || mp[2] || 0) / 1000;
      var yaw = (m.yaw_deg || 0) * DEG;
      var ctx = makeLocalCtx(cx, cy, mz0, yaw, roomIdx, opaque, glass);
      var kind = String(m.module_kind || '');
      var slot = String(m.appliance_slot || '');
      var apps = m.built_in_appliances || [];

      var cY = Math.cos(yaw), sY = Math.sin(yaw);
      var modRing = [[-mw / 2, -md / 2], [mw / 2, -md / 2], [mw / 2, md / 2], [-mw / 2, md / 2]].map(function (k) {
        return [cx + k[0] * cY - k[1] * sY, cy + k[0] * sY + k[1] * cY];
      });
      rings.push({
        id: m.id || 'KITCHEN-MOD',
        asset_id: 'KITCHEN-' + kind.toUpperCase(),
        room_id: m.room_id || run.room_id,
        ring: modRing,
        z0: mz0,
        z1: mz0 + mh
      });

      if (kind === 'filler' || kind === 'portal_end_panel' || kind === 'revision_cabinet') {
        ctx.box(-mw / 2, mw / 2, -md / 2, md / 2, 0, mh, PALETTE.joinerySatin, { skipBottom: true });
        return;
      }

      if (kind === 'tall') {
        // Высокий пенал (холодильник или колонна с духовкой и СВЧ)
        ctx.box(-mw / 2 + 0.005, mw / 2 - 0.005, -md / 2 + toeRecess, md / 2, 0, toeH, PALETTE.toeKick, { skipBottom: true });
        ctx.box(-mw / 2, mw / 2, -md / 2 + 0.018, md / 2, toeH, mh, PALETTE.joineryCarcass, { frontCol: PALETTE.joinerySeam });
        var hasOven = slot === 'oven' || apps.indexOf('oven') >= 0;
        var hasMw = apps.indexOf('microwave') >= 0 || hasOven;
        if (hasOven) {
          // Нижний фасад пенала
          ctx.box(-mw / 2 + 0.003, mw / 2 - 0.003, -md / 2, -md / 2 + 0.018, toeH + 0.003, ovenZ0 - 0.004, PALETTE.joinerySatin, {});
          // Духовой шкаф (темное стекло + металлическая ручка)
          var ovTop = Math.min(mh - 0.1, ovenZ0 + 0.592);
          ctx.box(-mw / 2 + 0.004, mw / 2 - 0.004, -md / 2 - 0.004, -md / 2 + 0.018, ovenZ0, ovTop, PALETTE.applianceGlass, {
            sideCol: PALETTE.applianceRim
          });
          ctx.box(-mw * 0.36, mw * 0.36, -md / 2 - 0.024, -md / 2 - 0.010, ovTop - 0.055, ovTop - 0.038, PALETTE.chromeMetal, {});
          var topAppZ = ovTop;
          if (hasMw && mh > mwZ0 + 0.35) {
            var mwTop = Math.min(upZ0 - 0.01, mwZ0 + 0.382);
            ctx.box(-mw / 2 + 0.004, mw / 2 - 0.004, -md / 2 - 0.004, -md / 2 + 0.018, mwZ0, mwTop, PALETTE.applianceGlass, {
              sideCol: PALETTE.applianceRim
            });
            topAppZ = mwTop;
          }
          if (upZ0 > topAppZ + 0.02) {
            ctx.box(-mw / 2 + 0.003, mw / 2 - 0.003, -md / 2, -md / 2 + 0.018, topAppZ + 0.004, Math.min(mh, upZ0) - 0.003, PALETTE.joinerySatin, {});
          }
          if (mh > upZ0 + 0.02) {
            ctx.box(-mw / 2 + 0.003, mw / 2 - 0.003, -md / 2, -md / 2 + 0.018, upZ0 + 0.003, mh - 0.003, PALETTE.joineryUpper, {});
          }
        } else {
          // Пенал встроенного холодильника с горизонтальными рустами портала
          var s1 = Math.min(mh, topZ1), s2 = Math.min(mh, upZ0);
          ctx.box(-mw / 2 + 0.003, mw / 2 - 0.003, -md / 2, -md / 2 + 0.018, toeH + 0.003, s1 - 0.003, PALETTE.joinerySatin, {});
          if (s2 > s1 + 0.02) ctx.box(-mw / 2 + 0.003, mw / 2 - 0.003, -md / 2, -md / 2 + 0.018, s1 + 0.003, s2 - 0.003, PALETTE.joinerySatin, {});
          if (mh > s2 + 0.02) ctx.box(-mw / 2 + 0.003, mw / 2 - 0.003, -md / 2, -md / 2 + 0.018, s2 + 0.003, mh - 0.003, PALETTE.joineryUpper, {});
        }
        return;
      }

      if (kind === 'base') {
        // Цоколь с отступом + нижняя база
        ctx.box(-mw / 2 + 0.004, mw / 2 - 0.004, -md / 2 + toeRecess, md / 2, 0, toeH, PALETTE.toeKick, { skipBottom: true });
        ctx.box(-mw / 2, mw / 2, -md / 2 + 0.018, md / 2, toeH, baseZ1, PALETTE.joineryCarcass, { frontCol: PALETTE.joinerySeam });
        ctx.box(-mw / 2 + 0.003, mw / 2 - 0.003, -md / 2, -md / 2 + 0.018, toeH + 0.003, baseZ1 - 0.004, PALETTE.joinerySatin, {});

        // Мраморная столешница Calacatta Viola с легким нависанием спереди
        ctx.box(-mw / 2, mw / 2, -md / 2 - 0.012, md / 2, topZ0, topZ1, PALETTE.calacatta, {
          sideCol: PALETTE.calacattaVein
        });
        // Мраморный фартук Calacatta у задней стены (+Y)
        ctx.box(-mw / 2, mw / 2, md / 2 - 0.022, md / 2, topZ1, nicheZ1, PALETTE.calacatta, {
          frontCol: PALETTE.calacatta
        });
        // Деликатная прожилка мрамора на фартуке
        ctx.box(-mw * 0.25, mw * 0.30, md / 2 - 0.023, md / 2 - 0.021, topZ1 + 0.16, topZ1 + 0.175, PALETTE.calacattaVein, {});

        // Темная мойка Blanco со смесителем
        if (slot === 'sink') {
          var sw = Math.min(mw - 0.12, (m.cutout_width_mm || 540) / 1000);
          var sd = Math.min(md - 0.14, (m.cutout_depth_mm || 400) / 1000);
          var rim = 0.020;
          ctx.box(-sw / 2, sw / 2, -sd / 2 - 0.02, sd / 2 - 0.02, topZ1, topZ1 + 0.006, PALETTE.sinkDark, { skipBottom: true });
          ctx.box(-sw / 2 + rim, sw / 2 - rim, -sd / 2 - 0.02 + rim, sd / 2 - 0.02 - rim, topZ1 + 0.006, topZ1 + 0.009, PALETTE.applianceGlass, { skipBottom: true });
          // Высокий кухонный смеситель позади чаши
          var fy = sd / 2 + 0.035;
          ctx.cylinderZ(0, fy, 0.016, 0.016, 0.013, 0.013, topZ1, topZ1 + 0.27, 8, PALETTE.blackMetal, {});
          ctx.box(-0.011, 0.011, fy - 0.18, fy, topZ1 + 0.25, topZ1 + 0.27, PALETTE.blackMetal, {});
          ctx.cylinderZ(0, fy - 0.17, 0.010, 0.010, 0.010, 0.010, topZ1 + 0.21, topZ1 + 0.25, 6, PALETTE.blackMetal, {});
        }

        // Темная варочная панель Bosch с 4 конфорками
        if (slot === 'hob') {
          var hw = Math.min(mw - 0.10, (m.cutout_width_mm || 580) / 1000);
          var hd = Math.min(md - 0.10, (m.cutout_depth_mm || 500) / 1000);
          ctx.box(-hw / 2, hw / 2, -hd / 2, hd / 2, topZ1, topZ1 + 0.006, PALETTE.applianceGlass, { skipBottom: true });
          var bPts = [[-hw * 0.24, -hd * 0.22, 0.075], [hw * 0.24, -hd * 0.22, 0.062], [-hw * 0.24, hd * 0.22, 0.062], [hw * 0.24, hd * 0.22, 0.082]];
          for (var bi = 0; bi < bPts.length; bi++) {
            ctx.cylinderZ(bPts[bi][0], bPts[bi][1], bPts[bi][2], bPts[bi][2], bPts[bi][2], bPts[bi][2], topZ1 + 0.006, topZ1 + 0.008, 12, PALETTE.hobRing, { capBot: false });
          }
        }

        // Подсветка рабочей ниши 3000K + средний ярус верхних шкафов (утопленный к стене +Y)
        var midY0 = md / 2 - Math.min(midDepth, md);
        ctx.box(-mw / 2 + 0.01, mw / 2 - 0.01, midY0 + 0.04, midY0 + 0.065, midZ0 - 0.008, midZ0, PALETTE.ledWarm, {});
        ctx.box(-mw / 2, mw / 2, midY0 + 0.016, md / 2, midZ0, midZ1, PALETTE.joineryCarcass, { frontCol: PALETTE.joinerySeam });
        var nUpDoors = mw >= 0.72 ? 2 : 1;
        var udw = mw / nUpDoors;
        for (var ui = 0; ui < nUpDoors; ui++) {
          var ux0 = -mw / 2 + ui * udw + 0.003, ux1 = -mw / 2 + (ui + 1) * udw - 0.003;
          ctx.box(ux0, ux1, midY0, midY0 + 0.016, midZ0 + 0.003, midZ1 - 0.003, PALETTE.joineryUpper, {});
        }

        // Верхние антресольные шкафы портала до потолка (глубина 600 мм вровень с пеналами)
        if (upZ1 > upZ0 + 0.04) {
          var upY0 = md / 2 - Math.min(upDepth, md);
          ctx.box(-mw / 2, mw / 2, upY0 + 0.018, md / 2, upZ0, upZ1, PALETTE.joineryCarcass, { frontCol: PALETTE.joinerySeam });
          for (var ai = 0; ai < nUpDoors; ai++) {
            var ax0 = -mw / 2 + ai * udw + 0.003, ax1 = -mw / 2 + (ai + 1) * udw - 0.003;
            ctx.box(ax0, ax1, upY0, upY0 + 0.018, upZ0 + 0.003, upZ1 - 0.003, PALETTE.joinerySatin, {});
          }
        }
        return;
      }

      // Любой нестандартный модуль кухни
      buildWardrobeUnit(ctx, mw, md, mh, false);
    });
    return rings;
  }

  function buildStorageModularRun(run, ceilH, roomIdx, opaque, glass) {
    var modules = run.modules || [];
    var rings = [];
    modules.forEach(function (m) {
      var mw = (m.width_mm || 0) / 1000, md = (m.depth_mm || 0) / 1000, mh = (m.height_mm || (ceilH * 1000)) / 1000;
      if (!(mw > 0 && md > 0 && mh > 0)) return;
      var mp = m.position_xyz_mm || [m.position_mm[0], m.position_mm[1], m.z_bottom_mm || 0];
      var cx = mp[0] / 1000, cy = mp[1] / 1000, mz0 = (m.z_bottom_mm || mp[2] || 0) / 1000;
      var yaw = (m.yaw_deg || 0) * DEG;
      var ctx = makeLocalCtx(cx, cy, mz0, yaw, roomIdx, opaque, glass);
      var kind = String(m.module_kind || '');

      var cY = Math.cos(yaw), sY = Math.sin(yaw);
      var modRing = [[-mw / 2, -md / 2], [mw / 2, -md / 2], [mw / 2, md / 2], [-mw / 2, md / 2]].map(function (k) {
        return [cx + k[0] * cY - k[1] * sY, cy + k[0] * sY + k[1] * cY];
      });
      rings.push({
        id: m.id || 'STORAGE-MOD',
        asset_id: (run.id || 'WARDROBE') + '-' + kind.toUpperCase(),
        room_id: m.room_id || run.room_id,
        ring: modRing,
        z0: mz0,
        z1: mz0 + mh
      });

      if (kind === 'open_bench_slats') {
        // Банкетка прихожей с мягким сиденьем и реечным основанием
        ctx.box(-mw / 2, mw / 2, -md / 2 + 0.02, md / 2, 0, mh * 0.84, PALETTE.frenchOak, { skipBottom: true });
        ctx.bevelBox(-mw / 2 + 0.01, mw / 2 - 0.01, -md / 2, md / 2 - 0.02, mh * 0.84, mh, 0.02, 0.02, PALETTE.boucleMilk, true);
        // Вертикальные рейки на стене выше банкетки до потолка
        if (ceilH > mh + 0.3) {
          var nSlats = Math.max(4, Math.round(mw / 0.065));
          for (var si = 0; si < nSlats; si++) {
            var sx = -mw * 0.44 + (mw * 0.88 * si) / Math.max(1, nSlats - 1);
            ctx.box(sx - 0.014, sx + 0.014, md / 2 - 0.024, md / 2, mh, ceilH, PALETTE.frenchOak, {});
          }
        }
      } else if (kind === 'full_height_mirror') {
        // Корпус шкафа с зеркальным фасадом в полный рост
        ctx.box(-mw / 2, mw / 2, -md / 2 + 0.018, md / 2, 0, mh, PALETTE.joineryCarcass, { skipBottom: true });
        ctx.box(-mw / 2 + 0.004, mw / 2 - 0.004, -md / 2, -md / 2 + 0.018, 0.04, mh - 0.004, PALETTE.mirrorSilver, {});
      } else {
        buildWardrobeUnit(ctx, mw, md, mh, false);
      }
    });
    return rings;
  }

  /* ---------- Двери в проемах (коробка + закрытое полотно + черные ручки) ---------- */

  function buildDoorMesh(opening, wallThicknessM, swingInfo, roomIdx, frameOut, leafOut) {
    var ax = opening.a[0], ay = opening.a[1], bx = opening.b[0], by = opening.b[1];
    var width = Math.hypot(bx - ax, by - ay);
    if (!(width > 0.25)) return null;
    var z0 = opening.z0 || 0, z1 = opening.z1 || 2.1;
    var height = z1 - z0;
    if (!(height > 0.5)) return null;

    var ux = (bx - ax) / width, uy = (by - ay) / width;
    var nx = -uy, ny = ux;
    var cx = (ax + bx) * 0.5, cy = (ay + by) * 0.5;
    // В локальной системе двери: X вдоль проема [-width/2, +width/2], Y поперек стены (вдоль нормали n)
    var yaw = Math.atan2(uy, ux);
    var frameDepth = Math.min(Math.max(wallThicknessM || 0.12, 0.09), 0.22) + 0.012;
    var jambW = 0.034;

    var dummyGlass = createCollector();
    var fCtx = makeLocalCtx(cx, cy, z0, yaw, roomIdx, frameOut, dummyGlass);
    var lCtx = makeLocalCtx(cx, cy, z0, yaw, roomIdx, leafOut, dummyGlass);

    // 1. Дверная коробка по краям и сверху (в постоянный меш items, не мешает пролету!)
    fCtx.box(-width / 2, -width / 2 + jambW, -frameDepth / 2, frameDepth / 2, 0, height, PALETTE.doorFrame, { skipBottom: true });
    fCtx.box(width / 2 - jambW, width / 2, -frameDepth / 2, frameDepth / 2, 0, height, PALETTE.doorFrame, { skipBottom: true });
    fCtx.box(-width / 2 + jambW, width / 2 - jambW, -frameDepth / 2, frameDepth / 2, height - jambW, height, PALETTE.doorFrame, {});

    // 2. Тонкое закрытое дверное полотно (42 мм) в буфер doors (полупрозрачно/скрывается при step!)
    var leafW0 = -width / 2 + jambW + 0.003, leafW1 = width / 2 - jambW - 0.003;
    var leafT = 0.042;
    var leafZ0 = 0.008, leafZ1 = height - jambW - 0.003;
    lCtx.box(leafW0, leafW1, -leafT / 2, leafT / 2, leafZ0, leafZ1, PALETTE.doorLeaf, {
      sideCol: PALETTE.doorInset
    });
    // Тонкая архитектурная филенка на обеих сторонах полотна
    var insetM = Math.min(0.11, (leafW1 - leafW0) * 0.16);
    if (leafW1 - leafW0 > 0.35 && leafZ1 - leafZ0 > 0.8) {
      lCtx.box(leafW0 + insetM, leafW1 - insetM, -leafT / 2 - 0.002, -leafT / 2, leafZ0 + 0.16, leafZ1 - 0.14, PALETTE.doorInset, {});
      lCtx.box(leafW0 + insetM, leafW1 - insetM, leafT / 2, leafT / 2 + 0.002, leafZ0 + 0.16, leafZ1 - 0.14, PALETTE.doorInset, {});
    }

    // 3. Черные нажимные дверные ручки с обеих сторон полотна
    // Определяем с какой стороны петля (hinge): ручка на противоположной стороне
    var handleSign = 1; // +1 = ближе к +width/2 (конец b), -1 = ближе к -width/2 (конец a)
    if (swingInfo && swingInfo.hinge) {
      var dA = Math.hypot(swingInfo.hinge[0] - ax, swingInfo.hinge[1] - ay);
      var dB = Math.hypot(swingInfo.hinge[0] - bx, swingInfo.hinge[1] - by);
      handleSign = dA <= dB ? 1 : -1;
    }
    var hx = handleSign * (leafW1 - 0.075);
    var leverDir = -handleSign; // рычаг направлен внутрь полотна от края
    var hz = Math.min(1.02, height * 0.50);
    var sides = [-1, 1];
    for (var s = 0; s < 2; s++) {
      var dirY = sides[s];
      var ySurf = dirY * (leafT / 2);
      var yRose = ySurf + dirY * 0.008;
      var yNeck = ySurf + dirY * 0.042;
      var yTip = ySurf + dirY * 0.056;
      var ry0 = Math.min(ySurf, yRose), ry1 = Math.max(ySurf, yRose);
      var ny0 = Math.min(yRose, yNeck), ny1 = Math.max(yRose, yNeck);
      var ly0 = Math.min(yNeck, yTip), ly1 = Math.max(yNeck, yTip);
      var lx0 = Math.min(hx - 0.010, hx + leverDir * 0.125);
      var lx1 = Math.max(hx + 0.010, hx + leverDir * 0.125);
      // Черная розетка, шейка и горизонтальный рычаг ручки
      lCtx.box(hx - 0.026, hx + 0.026, ry0, ry1, hz - 0.026, hz + 0.026, PALETTE.blackMetal, {});
      lCtx.box(hx - 0.009, hx + 0.009, ny0, ny1, hz - 0.009, hz + 0.009, PALETTE.blackMetal, {});
      lCtx.box(lx0, lx1, ly0, ly1, hz - 0.010, hz + 0.010, PALETTE.blackMetal, {});
    }

    return {
      id: opening.id,
      wall_id: opening.wall_id,
      a: [ax, ay],
      b: [bx, by],
      center: [cx, cy, z0 + height * 0.5],
      normal: [nx, ny],
      width: width,
      z0: z0,
      z1: z1
    };
  }

  /* ---------- Публичный сборщик отдельного предмета и всей расстановки ---------- */

  function buildItemSilhouette(it, opts) {
    opts = opts || {};
    var bb = it.bounding_box_mm;
    if (!bb || !(bb[0] > 0 && bb[1] > 0 && bb[2] > 0)) return null;
    var ceilH = opts.ceilingHeightM || 2.6;
    var w = bb[0] / 1000, d = bb[1] / 1000, h = bb[2] / 1000;
    var z0, z1;
    if (it.z_reference === 'ceiling') {
      var zTop = it.position_xyz_mm ? (it.position_xyz_mm[2] / 1000) : (ceilH - (it.z_offset_mm || 0) / 1000);
      z0 = zTop - h;
      z1 = zTop;
    } else {
      z0 = (it.position_xyz_mm ? it.position_xyz_mm[2] : (it.z_offset_mm || 0)) / 1000;
      z1 = z0 + h;
    }
    var pxy = it.position_xyz_mm || it.position_mm || [0, 0];
    var cx = pxy[0] / 1000, cy = pxy[1] / 1000;
    var yaw = (it.yaw_deg || 0) * DEG;
    var cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    var corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(function (k) {
      return [cx + k[0] * cosY - k[1] * sinY, cy + k[0] * sinY + k[1] * cosY];
    });

    var opaque = opts.opaqueCollector || createCollector();
    var glass = opts.glassCollector || createCollector();
    var roomIdx = opts.roomIndex != null ? opts.roomIndex : -1;
    var ctx = makeLocalCtx(cx, cy, z0, yaw, roomIdx, opaque, glass);
    var cat = classifyAsset(it.asset_id, it);

    switch (cat) {
      case 'SOFA': buildSofa(ctx, w, d, h); break;
      case 'DINING-TABLE': buildDiningTable(ctx, w, d, h); break;
      case 'WORK-CHAIR': buildChair(ctx, w, d, h, true); break;
      case 'DINING-CHAIR': buildChair(ctx, w, d, h, false); break;
      case 'COFFEE': buildCoffeeTable(ctx, w, d, h, !!opts.hasSeparateBooks); break;
      case 'DESK': buildDesk(ctx, w, d, h, !!opts.hasSeparateTakku); break;
      case 'TAKKU': buildTakkuSet(ctx, w, d, h); break;
      case 'RUG': buildRug(ctx, w, d, h); break;
      case 'KITCHEN': buildKitchenStandaloneItem(ctx, w, d, h); break;
      case 'VANITY': buildVanity(ctx, w, d, h); break;
      case 'MIRROR': buildMirror(ctx, w, d, h); break;
      case 'TOILET': buildToilet(ctx, w, d, h, !!opts.hasSeparateFlush); break;
      case 'FLUSH': buildFlushPlate(ctx, w, d, h); break;
      case 'SHOWER-TRAY': buildShowerTray(ctx, w, d, h); break;
      case 'SHOWER-DRAIN': buildShowerDrain(ctx, w, d, h); break;
      case 'SHOWER-SCREEN': buildShowerScreen(ctx, w, d, h); break;
      case 'SHOWER': buildShowerSystem(ctx, w, d, h); break;
      case 'LAUNDRY': buildLaundryColumn(ctx, w, d, h); break;
      case 'TOWEL': buildTowelRail(ctx, w, d, h); break;
      case 'WARDROBE': buildWardrobeUnit(ctx, w, d, h, false); break;
      case 'HALLWAY-UNIT': buildWardrobeUnit(ctx, w, d, h, true); break;
      case 'BED': buildBed(ctx, w, d, h); break;
      case 'NIGHTSTAND': buildNightstand(ctx, w, d, h); break;
      case 'POUF': ctx.bevelBox(-w / 2, w / 2, -d / 2, d / 2, 0, h, 0.04, 0.04, PALETTE.boucleMilk, true); break;
      case 'CONSOLE': buildConsole(ctx, w, d, h); break;
      case 'TV': buildTv(ctx, w, d, h); break;
      case 'ART': buildArt(ctx, w, d, h); break;
      case 'BOOKS': buildBooks(ctx, w, d, h); break;
      case 'PENDANT': buildPendant(ctx, w, d, h); break;
      case 'SPOT': buildSpot(ctx, w, d, h); break;
      case 'TRACK': buildTrack(ctx, w, d, h); break;
      case 'SCONCE': buildSconce(ctx, w, d, h); break;
      case 'MIXER': buildMixer(ctx, w, d, h); break;
      case 'HOOKS': buildHooks(ctx, w, d, h); break;
      case 'BATH-ACCESSORY': buildBathAccessory(ctx, w, d, h); break;
      default:
        ctx.bevelBox(-w / 2, w / 2, -d / 2, d / 2, 0, h, 0.015, 0.015, PALETTE.joinerySatin, true);
        break;
    }

    return {
      id: it.instance_id || it.id || String(it.asset_id || 'item'),
      asset_id: String(it.asset_id || ''),
      category: cat,
      room_id: it.room_id,
      ring: corners,
      z0: z0,
      z1: z1,
      opaque: opts.opaqueCollector ? null : finishCollector(opaque),
      glass: opts.glassCollector ? null : finishCollector(glass)
    };
  }

  function buildLayoutMeshes(layout, env) {
    layout = layout || {};
    env = env || {};
    var ceilH = env.ceilingHeightM || 2.6;
    var roomIndexMap = env.roomIndexMap || {};
    var opaque = createCollector();
    var glass = createCollector();
    var doorsBuf = createCollector();
    var itemsMeta = [];
    var rawItems = layout.items || [];

    // Флаги дочерних предметов, чтобы не дублировать книгу на столике, Takku на столе и кнопку смыва
    var parentBooks = {}, parentTakku = {}, roomHasFlush = {};
    var instanceIds = {};
    rawItems.forEach(function (it) {
      var aid = String(it.asset_id || '').toUpperCase();
      if (it.instance_id) instanceIds[it.instance_id] = true;
      if (it.parent_instance_id && /BOOKS/.test(aid)) parentBooks[it.parent_instance_id] = true;
      if (it.parent_instance_id && /TAKKU/.test(aid)) parentTakku[it.parent_instance_id] = true;
      if (/FLUSH/.test(aid) && it.room_id) roomHasFlush[it.room_id] = true;
    });

    // 1. Штучная мебель, сантехника и декор из layout.items
    rawItems.forEach(function (it) {
      var ri = roomIndexMap[it.room_id] != null ? roomIndexMap[it.room_id] : -1;
      var info = buildItemSilhouette(it, {
        ceilingHeightM: ceilH,
        roomIndex: ri,
        opaqueCollector: opaque,
        glassCollector: glass,
        hasSeparateBooks: !!(it.instance_id && parentBooks[it.instance_id]),
        hasSeparateTakku: !!(it.instance_id && parentTakku[it.instance_id]),
        hasSeparateFlush: !!(it.room_id && roomHasFlush[it.room_id])
      });
      if (info) {
        itemsMeta.push({
          id: info.id,
          asset_id: info.asset_id,
          category: info.category,
          room_id: info.room_id,
          ring: info.ring,
          z0: info.z0,
          z1: info.z1
        });
      }
    });

    // 2. Потолочные споты из layout.lights (без дублирования с layout.items по id / parent_instance_id)
    (layout.lights || []).forEach(function (lt) {
      if (lt.id && instanceIds[lt.id]) return;
      if (lt.parent_instance_id && instanceIds[lt.parent_instance_id]) return;
      if (String(lt.kind || '') === 'linear_led') return;
      var ri = roomIndexMap[lt.room_id] != null ? roomIndexMap[lt.room_id] : -1;
      buildItemSilhouette(lt, {
        ceilingHeightM: ceilH,
        roomIndex: ri,
        opaqueCollector: opaque,
        glassCollector: glass
      });
    });

    // 3. Корпусные модульные группы (кухня-портал, гардеробная до потолка, прихожая)
    (layout.modular_runs || []).forEach(function (run) {
      var ri = roomIndexMap[run.room_id] != null ? roomIndexMap[run.room_id] : -1;
      var runId = String(run.id || '').toUpperCase();
      var asm = String(run.assembly_kind || '').toLowerCase();
      var modRings;
      if (runId.indexOf('KITCHEN') >= 0 || asm.indexOf('kitchen') >= 0) {
        modRings = buildKitchenModularRun(run, ceilH, ri, opaque, glass);
      } else {
        modRings = buildStorageModularRun(run, ceilH, ri, opaque, glass);
      }
      modRings.forEach(function (mr) {
        itemsMeta.push({
          id: mr.id,
          asset_id: mr.asset_id,
          category: runId.indexOf('KITCHEN') >= 0 ? 'KITCHEN' : 'WARDROBE',
          room_id: mr.room_id,
          ring: mr.ring,
          z0: mr.z0,
          z1: mr.z1
        });
      });
    });

    // 4. Межкомнатные и входные двери из проемов (kind === 'door' или 'door_gap')
    var doorsMeta = [];
    var wallById = env.wallById || {};
    var swingsByOpening = {};
    (env.swings || []).forEach(function (sw) {
      if (sw.opening_id) swingsByOpening[sw.opening_id] = sw;
      else if (sw.id && sw.id.indexOf('SW-') === 0) swingsByOpening[sw.id.slice(3)] = sw;
    });
    (env.openings || []).forEach(function (op) {
      if (op.kind !== 'door' && op.kind !== 'door_gap') return;
      var wObj = wallById[op.wall_id];
      var wt = wObj ? wObj.t : 0.12;
      var dm = buildDoorMesh(op, wt, swingsByOpening[op.id], -1, opaque, doorsBuf);
      if (dm) doorsMeta.push(dm);
    });

    return {
      items: itemsMeta,
      doors: doorsMeta,
      meshes: {
        items: finishCollector(opaque),
        glass: finishCollector(glass),
        doors: finishCollector(doorsBuf)
      }
    };
  }

  return {
    PALETTE: PALETTE,
    classifyAsset: classifyAsset,
    buildItemSilhouette: buildItemSilhouette,
    buildDoorMesh: buildDoorMesh,
    buildLayoutMeshes: buildLayoutMeshes,
    appendMeshData: appendMeshData,
    createCollector: createCollector,
    finishCollector: finishCollector
  };
});
