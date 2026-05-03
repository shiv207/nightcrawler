import { NextResponse } from "next/server";
import Papa from "papaparse";

type Coordinates = {
  lat: number;
  lng: number;
};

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

type SeedResponse = {
  cityCenter: Coordinates | null;
  generatedAt: string;
  pins: SeedPin[];
};

type CrimeRow = {
  "Districts/Units"?: string;
  "IPC/BNS Crimes"?: string;
  "SLL Crimes"?: string;
};

type CrashRow = {
  Zone?: string;
  "Sub-division"?: string;
  Station?: string;
  "2025-Non Fatal"?: string;
  "2025-Fatal crashes"?: string;
  "2025-Total crashes"?: string;
};

const CRIME_DATASET_URL =
  "https://data.opencity.in/dataset/41789466-ddbc-4ea2-8e07-b48521a7f638/resource/90ef5e20-0e55-41d9-8a63-aceff7205d61/download/ka-district-wise-2025.csv";
const CRASH_DATASET_URL =
  "https://data.opencity.in/dataset/94e986d6-7836-4a8e-aa3f-273bee4ea795/resource/cf9acd17-f593-45b6-9b98-d3eab9d81143/download/btp_2025_station_wise.csv";

const geocodeCache = new Map<string, Coordinates | null>();
let responseCache: { expiresAt: number; payload: SeedResponse | null } = {
  expiresAt: 0,
  payload: null,
};

function parseCsv<T>(csv: string): T[] {
  const parsed = Papa.parse<T>(csv, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (header) => header.replace(/^\uFEFF/, "").trim(),
  });

  return parsed.data;
}

function parseNumber(value: string | undefined): number {
  if (!value) {
    return 0;
  }

  const sanitized = value.replace(/[^\d.-]/g, "");
  const numeric = Number(sanitized);

  return Number.isFinite(numeric) ? numeric : 0;
}

