"use client";

import { clsx } from "clsx";
import Script from "next/script";
import { createClient } from "@supabase/supabase-js";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";

type Coordinates = {
  lat: number;
  lng: number;
};

type UploadMode = "ghost" | "public";

type SeedPin = {
  id: string;
  lat: number;
  lng: number;
  title: string;
  mode: "official";
  source: "official-accident" | "official-crime";
  timestamp: string;
  timestampLabel: string;
  description: string;
  statPrimary?: string;
  statSecondary?: string;
  datasetUrl: string;
};

type IncidentRow = {
  sqlid?: string;
  id?: string;
  video_url: string | null;
  title: string;
  description: string | null;
  lat: number;
  lng: number;
  mode: UploadMode;
  visible_name: string | null;
  timestamp: string;
};

type IncidentPin = {
  id: string;
  lat: number;
  lng: number;
  title: string;
  mode: UploadMode | "official";
  source: "user" | "official-accident" | "official-crime";
  timestamp: string;
  timestampLabel?: string;
  description: string;
  statPrimary?: string;
  statSecondary?: string;
  datasetUrl?: string;
  videoUrl?: string;
  visibleName?: string | null;
};

type SeedResponse = {
  cityCenter: Coordinates | null;
  generatedAt: string;
  pins: SeedPin[];
};

type RecordingState = "idle" | "preparing" | "recording" | "uploading";

type DisplayMarker =
  | {
      type: "incident";
      id: string;
      pin: IncidentPin;
      lat: number;
      lng: number;
    }
  | {
      type: "cluster";
      id: string;
      lat: number;
      lng: number;
      count: number;
      userCount: number;
      officialCount: number;
      pins: IncidentPin[];
    };

type ContextMenuState = {
  x: number;
  y: number;
  point: Coordinates;
};

const MAP_CONTAINER_ID = "nightcrawler-map";
const STORAGE_BUCKET = "incident-videos";
const SUPABASE_TABLE = "incidents";
const BENGALURU_CENTER = {
  lat: 12.9716,
  lng: 77.5946,
} satisfies Coordinates;

const mapplsAccessToken = process.env.NEXT_PUBLIC_MAPPLS_ACCESS_TOKEN;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabasePublicKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

const supabase =
  supabaseUrl && supabasePublicKey
    ? createClient(supabaseUrl, supabasePublicKey, {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
        },
      })
    : null;

function normalizeIncidentRow(row: IncidentRow): IncidentPin {
  const id = row.sqlid ?? row.id ?? crypto.randomUUID();
  const mode: UploadMode = row.mode === "public" ? "public" : "ghost";
  const visibleName = row.visible_name;

  return {
    id: String(id),
    lat: row.lat,
    lng: row.lng,
    title: row.title || "Unclassified incident",
    mode,
    source: "user",
    timestamp: row.timestamp,
    description:
      row.description ??
      (mode === "ghost"
        ? "Uploaded in ghost mode. Identity suppressed."
        : `Uploaded by ${visibleName ?? "public witness"}.`),
    videoUrl: row.video_url ?? undefined,
    visibleName,
  };
}

function formatTimestamp(pin: IncidentPin) {
  if (pin.timestampLabel) {
    return pin.timestampLabel;
  }

  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(pin.timestamp));
  } catch {
    return pin.timestamp;
  }
}

function formatTimestampFriendly(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  const now = new Date();
  const isSameDay =
    now.getFullYear() === date.getFullYear() &&
    now.getMonth() === date.getMonth() &&
    now.getDate() === date.getDate();

  const time = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  }).format(date);

  if (isSameDay) {
    return `Today at ${time}`;
  }

  return `${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(date)} at ${time}`;
}

function getCenterFromMap(map: any): Coordinates | null {
  const center = map?.getCenter?.();
  if (!center) {
    return null;
  }

  const lat =
    typeof center.lat === "function"
      ? center.lat()
      : typeof center._lat === "number"
        ? center._lat
        : center.lat;
  const lng =
    typeof center.lng === "function"
      ? center.lng()
      : typeof center._lng === "number"
        ? center._lng
        : center.lng;

  if (typeof lat !== "number" || typeof lng !== "number") {
    return null;
  }

  return { lat, lng };
}

function getZoomFromMap(map: any) {
  const zoom = map?.getZoom?.();
  return typeof zoom === "number" && Number.isFinite(zoom) ? zoom : 12;
}

function getCoordinatesFromEvent(event: any): Coordinates | null {
  const value = event?.lngLat ?? event?.latlng ?? event?.latLng ?? event;

  const lat =
    typeof value?.lat === "function"
      ? value.lat()
      : typeof value?.lat === "number"
        ? value.lat
        : typeof value?._lat === "number"
          ? value._lat
          : null;
  const lng =
    typeof value?.lng === "function"
      ? value.lng()
      : typeof value?.lng === "number"
        ? value.lng
        : typeof value?._lng === "number"
          ? value._lng
          : null;

  if (typeof lat !== "number" || typeof lng !== "number") {
    return null;
  }

  return { lat, lng };
}

function getClientPointFromEvent(event: any): { x: number; y: number } | null {
  const original = event?.originalEvent ?? event?.domEvent ?? event;
  const x = original?.clientX;
  const y = original?.clientY;
  if (typeof x !== "number" || typeof y !== "number") {
    return null;
  }
  return { x, y };
}

function formatErrorMessage(error: unknown) {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return "Unknown error";
}

function flyTo(mapRef: MutableRefObject<any>, point: Coordinates | null, zoom = 14) {
  if (!mapRef.current || !point) {
    return;
  }

  const payload = { lat: point.lat, lng: point.lng };

  if (typeof mapRef.current.flyTo === "function") {
    mapRef.current.flyTo({ center: payload, zoom, duration: 900 });
    return;
  }

  if (typeof mapRef.current.setCenter === "function") {
    mapRef.current.setCenter(payload);
  }

  if (typeof mapRef.current.setZoom === "function") {
    mapRef.current.setZoom(zoom);
  }
}

