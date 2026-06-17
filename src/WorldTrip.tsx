import * as turf from '@turf/turf';
import { useEffect, useRef, useState } from 'react';
import {
  AbsoluteFill,
  Easing,
  interpolate,
  useCurrentFrame,
  useDelayRender,
  useVideoConfig,
} from 'remotion';
import maplibregl, { type GeoJSONSource, type Map } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { EiffelTowerOverlay } from './EiffelTower';

// ── Coordinates ──────────────────────────────────────────────────────────────
const LA: [number, number] = [-118.2437, 34.0522];
const NY: [number, number] = [-74.006, 40.7128];
const PARIS: [number, number] = [2.2945, 48.8584];

// ── Timeline (frames @ 30fps = 20s total) ────────────────────────────────────
const FPS = 30;
const P1_END = 3 * FPS;   // 0-90:  zoom-out from LA
const P2_END = 9 * FPS;   // 90-270: LA → NY travel
const P3_END = 11 * FPS;  // 270-330: pause at NY
const P4_END = 17 * FPS;  // 330-510: NY → Paris travel
const P5_END = 19 * FPS;  // 510-570: zoom into Paris
const EIFFEL_START = P5_END; // frame when Eiffel Tower overlay starts

// ── Geospatial ───────────────────────────────────────────────────────────────
const makeGreatCircle = (from: [number, number], to: [number, number]) => {
  const gc = turf.greatCircle(turf.point(from), turf.point(to), { npoints: 100 });
  if (gc.geometry.type === 'LineString') {
    return turf.lineString(gc.geometry.coordinates as [number, number][]);
  }
  // antimeridian split → pick longest segment
  const longest = (gc.geometry.coordinates as [number, number][][]).reduce((a, b) =>
    b.length > a.length ? b : a
  );
  return turf.lineString(longest);
};

const routeLANY = makeGreatCircle(LA, NY);
const routeNYParis = makeGreatCircle(NY, PARIS);
const distLANY = turf.length(routeLANY);
const distNYParis = turf.length(routeNYParis);

const partialRoute = (
  route: ReturnType<typeof turf.lineString>,
  progress: number,
  total: number
) => turf.lineSliceAlong(route, 0, Math.max(0.001, total * Math.min(1, Math.max(0, progress))));

const posAlong = (
  route: ReturnType<typeof turf.lineString>,
  progress: number,
  total: number
): [number, number] => {
  const p = Math.min(1, Math.max(0, progress));
  const c = turf.along(route, Math.max(0.001, total * p)).geometry.coordinates;
  return [c[0], c[1]];
};

// ── City markers feature collection ──────────────────────────────────────────
const cityMarkers = turf.featureCollection([
  turf.point(LA, { name: 'Los Angeles' }),
  turf.point(NY, { name: 'New York' }),
  turf.point(PARIS, { name: 'Paris' }),
]);

// ── Camera helper ─────────────────────────────────────────────────────────────
const jumpCamera = (
  map: Map,
  target: [number, number],
  altitudeMeters: number,
  latOffset = 0
) => {
  const opts = map.calculateCameraOptionsFromTo(
    new maplibregl.LngLat(target[0], target[1] - latOffset),
    altitudeMeters,
    new maplibregl.LngLat(target[0], target[1])
  );
  map.jumpTo(opts);
};

// ── Derive camera state per frame ─────────────────────────────────────────────
const getCameraState = (
  frame: number,
  map: Map
): { target: [number, number]; altMeters: number; latOffset: number } => {
  // Phase 1: zoom out from LA
  if (frame <= P1_END) {
    const p = frame / P1_END;
    return {
      target: LA,
      altMeters: interpolate(p, [0, 1], [80_000, 9_500_000], {
        easing: Easing.inOut(Easing.cubic),
      }),
      latOffset: interpolate(p, [0, 1], [0.5, 5]),
    };
  }

  // Phase 2: LA → NY
  if (frame <= P2_END) {
    const p = (frame - P1_END) / (P2_END - P1_END);
    const travel = interpolate(p, [0, 1], [0, 1], { easing: Easing.inOut(Easing.cubic) });
    const target = posAlong(routeLANY, travel, distLANY);
    const altMeters = interpolate(p, [0, 0.15, 0.85, 1], [9_500_000, 11_000_000, 11_000_000, 9_500_000], {
      easing: Easing.inOut(Easing.quad),
    });
    return { target, altMeters, latOffset: 8 };
  }

  // Phase 3: hold NY
  if (frame <= P3_END) {
    const p = (frame - P2_END) / (P3_END - P2_END);
    return {
      target: NY,
      altMeters: interpolate(p, [0, 1], [9_500_000, 1_500_000], {
        easing: Easing.inOut(Easing.cubic),
      }),
      latOffset: interpolate(p, [0, 1], [8, 2]),
    };
  }

  // Phase 4: NY → Paris
  if (frame <= P4_END) {
    const p = (frame - P3_END) / (P4_END - P3_END);
    const travel = interpolate(p, [0, 1], [0, 1], { easing: Easing.inOut(Easing.cubic) });
    const target = posAlong(routeNYParis, travel, distNYParis);
    const altMeters = interpolate(p, [0, 0.15, 0.85, 1], [1_500_000, 10_000_000, 10_000_000, 1_500_000], {
      easing: Easing.inOut(Easing.quad),
    });
    return { target, altMeters, latOffset: 7 };
  }

  // Phase 5 + 6: zoom into Paris / Eiffel Tower
  const p = Math.min(1, (frame - P4_END) / (P5_END - P4_END));
  return {
    target: PARIS,
    altMeters: interpolate(p, [0, 1], [1_500_000, 35_000], {
      easing: Easing.inOut(Easing.cubic),
    }),
    latOffset: interpolate(p, [0, 1], [2, 0.02]),
  };
};

