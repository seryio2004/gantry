import * as THREE from 'three';

// Smooth only the display mesh. Source positions, topology and export stay intact.
export function createSmoothPreview(source, creaseDegrees = 45) {
  const flat = source.index ? source.toNonIndexed() : source;
  const p = flat.getAttribute('position');
  flat.computeBoundingBox();
  const extent = Math.max(flat.boundingBox.getSize(new THREE.Vector3()).length(), 1e-9);
  const tolerance = extent * 1e-7, origin = flat.boundingBox.min;
  const buckets = new Map(), keys = new Array(p.count), faces = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  const cornerAngle = (v, u, w) => {
    ab.subVectors(u, v); ac.subVectors(w, v);
    const length = Math.sqrt(ab.lengthSq() * ac.lengthSq());
    return length > 0 ? Math.acos(THREE.MathUtils.clamp(ab.dot(ac) / length, -1, 1)) : 0;
  };
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    const normal = new THREE.Vector3().subVectors(b, a).cross(ac.subVectors(c, a)).normalize();
    const face = { normal, angles: [cornerAngle(a, b, c), cornerAngle(b, c, a), cornerAngle(c, a, b)] };
    faces.push(face);
    for (let j = 0; j < 3; j++) {
      const vertex = [a, b, c][j];
      const key = [vertex.x - origin.x, vertex.y - origin.y, vertex.z - origin.z].map(v => Math.round(v / tolerance)).join(',');
      keys[i + j] = key;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push({ normal, weight: face.angles[j] });
    }
  }
  const positions = [], normals = [], indices = [], vertices = new Map();
  const threshold = Math.cos(THREE.MathUtils.degToRad(creaseDegrees));
  const sum = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const face = faces[Math.floor(i / 3)];
    sum.set(0, 0, 0);
    for (const neighbor of buckets.get(keys[i])) {
      if (face.normal.dot(neighbor.normal) >= threshold - 1e-8) sum.addScaledVector(neighbor.normal, neighbor.weight);
    }
    if (sum.lengthSq() < 1e-20) sum.copy(face.normal);
    sum.normalize();
    // Exact position keys avoid collapsing thin walls or moving vertices.
    const xyz = [p.getX(i), p.getY(i), p.getZ(i)];
    const key = xyz.join(',') + ':' + sum.toArray().map(v => v.toFixed(6)).join(',');
    let index = vertices.get(key);
    if (index === undefined) {
      index = positions.length / 3;
      vertices.set(key, index);
      positions.push(...xyz); normals.push(sum.x, sum.y, sum.z);
    }
    indices.push(index);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  geometry.computeBoundingBox(); geometry.computeBoundingSphere();
  if (flat !== source) flat.dispose();
  return geometry;
}
