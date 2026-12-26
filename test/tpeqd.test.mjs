import { assert, describe, it } from 'vitest';
import proj4 from '../lib/index.js';

describe('two-point equidistant', function () {
  const world = '+proj=tpeqd +lat_1=0 +lon_1=0 +lat_2=60 +lon_2=60 +datum=WGS84';
  const equator = '+proj=tpeqd +lon_1=-45 +lon_2=45 +datum=WGS84';
  const sphereWkt = 'PROJCS["Sphere_Two_Point_Equidistant",GEOGCS["GCS_Sphere",DATUM["D_Sphere",'
    + 'SPHEROID["Sphere",6371000,0]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]],'
    + 'PROJECTION["Two_Point_Equidistant"],PARAMETER["False_Easting",0],PARAMETER["False_Northing",0],'
    + 'PARAMETER["Latitude_Of_1st_Point",0],PARAMETER["Latitude_Of_2nd_Point",60],'
    + 'PARAMETER["Longitude_Of_1st_Point",0],PARAMETER["Longitude_Of_2nd_Point",60],UNIT["Meter",1]]';

  // ESRI:54031 in WKT2:2015 and 2019 differs here only in the base CRS keyword.
  const degree = 'ANGLEUNIT["Degree",0.0174532925199433]';
  const modernWkt = 'PROJCRS["World_Two_Point_Equidistant",BASEGEOGCRS["WGS 84",'
    + 'DATUM["World Geodetic System 1984",ELLIPSOID["WGS 84",6378137,298.257223563]],'
    + 'PRIMEM["Greenwich",0,' + degree + ']],CONVERSION["World_Two_Point_Equidistant",METHOD["Two Point Equidistant"],'
    + 'PARAMETER["Latitude of 1st point",0,' + degree + '],PARAMETER["Longitude of 1st point",0,' + degree + '],'
    + 'PARAMETER["Latitude of 2nd point",60,' + degree + '],PARAMETER["Longitude of 2nd point",60,' + degree + ']],'
    + 'CS[Cartesian,2],AXIS["Easting",east],AXIS["Northing",north],LENGTHUNIT["metre",1]]';
  const worldJson = {
    type: 'ProjectedCRS',
    name: 'World_Two_Point_Equidistant',
    base_crs: {
      name: 'WGS 84',
      datum: { type: 'GeodeticReferenceFrame', name: 'World Geodetic System 1984',
        ellipsoid: { name: 'WGS 84', semi_major_axis: 6378137, inverse_flattening: 298.257223563 } },
      coordinate_system: { subtype: 'ellipsoidal', axis: [
        { name: 'Longitude', abbreviation: 'lon', direction: 'east', unit: 'degree' },
        { name: 'Latitude', abbreviation: 'lat', direction: 'north', unit: 'degree' }
      ] }
    },
    conversion: { name: 'World_Two_Point_Equidistant', method: { name: 'Two Point Equidistant' }, parameters: [
      { name: 'Latitude of 1st point', value: 0, unit: 'degree' }, { name: 'Longitude of 1st point', value: 0, unit: 'degree' },
      { name: 'Latitude of 2nd point', value: 60, unit: 'degree' }, { name: 'Longitude of 2nd point', value: 60, unit: 'degree' }
    ] },
    coordinate_system: { subtype: 'Cartesian', axis: [
      { name: 'Easting', abbreviation: 'E', direction: 'east', unit: 'metre' },
      { name: 'Northing', abbreviation: 'N', direction: 'north', unit: 'metre' }
    ] }
  };

  // Reference coordinates from PROJ 9.5.1, including both sides of the far-side cut.
  const cases = [
    ['ESRI:54031', world, [32, 18], [-630331.903760319, -1872825.281815552]],
    ['ESRI:54031 WKT2:2015', modernWkt.replace('BASEGEOGCRS', 'BASEGEODCRS'), [32, 18], [-630331.903760319, -1872825.281815552]],
    ['ESRI:54031 WKT2:2019', modernWkt, [32, 18], [-630331.903760319, -1872825.281815552]],
    ['ESRI:54031 PROJJSON', worldJson, [32, 18], [-630331.903760319, -1872825.281815552]],
    ['ESRI:53031 WKT', sphereWkt, [32, 18], [-629626.575731596, -1870729.630054494]],
    ['WKT angular units', sphereWkt.replace('Degree",0.0174532925199433', 'grad",0.015707963267948967')
      .replaceAll('Point",60]', 'Point",66.66666666666667]'), [32, 18], [-629626.575731596, -1870729.630054494]],
    ['offsets', '+proj=tpeqd +lat_1=40 +lon_1=-75 +lat_2=39 +lon_2=-9 +x_0=125000 +y_0=-40000 +datum=WGS84',
      [-30, 50], [947177.611102209, 630238.278098563]],
    ['wrapped control longitudes', '+proj=tpeqd +lat_1=5 +lon_1=170 +lat_2=20 +lon_2=-160 +datum=WGS84',
      [178, -30], [-2044365.215911074, -17128998.820045453]],
    ['unwrapped control longitudes', '+proj=tpeqd +lat_1=5 +lon_1=170 +lat_2=20 +lon_2=200 +datum=WGS84',
      [178, -30], [-2824516.738447863, -3861577.706506168]],
    ['the far-side cut', equator, [-150, 0], [-10018754.171394622, 10560694.166306658]],
    ['below the cut', equator, [-150, -0.0000001], [-10018754.171394622, -10560694.166306658]]
  ];
  for (const [name, definition, ll, xy] of cases) {
    it('transforms ' + name, function () {
      const transform = proj4('EPSG:4326', definition);
      const projected = transform.forward(ll);
      const inverted = transform.inverse(xy);
      assert.closeTo(projected[0], xy[0], 1e-5);
      assert.closeTo(projected[1], xy[1], 1e-5);
      assert.closeTo(inverted[0], ll[0], 1e-8);
      // Exactly on this cut, either bank has the same inverse geographic point.
      assert.closeTo(inverted[1], ll[1], 2e-7);
    });
  }

  it('preserves distances to both foci on the projection sphere', function () {
    const transform = proj4('EPSG:4326', world);
    const rad = Math.PI / 180;
    const radius = 6378137;
    const foci = [[0, 0], [60, 60]];
    for (const point of [[32, 18], [-30, 50], [-150, -70]]) {
      const [x, y] = transform.forward(point);
      for (const focus of foci) {
        const [fx, fy] = transform.forward(focus);
        const angle = Math.acos(Math.sin(focus[1] * rad) * Math.sin(point[1] * rad)
          + Math.cos(focus[1] * rad) * Math.cos(point[1] * rad) * Math.cos((point[0] - focus[0]) * rad));
        assert.closeTo(Math.hypot(x - fx, y - fy), radius * angle, 1e-5);
      }
    }
  });

  it('retains small offsets across the line between the foci', function () {
    const transform = proj4('EPSG:4326', equator);
    for (const lat of [-1e-8, 0, 1e-8]) {
      const xy = transform.forward([10, lat]);
      assert.equal(Math.sign(xy[1]), Math.sign(lat));
      assert.closeTo(transform.inverse(xy)[1], lat, 1e-12);
    }
  });

  it('distinguishes foci one ten-millionth of a degree apart', function () {
    const transform = proj4('EPSG:4326', '+proj=tpeqd +lon_2=0.0000001 +R=6371000');
    const halfDistance = 6371000 * 0.0000001 * Math.PI / 360;
    assert.closeTo(transform.forward([0, 0])[0], -halfDistance, 1e-12);
    assert.closeTo(transform.forward([0.0000001, 0])[0], halfDistance, 1e-12);
    // Independent 80-digit evaluation of the two spherical focal distances.
    const xy = transform.forward([10, 5]);
    assert.closeTo(xy[0], 1109113.669863111, 1e-6);
    assert.closeTo(xy[1], 558801.563359992, 1e-6);
    const ll = transform.inverse(xy);
    assert.closeTo(ll[0], 10, 1e-10);
    assert.closeTo(ll[1], 5, 1e-10);
  });

  it('round-trips near-antipodal foci on the far side', function () {
    const transform = proj4('EPSG:4326', '+proj=tpeqd +lon_1=3 +lat_1=51 +lon_2=-176.9999 +lat_2=-50.9999 +datum=WGS84');
    const ll = [42.00631603625995, -32.18080259071848];
    const result = transform.inverse(transform.forward(ll));
    assert.closeTo(result[0], ll[0], 1e-7);
    assert.closeTo(result[1], ll[1], 1e-7);
  });

  it('returns invalid coordinates beyond the ellipse', function () {
    const ll = proj4('EPSG:4326', equator).inverse([0, 15000000]);
    assert.isNaN(ll[0]);
    assert.isNaN(ll[1]);
  });

  it('rejects coincident and antipodal foci', function () {
    for (const lon of [0, 180]) {
      assert.throws(() => proj4('+proj=tpeqd +lon_2=' + lon + ' +datum=WGS84'), /not antipodal/);
    }
  });
});
