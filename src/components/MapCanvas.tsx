"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { GeoProjection, geoCircle, geoPath } from "d3-geo";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { HabitatRealm, Language } from "../types/species";
import { getTranslation } from "../lib/i18n";
import {
  GRID_WIDTH,
  decodeRle,
  lonLatToGrid,
  paintGeodesicCircle,
} from "../lib/maskCompression";
import { createRobinsonProjection, lonLatToScreen } from "../lib/projection";
import {
  ViewTransform,
  IDENTITY,
  screenToBase,
  zoomClamped,
  fitBox,
  panBy,
  pinchUpdate,
  clampView,
  composeDelta,
} from "../lib/viewTransform";
import {
  CellGeometry,
  MapPalette,
  buildCellGeometry,
  renderBaseLayer,
  maskBox,
  renderHeatLayer,
  renderMaskLayer,
  renderOutline,
  renderRevealLayer,
  visibleGridBounds,
} from "../lib/mapRenderer";
import { envRamp, ink, map as mapTokens, paint as paintTokens, paper } from "../lib/theme";
import { playPaintTick } from "../lib/sound";
import { trackGameEvent } from "../lib/analytics";
import habitatMasks from "../data/habitat-masks.json";
import worldTopo from "../data/world-110m.json";

type Tool = "brush" | "eraser" | "pan";
type InteractionMode = "idle" | "paint" | "pan" | "pinch";

/** One environmental layer to shade after the reveal, with the packed values its colors span. */
export interface HeatLayer {
  plane: Uint8Array;
  span: [number, number];
}

interface MapCanvasProps {
  /** Changes whenever a new round starts, which returns the map to its start view. */
  roundKey: string;
  realm: HabitatRealm;
  tool: Tool;
  brushRadiusKm: number;
  stayInRealm: boolean;
  userMask: Uint8Array;
  onUpdateMask: (newMask: Uint8Array) => void;
  /** The range itself. Null until the expedition is over. */
  truth: Uint8Array | null;
  habitat: Uint8Array | null;
  sightings: Array<[number, number]>;
  heat: HeatLayer | null;
  lang: Language;
}

const landMask = decodeRle(habitatMasks.land);
const coastMask = decodeRle(habitatMasks.coast);
const seaMask = decodeRle(habitatMasks.sea);
const paintableFor = (realm: HabitatRealm) => (realm === "Marine" ? seaMask : realm === "Coastal" ? coastMask : landMask);

const coordinates = ({ lat, lon }: { lat: number; lon: number }) =>
  `${Math.abs(lat)}°${lat >= 0 ? "N" : "S"} ${Math.abs(lon)}°${lon >= 0 ? "E" : "W"}`;

/** Module-scope so the "used zoom at least once" analytics event fires only
 * once per browser session/page-load, not once per MapCanvas mount (e.g.
 * switching species in unlimited mode remounts state but not the module). */
let hasTrackedZoomThisSession = false;

function getDpr(): number {
  return typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
}

function computeSphereBounds(projection: GeoProjection): [number, number, number, number] {
  const bounds = geoPath(projection).bounds({ type: "Sphere" } as any);
  return [bounds[0][0], bounds[0][1], bounds[1][0], bounds[1][1]];
}

