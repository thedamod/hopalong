// OSRM polyline6 stores signed latitude/longitude deltas in millionths of a
// degree. Keep every vertex and return the same [longitude, latitude] order as GeoJSON.
export function decodePolyline6(encoded: string): [number, number][] {
  let index = 0;
  function delta() {
    let value = 0;
    for (let shift = 0; shift <= 25 && index < encoded.length; shift += 5) {
      const chunk = encoded.charCodeAt(index++) - 63;
      if (chunk < 0 || chunk > 63) break;
      value |= (chunk & 31) << shift;
      if (chunk < 32) return value & 1 ? ~(value >>> 1) : value >>> 1;
    }
    throw new Error("Invalid route geometry");
  }

  const points: [number, number][] = [];
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    lat += delta();
    lng += delta();
    if (Math.abs(lat) > 90_000_000 || Math.abs(lng) > 180_000_000) throw new Error("Invalid route coordinates");
    points.push([lng / 1_000_000, lat / 1_000_000]);
  }
  if (points.length < 2) throw new Error("Incomplete route");
  return points;
}
