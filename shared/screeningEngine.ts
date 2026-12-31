import { CHOCTAW_BOUNDARY_FALLBACK, CHOCTAW_CULTURAL_SPECIES, DEFAULT_SCORE_WEIGHTS } from './choctawData.ts';
import {
  aspectDegreesToCardinal,
  buildResearchLinks,
  distancePointToPolylineM,
  getPolygonCentroid,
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
} from './scoring.ts';
import type {
  BoundaryContext,
  Coordinates,
  DataSourceStatus,
  FemaFloodSummary,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  HydrologySummary,
  ImpairedWatersSummary,
  NearbyStream,
  NearbyWetland,
  OilGasLiabilitySummary,
  ParcelScreeningResult,
  PlssLocation,
  ProtectedCorridorSummary,
  SamplePointSummary,
  ScoreWeights,
  ScreeningResult,
  SoilSummary,
  TerrainSummary,
  WetlandSummary,
} from './types.ts';

const DEFAULT_TIMEOUT_MS = 10000;
const USER_AGENT = 'CLTMPR-Choctaw-Land-Screening-PoC/1.0';

const PUBLIC_DISCLAIMERS = [
  'Public-data predictive screening only — NOT a substitute for official Oklahoma Archaeological Survey (OAS) or Choctaw Nation THPO restricted site file clearance.',
  'Under ARPA and NHPA Section 304, exact archaeological/burial locations are legally restricted and intentionally excluded from this public PoC.',
  'Direct satellite/LiDAR detection is feasible primarily for dense evergreen Giant Rivercane stands; understory and herbaceous species reflect habitat suitability models requiring ground verification.',
];

