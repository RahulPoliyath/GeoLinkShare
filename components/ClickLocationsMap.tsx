'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as MapLibreType from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  MapPin,
  Crosshair,
  Globe2,
  Copy,
  Check,
  Maximize2,
  Smartphone,
  Monitor,
  Tablet,
  Layers,
  Clock,
  Box,
} from 'lucide-react';
import { useTheme } from './ThemeProvider';
import { copyTextToClipboard, getCountryFlag, getRelativeTime } from '@/lib/utils';

export interface MapClickLocation {
  id: string;
  linkId: string;
  shortCode: string;
  timestamp: string;
  ip: string;
  countryCode: string;
  countryName: string;
  city: string;
  region?: string | null;
  timezone?: string | null;
  referrer: string;
  browser: string;
  os: string;
  device: 'desktop' | 'mobile' | 'tablet';
  geoSource: 'gps' | 'ip';
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  altitudeMeters?: number | null;
  gpsSamplesCount?: number | null;
}

interface ClickLocationsMapProps {
  locations: MapClickLocation[];
  selectedLocationId: string | null;
  onSelectLocation: (id: string) => void;
}

type VectorStyleMode = 'adaptive' | 'liberty' | 'fiord' | 'bright';

const OPENFREEMAP_STYLES = {
  liberty: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
  fiord: 'https://tiles.openfreemap.org/styles/fiord',
  bright: 'https://tiles.openfreemap.org/styles/bright',
} as const;

const GPS_ACCURACY_SOURCE_ID = 'xrgeolink-gps-accuracy-source';
const GPS_ACCURACY_FILL_LAYER_ID = 'xrgeolink-gps-accuracy-fill';
const GPS_ACCURACY_LINE_LAYER_ID = 'xrgeolink-gps-accuracy-outline';
const EXTRUSION_LAYER_ID = 'xrgeolink-3d-buildings';

function resolveOpenFreeMapStyleUrl(mode: VectorStyleMode, theme: string): string {
  if (mode === 'liberty') return OPENFREEMAP_STYLES.liberty;
  if (mode === 'fiord') return OPENFREEMAP_STYLES.fiord;
  if (mode === 'bright') return OPENFREEMAP_STYLES.bright;
  return theme === 'dark' ? OPENFREEMAP_STYLES.dark : OPENFREEMAP_STYLES.liberty;
}

function nextStyleMode(current: VectorStyleMode): VectorStyleMode {
  if (current === 'adaptive') return 'liberty';
  if (current === 'liberty') return 'fiord';
  if (current === 'fiord') return 'bright';
  return 'adaptive';
}

function styleLabel(mode: VectorStyleMode): string {
  if (mode === 'liberty') return 'Liberty 3D';
  if (mode === 'fiord') return 'Fiord 3D';
  if (mode === 'bright') return 'Bright 3D';
  return 'Auto 3D';
}

function createAccuracyCircleFeature(
  lng: number,
  lat: number,
  radiusMeters: number,
  id: string
) {
  const steps = 48;
  const earthRadiusMeters = 6378137;
  const latRad = (lat * Math.PI) / 180;
  const angularDistance = Math.max(radiusMeters, 3) / earthRadiusMeters;
  const ring: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const bearing = (i / steps) * 2 * Math.PI;
    const destLat = Math.asin(
      Math.sin(latRad) * Math.cos(angularDistance) +
        Math.cos(latRad) * Math.sin(angularDistance) * Math.cos(bearing)
    );
    const destLng =
      (lng * Math.PI) / 180 +
      Math.atan2(
        Math.sin(bearing) * Math.sin(angularDistance) * Math.cos(latRad),
        Math.cos(angularDistance) - Math.sin(latRad) * Math.sin(destLat)
      );
    ring.push([(destLng * 180) / Math.PI, (destLat * 180) / Math.PI]);
  }

  return {
    type: 'Feature' as const,
    properties: { id },
    geometry: {
      type: 'Polygon' as const,
      coordinates: [ring],
    },
  };
}

