import {
  CHOCTAW_BOUNDARY_FALLBACK,
  CHOCTAW_CULTURAL_SPECIES,
  DEFAULT_SCORE_WEIGHTS,
  classifyHistoricChoctawDistrict,
} from './choctawData.ts';
import {
  aspectDegreesToCardinal,
  buildResearchLinks,
  distancePointToPolylineM,
  getPolygonBoundingBox,
  getPolygonCentroid,
  haversineDistanceM,
  isValidFiniteCoord,
  isWithinOklahomaBounds,
  polygonAreaAcres,
  samplePolygonInterior,
} from './geometry.ts';
import {
  buildAcquisitionPlaybook,
  buildDueDiligenceFlags,
  classifyLandform,
  computeCompositeScore,
  evaluateSpeciesSuitability,
  matchGrantPrograms,
  scoreAcquisitionFeasibility,
  scoreCulturalSensitivity,
  scoreRivercaneAndFlora,
  scoreToTier,
} from './scoring.ts';
import type {
  BoundingBox,
  BoundaryContext,
  Coordinates,
  CriticalHabitatSummary,
  DataSourceStatus,
  ElevationTransectResult,
  ElevationTransectSample,
  EpaFacilitySummary,
  FemaFloodSummary,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  HydrologySummary,
  ImpairedWatersSummary,
  LandCoverSummary,
  NearbyStream,
  NearbyWetland,
  OilGasLiabilitySummary,
  ParcelScreeningResult,
  PlssLocation,
  ProtectedCorridorSummary,
  RoadAccessSummary,
  SamplePointSummary,
  ScoreWeights,
  ScreeningResult,
  SnappedPlssParcel,
  SoilSummary,
  TerrainSummary,
  WetlandSummary,
} from './types.ts';

const DEFAULT_TIMEOUT_MS = 8500;
const USER_AGENT = 'Tribal Land Reclamation-Choctaw-Land-Screening-PoC/3.0';

const PUBLIC_DISCLAIMERS = [
  'Public-data predictive screening only — NOT a substitute for official Oklahoma Archaeological Survey (OAS) or Choctaw Nation THPO restricted site file clearance.',
  'Under ARPA and NHPA Section 304, exact archaeological/burial locations are legally restricted and intentionally excluded from this public PoC.',
  'Direct satellite/LiDAR detection is feasible primarily for dense evergreen Giant Rivercane stands; understory and herbaceous species reflect habitat suitability models requiring ground verification.',
];

// Lightweight in-memory cache for repeated point/counts queries inside long-lived dev/serverless warm containers
const screeningCache = new Map<string, { value: ScreeningResult; expiresAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_MAX_ENTRIES = 120;

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS, retries = 1): Promise<T> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          'User-Agent': USER_AGENT,
          ...(init?.headers ?? {}),
        },
        signal: controller.signal,
      });
      if (!res.ok) {
        const retryable = res.status === 429 || res.status === 502 || res.status === 503 || res.status === 504;
        if (retryable && attempt < retries) {
          await new Promise((r) => setTimeout(r, 250 + Math.random() * 200));
          continue;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const payload = await res.json();
      if (payload?.error || (url.includes('/query?') && !Array.isArray(payload?.features))) {
        throw new Error(payload?.error?.message || 'No readable feature collection');
      }
      return payload as T;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 + Math.random() * 200));
        continue;
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Network request failed');
}

function emptySoil(): SoilSummary {
  return {
    mukey: null,
    musym: null,
    muname: null,
    componentName: null,
    componentPct: null,
    drainageClass: null,
    hydricRating: null,
    taxOrder: null,
    floodFrequency: null,
    waterTableDepthCm: null,
    isAlluvialOrFloodplain: false,
  };
}

function emptyHydrology(): HydrologySummary {
  return {
    nearestStreamDistanceM: null,
    nearestPerennialDistanceM: null,
    nearestNamedStream: null,
    streamsWithin2km: 0,
    perennialWithin2km: 0,
    streams: [],
  };
}

function emptyWetlands(): WetlandSummary {
  return {
    wetlandsWithin1km: 0,
    totalAcresWithin1km: 0,
    hasForestedWetland: false,
    hasShrubWetland: false,
    hasEmergentWetland: false,
    hasRiverine: false,
    dominantType: null,
    wetlands: [],
  };
}

function emptyPlss(): PlssLocation {
  return {
    plssId: null,
    stateAbbr: null,
    principalMeridianCode: null,
    principalMeridianName: null,
    townshipNo: null,
    townshipDir: null,
    rangeNo: null,
    rangeDir: null,
    townshipLabel: null,
    section: null,
    legalDescription: null,
  };
}

function parseNumericPixel(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val !== 'string') return null;
  const trimmed = val.trim();
  if (!trimmed || trimmed.toLowerCase() === 'nodata') return null;
  const num = Number.parseFloat(trimmed);
  return Number.isFinite(num) ? num : null;
}

/**
 * 1. USGS 3DEP Bare-Earth Elevation, Slope Degrees, and Aspect Degrees.
 * IMPORTANT: ImageServer identify MUST receive JSON geometry with spatialReference.wkid = 4326;
 * passing bare `lon,lat&sr=4326` causes ImageServer to misinterpret degrees as Web Mercator meters.
 */
async function fetchTerrain(lat: number, lon: number, soil: SoilSummary): Promise<{ data: TerrainSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const baseUrl = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/identify';
  const geom = JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } });

  const identify = async (rasterFunction: string): Promise<number | null> => {
    const params = new URLSearchParams({
      geometry: geom,
      geometryType: 'esriGeometryPoint',
      renderingRule: JSON.stringify({ rasterFunction }),
      returnGeometry: 'false',
      returnCatalogItems: 'false',
      f: 'json',
    });
    const res = await fetchJsonWithTimeout<{ value?: unknown }>(`${baseUrl}?${params.toString()}`, undefined, 6500);
    return parseNumericPixel(res.value);
  };

  let elevationM: number | null = null;
  let slopeDeg: number | null = null;
  let aspectDeg: number | null = null;
  let source = 'USGS 3DEP ImageServer';
  let statusKind: DataSourceStatus['status'] = 'ok';
  let message = 'Bare-earth elevation, slope, and aspect retrieved.';

  const [elRes, slRes, aspRes] = await Promise.allSettled([
    identify('None'),
    identify('Slope Degrees'),
    identify('Aspect Degrees'),
  ]);
  elevationM = elRes.status === 'fulfilled' ? elRes.value : null;
  slopeDeg = slRes.status === 'fulfilled' ? slRes.value : null;
  aspectDeg = aspRes.status === 'fulfilled' ? aspRes.value : null;

  if (elRes.status === 'rejected' || slRes.status === 'rejected' || aspRes.status === 'rejected') {
    statusKind = 'fallback';
    message = 'One or more 3DEP raster functions timed out; using available values/EPQS fallback.';
  }

  // Fallback to EPQS for elevation if needed
  if (elevationM === null) {
    try {
      const epqs = await fetchJsonWithTimeout<{ value?: unknown }>(
        `https://epqs.nationalmap.gov/v1/json?x=${encodeURIComponent(String(lon))}&y=${encodeURIComponent(String(lat))}&wkid=4326&units=Meters`,
        undefined,
        6500,
      );
      elevationM = parseNumericPixel(epqs.value);
      source = 'USGS EPQS (Fallback)';
      if (elevationM !== null && statusKind === 'ok') {
        statusKind = 'fallback';
        message = 'Elevation retrieved via USGS EPQS fallback.';
      }
    } catch {
      if (slopeDeg === null) {
        statusKind = 'error';
        message = 'Both USGS 3DEP and EPQS elevation queries failed.';
      }
    }
  }

  const partial: TerrainSummary = {
    elevationM,
    elevationFt: elevationM !== null ? elevationM * 3.28084 : null,
    slopeDeg,
    aspectDeg,
    aspectCardinal: aspectDegreesToCardinal(aspectDeg),
    landformClass: '',
    source,
  };
  partial.landformClass = classifyLandform(partial, soil);

  return {
    data: partial,
    status: {
      id: 'usgs-3dep',
      label: '3DEP Bare-Earth LiDAR DEM',
      agency: 'USGS',
      status: statusKind,
      message,
      latencyMs: Date.now() - start,
    },
  };
}

/**
 * 2. USDA NRCS SSURGO Soil Data Access (Tabular POST).
 * Coordinates are validated as finite numbers before WKT interpolation.
 */
