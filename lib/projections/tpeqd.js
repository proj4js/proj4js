// Two-point equidistant projection on a sphere. The two reference points are
// the foci of the map: distances to both are preserved at the sphere's scale.
import adjust_lon from '../common/adjust_lon';
import { D2R } from '../constants/values';
import match from '../match';

// Only WKT1 controls are still in the geographic CRS angular unit.
// PROJ, WKT2 and PROJJSON controls are already in radians.
function control(def, key, wkt) {
  var value = match(def, wkt);
  if (value === undefined) {
    return def[key] || 0;
  }
  if (def.GEOGCS) {
    return value * (def.GEOGCS.UNIT ? def.GEOGCS.UNIT.convert : D2R);
  }
  return value;
}

function unitPoint(lon, lat) {
  var c = Math.cos(lat);
  return [c * Math.cos(lon), c * Math.sin(lon), Math.sin(lat)];
}

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(a) {
  var length = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / length, a[1] / length, a[2] / length];
}

function sinc(x) {
  return x === 0 ? 1 : Math.sin(x) / x;
}

// The spherical and planar triangles have the same three side lengths.
// Factoring their area formulas gives the ratio of their signed heights;
// this retains precision for points very close to the line through the foci.
function heightRatio(mean, diff, half, arcSinc, delta, remaining) {
  var sum = mean + half;
  var sumSinc = sum > Math.PI / 2 ? Math.sin(remaining) / sum : sinc(sum);
  return Math.sqrt(Math.max(0, sumSinc * sinc(delta)
    * sinc(half + diff) * sinc(half - diff))) / arcSinc;
}

/**
 * @typedef {Object} LocalThis
 * @property {number[]} mid
 * @property {number[]} along
 * @property {number[]} normal
 * @property {number} half
 * @property {number} sinHalf
 * @property {number} gap
 * @property {number} arcSinc
 * @property {number} cosHalf
 */

/** @this {import('../defs.js').ProjectionDefinition & LocalThis} */
export function init() {
  var lon1 = control(this, 'long1', 'Longitude_Of_1st_Point');
  var lon2 = control(this, 'long2', 'Longitude_Of_2nd_Point');
  // Use the same central meridian and wrapped separation as PROJ.
  var center = (lon1 + lon2) / 2;
  var halfLon = adjust_lon(lon2 - lon1) / 2;
  var lat1 = control(this, 'lat1', 'Latitude_Of_1st_Point');
  var lat2 = control(this, 'lat2', 'Latitude_Of_2nd_Point');
  var a = unitPoint(center - halfLon, lat1);
  var b = unitPoint(center + halfLon, lat2);
  // Form the cross product about the central meridian, using angle sums
  // and differences instead of subtracting nearly aligned unit vectors.
  var nx = -Math.sin(halfLon) * Math.sin(lat1 + lat2);
  var ny = Math.cos(halfLon) * Math.sin(lat1 - lat2);
  var nz = Math.cos(lat1) * Math.cos(lat2) * Math.sin(2 * halfLon);
  var normal = [nx * Math.cos(center) - ny * Math.sin(center), nx * Math.sin(center) + ny * Math.cos(center), nz];
  var sinDistance = Math.hypot(nx, ny, nz);
  if (sinDistance <= 8 * Number.EPSILON) {
    throw new Error('tpeqd: control points must be distinct and not antipodal');
  }
  var cosDistance = dot(a, b);
  this.half = Math.atan2(sinDistance, cosDistance) / 2;
  this.gap = Math.atan2(sinDistance, -cosDistance);
  this.sinHalf = Math.sin(this.half);
  this.cosHalf = this.half > Math.PI / 4 ? sinDistance / (2 * this.sinHalf) : Math.cos(this.half);
  this.arcSinc = sinDistance / (2 * this.half);
  this.normal = normalize(normal);
  var tangent = cross(this.normal, a);
  var c = this.cosHalf;
  var s = this.sinHalf;
  this.mid = [c * a[0] + s * tangent[0], c * a[1] + s * tangent[1], c * a[2] + s * tangent[2]];
  this.along = cross(this.normal, this.mid);
}