function buildSafePopupElement(loc: MapClickLocation): HTMLElement {
  const wrap = document.createElement('div');
  wrap.style.minWidth = '204px';
  wrap.style.fontFamily = 'ui-sans-serif, system-ui, sans-serif';
  wrap.style.fontSize = '12px';
  wrap.style.lineHeight = '1.45';
  wrap.style.color = '#0f172a';
  wrap.style.padding = '2px 0';

  const header = document.createElement('div');
  header.style.fontWeight = '700';
  header.style.marginBottom = '4px';
  header.style.display = 'flex';
  header.style.alignItems = 'center';
  header.style.justifyContent = 'space-between';
  header.style.gap = '8px';

  const codeSpan = document.createElement('span');
  codeSpan.style.fontFamily = 'ui-monospace, monospace';
  codeSpan.style.color = '#4f46e5';
  codeSpan.textContent = `/r/${loc.shortCode}`;
  header.appendChild(codeSpan);

  const sourceSpan = document.createElement('span');
  sourceSpan.style.fontSize = '10px';
  sourceSpan.style.fontWeight = '600';
  sourceSpan.style.color = loc.geoSource === 'gps' ? '#059669' : '#0284c7';
  sourceSpan.textContent =
    loc.geoSource === 'gps' && loc.accuracyMeters != null
      ? `GPS ±${loc.accuracyMeters.toFixed(2)}m`
      : 'IP City';
  header.appendChild(sourceSpan);
  wrap.appendChild(header);

  const place = document.createElement('div');
  place.style.fontWeight = '600';
  place.textContent = `${loc.city}${loc.region ? `, ${loc.region}` : ''}, ${loc.countryName}`;
  wrap.appendChild(place);

  const coords = document.createElement('div');
  coords.style.fontFamily = 'ui-monospace, monospace';
  coords.style.fontSize = '11px';
  coords.style.color = '#475569';
  coords.style.marginTop = '2px';
  const decimals = loc.geoSource === 'gps' ? 7 : 4;
  coords.textContent = `${loc.latitude.toFixed(decimals)}, ${loc.longitude.toFixed(decimals)}`;
  wrap.appendChild(coords);

  const meta = document.createElement('div');
  meta.style.fontSize = '11px';
  meta.style.color = '#64748b';
  meta.style.marginTop = '4px';
  meta.textContent = `${loc.device} · ${loc.browser} / ${loc.os} · ${loc.ip}`;
  wrap.appendChild(meta);

  return wrap;
}