async function fetchCsv(url: string): Promise<string> {
  const response = await fetch(url, {
    next: { revalidate: 3600 },
    headers: {
      "Cache-Control": "no-cache",
    },
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`);
  }

  return response.text();
}

async function geocode(query: string): Promise<Coordinates | null> {
  if (geocodeCache.has(query)) {
    return geocodeCache.get(query) ?? null;
  }

  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("limit", "1");
  url.searchParams.set("countrycodes", "in");

  try {
    const response = await fetch(url, {
      headers: {
        "Accept-Language": "en",
        "User-Agent": "Nightcrawler/1.0",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      geocodeCache.set(query, null);
      return null;
    }

    const payload = (await response.json()) as Array<{
      lat: string;
      lon: string;
    }>;

    if (!payload.length) {
      geocodeCache.set(query, null);
      return null;
    }

    const coordinates = {
      lat: Number(payload[0].lat),
      lng: Number(payload[0].lon),
    };

    geocodeCache.set(query, coordinates);
    return coordinates;
  } catch {
    geocodeCache.set(query, null);
    return null;
  }
}

async function geocodeWithFallback(queries: string[]): Promise<Coordinates | null> {
  for (const query of queries) {
    const result = await geocode(query);
    if (result) {
      return result;
    }
  }

  return null;
}

async function buildSeedPayload(): Promise<SeedResponse> {
  const [crimeCsv, crashCsv] = await Promise.all([
    fetchCsv(CRIME_DATASET_URL),
    fetchCsv(CRASH_DATASET_URL),
  ]);

  const crimeRows = parseCsv<CrimeRow>(crimeCsv)
    .filter((row) => row["Districts/Units"] && /bengaluru|bangalore/i.test(row["Districts/Units"]))
    .slice(0, 4);

  const crashRows = parseCsv<CrashRow>(crashCsv)
    .filter((row) => row.Station && !/total/i.test(row.Station))
    .sort(
      (left, right) =>
        parseNumber(right["2025-Total crashes"]) - parseNumber(left["2025-Total crashes"]),
    )
    .slice(0, 10);

  const cityCenter = await geocodeWithFallback([
    "Bengaluru, Karnataka, India",
    "Bangalore, Karnataka, India",
  ]);

  const crimePins = await Promise.all(
    crimeRows.map(async (row, index) => {
      const unit = row["Districts/Units"]?.trim();
      if (!unit) {
        return null;
      }

      const coordinates = await geocodeWithFallback([
        `${unit}, Bengaluru, Karnataka, India`,
        `${unit} police, Karnataka, India`,
      ]);

      if (!coordinates) {
        return null;
      }

      const ipc = parseNumber(row["IPC/BNS Crimes"]);
      const sll = parseNumber(row["SLL Crimes"]);

      return {
        id: `crime-${index}-${unit.toLowerCase().replace(/\s+/g, "-")}`,
        lat: coordinates.lat,
        lng: coordinates.lng,
        title: unit,
        mode: "official" as const,
        source: "official-crime" as const,
        timestamp: new Date().toISOString(),
        timestampLabel: "Official Karnataka 2025 crime dataset",
        description: `${ipc.toLocaleString("en-IN")} IPC/BNS crimes and ${sll.toLocaleString("en-IN")} SLL crimes reported in 2025.`,
        statPrimary: `${ipc.toLocaleString("en-IN")} IPC/BNS`,
        statSecondary: `${sll.toLocaleString("en-IN")} SLL`,
        datasetUrl: CRIME_DATASET_URL,
      } satisfies SeedPin;
    }),
  );

  const accidentPins = await Promise.all(
    crashRows.map(async (row, index) => {
      const station = row.Station?.trim();
      if (!station) {
        return null;
      }

      const subdivision = row["Sub-division"]?.trim();
      const zone = row.Zone?.trim();

      const coordinates = await geocodeWithFallback([
        `${station} traffic police station, ${subdivision || zone || "Bengaluru"}, Karnataka, India`,
        `${station}, ${subdivision || zone || "Bengaluru"}, Bengaluru, Karnataka, India`,
        `${station}, Bengaluru, Karnataka, India`,
      ]);

      if (!coordinates) {
        return null;
      }

      const total = parseNumber(row["2025-Total crashes"]);
      const fatal = parseNumber(row["2025-Fatal crashes"]);
      const nonFatal = parseNumber(row["2025-Non Fatal"]);

      return {
        id: `accident-${index}-${station.toLowerCase().replace(/\s+/g, "-")}`,
        lat: coordinates.lat,
        lng: coordinates.lng,
        title: `${station} hotspot`,
        mode: "official" as const,
        source: "official-accident" as const,
        timestamp: new Date().toISOString(),
        timestampLabel: "Official Bengaluru Traffic Police 2025 crash dataset",
        description: `${total.toLocaleString("en-IN")} crashes recorded in 2025 around ${station}.`,
        statPrimary: `${total.toLocaleString("en-IN")} total`,
        statSecondary: `${fatal.toLocaleString("en-IN")} fatal / ${nonFatal.toLocaleString("en-IN")} non-fatal`,
        datasetUrl: CRASH_DATASET_URL,
      } satisfies SeedPin;
    }),
  );

  const pins: SeedPin[] = [...crimePins, ...accidentPins].flatMap((pin) => (pin ? [pin] : []));

  return {
    cityCenter,
    generatedAt: new Date().toISOString(),
    pins,
  };
}

export async function GET() {
  const now = Date.now();
  if (responseCache.payload && responseCache.expiresAt > now) {
    return NextResponse.json(responseCache.payload, {
      headers: {
        "Cache-Control": "public, max-age=1800, stale-while-revalidate=86400",
      },
    });
  }

  try {
    const payload = await buildSeedPayload();
    responseCache = {
      payload,
      expiresAt: now + 30 * 60 * 1000,
    };

    return NextResponse.json(payload, {
      headers: {
        "Cache-Control": "public, max-age=1800, stale-while-revalidate=86400",
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        error: error instanceof Error ? error.message : "Seed data generation failed.",
      },
      {
        status: 500,
      },
    );
  }
}
