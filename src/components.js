import * as THREE from 'three';

// STL has no object hierarchy. Reconstruct shells from triangles sharing edges,
// using position coordinates rather than normal/UV seams as vertex identities.
// Exact coordinates keep separate thin walls and small assembly gaps intact.
export function splitConnectedComponents(source) {
  const flat = source.index ? source.toNonIndexed() : source;
  try {
    const positions = flat.getAttribute('position');
    const count = positions.count / 3;
    const parents = new Uint32Array(count);
    const ranks = new Uint8Array(count);
    for (let i = 0; i < count; i++) parents[i] = i;
    function root(i) {
      while (parents[i] !== i) {
        parents[i] = parents[parents[i]];
        i = parents[i];
      }
      return i;
    }
    function join(a, b) {
      a = root(a); b = root(b);
      if (a === b) return;
      if (ranks[a] < ranks[b]) [a, b] = [b, a];
      parents[b] = a;
      if (ranks[a] === ranks[b]) ranks[a]++;
    }
    const vertices = new Map(), edges = new Map();
    const triangle = [];
    for (let face = 0; face < count; face++) {
      for (let corner = 0; corner < 3; corner++) {
        const i = face * 3 + corner;
        const key = `${positions.getX(i)},${positions.getY(i)},${positions.getZ(i)}`;
        if (!vertices.has(key)) vertices.set(key, vertices.size);
        triangle[corner] = vertices.get(key);
      }
      for (let corner = 0; corner < 3; corner++) {
        const a = triangle[corner], b = triangle[(corner + 1) % 3];
        if (a === b) continue;
        const key = a < b ? `${a},${b}` : `${b},${a}`;
        const previous = edges.get(key);
        if (previous === undefined) edges.set(key, face);
        else join(face, previous);
      }
    }
    const groups = new Map();
    for (let face = 0; face < count; face++) {
      const id = root(face);
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(face);
    }
    return Array.from(groups.values(), faces => {
      const geometry = new THREE.BufferGeometry();
      for (const [name, attribute] of Object.entries(flat.attributes)) {
        const data = new attribute.array.constructor(faces.length * 3 * attribute.itemSize);
        faces.forEach((face, index) => {
          const start = face * 3 * attribute.itemSize;
          data.set(attribute.array.subarray(start, start + 3 * attribute.itemSize), index * 3 * attribute.itemSize);
        });
        geometry.setAttribute(name, new THREE.BufferAttribute(data, attribute.itemSize, attribute.normalized));
      }
      geometry.computeBoundingBox();
      return geometry;
    });
  } finally {
    if (flat !== source) flat.dispose();
  }
}