export function ClickLocationsMap({
  locations,
  selectedLocationId,
  onSelectLocation,
}: ClickLocationsMapProps) {
  const { theme } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreType.Map | null>(null);
  const maplibreglRef = useRef<typeof MapLibreType | null>(null);
  const markerMapRef = useRef<Map<string, MapLibreType.Marker>>(new Map());
  const popupMapRef = useRef<Map<string, MapLibreType.Popup>>(new Map());
  const lastAutoFittedKeyRef = useRef<string>('');
  const appliedStyleUrlRef = useRef<string>('');
  const onSelectRef = useRef(onSelectLocation);
  useEffect(() => {
    onSelectRef.current = onSelectLocation;
  }, [onSelectLocation]);

  const [sourceFilter, setSourceFilter] = useState<'all' | 'gps' | 'ip'>('all');
  const [styleMode, setStyleMode] = useState<VectorStyleMode>('adaptive');
  const [is3DMode, setIs3DMode] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [copiedCoords, setCopiedCoords] = useState(false);

  const is3DRef = useRef(is3DMode);
  useEffect(() => {
    is3DRef.current = is3DMode;
  }, [is3DMode]);

  const isDarkSurface = useMemo(() => {
    if (styleMode === 'fiord') return true;
    if (styleMode === 'liberty' || styleMode === 'bright') return false;
    return theme === 'dark';
  }, [styleMode, theme]);

  const isDarkSurfaceRef = useRef(isDarkSurface);
  useEffect(() => {
    isDarkSurfaceRef.current = isDarkSurface;
  }, [isDarkSurface]);

  const filteredLocations = useMemo(() => {
    if (sourceFilter === 'all') return locations;
    return locations.filter((l) => l.geoSource === sourceFilter);
  }, [locations, sourceFilter]);

  const activeLocation = useMemo(() => {
    if (filteredLocations.length === 0) return null;
    if (selectedLocationId) {
      const found = filteredLocations.find((l) => l.id === selectedLocationId);
      if (found) return found;
    }
    return filteredLocations[0];
  }, [filteredLocations, selectedLocationId]);

  const gpsCount = useMemo(
    () => locations.filter((l) => l.geoSource === 'gps').length,
    [locations]
  );
  const ipCount = useMemo(
    () => locations.filter((l) => l.geoSource === 'ip').length,
    [locations]
  );

  // Slightly fan overlapping IP city markers so every click pin remains selectable
  const plottedLocations = useMemo(() => {
    const coordBucketCounts = new Map<string, number>();
    return filteredLocations.map((loc) => {
      const bucketKey = `${loc.latitude.toFixed(4)},${loc.longitude.toFixed(4)}`;
      const index = coordBucketCounts.get(bucketKey) || 0;
      coordBucketCounts.set(bucketKey, index + 1);

      if (index === 0 || loc.geoSource === 'gps') {
        return { loc, plotLat: loc.latitude, plotLng: loc.longitude };
      }

      const angle = (index * 137.5 * Math.PI) / 180;
      const radiusDeg = 0.0028 * Math.sqrt(index);
      return {
        loc,
        plotLat: loc.latitude + Math.sin(angle) * radiusDeg,
        plotLng: loc.longitude + Math.cos(angle) * radiusDeg,
      };
    });
  }, [filteredLocations]);

  const accuracyGeoJson = useMemo(() => {
    const features = plottedLocations
      .filter(
        ({ loc }) =>
          loc.geoSource === 'gps' && loc.accuracyMeters != null && loc.accuracyMeters > 0
      )
      .map(({ loc, plotLat, plotLng }) =>
        createAccuracyCircleFeature(plotLng, plotLat, loc.accuracyMeters || 5, loc.id)
      );

    return {
      type: 'FeatureCollection' as const,
      features,
    };
  }, [plottedLocations]);

  const accuracyGeoJsonRef = useRef(accuracyGeoJson);
  useEffect(() => {
    accuracyGeoJsonRef.current = accuracyGeoJson;
  }, [accuracyGeoJson]);

  const sync3DBuildingsAndAccuracyLayer = useCallback((map: MapLibreType.Map) => {
    try {
      if (!map.getStyle()) return;
      // Ensure 3D fill-extrusion buildings are enabled across all OpenFreeMap styles
      const hasNative3D = Boolean(map.getLayer('building-3d'));
      if (!hasNative3D && map.getSource('openmaptiles') && !map.getLayer(EXTRUSION_LAYER_ID)) {
        const layers = map.getStyle()?.layers || [];
        const labelLayerId = layers.find(
          (layer) =>
            layer.type === 'symbol' &&
            Boolean((layer.layout as Record<string, unknown> | undefined)?.['text-field'])
        )?.id;

        const dark = isDarkSurfaceRef.current;
        map.addLayer(
          {
            id: EXTRUSION_LAYER_ID,
            source: 'openmaptiles',
            'source-layer': 'building',
            type: 'fill-extrusion',
            minzoom: 13.5,
            paint: {
              'fill-extrusion-color': dark ? '#1e293b' : '#cbd5e1',
              'fill-extrusion-height': [
                'interpolate',
                ['linear'],
                ['zoom'],
                13.5,
                0,
                14.5,
                ['coalesce', ['get', 'render_height'], 12],
              ],
              'fill-extrusion-base': [
                'interpolate',
                ['linear'],
                ['zoom'],
                13.5,
                0,
                14.5,
                ['coalesce', ['get', 'render_min_height'], 0],
              ],
              'fill-extrusion-opacity': dark ? 0.78 : 0.72,
            },
          },
          labelLayerId
        );
      }

      // Ensure true-meter GPS accuracy polygon layer exists and stays updated
      const existingSource = map.getSource(GPS_ACCURACY_SOURCE_ID) as
        | MapLibreType.GeoJSONSource
        | undefined;
      if (existingSource) {
        existingSource.setData(accuracyGeoJsonRef.current);
      } else {
        map.addSource(GPS_ACCURACY_SOURCE_ID, {
          type: 'geojson',
          data: accuracyGeoJsonRef.current,
        });
        map.addLayer({
          id: GPS_ACCURACY_FILL_LAYER_ID,
          type: 'fill',
          source: GPS_ACCURACY_SOURCE_ID,
          paint: {
            'fill-color': '#10b981',
            'fill-opacity': 0.16,
          },
        });
        map.addLayer({
          id: GPS_ACCURACY_LINE_LAYER_ID,
          type: 'line',
          source: GPS_ACCURACY_SOURCE_ID,
          paint: {
            'line-color': '#10b981',
            'line-width': 1.75,
            'line-opacity': 0.85,
          },
        });
      }
    } catch {
      // Style may still be transitioning; next style.load handles attachment cleanly
    }
  }, []);

  // Initialize MapLibre GL + OpenFreeMap 3D Vector instance once on client mount
  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    const markerMap = markerMapRef.current;
    const popupMap = popupMapRef.current;
    const initialStyle = resolveOpenFreeMapStyleUrl('adaptive', theme);

    const handleViewportResize = () => {
      try {
        mapRef.current?.resize();
      } catch {
        // Ignore resize calls before style ready
      }
    };

    async function initMap() {
      if (!containerRef.current || mapRef.current) return;
      try {
        const mod = await import('maplibre-gl');
        const maplibregl = (
          'default' in mod && mod.default
            ? (mod as unknown as { default: typeof MapLibreType }).default
            : mod
        ) as typeof MapLibreType;
        if (cancelled || !containerRef.current) return;

        maplibreglRef.current = maplibregl;
        appliedStyleUrlRef.current = initialStyle;

        if (typeof maplibregl.setWorkerUrl === 'function' && typeof window !== 'undefined') {
          maplibregl.setWorkerUrl(
            `${window.location.origin}/vendor/maplibre-gl-worker.js?v=6.19.0`
          );
        }

        const map = new maplibregl.Map({
          container: containerRef.current,
          style: initialStyle,
          center: [10, 20],
          zoom: 1.75,
          pitch: 36,
          bearing: 0,
          maxPitch: 70,
          minZoom: 1.2,
          maxZoom: 19,
          attributionControl: { compact: true },
        });

        map.addControl(
          new maplibregl.NavigationControl({
            visualizePitch: true,
            showCompass: true,
            showZoom: true,
          }),
          'top-right'
        );

        map.on('style.load', () => {
          sync3DBuildingsAndAccuracyLayer(map);
        });

        map.on('load', () => {
          if (cancelled) return;
          sync3DBuildingsAndAccuracyLayer(map);
          map.resize();
          setMapReady(true);
        });

        map.on('error', (e: { error?: { message?: string } }) => {
          const msg = e?.error?.message || '';
          if (/webgl/i.test(msg)) {
            setMapError('WebGL is unavailable in this browser environment to render 3D vector maps.');
          } else if (/worker/i.test(msg)) {
            setMapError('Map tile worker could not be initialized in this browser environment.');
          }
        });

        mapRef.current = map;

        if (containerRef.current && typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(handleViewportResize);
          resizeObserver.observe(containerRef.current);
        }
        window.addEventListener('orientationchange', handleViewportResize);
      } catch (err) {
        if (!cancelled) {
          setMapError(
            err instanceof Error
              ? err.message
              : 'Unable to initialize 3D WebGL vector map engine.'
          );
        }
      }
    }

    initMap();

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      window.removeEventListener('orientationchange', handleViewportResize);
      markerMap.forEach((m) => m.remove());
      markerMap.clear();
      popupMap.forEach((p) => p.remove());
      popupMap.clear();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // Initial theme only used on boot; dynamic theme switching handled below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sync3DBuildingsAndAccuracyLayer]);

  // Switch OpenFreeMap vector style when theme or styleMode changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const nextUrl = resolveOpenFreeMapStyleUrl(styleMode, theme);
    if (appliedStyleUrlRef.current === nextUrl) return;
    appliedStyleUrlRef.current = nextUrl;
    map.setStyle(nextUrl);
  }, [theme, styleMode, mapReady]);

  // Smoothly animate 3D pitch vs top-down 2D view
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    map.easeTo({
      pitch: is3DMode ? 50 : 0,
      bearing: is3DMode ? -14 : 0,
      duration: 650,
    });
  }, [is3DMode, mapReady]);

  // Render DOM pins, popups, GPS accuracy circles, and fit initial bounds
  useEffect(() => {
    const map = mapRef.current;
    const maplibregl = maplibreglRef.current;
    if (!map || !maplibregl || !mapReady) return;

    // Update GPS accuracy polygon GeoJSON source
    const accuracySource = map.getSource(GPS_ACCURACY_SOURCE_ID) as
      | MapLibreType.GeoJSONSource
      | undefined;
    if (accuracySource) {
      accuracySource.setData(accuracyGeoJson);
    } else {
      sync3DBuildingsAndAccuracyLayer(map);
    }

    // Rebuild markers cleanly
    markerMapRef.current.forEach((m) => m.remove());
    markerMapRef.current.clear();
    popupMapRef.current.forEach((p) => p.remove());
    popupMapRef.current.clear();

    const bounds = new maplibregl.LngLatBounds();

    for (const { loc, plotLat, plotLng } of plottedLocations) {
      const isSelected = activeLocation?.id === loc.id;
      const isGps = loc.geoSource === 'gps';
      const ringColor = isGps ? '#10b981' : '#0ea5e9';
      const coreColor = isSelected ? '#4f46e5' : isGps ? '#059669' : '#0284c7';
      const size = isSelected ? 22 : 16;

      const el = document.createElement('button');
      el.type = 'button';
      el.ariaLabel = `${loc.city}, ${loc.countryName} (${loc.shortCode})`;
      el.style.width = `${size}px`;
      el.style.height = `${size}px`;
      el.style.borderRadius = '9999px';
      el.style.background = coreColor;
      el.style.border = '2.5px solid #ffffff';
      el.style.boxShadow = `0 0 0 ${isSelected ? 5 : 3}px ${ringColor}48, 0 6px 16px rgba(15, 23, 42, 0.45)`;
      el.style.cursor = 'pointer';
      el.style.padding = '0';
      el.style.outline = 'none';
      el.style.transition = 'transform 160ms ease, box-shadow 160ms ease';

      const popup = new maplibregl.Popup({
        offset: 16,
        closeButton: true,
        maxWidth: '280px',
      }).setDOMContent(buildSafePopupElement(loc));

      const marker = new maplibregl.Marker({ element: el, anchor: 'center' })
        .setLngLat([plotLng, plotLat])
        .setPopup(popup)
        .addTo(map);

      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectRef.current(loc.id);
      });

      markerMapRef.current.set(loc.id, marker);
      popupMapRef.current.set(loc.id, popup);
      bounds.extend([plotLng, plotLat]);
    }

    const boundsKey = plottedLocations.map((p) => p.loc.id).join('|');
    if (plottedLocations.length > 0 && lastAutoFittedKeyRef.current !== boundsKey) {
      lastAutoFittedKeyRef.current = boundsKey;
      if (plottedLocations.length === 1) {
        const only = plottedLocations[0];
        map.jumpTo({
          center: [only.plotLng, only.plotLat],
          zoom: only.loc.geoSource === 'gps' ? 16 : 11,
          pitch: is3DRef.current ? 52 : 0,
          bearing: is3DRef.current ? -14 : 0,
        });
      } else {
        map.fitBounds(bounds, {
          padding: 52,
          maxZoom: 14.5,
          duration: 0,
          pitch: is3DRef.current ? 42 : 0,
        });
      }
    }
  }, [plottedLocations, activeLocation?.id, mapReady, accuracyGeoJson, sync3DBuildingsAndAccuracyLayer]);

  // Smoothly fly camera & open popup when a user selects a specific click row
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !selectedLocationId) return;
    const match = plottedLocations.find((p) => p.loc.id === selectedLocationId);
    if (!match) return;

    const targetZoom =
      match.loc.geoSource === 'gps'
        ? Math.max(map.getZoom(), 16.2)
        : Math.max(map.getZoom(), 11.5);

    map.flyTo({
      center: [match.plotLng, match.plotLat],
      zoom: targetZoom,
      pitch: is3DRef.current ? 54 : 0,
      bearing: is3DRef.current ? -16 : 0,
      duration: 850,
      essential: true,
    });

    const marker = markerMapRef.current.get(match.loc.id);
    if (marker) {
      markerMapRef.current.forEach((other, id) => {
        if (id !== match.loc.id && other.getPopup()?.isOpen()) {
          other.togglePopup();
        }
      });
      if (!marker.getPopup()?.isOpen()) {
        marker.togglePopup();
      }
    }
  }, [selectedLocationId, plottedLocations, mapReady]);

  const handleFitAll = () => {
    const map = mapRef.current;
    const maplibregl = maplibreglRef.current;
    if (!map || !maplibregl || plottedLocations.length === 0) return;

    if (plottedLocations.length === 1) {
      const only = plottedLocations[0];
      map.flyTo({
        center: [only.plotLng, only.plotLat],
        zoom: only.loc.geoSource === 'gps' ? 16 : 11,
        pitch: is3DMode ? 52 : 0,
        bearing: is3DMode ? -14 : 0,
        duration: 750,
        essential: true,
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    plottedLocations.forEach((p) => bounds.extend([p.plotLng, p.plotLat]));
    map.fitBounds(bounds, {
      padding: 52,
      maxZoom: 14.5,
      pitch: is3DMode ? 42 : 0,
      duration: 750,
    });
  };

  const handleCopyActiveCoords = async () => {
    if (!activeLocation) return;
    const decimals = activeLocation.geoSource === 'gps' ? 7 : 4;
    const ok = await copyTextToClipboard(
      `${activeLocation.latitude.toFixed(decimals)}, ${activeLocation.longitude.toFixed(decimals)}`
    );
    if (ok) {
      setCopiedCoords(true);
      setTimeout(() => setCopiedCoords(false), 1800);
    }
  };

  const DeviceIcon =
    activeLocation?.device === 'mobile'
      ? Smartphone
      : activeLocation?.device === 'tablet'
        ? Tablet
        : Monitor;

  return (
    <div className="space-y-4">
      {/* Map Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-white/5 border border-slate-200/80 dark:border-white/10 rounded-xl">
            <button
              type="button"
              onClick={() => setSourceFilter('all')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                sourceFilter === 'all'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              All ({locations.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('gps')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                sourceFilter === 'gps'
                  ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              GPS Exact ({gpsCount})
            </button>
            <button
              type="button"
              onClick={() => setSourceFilter('ip')}
              className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                sourceFilter === 'ip'
                  ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              IP City ({ipCount})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setIs3DMode((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-medium transition-colors whitespace-nowrap ${
              is3DMode
                ? 'border-indigo-500/40 bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20'
                : 'border-slate-200/80 dark:border-white/15 bg-white/75 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-slate-700 dark:text-slate-200'
            }`}
            title="Toggle 3D buildings & camera tilt"
          >
            <Box className="w-3.5 h-3.5" />
            <span>{is3DMode ? '3D Tilt On' : '2D Top-Down'}</span>
          </button>

          <button
            type="button"
            onClick={() => setStyleMode((prev) => nextStyleMode(prev))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-white/15 bg-white/75 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 font-medium transition-colors whitespace-nowrap"
            title="Switch OpenFreeMap 3D Vector Style"
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{styleLabel(styleMode)}</span>
          </button>

          {plottedLocations.length > 0 && (
            <button
              type="button"
              onClick={handleFitAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200/80 dark:border-white/15 bg-white/75 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 text-slate-700 dark:text-slate-200 font-medium transition-colors whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Fit All Pins</span>
            </button>
          )}
        </div>
      </div>

      {/* Map Viewport + Selected Visitor Location Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Interactive MapLibre GL + OpenFreeMap 3D Vector Container */}
        <div className="lg:col-span-2 relative z-0 isolate rounded-2xl overflow-hidden border border-slate-200/80 dark:border-white/15 bg-slate-100 dark:bg-slate-950 min-h-[21.25rem] sm:min-h-[27.5rem]">
          <div ref={containerRef} className="w-full h-[21.25rem] sm:h-[27.5rem]" />

          {mapError && (
            <div className="absolute inset-0 z-[500] flex flex-col items-center justify-center p-6 text-center bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-xs">
              <MapPin className="w-8 h-8 text-amber-500 mb-2" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                3D Vector Map Unavailable
              </p>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mt-1">
                {mapError}
              </p>
            </div>
          )}

          {!mapError && plottedLocations.length === 0 && (
            <div className="absolute inset-0 z-[400] flex flex-col items-center justify-center p-6 text-center bg-slate-50/80 dark:bg-slate-950/70 backdrop-blur-xs pointer-events-none">
              <MapPin className="w-8 h-8 text-indigo-500 mb-2" />
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                No click locations recorded yet
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mt-1">
                When visitors open any of your shortened links, their city or GPS location pin
                will appear automatically on this 3D OpenFreeMap canvas.
              </p>
            </div>
          )}
        </div>

        {/* Selected Visitor Details + Clickable Pin List */}
        <div className="flex flex-col justify-between gap-4 p-4 rounded-2xl bg-white/60 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/10">
          {activeLocation ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/70 dark:border-white/10">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg shrink-0">
                    {getCountryFlag(activeLocation.countryCode)}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400 truncate">
                      /r/{activeLocation.shortCode}
                    </div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {activeLocation.city}
                      {activeLocation.region ? `, ${activeLocation.region}` : ''},{' '}
                      {activeLocation.countryName}
                    </div>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${
                    activeLocation.geoSource === 'gps'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-sky-600 dark:text-sky-400'
                  }`}
                >
                  {activeLocation.geoSource === 'gps' ? (
                    <Crosshair className="w-3.5 h-3.5" />
                  ) : (
                    <Globe2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {activeLocation.geoSource === 'gps' && activeLocation.accuracyMeters != null
                      ? `GPS ±${activeLocation.accuracyMeters.toFixed(2)}m`
                      : 'IP City'}
                  </span>
                </span>
              </div>

              {/* Coordinates + Copy */}
              <div className="p-3 rounded-xl bg-white/75 dark:bg-slate-950/60 border border-slate-200/80 dark:border-white/10 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {activeLocation.geoSource === 'gps'
                      ? 'Verified GNSS Coordinates'
                      : 'Approximate IP Coordinates'}
                  </div>
                  <div className="text-xs font-mono font-semibold text-slate-900 dark:text-white tabular-nums truncate">
                    {activeLocation.latitude.toFixed(activeLocation.geoSource === 'gps' ? 7 : 4)},{' '}
                    {activeLocation.longitude.toFixed(activeLocation.geoSource === 'gps' ? 7 : 4)}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleCopyActiveCoords}
                  className="p-1.5 rounded-lg hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-500 dark:text-slate-400 shrink-0"
                  title="Copy Coordinates"
                >
                  {copiedCoords ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>

              {/* Visitor Metadata Grid */}
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-white/55 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Device &amp; OS</div>
                  <div className="mt-0.5 flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-100 truncate">
                    <DeviceIcon className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    <span className="truncate">
                      {activeLocation.device} · {activeLocation.os}
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/55 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Browser</div>
                  <div className="mt-0.5 font-medium text-slate-800 dark:text-slate-100 truncate">
                    {activeLocation.browser}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/55 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Masked IP</div>
                  <div className="mt-0.5 font-mono tabular-nums text-slate-800 dark:text-slate-100 truncate">
                    {activeLocation.ip}
                  </div>
                </div>

                <div className="p-2.5 rounded-xl bg-white/55 dark:bg-white/[0.03] border border-slate-200/60 dark:border-white/10">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">Clicked</div>
                  <div className="mt-0.5 flex items-center gap-1 font-mono tabular-nums text-slate-800 dark:text-slate-100 truncate">
                    <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate">{getRelativeTime(activeLocation.timestamp)}</span>
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="truncate max-w-full">
                  Source: <span className="text-slate-700 dark:text-slate-200">{activeLocation.referrer}</span>
                </span>
                {activeLocation.timezone && (
                  <span className="font-mono">{activeLocation.timezone}</span>
                )}
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              <MapPin className="w-6 h-6 text-slate-400 mb-1.5" />
              <span>Select a pin on the map to inspect visitor details.</span>
            </div>
          )}

          {/* Quick Pin Switcher List */}
          {plottedLocations.length > 0 && (
            <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                Recent Visitor Pins ({plottedLocations.length})
              </div>
              <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                {plottedLocations.slice(0, 15).map(({ loc }) => {
                  const isSelected = activeLocation?.id === loc.id;
                  return (
                    <button
                      key={loc.id}
                      type="button"
                      onClick={() => onSelectLocation(loc.id)}
                      className={`w-full text-left px-2.5 py-2 rounded-xl text-xs flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-indigo-600/12 dark:bg-indigo-500/20 border border-indigo-500/35 text-slate-900 dark:text-white'
                          : 'hover:bg-slate-200/60 dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300 border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="shrink-0">{getCountryFlag(loc.countryCode)}</span>
                        <span className="truncate font-medium">
                          {loc.city}, {loc.countryCode}
                        </span>
                        <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400 shrink-0">
                          /r/{loc.shortCode}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-mono tabular-nums shrink-0 ${
                          loc.geoSource === 'gps'
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {loc.geoSource === 'gps' && loc.accuracyMeters != null
                          ? `±${loc.accuracyMeters.toFixed(1)}m`
                          : getRelativeTime(loc.timestamp)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <Crosshair className="w-3.5 h-3.5 text-emerald-500" />
          <span>Green pin &amp; circle: Exact visitor GNSS/GPS fix</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <Globe2 className="w-3.5 h-3.5 text-sky-500" />
          <span>Blue pin: Approximate IP city location</span>
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <Box className="w-3.5 h-3.5 text-indigo-500" />
          <span>OpenFreeMap 3D Vector · Right-drag or two-finger tilt to rotate</span>
        </span>
      </div>
    </div>
  );
}
