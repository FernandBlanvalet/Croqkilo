import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Maximize2, Minimize2 } from 'lucide-react';
import type { WalkCategory } from '../types/club';
import {
  estimateHikingDurationLabel,
  type GpxDetailedAnalysis,
} from '../utils/gpx';

type MapLayerMode = 'osm' | 'topo' | 'sat';

interface GpxDetailedPreviewProps {
  analysis: GpxDetailedAnalysis;
  walkTitle: string;
  walkCategory: WalkCategory;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const TILE_CONFIGS: Record<
  MapLayerMode,
  { label: string; url: string; attribution: string; maxZoom: number }
> = {
  osm: {
    label: 'Carte sentiers',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap',
    maxZoom: 19,
  },
  topo: {
    label: 'Relief (Topo)',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenTopoMap · OSM',
    maxZoom: 17,
  },
  sat: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri',
    maxZoom: 18,
  },
};

export function GpxDetailedPreview({
  analysis,
  walkTitle,
  walkCategory,
}: GpxDetailedPreviewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const hoverMarkerRef = useRef<L.CircleMarker | null>(null);

  const [layerMode, setLayerMode] = useState<MapLayerMode>('osm');
  const [isExpanded, setIsExpanded] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const estimatedDuration = useMemo(
    () =>
      estimateHikingDurationLabel(
        analysis.distanceKm,
        analysis.elevationGainM,
        walkCategory
      ),
    [analysis.distanceKm, analysis.elevationGainM, walkCategory]
  );

  // Initialize Leaflet map and GPX overlays
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || analysis.points.length < 2) return;

    const map = L.map(container, {
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: true,
    });
    mapInstanceRef.current = map;

    const cfg = TILE_CONFIGS[layerMode];
    const tileLayer = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
    tileLayerRef.current = tileLayer;

    const latLngs: L.LatLngExpression[] = analysis.points.map((p) => [p.lat, p.lon]);

    // Casing line for strong contrast across topo / OSM / satellite
    L.polyline(latLngs, {
      color: '#ffffff',
      weight: 6.5,
      opacity: 0.92,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    const routeLine = L.polyline(latLngs, {
      color: '#166534',
      weight: 3.5,
      opacity: 0.95,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    // Allow hovering directly along the route polyline to sync with elevation profile
    routeLine.on('mousemove', (e: L.LeafletMouseEvent) => {
      let bestIdx = 0;
      let bestDist = Infinity;
      const targetLat = e.latlng.lat;
      const targetLon = e.latlng.lng;
      for (let i = 0; i < analysis.points.length; i++) {
        const pt = analysis.points[i];
        const d = (pt.lat - targetLat) ** 2 + (pt.lon - targetLon) ** 2;
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }
      setHoverIdx(bestIdx);
    });
    routeLine.on('mouseout', () => {
      setHoverIdx(null);
    });

    // Kilometer milestones
    for (const m of analysis.kmMarkers) {
      const kmIcon = L.divIcon({
        className: '',
        iconSize: [20, 20],
        iconAnchor: [10, 10],
        html: `<div style="width:20px;height:20px;border-radius:9999px;background:#ffffff;border:2px solid #166534;color:#14532d;font-family:var(--font-mono,monospace);font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(15,23,42,0.25);">${m.km}</div>`,
      });
      L.marker([m.lat, m.lon], { icon: kmIcon, interactive: true })
        .bindTooltip(`Km ${m.km}`, { direction: 'top', offset: [0, -8] })
        .addTo(map);
    }

    // Waypoints from GPX (<wpt>)
    for (const wp of analysis.waypoints) {
      const wpIcon = L.divIcon({
        className: '',
        iconSize: [14, 14],
        iconAnchor: [7, 7],
        html: `<div style="width:14px;height:14px;border-radius:9999px;background:#d97706;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(15,23,42,0.35);"></div>`,
      });
      const safeName = escapeHtml(wp.name);
      const safeDesc = wp.desc ? `<br/><span style="color:#475569;font-size:11px;">${escapeHtml(wp.desc)}</span>` : '';
      L.marker([wp.lat, wp.lon], { icon: wpIcon })
        .bindPopup(`<strong>${safeName}</strong>${safeDesc}`)
        .bindTooltip(wp.name, { direction: 'top', offset: [0, -6] })
        .addTo(map);
    }

    // Start & End markers
    const first = analysis.points[0];
    const last = analysis.points[analysis.points.length - 1];

    if (analysis.isLoop) {
      const loopIcon = L.divIcon({
        className: '',
        iconSize: [34, 24],
        iconAnchor: [17, 12],
        html: `<div style="padding:0 6px;height:24px;border-radius:9999px;background:#166534;border:2px solid #ffffff;color:#ffffff;font-family:var(--font-mono,monospace);font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 5px rgba(15,23,42,0.35);">D/A</div>`,
      });
      L.marker([first.lat, first.lon], { icon: loopIcon, zIndexOffset: 500 })
        .bindTooltip('Départ / Arrivée (Boucle)', { direction: 'top', offset: [0, -10] })
        .addTo(map);
    } else {
      const startIcon = L.divIcon({
        className: '',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
        html: `<div style="width:24px;height:24px;border-radius:9999px;background:#166534;border:2px solid #ffffff;color:#ffffff;font-family:var(--font-mono,monospace);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 5px rgba(15,23,42,0.35);">D</div>`,
      });
      const endIcon = L.divIcon({
        className: '',
        iconSize: [24, 24],
        iconAnchor: [12, 12],
        html: `<div style="width:24px;height:24px;border-radius:9999px;background:#0f172a;border:2px solid #ffffff;color:#ffffff;font-family:var(--font-mono,monospace);font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 5px rgba(15,23,42,0.35);">A</div>`,
      });
      L.marker([first.lat, first.lon], { icon: startIcon, zIndexOffset: 500 })
        .bindTooltip('Départ', { direction: 'top', offset: [0, -10] })
        .addTo(map);
      L.marker([last.lat, last.lon], { icon: endIcon, zIndexOffset: 490 })
        .bindTooltip('Arrivée', { direction: 'top', offset: [0, -10] })
        .addTo(map);
    }

    // Hover tracking marker (hidden until hoverIdx !== null)
    const hoverMarker = L.circleMarker([first.lat, first.lon], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#ea580c',
      fillOpacity: 1,
      opacity: 0,
    }).addTo(map);
    hoverMarkerRef.current = hoverMarker;

    map.fitBounds(analysis.bounds, { padding: [26, 26] });
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(resizeTimer);
      hoverMarkerRef.current = null;
      tileLayerRef.current = null;
      mapInstanceRef.current = null;
      map.remove();
    };
  }, [analysis]);

  // Swap tile layer without resetting zoom/pan
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const cfg = TILE_CONFIGS[layerMode];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: cfg.maxZoom,
    }).addTo(map);
  }, [layerMode]);

  // Invalidate map size when expanding/collapsing
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const t = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);
    return () => window.clearTimeout(t);
  }, [isExpanded]);

  // Update synchronized hover marker on map
  useEffect(() => {
    const marker = hoverMarkerRef.current;
    if (!marker) return;
    if (hoverIdx === null || !analysis.points[hoverIdx]) {
      marker.setStyle({ opacity: 0, fillOpacity: 0 });
      return;
    }
    const pt = analysis.points[hoverIdx];
    marker.setLatLng([pt.lat, pt.lon]);
    marker.setStyle({ opacity: 1, fillOpacity: 1 });
  }, [hoverIdx, analysis.points]);

  const handleRecenter = () => {
    mapInstanceRef.current?.fitBounds(analysis.bounds, { padding: [26, 26] });
  };

  // Build SVG elevation chart geometry
  const chartData = useMemo(() => {
    if (!analysis.hasElevation || analysis.minEle === null || analysis.maxEle === null) {
      return null;
    }
    const elePoints = analysis.points.filter((p) => p.ele !== undefined);
    if (elePoints.length < 4) return null;

    const w = 640;
    const h = 156;
    const padLeft = 42;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 24;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    const minE = analysis.minEle;
    const maxE = analysis.maxEle;
    const eleRange = Math.max(20, maxE - minE);
    const totalKm = Math.max(0.1, analysis.distanceKm);

    const coords = analysis.points.map((pt, idx) => {
      const x = padLeft + (pt.cumKm / totalKm) * plotW;
      const eleVal = pt.ele ?? minE;
      const y = padTop + ((maxE - eleVal) / eleRange) * plotH;
      return {
        idx,
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        pt,
      };
    });

    const linePath = coords
      .map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`)
      .join(' ');
    const baseLineY = padTop + plotH;
    const areaPath = `${linePath} L${coords[coords.length - 1].x},${baseLineY} L${coords[0].x},${baseLineY} Z`;

    const midEle = Math.round((minE + maxE) / 2);
    const yTicks = [
      { value: maxE, y: padTop },
      { value: midEle, y: padTop + plotH / 2 },
      { value: minE, y: baseLineY },
    ];

    const xTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => ({
      label: `${Math.round(totalKm * ratio * 10) / 10} km`,
      x: padLeft + ratio * plotW,
    }));

    return {
      w,
      h,
      padLeft,
      padRight,
      padTop,
      plotW,
      plotH,
      baseLineY,
      coords,
      linePath,
      areaPath,
      yTicks,
      xTicks,
    };
  }, [analysis]);

  const handleChartPointerMove = (clientX: number, svgEl: SVGSVGElement) => {
    if (!chartData) return;
    const rect = svgEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * chartData.w;
    const ratio = Math.min(
      1,
      Math.max(0, (svgX - chartData.padLeft) / chartData.plotW)
    );
    const targetKm = ratio * analysis.distanceKm;

    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < analysis.points.length; i++) {
      const diff = Math.abs(analysis.points[i].cumKm - targetKm);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    setHoverIdx(bestIdx);
  };

  const hoveredPoint =
    hoverIdx !== null ? analysis.points[hoverIdx] || null : null;
  const hoveredCoord =
    chartData && hoverIdx !== null ? chartData.coords[hoverIdx] || null : null;

  return (
    <div className="space-y-4">
      {/* Detailed GPX Technical Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 bg-slate-50 border border-slate-200 rounded-lg p-3.5">
        <div>
          <p className="text-[11px] text-slate-500">Distance GPX</p>
          <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
            {analysis.distanceKm} km
          </p>
          <p className="text-[11px] text-slate-500">
            {analysis.isLoop ? 'Parcours en boucle' : 'Traversée / Aller'}
          </p>
        </div>

        <div>
          <p className="text-[11px] text-slate-500">Dénivelé</p>
          <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
            +{analysis.elevationGainM} m
          </p>
          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
            −{analysis.elevationLossM} m négatif
          </p>
        </div>

        <div>
          <p className="text-[11px] text-slate-500">Altitudes</p>
          <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
            {analysis.minEle !== null && analysis.maxEle !== null
              ? `${analysis.minEle} → ${analysis.maxEle} m`
              : 'Non renseignée'}
          </p>
          {analysis.avgEle !== null && (
            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
              Moy. {analysis.avgEle} m
            </p>
          )}
        </div>

        <div>
          <p className="text-[11px] text-slate-500">Temps estimé</p>
          <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
            {estimatedDuration}
          </p>
          <p className="text-[11px] text-slate-500">Allure du groupe</p>
        </div>

        <div className="col-span-2 sm:col-span-1">
          <p className="text-[11px] text-slate-500">Précision du tracé</p>
          <p className="font-mono text-sm font-semibold text-slate-900 tabular-nums mt-0.5">
            {analysis.pointCount} pts
          </p>
          <p className="text-[11px] text-slate-500">
            {analysis.waypoints.length > 0
              ? `${analysis.waypoints.length} repère${analysis.waypoints.length > 1 ? 's' : ''}`
              : 'Bornes km affichées'}
          </p>
        </div>
      </div>

      {/* Interactive Map Controls + Leaflet Container */}
      <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
        <div className="px-3 py-2 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 p-0.5 bg-slate-200/70 rounded-md">
            {(Object.keys(TILE_CONFIGS) as MapLayerMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setLayerMode(mode)}
                className={`px-2.5 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  layerMode === mode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {TILE_CONFIGS[mode].label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleRecenter}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded inline-flex items-center gap-1 whitespace-nowrap"
            >
              <Crosshair className="w-3 h-3" aria-hidden="true" />
              Recentrer
            </button>
            <button
              type="button"
              onClick={() => setIsExpanded((v) => !v)}
              className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded inline-flex items-center gap-1 whitespace-nowrap"
            >
              {isExpanded ? (
                <>
                  <Minimize2 className="w-3 h-3" aria-hidden="true" />
                  Réduire
                </>
              ) : (
                <>
                  <Maximize2 className="w-3 h-3" aria-hidden="true" />
                  Agrandir
                </>
              )}
            </button>
          </div>
        </div>

        <div
          ref={mapContainerRef}
          className={`w-full relative z-0 transition-all ${
            isExpanded ? 'h-[440px] sm:h-[500px]' : 'h-[280px] sm:h-[320px]'
          }`}
          aria-label={`Carte interactive du parcours ${walkTitle}`}
        />

        <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-green-800 inline-block" />
              {analysis.isLoop ? 'Départ / Arrivée (D/A)' : 'Départ (D)'}
            </span>
            {!analysis.isLoop && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-slate-900 inline-block" />
                Arrivée (A)
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-white border-2 border-green-800 inline-block" />
              Bornes km
            </span>
            {analysis.waypoints.length > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" />
                Repères GPX
              </span>
            )}
          </div>
          <span className="text-slate-400">
            Glissez sur la carte ou survolez le profil ci-dessous
          </span>
        </div>
      </div>

      {/* Interactive Elevation Profile */}
      {chartData && (
        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <p className="text-xs font-medium text-slate-800">
              Profil altimétrique interactif
            </p>
            {hoveredPoint ? (
              <p className="font-mono text-xs text-green-900 bg-green-100/80 border border-green-200 rounded px-2 py-0.5 tabular-nums">
                Km {hoveredPoint.cumKm.toFixed(1)}
                {hoveredPoint.ele !== undefined ? ` · ${Math.round(hoveredPoint.ele)} m` : ''}
                {hoveredPoint.slopePct !== undefined
                  ? ` · Pente ${hoveredPoint.slopePct > 0 ? '+' : ''}${hoveredPoint.slopePct}%`
                  : ''}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500">
                Survolez la courbe pour localiser l&apos;altitude et la pente sur la carte
              </p>
            )}
          </div>

          <svg
            viewBox={`0 0 ${chartData.w} ${chartData.h}`}
            className="w-full h-36 sm:h-40 bg-white border border-slate-200 rounded-md touch-none cursor-crosshair select-none"
            role="img"
            aria-label="Profil altimétrique interactif du tracé GPX"
            onMouseMove={(e) => handleChartPointerMove(e.clientX, e.currentTarget)}
            onTouchMove={(e) => {
              if (e.touches[0]) {
                handleChartPointerMove(e.touches[0].clientX, e.currentTarget);
              }
            }}
            onMouseLeave={() => setHoverIdx(null)}
            onTouchEnd={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="gpx-ele-grad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#16a34a" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#16a34a" stopOpacity="0.03" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines + altitude labels */}
            {chartData.yTicks.map((tick, idx) => (
              <g key={idx}>
                <line
                  x1={chartData.padLeft}
                  y1={tick.y}
                  x2={chartData.w - chartData.padRight}
                  y2={tick.y}
                  stroke="#e2e8f0"
                  strokeDasharray={idx === 1 ? '3 3' : undefined}
                  strokeWidth="1"
                />
                <text
                  x={chartData.padLeft - 6}
                  y={tick.y + 3.5}
                  textAnchor="end"
                  fill="#64748b"
                  fontSize="10"
                  fontFamily="var(--font-mono, monospace)"
                >
                  {tick.value}m
                </text>
              </g>
            ))}

            {/* Vertical distance ticks */}
            {chartData.xTicks.map((xt, idx) => (
              <g key={idx}>
                <line
                  x1={xt.x}
                  y1={chartData.padTop}
                  x2={xt.x}
                  y2={chartData.baseLineY}
                  stroke="#f1f5f9"
                  strokeWidth="1"
                />
                <text
                  x={xt.x}
                  y={chartData.h - 6}
                  textAnchor={
                    idx === 0
                      ? 'start'
                      : idx === chartData.xTicks.length - 1
                        ? 'end'
                        : 'middle'
                  }
                  fill="#64748b"
                  fontSize="10"
                  fontFamily="var(--font-mono, monospace)"
                >
                  {xt.label}
                </text>
              </g>
            ))}

            <path d={chartData.areaPath} fill="url(#gpx-ele-grad)" />
            <path
              d={chartData.linePath}
              fill="none"
              stroke="#166534"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {hoveredCoord && (
              <g>
                <line
                  x1={hoveredCoord.x}
                  y1={chartData.padTop}
                  x2={hoveredCoord.x}
                  y2={chartData.baseLineY}
                  stroke="#ea580c"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                />
                <circle
                  cx={hoveredCoord.x}
                  cy={hoveredCoord.y}
                  r="4.5"
                  fill="#ea580c"
                  stroke="#ffffff"
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>
        </div>
      )}
    </div>
  );
}
