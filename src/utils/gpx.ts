import { FIELD_LIMITS, type WalkCategory } from '../types/club';

export interface GpxPoint {
  lat: number;
  lon: number;
  ele?: number;
}

export interface GpxTrackSample extends GpxPoint {
  cumKm: number;
  slopePct?: number;
}

export interface GpxWaypoint {
  lat: number;
  lon: number;
  name: string;
  desc?: string;
}

export interface GpxKmMarker {
  km: number;
  lat: number;
  lon: number;
}

export interface ParsedGpxPayload {
  fileName: string;
  gpxContent: string;
  pointCount: number;
  distanceKm: number;
  elevationGainM: number;
}

export interface GpxDetailedAnalysis {
  trackName: string;
  points: GpxTrackSample[];
  waypoints: GpxWaypoint[];
  kmMarkers: GpxKmMarker[];
  bounds: [[number, number], [number, number]];
  distanceKm: number;
  elevationGainM: number;
  elevationLossM: number;
  minEle: number | null;
  maxEle: number | null;
  avgEle: number | null;
  hasElevation: boolean;
  isLoop: boolean;
  pointCount: number;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

function haversineKm(a: GpxPoint, b: GpxPoint): number {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLon = Math.sin(dLon / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLon * sinDLon;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function sanitizeGpxFileName(rawName: string): string {
  const base = rawName
    .trim()
    .replace(/[/\\?%*:|"<>]/g, '_')
    .replace(/\s+/g, '_');
  const withExt = base.toLowerCase().endsWith('.gpx') ? base : `${base || 'parcours'}.gpx`;
  if (withExt.length <= FIELD_LIMITS.GPX_FILE_NAME_MAX) {
    return withExt.length >= FIELD_LIMITS.GPX_FILE_NAME_MIN ? withExt : 'trace.gpx';
  }
  const stem = withExt.slice(0, FIELD_LIMITS.GPX_FILE_NAME_MAX - 4);
  return `${stem}.gpx`;
}

function extractPointsFromXml(xmlText: string): {
  points: GpxPoint[];
  waypoints: GpxWaypoint[];
  trackName: string;
} {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Le fichier sélectionné n’est pas un document XML/GPX valide.');
  }

  const root = doc.documentElement;
  if (!root || root.localName.toLowerCase() !== 'gpx') {
    throw new Error('Ce fichier ne contient pas de balise racine <gpx>.');
  }

  const trkNameNode = doc.querySelector('trk > name, metadata > name, rte > name');
  const trackName = trkNameNode?.textContent?.trim() || 'Parcours Croqkilo';

  let ptNodes = Array.from(doc.querySelectorAll('trkpt'));
  if (ptNodes.length === 0) {
    ptNodes = Array.from(doc.querySelectorAll('rtept'));
  }
  if (ptNodes.length === 0) {
    ptNodes = Array.from(doc.querySelectorAll('wpt'));
  }

  const points: GpxPoint[] = [];
  for (const node of ptNodes) {
    const lat = Number(node.getAttribute('lat'));
    const lon = Number(node.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const eleText = node.querySelector('ele')?.textContent?.trim();
    const eleNum = eleText !== undefined && eleText !== '' ? Number(eleText) : NaN;
    points.push({
      lat,
      lon,
      ele: Number.isFinite(eleNum) ? eleNum : undefined,
    });
  }

  if (points.length < 2) {
    throw new Error('Le fichier .gpx doit contenir au moins 2 points GPS valides.');
  }

  const wptNodes = Array.from(doc.querySelectorAll('wpt')).slice(0, 80);
  const waypoints: GpxWaypoint[] = [];
  for (const wNode of wptNodes) {
    const lat = Number(wNode.getAttribute('lat'));
    const lon = Number(wNode.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const name = wNode.querySelector('name')?.textContent?.trim() || 'Point de repère';
    const desc = wNode.querySelector('desc, cmt')?.textContent?.trim() || undefined;
    waypoints.push({ lat, lon, name, desc });
  }

  return { points, waypoints, trackName };
}

function computeTrackMetrics(points: GpxPoint[]): {
  distanceKm: number;
  elevationGainM: number;
  elevationLossM: number;
} {
  let distanceKm = 0;
  let elevationGainM = 0;
  let elevationLossM = 0;
  let lastValidEle: number | undefined;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (i > 0) {
      distanceKm += haversineKm(points[i - 1], pt);
    }
    if (pt.ele !== undefined) {
      if (lastValidEle !== undefined) {
        const diff = pt.ele - lastValidEle;
        if (diff > 1.5) {
          elevationGainM += diff;
          lastValidEle = pt.ele;
        } else if (diff < -1.5) {
          elevationLossM += Math.abs(diff);
          lastValidEle = pt.ele;
        }
      } else {
        lastValidEle = pt.ele;
      }
    }
  }

  return {
    distanceKm: Math.min(FIELD_LIMITS.GPX_DISTANCE_MAX, Math.round(distanceKm * 10) / 10),
    elevationGainM: Math.min(FIELD_LIMITS.GPX_ELEVATION_MAX, Math.round(elevationGainM)),
    elevationLossM: Math.min(FIELD_LIMITS.GPX_ELEVATION_MAX, Math.round(elevationLossM)),
  };
}

function downsampleIndices<T>(items: T[], maxItems: number): T[] {
  if (items.length <= maxItems) return items;
  const result: T[] = [items[0]];
  const step = (items.length - 1) / (maxItems - 1);
  for (let i = 1; i < maxItems - 1; i++) {
    result.push(items[Math.round(i * step)]);
  }
  result.push(items[items.length - 1]);
  return result;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildCompactGpxXml(points: GpxPoint[], trackName: string): string {
  const trkpts = points
    .map((p) => {
      const lat = p.lat.toFixed(6);
      const lon = p.lon.toFixed(6);
      if (p.ele !== undefined) {
        return `<trkpt lat="${lat}" lon="${lon}"><ele>${p.ele.toFixed(1)}</ele></trkpt>`;
      }
      return `<trkpt lat="${lat}" lon="${lon}"/>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Croqkilo Bastogne" xmlns="http://www.topografix.com/GPX/1/1">
  <trk>
    <name>${escapeXml(trackName)}</name>
    <trkseg>${trkpts}</trkseg>
  </trk>
</gpx>`;
}

export function parseAndPrepareGpx(rawXml: string, originalFileName: string): ParsedGpxPayload {
  const { points, trackName } = extractPointsFromXml(rawXml);
  const { distanceKm, elevationGainM } = computeTrackMetrics(points);
  const fileName = sanitizeGpxFileName(originalFileName);

  let finalXml = rawXml.trim();
  let finalPointCount = points.length;

  // Keep original GPX XML when compact enough; otherwise simplify cleanly to stay safely below 1 MiB
  if (finalXml.length > 650000 || finalPointCount > FIELD_LIMITS.GPX_POINTS_MAX) {
    const compactPoints = downsampleIndices(points, 3500);
    finalXml = buildCompactGpxXml(compactPoints, trackName);
    finalPointCount = compactPoints.length;
  }

  if (finalXml.length < FIELD_LIMITS.GPX_CONTENT_MIN || finalXml.length > FIELD_LIMITS.GPX_CONTENT_MAX) {
    throw new Error('Le fichier .gpx dépasse la taille maximale autorisée après optimisation.');
  }

  return {
    fileName,
    gpxContent: finalXml,
    pointCount: Math.min(FIELD_LIMITS.GPX_POINTS_MAX, finalPointCount),
    distanceKm,
    elevationGainM,
  };
}

export function buildDetailedGpxAnalysis(rawXml: string): GpxDetailedAnalysis | null {
  try {
    const { points, waypoints, trackName } = extractPointsFromXml(rawXml);
    const { distanceKm, elevationGainM, elevationLossM } = computeTrackMetrics(points);

    // Build cumulative distances on raw points first
    const fullTrack: GpxTrackSample[] = [];
    let cumKm = 0;
    let minLat = Infinity;
    let maxLat = -Infinity;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minEle = Infinity;
    let maxEle = -Infinity;
    let eleSum = 0;
    let eleCount = 0;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (i > 0) {
        cumKm += haversineKm(points[i - 1], p);
      }
      if (p.lat < minLat) minLat = p.lat;
      if (p.lat > maxLat) maxLat = p.lat;
      if (p.lon < minLon) minLon = p.lon;
      if (p.lon > maxLon) maxLon = p.lon;
      if (p.ele !== undefined) {
        if (p.ele < minEle) minEle = p.ele;
        if (p.ele > maxEle) maxEle = p.ele;
        eleSum += p.ele;
        eleCount++;
      }
      fullTrack.push({
        lat: p.lat,
        lon: p.lon,
        ele: p.ele,
        cumKm: Math.round(cumKm * 100) / 100,
      });
    }

    // Build kilometer milestone markers along the full track
    const kmMarkers: GpxKmMarker[] = [];
    const totalExactKm = cumKm;
    const kmStep = totalExactKm > 14 ? 2 : 1;
    let nextKm = kmStep;
    for (let i = 1; i < fullTrack.length && nextKm <= totalExactKm - 0.3; i++) {
      const prev = fullTrack[i - 1];
      const curr = fullTrack[i];
      if (curr.cumKm >= nextKm) {
        const span = Math.max(0.0001, curr.cumKm - prev.cumKm);
        const t = Math.min(1, Math.max(0, (nextKm - prev.cumKm) / span));
        kmMarkers.push({
          km: nextKm,
          lat: prev.lat + (curr.lat - prev.lat) * t,
          lon: prev.lon + (curr.lon - prev.lon) * t,
        });
        nextKm += kmStep;
      }
    }

    // Downsample to <= 650 points for smooth map + chart interaction
    const sampled = downsampleIndices(fullTrack, 650);

    // Compute smoothed local slope (%) on sampled points
    for (let i = 0; i < sampled.length; i++) {
      const a = sampled[Math.max(0, i - 3)];
      const b = sampled[Math.min(sampled.length - 1, i + 3)];
      const distM = (b.cumKm - a.cumKm) * 1000;
      if (distM >= 20 && a.ele !== undefined && b.ele !== undefined) {
        const slope = ((b.ele - a.ele) / distM) * 100;
        sampled[i].slopePct = Math.round(Math.max(-45, Math.min(45, slope)) * 10) / 10;
      }
    }

    const startToEndKm = haversineKm(points[0], points[points.length - 1]);
    const isLoop = startToEndKm <= 0.35;

    return {
      trackName,
      points: sampled,
      waypoints,
      kmMarkers,
      bounds: [
        [minLat, minLon],
        [maxLat, maxLon],
      ],
      distanceKm,
      elevationGainM,
      elevationLossM,
      minEle: eleCount > 0 ? Math.round(minEle) : null,
      maxEle: eleCount > 0 ? Math.round(maxEle) : null,
      avgEle: eleCount > 0 ? Math.round(eleSum / eleCount) : null,
      hasElevation: eleCount >= 4,
      isLoop,
      pointCount: points.length,
    };
  } catch {
    return null;
  }
}

export function estimateHikingDurationLabel(
  distanceKm: number,
  elevationGainM: number,
  category: WalkCategory
): string {
  const speedMap: Record<WalkCategory, number> = {
    soutenue_matin: 5.0,
    moderee_matin: 4.3,
    soutenue_aprem: 4.8,
    moderee_aprem: 4.2,
    godasses_joyeuses: 3.6,
    balade_gens_heureux: 3.0,
  };
  const speedKmh = speedMap[category] || 4.2;
  const flatHours = distanceKm / speedKmh;
  const climbHours = elevationGainM / 600; // ~10 min per 100m D+
  const totalMinutes = Math.max(15, Math.round((flatHours + climbHours) * 60));
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  const paddedM = String(Math.round(m / 5) * 5 % 60).padStart(2, '0');
  const adjustedH = m >= 58 ? h + 1 : h;
  return adjustedH > 0 ? `~${adjustedH}h${paddedM}` : `~${totalMinutes} min`;
}

export function downloadGpxFile(gpxContent: string, fileName: string) {
  const blob = new Blob([gpxContent], { type: 'application/gpx+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeGpxFileName(fileName);
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
