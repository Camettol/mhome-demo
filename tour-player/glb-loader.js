/* Минимальный читатель бинарного glTF (.glb, glTF 2.0) без внешних библиотек.
   Читает только геометрию треугольников и базовый цвет материала.
   Преобразование осей: glTF (метры, Y вверх) -> мир тура (миллиметры, Z вверх): (x, y, z) -> (x, -z, y) * 1000. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GlbLoader = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var COMP = { 5120: [1, Int8Array], 5121: [1, Uint8Array], 5122: [2, Int16Array], 5123: [2, Uint16Array], 5125: [4, Uint32Array], 5126: [4, Float32Array] };
  var NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

  function matMul(a, b) {
    var o = new Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
    return o;
  }
  function nodeMatrix(n) {
    if (n.matrix) return n.matrix.slice();
    var t = n.translation || [0, 0, 0], q = n.rotation || [0, 0, 0, 1], s = n.scale || [1, 1, 1];
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var r = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
      2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
      2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1];
    r[0] *= s[0]; r[1] *= s[0]; r[2] *= s[0]; r[4] *= s[1]; r[5] *= s[1]; r[6] *= s[1]; r[8] *= s[2]; r[9] *= s[2]; r[10] *= s[2];
    r[12] = t[0]; r[13] = t[1]; r[14] = t[2];
    return r;
  }
  function apply(m, p) {
    return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];
  }

  function readAccessor(json, bin, index) {
    var acc = json.accessors[index], bv = json.bufferViews[acc.bufferView];
    var info = COMP[acc.componentType]; if (!info) throw new Error('GLB: неподдерживаемый тип компонента ' + acc.componentType);
    var n = NCOMP[acc.type], size = info[0], stride = bv.byteStride || size * n;
    var base = (bv.byteOffset || 0) + (acc.byteOffset || 0), out = new Array(acc.count * n);
    var dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    for (var i = 0; i < acc.count; i++) for (var k = 0; k < n; k++) {
      var off = base + i * stride + k * size, v;
      switch (acc.componentType) {
        case 5126: v = dv.getFloat32(off, true); break;
        case 5125: v = dv.getUint32(off, true); break;
        case 5123: v = dv.getUint16(off, true); break;
        case 5122: v = dv.getInt16(off, true); break;
        case 5121: v = dv.getUint8(off); break;
        default: v = dv.getInt8(off);
      }
      out[i * n + k] = v;
    }
    return out;
  }

  function parseGlb(buffer) {
    var u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('GLB: неверная сигнатура файла');
    if (dv.getUint32(4, true) !== 2) throw new Error('GLB: поддерживается только версия 2');
    var total = dv.getUint32(8, true), off = 12, json = null, bin = null;
    while (off + 8 <= total) {
      var len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), start = off + 8;
      if (type === 0x4E4F534A) {
        var s = ''; for (var i = start; i < start + len; i++) s += String.fromCharCode(u8[i]);
        json = JSON.parse(decodeURIComponent(escape(s)));
      } else if (type === 0x004E4942) bin = u8.subarray(start, start + len);
      off = start + len + ((4 - (len % 4)) % 4);
    }
    if (!json) throw new Error('GLB: нет JSON-блока');
    if (!bin) bin = new Uint8Array(0);
    var tris = [];
    function walk(ni, parent) {
      var node = json.nodes[ni], m = matMul(parent, nodeMatrix(node));
      if (node.mesh != null) {
        json.meshes[node.mesh].primitives.forEach(function (prim) {
          if (prim.mode != null && prim.mode !== 4) return;
          var pos = readAccessor(json, bin, prim.attributes.POSITION);
          var idx = prim.indices != null ? readAccessor(json, bin, prim.indices) : null;
          var cnt = idx ? idx.length : pos.length / 3;
          var color = null;
          var alpha = 1;
          if (prim.material != null && json.materials && json.materials[prim.material]) {
            var mat = json.materials[prim.material];
            var pbr = mat.pbrMetallicRoughness;
            if (pbr && pbr.baseColorFactor) {
              color = pbr.baseColorFactor.slice(0, 3);
              if (pbr.baseColorFactor.length >= 4) alpha = pbr.baseColorFactor[3];
            }
          }
          var nodeName = String(node.name || '');
          for (var t = 0; t + 2 < cnt; t += 3) {
            var v = [];
            for (var k = 0; k < 3; k++) {
              var vi = idx ? idx[t + k] : t + k;
              var w = apply(m, [pos[vi * 3], pos[vi * 3 + 1], pos[vi * 3 + 2]]);
              v.push(w[0] * 1000, -w[2] * 1000, w[1] * 1000);
            }
            tris.push({ v: v, color: color, alpha: alpha, nodeName: nodeName });
          }
        });
      }
      (node.children || []).forEach(function (c) { walk(c, m); });
    }
    var ident = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    var scene = json.scenes && json.scenes[json.scene || 0];
    var roots = scene ? scene.nodes : json.nodes.map(function (_, i) { return i; });
    roots.forEach(function (r) { walk(r, ident); });
    return { json: json, triangles: tris };
  }

  /* Сборка простого .glb из треугольников (для тестов и экспорта каркаса). Вершины: метры, Y вверх. */
  function buildGlb(positions, indices, baseColor) {
    var pos = new Float32Array(positions), idx = new Uint16Array(indices);
    var posBytes = pos.byteLength, idxBytes = idx.byteLength, idxPad = (4 - (idxBytes % 4)) % 4;
    var bin = new Uint8Array(posBytes + idxBytes + idxPad);
    bin.set(new Uint8Array(pos.buffer), 0); bin.set(new Uint8Array(idx.buffer), posBytes);
    var mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
    for (var i = 0; i < pos.length; i += 3) for (var k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], pos[i + k]); mx[k] = Math.max(mx[k], pos[i + k]); }
    var json = {
      asset: { version: '2.0', generator: 'mHome tour' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
      materials: [{ pbrMetallicRoughness: { baseColorFactor: (baseColor || [0.8, 0.8, 0.8]).concat([1]) } }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
      buffers: [{ byteLength: bin.length }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: posBytes }, { buffer: 0, byteOffset: posBytes, byteLength: idxBytes }],
      accessors: [{ bufferView: 0, componentType: 5126, count: pos.length / 3, type: 'VEC3', min: mn, max: mx },
        { bufferView: 1, componentType: 5123, count: idx.length, type: 'SCALAR' }]
    };
    var js = unescape(encodeURIComponent(JSON.stringify(json)));
    while (js.length % 4) js += ' ';
    var jb = new Uint8Array(js.length); for (var j = 0; j < js.length; j++) jb[j] = js.charCodeAt(j);
    var total = 12 + 8 + jb.length + 8 + bin.length, out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546C67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, jb.length, true); dv.setUint32(16, 0x4E4F534A, true); out.set(jb, 20);
    var o = 20 + jb.length; dv.setUint32(o, bin.length, true); dv.setUint32(o + 4, 0x004E4942, true); out.set(bin, o + 8);
    return out;
  }

  return { parseGlb: parseGlb, buildGlb: buildGlb };
});