async function fetchJsonWithTimeout<T>(url: string, init?: RequestInit, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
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
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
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
  const query = `SELECT TOP 1 mu.mukey, mu.musym, mu.muname, c.compname, c.comppct_r, c.drainagecl, c.hydricrating, c.taxorder, muagg.flodfreqdcd, muagg.wtdepannmin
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
    resultRecordCount: '40',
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
    resultRecordCount: '40',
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
        message: list.length > 0 ? `${list.length} wetlands (${totalAcres.toFixed(1)} ac) within 1 km.` : 'No NWI wetlands within 1 km.',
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
 * 7. GBIF Occurrence Records (~15 km box) for Choctaw culturally significant species.
 */
async function fetchGbifNearby(lat: number, lon: number): Promise<{ data: GbifRecord[]; status: DataSourceStatus }> {
  const start = Date.now();
  const deltaLat = 0.135; // ~15 km
  const deltaLon = 0.165;
  const speciesList = CHOCTAW_CULTURAL_SPECIES.map((s) => s.scientificName);

  try {
    // Query Giant Rivercane first + broad cultural flora sample in parallel
    const makeUrl = (scientificName: string, limit: number) => {
      const p = new URLSearchParams({
        scientificName,
        hasCoordinate: 'true',
        decimalLatitude: `${(lat - deltaLat).toFixed(4)},${(lat + deltaLat).toFixed(4)}`,
        decimalLongitude: `${(lon - deltaLon).toFixed(4)},${(lon + deltaLon).toFixed(4)}`,
        limit: String(limit),
      });
      return `https://api.gbif.org/v1/occurrence/search?${p.toString()}`;
    };

    const responses = await Promise.allSettled(
      speciesList.map((name) =>
        fetchJsonWithTimeout<{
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
        }>(makeUrl(name, name === 'Arundinaria gigantea' ? 10 : 5), undefined, 7000),
      ),
    );

    const commonLookup = new Map(CHOCTAW_CULTURAL_SPECIES.map((s) => [s.scientificName.toLowerCase(), s.commonName]));
    const records: GbifRecord[] = [];
    for (let i = 0; i < responses.length; i++) {
      const res = responses[i];
      if (res.status !== 'fulfilled') continue;
      for (const r of res.value.results ?? []) {
        if (typeof r.decimalLatitude !== 'number' || typeof r.decimalLongitude !== 'number') continue;
        const sci = r.species ?? r.scientificName ?? speciesList[i];
        records.push({
          key: r.key,
          scientificName: sci,
          commonName: commonLookup.get(sci.toLowerCase()) ?? commonLookup.get(speciesList[i].toLowerCase()) ?? null,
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
    }

    return {
      data: records,
      status: {
        id: 'gbif',
        label: 'Botanical Occurrence Records',
        agency: 'GBIF',
        status: records.length > 0 ? 'ok' : 'empty',
        message: records.length > 0 ? `${records.length} cultural plant records within ~15 km.` : 'No public GBIF records within ~15 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: [],
      status: {
        id: 'gbif',
        label: 'Botanical Occurrence Records',
        agency: 'GBIF',
        status: 'error',
        message: `GBIF failed: ${err instanceof Error ? err.message : 'unknown error'}`,
        latencyMs: Date.now() - start,
      },
    };
  }
}

/**
 * 8. Oklahoma Corporation Commission (OCC) RBDMS Oil/Gas & Orphan Wells within ~1 km envelope.
 */
async function fetchOccWells(lat: number, lon: number): Promise<{ data: OilGasLiabilitySummary; status: DataSourceStatus }> {
  const start = Date.now();
  const dLat = 0.009; // ~1 km
  const dLon = 0.011;
  const geom = JSON.stringify({
    xmin: lon - dLon,
    ymin: lat - dLat,
    xmax: lon + dLon,
    ymax: lat + dLat,
    spatialReference: { wkid: 4326 },
  });
  const params = new URLSearchParams({
    geometry: geom,
    geometryType: 'esriGeometryEnvelope',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'api,well_name,operator,wellstatus,welltype',
    returnGeometry: 'false',
    resultRecordCount: '50',
    f: 'json',
  });
  const empty: OilGasLiabilitySummary = {
    wellsWithin1km: 0,
    activeWells: 0,
    inactiveWells: 0,
    orphanWells: 0,
    pluggedWells: 0,
    riskLevel: 'Clear',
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
      else pluggedWells++;
    }
    const riskLevel: OilGasLiabilitySummary['riskLevel'] =
      orphanWells > 0 || inactiveWells > 0
        ? 'High'
        : activeWells > 0
          ? 'Moderate'
          : pluggedWells > 0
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
    zone: 'Zone X / Unmapped',
    subtype: null,
    isSpecialFloodHazardArea: false,
    summary: 'Outside mapped FEMA Special Flood Hazard Area (or rural area pending FEMA modernization).',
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
        status: { id: 'fema-nfhl', label: 'FEMA Flood Hazard Zone', agency: 'FEMA', status: 'empty', message: 'Unmapped / Zone X', latencyMs: Date.now() - start },
      };
    }
    const zone = a.FLD_ZONE;
    const isSfha = (a.SFHA_TF ?? '').toUpperCase() === 'T' || /^A|^V/i.test(zone);
    return {
      data: {
        zone,
        subtype: a.ZONE_SUBTY ?? null,
        isSpecialFloodHazardArea: isSfha,
        summary: isSfha ? `Special Flood Hazard Area (${zone}${a.ZONE_SUBTY ? ` — ${a.ZONE_SUBTY}` : ''}).` : `Minimal/moderate flood hazard (${zone}).`,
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
    resultRecordCount: '15',
    f: 'json',
  });
  const empty: ImpairedWatersSummary = {
    hasImpairedWaterWithin5km: false,
    impairedUnits: [],
    estimatedNitrogenBenefitNote: 'Restored 50-ft Giant Rivercane riparian buffers can absorb up to 100% of shallow agricultural nitrogen runoff.',
  };

  try {
    const res = await fetchJsonWithTimeout<{
      features?: { attributes?: { assessmentunitname?: string; overallstatus?: string; isimpaired?: string } }[];
    }>(
      `https://gispub.epa.gov/arcgis/rest/services/OW/ATTAINS_Assessment/MapServer/1/query?${params.toString()}`,
      undefined,
      7000,
    );
    const list = (res.features ?? [])
      .map((f) => {
        const a = f.attributes ?? {};
        const status = a.overallstatus ?? 'Unknown';
        const isImpaired = (a.isimpaired ?? '').toUpperCase() === 'Y' || /not support|impair/i.test(status);
        return { name: a.assessmentunitname ?? 'Unnamed Reach', status, isImpaired };
      })
      .filter((u, idx, arr) => arr.findIndex((x) => x.name === u.name) === idx);
    const hasImpaired = list.some((u) => u.isImpaired);

    return {
      data: {
        hasImpairedWaterWithin5km: hasImpaired,
        impairedUnits: list.slice(0, 6),
        estimatedNitrogenBenefitNote: hasImpaired
          ? 'IMPAIRED WATERSHED MATCH: Planting/restoring a 50-ft Giant Rivercane buffer here supports EPA 319 nitrogen-reduction targets.'
          : 'No EPA 303(d) impaired reach flagged within 5 km; rivercane buffers still protect baseline watershed quality.',
      },
      status: {
        id: 'epa-attains',
        label: '303(d) Impaired Waters',
        agency: 'U.S. EPA',
        status: list.length > 0 ? 'ok' : 'empty',
        message: hasImpaired ? 'Impaired waterway within 5 km!' : list.length > 0 ? `${list.length} assessed reach(es) within 5 km.` : 'No assessed reaches within 5 km.',
        latencyMs: Date.now() - start,
      },
    };
  } catch (err) {
    return {
      data: empty,
      status: { id: 'epa-attains', label: '303(d) Impaired Waters', agency: 'U.S. EPA', status: 'error', message: `EPA ATTAINS failed: ${err instanceof Error ? err.message : 'timeout'}`, latencyMs: Date.now() - start },
    };
  }
}