export const MapCanvas: React.FC<MapCanvasProps> = ({
  roundKey,
  realm,
  tool,
  brushRadiusKm,
  stayInRealm,
  userMask,
  onUpdateMask,
  truth,
  habitat,
  sightings,
  heat,
  lang,
}) => {
  const isSolved = truth !== null;
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseLayerRef = useRef<HTMLCanvasElement | null>(null);
  const paintLayerRef = useRef<HTMLCanvasElement | null>(null);

  const cellGeomRef = useRef<CellGeometry | null>(null);
  const baseProjectionRef = useRef<GeoProjection | null>(null);
  const sphereBoundsRef = useRef<[number, number, number, number]>([0, 0, 0, 0]);

  const settledViewRef = useRef<ViewTransform>(IDENTITY);
  const liveViewRef = useRef<ViewTransform>(IDENTITY);

  const strokeMaskRef = useRef<Uint8Array | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const modeRef = useRef<InteractionMode>("idle");
  const panLastRef = useRef<{ x: number; y: number } | null>(null);
  // Previous pointer position (screen/CSS px) during an in-progress paint
  // stroke -- used to interpolate intermediate dabs so fast drags don't
  // leave gaps between sparsely-delivered pointermove samples (issue #2).
  const paintLastRef = useRef<{ x: number; y: number } | null>(null);
  const pinchIdsRef = useRef<[number, number] | null>(null);
  const pinchPrevRef = useRef<[[number, number], [number, number]] | null>(null);
  const hoverLonLatRef = useRef<{ lon: number; lat: number } | null>(null);

  const dimensionsRef = useRef<{ width: number; height: number }>({ width: 900, height: 480 });
  const settleTimerRef = useRef<number | null>(null);
  const rafScheduledRef = useRef(false);
  const resetAnimRef = useRef<number | null>(null);
  const zoomHintTimerRef = useRef<number | null>(null);

  const compositeFrameRef = useRef<() => void>(() => {});
  const runSettleRef = useRef<() => void>(() => {});

  const [interactionMode, setInteractionMode] = useState<InteractionMode>("idle");
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [hoverInfo, setHoverInfo] = useState<{ lon: number; lat: number; status: string } | null>(null);
  const [viewK, setViewK] = useState(1);
  const [showZoomHint, setShowZoomHint] = useState(false);
  const [dimensions, setDimensions] = useState<{ width: number; height: number }>({
    width: 900,
    height: 480,
  });
  dimensionsRef.current = dimensions;

  const palette: MapPalette = useMemo(
    () => ({
      canvasBg: mapTokens.canvasBg,
      ocean: mapTokens.ocean,
      oceanEdge: mapTokens.oceanEdge,
      land: mapTokens.land,
      coast: mapTokens.coast,
      countryLine: mapTokens.countryLine,
      graticule: mapTokens.graticule,
      equator: mapTokens.equator,
      sphereRing: mapTokens.sphereRing,
      brush: paintTokens.brush,
      overlap: paintTokens.overlap,
      overestimate: paintTokens.overestimate,
      missed: paintTokens.missed,
    }),
    []
  );

  // ---------------------------------------------------------------------
  // Layer rendering
  // ---------------------------------------------------------------------

  const renderPaintLayer = useCallback(
    (view: ViewTransform) => {
      const paintLayer = paintLayerRef.current;
      const baseProjection = baseProjectionRef.current;
      const geometry = cellGeomRef.current;
      if (!paintLayer || !baseProjection || !geometry) return;
      const paintCtx = paintLayer.getContext("2d");
      if (!paintCtx) return;

      const { width, height } = dimensionsRef.current;
      const dpr = getDpr();

      paintCtx.setTransform(1, 0, 0, 1, 0, 0);
      paintCtx.clearRect(0, 0, paintLayer.width, paintLayer.height);
      paintCtx.setTransform(dpr * view.k, 0, 0, dpr * view.k, dpr * view.tx, dpr * view.ty);

      const bounds = visibleGridBounds(baseProjection, view, width, height);

      if (truth && heat) {
        renderHeatLayer(paintCtx, heat.plane, heat.span, geometry, envRamp, bounds, dpr, view.k);
        renderOutline(paintCtx, truth, geometry, ink[900], paper.raised, bounds, dpr, view.k);
      } else if (truth) {
        renderRevealLayer(paintCtx, userMask, truth, geometry, palette, bounds, dpr, view.k);
      } else {
        if (habitat) renderMaskLayer(paintCtx, habitat, geometry, paintTokens.habitat, bounds, dpr, view.k);
        const visible = strokeMaskRef.current ?? userMask;
        renderMaskLayer(paintCtx, visible, geometry, palette.brush, bounds, dpr, view.k);
      }
    },
    [truth, heat, habitat, userMask, palette]
  );

  const requestComposite = useCallback(() => {
    if (rafScheduledRef.current) return;
    rafScheduledRef.current = true;
    requestAnimationFrame(() => {
      rafScheduledRef.current = false;
      compositeFrameRef.current();
    });
  }, []);

  const runSettle = useCallback(() => {
    const canvas = canvasRef.current;
    const baseLayer = baseLayerRef.current;
    const baseProjection = baseProjectionRef.current;
    const geometry = cellGeomRef.current;
    if (!canvas || !baseLayer || !baseProjection || !geometry) return;

    const { width, height } = dimensionsRef.current;
    const dpr = getDpr();

    const clamped = clampView(liveViewRef.current, width, height, sphereBoundsRef.current);
    liveViewRef.current = clamped;
    settledViewRef.current = clamped;
    setViewK(clamped.k);

    // Base layer: recreate the projection with the settled view baked into
    // its own scale/translate (rather than relying purely on a ctx
    // transform) so d3's adaptive resampling emits enough vertices for
    // smooth coastlines/graticule curves at high zoom. The ctx here only
    // needs the DPR factor since the zoom is already inside the projection.
    const baseCtx = baseLayer.getContext("2d");
    if (baseCtx) {
      baseCtx.setTransform(1, 0, 0, 1, 0, 0);
      baseCtx.clearRect(0, 0, baseLayer.width, baseLayer.height);
      baseCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const crispProjection = createRobinsonProjection(width, height, null, clamped).projection;
      renderBaseLayer(baseCtx, worldTopo, crispProjection, width, height, dpr, palette);
    }

    // Paint/reveal layer: always drawn from the cached BASE (k=1) cell
    // geometry, placed via a ctx transform carrying the settled view -- see
    // renderPaintLayer.
    renderPaintLayer(clamped);

    requestComposite();
  }, [palette, renderPaintLayer, requestComposite]);
  runSettleRef.current = runSettle;

  const scheduleSettle = useCallback(
    (immediate = false) => {
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = null;
      }
      if (immediate) {
        runSettleRef.current();
        return;
      }
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        runSettleRef.current();
      }, 120);
    },
    []
  );

  const compositeFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const baseLayer = baseLayerRef.current;
    const paintLayer = paintLayerRef.current;
    if (!canvas || !baseLayer || !paintLayer) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = getDpr();
    const { width, height } = dimensionsRef.current;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const delta = composeDelta(liveViewRef.current, settledViewRef.current);
    // The layer canvases are DPR-scaled rasters of the SETTLED view: their
    // physical pixel (u,v) corresponds to settled-CSS-screen coordinate
    // (u/dpr, v/dpr). `delta` maps settled-screen-space to live-screen-space
    // in CSS-pixel units. Composed: destPhysical = delta.k * u + dpr *
    // delta.t -- the scale is dimensionless (dpr cancels between the two
    // already-scaled rasters) while the translate is a CSS-pixel offset
    // that still needs the dpr factor to land in physical-pixel space.
    ctx.setTransform(delta.k, 0, 0, delta.k, dpr * delta.tx, dpr * delta.ty);
    ctx.drawImage(baseLayer, 0, 0);
    ctx.drawImage(paintLayer, 0, 0);

    // Reset to a plain DPR scale for CSS-pixel-unit chrome drawing below.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (sightings.length > 0) {
      const projection = createRobinsonProjection(width, height, null, liveViewRef.current).projection;
      for (const [lon, lat] of sightings) {
        const point = lonLatToScreen(projection, lon, lat);
        if (!point) continue;
        ctx.beginPath();
        ctx.arc(point[0], point[1], 6, 0, 2 * Math.PI);
        ctx.fillStyle = paintTokens.pin;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = paper.raised;
        ctx.stroke();
      }
    }

    const hoverPt = hoverLonLatRef.current;
    const showCursor =
      hoverPt && !isSolved && (tool === "brush" || tool === "eraser") && modeRef.current !== "pinch";
    if (showCursor && hoverPt) {
      const liveProjection = createRobinsonProjection(width, height, null, liveViewRef.current).projection;
      const circle = geoCircle().center([hoverPt.lon, hoverPt.lat]).radius(brushRadiusKm / 111.195)();
      const pathGen = geoPath(liveProjection, ctx);
      ctx.beginPath();
      pathGen(circle as any);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = tool === "eraser" ? paintTokens.eraserPreview : paintTokens.brush;
      ctx.stroke();
    }
  }, [isSolved, tool, brushRadiusKm, sightings]);
  compositeFrameRef.current = compositeFrame;

  // ---------------------------------------------------------------------
  // Resize / setup
  // ---------------------------------------------------------------------

  useEffect(() => {
    const handleResize = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect();
        const width = Math.max(320, Math.floor(rect.width));
        const height = Math.max(200, Math.floor(Math.min(620, Math.max(260, width * 0.52))));
        setDimensions((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
      }
    };
    handleResize();
    const observer = new ResizeObserver(handleResize);
    if (containerRef.current) observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const { width, height } = dimensions;
    const dpr = getDpr();

    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
    }
    if (!baseLayerRef.current) baseLayerRef.current = document.createElement("canvas");
    if (!paintLayerRef.current) paintLayerRef.current = document.createElement("canvas");
    baseLayerRef.current.width = Math.max(1, Math.round(width * dpr));
    baseLayerRef.current.height = Math.max(1, Math.round(height * dpr));
    paintLayerRef.current.width = Math.max(1, Math.round(width * dpr));
    paintLayerRef.current.height = Math.max(1, Math.round(height * dpr));

    const { projection } = createRobinsonProjection(width, height);
    baseProjectionRef.current = projection;
    cellGeomRef.current = buildCellGeometry(projection);
    sphereBoundsRef.current = computeSphereBounds(projection);

    // Preserve the user's zoom/pan across a resize, re-clamped to the new
    // viewport/sphere geometry.
    liveViewRef.current = clampView(liveViewRef.current, width, height, sphereBoundsRef.current);

    runSettle();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dimensions.width, dimensions.height]);

  // External mask-data changes (undo/clear/commit/solve toggle) redraw the
  // paint layer; painting itself calls renderPaintLayer directly and does
  // not depend on this effect.
  useEffect(() => {
    renderPaintLayer(settledViewRef.current);
    requestComposite();
  }, [sightings, renderPaintLayer, requestComposite]);

  // Brush/eraser cursor preview needs to refresh even without pointer
  // movement (e.g. changing brush size from the toolbar while hovering).
  useEffect(() => {
    requestComposite();
  }, [tool, brushRadiusKm, requestComposite]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
      if (zoomHintTimerRef.current !== null) window.clearTimeout(zoomHintTimerRef.current);
      if (resetAnimRef.current !== null) cancelAnimationFrame(resetAnimRef.current);
    };
  }, []);

  // ---------------------------------------------------------------------
  // Zoom helpers
  // ---------------------------------------------------------------------

  const noteZoomUsed = useCallback((k: number) => {
    if (hasTrackedZoomThisSession) return;
    if (Math.abs(k - 1) < 0.001) return;
    hasTrackedZoomThisSession = true;
    trackGameEvent("zoom_used", { k_band: Math.round(k) });
  }, []);

  const zoomByStep = useCallback(
    (factor: number) => {
      const { width, height } = dimensionsRef.current;
      const nextView = zoomClamped(liveViewRef.current, factor, width / 2, height / 2, width, height, sphereBoundsRef.current);
      liveViewRef.current = nextView;
      setViewK(nextView.k);
      requestComposite();
      scheduleSettle();
      noteZoomUsed(nextView.k);
    },
    [requestComposite, scheduleSettle, noteZoomUsed]
  );

  const animateTo = useCallback(
    (target: ViewTransform, duration = 250) => {
      if (resetAnimRef.current !== null) cancelAnimationFrame(resetAnimRef.current);
      resetAnimRef.current = null;
      const start = liveViewRef.current;
      const arrive = () => {
        liveViewRef.current = target;
        setViewK(target.k);
        scheduleSettle(true);
      };
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return arrive();
      const startTime = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, Math.max(0, (now - startTime) / duration));
        const e = 1 - Math.pow(1 - t, 3);
        const mix = (from: number, to: number) => from + (to - from) * e;
        liveViewRef.current = { k: mix(start.k, target.k), tx: mix(start.tx, target.tx), ty: mix(start.ty, target.ty) };
        requestComposite();
        if (t < 1) {
          resetAnimRef.current = requestAnimationFrame(step);
        } else {
          resetAnimRef.current = null;
          arrive();
        }
      };
      resetAnimRef.current = requestAnimationFrame(step);
    },
    [requestComposite, scheduleSettle]
  );

  /** A gesture always wins over a running animation. */
  const stopAnimation = useCallback(() => {
    if (resetAnimRef.current !== null) cancelAnimationFrame(resetAnimRef.current);
    resetAnimRef.current = null;
  }, []);

  const resetView = useCallback(() => animateTo(IDENTITY), [animateTo]);

  // A new round starts from the whole world.
  useEffect(() => {
    stopAnimation();
    strokeMaskRef.current = null;
    modeRef.current = "idle";
    liveViewRef.current = IDENTITY;
    scheduleSettle(true);
  }, [roundKey, scheduleSettle, stopAnimation]);

  // The reveal closes in on the range and the player's own painting.
  useEffect(() => {
    const geometry = cellGeomRef.current;
    if (!truth || !geometry) return;
    const both = new Uint8Array(truth);
    for (let i = 0; i < both.length; i++) if (userMask[i]) both[i] = 1;
    const box = maskBox(both, geometry);
    const { width, height } = dimensionsRef.current;
    if (box) animateTo(fitBox(box, width, height, sphereBoundsRef.current), 900);
    // Only the reveal itself moves the map; later repaints must not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [truth, dimensions.width]);

  // Transient hint nudging the player to zoom in when a very fine brush is
  // selected while still zoomed out.
  useEffect(() => {
    if ((brushRadiusKm === 50 || brushRadiusKm === 100) && viewK < 2.5) {
      setShowZoomHint(true);
      if (zoomHintTimerRef.current !== null) window.clearTimeout(zoomHintTimerRef.current);
      zoomHintTimerRef.current = window.setTimeout(() => {
        zoomHintTimerRef.current = null;
        setShowZoomHint(false);
      }, 2500);
    }
    return () => {
      if (zoomHintTimerRef.current !== null) {
        window.clearTimeout(zoomHintTimerRef.current);
        zoomHintTimerRef.current = null;
      }
    };
    // Deliberately excludes viewK from re-triggering on every zoom tick --
    // only a fresh brush-size selection should surface the hint again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brushRadiusKm]);

  // ---------------------------------------------------------------------
  // Wheel + keyboard (native listeners, stable across renders)
  // ---------------------------------------------------------------------

  const handleWheel = useCallback(
    (e: WheelEvent) => {
      // Fully zoomed out, scrolling on carries the page along instead of trapping it.
      if (e.deltaY > 0 && !e.ctrlKey && liveViewRef.current.k <= 1.001) return;
      e.preventDefault();
      stopAnimation();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const { width, height } = dimensionsRef.current;
      const x = (e.clientX - rect.left) * (width / rect.width);
      const y = (e.clientY - rect.top) * (height / rect.height);

      // ctrlKey marks a trackpad pinch-zoom gesture on most browsers, which
      // reports much larger deltaY per physical gesture than wheel spin.
      const sensitivity = e.ctrlKey ? 0.02 : 0.0025;
      const factor = Math.pow(2, -e.deltaY * sensitivity);
      const nextView = zoomClamped(liveViewRef.current, factor, x, y, width, height, sphereBoundsRef.current);
      liveViewRef.current = nextView;
      setViewK(nextView.k);
      requestComposite();
      scheduleSettle();
      noteZoomUsed(nextView.k);
    },
    [requestComposite, scheduleSettle, noteZoomUsed, stopAnimation]
  );
  const handleWheelRef = useRef(handleWheel);
  handleWheelRef.current = handleWheel;

  useEffect(() => {
    // ROOT CAUSE (issue #1): this listener used to be attached to the bare
    // <canvas> element. The zoom chrome (+/-/reset buttons) and the other
    // status/legend chips are absolutely-positioned SIBLINGS of the canvas
    // that overlap large parts of the map card and, unlike the purely
    // decorative chips, cannot be pointer-events-none because their buttons
    // need to receive clicks. A wheel gesture whose cursor is over any of
    // that overlay chrome fires with `target` = that overlay div, not the
    // canvas -- so a listener bound only to the canvas never runs and
    // preventDefault() is never called for those events, letting the
    // browser fall through to its native page-scroll while the events that
    // *did* land on bare canvas still zoomed (hence "zoomed AND scrolled").
    // Binding to the outer card container -- an ancestor of the canvas and
    // every piece of overlay chrome -- guarantees the listener sees every
    // wheel event that occurs anywhere over the map card, so it can always
    // preventDefault() the page scroll while still zooming.
    const container = containerRef.current;
    if (!container) return;
    const wheelListener = (e: WheelEvent) => handleWheelRef.current(e);
    const preventGesture = (e: Event) => e.preventDefault();
    container.addEventListener("wheel", wheelListener, { passive: false });
    container.addEventListener("gesturestart", preventGesture as EventListener);
    container.addEventListener("gesturechange", preventGesture as EventListener);
    container.addEventListener("gestureend", preventGesture as EventListener);
    return () => {
      container.removeEventListener("wheel", wheelListener);
      container.removeEventListener("gesturestart", preventGesture as EventListener);
      container.removeEventListener("gesturechange", preventGesture as EventListener);
      container.removeEventListener("gestureend", preventGesture as EventListener);
    };
  }, []);

  const moveCursorRef = useRef<(key: string, degrees: number) => void>(() => {});
  const paintAtCursorRef = useRef<() => void>(() => {});

  const handleKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (typing) return;

      if (e.code === "Space" && !e.repeat && target?.tagName !== "BUTTON") {
        setSpaceHeld(true);
      }

      if (document.activeElement !== canvasRef.current) return;

      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        zoomByStep(1.4);
      } else if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        zoomByStep(1 / 1.4);
      } else if (e.key === "0") {
        e.preventDefault();
        resetView();
      } else if (e.key.startsWith("Arrow")) {
        e.preventDefault();
        moveCursorRef.current(e.key, e.shiftKey ? 10 : 2);
      } else if (e.key === "Enter") {
        e.preventDefault();
        paintAtCursorRef.current();
      } else if (e.code === "Space") {
        e.preventDefault();
      }
    },
    [zoomByStep, resetView]
  );
  const handleKeyDownRef = useRef(handleKeyDown);
  handleKeyDownRef.current = handleKeyDown;

  const handleKeyUp = useCallback((e: KeyboardEvent) => {
    if (e.code === "Space") setSpaceHeld(false);
  }, []);
  const handleKeyUpRef = useRef(handleKeyUp);
  handleKeyUpRef.current = handleKeyUp;

  useEffect(() => {
    const downListener = (e: KeyboardEvent) => handleKeyDownRef.current(e);
    const upListener = (e: KeyboardEvent) => handleKeyUpRef.current(e);
    window.addEventListener("keydown", downListener);
    window.addEventListener("keyup", upListener);
    return () => {
      window.removeEventListener("keydown", downListener);
      window.removeEventListener("keyup", upListener);
    };
  }, []);

  // ---------------------------------------------------------------------
  // Pointer gesture state machine: idle | paint | pan | pinch
  // ---------------------------------------------------------------------

  const getCanvasLocalPoint = useCallback((e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const canvas = canvasRef.current;
    if (!canvas) return [0, 0];
    const rect = canvas.getBoundingClientRect();
    const { width, height } = dimensionsRef.current;
    const x = (e.clientX - rect.left) * (width / rect.width);
    const y = (e.clientY - rect.top) * (height / rect.height);
    return [x, y];
  }, []);

  const computeHoverInfo = useCallback(
    (x: number, y: number): { lon: number; lat: number; status: string } | null => {
      const baseProjection = baseProjectionRef.current;
      if (!baseProjection || !baseProjection.invert) return null;
      const [bx, by] = screenToBase(liveViewRef.current, x, y);
      let inv: [number, number] | null;
      try {
        const result = baseProjection.invert([bx, by]);
        inv = result ? [result[0], result[1]] : null;
      } catch {
        inv = null;
      }
      if (!inv || !isFinite(inv[0]) || !isFinite(inv[1])) return null;
      const [lon, lat] = inv;
      if (lat < -90.001 || lat > 90.001) return null;

      const [gx, gy] = lonLatToGrid(lon, lat);
      const idx = gy * GRID_WIDTH + gx;

      let statusKey: "landLabel" | "oceanLabel" | "hoverHit" | "hoverOver" | "hoverMissed" =
        landMask[idx] === 1 ? "landLabel" : "oceanLabel";
      if (truth) {
        const u = userMask[idx] === 1;
        const g = truth[idx] === 1;
        if (u && g) statusKey = "hoverHit";
        else if (u && !g) statusKey = "hoverOver";
        else if (!u && g) statusKey = "hoverMissed";
      }

      return {
        lon: Math.round(lon * 10) / 10,
        lat: Math.round(lat * 10) / 10,
        status: getTranslation(lang, statusKey),
      };
    },
    [truth, userMask, lang]
  );

  const paintAt = useCallback(
    (x: number, y: number) => {
      const baseProjection = baseProjectionRef.current;
      const strokeMask = strokeMaskRef.current;
      if (!baseProjection || !baseProjection.invert || !strokeMask) return;
      const [bx, by] = screenToBase(liveViewRef.current, x, y);
      let inv: [number, number] | null;
      try {
        const result = baseProjection.invert([bx, by]);
        inv = result ? [result[0], result[1]] : null;
      } catch {
        inv = null;
      }
      if (!inv) return;
      const [lon, lat] = inv;
      const paintVal = tool === "brush" ? 1 : 0;
      paintGeodesicCircle(
        strokeMask,
        lon,
        lat,
        brushRadiusKm,
        paintVal,
        paintableFor(realm),
        stayInRealm
      );
    },
    [tool, brushRadiusKm, stayInRealm, realm]
  );

  /**
   * Rough on-screen (CSS px) radius the brush currently covers near
   * (lon, lat), used only to size the interpolation step below -- not for
   * painting itself. Projects a brushRadiusKm-sized offset through the
   * fixed base (k=1) projection, then scales by the live zoom so the
   * estimate tracks the current view.
   */
  const estimateBrushScreenPx = useCallback(
    (lon: number, lat: number): number => {
      const baseProjection = baseProjectionRef.current;
      const k = liveViewRef.current.k;
      const fallback = Math.max(4, (brushRadiusKm / 25) * k);
      if (!baseProjection) return fallback;
      const degOffset = brushRadiusKm / 111.195;
      const latB = Math.max(-89.9, Math.min(89.9, lat + degOffset));
      const p0 = lonLatToScreen(baseProjection, lon, lat);
      const p1 = lonLatToScreen(baseProjection, lon, latB);
      if (!p0 || !p1) return fallback;
      const baseDist = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      return Math.max(2, baseDist * k);
    },
    [brushRadiusKm]
  );

  // Keyboard play: arrows move the brush over the map, Enter paints.
  moveCursorRef.current = (key, degrees) => {
    const from = hoverLonLatRef.current ?? { lon: 0, lat: 20 };
    const step = Math.max(1, degrees / Math.sqrt(liveViewRef.current.k));
    const lon = from.lon + (key === "ArrowRight" ? step : key === "ArrowLeft" ? -step : 0);
    const lat = from.lat + (key === "ArrowUp" ? step : key === "ArrowDown" ? -step : 0);
    const next = { lon: ((lon + 540) % 360) - 180, lat: Math.max(-89, Math.min(89, lat)) };
    const base = baseProjectionRef.current && lonLatToScreen(baseProjectionRef.current, next.lon, next.lat);
    if (!base) return;
    const { width, height } = dimensionsRef.current;
    const { k, tx, ty } = liveViewRef.current;
    const x = base[0] * k + tx;
    const y = base[1] * k + ty;
    const margin = 40;
    if (x < margin || x > width - margin || y < margin || y > height - margin) {
      liveViewRef.current = clampView(panBy(liveViewRef.current, width / 2 - x, height / 2 - y), width, height, sphereBoundsRef.current);
      scheduleSettle();
    }
    hoverLonLatRef.current = next;
    const view = liveViewRef.current;
    setHoverInfo(computeHoverInfo(base[0] * view.k + view.tx, base[1] * view.k + view.ty));
    requestComposite();
  };
  paintAtCursorRef.current = () => {
    const cursor = hoverLonLatRef.current;
    if (!cursor || isSolved || tool === "pan") return;
    const next = new Uint8Array(userMask);
    paintGeodesicCircle(next, cursor.lon, cursor.lat, brushRadiusKm, tool === "brush" ? 1 : 0, paintableFor(realm), stayInRealm);
    playPaintTick();
    onUpdateMask(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    stopAnimation();
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    const [x, y] = getCanvasLocalPoint(e);
    pointersRef.current.set(e.pointerId, { x, y });

    if (pointersRef.current.size >= 2) {
      // A second finger landing mid-stroke discards the in-progress paint
      // (no commit, no undo entry) and switches to pinch.
      if (modeRef.current === "paint") {
        strokeMaskRef.current = null;
        paintLastRef.current = null;
        renderPaintLayer(settledViewRef.current);
      }
      const ids = Array.from(pointersRef.current.keys()).slice(0, 2) as [number, number];
      const p0 = pointersRef.current.get(ids[0])!;
      const p1 = pointersRef.current.get(ids[1])!;
      pinchIdsRef.current = ids;
      pinchPrevRef.current = [
        [p0.x, p0.y],
        [p1.x, p1.y],
      ];
      modeRef.current = "pinch";
      setInteractionMode("pinch");
      requestComposite();
      return;
    }

    const wantsPan = isSolved || tool === "pan" || e.button === 1 || spaceHeld;
    if (wantsPan) {
      modeRef.current = "pan";
      setInteractionMode("pan");
      panLastRef.current = { x, y };
      return;
    }

    if (!isSolved && (tool === "brush" || tool === "eraser")) {
      modeRef.current = "paint";
      setInteractionMode("paint");
      strokeMaskRef.current = new Uint8Array(userMask);
      paintAt(x, y);
      paintLastRef.current = { x, y };
      renderPaintLayer(settledViewRef.current);
      requestComposite();
      playPaintTick();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const [x, y] = getCanvasLocalPoint(e);
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x, y });
    }

    const hover = computeHoverInfo(x, y);
    setHoverInfo(hover);
    hoverLonLatRef.current = hover ? { lon: hover.lon, lat: hover.lat } : null;

    const { width, height } = dimensionsRef.current;

    switch (modeRef.current) {
      case "paint": {
        // Pointer events arrive sparsely during a fast drag (the browser
        // coalesces/throttles pointermove), which used to leave visible
        // gaps between dabs -- a quick swipe painted a few disconnected
        // circles instead of a continuous stroke. Fix: interpolate in
        // SCREEN space between the previous and current pointer position
        // (sidesteps antimeridian wraparound, which a naive lon/lat lerp
        // would get wrong) and paint an intermediate dab every ~0.4 brush
        // radii so consecutive dabs always overlap.
        const last = paintLastRef.current;
        if (last && hover) {
          const dx = x - last.x;
          const dy = y - last.y;
          const dist = Math.hypot(dx, dy);
          const step = Math.max(2, estimateBrushScreenPx(hover.lon, hover.lat) * 0.4);
          if (dist > step) {
            const steps = Math.ceil(dist / step);
            for (let i = 1; i < steps; i++) {
              const t = i / steps;
              paintAt(last.x + dx * t, last.y + dy * t);
            }
          }
        }
        paintAt(x, y);
        paintLastRef.current = { x, y };
        renderPaintLayer(settledViewRef.current);
        requestComposite();
        break;
      }
      case "pan": {
        const last = panLastRef.current;
        if (last) {
          const dx = x - last.x;
          const dy = y - last.y;
          liveViewRef.current = clampView(
            panBy(liveViewRef.current, dx, dy),
            width,
            height,
            sphereBoundsRef.current
          );
          panLastRef.current = { x, y };
          requestComposite();
          scheduleSettle();
        }
        break;
      }
      case "pinch": {
        const ids = pinchIdsRef.current;
        const prev = pinchPrevRef.current;
        if (ids && prev && pointersRef.current.has(ids[0]) && pointersRef.current.has(ids[1])) {
          const p0 = pointersRef.current.get(ids[0])!;
          const p1 = pointersRef.current.get(ids[1])!;
          const next: [[number, number], [number, number]] = [
            [p0.x, p0.y],
            [p1.x, p1.y],
          ];
          const updated = clampView(pinchUpdate(liveViewRef.current, prev, next), width, height, sphereBoundsRef.current);
          liveViewRef.current = updated;
          pinchPrevRef.current = next;
          setViewK(updated.k);
          requestComposite();
          scheduleSettle();
          noteZoomUsed(updated.k);
        }
        break;
      }
      default:
        requestComposite();
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(e.pointerId);
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}

    if (modeRef.current === "paint") {
      if (pointersRef.current.size === 0) {
        const completed = strokeMaskRef.current;
        strokeMaskRef.current = null;
        paintLastRef.current = null;
        modeRef.current = "idle";
        setInteractionMode("idle");
        if (completed) onUpdateMask(completed);
      }
      return;
    }

    if (modeRef.current === "pan") {
      if (pointersRef.current.size === 0) {
        modeRef.current = "idle";
        setInteractionMode("idle");
        panLastRef.current = null;
        scheduleSettle();
      }
      return;
    }

    if (modeRef.current === "pinch" && pointersRef.current.size < 2) {
      modeRef.current = "idle";
      setInteractionMode("idle");
      pinchIdsRef.current = null;
      pinchPrevRef.current = null;
      scheduleSettle();
    }
  };

  const handlePointerLeave = () => {
    setHoverInfo(null);
    hoverLonLatRef.current = null;
    requestComposite();
  };

  // ---------------------------------------------------------------------
  // Derived UI state
  // ---------------------------------------------------------------------

  const showResetButton = viewK > 1.01;

  let cursorStyle: string;
  if (interactionMode === "pan") cursorStyle = "grabbing";
  else if (interactionMode === "pinch") cursorStyle = "default";
  else if (isSolved || tool === "pan" || spaceHeld) cursorStyle = "grab";
  else if (tool === "eraser") cursorStyle = "cell";
  else cursorStyle = "crosshair";

  const ariaLabel = getTranslation(lang, isSolved ? "mapResult" : "mapKeys");

  return (
    <div
      ref={containerRef}
      className="relative w-full overflow-hidden rounded-lg border border-rule-strong bg-paper-raised shadow-paper"
    >
      {/* Transient low-zoom fine-brush hint */}
      {showZoomHint && (
        <div className="absolute top-3 left-1/2 z-10 -translate-x-1/2 rounded-md border border-rule bg-paper-raised/92 px-3 py-1.5 text-[12px] font-medium text-ink-700 shadow-paper pointer-events-none">
          {getTranslation(lang, "zoomHint")}
        </div>
      )}

      {/* Hover Coordinates & Diagnostic Tag */}
      {hoverInfo && (
        <div className="absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-5rem)] items-center gap-2 whitespace-nowrap rounded-md bg-paper-raised/90 border border-rule px-2.5 py-1 text-[12px] font-mono text-ink-500 backdrop-blur-sm pointer-events-none overflow-hidden">
          <span>
            {coordinates(hoverInfo)}
          </span>
          <span className="text-rule-strong">·</span>
          <span className="truncate font-sans font-medium text-ink-700">{hoverInfo.status}</span>
        </div>
      )}

      {/* Announces keyboard cursor moves */}
      <div aria-live="polite" className="sr-only">
        {hoverInfo ? `${coordinates(hoverInfo)}: ${hoverInfo.status}` : ""}
      </div>

      {/* Zoom chrome: a row in the map's bottom margin on phones,
          a column on wider screens. */}
      <div className="absolute bottom-1.5 right-1.5 z-10 flex flex-row items-center gap-1 sm:bottom-3 sm:right-3 sm:flex-col">
        {viewK > 1.01 && (
          <span className="rounded-md border border-rule bg-paper-raised/95 px-2 py-1 text-[12px] font-mono text-ink-700 shadow-paper">
            {(Math.round(viewK * 10) / 10).toFixed(1)}×
          </span>
        )}
        {showResetButton && (
          <button
            type="button"
            onClick={resetView}
            aria-label={getTranslation(lang, "resetView")}
            title={getTranslation(lang, "resetView")}
            className="flex h-10 w-10 items-center justify-center rounded-md border border-rule bg-paper-raised/95 text-ink-700 shadow-paper transition-colors hover:bg-paper-raised hover:text-ink-900"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => zoomByStep(1.6)}
          aria-label={getTranslation(lang, "zoomIn")}
          title={getTranslation(lang, "zoomIn")}
          className="flex h-10 w-10 items-center justify-center rounded-md border border-rule bg-paper-raised/95 text-ink-700 shadow-paper transition-colors hover:bg-paper-raised hover:text-ink-900"
        >
          <Plus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => zoomByStep(1 / 1.6)}
          aria-label={getTranslation(lang, "zoomOut")}
          title={getTranslation(lang, "zoomOut")}
          className="flex h-10 w-10 items-center justify-center rounded-md border border-rule bg-paper-raised/95 text-ink-700 shadow-paper transition-colors hover:bg-paper-raised hover:text-ink-900"
        >
          <Minus className="h-4 w-4" />
        </button>
      </div>

      {/* Canvas Element */}
      <canvas
        ref={canvasRef}
        role="application"
        aria-label={ariaLabel}
        tabIndex={0}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onPointerLeave={handlePointerLeave}
        style={{
          width: "100%",
          height: dimensions.height,
          cursor: cursorStyle,
          touchAction: "none",
        }}
        className="block select-none focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
      />
    </div>
  );
};