function attachEvent(target: any, eventName: string, handler: (...args: any[]) => void) {
  if (typeof target?.on === "function") {
    target.on(eventName, handler);
    return () => target.off?.(eventName, handler);
  }

  const listener = target?.addListener?.(eventName, handler);
  return () => listener?.remove?.();
}

function removeLayer(map: any, layer: any) {
  if (!layer) {
    return;
  }

  if (typeof layer.remove === "function") {
    layer.remove();
    return;
  }

  window.mappls?.remove?.({
    map,
    layer,
  });
}

function getMarkerPosition(marker: any): Coordinates | null {
  const position = marker?.getPosition?.() ?? marker?.getLngLat?.();
  return getCoordinatesFromEvent(position);
}

function pickMimeType() {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];

  for (const candidate of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(candidate)) {
      return candidate;
    }
  }

  return "";
}

function mergePins(current: IncidentPin[], incoming: IncidentPin) {
  const existingIndex = current.findIndex((item) => item.id === incoming.id);
  if (existingIndex === -1) {
    return [incoming, ...current];
  }

  const next = [...current];
  next[existingIndex] = incoming;
  return next;
}

function buildMarkerHtml(pin: IncidentPin, isSelected: boolean, isDimmed: boolean) {
  const variant =
    pin.source === "official-accident"
      ? "nightcrawler-marker--official"
      : pin.source === "official-crime"
        ? "nightcrawler-marker--crime"
        : pin.mode === "ghost"
          ? "nightcrawler-marker--ghost"
          : "nightcrawler-marker--public";

  const label = pin.source === "official-accident" ? "A" : pin.source === "official-crime" ? "C" : "●";

  const selectedClass = isSelected ? "nightcrawler-marker--selected" : "";
  const dimmedClass = isDimmed ? "nightcrawler-marker--dimmed" : "";
  return `<div class="nightcrawler-marker ${variant} ${selectedClass} ${dimmedClass}"><span>${label}</span></div>`;
}

function buildClusterHtml(cluster: DisplayMarker & { type: "cluster" }, isDimmed: boolean) {
  const variant =
    cluster.userCount >= cluster.officialCount
      ? "nightcrawler-marker--cluster-user"
      : "nightcrawler-marker--cluster-official";

  const dimmedClass = isDimmed ? "nightcrawler-marker--dimmed" : "";
  return `<div class="nightcrawler-marker nightcrawler-marker--cluster ${variant} ${dimmedClass}"><span>${cluster.count}</span></div>`;
}

function buildPendingMarkerHtml() {
  return `<div class="nightcrawler-marker nightcrawler-marker--pending"><span>+</span></div>`;
}

function getClusterBucketSize(zoom: number) {
  if (zoom < 10) {
    return 0.065;
  }
  if (zoom < 12) {
    return 0.03;
  }
  if (zoom < 13) {
    return 0.016;
  }
  return 0;
}