/**
 * Main entry: screen a single lat/lon point across all 11 live federal & Oklahoma geospatial APIs concurrently.
 */
export async function screenPoint(
  lat: number,
  lon: number,
  weights: ScoreWeights = DEFAULT_SCORE_WEIGHTS,
  acreageOverride = 0,
): Promise<ScreeningResult> {
  if (!isValidFiniteCoord(lat, lon)) {
    throw new Error('Coordinates must be finite WGS84 decimal degrees.');
  }
  if (!isWithinOklahomaBounds(lat, lon)) {
    throw new Error('Coordinates fall outside Oklahoma bounds (33.4–37.1°N, 103.1–94.3°W).');
  }

  // Run all 11 live federal & Oklahoma API queries concurrently, then classify landform using terrain + soil
  const [soilOut, hydroOut, wetOut, plssOut, boundaryOut, gbifOut, terrainOut, occOut, femaOut, padusOut, epaOut] =
    await Promise.all([
      fetchSoil(lat, lon),
      fetchHydrology(lat, lon),
      fetchWetlands(lat, lon),
      fetchPlss(lat, lon),
      fetchBoundaryContext(lat, lon),
      fetchGbifNearby(lat, lon),
      fetchTerrain(lat, lon, emptySoil()),
      fetchOccWells(lat, lon),
      fetchFemaFlood(lat, lon),
      fetchProtectedCorridor(lat, lon),
      fetchImpairedWaters(lat, lon),
    ]);

  terrainOut.data.landformClass = classifyLandform(terrainOut.data, soilOut.data);

  const rivercaneBreakdown = scoreRivercaneAndFlora(
    terrainOut.data,
    soilOut.data,
    hydroOut.data,
    wetOut.data,
    gbifOut.data,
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
  );

  const playbook = buildAcquisitionPlaybook(
    boundaryOut.data,
    rivercaneBreakdown.score,
    culturalBreakdown.score,
    occOut.data,
    femaOut.data,
    padusOut.data,
    epaOut.data,
  );

  return {
    coordinates: { lat, lon },
    timestamp: new Date().toISOString(),
    terrain: terrainOut.data,
    soil: soilOut.data,
    hydrology: hydroOut.data,
    wetlands: wetOut.data,
    plss: plssOut.data,
    boundary: boundaryOut.data,
    gbifNearby: gbifOut.data,
    environmentalRisk: occOut.data,
    femaFlood: femaOut.data,
    protectedCorridor: padusOut.data,
    impairedWaters: epaOut.data,
    dataSources: [
      terrainOut.status,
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
}

/**
 * Screens an entire drawn or imported polygon parcel using geodesic acreage and
 * multi-point interior sampling (centroid + up to 4 quadrant samples).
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
  if (!isWithinOklahomaBounds(centroid.lat, centroid.lon)) {
    throw new Error('Parcel centroid falls outside Oklahoma bounds.');
  }

  const sampleDefs = samplePolygonInterior(polygon, 4);
  const additionalSamples = sampleDefs.slice(1);

  const [centerResult, extraResults] = await Promise.all([
    screenPoint(centroid.lat, centroid.lon, weights, acreage),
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

  for (const r of extraResults) {
    if (r.status === 'fulfilled') {
      const { s, soilOut, hydroOut, wetOut, terrainOut } = r.value;
      const rc = scoreRivercaneAndFlora(terrainOut.data, soilOut.data, hydroOut.data, wetOut.data, centerResult.gbifNearby);
      const cs = scoreCulturalSensitivity(terrainOut.data, soilOut.data, hydroOut.data, wetOut.data, centerResult.plss);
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

  // Average the tract-level rivercane and cultural scores smoothly across samples
  const avgRivercane = Math.round(samples.reduce((sum, s) => sum + s.rivercaneScore, 0) / samples.length);
  const avgCultural = Math.round(samples.reduce((sum, s) => sum + s.culturalScore, 0) / samples.length);
  const compositeScore = computeCompositeScore(avgRivercane, avgCultural, centerResult.feasibilityBreakdown.score, weights);

  return {
    ...centerResult,
    rivercaneBreakdown: { ...centerResult.rivercaneBreakdown, score: avgRivercane },
    culturalBreakdown: { ...centerResult.culturalBreakdown, score: avgCultural },
    compositeScore,
    polygon,
    acreage,
    sampleCount: samples.length,
    samples,
    variabilityNote,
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
  const queryName = match?.scientificName ?? 'Arundinaria gigantea';

  const p = new URLSearchParams({
    scientificName: queryName,
    decimalLatitude: '33.60,35.50',
    decimalLongitude: '-96.65,-94.40',
    hasCoordinate: 'true',
    limit: '100',
  });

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
  }>(`https://api.gbif.org/v1/occurrence/search?${p.toString()}`, undefined, 12000);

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