// ── Line reveal progress per frame ────────────────────────────────────────────
const getRouteProgress = (frame: number) => {
  const laNYProgress =
    frame <= P1_END
      ? 0
      : frame <= P2_END
      ? interpolate(frame, [P1_END, P2_END], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.inOut(Easing.cubic),
        })
      : 1;

  const nyParisProgress =
    frame <= P3_END
      ? 0
      : frame <= P4_END
      ? interpolate(frame, [P3_END, P4_END], [0, 1], {
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
          easing: Easing.inOut(Easing.cubic),
        })
      : 1;

  return { laNYProgress, nyParisProgress };
};

// ── Component ─────────────────────────────────────────────────────────────────
export const WorldTrip: React.FC = () => {
  const containerRef = useRef<HTMLDivElement>(null);
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const { delayRender, continueRender } = useDelayRender();
  const [map, setMap] = useState<Map | null>(null);
  const [loadHandle] = useState(() => delayRender('Loading map'));

  // Initialize map
  useEffect(() => {
    if (!containerRef.current) return;

    const m = new maplibregl.Map({
      container: containerRef.current,
      style: 'https://demotiles.maplibre.org/style.json',
      center: LA,
      zoom: 10,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      canvasContextAttributes: { preserveDrawingBuffer: true },
    });

    m.on('load', () => {
      // Sources
      m.addSource('route-la-ny', { type: 'geojson', data: partialRoute(routeLANY, 0, distLANY) });
      m.addSource('route-ny-paris', { type: 'geojson', data: partialRoute(routeNYParis, 0, distNYParis) });
      m.addSource('cities', { type: 'geojson', data: cityMarkers });

      // Route layers
      m.addLayer({
        id: 'route-la-ny-line',
        type: 'line',
        source: 'route-la-ny',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#ff4444', 'line-width': 5, 'line-opacity': 0.9 },
      });
      m.addLayer({
        id: 'route-ny-paris-line',
        type: 'line',
        source: 'route-ny-paris',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#4488ff', 'line-width': 5, 'line-opacity': 0.9 },
      });

      // City dots
      m.addLayer({
        id: 'city-dots',
        type: 'circle',
        source: 'cities',
        paint: {
          'circle-color': '#ffffff',
          'circle-radius': 10,
          'circle-stroke-color': '#222222',
          'circle-stroke-width': 3,
        },
      });

      // City labels
      m.addLayer({
        id: 'city-labels',
        type: 'symbol',
        source: 'cities',
        layout: {
          'text-allow-overlap': true,
          'text-anchor': 'top',
          'text-field': ['get', 'name'],
          'text-offset': [0, 1.0],
          'text-size': 26,
          'text-font': ['Open Sans Bold', 'Arial Unicode MS Regular'],
        },
        paint: {
          'text-color': '#111111',
          'text-halo-color': '#ffffff',
          'text-halo-width': 3,
        },
      });

      // Set frame-0 camera
      const { target, altMeters, latOffset } = getCameraState(0, m);
      jumpCamera(m, target, altMeters, latOffset);

      m.once('idle', () => {
        setMap(m);
        continueRender(loadHandle);
      });
    });
  }, [continueRender, loadHandle]);

  // Per-frame update
  useEffect(() => {
    if (!map) return;
    const handle = delayRender(`frame-${frame}`);

    const { laNYProgress, nyParisProgress } = getRouteProgress(frame);
    const { target, altMeters, latOffset } = getCameraState(frame, map);

    (map.getSource('route-la-ny') as GeoJSONSource | undefined)?.setData(
      partialRoute(routeLANY, laNYProgress, distLANY)
    );
    (map.getSource('route-ny-paris') as GeoJSONSource | undefined)?.setData(
      partialRoute(routeNYParis, nyParisProgress, distNYParis)
    );

    jumpCamera(map, target, altMeters, latOffset);
    map.triggerRepaint();
    map.once('idle', () => continueRender(handle));
  }, [continueRender, delayRender, frame, map]);

  return (
    <AbsoluteFill style={{ backgroundColor: '#c8d8e8' }}>
      <div ref={containerRef} style={{ width, height, position: 'absolute' }} />

      {/* 3D Eiffel Tower overlay during Paris phase */}
      {frame >= EIFFEL_START && (
        <EiffelTowerOverlay startFrame={EIFFEL_START} />
      )}
    </AbsoluteFill>
  );
};