/** @this {import('../defs.js').ProjectionDefinition & LocalThis} */
export function forward(p) {
  var v = unitPoint(p.x, p.y);
  var u = dot(v, this.mid);
  var t = dot(v, this.along);
  var n = dot(v, this.normal);
  var c = this.cosHalf;
  var s = this.sinHalf;
  // Angular distances to the two foci, computed without acos near a focus.
  // On the far side compute the complementary distances, to retain
  // precision near the antipode of two closely spaced foci.
  var sign = u < 0 ? -1 : 1;
  var d1 = Math.atan2(Math.hypot(c * t + s * u, n), sign * (c * u - s * t));
  var d2 = Math.atan2(Math.hypot(c * t - s * u, n), sign * (c * u + s * t));
  var near = (d1 + d2) / 2;
  var mean = sign < 0 ? Math.PI - near : near;
  var diff = this.half > 0.25
    ? sign * (d1 - d2) / 2
    : Math.asin(Math.max(-1, Math.min(1, s * t / Math.sin(near))));
  // Intersect the two planar circles with those radii. The orientation of
  // the spherical triangle disambiguates the two intersections.
  var delta = mean - this.half;
  if (c < 1e-3) {
    // For nearly antipodal foci, both angles are close to π/2.
    // Subtract their small complements rather than the angles themselves.
    delta = Math.asin(c) - Math.asin(Math.max(-1, Math.min(1, c * u / Math.cos(diff))));
  }
  var remaining = this.gap - delta;
  var k = diff / this.half;
  var x = mean * k;
  var y;
  if (Math.abs(n) < 1e-3 && remaining > 1e-3 * c) {
    // Near the baseline, differencing the two almost equal radii loses precision.
    y = Math.abs(n) / heightRatio(mean, diff, this.half, this.arcSinc, delta, remaining);
  } else {
    // At the far-side cut, the spherical height can vanish while the map
    // height is nonzero. Use the planar height directly there.
    y = Math.sqrt(Math.max(0, delta * (mean + this.half) * (1 - k) * (1 + k)));
  }
  p.x = this.x0 + this.a * x;
  p.y = this.y0 + this.a * (n < 0 ? -y : y);
  return p;
}

/** @this {import('../defs.js').ProjectionDefinition & LocalThis} */
export function inverse(p) {
  var x = (p.x - this.x0) / this.a;
  var y = (p.y - this.y0) / this.a;
  var left = Math.abs(x + this.half);
  var right = Math.abs(x - this.half);
  var d1 = Math.hypot(left, y);
  var d2 = Math.hypot(right, y);
  var mean = (d1 + d2) / 2;
  // Compute mean - half without subtracting nearly equal lengths (in
  // particular, hypot(v, y) - |v| equals y² / (hypot(v, y) + |v|)).
  var delta = Math.max(0, Math.abs(x) - this.half);
  if (y !== 0) {
    delta += y * y / 2 * (1 / (d1 + left) + 1 / (d2 + right));
  }
  // The map boundary is the ellipse with sum of distances 2(π - half).
  var remaining = this.gap - delta;
  var tolerance = Number.EPSILON * (this.cosHalf < 1e-3 ? this.gap : 1);
  if (remaining < -16 * tolerance) {
    return null;
  }
  var diff = x * this.half / mean;
  var u = this.cosHalf < 1e-3
    ? (Math.cos(delta) - this.sinHalf / this.cosHalf * Math.sin(delta)) * Math.cos(diff)
    : Math.cos(mean) * Math.cos(diff) / this.cosHalf;
  var t = Math.sin(mean) * Math.sin(diff) / this.sinHalf;
  var n = remaining <= 4 * tolerance
    ? 0
    : y * heightRatio(mean, diff, this.half, this.arcSinc, delta, remaining);
  var a = this.mid;
  var b = this.along;
  var c = this.normal;
  var vx = u * a[0] + t * b[0] + n * c[0];
  var vy = u * a[1] + t * b[1] + n * c[1];
  var vz = u * a[2] + t * b[2] + n * c[2];
  p.x = Math.atan2(vy, vx);
  p.y = Math.atan2(vz, Math.hypot(vx, vy));
  return p;
}

export var names = ['Two_Point_Equidistant', 'tpeqd'];
export default { init: init, forward: forward, inverse: inverse, names: names };
