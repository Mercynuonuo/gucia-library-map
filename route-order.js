/*!
Copyright (c) 2026 Hyperlayer
SPDX-License-Identifier: MulanPSL-1.0
Gucia Library is licensed under the Mulan PSL v1.
You can use this software according to the terms and conditions of the Mulan PSL v1.
You may obtain a copy of Mulan PSL v1 at:
    http://license.coscl.org.cn/MulanPSL
THIS SOFTWARE IS PROVIDED ON AN "AS IS" BASIS, WITHOUT WARRANTIES OF ANY KIND, EITHER EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO NON-INFRINGEMENT, MERCHANTABILITY OR FIT FOR A PARTICULAR PURPOSE.
See the Mulan PSL v1 for more details.
*/
 
 
function orderRouteStops(origin, stops) {
  const points = [origin, ...stops];
  const costs = points.map(a => points.map(b => {
    const horizontal = Math.hypot(a.x-b.x, a.y-b.y);
    const vertical = b.z-a.z;
     
    return (horizontal + 0.4*Math.abs(vertical) + 0.25*Math.max(0,-vertical)) ** 2;
  }));
  const order = [0];
  const remaining = new Set(stops.map((_,i) => i+1));
  while (remaining.size) {
    let chosen, position, best = Infinity;
    for (const point of remaining) {
      for (let i=1; i<=order.length; i++) {
        const before = order[i-1], after = order[i];
        let extra = costs[before][point];
        if (after !== undefined) extra += costs[point][after] - costs[before][after];
        if (extra < best) { best = extra; chosen = point; position = i; }
      }
    }
    order.splice(position,0,chosen);
    remaining.delete(chosen);
  }
   
  const score = seq => seq.slice(1).reduce((sum,id,i) => sum+costs[seq[i]][id], 0);
  let path = order, total = score(order);
  while (true) {
    let next = path;
    for (let i=1; i<path.length-1; i++) {
      for (let j=i+1; j<path.length; j++) {
        const candidate = [...path.slice(0,i), ...path.slice(i,j+1).reverse(), ...path.slice(j+1)];
        const value = score(candidate);
        if (value < total-0.000001) { next = candidate; total = value; }
      }
    }
    if (next === path) return path.slice(1).map(index => points[index]);
    path = next;
  }
}
if (typeof module !== 'undefined' && module.exports) module.exports = orderRouteStops;
