/* mHome 3D-тур: сборка трехмерной сцены квартиры с составными силуэтами мебели (W6).
   Вход 1: apartment_v1.json / input_ucs.json (+ layout_v2.json): комнаты, стены, проемы, мебель, кухня, двери.
   Вход 2: бинарный .glb (glTF 2.0): каркас квартиры с узлами CEILING_*, WALLS, FLOORS, FURNITURE, DOORS, GLASS.
   Выход: сцена (метры, Z вверх) и плоские массивы вершин для WebGL.
   Грани стен односторонние (смотрят внутрь комнаты): при отсечении задних граней
   ближние к камере стены "срезаются" сами, получается разрез кукольного домика. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(
      require('./tour-core.js'),
      require('./glb-loader.js'),
      require('./furniture-meshes.js')
    );
  } else {
    root.TourScene = factory(root.TourCore, root.GlbLoader, root.FurnitureMeshes);
  }
})(typeof self !== 'undefined' ? self : this, function (Core, Glb, Furn) {
  'use strict';

  var ROOM_NAMES = {
    bathroom: 'Санузел', wc: 'Санузел', restroom: 'Санузел',
    hallway: 'Прихожая', living: 'Гостиная', kitchen_living: 'Кухня и столовая',
    wardrobe: 'Гардеробная', bedroom: 'Спальня', kitchen: 'Кухня', corridor: 'Коридор', balcony: 'Балкон'
  };
  var COLORS = {
    floorWood: [0.74, 0.60, 0.44], floorTile: [0.80, 0.78, 0.74], floorHallTile: [0.75, 0.74, 0.71],
    wall: [0.94, 0.93, 0.90], ceiling: [0.97, 0.97, 0.96],
    cap: [0.20, 0.21, 0.24], item: [0.58, 0.52, 0.46], itemDark: [0.30, 0.28, 0.27], itemLight: [0.80, 0.80, 0.78]
  };

  function mmVal(v, fallback) {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (v && typeof v === 'object' && Number.isFinite(v.value_mm)) return v.value_mm;
    return fallback;
  }

  function polygonArea(r) {
    var s = 0;
    for (var i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1];
    return s / 2;
  }
  function cleanRing(ring, eps) {
    eps = eps || 0.005;
    var out = [];
    for (var i = 0; i < ring.length; i++) {
      var p = ring[i], q = out[out.length - 1];
      if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > eps) out.push([p[0], p[1]]);
    }
    if (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) <= eps) out.pop();
    return out;
  }
  function cross2(o, a, b) { return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); }
  function inTri(p, a, b, c) {
    var d1 = cross2(a, b, p), d2 = cross2(b, c, p), d3 = cross2(c, a, p);
    var neg = d1 < -1e-12 || d2 < -1e-12 || d3 < -1e-12, pos = d1 > 1e-12 || d2 > 1e-12 || d3 > 1e-12;
    return !(neg && pos);
  }
  /* Триангуляция "отсечением ушей". Кольцо против часовой стрелки. Возвращает список троек индексов. */
  function triangulate(ring) {
    var n = ring.length, idx = [], tris = [], i;
    if (n < 3) return tris;
    for (i = 0; i < n; i++) idx.push(i);
    var guard = n * n + 10;
    while (idx.length > 3 && guard-- > 0) {
      var cut = false;
      for (i = 0; i < idx.length; i++) {
        var ia = idx[(i + idx.length - 1) % idx.length], ib = idx[i], ic = idx[(i + 1) % idx.length];
        var a = ring[ia], b = ring[ib], c = ring[ic];
        if (cross2(a, b, c) <= 1e-9) continue;
        var ear = true;
        for (var k = 0; k < idx.length; k++) {
          var ik = idx[k]; if (ik === ia || ik === ib || ik === ic) continue;
          var pk = ring[ik];
          if ((pk[0] === a[0] && pk[1] === a[1]) || (pk[0] === b[0] && pk[1] === b[1]) || (pk[0] === c[0] && pk[1] === c[1])) continue;
          if (inTri(pk, a, b, c)) { ear = false; break; }
        }
        if (ear) { tris.push([ia, ib, ic]); idx.splice(i, 1); cut = true; break; }
      }
      if (!cut) {
        var removed = false;
        for (i = 0; i < idx.length; i++) {
          var pa = ring[idx[(i + idx.length - 1) % idx.length]], pb = ring[idx[i]], pc = ring[idx[(i + 1) % idx.length]];
          if (Math.abs(cross2(pa, pb, pc)) <= 1e-9) { idx.splice(i, 1); removed = true; break; }
        }
        if (!removed) { for (i = 1; i + 1 < idx.length; i++) tris.push([idx[0], idx[i], idx[i + 1]]); idx = []; break; }
      }
    }
    if (idx.length === 3) tris.push([idx[0], idx[1], idx[2]]);
    return tris;
  }

  /* Накопитель треугольников. */
  function MeshBuilder() { this.pos = []; this.nrm = []; this.col = []; this.room = []; }
  MeshBuilder.prototype.tri = function (a, b, c, n, col, room) {
    var e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    var cr = Core.cross(e1, e2);
    var l2 = Math.hypot(cr[0], cr[1], cr[2]);
    if (!(l2 > 1e-10)) return;
    var un = Core.norm(n);
    if (Core.dot(cr, un) < 0) { var t = b; b = c; c = t; }
    var arr = [a, b, c];
    for (var i = 0; i < 3; i++) {
      this.pos.push(arr[i][0], arr[i][1], arr[i][2]); this.nrm.push(un[0], un[1], un[2]);
      this.col.push(col[0], col[1], col[2]); this.room.push(room);
    }
  };
  MeshBuilder.prototype.quad = function (a, b, c, d, n, col, room) { this.tri(a, b, c, n, col, room); this.tri(a, c, d, n, col, room); };
  MeshBuilder.prototype.finish = function () {
    return {
      pos: new Float32Array(this.pos), nrm: new Float32Array(this.nrm), col: new Float32Array(this.col),
      room: new Float32Array(this.room), count: this.pos.length / 3
    };
  };

  function distPointSeg(p, a, b) {
    var dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    var t = l2 ? Core.clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1) : 0;
    return Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t));
  }
  /* Точка внутри многоугольника, дальше всего от границ (для комнат без камеры). */
  function poleOfInaccessibility(ring) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ring.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); });
    var best = null, bd = -1, step = Math.max(maxX - minX, maxY - minY) / 60;
    for (var x = minX; x <= maxX; x += step) for (var y = minY; y <= maxY; y += step) {
      if (!Core.pointInPolygon([x, y], ring)) continue;
      var d = Infinity;
      for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) d = Math.min(d, distPointSeg([x, y], ring[j], ring[i]));
      if (d > bd) { bd = d; best = [x, y]; }
    }
    return best || [(minX + maxX) / 2, (minY + maxY) / 2];
  }

  function roomNameRu(room, opts) {
    if (opts && opts.roomNames && opts.roomNames[room.id]) return opts.roomNames[room.id];
    return ROOM_NAMES[room.role] || room.name_ru || room.id;
  }

  /* Группировка комнат, объединенных открытыми зонами без стен (zone_dividers). */
  function computeOpenZoneGroups(rooms, zoneDividers) {
    var parent = {};
    rooms.forEach(function (r) { parent[r.id] = r.id; });
    function find(x) {
      while (parent[x] && parent[x] !== x) x = parent[x];
      return x;
    }
    (zoneDividers || []).forEach(function (zd) {
      var sep = zd.separates || [];
      if (sep.length >= 2 && parent[sep[0]] && parent[sep[1]]) {
        var a = find(sep[0]), b = find(sep[1]);
        if (a !== b) parent[b] = a;
      }
    });
    var groupIdx = {}, nextG = 0, byRoomIndex = {};
    rooms.forEach(function (r) {
      var rootId = find(r.id);
      if (groupIdx[rootId] == null) groupIdx[rootId] = nextG++;
      r.openGroup = groupIdx[rootId];
      byRoomIndex[r.index] = r.openGroup;
    });
    return byRoomIndex;
  }

  /* ---------- Сборка из apartment_v1.json + layout_v2.json ---------- */
  function fromApartment(apt, layout, opts) {
    opts = opts || {};
    layout = layout || {};
    var alreadyLocalYUp = apt && apt.coordinate_system === 'right_handed_y_up_mm';
    var tf = opts.sheetTransform || layout.sheet_transform || { origin_mm: [0, 0], rotation_deg: 0 };
    var identity = !layout.sheet_transform && !opts.sheetTransform;
    function cv(p) {
      if (alreadyLocalYUp) return [p[0] / 1000, p[1] / 1000];
      if (identity) return [p[0] / 1000, -p[1] / 1000];
      var l = Core.sheetToLocal(p, tf); return [l[0] / 1000, l[1] / 1000];
    }
    var H = mmVal(apt.ceiling_height_mm, mmVal(apt.wall_height_mm, 2600)) / 1000;
    var doorH = mmVal(apt.door_height_mm, 2100) / 1000;

    var rooms = (apt.rooms || []).map(function (r, ri) {
      var polys = [];
      (r.polygon_mm || []).forEach(function (poly) {
        var ring = cleanRing(poly[0].map(cv));
        if (ring.length >= 3) { if (polygonArea(ring) < 0) ring.reverse(); polys.push(ring); }
      });
      var lp = r.label_point_mm ? cv(r.label_point_mm) : (polys[0] ? poleOfInaccessibility(polys[0]) : [0, 0]);
      return { id: r.id, role: r.role, index: ri, name: roomNameRu(r, opts), polys: polys, label: lp, openGroup: ri };
    });
    var roomIndex = {}; rooms.forEach(function (r) { roomIndex[r.id] = r.index; });
    var openGroups = computeOpenZoneGroups(rooms, apt.zone_dividers);

    var walls = (apt.walls || []).map(function (w) {
      var a = cv(w.p1), b = cv(w.p2), L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      return { id: w.id, a: a, b: b, L: L, u: [(b[0] - a[0]) / L, (b[1] - a[1]) / L], t: w.thickness_mm / 1000, caps: w.end_caps || {}, role: w.role };
    });
    var wallById = {}; walls.forEach(function (w) { wallById[w.id] = w; });
    var dividers = (apt.zone_dividers || []).map(function (d) { return [cv(d.line_mm[0]), cv(d.line_mm[1])]; });

    var openings = (apt.openings || []).map(function (o) {
      var w = wallById[o.wall_id]; if (!w) return null;
      var s0 = o.offset_mm / 1000, s1 = (o.offset_mm + o.width_mm) / 1000;
      var isWin = o.kind === 'window';
      var sillM = isWin ? mmVal(o.sill_mm, 0) / 1000 : 0;
      var hM = isWin ? mmVal(o.height_mm, 1500) / 1000 : (o.height_mm != null ? mmVal(o.height_mm, doorH * 1000) / 1000 : doorH);
      var z0 = sillM, z1 = isWin ? z0 + hM : hM;
      return {
        id: o.id, kind: o.kind, wall_id: o.wall_id, s0: s0, s1: s1, z0: z0, z1: Math.min(z1, H),
        a: [w.a[0] + w.u[0] * s0, w.a[1] + w.u[1] * s0], b: [w.a[0] + w.u[0] * s1, w.a[1] + w.u[1] * s1]
      };
    }).filter(Boolean);

    var floorMesh = new MeshBuilder(), wallMesh = new MeshBuilder(), ceilMesh = new MeshBuilder();
    var faces = [];

    // полы и потолки
    rooms.forEach(function (r) {
      var isBath = r.role === 'bathroom' || r.role === 'wc' || r.role === 'restroom';
      var fcol = isBath ? COLORS.floorTile : (r.role === 'hallway' ? COLORS.floorHallTile : COLORS.floorWood);
      r.polys.forEach(function (ring) {
        triangulate(ring).forEach(function (t) {
          var a = ring[t[0]], b = ring[t[1]], c = ring[t[2]];
          floorMesh.tri([a[0], a[1], 0], [b[0], b[1], 0], [c[0], c[1], 0], [0, 0, 1], fcol, r.index);
          ceilMesh.tri([a[0], a[1], H], [b[0], b[1], H], [c[0], c[1], H], [0, 0, -1], COLORS.ceiling, r.index);
        });
      });
    });

    // У общей границы могут быть разные точки разбиения в двух контурах.
    // Торцы и откосы без параллельной стены оставляем на месте.
    function sharedEdge(room, a, b) {
      return rooms.some(function (other) {
        if (other === room) return false;
        return other.polys.some(function (ring) {
          return ring.some(function (start, index) {
            var end = ring[(index + 1) % ring.length];
            var dot = (b[0] - a[0]) * (end[0] - start[0]) + (b[1] - a[1]) * (end[1] - start[1]);
            if (dot >= 0) return false;
            if (distPointSeg(a, start, end) < 0.03 && distPointSeg(b, start, end) < 0.03) return true;
            // На углу зазор поперёк и вдоль ребра измеряем отдельно.
            var dx = b[0] - a[0], dy = b[1] - a[1], length = Math.hypot(dx, dy);
            function nearCorner(p, corner) {
              var x = p[0] - corner[0], y = p[1] - corner[1];
              return Math.abs(x * dx + y * dy) < 0.03 * length &&
                     Math.abs(x * dy - y * dx) < 0.03 * length;
            }
            return length > 0.12 && nearCorner(start, b) && nearCorner(end, a);
          });
        });
      });
    }

    // грани стен по ребрам комнат
    rooms.forEach(function (r) {
      r.polys.forEach(function (ring) {
        for (var i = 0; i < ring.length; i++) {
          var a = ring[i], b = ring[(i + 1) % ring.length];
          var len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 0.06) continue;
          var mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          var virtual = dividers.some(function (d) { return distPointSeg(a, d[0], d[1]) < 0.06 && distPointSeg(b, d[0], d[1]) < 0.06 && distPointSeg(mid, d[0], d[1]) < 0.06; });
          if (virtual) continue;
          var e = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], n = [-e[1], e[0], 0];
          var host = null, hd = Infinity;
          walls.forEach(function (w) {
            var par = Math.abs(e[0] * w.u[1] - e[1] * w.u[0]);
            var dl = Math.abs((mid[0] - w.a[0]) * w.u[1] - (mid[1] - w.a[1]) * w.u[0]);
            var pr = (mid[0] - w.a[0]) * w.u[0] + (mid[1] - w.a[1]) * w.u[1];
            if (par < 0.06 && dl <= w.t / 2 + 0.1 && pr >= -w.t && pr <= w.L + w.t && dl < hd) { hd = dl; host = w; }
          });
          if (!host && sharedEdge(r, a, b)) continue;
          var cuts = [];
          if (host) openings.forEach(function (o) {
            if (o.wall_id !== host.id) return;
            var sa = (o.a[0] - a[0]) * e[0] + (o.a[1] - a[1]) * e[1], sb = (o.b[0] - a[0]) * e[0] + (o.b[1] - a[1]) * e[1];
            var s0 = Math.max(0, Math.min(sa, sb)), s1 = Math.min(len, Math.max(sa, sb));
            if (s1 - s0 > 0.02) cuts.push({ s0: s0, s1: s1, z0: o.z0, z1: o.z1, kind: o.kind, id: o.id });
          });
          cuts.sort(function (p, q) { return p.s0 - q.s0; });
          var at = function (s, z) { return [a[0] + e[0] * s, a[1] + e[1] * s, z]; };
          var q = function (s0, s1, z0, z1) { if (s1 - s0 > 1e-4 && z1 - z0 > 1e-4) wallMesh.quad(at(s0, z0), at(s1, z0), at(s1, z1), at(s0, z1), n, COLORS.wall, r.index); };
          var cur = 0;
          cuts.forEach(function (c) {
            q(cur, c.s0, 0, H);
            q(c.s0, c.s1, 0, c.z0); q(c.s0, c.s1, c.z1, H);
            cur = Math.max(cur, c.s1);
          });
          q(cur, len, 0, H);
          faces.push({ room: r.id, a: a, b: b, len: len, wall: host && host.id, cuts: cuts });
        }
      });
    });

    // верхние торцы стен (линия разреза) и контуры стен для карты
    var wallRects = [];
    walls.forEach(function (w) {
      var ext0 = w.caps.start === 'half_thickness_union' ? w.t / 2 : 0, ext1 = w.caps.end === 'half_thickness_union' ? w.t / 2 : 0;
      var nrm = [-w.u[1], w.u[0]], h = w.t / 2;
      var p0 = [w.a[0] - w.u[0] * ext0, w.a[1] - w.u[1] * ext0], p1 = [w.b[0] + w.u[0] * ext1, w.b[1] + w.u[1] * ext1];
      var rect = [[p0[0] + nrm[0] * h, p0[1] + nrm[1] * h], [p1[0] + nrm[0] * h, p1[1] + nrm[1] * h], [p1[0] - nrm[0] * h, p1[1] - nrm[1] * h], [p0[0] - nrm[0] * h, p0[1] - nrm[1] * h]];
      wallRects.push({ id: w.id, ring: rect });
      wallMesh.quad([rect[0][0], rect[0][1], H], [rect[1][0], rect[1][1], H], [rect[2][0], rect[2][1], H], [rect[3][0], rect[3][1], H], [0, 0, 1], COLORS.cap, -1);
    });

    // дуги открывания дверей (поддержка и apartment_v1, и layout.door_swings)
    var rawSwings = (apt.door_swings && apt.door_swings.length) ? apt.door_swings : (layout.door_swings || []);
    var swings = rawSwings.map(function (s) {
      if (s.hinge_mm && s.closed_end_mm && s.open_end_mm) {
        var h = cv(s.hinge_mm), c = cv(s.closed_end_mm), o = cv(s.open_end_mm);
        return {
          id: s.id || ('SW-' + s.opening_id), opening_id: s.opening_id, hinge: h, closed: c, open: o,
          r: Math.hypot(c[0] - h[0], c[1] - h[1]),
          a0: Math.atan2(c[1] - h[1], c[0] - h[0]), a1: Math.atan2(o[1] - h[1], o[0] - h[0])
        };
      }
      if (s.hinge_point_mm && s.latch_point_mm) {
        var hp = [s.hinge_point_mm[0] / 1000, s.hinge_point_mm[1] / 1000];
        var lp = [s.latch_point_mm[0] / 1000, s.latch_point_mm[1] / 1000];
        var rad = Math.hypot(lp[0] - hp[0], lp[1] - hp[1]);
        var ang0 = Math.atan2(lp[1] - hp[1], lp[0] - hp[0]);
        var dir = s.sweep_direction === 'cw' ? -1 : 1;
        var ang1 = ang0 + dir * ((s.swing_angle_deg || 90) * Core.DEG);
        var op = [hp[0] + Math.cos(ang1) * rad, hp[1] + Math.sin(ang1) * rad];
        return { id: 'SW-' + s.opening_id, opening_id: s.opening_id, hinge: hp, closed: lp, open: op, r: rad, a0: ang0, a1: ang1 };
      }
      return null;
    }).filter(Boolean);

    // составные 3D-силуэты мебели, кухни, сантехники, стекла и дверей (W6)
    var builtFurn = Furn.buildLayoutMeshes(layout, {
      ceilingHeightM: H,
      roomIndexMap: roomIndex,
      openings: openings,
      wallById: wallById,
      swings: swings
    });
    var items = builtFurn.items;
    var doors = builtFurn.doors;

    // точки тура
    var points = (layout.cameras || []).map(function (c) {
      return {
        id: c.id, name: c.name_ru || c.id, room_id: c.room_id,
        pos: [c.position_mm[0] / 1000, c.position_mm[1] / 1000, (c.position_mm[2] || 1500) / 1000],
        yaw: (c.yaw_deg || 0) * Core.DEG, source: 'layout.cameras',
        neighbors: c.neighbors ? c.neighbors.slice() : null
      };
    });
    var haveRoom = {}; points.forEach(function (p) { haveRoom[p.room_id] = true; });
    var extraOrder = opts.extraPointOrder || ['R2', 'R1', 'R5'];
    rooms.slice().sort(function (p, q) {
      var ip = extraOrder.indexOf(p.id), iq = extraOrder.indexOf(q.id);
      return (ip < 0 ? 99 : ip) - (iq < 0 ? 99 : iq);
    }).forEach(function (r) {
      if (haveRoom[r.id] || !r.polys.length) return;
      var best = r.polys[0], ba = 0; r.polys.forEach(function (p) { var ar = polygonArea(p); if (ar > ba) { ba = ar; best = p; } });
      var pole = poleOfInaccessibility(best);
      var tgt = [0, 0], bl = -1;
      best.forEach(function (v) { var dd = Math.hypot(v[0] - pole[0], v[1] - pole[1]); if (dd > bl) { bl = dd; tgt = v; } });
      points.push({
        id: 'point-' + r.id, name: r.name, room_id: r.id, pos: [pole[0], pole[1], 1.5],
        yaw: Math.atan2(tgt[1] - pole[1], tgt[0] - pole[0]), source: 'auto_room_pole'
      });
    });

    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    wallRects.forEach(function (w) { w.ring.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); }); });
    rooms.forEach(function (r) { r.polys.forEach(function (g) { g.forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); }); }); });

    var meshes = {
      main: floorMesh.finish(),
      walls: wallMesh.finish(),
      items: builtFurn.meshes.items,
      ceiling: ceilMesh.finish(),
      glass: builtFurn.meshes.glass,
      doors: builtFurn.meshes.doors
    };
    var totalTriangles = (meshes.main.count + meshes.walls.count + meshes.items.count +
      meshes.ceiling.count + meshes.glass.count + meshes.doors.count) / 3;

    return {
      source: 'apartment_v1', height: H, bounds: { minX: minX, minY: minY, maxX: maxX, maxY: maxY },
      rooms: rooms, openGroups: openGroups, walls: walls, wallRects: wallRects,
      openings: openings, swings: swings, items: items, doors: doors, points: points,
      faces: faces, dividers: dividers, totalTriangles: totalTriangles,
      meshes: meshes
    };
  }

  /* ---------- Сборка из .glb ---------- */
  function fromGlb(buffer, opts) {
    opts = opts || {};
    var g = Glb.parseGlb(buffer);
    var mFloor = new MeshBuilder(), mWall = new MeshBuilder(), mItem = new MeshBuilder();
    var mCeil = new MeshBuilder(), mGlass = new MeshBuilder(), mDoor = new MeshBuilder();
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = 0;
    var tris = g.triangles;
    for (var i = 0; i < tris.length; i++) {
      var t = tris[i];
      var a = [t.v[0] / 1000, t.v[1] / 1000, t.v[2] / 1000];
      var b = [t.v[3] / 1000, t.v[4] / 1000, t.v[5] / 1000];
      var c = [t.v[6] / 1000, t.v[7] / 1000, t.v[8] / 1000];
      var cr = Core.cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
      if (Math.hypot(cr[0], cr[1], cr[2]) <= 1e-10) continue;
      var n = Core.norm(cr);
      [a, b, c].forEach(function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); maxZ = Math.max(maxZ, p[2]); });
      var col = t.color || (n[2] > 0.7 ? COLORS.floorWood : n[2] < -0.7 ? COLORS.ceiling : COLORS.wall);
      var nn = String(t.nodeName || '').toUpperCase();
      if (nn.indexOf('CEILING_') === 0) mCeil.tri(a, b, c, n, col, -1);
      else if (nn.indexOf('GLASS') === 0 || (t.alpha != null && t.alpha < 0.85)) mGlass.tri(a, b, c, n, col, -1);
      else if (nn.indexOf('DOOR') === 0) mDoor.tri(a, b, c, n, col, -1);
      else if (nn.indexOf('FURNITURE') === 0 || nn.indexOf('JOINERY') === 0) mItem.tri(a, b, c, n, col, -1);
      else if (nn.indexOf('FLOOR') === 0) mFloor.tri(a, b, c, n, col, -1);
      else (n[2] < -0.7 ? mCeil : mWall).tri(a, b, c, n, col, -1);
    }
    var points = (opts.points || []).map(function (p) {
      return { id: p.id, name: p.name, room_id: p.room_id || null, pos: [p.position_mm[0] / 1000, p.position_mm[1] / 1000, (p.position_mm[2] || 1500) / 1000], yaw: (p.yaw_deg || 0) * Core.DEG, source: 'config' };
    });
    var meshes = {
      main: mFloor.finish(),
      walls: mWall.finish(),
      items: mItem.finish(),
      ceiling: mCeil.finish(),
      glass: mGlass.finish(),
      doors: mDoor.finish()
    };
    var totalTriangles = (meshes.main.count + meshes.walls.count + meshes.items.count +
      meshes.ceiling.count + meshes.glass.count + meshes.doors.count) / 3;
    return {
      source: 'glb', height: opts.height || maxZ || 2.6, bounds: { minX: minX, minY: minY, maxX: maxX, maxY: maxY },
      rooms: [], openGroups: {}, walls: [], wallRects: [], openings: [], swings: [], items: [], doors: [], points: points, faces: [], dividers: [],
      totalTriangles: totalTriangles,
      meshes: meshes
    };
  }

  return {
    ROOM_NAMES: ROOM_NAMES, COLORS: COLORS, fromApartment: fromApartment, fromGlb: fromGlb, triangulate: triangulate,
    polygonArea: polygonArea, cleanRing: cleanRing, poleOfInaccessibility: poleOfInaccessibility,
    computeOpenZoneGroups: computeOpenZoneGroups
  };
});