function clusterMarkers(pins: IncidentPin[], zoom: number): DisplayMarker[] {
  const bucketSize = getClusterBucketSize(zoom);
  if (bucketSize === 0) {
    return pins.map((pin) => ({
      type: "incident",
      id: pin.id,
      pin,
      lat: pin.lat,
      lng: pin.lng,
    }));
  }

  const buckets = new Map<string, IncidentPin[]>();
  for (const pin of pins) {
    const latBucket = Math.floor(pin.lat / bucketSize);
    const lngBucket = Math.floor(pin.lng / bucketSize);
    const key = `${latBucket}:${lngBucket}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.push(pin);
    } else {
      buckets.set(key, [pin]);
    }
  }

  const markers: DisplayMarker[] = [];
  for (const [key, bucketPins] of buckets) {
    if (bucketPins.length === 1) {
      const pin = bucketPins[0];
      markers.push({
        type: "incident",
        id: pin.id,
        pin,
        lat: pin.lat,
        lng: pin.lng,
      });
      continue;
    }

    const lat = bucketPins.reduce((sum, item) => sum + item.lat, 0) / bucketPins.length;
    const lng = bucketPins.reduce((sum, item) => sum + item.lng, 0) / bucketPins.length;
    const userCount = bucketPins.filter((item) => item.source === "user").length;
    markers.push({
      type: "cluster",
      id: `cluster-${key}`,
      lat,
      lng,
      count: bucketPins.length,
      userCount,
      officialCount: bucketPins.length - userCount,
      pins: bucketPins,
    });
  }

  return markers;
}

export default function Page() {
  const [activeMode, setActiveMode] = useState<UploadMode>("ghost");
  const [incidentTitle, setIncidentTitle] = useState("");
  const [incidentDescription, setIncidentDescription] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [sdkReady, setSdkReady] = useState(false);
  const [mapReady, setMapReady] = useState(false);
  const [mapZoom, setMapZoom] = useState(12);
  const [mapError, setMapError] = useState<string | null>(null);
  const [seedState, setSeedState] = useState<SeedResponse | null>(null);
  const [seedError, setSeedError] = useState<string | null>(null);
  const [officialPins, setOfficialPins] = useState<IncidentPin[]>([]);
  const [incidents, setIncidents] = useState<IncidentPin[]>([]);
  const [recordingState, setRecordingState] = useState<RecordingState>("idle");
  const [recordingElapsedSec, setRecordingElapsedSec] = useState(0);
  const [statusMessage, setStatusMessage] = useState("System initialized. Monitoring Bengaluru.");
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [pendingPin, setPendingPin] = useState<Coordinates | null>(null);
  const [modePrompt, setModePrompt] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [gpsUnavailable, setGpsUnavailable] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [sheetPinId, setSheetPinId] = useState<string | null>(null);
  const [sheetIncident, setSheetIncident] = useState<IncidentPin | null>(null);
  const [isComposerOpen, setIsComposerOpen] = useState(true);

  const mapRef = useRef<any>(null);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const markersRef = useRef<Map<string, any>>(new Map());
  const pendingMarkerRef = useRef<any>(null);
  const previewRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const currentCenterRef = useRef<Coordinates | null>(BENGALURU_CENTER);
  const lockedCaptureRef = useRef<Coordinates | null>(null);
  const recordStartAtRef = useRef<number>(0);
  const recordingModeRef = useRef<UploadMode | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const sheetTouchStartYRef = useRef<number | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const sheetTimerRef = useRef<number | null>(null);
  const composerTouchStartYRef = useRef<number | null>(null);

  const cityCenter = seedState?.cityCenter ?? BENGALURU_CENTER;
  const allPins = useMemo(
    () =>
      [...officialPins, ...incidents].sort((left, right) => {
        const rightTime = Date.parse(right.timestamp);
        const leftTime = Date.parse(left.timestamp);
        if (Number.isFinite(rightTime) && Number.isFinite(leftTime) && rightTime !== leftTime) {
          return rightTime - leftTime;
        }
        if (left.source === right.source) {
          return 0;
        }
        return left.source === "user" ? -1 : 1;
      }),
    [officialPins, incidents],
  );
  const displayedMarkers = useMemo(() => clusterMarkers(allPins, mapZoom), [allPins, mapZoom]);
  const sheetPin = sheetIncident;

  const canUpload = Boolean(supabase);
  const hasMapSdkToken = Boolean(mapplsAccessToken);
  const showFallbackMap = !hasMapSdkToken || Boolean(mapError);
  const datasetStatusLabel = seedError
    ? "Dataset offline"
    : seedState
      ? "Dataset live"
      : "Loading dataset";
  const mapStatusLabel = !hasMapSdkToken
    ? "Map key missing"
    : mapError
      ? "Map unavailable"
      : mapReady
        ? "System online"
        : "Connecting...";

  function showToast(message: string) {
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2400);
  }

  function closeContextMenu() {
    setContextMenu(null);
  }

  function clearSelectionTimer() {
    if (sheetTimerRef.current) {
      window.clearTimeout(sheetTimerRef.current);
      sheetTimerRef.current = null;
    }
  }

  function dismissPinSheet() {
    clearSelectionTimer();
    setSheetPinId(null);
    setSheetIncident(null);
    setSelectedPinId(null);
    closeContextMenu();
  }

  function dismissComposer() {
    closeContextMenu();
    dismissPinSheet();
    setIsComposerOpen(false);
  }

  function showComposer() {
    setIsComposerOpen(true);
  }

  async function fetchIncidentFresh(pin: IncidentPin) {
    if (!supabase || pin.source !== "user" || pin.id.startsWith("local-")) {
      return pin;
    }

    const escaped = pin.id.replace(/,/g, "\\,");
    const { data, error } = await supabase
      .from(SUPABASE_TABLE)
      .select("sqlid, id, video_url, title, description, lat, lng, mode, visible_name, timestamp")
      .or(`sqlid.eq.${escaped},id.eq.${escaped}`)
      .limit(1);

    if (error || !data?.[0]) {
      return pin;
    }

    return normalizeIncidentRow(data[0] as IncidentRow);
  }

  function selectPinWithDelay(pin: IncidentPin) {
    clearSelectionTimer();
    setSelectedPinId(pin.id);
    setSheetPinId(null);
    setSheetIncident(null);
    sheetTimerRef.current = window.setTimeout(() => {
      setSheetPinId(pin.id);
      setSheetIncident(pin);
      void fetchIncidentFresh(pin).then((fresh) => {
        setSheetIncident((current) => {
          if (!current || current.id !== pin.id) {
            return current;
          }
          return fresh;
        });
      });
      sheetTimerRef.current = null;
    }, 200);
  }

  function clearInlineErrors() {
    setModePrompt(null);
    setCameraError(null);
    setUploadError(null);
  }

  function dropPinAt(point: Coordinates) {
    dismissPinSheet();
    showComposer();
    setPendingPin(point);
    clearInlineErrors();
    setStatusMessage("Pin dropped. Record here or save as marker.");
  }

  function handleMapTap(point: Coordinates) {
    dropPinAt(point);
  }

  async function runMenuAction(action: "dropPin" | "pinRecord", point: Coordinates, modeOverride?: UploadMode) {
    if (action === "dropPin") {
      dropPinAt(point);
      return;
    }

    dropPinAt(point);
    await startRecording(point, modeOverride);
  }

  async function handleContextAction(action: "dropPin" | "pinRecord", point: Coordinates) {
    closeContextMenu();
    await runMenuAction(action, point);
  }

  useEffect(() => {
    let cancelled = false;

    async function loadSeedData() {
      try {
        const response = await fetch("/api/seed", { cache: "no-store" });
        if (!response.ok) {
          throw new Error("Seed dataset failed.");
        }

        const payload = (await response.json()) as SeedResponse;
        if (cancelled) {
          return;
        }

        setSeedState(payload);
        setOfficialPins(payload.pins.map((pin) => ({ ...pin })));
        setStatusMessage("Official datasets loaded. Live feed active.");
      } catch (error) {
        if (cancelled) {
          return;
        }
        setSeedError(error instanceof Error ? error.message : "Dataset fetch failed.");
        setStatusMessage("Official datasets unavailable. Witness mode active.");
      }
    }

    void loadSeedData();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!supabase) {
      return;
    }

    const supabaseClient = supabase;
    let cancelled = false;

    async function loadIncidents() {
      const { data, error } = await supabaseClient
        .from(SUPABASE_TABLE)
        .select("sqlid, id, video_url, title, description, lat, lng, mode, visible_name, timestamp")
        .order("timestamp", { ascending: false })
        .limit(120);

      if (cancelled) {
        return;
      }

      if (error) {
        setStatusMessage("Incident sync failed.");
        return;
      }

      const normalized = (data ?? []).map((row) => normalizeIncidentRow(row as IncidentRow));
      setIncidents(normalized);
      setStatusMessage("Incident stream synced.");
    }

    void loadIncidents();

    const channel = supabaseClient
      .channel("nightcrawler-incidents")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: SUPABASE_TABLE,
        },
        (payload) => {
          const nextPin = normalizeIncidentRow(payload.new as IncidentRow);
          setIncidents((current) => mergePins(current, nextPin));
        },
      )
      .subscribe();

    return () => {
      cancelled = true;
      void supabaseClient.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    const mappls = window.mappls;
    if (!sdkReady || mapRef.current || !mappls) {
      return;
    }

    let cancelled = false;
    let map: any = null;
    let cleanupEvents: Array<(() => void) | undefined> = [];
    let retryTimer: number | null = null;
    let attempts = 0;

    const initializeMap = () => {
      if (cancelled || mapRef.current) {
        return;
      }

      const container = mapContainerRef.current;
      if (!container || container.clientWidth === 0 || container.clientHeight === 0) {
        if (attempts < 10) {
          attempts += 1;
          retryTimer = window.setTimeout(initializeMap, 160);
          return;
        }

        setMapReady(false);
        setMapError("Canvas ready failure.");
        setStatusMessage("Map initialization stalled.");
        return;
      }

      try {
        map = new mappls.Map(container, {
          center: cityCenter,
          zoom: 12,
          traffic: false,
          fullscreenControl: false,
          zoomControl: false,
          geolocation: false,
          clickableIcons: false,
          pitch: 0,
        });
      } catch (error) {
        if (attempts < 10) {
          attempts += 1;
          retryTimer = window.setTimeout(initializeMap, 240);
          return;
        }
        setMapReady(false);
        setMapError(`SDK Error: ${formatErrorMessage(error)}`);
        setStatusMessage("Map service unavailable.");
        return;
      }

      mapRef.current = map;
      setMapError(null);

      const syncMapState = () => {
        const center = getCenterFromMap(map);
        const zoom = getZoomFromMap(map);
        if (center) {
          currentCenterRef.current = center;
        }
        setMapZoom(zoom);
      };

      const onMapClick = (event: any) => {
        closeContextMenu();
        const point = getCoordinatesFromEvent(event);
        if (point) {
          handleMapTap(point);
        }
      };

      const onMapContextMenu = (event: any) => {
        event?.originalEvent?.preventDefault?.();
        event?.domEvent?.preventDefault?.();
        const point = getCoordinatesFromEvent(event) ?? currentCenterRef.current ?? cityCenter;
        const clientPoint =
          getClientPointFromEvent(event) ?? {
            x: window.innerWidth / 2,
            y: window.innerHeight / 2,
          };
        setContextMenu({
          x: clientPoint.x,
          y: clientPoint.y,
          point,
        });
      };

      cleanupEvents = [
        attachEvent(map, "load", () => {
          setMapReady(true);
          setMapError(null);
          syncMapState();
          map?.resize?.();
        }),
        attachEvent(map, "moveend", syncMapState),
        attachEvent(map, "dragend", syncMapState),
        attachEvent(map, "zoomend", syncMapState),
        attachEvent(map, "click", onMapClick),
        attachEvent(map, "contextmenu", onMapContextMenu),
      ];

      if (typeof navigator !== "undefined" && "geolocation" in navigator) {
        navigator.geolocation.getCurrentPosition(
          (position) => {
            const livePoint = {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
            };
            currentCenterRef.current = livePoint;
            flyTo(mapRef, livePoint, 14);
            setGpsUnavailable(false);
          },
          () => {
            setGpsUnavailable(true);
          },
          {
            enableHighAccuracy: true,
            timeout: 6000,
            maximumAge: 30000,
          },
        );
      }
    };

    retryTimer = window.setTimeout(initializeMap, 0);

    return () => {
      cancelled = true;
      if (retryTimer) {
        window.clearTimeout(retryTimer);
      }

      cleanupEvents.forEach((cleanup) => cleanup?.());
      markersRef.current.forEach((marker) => removeLayer(mapRef.current, marker));
      markersRef.current.clear();
      removeLayer(mapRef.current, pendingMarkerRef.current);
      pendingMarkerRef.current = null;
      map?.remove?.();
      mapRef.current = null;
    };
  }, [cityCenter, sdkReady]);

  useEffect(() => {
    const mappls = window.mappls;
    if (!mapRef.current || !mappls) {
      return;
    }

    markersRef.current.forEach((marker) => removeLayer(mapRef.current, marker));
    markersRef.current.clear();

    for (const markerData of displayedMarkers) {
      let marker: any;
      try {
        const isSelected = markerData.type === "incident" && selectedPinId === markerData.pin.id;
        const isDimmed = Boolean(selectedPinId) && !isSelected;
        marker = new mappls.Marker({
          map: mapRef.current,
          position: {
            lat: markerData.lat,
            lng: markerData.lng,
          },
          html:
            markerData.type === "cluster"
              ? buildClusterHtml(markerData, isDimmed)
              : buildMarkerHtml(markerData.pin, isSelected, isDimmed),
        });
      } catch (error) {
        setMapError(`Marker Error: ${formatErrorMessage(error)}`);
        continue;
      }

      if (markerData.type === "cluster") {
        attachEvent(marker, "click", () => {
          flyTo(mapRef, { lat: markerData.lat, lng: markerData.lng }, Math.min(mapZoom + 2, 17));
        });
      } else {
        attachEvent(marker, "click", () => {
          selectPinWithDelay(markerData.pin);
          flyTo(mapRef, { lat: markerData.pin.lat, lng: markerData.pin.lng }, 15);
        });
      }

      markersRef.current.set(markerData.id, marker);
    }
  }, [displayedMarkers, mapZoom, selectedPinId]);

  useEffect(() => {
    const mappls = window.mappls;
    if (!mapRef.current || !mappls) {
      return;
    }

    removeLayer(mapRef.current, pendingMarkerRef.current);
    pendingMarkerRef.current = null;

    if (!pendingPin) {
      return;
    }

    let marker: any;
    try {
      marker = new mappls.Marker({
        map: mapRef.current,
        draggable: true,
        position: pendingPin,
        html: buildPendingMarkerHtml(),
      });
    } catch (error) {
      setMapError(`Pending pin error: ${formatErrorMessage(error)}`);
      return;
    }

    const dragCleanup = attachEvent(marker, "dragend", (event: any) => {
      const point = getCoordinatesFromEvent(event) ?? getMarkerPosition(marker);
      if (point) {
        setPendingPin(point);
      }
    });

    pendingMarkerRef.current = marker;

    return () => {
      dragCleanup?.();
      removeLayer(mapRef.current, marker);
      if (pendingMarkerRef.current === marker) {
        pendingMarkerRef.current = null;
      }
    };
  }, [pendingPin]);

  useEffect(() => {
    if (recordingState !== "recording") {
      setRecordingElapsedSec(0);
      return;
    }

    const id = window.setInterval(() => {
      const elapsed = Math.max(0, Math.floor((Date.now() - recordStartAtRef.current) / 1000));
      setRecordingElapsedSec(elapsed);
    }, 250);

    return () => window.clearInterval(id);
  }, [recordingState]);

  useEffect(() => {
    if (!contextMenu) {
      return;
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (target && contextMenuRef.current?.contains(target)) {
        return;
      }
      closeContextMenu();
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeContextMenu();
      }
    }

    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [contextMenu]);

  useEffect(() => {
    return () => {
      recorderRef.current?.stop?.();
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      clearSelectionTimer();
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const stored = window.localStorage.getItem("nightcrawler_mode");
    if (stored === "ghost" || stored === "public") {
      setActiveMode(stored);
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    window.localStorage.setItem("nightcrawler_mode", activeMode);
  }, [activeMode]);

  async function getGpsPoint() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGpsUnavailable(true);
      return null;
    }

    return new Promise<Coordinates | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const point = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          currentCenterRef.current = point;
          setGpsUnavailable(false);
          resolve(point);
        },
        () => {
          setGpsUnavailable(true);
          resolve(null);
        },
        {
          enableHighAccuracy: true,
          timeout: 7000,
          maximumAge: 0,
        },
      );
    });
  }

  async function resolveCapturePoint() {
    if (pendingPin) {
      return pendingPin;
    }

    const gpsPoint = await getGpsPoint();
    if (gpsPoint) {
      return gpsPoint;
    }

    setCameraError("GPS unavailable. Drop a manual pin before recording.");
    return null;
  }

  async function startRecording(forcedPoint?: Coordinates, modeOverride?: UploadMode) {
    const resolvedMode = modeOverride ?? activeMode;

    if (!resolvedMode) {
      setModePrompt("Choose Ghost or Public mode first.");
      return;
    }

    if (resolvedMode === "public" && !displayName.trim()) {
      setModePrompt("Add your display name in public mode.");
      return;
    }

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setCameraError("Camera API unavailable in this browser.");
      return;
    }

    clearInlineErrors();
    const capturePoint = forcedPoint ?? (await resolveCapturePoint());
    if (!capturePoint) {
      return;
    }

    try {
      setRecordingState("preparing");
      setStatusMessage("Initializing camera.");

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: {
            ideal: "environment",
          },
        },
        audio: true,
      });

      streamRef.current = stream;

      if (previewRef.current) {
        previewRef.current.srcObject = stream;
        previewRef.current.play().catch(() => undefined);
      }

      lockedCaptureRef.current = capturePoint;
      recordingModeRef.current = resolvedMode;
      const mimeType = pickMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      });

      recorder.addEventListener("stop", () => {
        void uploadRecording();
      });

      recorder.start(1000);
      recordStartAtRef.current = Date.now();
      setRecordingState("recording");
      setStatusMessage("Recording live.");
    } catch {
      setRecordingState("idle");
      setCameraError("Camera permission denied.");
    }
  }

  async function stopRecording() {
    if (!recorderRef.current || recorderRef.current.state === "inactive") {
      return;
    }

    setRecordingState("uploading");
    setStatusMessage("Uploading incident.");
    recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }

  async function uploadRecording() {
    try {
      const blob = new Blob(chunksRef.current, {
        type: recorderRef.current?.mimeType || "video/webm",
      });

      if (!blob.size) {
        throw new Error("Recording is empty.");
      }

      const capturePoint = lockedCaptureRef.current ?? pendingPin ?? currentCenterRef.current ?? cityCenter;
      const title = incidentTitle.trim() || "Unclassified incident";
      const description = incidentDescription.trim() || "Citizen submitted report.";

      const modeForUpload = recordingModeRef.current ?? activeMode ?? "ghost";

      if (supabase) {
        const extension = blob.type.includes("mp4") ? "mp4" : "webm";
        const path = `uploads/${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${extension}`;
        const uploadResult = await supabase.storage.from(STORAGE_BUCKET).upload(path, blob, {
          contentType: blob.type || "video/webm",
          upsert: false,
        });

        if (uploadResult.error) {
          throw uploadResult.error;
        }

        const publicUrl = supabase.storage.from(STORAGE_BUCKET).getPublicUrl(path).data.publicUrl;

        const insertResult = await supabase
          .from(SUPABASE_TABLE)
          .insert({
            video_url: publicUrl,
            title,
            description,
            lat: capturePoint.lat,
            lng: capturePoint.lng,
            mode: modeForUpload,
            visible_name: modeForUpload === "public" ? displayName.trim() : null,
            timestamp: new Date().toISOString(),
          })
          .select("sqlid, id, video_url, title, description, lat, lng, mode, visible_name, timestamp")
          .single();

        if (insertResult.error) {
          throw insertResult.error;
        }

        const newPin = normalizeIncidentRow(insertResult.data as IncidentRow);
        setIncidents((current) => mergePins(current, newPin));
        selectPinWithDelay(newPin);
        flyTo(mapRef, capturePoint, 16);
        setStatusMessage("Incident recorded and pinned.");
      } else {
        const localPin: IncidentPin = {
          id: `local-${crypto.randomUUID()}`,
          lat: capturePoint.lat,
          lng: capturePoint.lng,
          title,
          description,
          mode: modeForUpload,
          source: "user",
          timestamp: new Date().toISOString(),
          videoUrl: URL.createObjectURL(blob),
          visibleName: modeForUpload === "public" ? displayName.trim() || "Public witness" : null,
        };
        setIncidents((current) => mergePins(current, localPin));
        selectPinWithDelay(localPin);
        flyTo(mapRef, capturePoint, 16);
        setStatusMessage("Incident recorded locally. Configure Supabase for cloud sync.");
      }

      setPendingPin(null);
      setIncidentTitle("");
      setIncidentDescription("");
      showToast("Incident recorded and pinned");
      clearInlineErrors();
      chunksRef.current = [];
    } catch (error) {
      setUploadError(`Upload failed: ${formatErrorMessage(error)}`);
      setStatusMessage("Upload failed. Retry from sheet.");
    } finally {
      recorderRef.current = null;
      recordingModeRef.current = null;
      lockedCaptureRef.current = null;

      if (previewRef.current) {
        previewRef.current.srcObject = null;
      }

      setRecordingState("idle");
    }
  }

  async function retryUpload() {
    if (recordingState !== "idle" || !chunksRef.current.length) {
      return;
    }
    setUploadError(null);
    setRecordingState("uploading");
    await uploadRecording();
  }

  function savePendingMarker() {
    if (!pendingPin) {
      return;
    }
    const mode = activeMode;
    const pin: IncidentPin = {
      id: `local-${crypto.randomUUID()}`,
      lat: pendingPin.lat,
      lng: pendingPin.lng,
      title: incidentTitle.trim() || "Manual marker",
      mode,
      source: "user",
      timestamp: new Date().toISOString(),
      description:
        incidentDescription.trim() ||
        (mode === "ghost"
          ? "Saved marker in ghost mode."
          : `Saved marker by ${displayName.trim() || "public witness"}.`),
      visibleName: mode === "public" ? displayName.trim() || "public witness" : null,
    };

    setIncidents((current) => mergePins(current, pin));
    setPendingPin(null);
    selectPinWithDelay(pin);
    setStatusMessage("Marker saved.");
    showToast("Marker saved");
  }

  async function handleRecordAction() {
    if (recordingState === "preparing" || recordingState === "uploading") {
      return;
    }
    if (recordingState === "recording") {
      await stopRecording();
      return;
    }
    await startRecording();
  }

  function handleModeSelect(nextMode: UploadMode) {
    setActiveMode(nextMode);
    setModePrompt(null);
  }

  function handleSheetTouchStart(event: React.TouchEvent<HTMLElement>) {
    sheetTouchStartYRef.current = event.touches[0]?.clientY ?? null;
  }

  function handleSheetTouchEnd(event: React.TouchEvent<HTMLElement>) {
    if (!sheetTouchStartYRef.current) {
      return;
    }
    const endY = event.changedTouches[0]?.clientY ?? sheetTouchStartYRef.current;
    const deltaY = endY - sheetTouchStartYRef.current;
    sheetTouchStartYRef.current = null;
    if (deltaY > 70) {
      dismissPinSheet();
    }
  }

  function handleComposerTouchStart(event: React.TouchEvent<HTMLElement>) {
    composerTouchStartYRef.current = event.touches[0]?.clientY ?? null;
  }

  function handleComposerTouchEnd(event: React.TouchEvent<HTMLElement>) {
    if (!composerTouchStartYRef.current) {
      return;
    }
    const endY = event.changedTouches[0]?.clientY ?? composerTouchStartYRef.current;
    const deltaY = endY - composerTouchStartYRef.current;
    composerTouchStartYRef.current = null;
    if (deltaY > 70) {
      dismissComposer();
    }
  }

  return (
    <main
      className={clsx(
        "relative h-screen w-screen overflow-hidden bg-white text-[#1c1c1e] font-sf-text cursor-crosshair",
        recordingState === "recording" && "cursor-recording",
      )}
    >
      {mapplsAccessToken ? (
        <Script
          src={`https://sdk.mappls.com/map/sdk/web?v=3.0&layer=vector&access_token=${mapplsAccessToken}`}
          strategy="afterInteractive"
          onLoad={() => {
            if (window.mappls?.Map && window.mappls?.Marker) {
              setSdkReady(true);
              setMapError(null);
              return;
            }
            setSdkReady(false);
          }}
        />
      ) : null}

      <style jsx global>{`
        #${MAP_CONTAINER_ID} {
          height: 100% !important;
          width: 100% !important;
          position: absolute;
          inset: 0;
          filter: grayscale(1) saturate(0.4) contrast(0.95);
        }

        .nightcrawler-record-active {
          animation: pulse 1.2s ease-in-out infinite;
        }

        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.35; }
        }
      `}</style>

      {showFallbackMap ? (
        <div className="fixed inset-0 z-0 h-screen w-screen bg-[#eef1f4]">
          <iframe
            title="Fallback map"
            src="https://www.openstreetmap.org/export/embed.html?bbox=77.3300%2C12.8700%2C77.7100%2C13.1200&layer=mapnik&marker=12.9967%2C77.4464"
            className="h-full w-full border-0 opacity-90 grayscale"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
      ) : null}

      <div
        id={MAP_CONTAINER_ID}
        ref={mapContainerRef}
        className={clsx(
          "fixed inset-0 z-0 h-screen w-screen cursor-crosshair",
          showFallbackMap && "pointer-events-none opacity-0",
        )}
        onContextMenu={(event) => {
          event.preventDefault();
        }}
      />

      {contextMenu ? (
        <div
          ref={contextMenuRef}
          data-context-menu="true"
          className="nightcrawler-context-menu fixed z-[75] min-w-[184px] rounded-[12px] border border-white/45 bg-white/85 p-1.5 apple-shadow"
          style={{
            left: `${contextMenu.x}px`,
            top: `${contextMenu.y}px`,
            transform: "translate(6px, 6px)",
          }}
        >
          <button
            onClick={() => void handleContextAction("dropPin", contextMenu.point)}
            className="cursor-pointer-custom flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-[13px] text-[#1c1c1e] hover:bg-white/70"
          >
            <span>📍</span>
            <span>Drop pin here</span>
          </button>
          <button
            onClick={() => void handleContextAction("pinRecord", contextMenu.point)}
            className="cursor-pointer-custom flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-[13px] text-[#1c1c1e] hover:bg-white/70"
          >
            <span>🔴</span>
            <span>Pin &amp; record here</span>
          </button>
        </div>
      ) : null}

      <div className="absolute bottom-[calc(env(safe-area-inset-bottom)+20px)] left-[max(16px,env(safe-area-inset-left))] z-30 flex items-center gap-2 rounded-full bg-white/90 px-3 py-1.5 shadow-[0_6px_18px_rgba(0,0,0,0.12)] backdrop-blur-md">
        <span className="text-[#007aff]">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
            <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z" />
          </svg>
        </span>
        <span className="font-mono text-[11px] font-medium text-[#1c1c1e]">12.9967, 77.4464</span>
      </div>

      <div className="absolute left-1/2 top-4 z-30 -translate-x-1/2">
        <div className="flex items-center gap-2 rounded-full bg-white/90 px-4 py-1.5 shadow-lg backdrop-blur-md">
          <div className={clsx("h-2 w-2 rounded-full", mapReady ? "bg-[#34c759]" : "bg-[#ff9500] animate-pulse")} />
          <span className="text-[12px] font-medium text-[#6e6e73]">{mapStatusLabel}</span>
        </div>
      </div>

      {sheetPin ? (
        <>
          <button
            aria-label="Dismiss incident details"
            className="fixed inset-0 z-40 bg-black/10"
            onClick={dismissPinSheet}
          />
          <aside
            className="fixed bottom-4 left-1/2 z-50 w-[calc(100%-32px)] max-w-[460px] -translate-x-1/2 rounded-[16px] apple-glass p-5 apple-shadow transition-transform duration-200 ease-out"
            onTouchStart={handleSheetTouchStart}
            onTouchEnd={handleSheetTouchEnd}
          >
            <div className="drag-handle" />
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-sf-display text-[19px] font-semibold text-[#1c1c1e]">{sheetPin.title}</h2>
              <div className="flex items-center gap-2">
                <span className="rounded-full bg-[#f2f2f7] px-2.5 py-1 text-[11px] font-medium text-[#6e6e73]">
                  {sheetPin.mode === "ghost"
                    ? "👻 Ghost"
                    : sheetPin.mode === "public"
                      ? "👤 Public"
                      : "Official"}
                </span>
                <button
                  onClick={dismissPinSheet}
                  className="text-[14px] font-semibold text-[#ff3b30]"
                >
                  Done
                </button>
              </div>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[12px] text-[#6e6e73]">{formatTimestampFriendly(sheetPin.timestamp)}</span>
              <span className="rounded-full bg-[#f2f2f7] px-2 py-0.5 font-mono text-[11px] text-[#6e6e73]">
                {sheetPin.lat.toFixed(4)}, {sheetPin.lng.toFixed(4)}
              </span>
            </div>
            <div className="mt-3 aspect-video overflow-hidden rounded-[14px] bg-[#f2f2f7]">
              {sheetPin.videoUrl ? (
                <video
                  src={sheetPin.videoUrl}
                  controls
                  playsInline
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-[12px] text-[#6e6e73]">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M3 7a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
                    <path d="m15 10 6-3v10l-6-3z" />
                  </svg>
                  <span>No footage recorded</span>
                </div>
              )}
            </div>
            {sheetPin.description ? (
              <p className="mt-3 text-[13px] text-[#1c1c1e]">{sheetPin.description}</p>
            ) : null}
            <div className="mt-2 flex items-center justify-between text-[12px] text-[#6e6e73]">
              <span>
                {sheetPin.mode === "ghost"
                  ? "Anonymous"
                  : sheetPin.visibleName || "Public witness"}
              </span>
            </div>
          </aside>
        </>
      ) : null}

      <button
        aria-label="Dismiss composer"
        className={clsx(
          "fixed inset-x-0 bottom-0 z-[39] h-[42vh] bg-black/10 transition-opacity duration-200",
          isComposerOpen ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={dismissComposer}
      />

      <section
        className={clsx(
          "fixed bottom-6 left-1/2 z-40 w-[calc(100%-32px)] max-w-[440px] -translate-x-1/2 rounded-[16px] apple-glass p-5 apple-shadow transition-all duration-200 ease-out",
          isComposerOpen ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-8 opacity-0",
        )}
        onTouchStart={handleComposerTouchStart}
        onTouchEnd={handleComposerTouchEnd}
      >
        <div className="drag-handle" />

        <div className="flex flex-col gap-4">
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <h1 className="font-sf-display text-[20px] font-semibold tracking-[-0.015em] text-[#1c1c1e]">
                Report incident
              </h1>
              <button
                onClick={dismissComposer}
                className="text-[14px] font-semibold text-[#ff3b30]"
              >
                Done
              </button>
            </div>
            <div className="inline-flex items-center rounded-full bg-[#f2f2f7] px-2.5 py-1 text-[11px] font-medium text-[#6e6e73]">
              {datasetStatusLabel}
            </div>
          </div>

          <div className="flex h-[38px] w-full items-center rounded-full bg-white/95 p-[3px] shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_1px_3px_rgba(0,0,0,0.08)]">
            <button
              onClick={() => handleModeSelect("ghost")}
              className={clsx(
                "h-full flex-1 rounded-full text-[14px] font-medium transition-all",
                activeMode === "ghost"
                  ? "bg-white text-[#1c1c1e] shadow-[0_1px_4px_rgba(0,0,0,0.12)]"
                  : "text-[#6e6e73]",
              )}
            >
              Ghost
            </button>
            <button
              onClick={() => handleModeSelect("public")}
              className={clsx(
                "h-full flex-1 rounded-full text-[14px] font-medium transition-all",
                activeMode === "public"
                  ? "bg-white text-[#1c1c1e] shadow-[0_1px_4px_rgba(0,0,0,0.12)]"
                  : "text-[#6e6e73]",
              )}
            >
              Public
            </button>
          </div>

          {pendingPin ? (
            <div className="rounded-[14px] bg-[#f7f7fa] p-3">
              <div className="text-[12px] text-[#6e6e73]">
                Pending pin at {pendingPin.lat.toFixed(4)}, {pendingPin.lng.toFixed(4)}
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={() => void startRecording()}
                  className="h-9 flex-1 rounded-[12px] bg-[#ff3b30] text-[13px] font-semibold text-white"
                >
                  Record here
                </button>
                <button
                  onClick={savePendingMarker}
                  className="h-9 flex-1 rounded-[12px] bg-white text-[13px] font-semibold text-[#1c1c1e] shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                >
                  Save as marker
                </button>
              </div>
            </div>
          ) : null}

          <div className="space-y-3">
            <div className="space-y-1.5">
              <label className="ml-1 text-[12px] font-medium text-[#6e6e73]">Incident title</label>
              <input
                value={incidentTitle}
                onChange={(event) => setIncidentTitle(event.target.value)}
                placeholder="What happened?"
                className="h-[44px] w-full rounded-[15px] bg-[#f2f2f7] px-4 text-[15px] text-[#1c1c1e] placeholder:text-[#8e8e93] focus:outline-none focus:ring-2 focus:ring-[#007aff]/20"
              />
            </div>

            <div className="space-y-1.5">
              <label className="ml-1 text-[12px] font-medium text-[#6e6e73]">Short description</label>
              <textarea
                value={incidentDescription}
                onChange={(event) => setIncidentDescription(event.target.value)}
                placeholder="Add context for responders"
                rows={2}
                className="w-full resize-none rounded-[15px] bg-[#f2f2f7] px-4 py-2.5 text-[15px] text-[#1c1c1e] placeholder:text-[#8e8e93] focus:outline-none focus:ring-2 focus:ring-[#007aff]/20"
              />
            </div>

            {activeMode === "public" ? (
              <div className="space-y-1.5">
                <label className="ml-1 text-[12px] font-medium text-[#6e6e73]">Display name</label>
                <input
                  value={displayName}
                  onChange={(event) => setDisplayName(event.target.value)}
                  placeholder="Your name"
                  className="h-[44px] w-full rounded-[15px] bg-[#f2f2f7] px-4 text-[15px] text-[#1c1c1e] placeholder:text-[#8e8e93] focus:outline-none focus:ring-2 focus:ring-[#007aff]/20"
                />
              </div>
            ) : null}
          </div>

          {modePrompt || cameraError || uploadError || gpsUnavailable ? (
            <div className="space-y-1">
              {modePrompt ? <p className="text-[12px] text-[#ff3b30]">{modePrompt}</p> : null}
              {cameraError ? <p className="text-[12px] text-[#ff3b30]">{cameraError}</p> : null}
              {uploadError ? <p className="text-[12px] text-[#ff3b30]">{uploadError}</p> : null}
              {gpsUnavailable && !pendingPin ? (
                <p className="text-[12px] text-[#6e6e73]">GPS unavailable. Drop a pin on the map first.</p>
              ) : null}
            </div>
          ) : null}

          <div className="flex items-center justify-start">
            <span className="inline-flex items-center rounded-full bg-white/70 px-2.5 py-1 text-[11px] font-medium text-[#8e8e93]">
              {statusMessage}
            </span>
          </div>

          {recordingState !== "idle" ? (
            <div className="relative aspect-video w-full overflow-hidden rounded-[15px] bg-black">
              <video ref={previewRef} muted autoPlay playsInline className="h-full w-full object-cover" />
              <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/50 px-2.5 py-1 backdrop-blur-md">
                <div className="nightcrawler-record-active h-2 w-2 rounded-full bg-[#ff3b30]" />
                <span className="text-[10px] font-semibold text-white">
                  {recordingState === "recording"
                    ? `Recording ${Math.floor(recordingElapsedSec / 60)
                        .toString()
                        .padStart(2, "0")}:${(recordingElapsedSec % 60)
                        .toString()
                        .padStart(2, "0")}`
                    : recordingState === "uploading"
                      ? "Uploading"
                      : "Preparing"}
                </span>
              </div>
            </div>
          ) : null}

          <button
            onClick={() => void handleRecordAction()}
            disabled={
              recordingState === "preparing" || recordingState === "uploading"
            }
            className={clsx(
              "h-[50px] w-full rounded-[15px] text-[17px] font-semibold transition-all active:scale-[0.98]",
              "bg-[#ff3b30] text-white",
              (recordingState === "preparing" || recordingState === "uploading") &&
                "cursor-not-allowed opacity-35",
            )}
          >
            {recordingState === "recording"
              ? "Stop recording"
              : recordingState === "preparing"
                ? "Preparing..."
                : recordingState === "uploading"
                  ? "Uploading..."
                  : "Record incident"}
          </button>

          {uploadError && chunksRef.current.length > 0 && canUpload ? (
            <button
              onClick={() => void retryUpload()}
              className="h-[44px] w-full rounded-[13px] bg-white text-[15px] font-semibold text-[#1c1c1e] shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
            >
              Retry upload
            </button>
          ) : null}
        </div>
      </section>

      {!isComposerOpen ? (
        <button
          onClick={showComposer}
          className="fixed bottom-4 left-1/2 z-40 -translate-x-1/2 rounded-full bg-[#ff3b30] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_8px_24px_rgba(255,59,48,0.35)]"
        >
          Open report sheet
        </button>
      ) : null}

      {toastMessage ? (
        <div className="pointer-events-none fixed bottom-3 left-1/2 z-[70] -translate-x-1/2 rounded-full bg-[#1c1c1e]/88 px-4 py-2 text-[12px] font-medium text-white backdrop-blur-lg">
          {toastMessage}
        </div>
      ) : null}
    </main>
  );
}
