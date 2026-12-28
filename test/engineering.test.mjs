import test from 'node:test';
import assert from 'node:assert/strict';
import { fatigue } from '../engineering.mjs';

test('fatigue accumulates sequential damage and refuses extrapolation', () => {
  const spec = {ratio:0, source:'synthetic', curve:[{mpa:20,cycles:100},{mpa:5,cycles:10000}],
    blocks:[{cycles:500},{cycles:50,scale:2}]};
  const r = fatigue(20,spec);
  assert.ok(Math.abs(r.damage-1)<1e-10);
  assert.equal(fatigue(1,spec).damage,null);
  assert.equal(fatigue(20,{...spec,curve:undefined}).verdict,'curve_required');
  assert.throws(()=>fatigue(20,{...spec,ratio:1}));
});

import { pick } from '../engineering.mjs';
test('minimize volume among verified feasible variants', () => {
  const rows = [1,2,3,4].map(v=>({volume_cm3:v,safety:v,displacement_mm:1/v}));
  rows[2].error = 'failed';
  assert.equal(pick(rows,2,.4).volume_cm3,4);
  assert.equal(pick(rows,5,1),null);
});