async function fetchSoil(lat: number, lon: number): Promise<{ data: SoilSummary; status: DataSourceStatus }> {
  const start = Date.now();
  if (!isValidFiniteCoord(lat, lon)) {
    return {
      data: emptySoil(),
      status: {
        id: 'usda-ssurgo',
        label: 'SSURGO Soils',
        agency: 'USDA NRCS',
        status: 'error',
        message: 'Invalid coordinates supplied to SSURGO query.',
        latencyMs: 0,
      },
    };
  }

  const fLon = lon.toFixed(6);
  const fLat = lat.toFixed(6);
  const query = `SELECT TOP 1 mu.mukey, mu.musym, mu.muname, c.compname, c.comppct_r, c.drainagecl, c.hydricrating, c.taxorder, muagg.flodfreqdcd, muagg.wtdepannmin, mu.farmlndcl, c.hydgrp, c.slope_r, c.nirrcapcl, c.tfact
FROM mapunit mu
INNER JOIN component c ON c.mukey = mu.mukey AND c.majcompflag = 'Yes'
LEFT JOIN muaggatt muagg ON muagg.mukey = mu.mukey
WHERE mu.mukey IN (SELECT * FROM SDA_Get_Mukey_from_intersection_with_WktWgs84('point(${fLon} ${fLat})'))
ORDER BY c.comppct_r DESC`;

  try {
    const res = await fetchJsonWithTimeout<{ Table?: (string | null)[][] }>(
      'https://sdmdataaccess.sc.egov.usda.gov/Tabular/post.rest',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, format: 'JSON+COLUMNNAME' }),
      },
    );

    const rows = res.Table ?? [];
    if (rows.length < 2) {
      return {
        data: emptySoil(),
        status: {
          id: 'usda-ssurgo',
          label: 'SSURGO Soils',
          agency: 'USDA NRCS',
          status: 'empty',
          message: 'No SSURGO map unit returned (waterbody or unsurveyed pixel).',
          latencyMs: Date.now() - start,
        },
      };
    }

    const r = rows[1];
    const muname = r[2] ?? null;
    const taxOrder = r[7] ?? null;
    const floodFrequency = r[8] ?? null;
    const munLower = (muname ?? '').toLowerCase();
    const floodLower = (floodFrequency ?? '').toLowerCase();
    const isAlluvialOrFloodplain =
      floodLower.includes('frequent') ||
      floodLower.includes('occasional') ||
      floodLower.includes('rare') ||
      munLower.includes('flood') ||
      munLower.includes('bottom') ||
      munLower.includes('alluv') ||
      munLower.includes('terrace') ||
      (taxOrder ?? '').toLowerCase() === 'entisols';

    return {
      data: {
        farmland:r[10]??null,hydrologicGroup:r[11]??null,componentSlopePct:r[12]??null,capability:r[13]??null,soilLossTolerance:r[14]??null,
        mukey: r[0] ?? null,
        musym: r[1] ?? null,
        muname,
        componentName: r[3] ?? null,
        componentPct: r[4] !== null ? Number(r[4]) : null,
        drainageClass: r[5] ?? null,
        hydricRating: r[6] ?? null,
        taxOrder,
        floodFrequency,
        waterTableDepthCm: r[9] !== null ? Number(r[9]) : null,
        isAlluvialOrFloodplain,
      },
      status: {
        id: 'usda-ssurgo',
        label: 'SSURGO Soils',
        agency: 'USDA NRCS',
        status: 'ok',
        message: muname ?? 'Soil map unit retrieved.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: emptySoil(),
      status: {
        id: 'usda-ssurgo',
        label: 'SSURGO Soils',
        agency: 'USDA NRCS',
        status: 'error',
        message: `USDA SDA query failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 3. USGS National Hydrography Dataset (NHD) Flowlines within 2,000 meters.
 */
async function fetchHydrology(lat: number, lon: number): Promise<{ data: HydrologySummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams({
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    outSR: '4326',
    distance: '2000',
    units: 'esriSRUnit_Meter',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'gnis_name,ftype,fcode,permanent_identifier',
    returnGeometry: 'true',
    resultRecordCount: '120',
    f: 'json',
  });

  try {
    const res = await fetchJsonWithTimeout<{
      features?: {
        attributes?: { gnis_name?: string | null; ftype?: number; fcode?: number; permanent_identifier?: string };
        geometry?: { paths?: number[][][] };
      }[];
    }>(`https://hydro.nationalmap.gov/arcgis/rest/services/nhd/MapServer/6/query?${params.toString()}`);

    const origin: Coordinates = { lat, lon };
    const streams: NearbyStream[] = (res.features ?? [])
      .map((f) => {
        const attrs = f.attributes ?? {};
        const fcode = typeof attrs.fcode === 'number' ? attrs.fcode : null;
        const ftype = typeof attrs.ftype === 'number' ? attrs.ftype : null;
        let classification: NearbyStream['classification'] = 'other';
        if (fcode === 46006) classification = 'perennial';
        else if (fcode === 46003 || fcode === 46007) classification = 'intermittent';
        else if (ftype === 558 || fcode === 55800) classification = 'artificial';

        let dist = 2000;
        const paths = f.geometry?.paths ?? [];
        for (const path of paths) {
          const d = distancePointToPolylineM(origin, path);
          if (d < dist) dist = d;
        }

        return {
          name: attrs.gnis_name?.trim() || null,
          fcode,
          ftype,
          classification,
          distanceM: Math.round(dist),
          permanentId: attrs.permanent_identifier ?? null,
        };
      })
      .sort((a, b) => a.distanceM - b.distanceM);

    const perennial = streams.filter((s) => s.classification === 'perennial' || s.classification === 'artificial');
    const named = streams.find((s) => s.name !== null);

    return {
      data: {
        nearestStreamDistanceM: streams.length > 0 ? streams[0].distanceM : null,
        nearestPerennialDistanceM: perennial.length > 0 ? perennial[0].distanceM : null,
        nearestNamedStream: named?.name ?? null,
        streamsWithin2km: streams.length,
        perennialWithin2km: perennial.length,
        streams: streams.slice(0, 8),
      },
      status: {
        id: 'usgs-nhd',
        label: 'NHD Hydrography Flowlines',
        agency: 'USGS',
        status: streams.length > 0 ? 'ok' : 'empty',
        message: streams.length > 0 ? `${streams.length} flowlines within 2 km.` : 'No flowlines within 2 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: emptyHydrology(),
      status: {
        id: 'usgs-nhd',
        label: 'NHD Hydrography Flowlines',
        agency: 'USGS',
        status: 'error',
        message: `USGS NHD failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 4. USFWS National Wetlands Inventory (NWI) within 1,000 meters.
 */
async function fetchWetlands(lat: number, lon: number): Promise<{ data: WetlandSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams({
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    distance: '1000',
    units: 'esriSRUnit_Meter',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'ATTRIBUTE,WETLAND_TYPE,ACRES',
    returnGeometry: 'false',
    resultRecordCount: '120',
    f: 'json',
  });

  try {
    const res = await fetchJsonWithTimeout<{
      features?: { attributes?: { ATTRIBUTE?: string; WETLAND_TYPE?: string; ACRES?: number } }[];
    }>(`https://fwspublicservices.wim.usgs.gov/wetlandsmapservice/rest/services/Wetlands/MapServer/0/query?${params.toString()}`);

    const list: NearbyWetland[] = (res.features ?? []).map((f) => {
      const attr = f.attributes?.ATTRIBUTE ?? '';
      const wtype = f.attributes?.WETLAND_TYPE ?? 'Wetland';
      const acres = Number(f.attributes?.ACRES ?? 0);
      return {
        attribute: attr,
        wetlandType: wtype,
        acres: Number.isFinite(acres) ? acres : 0,
        isForestedOrShrub: attr.startsWith('PFO') || attr.startsWith('PSS') || wtype.toLowerCase().includes('forested'),
        isRiverine: attr.startsWith('R') || wtype.toLowerCase().includes('riverine'),
      };
    });

    const totalAcres = list.reduce((s, w) => s + w.acres, 0);
    const typeCounts = new Map<string, number>();
    for (const w of list) {
      typeCounts.set(w.wetlandType, (typeCounts.get(w.wetlandType) ?? 0) + 1);
    }
    const dominantType = [...typeCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    return {
      data: {
        wetlandsWithin1km: list.length,
        totalAcresWithin1km: Number(totalAcres.toFixed(2)),
        hasForestedWetland: list.some((w) => w.attribute.startsWith('PFO') || w.wetlandType.toLowerCase().includes('forested')),
        hasShrubWetland: list.some((w) => w.attribute.startsWith('PSS')),
        hasEmergentWetland: list.some((w) => w.attribute.startsWith('PEM') || w.attribute.startsWith('PAB')),
        hasRiverine: list.some((w) => w.isRiverine),
        dominantType,
        wetlands: list.sort((a, b) => b.acres - a.acres).slice(0, 8),
      },
      status: {
        id: 'usfws-nwi',
        label: 'National Wetlands Inventory',
        agency: 'USFWS',
        status: list.length > 0 ? 'ok' : 'empty',
        message: list.length > 0 ? `${list.length} wetland features near the point (1 km query). Full feature areas extend beyond this radius.` : 'No NWI wetlands within 1 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: emptyWetlands(),
      status: {
        id: 'usfws-nwi',
        label: 'National Wetlands Inventory',
        agency: 'USFWS',
        status: 'error',
        message: `USFWS NWI failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 5. BLM PLSS CadNSDI — Township/Range & Section (Indian Meridian = Code 17 in OK).
 */
async function fetchPlss(lat: number, lon: number): Promise<{ data: PlssLocation; status: DataSourceStatus }> {
  const start = Date.now();
  const base = 'https://gis.blm.gov/arcgis/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer';
  const makeUrl = (layer: number, outFields: string) => {
    const p = new URLSearchParams({
      geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
      geometryType: 'esriGeometryPoint',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields,
      returnGeometry: 'false',
      f: 'json',
    });
    return `${base}/${layer}/query?${p.toString()}`;
  };

  try {
    const [twpRes, secRes] = await Promise.all([
      fetchJsonWithTimeout<{ features?: { attributes?: Record<string, string | null> }[] }>(
        makeUrl(1, 'STATEABBR,PRINMERCD,TWNSHPNO,TWNSHPDIR,RANGENO,RANGEDIR,TWNSHPLAB'),
      ),
      fetchJsonWithTimeout<{ features?: { attributes?: Record<string, string | null> }[] }>(
        makeUrl(2, 'PLSSID,FRSTDIVNO,FRSTDIVLAB,FRSTDIVID'),
      ),
    ]);

    const t = twpRes.features?.[0]?.attributes;
    const s = secRes.features?.[0]?.attributes;
    if (!t && !s) {
      return {
        data: emptyPlss(),
        status: {
          id: 'blm-plss',
          label: 'PLSS CadNSDI Legal Description',
          agency: 'BLM',
          status: 'empty',
          message: 'No PLSS section polygon intersected.',
          latencyMs: Date.now() - start,
        },
      };
    }

    const secNum = s?.FRSTDIVNO ? String(Number.parseInt(s.FRSTDIVNO, 10) || s.FRSTDIVNO) : null;
    const twpLabel = t?.TWNSHPLAB ?? null;
    const merCode = t?.PRINMERCD ?? null;
    const merName = merCode === '17' ? 'Indian Meridian' : merCode === '11' ? 'Cimarron Meridian' : merCode ? `Meridian ${merCode}` : null;
    const legalParts = [
      secNum ? `Sec. ${secNum}` : null,
      twpLabel ? `T${twpLabel.replace(/\s+/g, ' R')}` : null,
      merName,
      t?.STATEABBR ?? 'OK',
    ].filter(Boolean);

    return {
      data: {
        plssId: s?.PLSSID ?? null,
        stateAbbr: t?.STATEABBR ?? 'OK',
        principalMeridianCode: merCode,
        principalMeridianName: merName,
        townshipNo: t?.TWNSHPNO ?? null,
        townshipDir: t?.TWNSHPDIR ?? null,
        rangeNo: t?.RANGENO ?? null,
        rangeDir: t?.RANGEDIR ?? null,
        townshipLabel: twpLabel,
        section: secNum,
        legalDescription: legalParts.join(', '),
      },
      status: {
        id: 'blm-plss',
        label: 'PLSS CadNSDI Legal Description',
        agency: 'BLM',
        status: 'ok',
        message: legalParts.join(', '),
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: emptyPlss(),
      status: {
        id: 'blm-plss',
        label: 'PLSS CadNSDI Legal Description',
        agency: 'BLM',
        status: 'error',
        message: `BLM PLSS failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 6. U.S. Census TIGERweb — Choctaw OTSA reservation check + County lookup.
 */
async function fetchBoundaryContext(lat: number, lon: number): Promise<{ data: BoundaryContext; status: DataSourceStatus }> {
  const start = Date.now();
  const makeQuery = (url: string, outFields: string) => {
    const p = new URLSearchParams({
      geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
      geometryType: 'esriGeometryPoint',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields,
      returnGeometry: 'false',
      f: 'json',
    });
    return `${url}?${p.toString()}`;
  };

  try {
    const [otsaRes, countyRes] = await Promise.all([
      fetchJsonWithTimeout<{ features?: { attributes?: { NAME?: string; GEOID?: string } }[] }>(
        makeQuery(
          'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/AIANNHA/MapServer/7/query',
          'NAME,GEOID,BASENAME',
        ),
      ),
      fetchJsonWithTimeout<{ features?: { attributes?: { NAME?: string; BASENAME?: string; GEOID?: string } }[] }>(
        makeQuery(
          'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query',
          'NAME,BASENAME,GEOID',
        ),
      ),
    ]);

    const otsa = otsaRes.features?.[0]?.attributes;
    const cty = countyRes.features?.[0]?.attributes;
    const isChoctaw = Boolean(otsa?.NAME?.toLowerCase().includes('choctaw'));
    const countyName = cty?.BASENAME ?? cty?.NAME?.replace(/\s+County$/i, '') ?? null;

    return {
      data: {
        inChoctawReservation: isChoctaw,
        tribalAreaName: otsa?.NAME ?? null,
        tribalGeoid: otsa?.GEOID ?? null,
        countyName,
        countyFips: cty?.GEOID ?? null,
      },
      status: {
        id: 'census-tiger',
        label: 'Reservation & County Boundary',
        agency: 'U.S. Census TIGERweb',
        status: 'ok',
        message: `${countyName ?? 'Unknown'} County · ${isChoctaw ? 'Inside Choctaw OTSA' : otsa?.NAME ?? 'Outside Choctaw OTSA'}`,
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: {
        inChoctawReservation: false,
        tribalAreaName: null,
        tribalGeoid: null,
        countyName: null,
        countyFips: null,
      },
      status: {
        id: 'census-tiger',
        label: 'Reservation & County Boundary',
        agency: 'U.S. Census TIGERweb',
        status: 'error',
        message: `TIGERweb lookup failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 7. GBIF Occurrence Records (~15 km box) — collapsed into 1 single batched request using all 15 taxonKeys.
 */
async function fetchGbifNearby(lat: number, lon: number): Promise<{ data: GbifRecord[]; status: DataSourceStatus }> {
  const start = Date.now();
  const deltaLat = 0.135; // ~15 km
  const deltaLon = 0.165;

  try {
    const p = new URLSearchParams({
      hasCoordinate: 'true',
      decimalLatitude: `${(lat - deltaLat).toFixed(4)},${(lat + deltaLat).toFixed(4)}`,
      decimalLongitude: `${(lon - deltaLon).toFixed(4)},${(lon + deltaLon).toFixed(4)}`,
      limit: '80',
    });
    for (const sp of CHOCTAW_CULTURAL_SPECIES) {
      p.append('taxonKey', String(sp.gbifTaxonKey));
    }

    const res = await fetchJsonWithTimeout<{
      results?: {
        key: number;
        taxonKey?: number;
        speciesKey?: number;
        scientificName?: string;
        species?: string;
        decimalLatitude?: number;
        decimalLongitude?: number;
        eventDate?: string;
        basisOfRecord?: string;
        locality?: string;
        datasetName?: string;
        county?: string;
        coordinateUncertaintyInMeters?: number;
      }[];
    }>(`https://api.gbif.org/v1/occurrence/search?${p.toString()}`, undefined, 6500);

    const byKey = new Map(CHOCTAW_CULTURAL_SPECIES.map((s) => [s.gbifTaxonKey, s]));
    const bySci = new Map(CHOCTAW_CULTURAL_SPECIES.map((s) => [s.scientificName.toLowerCase(), s]));
    const records: GbifRecord[] = [];
    for (const r of res.results ?? []) {
      if (typeof r.decimalLatitude !== 'number' || typeof r.decimalLongitude !== 'number') continue;
      const matched =
        (r.speciesKey ? byKey.get(r.speciesKey) : undefined) ??
        (r.taxonKey ? byKey.get(r.taxonKey) : undefined) ??
        bySci.get((r.species ?? r.scientificName ?? '').toLowerCase());
      const sci = matched?.scientificName ?? r.species ?? r.scientificName ?? 'Unknown';
      records.push({
        key: r.key,
        scientificName: sci,
        commonName: matched?.commonName ?? null,
        lat: r.decimalLatitude,
        lon: r.decimalLongitude,
        eventDate: r.eventDate ?? null,
        basisOfRecord: r.basisOfRecord ?? null,
        locality: r.locality ?? null,
        datasetName: r.datasetName ?? null,
        county: r.county ?? null,
        coordinateUncertaintyM: r.coordinateUncertaintyInMeters ?? null,
      });
    }

    return {
      data: records,
      status: {
        id: 'gbif',
        label: 'Botanical Occurrence Records (15 Taxa)',
        agency: 'GBIF',
        status: records.length > 0 ? 'ok' : 'empty',
        message: records.length > 0 ? `${records.length} cultural plant records within ~15 km (batched).` : 'No public GBIF records within ~15 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: [],
      status: {
        id: 'gbif',
        label: 'Botanical Occurrence Records (15 Taxa)',
        agency: 'GBIF',
        status: 'error',
        message: `GBIF failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 8. Oklahoma Corporation Commission (OCC) RBDMS Oil/Gas & Orphan Wells within ~1 km envelope (or full parcel bbox).
 */
async function fetchOccWells(
  lat: number,
  lon: number,
  envelope?: BoundingBox,
): Promise<{ data: OilGasLiabilitySummary; status: DataSourceStatus }> {
  const start = Date.now();
  const dLat = 0.009; // ~1 km
  const dLon = 0.011;
  const geom = JSON.stringify({
    xmin: envelope ? envelope.west - dLon : lon - dLon,
    ymin: envelope ? envelope.south - dLat : lat - dLat,
    xmax: envelope ? envelope.east + dLon : lon + dLon,
    ymax: envelope ? envelope.north + dLat : lat + dLat,
    spatialReference: { wkid: 4326 },
  });
  const params = new URLSearchParams({
    geometry: geom,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'api,well_name,operator,wellstatus,welltype',
    returnGeometry: 'false',
    resultRecordCount: '200',
    f: 'json',
  });
  const empty: OilGasLiabilitySummary = {
    wellsWithin1km: 0,
    activeWells: 0,
    inactiveWells: 0,
    orphanWells: 0,
    pluggedWells: 0,
    riskLevel: 'Unknown',
    nearestWells: [],
  };

  try {
    const res = await fetchJsonWithTimeout<{
      features?: { attributes?: Record<string, string | null> }[];
    }>(
      `https://gis.occ.ok.gov/server/rest/services/Hosted/RBDMS_WELLS/FeatureServer/2/query?${params.toString()}`,
      undefined,
      7000,
    );
    const feats = res.features ?? [];
    let activeWells = 0;
    let inactiveWells = 0;
    let orphanWells = 0;
    let pluggedWells = 0;
    const nearestWells = feats.slice(0, 6).map((f) => {
      const a = f.attributes ?? {};
      const st = (a.wellstatus ?? 'UNKNOWN').toUpperCase();
      return {
        api: a.api ?? null,
        wellName: a.well_name ?? null,
        operator: a.operator ?? null,
        status: st,
        wellType: a.welltype ?? null,
      };
    });
    for (const f of feats) {
      const st = (f.attributes?.wellstatus ?? '').toUpperCase();
      if (st.includes('ORPHAN') || st === 'OR') orphanWells++;
      else if (st === 'IN' || st.includes('INACT') || st.includes('SHUT') || st === 'SI' || st === 'TA') inactiveWells++;
      else if (st === 'PA' || st.includes('PLUG') || st === 'DRY' || st === 'AB') pluggedWells++;
      else if (st === 'AC' || st.includes('ACT') || st === 'PR' || st === 'OT') activeWells++;
      // Unknown codes remain unclassified.
    }
    const riskLevel: OilGasLiabilitySummary['riskLevel'] =
      orphanWells > 0 || inactiveWells > 0
        ? 'High'
        : activeWells > 0
          ? 'Moderate'
          : feats.length > pluggedWells ? 'Unknown' : pluggedWells > 0
            ? 'Low'
            : 'Clear';

    return {
      data: { wellsWithin1km: feats.length, activeWells, inactiveWells, orphanWells, pluggedWells, riskLevel, nearestWells },
      status: {
        id: 'occ-wells',
        label: 'Oil/Gas & Orphan Wells',
        agency: 'OCC RBDMS',
        status: feats.length > 0 ? 'ok' : 'empty',
        message: feats.length > 0 ? `${feats.length} well(s) within ~1 km (${riskLevel} risk).` : 'No OCC wells within ~1 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: empty,
      status: {
        id: 'occ-wells',
        label: 'Oil/Gas & Orphan Wells',
        agency: 'OCC RBDMS',
        status: 'error',
        message: `OCC query failed: ${err instanceof Error ? err.message : 'timeout'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 9. FEMA National Flood Hazard Layer (NFHL) floodway / SFHA zone lookup.
 */
async function fetchFemaFlood(lat: number, lon: number): Promise<{ data: FemaFloodSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams({
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'FLD_ZONE,ZONE_SUBTY,SFHA_TF',
    returnGeometry: 'false',
    f: 'json',
  });
  const fallback: FemaFloodSummary = {
    zone: 'Unverified',
    subtype: null,
    isSpecialFloodHazardArea: false,
    summary: 'Flood status unknown. Check FEMA mapping and local flood records.',
  };

  try {
    const res = await fetchJsonWithTimeout<{
      features?: { attributes?: { FLD_ZONE?: string; ZONE_SUBTY?: string; SFHA_TF?: string } }[];
    }>(
      `https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query?${params.toString()}`,
      undefined,
      7000,
    );
    const a = res.features?.[0]?.attributes;
    if (!a?.FLD_ZONE) {
      return {
        data: fallback,
        status: { id: 'fema-nfhl', label: 'FEMA Flood Hazard Zone', agency: 'FEMA', status: 'empty', message: 'No zone returned. Verify flood status.', latencyMs: Date.now() - start },
      };
    }
    const zone = a.FLD_ZONE;
    const isSfha = (a.SFHA_TF ?? '').toUpperCase() === 'T' || /^A|^V/i.test(zone);
    return {
      data: {
        zone,
        subtype: a.ZONE_SUBTY ?? null,
        isSpecialFloodHazardArea: isSfha,
        summary: isSfha ? `Special Flood Hazard Area (${zone}${a.ZONE_SUBTY ? ` — ${a.ZONE_SUBTY}` : ''}).` : `Mapped FEMA zone (${zone}).`,
      },
      status: { id: 'fema-nfhl', label: 'FEMA Flood Hazard Zone', agency: 'FEMA', status: 'ok', message: `Zone ${zone}`, latencyMs: Date.now() - start },
    };
  } catch (err) {
    return {
      data: fallback,
      status: { id: 'fema-nfhl', label: 'FEMA Flood Hazard Zone', agency: 'FEMA', status: 'error', message: `FEMA failed: ${err instanceof Error ? err.message : 'timeout'}`, latencyMs: Date.now() - start },
    };
  }
}

/**
 * 10. USGS PAD-US Protected Areas adjacency within 3 km (filtering out the Choctaw OTSA proclamation itself).
 */
async function fetchProtectedCorridor(lat: number, lon: number): Promise<{ data: ProtectedCorridorSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams({
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    distance: '3000',
    units: 'esriSRUnit_Meter',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'Unit_Nm,Category,Pub_Access,MngTp_Desc,MngNm_Desc,DesTp_Desc,GIS_Acres',
    returnGeometry: 'false',
    resultRecordCount: '20',
    f: 'json',
  });
  const empty: ProtectedCorridorSummary = {
    adjacentUnitsCount: 0,
    nearestUnitName: null,
    nearestManager: null,
    totalProtectedAcres: 0,
    units: [],
  };

  try {
    const res = await fetchJsonWithTimeout<{
      features?: { attributes?: Record<string, string | number | null> }[];
    }>(
      `https://services.arcgis.com/v01gqwM5QqNysAAi/ArcGIS/rest/services/PADUS_Public_Access/FeatureServer/0/query?${params.toString()}`,
      undefined,
      7000,
    );
    const units = (res.features ?? [])
      .map((f) => f.attributes ?? {})
      .filter((a) => {
        const nm = String(a.Unit_Nm ?? '').toLowerCase();
        // Exclude the reservation proclamation polygon itself so we count true adjacent parks/forests/WMAs
        return nm && !(nm.includes('choctaw') && nm.includes('tribal statistical'));
      })
      .map((a) => ({
        name: String(a.Unit_Nm),
        manager: a.MngNm_Desc ? String(a.MngNm_Desc) : null,
        managerType: a.MngTp_Desc ? String(a.MngTp_Desc) : null,
        designation: a.DesTp_Desc ? String(a.DesTp_Desc) : null,
        acres: Number(a.GIS_Acres ?? 0) || 0,
      }))
      .sort((a, b) => b.acres - a.acres);

    const uniqueByName = Array.from(new Map(units.map((u) => [u.name, u])).values()).slice(0, 6);
    const totalProtectedAcres = uniqueByName.reduce((s, u) => s + u.acres, 0);

    return {
      data: {
        adjacentUnitsCount: uniqueByName.length,
        nearestUnitName: uniqueByName[0]?.name ?? null,
        nearestManager: uniqueByName[0]?.manager ?? null,
        totalProtectedAcres: Math.round(totalProtectedAcres),
        units: uniqueByName,
      },
      status: {
        id: 'usgs-padus',
        label: 'Protected Corridor Adjacency',
        agency: 'USGS PAD-US',
        status: uniqueByName.length > 0 ? 'ok' : 'empty',
        message: uniqueByName.length > 0 ? `${uniqueByName.length} adjacent protected unit(s) within 3 km.` : 'No adjacent PAD-US units within 3 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: empty,
      status: { id: 'usgs-padus', label: 'Protected Corridor Adjacency', agency: 'USGS PAD-US', status: 'error', message: `PAD-US failed: ${err instanceof Error ? err.message : 'timeout'}`, latencyMs: Date.now() - start },
    };
  }
}

/**
 * 11. EPA ATTAINS 303(d) Impaired Waters within 5 km — links tracts directly to nitrogen-filtration buffer grants.
 */
async function fetchImpairedWaters(lat: number, lon: number): Promise<{ data: ImpairedWatersSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams({
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    distance: '5000',
    units: 'esriSRUnit_Meter',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'assessmentunitname,overallstatus,isimpaired',
    returnGeometry: 'false',
    resultRecordCount: '100',
    f: 'json',
  });
  const empty: ImpairedWatersSummary = {
    hasImpairedWaterWithin5km: false,
    impairedUnits: [],
    estimatedNitrogenBenefitNote: 'Assessment unavailable. Verify impaired waters with EPA.',
  };

  try {
    type Unit = {attributes:{assessmentunitname?:string;assessmentunitidentifier?:string;overallstatus?:string;isimpaired?:string;organizationid?:string}};
    params.set('outFields','assessmentunitname,assessmentunitidentifier,organizationid,overallstatus,isimpaired');
    params.set('resultRecordCount','250');
    const parts=await Promise.allSettled([1,2].map(layer=>fetchJsonWithTimeout<{features:Unit[];exceededTransferLimit?:boolean}>(
      'https://gispub.epa.gov/arcgis/rest/services/OW/ATTAINS_Assessment/MapServer/'+layer+'/query?'+params,undefined,7000,0)));
    if(parts.every(p=>p.status==='rejected'))throw Error('Lines and areas unavailable');
    const partial=parts.some(p=>p.status==='rejected'||p.value.exceededTransferLimit);
    const units=new Map<string,ImpairedWatersSummary['impairedUnits'][number]>();
    for(const part of parts)if(part.status==='fulfilled')for(const {attributes:a} of part.value.features){
      const status=a.overallstatus??'Unknown';
      const isImpaired=/^y(es)?$/i.test(a.isimpaired??'') || /not support|^impaired/i.test(status);
      const name=a.assessmentunitname??a.assessmentunitidentifier??'Unnamed water';
      const key=[a.organizationid,a.assessmentunitidentifier??name].join('/');
      if(!units.has(key)||isImpaired)units.set(key,{name,status,isImpaired,sourceId:key});
    }
    const list=[...units.values()].sort((a,b)=>Number(b.isImpaired)-Number(a.isImpaired));
    const hasImpaired=list.some(u=>u.isImpaired);

    return {
      data: {
        hasImpairedWaterWithin5km: hasImpaired,
        impairedUnits: list.slice(0, 6),
        estimatedNitrogenBenefitNote: hasImpaired
          ? 'Check the listed cause and watershed plan before selecting buffer treatments.'
          : 'No impairment flag in returned records. Confirm assessment coverage.',
      },
      status: {
        id: 'epa-attains',
        label: 'ATTAINS assessed waters',
        agency: 'U.S. EPA',
        status: partial ? 'fallback' : list.length > 0 ? 'ok' : 'empty',
        message: partial ? 'Partial EPA coverage. Verify reaches and water bodies.' : hasImpaired ? 'Impaired waterway within 5 km!' : list.length > 0 ? `${list.length} assessed reach(es) within 5 km.` : 'No assessed reaches within 5 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: empty,
      status: { id: 'epa-attains', label: 'ATTAINS assessed waters', agency: 'U.S. EPA', status: 'error', message: `EPA ATTAINS failed: ${err instanceof Error ? err.message : 'timeout'}`, latencyMs: Date.now() - start },
    };
  }
}

const NLCD_CLASS_NAMES: Record<number, string> = {
  11: 'Open Water',
  21: 'Developed, Open Space',
  22: 'Developed, Low Intensity',
  23: 'Developed, Medium Intensity',
  24: 'Developed, High Intensity',
  31: 'Barren Land',
  41: 'Deciduous Forest',
  42: 'Evergreen Forest',
  43: 'Mixed Forest',
  52: 'Shrub/Scrub',
  71: 'Grassland/Herbaceous',
  81: 'Pasture/Hay',
  82: 'Cultivated Crops',
  90: 'Woody Wetlands',
  95: 'Emergent Herbaceous Wetlands',
};

/**
 * 12. MRLC NLCD 2021 Land Cover & Tree Canopy Cover % (WMS GetFeatureInfo).
 */
async function fetchLandCover(lat: number, lon: number): Promise<{ data: LandCoverSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const d = 0.001;
  const bbox = `${(lon - d).toFixed(5)},${(lat - d).toFixed(5)},${(lon + d).toFixed(5)},${(lat + d).toFixed(5)}`;
  const lcUrl = `https://www.mrlc.gov/geoserver/mrlc_display/NLCD_2021_Land_Cover_L48/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo&LAYERS=NLCD_2021_Land_Cover_L48&QUERY_LAYERS=NLCD_2021_Land_Cover_L48&SRS=EPSG:4326&BBOX=${bbox}&WIDTH=101&HEIGHT=101&X=50&Y=50&INFO_FORMAT=application/json`;
  const tccUrl = `https://www.mrlc.gov/geoserver/mrlc_display/nlcd_tcc_conus_2021_v2021-4/wms?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetFeatureInfo&LAYERS=nlcd_tcc_conus_2021_v2021-4&QUERY_LAYERS=nlcd_tcc_conus_2021_v2021-4&SRS=EPSG:4326&BBOX=${bbox}&WIDTH=101&HEIGHT=101&X=50&Y=50&INFO_FORMAT=application/json`;

  try {
    const [lcRes, tccRes] = await Promise.allSettled([
      fetchJsonWithTimeout<{ features?: { properties?: { PALETTE_INDEX?: number } }[] }>(lcUrl, undefined, 5500, 1),
      fetchJsonWithTimeout<{ features?: { properties?: { PALETTE_INDEX?: number } }[] }>(tccUrl, undefined, 5500, 0),
    ]);

    if (lcRes.status === 'rejected') throw new Error('Land cover unavailable');
    const code =
      lcRes.status === 'fulfilled' && typeof lcRes.value.features?.[0]?.properties?.PALETTE_INDEX === 'number'
        ? lcRes.value.features[0].properties.PALETTE_INDEX
        : null;
    const rawTcc =
      tccRes.status === 'fulfilled' && typeof tccRes.value.features?.[0]?.properties?.PALETTE_INDEX === 'number'
        ? tccRes.value.features[0].properties.PALETTE_INDEX
        : null;
    const treeCanopyPct = rawTcc !== null && rawTcc >= 0 && rawTcc <= 100 ? rawTcc : null;
    const nlcdClass = code !== null ? NLCD_CLASS_NAMES[code] ?? `NLCD Code ${code}` : 'Unavailable';
    const isForestedOrWetland = code !== null && [41, 42, 43, 90, 95].includes(code);
    const isDeveloped = code !== null && [22, 23, 24].includes(code);

    let restorationPosture: LandCoverSummary['restorationPosture'] = 'Open-Land Reforestation & Cane Planting';
    if (code === null) restorationPosture = 'Check land cover';
    else if (code === 11) restorationPosture = 'Open water';
    else if (isDeveloped) restorationPosture = 'Developed / Non-Habitat';
    else if (isForestedOrWetland && (treeCanopyPct === null || treeCanopyPct >= 55)) restorationPosture = 'Protect Intact Canopy';
    else if (isForestedOrWetland || (treeCanopyPct !== null && treeCanopyPct >= 25)) restorationPosture = 'Interplant / Understory Release';

    return {
      data: { nlcdCode: code, nlcdClass, treeCanopyPct, isForestedOrWetland, restorationPosture },
      status: {
        id: 'mrlc-nlcd',
        label: 'NLCD 2021 Land Cover & Canopy',
        agency: 'MRLC / USGS',
        status: code !== null ? 'ok' : 'empty',
        message: code !== null ? `${nlcdClass}${treeCanopyPct !== null ? ` (${treeCanopyPct}% canopy)` : ''}` : 'No NLCD pixel returned.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: {
        nlcdCode: null,
        nlcdClass: 'Unavailable',
        treeCanopyPct: null,
        isForestedOrWetland: false,
        restorationPosture: 'Check land cover',
      },
      status: {
        id: 'mrlc-nlcd',
        label: 'NLCD 2021 Land Cover & Canopy',
        agency: 'MRLC / USGS',
        status: 'error',
        message: `NLCD query failed: ${err instanceof Error ? err.message : 'timeout'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 13. U.S. Census TIGERweb Local & Secondary Roads within 1,500 m (ingress/egress frontage check).
 */
async function fetchRoadAccess(lat: number, lon: number): Promise<{ data: RoadAccessSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams({
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    outSR: '4326',
    distance: '1500',
    units: 'esriSRUnit_Meter',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'BASENAME,NAME,MTFCC',
    returnGeometry: 'true',
    resultRecordCount: '100',
    f: 'json',
  });

  try {
    const res = await fetchJsonWithTimeout<{
      features?: {
        attributes?: { BASENAME?: string | null; NAME?: string | null; MTFCC?: string | null };
        geometry?: { paths?: number[][][] };
      }[];
    }>(`https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/8/query?${params.toString()}`, undefined, 6000, 1);

    const origin: Coordinates = { lat, lon };
    const feats = res.features ?? [];
    let minDist = Infinity;
    let nearestName: string | null = null;
    for (const f of feats) {
      const paths = f.geometry?.paths ?? [];
      for (const path of paths) {
        const d = distancePointToPolylineM(origin, path);
        if (d < minDist) {
          minDist = d;
          nearestName = f.attributes?.NAME?.trim() || f.attributes?.BASENAME?.trim() || null;
        }
      }
    }
    const nearestRoadDistanceM = Number.isFinite(minDist) ? Math.round(minDist) : null;
    const accessClass: RoadAccessSummary['accessClass'] =
      nearestRoadDistanceM !== null && nearestRoadDistanceM <= 180
        ? 'Direct Frontage'
        : nearestRoadDistanceM !== null && nearestRoadDistanceM <= 500
          ? 'Near Road'
          : 'Interior / Easement Check Needed';

    return {
      data: {
        nearestRoadDistanceM,
        nearestRoadName: nearestName,
        roadsWithin1500m: feats.length,
        accessClass,
      },
      status: {
        id: 'tiger-roads',
        label: 'Public Road Frontage & Access',
        agency: 'U.S. Census Roads',
        status: feats.length > 0 ? 'ok' : 'empty',
        message: nearestRoadDistanceM !== null ? `Nearest road ${nearestRoadDistanceM} m (${accessClass})` : 'No public road mapped ≤1.5 km',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: {
        nearestRoadDistanceM: null,
        nearestRoadName: null,
        roadsWithin1500m: 0,
        accessClass: 'Near Road',
      },
      status: {
        id: 'tiger-roads',
        label: 'Public Road Frontage & Access',
        agency: 'U.S. Census Roads',
        status: 'error',
        message: `Road query failed: ${err instanceof Error ? err.message : 'timeout'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 14. U.S. EPA FRS Regulated Facilities, Brownfields & Enforcement Actions within 1.5 km (or parcel bbox).
 */
async function fetchEpaFacilities(
  lat: number,
  lon: number,
  envelope?: BoundingBox,
): Promise<{ data: EpaFacilitySummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams(
    envelope
      ? {
          geometry: JSON.stringify({
            xmin: envelope.west - 0.005,
            ymin: envelope.south - 0.005,
            xmax: envelope.east + 0.005,
            ymax: envelope.north + 0.005,
            spatialReference: { wkid: 4326 },
          }),
          geometryType: 'esriGeometryEnvelope',
          inSR: '4326',
          spatialRel: 'esriSpatialRelIntersects',
          outFields: 'PRIMARY_NAME,PGM_SYS_ACRNM,INTEREST_TYPE',
          returnGeometry: 'false',
          resultRecordCount: '150',
          f: 'json',
        }
      : {
          geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
          geometryType: 'esriGeometryPoint',
          inSR: '4326',
          distance: '1500',
          units: 'esriSRUnit_Meter',
          spatialRel: 'esriSpatialRelIntersects',
          outFields: 'PRIMARY_NAME,PGM_SYS_ACRNM,INTEREST_TYPE',
          returnGeometry: 'false',
          resultRecordCount: '150',
          f: 'json',
        },
  );
  const empty: EpaFacilitySummary = {
    facilitiesWithin1500m: 0,
    brownfieldOrSuperfundCount: 0,
    enforcementCount: 0,
    facilities: [],
  };

  try {
    const res = await fetchJsonWithTimeout<{
      features?: { attributes?: { PRIMARY_NAME?: string; PGM_SYS_ACRNM?: string; INTEREST_TYPE?: string } }[];
    }>(`https://gispub.epa.gov/arcgis/rest/services/OEI/FRS_INTERESTS/MapServer/8/query?${params.toString()}`, undefined, 6000, 1);

    const list = (res.features ?? []).map((f) => ({
      name: f.attributes?.PRIMARY_NAME ?? 'Regulated Facility',
      program: f.attributes?.PGM_SYS_ACRNM ?? 'FRS',
      interestType: f.attributes?.INTEREST_TYPE ?? 'Registered Site',
    }));
    const brownfieldOrSuperfundCount = list.filter((f) =>
      /ACRES|SEMS|CERCLIS|SUPERFUND|BROWNFIELD|NPL/i.test(`${f.program} ${f.interestType}`),
    ).length;
    const enforcementCount = list.filter((f) => /ENFORCEMENT|VIOLATION/i.test(f.interestType)).length;

    return {
      data: {
        facilitiesWithin1500m: list.length,
        brownfieldOrSuperfundCount,
        enforcementCount,
        facilities: list.slice(0, 6),
      },
      status: {
        id: 'epa-frs',
        label: 'EPA FRS & Brownfields',
        agency: 'EPA FRS',
        status: list.length > 0 ? 'ok' : 'empty',
        message:
          list.length > 0
            ? `${list.length} regulated site(s) (${brownfieldOrSuperfundCount} brownfield/Superfund, ${enforcementCount} enforcement).`
            : 'No EPA FRS facilities within 1.5 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: empty,
      status: {
        id: 'epa-frs',
        label: 'EPA FRS & Brownfields',
        agency: 'EPA FRS',
        status: 'error',
        message: `EPA FRS failed: ${err instanceof Error ? err.message : 'timeout'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 15. USFWS Final Critical Habitat (ESA Listed Species) within 5 km.
 */
async function fetchCriticalHabitat(lat: number, lon: number): Promise<{ data: CriticalHabitatSummary; status: DataSourceStatus }> {
  const start = Date.now();
  const params = new URLSearchParams({
    geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    distance: '5000',
    units: 'esriSRUnit_Meter',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'comname,sciname,status,listing_status',
    returnGeometry: 'false',
    resultRecordCount: '75',
    f: 'json',
  });

  try {
    const res = await fetchJsonWithTimeout<{
      features?: { attributes?: { comname?: string; sciname?: string; listing_status?: string } }[];
    }>(`https://services.arcgis.com/QVENGdaPbd4LUkLV/arcgis/rest/services/USFWS_Critical_Habitat/FeatureServer/0/query?${params.toString()}`, undefined, 6000, 1);

    const habitats = Array.from(
      new Map(
        (res.features ?? [])
          .filter((f) => f.attributes?.comname || f.attributes?.sciname)
          .map((f) => {
            const commonName = f.attributes?.comname ?? f.attributes?.sciname ?? 'Listed Species';
            return [
              commonName,
              {
                commonName,
                scientificName: f.attributes?.sciname ?? '',
                listingStatus: f.attributes?.listing_status ?? 'Listed',
              },
            ];
          }),
      ).values(),
    );

    return {
      data: {
        hasCriticalHabitatWithin5km: habitats.length > 0,
        habitats,
      },
      status: {
        id: 'usfws-ch',
        label: 'USFWS Critical Habitat (ESA)',
        agency: 'USFWS ESA',
        status: habitats.length > 0 ? 'ok' : 'empty',
        message: habitats.length > 0 ? `${habitats.length} critical habitat unit(s) ≤5 km.` : 'No ESA critical habitat ≤5 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: { hasCriticalHabitatWithin5km: false, habitats: [] },
      status: {
        id: 'usfws-ch',
        label: 'USFWS Critical Habitat (ESA)',
        agency: 'USFWS ESA',
        status: 'error',
        message: `USFWS Critical Habitat failed: ${err instanceof Error ? err.message : 'timeout'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * Main entry: screen a single lat/lon point across all 15 live federal & Oklahoma geospatial APIs concurrently.
 */
async function fetchWatershed(lat:number,lon:number){
  const start=Date.now();
  const status={id:'usgs-wbd',label:'WBD subwatershed',agency:'USGS'};
  const p = new URLSearchParams({geometry:lon+','+lat,geometryType:'esriGeometryPoint',inSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'name,huc12,tohuc',returnGeometry:'false',f:'json'});
  try{
    const result=await fetchJsonWithTimeout<{features:{attributes:{name:string;huc12:string;tohuc?:string}}[]}>(
      'https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer/6/query?'+p,undefined,6500,0);
    const a=result.features[0]?.attributes;
    const data=a?.huc12 ? {name:a.name,huc12:a.huc12,downstream:a.tohuc??null}:undefined;
    return {data,status:{...status,status:data?'ok' as const:'empty' as const,message:data?data.name+' · '+data.huc12:'No subwatershed returned',latencyMs:Date.now()-start}};
  }catch{return {data:undefined,status:{...status,status:'error' as const,message:'Subwatershed unavailable',latencyMs:Date.now()-start}}}
}

export async function screenPoint(
  lat: number,
  lon: number,
  weights: ScoreWeights = DEFAULT_SCORE_WEIGHTS,
  acreageOverride = 0,
  envelope?: BoundingBox,
): Promise<ScreeningResult> {
  if (!isValidFiniteCoord(lat, lon)) {
    throw new Error('Coordinates must be finite WGS84 decimal degrees.');
  }
  if (!isWithinOklahomaBounds(lat, lon)) {
    throw new Error('Coordinates fall outside Oklahoma bounds (33.4–37.1°N, 103.1–94.3°W).');
  }

  const cacheKey = !envelope ? `${lat.toFixed(5)},${lon.toFixed(5)},${Math.round(acreageOverride)}` : null;
  if (cacheKey) {
    const hit = screeningCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      const compositeScore = computeCompositeScore(
        hit.value.rivercaneBreakdown.score,
        hit.value.culturalBreakdown.score,
        hit.value.feasibilityBreakdown.score,
        weights,
      );
      return { ...hit.value, weights, compositeScore };
    }
  }

  // Run all live federal & Oklahoma API queries concurrently
  const [
    soilOut,
    hydroOut,
    wetOut,
    plssOut,
    boundaryOut,
    gbifOut,
    terrainOut,
    occOut,
    femaOut,
    padusOut,
    epaOut,
    landCoverOut,
    roadOut,
    epaFrsOut,
    chOut, watershedOut,
  ] = await Promise.all([
    fetchSoil(lat, lon),
    fetchHydrology(lat, lon),
    fetchWetlands(lat, lon),
    fetchPlss(lat, lon),
    fetchBoundaryContext(lat, lon),
    fetchGbifNearby(lat, lon),
    fetchTerrain(lat, lon, emptySoil()),
    fetchOccWells(lat, lon, envelope),
    fetchFemaFlood(lat, lon),
    fetchProtectedCorridor(lat, lon),
    fetchImpairedWaters(lat, lon),
    fetchLandCover(lat, lon),
    fetchRoadAccess(lat, lon),
    fetchEpaFacilities(lat, lon, envelope),
    fetchCriticalHabitat(lat, lon), fetchWatershed(lat,lon),
  ]);

  terrainOut.data.landformClass = classifyLandform(terrainOut.data, soilOut.data);
  const historicDistrict = classifyHistoricChoctawDistrict(lat, lon, boundaryOut.data.countyName);

  const rivercaneBreakdown = scoreRivercaneAndFlora(
    terrainOut.data,
    soilOut.data,
    hydroOut.data,
    wetOut.data,
    gbifOut.data,
    landCoverOut.data,
  );
  const culturalBreakdown = scoreCulturalSensitivity(
    terrainOut.data,
    soilOut.data,
    hydroOut.data,
    wetOut.data,
    plssOut.data,
  );
  const feasibilityBreakdown = scoreAcquisitionFeasibility(
    acreageOverride,
    boundaryOut.data,
    wetOut.data,
    soilOut.data,
    hydroOut.data,
    padusOut.data,
    occOut.data,
    epaOut.data,
    roadOut.data,
    epaFrsOut.data,
    chOut.data,
  );

  const speciesSuitability = evaluateSpeciesSuitability(
    terrainOut.data,
    soilOut.data,
    hydroOut.data,
    wetOut.data,
    gbifOut.data,
  );

  const compositeScore = computeCompositeScore(
    rivercaneBreakdown.score,
    culturalBreakdown.score,
    feasibilityBreakdown.score,
    weights,
  );

  const matchedGrants = matchGrantPrograms(
    acreageOverride,
    boundaryOut.data,
    wetOut.data,
    soilOut.data,
    hydroOut.data,
    rivercaneBreakdown.score,
    culturalBreakdown.score,
    epaOut.data,
    occOut.data,
    epaFrsOut.data,
    chOut.data,
  );

  const dueDiligenceFlags = buildDueDiligenceFlags(
    boundaryOut.data,
    terrainOut.data,
    soilOut.data,
    wetOut.data,
    culturalBreakdown.score,
    rivercaneBreakdown.score,
    occOut.data,
    femaOut.data,
    padusOut.data,
    epaOut.data,
    roadOut.data,
    epaFrsOut.data,
    chOut.data,
  );

  const playbook = buildAcquisitionPlaybook(
    boundaryOut.data,
    rivercaneBreakdown.score,
    culturalBreakdown.score,
    occOut.data,
    femaOut.data,
    padusOut.data,
    epaOut.data,
    epaFrsOut.data,
    chOut.data,
  );

  const result: ScreeningResult = {
    coordinates: { lat, lon },
    timestamp: new Date().toISOString(),
    terrain: terrainOut.data,
    soil: soilOut.data,
    hydrology: hydroOut.data,
    wetlands: wetOut.data,
    plss: plssOut.data,
    boundary: boundaryOut.data,
    historicDistrict,
    gbifNearby: gbifOut.data,
    environmentalRisk: occOut.data,
    femaFlood: femaOut.data,
    protectedCorridor: padusOut.data,
    impairedWaters: epaOut.data,
    landCover: landCoverOut.data,
    roadAccess: roadOut.data,
    epaFacilities: epaFrsOut.data,
    criticalHabitat: chOut.data,
    watershed: watershedOut.data,
    dataSources: [
      watershedOut.status, terrainOut.status,
      soilOut.status,
      hydroOut.status,
      wetOut.status,
      plssOut.status,
      boundaryOut.status,
      gbifOut.status,
      occOut.status,
      femaOut.status,
      padusOut.status,
      epaOut.status,
      landCoverOut.status,
      roadOut.status,
      epaFrsOut.status,
      chOut.status,
    ],
    rivercaneBreakdown,
    culturalBreakdown,
    feasibilityBreakdown,
    speciesSuitability,
    compositeScore,
    weights,
    matchedGrants,
    dueDiligenceFlags,
    playbook,
    researchLinks: buildResearchLinks(lat, lon, plssOut.data, boundaryOut.data.countyName),
    disclaimers: PUBLIC_DISCLAIMERS,
  };

  const gaps=result.dataSources.filter(s=>s.status==='error'||(s.id==='fema-nfhl'&&s.status!=='ok'));
  if(gaps.length){
    const warning='Verify missing evidence before ranking this site — '+gaps.map(s=>s.label).join(', ')+'.';
    result.dueDiligenceFlags.unshift(warning);
    result.playbook.recommendedSteps.unshift(warning);
  }
  if (cacheKey && !gaps.length) {
    if (screeningCache.size >= CACHE_MAX_ENTRIES) {
      const oldest = screeningCache.keys().next().value;
      if (oldest) screeningCache.delete(oldest);
    }
    screeningCache.set(cacheKey, { value: result, expiresAt: Date.now() + CACHE_TTL_MS });
  }

  return result;
}

/**
 * Screens an entire drawn, imported, or snapped PLSS parcel using geodesic acreage,
 * full-polygon hazard envelopes, and multi-point interior sampling (with averaged factor breakdowns).
 */
export async function screenParcel(
  polygon: GeoJsonPolygon,
  weights: ScoreWeights = DEFAULT_SCORE_WEIGHTS,
): Promise<ParcelScreeningResult> {
  if (!polygon || polygon.type !== 'Polygon' || !Array.isArray(polygon.coordinates) || !polygon.coordinates[0] || polygon.coordinates[0].length < 4) {
    throw new Error('Parcel must be a valid closed GeoJSON Polygon with at least 4 coordinates.');
  }

  const acreage = Number(polygonAreaAcres(polygon).toFixed(2));
  const centroid = getPolygonCentroid(polygon);
  const bbox = getPolygonBoundingBox(polygon);
  if (!isWithinOklahomaBounds(centroid.lat, centroid.lon)) {
    throw new Error('Parcel centroid falls outside Oklahoma bounds.');
  }

  const sampleDefs = samplePolygonInterior(polygon, 4);
  const additionalSamples = sampleDefs.slice(1);

  const [centerResult, extraResults] = await Promise.all([
    screenPoint(centroid.lat, centroid.lon, weights, acreage, bbox),
    Promise.allSettled(
      additionalSamples.map(async (s) => {
        const [soilOut, hydroOut, wetOut, terrainOut] = await Promise.all([
          fetchSoil(s.coordinates.lat, s.coordinates.lon),
          fetchHydrology(s.coordinates.lat, s.coordinates.lon),
          fetchWetlands(s.coordinates.lat, s.coordinates.lon),
          fetchTerrain(s.coordinates.lat, s.coordinates.lon, emptySoil()),
        ]);
        terrainOut.data.landformClass = classifyLandform(terrainOut.data, soilOut.data);
        return { s, soilOut, hydroOut, wetOut, terrainOut };
      }),
    ),
  ]);

  const samples: SamplePointSummary[] = [
    {
      label: 'Centroid',
      coordinates: centroid,
      elevationM: centerResult.terrain.elevationM,
      slopeDeg: centerResult.terrain.slopeDeg,
      muname: centerResult.soil.muname,
      drainageClass: centerResult.soil.drainageClass,
      floodFrequency: centerResult.soil.floodFrequency,
      rivercaneScore: centerResult.rivercaneBreakdown.score,
      culturalScore: centerResult.culturalBreakdown.score,
    },
  ];

  const rcBreakdowns = [centerResult.rivercaneBreakdown];
  const csBreakdowns = [centerResult.culturalBreakdown];

  for (const r of extraResults) {
    if (r.status === 'fulfilled') {
      const { s, soilOut, hydroOut, wetOut, terrainOut } = r.value;
      const rc = scoreRivercaneAndFlora(terrainOut.data, soilOut.data, hydroOut.data, wetOut.data, centerResult.gbifNearby, centerResult.landCover);
      const cs = scoreCulturalSensitivity(terrainOut.data, soilOut.data, hydroOut.data, wetOut.data, centerResult.plss);
      rcBreakdowns.push(rc);
      csBreakdowns.push(cs);
      samples.push({
        label: s.label,
        coordinates: s.coordinates,
        elevationM: terrainOut.data.elevationM,
        slopeDeg: terrainOut.data.slopeDeg,
        muname: soilOut.data.muname,
        drainageClass: soilOut.data.drainageClass,
        floodFrequency: soilOut.data.floodFrequency,
        rivercaneScore: rc.score,
        culturalScore: cs.score,
      });
    }
  }

  // Average individual factor points so breakdown sums stay consistent with tract averages
  const averageBreakdown = (list: typeof rcBreakdowns) => {
    const base = list[0];
    const factors = base.factors.map((f, idx) => {
      const avgPts = Math.round(list.reduce((sum, b) => sum + (b.factors[idx]?.points ?? 0), 0) / list.length);
      return {
        ...f,
        points: avgPts,
        rationale: list.length > 1 ? `${f.rationale} (avg across ${list.length} tract samples)` : f.rationale,
      };
    });
    const score = Math.min(100, Math.max(0, factors.reduce((sum, f) => sum + f.points, 0)));
    return { score, tier: scoreToTier(score), factors };
  };

  const rcSpread =
    samples.length > 1
      ? Math.max(...samples.map((s) => s.rivercaneScore)) - Math.min(...samples.map((s) => s.rivercaneScore))
      : 0;
  const distinctSoils = new Set(samples.map((s) => s.muname).filter(Boolean)).size;

  const variabilityNote =
    samples.length <= 1
      ? 'Single centroid sample used (compact tract).'
      : distinctSoils > 1 || rcSpread >= 12
        ? `Heterogeneous tract: ${distinctSoils} distinct SSURGO soil units sampled across ${samples.length} interior points (rivercane score spread: ${rcSpread} pts).`
        : `Relatively uniform tract across ${samples.length} interior samples (score spread: ${rcSpread} pts).`;

  const avgRcBreakdown = averageBreakdown(rcBreakdowns);
  const avgCsBreakdown = averageBreakdown(csBreakdowns);
  const compositeScore = computeCompositeScore(avgRcBreakdown.score, avgCsBreakdown.score, centerResult.feasibilityBreakdown.score, weights);

  return {
    ...centerResult,
    rivercaneBreakdown: avgRcBreakdown,
    culturalBreakdown: avgCsBreakdown,
    compositeScore,
    polygon,
    acreage,
    sampleCount: samples.length,
    samples,
    variabilityNote,
  };
}

/**
 * 1-Click Snap to Surveyed BLM PLSS Section (640 ac) or Dawes-era Quarter-Quarter Aliquot (40 ac).
 */
export async function snapPlssParcel(
  lat: number,
  lon: number,
  level: 'aliquot' | 'section' = 'aliquot',
): Promise<SnappedPlssParcel> {
  if (!isValidFiniteCoord(lat, lon) || !isWithinOklahomaBounds(lat, lon)) {
    throw new Error('Coordinates must be finite and within Oklahoma bounds.');
  }

  const base = 'https://gis.blm.gov/arcgis/rest/services/Cadastral/BLM_Natl_PLSS_CadNSDI/MapServer';
  const queryLayer = async (layerId: number) => {
    const p = new URLSearchParams({
      geometry: `${lon.toFixed(6)},${lat.toFixed(6)}`,
      geometryType: 'esriGeometryPoint',
      inSR: '4326',
      outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      outFields: '*',
      returnGeometry: 'true',
      f: 'json',
    });
    return fetchJsonWithTimeout<{
      features?: {
        attributes?: Record<string, string | number | null>;
        geometry?: { rings?: number[][][] };
      }[];
    }>(`${base}/${layerId}/query?${p.toString()}`, undefined, 9000, 1);
  };

  let actualLevel: 'aliquot' | 'section' = level;
  let res = await queryLayer(level === 'aliquot' ? 3 : 2);
  if ((!res.features || res.features.length === 0) && level === 'aliquot') {
    actualLevel = 'section';
    res = await queryLayer(2);
  }
  const feat = res.features?.[0];
  const rawRings = feat?.geometry?.rings;
  if (!feat || !rawRings || rawRings.length === 0 || !rawRings[0] || rawRings[0].length < 4) {
    throw new Error('No BLM PLSS polygon found at these coordinates.');
  }

  const closedRings = rawRings.map((ring) => {
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first && last && (first[0] !== last[0] || first[1] !== last[1])) {
      return [...ring, first];
    }
    return ring;
  });
  const polygon: GeoJsonPolygon = { type: 'Polygon', coordinates: closedRings };
  const attrs = feat.attributes ?? {};
  const secRaw = String(attrs.FRSTDIVNO ?? attrs.FRSTDIVLAB ?? '').trim();
  const secNum = secRaw ? String(Number.parseInt(secRaw, 10) || secRaw) : '';
  const twpLabel = String(attrs.TWNSHPLAB ?? '').trim();
  const aliquotRaw = attrs.SECDIVLAB ?? attrs.SECDIVNO ?? attrs.QSEC ?? null;
  const aliquotLabel = aliquotRaw ? String(aliquotRaw).trim() : null;
  const merName = attrs.PRINMERCD === '17' ? 'Indian Meridian' : attrs.PRINMER ? String(attrs.PRINMER) : 'OK';
  const sectionLabel = [secNum ? `Sec. ${secNum}` : null, twpLabel ? `T${twpLabel.replace(/\s+/g, ' R')}` : null, merName].filter(Boolean).join(', ');
  const gisAcresRaw = Number(attrs.GISACRE);
  const gisAcres = Number.isFinite(gisAcresRaw) && gisAcresRaw > 0 ? Number(gisAcresRaw.toFixed(2)) : Number(polygonAreaAcres(polygon).toFixed(2));
  const legalLabel = actualLevel === 'aliquot' && aliquotLabel ? `${aliquotLabel}, ${sectionLabel}` : sectionLabel;

  return {
    level: actualLevel,
    legalLabel,
    sectionLabel,
    aliquotLabel,
    gisAcres,
    polygon,
  };
}

/**
 * Bare-Earth LiDAR Cross-Section Elevation Transect via USGS 3DEP ImageServer getSamples.
 * Identifies active floodplain rivercane zones vs. elevated flood-free terrace benches.
 */
export async function fetchElevationTransect(coords: [number, number][]): Promise<ElevationTransectResult> {
  if (!Array.isArray(coords) || coords.length < 2) {
    throw new Error('At least 2 [lon, lat] coordinates are required for an elevation transect.');
  }
  for (const [lon, lat] of coords) {
    if (!isValidFiniteCoord(lat, lon) || !isWithinOklahomaBounds(lat, lon)) {
      throw new Error('All transect coordinates must be finite and within Oklahoma bounds.');
    }
  }

  const geom = JSON.stringify({
    paths: [coords],
    spatialReference: { wkid: 4326 },
  });
  const params = new URLSearchParams({
    geometry: geom,
    geometryType: 'esriGeometryPolyline',
    sampleCount: '24',
    returnFirstValueOnly: 'true',
    f: 'json',
  });
  const res = await fetchJsonWithTimeout<{
    samples?: { location?: { x: number; y: number }; value?: string | number }[];
  }>(`https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples?${params.toString()}`, undefined, 8000, 1);

  const rawSamples = (res.samples ?? [])
    .map((s) => ({
      lon: s.location?.x ?? 0,
      lat: s.location?.y ?? 0,
      elev: parseNumericPixel(s.value),
    }))
    .filter((s): s is { lon: number; lat: number; elev: number } => s.elev !== null);

  if (rawSamples.length < 2) {
    throw new Error('USGS 3DEP returned insufficient bare-earth elevation samples along this line.');
  }

  const minElevM = Math.min(...rawSamples.map((s) => s.elev));
  const maxElevM = Math.max(...rawSamples.map((s) => s.elev));
  let cumM = 0;
  const samples: ElevationTransectSample[] = rawSamples.map((s, idx) => {
    if (idx > 0) {
      cumM += haversineDistanceM(
        { lat: rawSamples[idx - 1].lat, lon: rawSamples[idx - 1].lon },
        { lat: s.lat, lon: s.lon },
      );
    }
    const prev = idx > 0 ? rawSamples[idx - 1] : s;
    const segM = idx > 0 ? haversineDistanceM({ lat: prev.lat, lon: prev.lon }, { lat: s.lat, lon: s.lon }) : 1;
    const slopeDeg = idx > 0 && segM > 0.5 ? Math.abs((Math.atan((s.elev - prev.elev) / segM) * 180) / Math.PI) : 0;
    const relM = s.elev - minElevM;

    let zone: ElevationTransectSample['zone'] = 'Upland Slope';
    if (relM <= 0.9) zone = 'Channel / Riparian Edge';
    else if (relM <= 3.0 && slopeDeg <= 5.0) zone = 'Active Floodplain (Cane Zone)';
    else if (relM > 2.2 && relM <= 12.0 && slopeDeg <= 4.5) zone = 'Flood-Free Terrace Bench';

    return {
      index: idx,
      lat: s.lat,
      lon: s.lon,
      distanceM: Math.round(cumM),
      distanceFt: Math.round(cumM * 3.28084),
      elevationM: Number(s.elev.toFixed(2)),
      elevationFt: Number((s.elev * 3.28084).toFixed(1)),
      slopeDeg: Number(slopeDeg.toFixed(1)),
      zone,
    };
  });

  const totalDistanceFt = Math.round(cumM * 3.28084);
  const terraceBenchDetected = samples.some((s) => s.zone === 'Flood-Free Terrace Bench');
  const reliefFt = Number(((maxElevM - minElevM) * 3.28084).toFixed(1));
  const rivercaneBufferAcres50ft = Number(((totalDistanceFt * 50) / 43560).toFixed(2));

  const summary = terraceBenchDetected
    ? `Detected flood-free terrace bench (~${reliefFt} ft total relief) above active bottomland — classic historic habitation & stewardship landform.`
    : `Valley cross-section spans ${reliefFt} ft vertical relief (${totalDistanceFt.toLocaleString()} ft horizontal).`;

  return {
    samples,
    totalDistanceM: Math.round(cumM),
    totalDistanceFt,
    minElevationFt: Number((minElevM * 3.28084).toFixed(1)),
    maxElevationFt: Number((maxElevM * 3.28084).toFixed(1)),
    reliefFt,
    rivercaneBufferAcres50ft,
    terraceBenchDetected,
    summary,
  };
}

/**
 * Fetches live Choctaw Nation OTSA GeoJSON boundary from U.S. Census TIGERweb Layer 7,
 * with resilient simplified fallback geometry.
 */
export async function fetchChoctawBoundary(): Promise<{ geojson: GeoJsonFeatureCollection; source: 'live' | 'fallback' }> {
  try {
    const p = new URLSearchParams({
      where: "NAME LIKE '%Choctaw%'",
      outFields: 'NAME,BASENAME,GEOID,AREALAND,CENTLAT,CENTLON',
      outSR: '4326',
      geometryPrecision: '4',
      f: 'geojson',
    });
    const url = `https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/AIANNHA/MapServer/7/query?${p.toString()}`;
    const geojson = await fetchJsonWithTimeout<GeoJsonFeatureCollection>(url, undefined, 12000);
    if (geojson && geojson.type === 'FeatureCollection' && geojson.features.length > 0) {
      return { geojson, source: 'live' };
    }
  } catch {
    // Fall through to embedded approximate boundary
  }
  return { geojson: CHOCTAW_BOUNDARY_FALLBACK, source: 'fallback' };
}

/**
 * Fetches SE Oklahoma GBIF occurrence counts for all 15 cultural species in parallel with caching.
 */
export async function fetchAllGbifSpeciesCounts(): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  await Promise.allSettled(
    CHOCTAW_CULTURAL_SPECIES.map(async (sp) => {
      const p = new URLSearchParams({
        taxonKey: String(sp.gbifTaxonKey),
        decimalLatitude: '33.60,35.50', occurrenceStatus: 'PRESENT', hasGeospatialIssue: 'false', stateProvince: 'Oklahoma',
        decimalLongitude: '-96.65,-94.40',
        hasCoordinate: 'true',
        limit: '0',
      });
      const res = await fetchJsonWithTimeout<{ count?: number }>(
        `https://api.gbif.org/v1/occurrence/search?${p.toString()}`,
        undefined,
        7000,
        1,
      );
      if (typeof res.count === "number" && Number.isInteger(res.count) && res.count >= 0) counts[sp.scientificName] = res.count;
    }),
  );
  return counts;
}

/**
 * Fetches public GBIF botanical occurrence points across southeastern Oklahoma
 * (Choctaw Nation 10.5-county region).
 */
export async function fetchGbifCulturalSpecies(scientificName?: string): Promise<{
  species: string;
  count: number;
  records: GbifRecord[];
}> {
  const target = scientificName?.trim() || 'Arundinaria gigantea';
  const match = CHOCTAW_CULTURAL_SPECIES.find(
    (s) => s.scientificName.toLowerCase() === target.toLowerCase() || s.id === target.toLowerCase(),
  );
  if (!match) throw new Error('Choose a plant in the guide.');
  const queryName = match.scientificName;

  const p = new URLSearchParams({
    decimalLatitude: '33.60,35.50', occurrenceStatus: 'PRESENT', hasGeospatialIssue: 'false', stateProvince: 'Oklahoma',
    decimalLongitude: '-96.65,-94.40',
    hasCoordinate: 'true',
    limit: '100',
  });
  if (match?.gbifTaxonKey) p.set('taxonKey', String(match.gbifTaxonKey));
  else p.set('scientificName', queryName);

  const res = await fetchJsonWithTimeout<{
    count?: number;
    results?: {
      key: number;
      scientificName?: string;
      species?: string;
      decimalLatitude?: number;
      decimalLongitude?: number;
      eventDate?: string;
      basisOfRecord?: string;
      locality?: string;
      datasetName?: string;
      county?: string;
      coordinateUncertaintyInMeters?: number;
    }[];
  }>(`https://api.gbif.org/v1/occurrence/search?${p.toString()}`, undefined, 10000, 1);

  const records: GbifRecord[] = (res.results ?? [])
    .filter((r) => typeof r.decimalLatitude === 'number' && typeof r.decimalLongitude === 'number')
    .map((r) => ({
      key: r.key,
      scientificName: r.species ?? r.scientificName ?? queryName,
      commonName: match?.commonName ?? queryName,
      lat: r.decimalLatitude!,
      lon: r.decimalLongitude!,
      eventDate: r.eventDate ?? null,
      basisOfRecord: r.basisOfRecord ?? null,
      locality: r.locality ?? null,
      datasetName: r.datasetName ?? null,
      county: r.county ?? null,
      coordinateUncertaintyM: r.coordinateUncertaintyInMeters ?? null,
    }));

  return {
    species: queryName,
    count: res.count ?? records.length,
    records,
  };
}
