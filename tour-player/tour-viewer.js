/* mHome 3D-тур (Matterport-формат, W6): автономный WebGL + Canvas плеер без внешних библиотек и сети.
   Работает через HTTP и HTTPS. Поддерживает:
   - Прогулку 360° по всем помещениям квартиры (кэш до четырёх 8K или двух 4K);
   - Кукольный домик 3D с переключателем "Текстуры 360° / Чистый 3D-макет" и мульти-панорамной проекцией до 4 панорам;
   - Составную мебель, стеклянные перегородки (буфер glass) и полупрозрачные при перелете двери (буфер doors);
   - Полноэкранный 2D-план и миникарту с радаром обзора и жестким roll === 0. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./tour-core.js'), require('./scene-builder.js'));
  } else {
    root.TourViewer = factory(root.TourCore, root.TourScene);
  }
})(typeof self !== 'undefined' ? self : this, function (Core, Scene) {
  'use strict';

  var MAX_PANOS = 4;

  var EQ_VS = 'attribute vec2 a_pos; void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }';

  var EQ_FS =
    'precision highp float;' +
    'uniform sampler2D u_pano;' +
    'uniform vec2 u_size;' +
    'uniform float u_aspect, u_tanHalfFov, u_centerAz;' +
    'uniform vec3 u_fwd, u_right, u_up;' +
    'const float PI = 3.141592653589793;' +
    'void main(){' +
      'vec2 ndc = (gl_FragCoord.xy / u_size) * 2.0 - 1.0;' +
      'vec3 d = normalize(u_fwd + u_right * (ndc.x * u_tanHalfFov * u_aspect) + u_up * (ndc.y * u_tanHalfFov));' +
      'float az = (abs(d.x) + abs(d.y) > 1e-6) ? atan(d.x, d.y) : 0.0;' +
      'float u = fract((az - u_centerAz) / (2.0 * PI) + 0.5);' +
      'float v = 0.5 - asin(clamp(d.z, -1.0, 1.0)) / PI;' +
      'gl_FragColor = texture2D(u_pano, vec2(u, v));' +
    '}';

  var MESH_VS =
    'attribute vec3 a_pos, a_nrm, a_col;' +
    'attribute float a_room;' +
    'uniform mat4 u_vp;' +
    'varying vec3 v_pos, v_nrm, v_col;' +
    'varying float v_room;' +
    'void main(){' +
      'v_pos = a_pos; v_nrm = a_nrm; v_col = a_col; v_room = a_room;' +
      'gl_Position = u_vp * vec4(a_pos, 1.0);' +
    '}';

  var MESH_FS =
    'precision highp float;' +
    'varying vec3 v_pos, v_nrm, v_col;' +
    'varying float v_room;' +
    'uniform sampler2D u_panoA, u_panoB;' +
    'uniform float u_hasA, u_hasB, u_mix, u_panoWeight, u_hoverRoom, u_alpha, u_ceilH;' +
    'uniform vec3 u_posA, u_posB;' +
    'uniform float u_azA, u_azB;' +
    'uniform float u_dhWeight;' +
    'uniform sampler2D u_pano0, u_pano1, u_pano2, u_pano3;' +
    'uniform vec3 u_pos0, u_pos1, u_pos2, u_pos3;' +
    'uniform float u_az0, u_az1, u_az2, u_az3;' +
    'uniform float u_room0, u_room1, u_room2, u_room3;' +
    'uniform float u_slotOn0, u_slotOn1, u_slotOn2, u_slotOn3;' +
    'uniform vec4 u_allowLo0, u_allowHi0;' +
    'uniform vec4 u_allowLo1, u_allowHi1;' +
    'uniform vec4 u_allowLo2, u_allowHi2;' +
    'uniform vec4 u_allowLo3, u_allowHi3;' +
    'const float PI = 3.141592653589793;' +
    'vec3 samplePano(sampler2D tex, vec3 camPos, float az0, vec3 wp){' +
      'vec3 d = normalize(wp - camPos);' +
      'float az = (abs(d.x) + abs(d.y) > 1e-6) ? atan(d.x, d.y) : 0.0;' +
      'float u = fract((az - az0) / (2.0 * PI) + 0.5);' +
      'float v = 0.5 - asin(clamp(d.z, -1.0, 1.0)) / PI;' +
      'return texture2D(tex, vec2(u, v)).rgb;' +
    '}' +
    'float roomAllowWeight(float vr, float slotRoom, vec4 lo, vec4 hi, float wz){' +
      'if (wz > u_ceilH - 0.012 && vr < -0.5) return 0.0;' +
      'if (vr < -0.5) return 0.25;' +
      'if (abs(vr - slotRoom) < 0.25) return 1.0;' +
      'if (abs(vr - 0.0) < 0.25) return lo.x;' +
      'if (abs(vr - 1.0) < 0.25) return lo.y;' +
      'if (abs(vr - 2.0) < 0.25) return lo.z;' +
      'if (abs(vr - 3.0) < 0.25) return lo.w;' +
      'if (abs(vr - 4.0) < 0.25) return hi.x;' +
      'if (abs(vr - 5.0) < 0.25) return hi.y;' +
      'if (abs(vr - 6.0) < 0.25) return hi.z;' +
      'if (abs(vr - 7.0) < 0.25) return hi.w;' +
      'return 0.0;' +
    '}' +
    'void accumSlot(sampler2D tex, float on, vec3 camPos, float az0, float sRoom, vec4 lo, vec4 hi,' +
                   'vec3 wp, vec3 n, float vr, inout vec3 sumCol, inout float sumW){' +
      'if (on < 0.5) return;' +
      'float rw = roomAllowWeight(vr, sRoom, lo, hi, wp.z);' +
      'if (rw <= 0.001) return;' +
      'vec3 toCam = camPos - wp;' +
      'float dist = length(toCam);' +
      'float inc = max(dot(n, normalize(camPos - v_pos)), 0.0);' +
      'float angW = smoothstep(0.04, 0.36, inc);' +
      'if (angW <= 0.001) return;' +
      'float distW = 1.0 / (1.0 + 0.14 * dist * dist);' +
      'float w = rw * angW * distW;' +
      'sumCol += samplePano(tex, camPos, az0, wp) * w;' +
      'sumW += w;' +
    '}' +
    'void main(){' +
      'vec3 n = normalize(v_nrm);' +
      'vec3 keyDir = normalize(vec3(0.45, 0.55, 0.72));' +
      'vec3 fillDir = normalize(vec3(-0.52, -0.36, 0.44));' +
      'float diff = max(dot(n, keyDir), 0.0);' +
      'float fill = max(dot(n, fillDir), 0.0);' +
      'float hemi = 0.5 + 0.5 * n.z;' +
      'float floorAO = 0.82 + 0.18 * smoothstep(0.0, 0.38, v_pos.z);' +
      'float ceilAO = 0.88 + 0.12 * (1.0 - smoothstep(u_ceilH - 0.30, u_ceilH, v_pos.z));' +
      'float ao = floorAO * ceilAO * (0.88 + 0.12 * hemi);' +
      'float lightFactor = ao * (0.50 + 0.36 * diff + 0.14 * fill);' +
      'vec3 base = v_col * lightFactor;' +
      'if (n.z > 0.9 && v_pos.z < 0.005) {' +
        'float gx = smoothstep(0.95, 1.0, abs(sin(v_pos.x * PI / 0.6)));' +
        'float gy = smoothstep(0.95, 1.0, abs(sin(v_pos.y * PI / 0.15)));' +
        'base *= 1.0 - 0.045 * max(gx, gy * 0.6);' +
      '}' +
      'vec3 finalCol = base;' +
      'if (u_dhWeight > 0.001) {' +
        'vec3 sumCol = vec3(0.0);' +
        'float sumW = 0.0;' +
        'accumSlot(u_pano0, u_slotOn0, u_pos0, u_az0, u_room0, u_allowLo0, u_allowHi0, v_pos, n, v_room, sumCol, sumW);' +
        'accumSlot(u_pano1, u_slotOn1, u_pos1, u_az1, u_room1, u_allowLo1, u_allowHi1, v_pos, n, v_room, sumCol, sumW);' +
        'accumSlot(u_pano2, u_slotOn2, u_pos2, u_az2, u_room2, u_allowLo2, u_allowHi2, v_pos, n, v_room, sumCol, sumW);' +
        'accumSlot(u_pano3, u_slotOn3, u_pos3, u_az3, u_room3, u_allowLo3, u_allowHi3, v_pos, n, v_room, sumCol, sumW);' +
        'if (sumW > 0.001) {' +
          'vec3 dhProj = sumCol / sumW;' +
          'float cov = clamp(sumW * 2.2, 0.0, 1.0);' +
          'vec3 dhLit = dhProj * mix(1.0, lightFactor * 1.12, 0.22);' +
          'finalCol = mix(finalCol, dhLit, u_dhWeight * cov * 0.86);' +
        '}' +
      '}' +
      'if (u_panoWeight > 0.001) {' +
        'vec3 cA = (u_hasA > 0.5) ? samplePano(u_panoA, u_posA, u_azA, v_pos) : finalCol;' +
        'vec3 cB = (u_hasB > 0.5) ? samplePano(u_panoB, u_posB, u_azB, v_pos) : finalCol;' +
        'vec3 proj = mix(cA, cB, u_mix);' +
        'finalCol = mix(finalCol, proj, u_panoWeight);' +
      '}' +
      'if (u_hoverRoom >= -0.1 && abs(v_room - u_hoverRoom) < 0.25) {' +
        'finalCol = mix(finalCol, vec3(0.32, 0.82, 0.68), 0.22);' +
      '}' +
      'gl_FragColor = vec4(finalCol, u_alpha);' +
    '}';

  function isPow2(v) { return v > 0 && (v & (v - 1)) === 0; }

  function formatPointLabel(point, roomsById) {
    var room = roomsById && roomsById[point.room_id];
    var rname = room ? room.name : '';
    if (!rname || point.name === rname) return point.name;
    if (point.name.indexOf(rname) >= 0) return point.name;
    return rname + ' (' + point.name + ')';
  }

  /* Стекла окон (сохраняет точный контракт 24 вершин на 2 окна). */
  function buildWindowGlass(scene) {
    var pos = [];
    var nrm = [];
    var col = [];
    var room = [];
    (scene.openings || []).forEach(function (o) {
      if (o.kind !== 'window') return;
      var dx = o.b[0] - o.a[0], dy = o.b[1] - o.a[1], l = Math.hypot(dx, dy) || 1;
      var nx = -dy / l, ny = dx / l;
      var a0 = [o.a[0], o.a[1], o.z0], b0 = [o.b[0], o.b[1], o.z0];
      var b1 = [o.b[0], o.b[1], o.z1], a1 = [o.a[0], o.a[1], o.z1];
      var tris = [a0, b0, b1, a0, b1, a1, a0, b1, b0, a0, a1, b1];
      for (var i = 0; i < tris.length; i++) {
        pos.push(tris[i][0], tris[i][1], tris[i][2]);
        var s = i < 6 ? 1 : -1;
        nrm.push(nx * s, ny * s, 0);
        col.push(0.58, 0.80, 0.90);
        room.push(-1);
      }
    });
    return {
      pos: new Float32Array(pos),
      nrm: new Float32Array(nrm),
      col: new Float32Array(col),
      room: new Float32Array(room),
      count: pos.length / 3
    };
  }

  /* Объединенный буфер полупрозрачного стекла: окна + стеклянные перегородки душа (SHOWER-SCREEN). */
  function buildAllGlass(scene) {
    var win = buildWindowGlass(scene);
    var extra = scene && scene.meshes && scene.meshes.glass;
    if (!extra || !extra.count) return win;
    var totalCount = win.count + extra.count;
    var pos = new Float32Array(totalCount * 3);
    var nrm = new Float32Array(totalCount * 3);
    var col = new Float32Array(totalCount * 3);
    var room = new Float32Array(totalCount);
    pos.set(win.pos, 0); pos.set(extra.pos, win.pos.length);
    nrm.set(win.nrm, 0); nrm.set(extra.nrm, win.nrm.length);
    col.set(win.col, 0); col.set(extra.col, win.col.length);
    room.set(win.room, 0); room.set(extra.room, win.room.length);
    return { pos: pos, nrm: nrm, col: col, room: room, count: totalCount };
  }

  /* Вычисление маски видимости комнат для одной панорамы Кукольного домика (без пробоя сквозь глухие стены). */
  function computeRoomAllowVectors(slotPoint, scene, activeSlotPoints, roomsById) {
    var allow = [0, 0, 0, 0, 0, 0, 0, 0];
    if (!slotPoint) return { roomIdx: -99, lo: [0, 0, 0, 0], hi: [0, 0, 0, 0] };
    var slotRoom = roomsById && roomsById[slotPoint.room_id];
    if (!slotRoom) {
      // Резервный режим для .glb без разметки полигонов комнат
      return { roomIdx: -1, lo: [0.6, 0.6, 0.6, 0.6], hi: [0.6, 0.6, 0.6, 0.6] };
    }
    var coveredRoomIds = {};
    (activeSlotPoints || []).forEach(function (sp) {
      if (sp && sp.room_id) coveredRoomIds[sp.room_id] = true;
    });
    (scene.rooms || []).forEach(function (r) {
      if (r.index < 0 || r.index >= 8) return;
      if (r.index === slotRoom.index) {
        allow[r.index] = 1.0;
      } else if (r.openGroup != null && slotRoom.openGroup != null && r.openGroup === slotRoom.openGroup) {
        allow[r.index] = coveredRoomIds[r.id] ? 0.42 : 0.65;
      } else {
        allow[r.index] = 0.0;
      }
    });
    return {
      roomIdx: slotRoom.index,
      lo: [allow[0], allow[1], allow[2], allow[3]],
      hi: [allow[4], allow[5], allow[6], allow[7]]
    };
  }

  /* Чистое математическое зеркало мульти-панорамного шейдера meshFS (для CPU-тестов и верификации). */
  function evaluateDollhouseShading(frag, slots, dhWeight, ceilH) {
    ceilH = ceilH || 2.6;
    var n = Core.norm(frag.nrm);
    var keyDir = Core.norm([0.45, 0.55, 0.72]);
    var fillDir = Core.norm([-0.52, -0.36, 0.44]);
    var diff = Math.max(Core.dot(n, keyDir), 0);
    var fill = Math.max(Core.dot(n, fillDir), 0);
    var hemi = 0.5 + 0.5 * n[2];
    var floorAO = 0.82 + 0.18 * Core.smoothstep(0.0, 0.38, frag.pos[2]);
    var ceilAO = 0.88 + 0.12 * (1.0 - Core.smoothstep(ceilH - 0.30, ceilH, frag.pos[2]));
    var ao = floorAO * ceilAO * (0.88 + 0.12 * hemi);
    var lightFactor = ao * (0.50 + 0.36 * diff + 0.14 * fill);
    var base = [frag.col[0] * lightFactor, frag.col[1] * lightFactor, frag.col[2] * lightFactor];
    var finalCol = base.slice();
    var sumCol = [0, 0, 0], sumW = 0;

    if (dhWeight > 0.001 && slots && slots.length) {
      for (var i = 0; i < Math.min(4, slots.length); i++) {
        var s = slots[i];
        if (!s || !s.on) continue;
        var vr = frag.room;
        var rw = 0;
        if (frag.pos[2] > ceilH - 0.012 && vr < -0.5) rw = 0;
        else if (vr < -0.5) rw = 0.25;
        else if (Math.abs(vr - s.roomIdx) < 0.25) rw = 1.0;
        else if (vr >= 0 && vr < 4) rw = s.allowLo[Math.round(vr)] || 0;
        else if (vr >= 4 && vr < 8) rw = s.allowHi[Math.round(vr) - 4] || 0;
        if (rw <= 0.001) continue;

        var toCam = [s.pos[0] - frag.pos[0], s.pos[1] - frag.pos[1], s.pos[2] - frag.pos[2]];
        var dist = Math.hypot(toCam[0], toCam[1], toCam[2]);
        var L = Core.norm(toCam);
        var inc = Math.max(Core.dot(n, L), 0);
        var angW = Core.smoothstep(0.04, 0.36, inc);
        if (angW <= 0.001) continue;
        var distW = 1.0 / (1.0 + 0.14 * dist * dist);
        var w = rw * angW * distW;
        var dirFromCam = [frag.pos[0] - s.pos[0], frag.pos[1] - s.pos[1], frag.pos[2] - s.pos[2]];
        var uv = Core.equirectUV(dirFromCam, s.az || 0);
        var texCol = s.sampleFn ? s.sampleFn(uv[0], uv[1]) : [1, 1, 1];
        sumCol[0] += texCol[0] * w;
        sumCol[1] += texCol[1] * w;
        sumCol[2] += texCol[2] * w;
        sumW += w;
      }
      if (sumW > 0.001) {
        var dhProj = [sumCol[0] / sumW, sumCol[1] / sumW, sumCol[2] / sumW];
        var cov = Core.clamp(sumW * 2.2, 0, 1);
        var litScale = Core.lerp(1.0, lightFactor * 1.12, 0.22);
        var dhLit = [dhProj[0] * litScale, dhProj[1] * litScale, dhProj[2] * litScale];
        var mixF = dhWeight * cov * 0.86;
        finalCol = [
          Core.lerp(finalCol[0], dhLit[0], mixF),
          Core.lerp(finalCol[1], dhLit[1], mixF),
          Core.lerp(finalCol[2], dhLit[2], mixF)
        ];
      }
    }

    return {
      baseColor: base,
      finalColor: finalCol,
      lightFactor: lightFactor,
      totalSlotWeight: sumW
    };
  }

  function drawFloorPlan(ctx, w, h, scene, tour, opts) {
    opts = opts || {};
    var pad = opts.pad != null ? opts.pad : 14;
    var mt = Core.makeMapTransform(scene.bounds, w, h, pad);
    var hoverId = opts.hoverId || null;
    var showLabels = !!opts.showLabels;
    var showAreas = !!opts.showAreas;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = opts.bg || '#f6f8f6';
    ctx.fillRect(0, 0, w, h);

    var curPoint = tour.byId[tour.pointId];
    var activeRoomId = curPoint ? curPoint.room_id : null;

    // 1. Заливка помещений
    (scene.rooms || []).forEach(function (r) {
      var isTile = r.role === 'bathroom' || r.role === 'wc' || r.role === 'restroom' || r.role === 'hallway';
      var isActive = r.id === activeRoomId;
      ctx.fillStyle = isActive
        ? (isTile ? '#e2efea' : '#efe7d6')
        : (isTile ? '#eaeceb' : '#f4eee2');
      r.polys.forEach(function (ring) {
        if (!ring.length) return;
        ctx.beginPath();
        ring.forEach(function (pt, idx) {
          var c = mt.toCanvas(pt);
          if (idx === 0) ctx.moveTo(c[0], c[1]);
          else ctx.lineTo(c[0], c[1]);
        });
        ctx.closePath();
        ctx.fill();
      });
    });

    // 2. Виртуальные границы зон
    if (scene.dividers && scene.dividers.length) {
      ctx.save();
      ctx.strokeStyle = 'rgba(110, 130, 122, 0.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      scene.dividers.forEach(function (d) {
        var a = mt.toCanvas(d[0]), b = mt.toCanvas(d[1]);
        ctx.beginPath();
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        ctx.stroke();
      });
      ctx.restore();
    }

    // 3. Мебель, кухня и сантехника
    (scene.items || []).forEach(function (it) {
      if (!it.ring || !it.ring.length) return;
      var aid = String(it.asset_id || '');
      ctx.fillStyle = /RUG/.test(aid) ? 'rgba(202, 192, 174, 0.45)'
        : /SOFA|CHAIR|BED/.test(aid) ? 'rgba(154, 146, 134, 0.52)'
        : /KITCHEN|WARDROBE|HALL/.test(aid) ? 'rgba(216, 212, 202, 0.78)'
        : /TOILET|VANITY|SHOWER|LAUNDRY|BATH|TOWEL/.test(aid) ? 'rgba(205, 224, 228, 0.80)'
        : 'rgba(176, 162, 142, 0.55)';
      ctx.strokeStyle = 'rgba(72, 88, 84, 0.48)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      it.ring.forEach(function (pt, idx) {
        var c = mt.toCanvas(pt);
        if (idx === 0) ctx.moveTo(c[0], c[1]);
        else ctx.lineTo(c[0], c[1]);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    });

    // 4. Стены
    ctx.fillStyle = '#233436';
    (scene.wallRects || []).forEach(function (wr) {
      if (!wr.ring || !wr.ring.length) return;
      ctx.beginPath();
      wr.ring.forEach(function (pt, idx) {
        var c = mt.toCanvas(pt);
        if (idx === 0) ctx.moveTo(c[0], c[1]);
        else ctx.lineTo(c[0], c[1]);
      });
      ctx.closePath();
      ctx.fill();
    });

    // 5. Окна
    (scene.openings || []).forEach(function (o) {
      if (o.kind !== 'window') return;
      var a = mt.toCanvas(o.a), b = mt.toCanvas(o.b);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = Math.max(2.5, mt.scale * 0.14);
      ctx.beginPath();
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      ctx.stroke();
    });

    // 6. Дуги дверей
    ctx.strokeStyle = '#c85a64';
    ctx.lineWidth = 1.25;
    (scene.swings || []).forEach(function (sw) {
      var hc = mt.toCanvas(sw.hinge);
      var oc = mt.toCanvas(sw.open);
      var cc = mt.toCanvas(sw.closed);
      ctx.beginPath();
      ctx.moveTo(hc[0], hc[1]);
      ctx.lineTo(oc[0], oc[1]);
      ctx.stroke();

      var a0 = Math.atan2(cc[1] - hc[1], cc[0] - hc[0]);
      var a1 = Math.atan2(oc[1] - hc[1], oc[0] - hc[0]);
      var diff = (a1 - a0 + Math.PI * 2) % (Math.PI * 2);
      var ccw = diff > Math.PI;
      ctx.save();
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.arc(hc[0], hc[1], sw.r * mt.scale, a0, a1, ccw);
      ctx.stroke();
      ctx.restore();
    });

    // 7. Названия комнат (в режиме полного 2D-плана)
    if (showLabels) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      (scene.rooms || []).forEach(function (r) {
        var lp = r.label;
        if (r.role === 'kitchen_living' && r.polys && r.polys[0]) lp = [3.75, 2.30];
        var c = mt.toCanvas(lp);
        // Сдвигаем подпись вниз, если она пересекается с точкой камеры в той же комнате
        var nearPt = (tour.points || []).some(function (pt) {
          var pc = mt.toCanvas([pt.pos[0], pt.pos[1]]);
          return Math.hypot(pc[0] - c[0], pc[1] - c[1]) < 46;
        });
        var ly = nearPt ? c[1] + 34 : c[1];
        ctx.font = '700 12px "Segoe UI", Arial, sans-serif';
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.fillText(r.name, c[0] + 1, ly + 1);
        ctx.fillStyle = '#203832';
        ctx.fillText(r.name, c[0], ly);
        if (showAreas && r.polys.length) {
          var area = r.polys.reduce(function (s, g) { return s + Scene.polygonArea(g); }, 0);
          ctx.font = '500 11px "Segoe UI", Arial, sans-serif';
          ctx.fillStyle = '#536c64';
          ctx.fillText(area.toFixed(1) + ' м2', c[0], ly + 14);
        }
      });
      ctx.restore();
    }

    // 8. Радар обзора
    if (tour.mode !== 'dollhouse') {
      var camC = mt.toCanvas([tour.cam.pos[0], tour.cam.pos[1]]);
      var aspect = opts.aspect || 1.6;
      var fan = Core.radarFan(tour.cam.yaw, tour.cam.fovY, aspect);
      var radLen = Math.max(26, Math.min(w, h) * 0.22);
      var grad = ctx.createRadialGradient(camC[0], camC[1], 2, camC[0], camC[1], radLen);
      grad.addColorStop(0, 'rgba(45, 160, 120, 0.48)');
      grad.addColorStop(1, 'rgba(45, 160, 120, 0.03)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(camC[0], camC[1]);
      ctx.arc(camC[0], camC[1], radLen, fan.a0, fan.a1, false);
      ctx.closePath();
      ctx.fill();
    }

    // 9. Точки тура
    (tour.points || []).forEach(function (pt) {
      var c = mt.toCanvas([pt.pos[0], pt.pos[1]]);
      var active = pt.id === tour.pointId;
      var hov = pt.id === hoverId;
      var ready = !!pt.pano;
      var r = active ? 6.5 : hov ? 6 : 4.5;
      if (active || hov) {
        ctx.beginPath();
        ctx.arc(c[0], c[1], r + 4, 0, Math.PI * 2);
        ctx.fillStyle = active ? 'rgba(45, 112, 84, 0.28)' : 'rgba(56, 189, 248, 0.28)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(c[0], c[1], r, 0, Math.PI * 2);
      ctx.fillStyle = active ? '#1c6b4d' : (ready ? '#2aa376' : '#d89a36');
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      if (showLabels) {
        ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#18332c';
        ctx.fillText(pt.name, c[0] + 9, c[1]);
      }
    });

    return mt;
  }

  function makeTourPoints(scene, panoMap) {
    panoMap = panoMap || {};
    var roomsById = {};
    (scene.rooms || []).forEach(function (r) { roomsById[r.id] = r; });
    return (scene.points || []).map(function (p) {
      var cfg = panoMap[p.id] || {};
      var azDeg = cfg.centerAzimuthDeg != null ? cfg.centerAzimuthDeg : (cfg.offset_deg != null ? cfg.offset_deg : 0);
      var hasPano = !!(cfg.src || cfg.dataScript || cfg.pano);
      return {
        id: p.id,
        name: p.name,
        label: formatPointLabel(p, roomsById),
        room_id: p.room_id,
        pos: p.pos.slice(),
        yaw: cfg.startYawDeg != null ? cfg.startYawDeg * Core.DEG : p.yaw,
        centerAzimuth: azDeg * Core.DEG,
        neighbors: Array.isArray(p.neighbors) ? p.neighbors.slice() : null,
        pano: hasPano ? (cfg.src || cfg.pano || cfg.dataScript) : null,
        panoScript: cfg.dataScript || null,
        panoKey: cfg.dataKey || p.id,
        status: hasPano ? 'ready' : 'pending'
      };
    });
  }

  function compileShader(gl, type, src) {
    var sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      var err = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Ошибка шейдера: ' + err);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    var p = gl.createProgram();
    gl.attachShader(p, compileShader(gl, gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compileShader(gl, gl.FRAGMENT_SHADER, fsSrc));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      var err = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new Error('Ошибка линковки шейдера: ' + err);
    }
    return p;
  }

  function createMeshBuffers(gl, mesh) {
    if (!mesh || !mesh.count) return null;
    function buf(arr) {
      var b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      return b;
    }
    return {
      pos: buf(mesh.pos),
      nrm: buf(mesh.nrm),
      col: buf(mesh.col),
      room: buf(mesh.room),
      count: mesh.count
    };
  }

  function mount(container, opts) {
    if (!container) throw new Error('Не найден контейнер плеера');
    opts = opts || {};
    var scene = opts.scene || (opts.glbBuffer ? Scene.fromGlb(opts.glbBuffer, opts) : Scene.fromApartment(opts.apartment, opts.layout, opts));
    var panoMap = opts.panos || {};
    var selected = { id: opts.styleId || '', panos: panoMap };
    var points = makeTourPoints(scene, panoMap);
    var roomsById = {};
    (scene.rooms || []).forEach(function (r) { roomsById[r.id] = r; });

    var anyPanoConfigured = points.some(function (p) { return !!p.pano; });
    var tour = Core.createTour({
      points: points,
      bounds: scene.bounds,
      height: scene.height,
      startId: opts.startId || (points[0] && points[0].id),
      dollhouseTextures: opts.dollhouseTextures != null ? !!opts.dollhouseTextures : false
    });
    tour.points.forEach(function (tp, idx) {
      tp.label = points[idx].label;
      tp.neighbors = points[idx].neighbors;
      tp.panoScript = points[idx].panoScript;
      tp.panoKey = points[idx].panoKey;
    });

    function getVisibleFloorPoints() {
      var cur = tour.byId[tour.pointId];
      var allowed = cur && Array.isArray(cur.neighbors) ? cur.neighbors : null;
      return tour.points.filter(function (pt) {
        if (pt.id === tour.pointId) return false;
        if (allowed) return allowed.indexOf(pt.id) >= 0;
        return true;
      });
    }

    container.innerHTML = '';
    var root = document.createElement('div');
    root.className = 'mht-root';
    root.innerHTML =
      '<div class="mht-stage">' +
        '<canvas class="mht-gl" aria-label="Интерактивный 3D-тур"></canvas>' +
        '<canvas class="mht-overlay" aria-label="Точки перехода и пины комнат"></canvas>' +
        '<canvas class="mht-plan" aria-label="2D-план квартиры"></canvas>' +
      '</div>' +
      '<div class="mht-top">' +
        '<div class="mht-modes" role="tablist" aria-label="Режимы просмотра">' +
          '<button type="button" class="mht-mode-btn active" data-tour-mode="walk" aria-label="Прогулка 360°">360°</button>' +
          '<button type="button" class="mht-mode-btn" data-tour-mode="dollhouse" aria-label="Кукольный домик 3D">3D-макет</button>' +
          '<button type="button" class="mht-mode-btn" data-tour-mode="plan">2D-план</button>' +
        '</div>' +
        '<div class="mht-meta">' +
          '<span class="mht-badge" data-role="badge">Панорама 360°</span>' +
          '<button type="button" class="mht-action-btn mht-dh-btn" data-role="dhTextures" style="display:none" title="Переключить: Текстуры 360° / Чистый 3D-макет">Текстуры 360°</button>' +
          '<span class="mht-angles" data-role="status"></span>' +
          '<button type="button" class="mht-action-btn" data-role="reset">Сбросить вид</button>' +
        '</div>' +
      '</div>' +
      '<div class="mht-bottom">' +
        '<div class="mht-rooms" data-role="rooms"></div>' +
        '<div class="mht-hint" data-role="hint">Зажмите кнопку мыши для обзора, колесо для зума, клик по кольцу на полу или миникарте для шага.</div>' +
      '</div>' +
      '<div class="mht-minimap-box">' +
        '<div class="mht-minimap-head"><span>План квартиры</span><small data-role="roomTitle"></small></div>' +
        '<canvas class="mht-minimap" width="236" height="176" aria-label="Миникарта планировки"></canvas>' +
      '</div>' +
      '<div class="mht-tooltip" data-role="tooltip"></div>';
    container.appendChild(root);

    var glCanvas = root.querySelector('.mht-gl');
    var overlayCanvas = root.querySelector('.mht-overlay');
    var planCanvas = root.querySelector('.mht-plan');
    var miniCanvas = root.querySelector('.mht-minimap');
    var badgeEl = root.querySelector('[data-role="badge"]');
    var dhTexBtn = root.querySelector('[data-role="dhTextures"]');
    var statusEl = root.querySelector('[data-role="status"]');
    var roomTitleEl = root.querySelector('[data-role="roomTitle"]');
    var roomsBar = root.querySelector('[data-role="rooms"]');
    var hintEl = root.querySelector('[data-role="hint"]');
    var tooltipEl = root.querySelector('[data-role="tooltip"]');

    var octx = overlayCanvas.getContext('2d');
    var pctx = planCanvas.getContext('2d');
    var mctx = miniCanvas.getContext('2d');

    var gl = glCanvas.getContext('webgl', { alpha: false, antialias: true, preserveDrawingBuffer: false });
    var maxTex = gl ? gl.getParameter(gl.MAX_TEXTURE_SIZE) : 0;
    var mobile = matchMedia('(pointer: coarse)').matches ||
      Math.min(screen.width, screen.height) <= 820 || navigator.deviceMemory <= 4;
    var use8k = !mobile && maxTex >= 8192 && location.protocol !== 'file:';
    var portrait;
    function fitView() {
      var narrow = root.clientWidth / Math.max(1, root.clientHeight) < 0.9;
      if (portrait === narrow) return;
      portrait = narrow;
      tour.zoomMin = narrow ? 45 : 40;
      tour.zoomMax = narrow ? 100 : 88;
      tour.walkFov = narrow ? 84 : 70;
      if (tour.mode === 'walk') {
        tour.cam.fovY = tour.walkFov;
        if (tour.flight) tour.flight.to.fovY = tour.walkFov;
      }
    }
    fitView();
    var state = {
      maxTex: maxTex, mobile: mobile, textureLimit: use8k ? MAX_PANOS : 2,
      error: '', dirty: true,
      destroyed: false,
      raf: 0,
      textures: {},
      textureOrder: [],
      styleId: selected.id,
      loading: {},
      userToggledDh: opts.dollhouseTextures != null,
      hoverPin: null,
      hoverMapId: null,
      glLost: false
    };

    var eqProg = null, meshProg = null, quadBuf = null, fallbackTex = null;
    var gpuMeshes = { main: null, walls: null, items: null, ceiling: null, glass: null, doors: null };

    function initWebGL() {
      if (!gl) {
        badgeEl.className = 'mht-badge pending';
        badgeEl.textContent = 'WebGL недоступен';
        return;
      }
      eqProg = createProgram(gl, EQ_VS, EQ_FS);
      meshProg = createProgram(gl, MESH_VS, MESH_FS);

      quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

      fallbackTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, fallbackTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

      gpuMeshes.main = createMeshBuffers(gl, scene.meshes.main);
      gpuMeshes.walls = createMeshBuffers(gl, scene.meshes.walls);
      gpuMeshes.items = createMeshBuffers(gl, scene.meshes.items);
      gpuMeshes.ceiling = createMeshBuffers(gl, scene.meshes.ceiling);
      gpuMeshes.glass = createMeshBuffers(gl, buildAllGlass(scene));
      gpuMeshes.doors = createMeshBuffers(gl, scene.meshes.doors);
    }

    // Одна очередь для всех комнат и стилей, включая полноэкранный режим.
    function textureKey(pointId, styleId) {
      return styleId ? styleId + '/' + pointId : pointId;
    }
    function activeKey(id) { return textureKey(id, state.styleId); }
    function touchTexture(id) {
      var index = state.textureOrder.indexOf(id);
      if (index >= 0) state.textureOrder.splice(index, 1);
      state.textureOrder.push(id);
    }
    function dispose(id) {
      gl.deleteTexture(state.textures[id].tex);
      delete state.textures[id];
      state.textureOrder.splice(state.textureOrder.indexOf(id), 1);
    }
    function uploadTexture(id, img) {
      if (!gl || state.glLost) throw new Error('WebGL');
      if (state.textures[id]) dispose(id);
      if (state.textureOrder.length >= state.textureLimit) {
        dispose(state.textureOrder.find(function (key) { return key !== activeKey(tour.pointId); }));
      }
      var source = img;
      var w = img.naturalWidth || img.width || 4;
      var h = img.naturalHeight || img.height || 2;
      if (w > maxTex || h > maxTex || !isPow2(w) || !isPow2(h)) {
        var scale = Math.min(1, maxTex / Math.max(w, h));
        function nearest(n) {
          var down = Math.pow(2, Math.floor(Math.log2(Math.max(1, n))));
          return down * 2 <= maxTex && n - down >= down / 2 ? down * 2 : down;
        }
        var targetW = nearest(w * scale), targetH = nearest(h * scale);
        var c = document.createElement('canvas');
        c.width = targetW;
        c.height = targetH;
        var c2d = c.getContext('2d');
        if (c2d && c2d.drawImage) c2d.drawImage(img, 0, 0, targetW, targetH);
        source = c;
        w = targetW;
        h = targetH;
      }
      var tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (gl.getError() !== gl.NO_ERROR) {
        gl.deleteTexture(tex);
        throw new Error('Не удалось разместить текстуру');
      }
      state.textures[id] = { tex: tex, width: w, height: h };
      touchTexture(id);
    }

    function loadScriptData(point) {
      return new Promise(function (resolve, reject) {
        globalThis.TOUR_PANO_DATA = globalThis.TOUR_PANO_DATA || {};
        if (globalThis.TOUR_PANO_DATA[point.panoKey]) {
          resolve(globalThis.TOUR_PANO_DATA[point.panoKey]);
          return;
        }
        var script = document.createElement('script');
        script.onload = function () {
          var val = globalThis.TOUR_PANO_DATA && globalThis.TOUR_PANO_DATA[point.panoKey];
          if (globalThis.TOUR_PANO_DATA) delete globalThis.TOUR_PANO_DATA[point.panoKey];
          script.remove();
          if (typeof val === 'string' && val.indexOf('data:image/') === 0) resolve(val);
          else reject(new Error('Неверные данные панорамы ' + point.id));
        };
        script.onerror = function () {
          script.remove();
          reject(new Error('Не удалось загрузить ' + point.panoScript));
        };
        script.src = point.panoScript;
        document.head.appendChild(script);
      });
    }

    // Одно декодирование за раз. При быстрых нажатиях побеждает последняя цель.
    var wanted = null, loading = false;
    async function readPano(point, url) {
      var src = point.panoScript ? await loadScriptData(point) :
        opts.resolveSource ? await opts.resolveSource(url) : url;
      var im = new Image();
      im.src = src;
      await im.decode();
      return im;
    }

    async function pump() {
      if (loading || !wanted || state.destroyed || !gl || state.glLost) return;
      loading = true;
      var request = wanted, id = request.id, point = tour.byId[id];
      var cfg = request.style.panos[id] || {};
      var key = textureKey(id, request.style.id);
      state.loading[key] = true;
      try {
        if (point.pano && !state.textures[key]) {
          var low = cfg.src4k || cfg.src || point.pano;
          var urls = use8k && cfg.src8k ? [cfg.src8k, low] : [low];
          for (var url of urls) {
            try {
              var img = await readPano(point, url);
              if (state.destroyed || wanted !== request) return;
              uploadTexture(key, img);
              break;
            } catch (e) {
              if (url === low || wanted !== request || state.destroyed) throw e;
            }
          }
        }
        if (wanted !== request) return;
        if (state.textures[key]) touchTexture(key);
        wanted = null;
        if (state.styleId !== request.style.id) {
          // yaw хранится в мировых координатах. Шейдер вычитает новый
          // центр панорамы из мирового азимута луча ровно один раз.
          panoMap = request.style.panos;
          tour.points.forEach(function (pt) {
            pt.pano = panoMap[pt.id].src;
            pt.centerAzimuth = panoMap[pt.id].centerAzimuthDeg * Core.DEG;
          });
          state.styleId = request.style.id;
        }
        if (request.walk && (id !== tour.pointId || tour.mode !== 'walk')) tour.goTo(id, performance.now());
      } catch (e) {
        if (wanted === request) {
          wanted = null;
          state.error = 'Ошибка загрузки. Повторите выбор';
        }
      } finally {
        delete state.loading[key];
        loading = false;
        if (!state.destroyed) {
          updateHUD();
          if (wanted) pump();
        }
      }
    }
    function requestPano(id, walk) {
      if (!tour.byId[id]) return;
      if (wanted && wanted.id === id && wanted.style.id === selected.id && wanted.walk === walk) return;
      state.error = '';
      wanted = { id: id, style: selected, walk: walk };
      updateHUD();
      pump();
    }
    function visit(id) { requestPano(id, true); }
    function setStyle(style) {
      if (!style || !tour.points.every(function (pt) {
        var cfg = style.panos[pt.id];
        return cfg && cfg.src && Number.isFinite(cfg.centerAzimuthDeg);
      })) throw Error('Неполный набор панорам');
      selected = style;
      requestPano(wanted ? wanted.id : tour.pointId, wanted ? wanted.walk : false);
    }

    function updateRoomButtons() {
      roomsBar.innerHTML = '';
      tour.points.forEach(function (pt) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'mht-room-btn' + (pt.id === tour.pointId ? ' active' : '');
        b.dataset.pointId = pt.id;
        var dot = document.createElement('span');
        dot.className = 'mht-dot' + (pt.pano ? '' : ' pending');
        b.appendChild(dot);
        b.appendChild(document.createTextNode(opts.roomNames?.[pt.id] || pt.label));
        b.onclick = function () {
          visit(pt.id);
        };
        roomsBar.appendChild(b);
      });
    }

    function updateHUD() {
      redraw();
      root.classList.toggle('is-plan', tour.mode === 'plan');
      root.querySelectorAll('[data-tour-mode]').forEach(function (b) {
        b.classList.toggle('active', b.dataset.tourMode === tour.mode);
      });
      var cur = tour.byId[tour.pointId];
      var room = cur && roomsById[cur.room_id];
      var loadedCount = Object.keys(state.textures).length;
      var anyConfigured = tour.points.some(function (p) { return !!p.pano; });
      roomTitleEl.textContent = room ? room.name : (cur ? cur.name : '');

      // В режиме Кукольного домика показываем чистый архитектурный 3D-макет без проекционных артефактов
      if (tour.mode === 'dollhouse') {
        dhTexBtn.style.display = 'none';
        badgeEl.className = 'mht-badge';
        badgeEl.textContent = 'Кукольный домик 3D';
        hintEl.textContent = 'Тяните для вращения 3D-квартиры, колесо для зума, клик по пину комнаты для входа.';
      } else {
        dhTexBtn.style.display = 'none';
        if (tour.mode === 'plan') {
          badgeEl.className = 'mht-badge';
          badgeEl.textContent = '2D-план';
          hintEl.textContent = 'Кликните по любой точке камеры на плане, чтобы войти в помещение.';
        } else if (cur && cur.pano) {
          var loaded = state.textures[activeKey(cur.id)];
          badgeEl.className = 'mht-badge';
          badgeEl.textContent = state.error || (wanted || !loaded ? 'Загрузка…' : loaded.width === 8192 && loaded.height === 4096 ? '8K панорама' : '360° панорама');
          hintEl.textContent = 'Зажмите кнопку мыши для обзора, колесо для зума, клик по кольцу на полу или миникарте для шага.';
        } else {
          badgeEl.className = 'mht-badge pending';
          badgeEl.textContent = 'Архитектурный 3D-макет';
          hintEl.textContent = 'Выберите точку на плане.';
        }
      }
      var yawDeg = Math.round(Core.yawToAzimuth(tour.cam.yaw) / Core.DEG);
      if (yawDeg < 0) yawDeg += 360;
      var pitchDeg = Math.round(tour.cam.pitch / Core.DEG);
      statusEl.textContent = (cur ? cur.label : '') + ' · Азимут ' + yawDeg + '° · Наклон ' + pitchDeg + '° · Угол ' + Math.round(tour.cam.fovY) + '°';
      roomsBar.querySelectorAll('.mht-room-btn').forEach(function (b) {
        var active = b.dataset.pointId === tour.pointId;
        if (active && !b.classList.contains('active')) {
          var start = b.offsetLeft, end = start + b.offsetWidth;
          if (start < roomsBar.scrollLeft || end > roomsBar.scrollLeft + roomsBar.clientWidth)
            roomsBar.scrollLeft = start - (roomsBar.clientWidth - b.offsetWidth) / 2;
        }
        b.classList.toggle('active', active);
      });
    }

    function drawMeshAttrib(prog, buf, loc) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.pos);
      gl.enableVertexAttribArray(loc.pos);
      gl.vertexAttribPointer(loc.pos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.nrm);
      gl.enableVertexAttribArray(loc.nrm);
      gl.vertexAttribPointer(loc.nrm, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.col);
      gl.enableVertexAttribArray(loc.col);
      gl.vertexAttribPointer(loc.col, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf.room);
      gl.enableVertexAttribArray(loc.room);
      gl.vertexAttribPointer(loc.room, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, buf.count);
    }

    function renderGL(w, h, rp) {
      if (!gl || state.glLost) return;
      gl.viewport(0, 0, w, h);
      gl.clearColor(0.08, 0.11, 0.13, 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      var texA = rp.srcA ? state.textures[activeKey(rp.srcA)] : null;
      var texB = rp.srcB ? state.textures[activeKey(rp.srcB)] : null;
      var pA = rp.srcA ? tour.byId[rp.srcA] : null;
      var pB = rp.srcB ? tour.byId[rp.srcB] : null;

      if (!rp.drawMesh && texA) {
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.disable(gl.BLEND);
        gl.useProgram(eqProg);
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        var ap = gl.getAttribLocation(eqProg, 'a_pos');
        gl.enableVertexAttribArray(ap);
        gl.vertexAttribPointer(ap, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texA.tex);
        gl.uniform1i(gl.getUniformLocation(eqProg, 'u_pano'), 0);
        gl.uniform2f(gl.getUniformLocation(eqProg, 'u_size'), w, h);
        gl.uniform1f(gl.getUniformLocation(eqProg, 'u_aspect'), w / h);
        gl.uniform1f(gl.getUniformLocation(eqProg, 'u_tanHalfFov'), Math.tan(tour.cam.fovY * Core.DEG / 2));
        gl.uniform1f(gl.getUniformLocation(eqProg, 'u_centerAz'), pA.centerAzimuth || 0);
        var b = Core.cameraBasis(tour.cam.yaw, tour.cam.pitch);
        gl.uniform3fv(gl.getUniformLocation(eqProg, 'u_fwd'), b.fwd);
        gl.uniform3fv(gl.getUniformLocation(eqProg, 'u_right'), b.right);
        gl.uniform3fv(gl.getUniformLocation(eqProg, 'u_up'), b.up);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return;
      }

      // 3D-макет (перелет step/rise/dive, кукольный домик или комната без панорамы)
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.cullFace(gl.BACK);
      gl.frontFace(gl.CCW);
      gl.disable(gl.BLEND);

      gl.useProgram(meshProg);
      var vp = Core.viewProjection(tour.cam, w / h);
      gl.uniformMatrix4fv(gl.getUniformLocation(meshProg, 'u_vp'), false, vp);
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_ceilH'), scene.height || 2.6);

      var hasA = !!(texA && pA);
      var hasB = !!(texB && pB);
      var panoW = rp.panoWeight;
      if (!hasA && !hasB) panoW = 0;

      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_hasA'), hasA ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_hasB'), hasB ? 1.0 : 0.0);
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_mix'), rp.mix || 0);
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_panoWeight'), panoW);
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_alpha'), 1.0);

      var hoverRoomIdx = -1;
      if (state.hoverPin && tour.byId[state.hoverPin]) {
        var r = roomsById[tour.byId[state.hoverPin].room_id];
        if (r) hoverRoomIdx = r.index;
      }
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_hoverRoom'), hoverRoomIdx);

      gl.uniform3fv(gl.getUniformLocation(meshProg, 'u_posA'), pA ? pA.pos : [0, 0, 1.5]);
      gl.uniform3fv(gl.getUniformLocation(meshProg, 'u_posB'), pB ? pB.pos : [0, 0, 1.5]);
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_azA'), pA ? pA.centerAzimuth : 0);
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_azB'), pB ? pB.centerAzimuth : 0);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, hasA ? texA.tex : fallbackTex);
      gl.uniform1i(gl.getUniformLocation(meshProg, 'u_panoA'), 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, hasB ? texB.tex : fallbackTex);
      gl.uniform1i(gl.getUniformLocation(meshProg, 'u_panoB'), 1);

      // Привязка до 4 ближайших панорам для Кукольного домика 3D (слоты TEXTURE2..TEXTURE5)
      var dhPoints = rp.dhPoints || [];
      var activeDhCount = 0;
      for (var si = 0; si < 4; si++) {
        var sp = dhPoints[si] || null;
        var stex = sp ? state.textures[activeKey(sp.id)] : null;
        var sOn = !!(sp && stex && rp.dhWeight > 0.001);
        if (sOn) activeDhCount++;
        var allowInfo = sOn ? computeRoomAllowVectors(sp, scene, dhPoints, roomsById) : { roomIdx: -99, lo: [0, 0, 0, 0], hi: [0, 0, 0, 0] };

        gl.activeTexture(gl.TEXTURE2 + si);
        gl.bindTexture(gl.TEXTURE_2D, sOn ? stex.tex : fallbackTex);
        gl.uniform1i(gl.getUniformLocation(meshProg, 'u_pano' + si), 2 + si);
        gl.uniform1f(gl.getUniformLocation(meshProg, 'u_slotOn' + si), sOn ? 1.0 : 0.0);
        gl.uniform3fv(gl.getUniformLocation(meshProg, 'u_pos' + si), sp ? sp.pos : [0, 0, 1.5]);
        gl.uniform1f(gl.getUniformLocation(meshProg, 'u_az' + si), sp ? sp.centerAzimuth : 0);
        gl.uniform1f(gl.getUniformLocation(meshProg, 'u_room' + si), allowInfo.roomIdx);
        gl.uniform4fv(gl.getUniformLocation(meshProg, 'u_allowLo' + si), allowInfo.lo);
        gl.uniform4fv(gl.getUniformLocation(meshProg, 'u_allowHi' + si), allowInfo.hi);
      }
      gl.uniform1f(gl.getUniformLocation(meshProg, 'u_dhWeight'), activeDhCount > 0 ? rp.dhWeight : 0.0);

      var loc = {
        pos: gl.getAttribLocation(meshProg, 'a_pos'),
        nrm: gl.getAttribLocation(meshProg, 'a_nrm'),
        col: gl.getAttribLocation(meshProg, 'a_col'),
        room: gl.getAttribLocation(meshProg, 'a_room')
      };

      if (gpuMeshes.main) drawMeshAttrib(meshProg, gpuMeshes.main, loc);
      if (gpuMeshes.walls) drawMeshAttrib(meshProg, gpuMeshes.walls, loc);
      if (gpuMeshes.items) drawMeshAttrib(meshProg, gpuMeshes.items, loc);
      if (!rp.stepTranslucentDoors && gpuMeshes.doors) drawMeshAttrib(meshProg, gpuMeshes.doors, loc);
      if (rp.drawCeiling && gpuMeshes.ceiling) drawMeshAttrib(meshProg, gpuMeshes.ceiling, loc);

      // Полупрозрачный проход: двери во время перелета step + стекла окон и душевой перегородки
      var drawTransDoors = rp.stepTranslucentDoors && gpuMeshes.doors && rp.doorAlpha > 0.005;
      var drawGlass = gpuMeshes.glass && panoW < 0.75;
      if (drawTransDoors || drawGlass) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.uniform1f(gl.getUniformLocation(meshProg, 'u_panoWeight'), 0.0);
        gl.uniform1f(gl.getUniformLocation(meshProg, 'u_dhWeight'), 0.0);

        if (drawTransDoors) {
          gl.enable(gl.CULL_FACE);
          gl.uniform1f(gl.getUniformLocation(meshProg, 'u_alpha'), rp.doorAlpha);
          drawMeshAttrib(meshProg, gpuMeshes.doors, loc);
        }
        if (drawGlass) {
          gl.disable(gl.CULL_FACE);
          gl.uniform1f(gl.getUniformLocation(meshProg, 'u_alpha'), 0.28 * (1 - panoW));
          drawMeshAttrib(meshProg, gpuMeshes.glass, loc);
        }
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
    }

    function renderOverlay(w, h, rp) {
      octx.clearRect(0, 0, w, h);
      var showTooltip = false;

      if (rp.markers) {
        getVisibleFloorPoints().forEach(function (pt) {
          var center = Core.projectPoint([pt.pos[0], pt.pos[1], 0.015], tour.cam, w, h);
          if (!center) return;
          var hov = tour.hover === pt.id;
          var ready = !!pt.pano;
          var radius = hov ? 0.30 : 0.25;
          var ringPts = [];
          for (var i = 0; i < 28; i++) {
            var a = (i / 28) * Core.TAU;
            var pr = Core.projectPoint([pt.pos[0] + Math.cos(a) * radius, pt.pos[1] + Math.sin(a) * radius, 0.015], tour.cam, w, h);
            if (pr) ringPts.push(pr);
          }
          if (ringPts.length >= 16) {
            octx.save();
            octx.beginPath();
            ringPts.forEach(function (q, idx) {
              if (idx === 0) octx.moveTo(q[0], q[1]);
              else octx.lineTo(q[0], q[1]);
            });
            octx.closePath();
            octx.fillStyle = hov
              ? 'rgba(45, 212, 191, 0.38)'
              : (ready ? 'rgba(255, 255, 255, 0.20)' : 'rgba(240, 184, 87, 0.20)');
            octx.fill();
            octx.lineWidth = hov ? 3 : 2;
            octx.strokeStyle = hov
              ? '#5eead4'
              : (ready ? 'rgba(255, 255, 255, 0.92)' : 'rgba(246, 200, 110, 0.92)');
            if (!ready) octx.setLineDash([5, 4]);
            octx.stroke();
            octx.restore();
          }
          octx.beginPath();
          octx.arc(center[0], center[1], hov ? 4.5 : 3.2, 0, Core.TAU);
          octx.fillStyle = hov ? '#ffffff' : (ready ? '#a7f3d0' : '#fcd34d');
          octx.fill();

          if (hov) {
            tooltipEl.textContent = pt.label + (ready ? ' · 360°' : ' · 3D-макет');
            tooltipEl.style.left = center[0] + 'px';
            tooltipEl.style.top = center[1] + 'px';
            tooltipEl.style.display = 'block';
            showTooltip = true;
          }
        });
      }

      if (rp.pins) {
        tour.points.forEach(function (pt) {
          var p3 = [pt.pos[0], pt.pos[1], 1.35];
          var pr = Core.projectPoint(p3, tour.cam, w, h);
          if (!pr) return;
          var hov = state.hoverPin === pt.id;
          var active = tour.pointId === pt.id;
          var ready = !!pt.pano;

          octx.save();
          var basePr = Core.projectPoint([pt.pos[0], pt.pos[1], 0.02], tour.cam, w, h);
          if (basePr) {
            octx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
            octx.lineWidth = 1.5;
            octx.beginPath();
            octx.moveTo(basePr[0], basePr[1]);
            octx.lineTo(pr[0], pr[1]);
            octx.stroke();
          }

          octx.font = '600 12px "Segoe UI", Arial, sans-serif';
          var text = pt.label;
          var tw = octx.measureText(text).width;
          var pw = tw + 26;
          var ph = 26;
          var rx = pr[0] - pw / 2;
          var ry = pr[1] - ph / 2;

          octx.fillStyle = hov ? '#1f6e52' : (active ? 'rgba(30, 88, 67, 0.92)' : 'rgba(18, 29, 32, 0.88)');
          octx.strokeStyle = hov ? '#7cd4aa' : (ready ? 'rgba(124, 212, 170, 0.55)' : 'rgba(240, 184, 87, 0.65)');
          octx.lineWidth = hov ? 2 : 1.2;
          octx.beginPath();
          if (octx.roundRect) octx.roundRect(rx, ry, pw, ph, 13);
          else octx.rect(rx, ry, pw, ph);
          octx.fill();
          octx.stroke();

          octx.beginPath();
          octx.arc(rx + 12, pr[1], 4, 0, Core.TAU);
          octx.fillStyle = ready ? '#5eead4' : '#f0b857';
          octx.fill();

          octx.fillStyle = '#f5faf8';
          octx.textAlign = 'left';
          octx.textBaseline = 'middle';
          octx.fillText(text, rx + 21, pr[1] + 0.5);
          octx.restore();

          pt._pinRect = { x: rx, y: ry, w: pw, h: ph };
        });
      } else {
        tour.points.forEach(function (pt) { pt._pinRect = null; });
      }

      if (!showTooltip) tooltipEl.style.display = 'none';
    }

    function syncSize(canvas, cssW, cssH, dpr) {
      var targetW = Math.max(1, Math.round(cssW * dpr));
      var targetH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      return [targetW, targetH];
    }

    function renderFrameOnce(now) {
      fitView();
      var wasFlight = !!tour.flight;
      tour.update(now);
      if (wasFlight && !tour.flight) updateHUD();

      var cw = root.clientWidth || 800;
      var ch = root.clientHeight || 500;
      var dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, 2);
      var readyKeys = Object.keys(state.textures).length ? state.textures : null;
      var rp = tour.renderParams(readyKeys, state.hoverPin);

      if (tour.mode === 'plan') {
        syncSize(planCanvas, cw, ch, dpr);
        pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawFloorPlan(pctx, cw, ch, scene, tour, {
          pad: 42,
          aspect: cw / ch,
          hoverId: state.hoverMapId,
          showLabels: true,
          showAreas: true
        });
      } else {
        var glSize = syncSize(glCanvas, cw, ch, dpr);
        syncSize(overlayCanvas, cw, ch, dpr);
        octx.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderGL(glSize[0], glSize[1], rp);
        renderOverlay(cw, ch, rp);
      }

      var mw = miniCanvas.clientWidth || 236;
      var mh = miniCanvas.clientHeight || 176;
      syncSize(miniCanvas, mw, mh, dpr);
      mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawFloorPlan(mctx, mw, mh, scene, tour, {
        pad: 12,
        aspect: cw / ch,
        hoverId: state.hoverMapId,
        showLabels: false,
        showAreas: false
      });

      if (tour.flight) updateHUD();
    }

    // Обновление по движению, изменению размера и переходам. Статика не требует кадров.
    var visible = true;
    function frame(now) {
      if (state.destroyed) return;
      state.raf = 0;
      if (!visible || document.hidden) return;
      if (state.dirty || tour.flight) {
        state.dirty = false;
        renderFrameOnce(now);
      }
      if (tour.flight || state.dirty) redraw();
    }
    function redraw() {
      state.dirty = true;
      if (!state.destroyed && visible && !state.raf) state.raf = requestAnimationFrame(frame);
    }
    var resize = new ResizeObserver(redraw);
    resize.observe(root);
    var visibility = new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      if (visible) redraw();
    });
    visibility.observe(root);
    document.addEventListener('visibilitychange', redraw);
    root.addEventListener('pointermove', redraw, true);
    root.addEventListener('pointerleave', redraw, true);
    var fingers = new Map(), pinchDistance = 0;
    function span() {
      var pts = Array.from(fingers.values());
      return Math.max(1, Math.hypot(pts[0].lastX - pts[1].lastX, pts[0].lastY - pts[1].lastY));
    }
    function pickPin(x, y) {
      for (var i = 0; i < tour.points.length; i++) {
        var r = tour.points[i]._pinRect;
        if (r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return tour.points[i];
      }
      return null;
    }
    function pickFloorMarker(x, y) {
      var cw = root.clientWidth || 800, ch = root.clientHeight || 500;
      var ray = Core.rayFromScreen(x, y, cw, ch, tour.cam);
      var others = getVisibleFloorPoints();
      return Core.hitMarker(ray, others, 0.42, 0);
    }

    overlayCanvas.addEventListener('pointerdown', function (e) {
      if (e.button !== 0) return;
      var rect = overlayCanvas.getBoundingClientRect();
      var x = e.clientX - rect.left, y = e.clientY - rect.top;
      fingers.set(e.pointerId, { startX:x, startY:y, lastX:x, lastY:y, moved:false });
      if (fingers.size >= 2) {
        fingers.forEach(function (p) { p.moved = true; });
        pinchDistance = span();
      }
      if (e.isTrusted) overlayCanvas.setPointerCapture(e.pointerId);
      overlayCanvas.classList.add('dragging');
    });

    overlayCanvas.addEventListener('pointermove', function (e) {
      var rect = overlayCanvas.getBoundingClientRect();
      var x = e.clientX - rect.left, y = e.clientY - rect.top;
      var pointer = fingers.get(e.pointerId);
      if (pointer) {
        var dx = x - pointer.lastX, dy = y - pointer.lastY;
        if (Math.hypot(x - pointer.startX, y - pointer.startY) > 4) pointer.moved = true;
        pointer.lastX = x;
        pointer.lastY = y;
        if (fingers.size === 2) {
          var dist = span();
          var ratio = pinchDistance / dist;
          var target = 2 * Math.atan(Math.tan(tour.walkFov * Core.DEG / 2) * ratio) / Core.DEG;
          tour.zoom(tour.mode === 'walk' ? (target - tour.walkFov) / 0.04 : (ratio - 1) / 0.0012);
          pinchDistance = dist;
        } else if (fingers.size === 1) tour.drag(dx, dy);
        updateHUD();
        return;
      }
      var rp = tour.renderParams();
      if (rp.pins) {
        var pin = pickPin(x, y);
        state.hoverPin = pin ? pin.id : null;
        overlayCanvas.classList.toggle('pointer', !!pin);
      } else if (rp.markers) {
        var hit = pickFloorMarker(x, y);
        tour.hover = hit ? hit.id : null;
        overlayCanvas.classList.toggle('pointer', !!hit);
      } else {
        state.hoverPin = null;
        tour.hover = null;
        overlayCanvas.classList.remove('pointer');
      }
    });

    function finishPointer(e) {
      var pointer = fingers.get(e.pointerId);
      if (!pointer) return;
      fingers.delete(e.pointerId);
      if (fingers.size >= 2) pinchDistance = span();
      var wasMoved = pointer.moved;
      var x = pointer.lastX, y = pointer.lastY;
      if (!fingers.size) overlayCanvas.classList.remove('dragging');
      try { overlayCanvas.releasePointerCapture(e.pointerId); } catch (_) {}
      if (e.type === 'pointerup' && !wasMoved && !tour.flight) {
        var rp = tour.renderParams();
        if (rp.pins) {
          var pin = pickPin(x, y);
          if (pin) {
            visit(pin.id);
          }
        } else if (rp.markers) {
          var hit = pickFloorMarker(x, y);
          if (hit) {
            visit(hit.id);
          }
        }
      }
    }
    overlayCanvas.addEventListener('pointerup', finishPointer);
    overlayCanvas.addEventListener('pointercancel', finishPointer);
    overlayCanvas.addEventListener('lostpointercapture', finishPointer);
    overlayCanvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      tour.zoom(e.deltaY);
      updateHUD();
    }, { passive: false });

    function bindMapCanvas(canvas, padVal, hitPx) {
      canvas.addEventListener('pointermove', function (e) {
        var rect = canvas.getBoundingClientRect();
        var mt = Core.makeMapTransform(scene.bounds, rect.width, rect.height, padVal);
        var wp = mt.toWorld([e.clientX - rect.left, e.clientY - rect.top]);
        var hit = Core.nearestPoint(tour.points, wp, hitPx / mt.scale);
        state.hoverMapId = hit ? hit.id : null;
        canvas.style.cursor = hit ? 'pointer' : 'default';
      });
      canvas.addEventListener('pointerleave', function () {
        state.hoverMapId = null;
        canvas.style.cursor = 'default';
      });
      canvas.addEventListener('click', function (e) {
        var rect = canvas.getBoundingClientRect();
        var mt = Core.makeMapTransform(scene.bounds, rect.width, rect.height, padVal);
        var wp = mt.toWorld([e.clientX - rect.left, e.clientY - rect.top]);
        var hit = Core.nearestPoint(tour.points, wp, hitPx / mt.scale);
        if (hit) {
          visit(hit.id);
        }
      });
    }
    bindMapCanvas(miniCanvas, 12, 16);
    bindMapCanvas(planCanvas, 42, 24);

    root.querySelectorAll('[data-tour-mode]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        wanted = null;
        tour.setMode(btn.dataset.tourMode, performance.now());
        if (tour.mode === 'walk' && (selected.id !== state.styleId || !state.textures[activeKey(tour.pointId)])) visit(tour.pointId);
        updateHUD();
      });
    });

    dhTexBtn.addEventListener('click', function () {
      state.userToggledDh = true;
      tour.toggleDollhouseTextures();
      updateHUD();
    });

    root.querySelector('[data-role="reset"]').addEventListener('click', function () {
      if (tour.mode === 'walk') {
        var cur = tour.byId[tour.pointId];
        tour.setView(cur.yaw, 0);
        tour.walkFov = tour.cam.fovY = portrait ? 84 : 70;
      } else if (tour.mode === 'dollhouse') {
        tour.orbit.az = -Core.PI / 2 - 0.35;
        tour.orbit.elev = 45 * Core.DEG;
        tour.cam = Core.orbitPose(tour.orbit);
      }
      updateHUD();
    });

    glCanvas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      state.glLost = true;
      badgeEl.className = 'mht-badge pending';
      badgeEl.textContent = 'WebGL контекст потерян';
    });

    initWebGL();
    updateRoomButtons();
    updateHUD();
    visit(tour.pointId);

    return {
      tour: tour,
      scene: scene,
      state: state,
      setMode: function (m, now) { tour.setMode(m, now != null ? now : performance.now()); updateHUD(); },
      goTo: visit,
      setDollhouseTextures: function (on) { state.userToggledDh = true; tour.setDollhouseTextures(on); updateHUD(); },
      toggleDollhouseTextures: function () { state.userToggledDh = true; var v = tour.toggleDollhouseTextures(); updateHUD(); return v; },
      getDollhouseTextures: function () { return tour.dollhouseTextures; },
      setStyle: setStyle,
      uploadPanoImage: function (id, img) { uploadTexture(activeKey(id), img); updateHUD(); },
      renderNow: function (now) { renderFrameOnce(now != null ? now : 0); },
      destroy: function () {
        state.destroyed = true;
        resize.disconnect();
        visibility.disconnect();
        document.removeEventListener('visibilitychange', redraw);
        Object.keys(state.textures).forEach(dispose);
        if (fallbackTex) gl.deleteTexture(fallbackTex);
        root.remove();
        if (state.raf) cancelAnimationFrame(state.raf);
      }
    };
  }

  return {
    MAX_PANOS: MAX_PANOS,
    SHADERS: { eqVS: EQ_VS, eqFS: EQ_FS, meshVS: MESH_VS, meshFS: MESH_FS },
    mount: mount,
    makeTourPoints: makeTourPoints,
    buildWindowGlass: buildWindowGlass,
    buildAllGlass: buildAllGlass,
    computeRoomAllowVectors: computeRoomAllowVectors,
    evaluateDollhouseShading: evaluateDollhouseShading,
    drawFloorPlan: drawFloorPlan,
    formatPointLabel: formatPointLabel,
    isPow2: isPow2
  };
});
