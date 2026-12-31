import { describe, expect, it } from 'vitest';
import { CHOCTAW_COUNTIES, CHOCTAW_CULTURAL_SPECIES, DEFAULT_SCORE_WEIGHTS } from '../shared/choctawData.ts';
import {
  buildBlmGloUrl,
  isValidFiniteCoord,
  isWithinOklahomaBounds,
  polygonAreaAcres,
  samplePolygonInterior,
} from '../shared/geometry.ts';
import {
  computeCompositeScore,
  evaluateSpeciesSuitability,
  matchGrantPrograms,
  scoreAcquisitionFeasibility,
  scoreCulturalSensitivity,
  scoreRivercaneAndFlora,
} from '../shared/scoring.ts';
import type { GeoJsonPolygon, HydrologySummary, PlssLocation, SoilSummary, TerrainSummary, WetlandSummary } from '../shared/types.ts';

const FLOODPLAIN_SOIL: SoilSummary = {
  mukey: '571292',
  musym: 'Gu',
  muname: 'Guyton silt loam, frequently flooded',
  componentName: 'Guyton',
  componentPct: 85,
  drainageClass: 'Poorly drained',
  hydricRating: 'Yes',
  taxOrder: 'Alfisols',
  floodFrequency: 'Frequent',
  waterTableDepthCm: 15,
  isAlluvialOrFloodplain: true,
};

const TERRACE_SOIL: SoilSummary = {
  mukey: '571299',
  musym: 'Be',
  muname: 'Bernow fine sandy loam, 1 to 3 percent slopes',
  componentName: 'Bernow',
  componentPct: 90,
  drainageClass: 'Well drained',
  hydricRating: 'No',
  taxOrder: 'Alfisols',
  floodFrequency: 'None',
  waterTableDepthCm: null,
  isAlluvialOrFloodplain: false,
};

const FLAT_TERRAIN: TerrainSummary = {
  elevationM: 154,
  elevationFt: 505,
  slopeDeg: 1.2,
  aspectDeg: 180,
  aspectCardinal: 'S',
  landformClass: 'Active Alluvial Floodplain / Bottomland',
  source: 'USGS 3DEP ImageServer',
};

const STEEP_TERRAIN: TerrainSummary = {
  elevationM: 390,
  elevationFt: 1280,
  slopeDeg: 18.5,
  aspectDeg: 45,
  aspectCardinal: 'NE',
  landformClass: 'Steep Upland / Escarpment',
  source: 'USGS 3DEP ImageServer',
};

const RIPARIAN_HYDRO: HydrologySummary = {
  nearestStreamDistanceM: 95,
  nearestPerennialDistanceM: 120,
  nearestNamedStream: 'Kiamichi River',
  streamsWithin2km: 6,
  perennialWithin2km: 3,
  streams: [],
};

const DRY_HYDRO: HydrologySummary = {
  nearestStreamDistanceM: 1850,
  nearestPerennialDistanceM: null,
  nearestNamedStream: null,
  streamsWithin2km: 1,
  perennialWithin2km: 0,
  streams: [],
};

const RICH_WETLANDS: WetlandSummary = {
  wetlandsWithin1km: 4,
  totalAcresWithin1km: 38.2,
  hasForestedWetland: true,
  hasShrubWetland: true,
  hasEmergentWetland: true,
  hasRiverine: true,
  dominantType: 'Freshwater Forested/Shrub Wetland',
  wetlands: [],
};

const EMPTY_WETLANDS: WetlandSummary = {
  wetlandsWithin1km: 0,
  totalAcresWithin1km: 0,
  hasForestedWetland: false,
  hasShrubWetland: false,
  hasEmergentWetland: false,
  hasRiverine: false,
  dominantType: null,
  wetlands: [],
};

const INDIAN_MERIDIAN_PLSS: PlssLocation = {
  plssId: 'OK170040S0160E0',
  stateAbbr: 'OK',
  principalMeridianCode: '17',
  principalMeridianName: 'Indian Meridian',
  townshipNo: '004',
  townshipDir: 'S',
  rangeNo: '016',
  rangeDir: 'E',
  townshipLabel: '4S 16E',
  section: '3',
  legalDescription: 'Sec. 3, T4S R16E, Indian Meridian, OK',
};

describe('geometry & validation helpers', () => {
  it('validates finite WGS84 and Oklahoma bounds strictly', () => {
    expect(isValidFiniteCoord(34.23, -95.62)).toBe(true);
    expect(isValidFiniteCoord(Number.NaN, -95.62)).toBe(false);
    expect(isWithinOklahomaBounds(34.23, -95.62)).toBe(true);
    expect(isWithinOklahomaBounds(40.71, -74.0)).toBe(false);
    expect(isWithinOklahomaBounds(34.23, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('computes accurate geodesic acreage for a ~1 sq mile section (~640 ac)', () => {
    // At ~34.2°N: 1 mile ≈ 0.01449° lat, 0.01750° lon
    const sectionPoly: GeoJsonPolygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-95.62, 34.2],
          [-95.6025, 34.2],
          [-95.6025, 34.21449],
          [-95.62, 34.21449],
          [-95.62, 34.2],
        ],
      ],
    };
    const acres = polygonAreaAcres(sectionPoly);
    expect(acres).toBeGreaterThan(600);
    expect(acres).toBeLessThan(680);
  });

  it('samples centroid plus interior quadrant points', () => {
    const poly: GeoJsonPolygon = {
      type: 'Polygon',
      coordinates: [
        [
          [-95.625, 34.233],
          [-95.616, 34.233],
          [-95.616, 34.227],
          [-95.625, 34.227],
          [-95.625, 34.233],
        ],
      ],
    };
    const samples = samplePolygonInterior(poly, 4);
    expect(samples.length).toBe(5);
    expect(samples[0].label).toBe('Centroid');
  });

  it('builds BLM GLO URL pre-filled with Indian Meridian township & range', () => {
    const url = buildBlmGloUrl(INDIAN_MERIDIAN_PLSS);
    expect(url).toContain('glorecords.blm.gov');
    const decoded = decodeURIComponent(url);
    expect(decoded).toContain('mer=17');
    expect(decoded).toContain('twn=4');
    expect(decoded).toContain('twndir=S');
    expect(decoded).toContain('rng=16');
    expect(decoded).toContain('rngdir=E');
  });
});

describe('scoring engine', () => {
  it('scores Kiamichi-like floodplain significantly higher for rivercane than steep dry upland', () => {
    const prime = scoreRivercaneAndFlora(FLAT_TERRAIN, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, RICH_WETLANDS, [
      {
        key: 1,
        scientificName: 'Arundinaria gigantea',
        commonName: 'Giant Rivercane',
        lat: 34.23,
        lon: -95.62,
        eventDate: '2025-02-01',
        basisOfRecord: 'HUMAN_OBSERVATION',
        locality: 'Kiamichi River',
        datasetName: null,
        county: 'Pushmataha',
        coordinateUncertaintyM: 50,
      },
    ]);
    const upland = scoreRivercaneAndFlora(STEEP_TERRAIN, TERRACE_SOIL, DRY_HYDRO, EMPTY_WETLANDS, []);
    expect(prime.score).toBeGreaterThanOrEqual(85);
    expect(upland.score).toBeLessThan(35);
    expect(prime.score).toBeGreaterThan(upland.score + 50);
  });

  it('rewards flood-free well-drained terraces near perennial water for cultural predictive sensitivity', () => {
    const terrace = scoreCulturalSensitivity(FLAT_TERRAIN, TERRACE_SOIL, RIPARIAN_HYDRO, RICH_WETLANDS, INDIAN_MERIDIAN_PLSS);
    const steep = scoreCulturalSensitivity(STEEP_TERRAIN, TERRACE_SOIL, DRY_HYDRO, EMPTY_WETLANDS, INDIAN_MERIDIAN_PLSS);
    expect(terrace.score).toBeGreaterThanOrEqual(85);
    expect(steep.score).toBeLessThan(55);
  });

  it('recomputes composite score proportionally with custom weights', () => {
    expect(computeCompositeScore(100, 0, 0, { rivercane: 100, cultural: 0, feasibility: 0 })).toBe(100);
    expect(computeCompositeScore(100, 0, 0, { rivercane: 0, cultural: 100, feasibility: 0 })).toBe(0);
    expect(computeCompositeScore(80, 70, 60, DEFAULT_SCORE_WEIGHTS)).toBe(72);
  });

  it('evaluates all 10 Choctaw culturally significant species and sorts descending', () => {
    const results = evaluateSpeciesSuitability(FLAT_TERRAIN, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, RICH_WETLANDS, []);
    expect(results).toHaveLength(CHOCTAW_CULTURAL_SPECIES.length);
    expect(results[0].score).toBeGreaterThanOrEqual(results[results.length - 1].score);
    const cane = results.find((r) => r.speciesId === 'rivercane');
    expect(cane?.score).toBeGreaterThanOrEqual(75);
  });

  it('matches strong conservation grants for on-reservation riparian tracts', () => {
    const grants = matchGrantPrograms(
      140,
      { inChoctawReservation: true, tribalAreaName: 'Choctaw OTSA', tribalGeoid: '5590R', countyName: 'Pushmataha', countyFips: '40127' },
      RICH_WETLANDS,
      FLOODPLAIN_SOIL,
      RIPARIAN_HYDRO,
      85,
      78,
    );
    expect(grants.some((g) => g.id === 'nrcs-wre' && g.priority === 'Strong Match')).toBe(true);
    expect(grants.some((g) => g.id === 'bia-ftt' && g.priority === 'Strong Match')).toBe(true);
    expect(grants.some((g) => g.id === 'usace-rra' && g.priority === 'Strong Match')).toBe(true);
  });

  it('handles partial missing federal API data gracefully without throwing', () => {
    const emptyTerrain: TerrainSummary = {
      elevationM: null,
      elevationFt: null,
      slopeDeg: null,
      aspectDeg: null,
      aspectCardinal: null,
      landformClass: 'Unknown Relief',
      source: 'error',
    };
    const emptySoil: SoilSummary = {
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
    const feas = scoreAcquisitionFeasibility(
      0,
      { inChoctawReservation: false, tribalAreaName: null, tribalGeoid: null, countyName: null, countyFips: null },
      EMPTY_WETLANDS,
      emptySoil,
      DRY_HYDRO,
    );
    expect(feas.score).toBeGreaterThanOrEqual(0);
    expect(feas.score).toBeLessThanOrEqual(100);
    const rc = scoreRivercaneAndFlora(emptyTerrain, emptySoil, DRY_HYDRO, EMPTY_WETLANDS, []);
    expect(rc.score).toBeGreaterThanOrEqual(0);
    expect(CHOCTAW_COUNTIES).toHaveLength(11); // 10 full + Hughes (0.5)
  });

  it('penalizes orphan wells and selects Hold playbook when OCC liability is High', async () => {
    const { buildAcquisitionPlaybook } = await import('../shared/scoring.ts');
    const highRisk = {
      wellsWithin1km: 2,
      activeWells: 0,
      inactiveWells: 1,
      orphanWells: 1,
      pluggedWells: 0,
      riskLevel: 'High' as const,
      nearestWells: [],
    };
    const clearRisk = { ...highRisk, wellsWithin1km: 0, inactiveWells: 0, orphanWells: 0, riskLevel: 'Clear' as const };
    const corridor = { adjacentUnitsCount: 1, nearestUnitName: 'Pushmataha WMA', nearestManager: 'ODWC', totalProtectedAcres: 19200, units: [] };
    const impaired = { hasImpairedWaterWithin5km: true, impairedUnits: [{ name: 'Kiamichi River', status: 'Not Supporting', isImpaired: true }], estimatedNitrogenBenefitNote: '' };
    const sfha = { zone: 'AE', subtype: 'Floodway', isSpecialFloodHazardArea: true, summary: '' };
    const boundary = { inChoctawReservation: true, tribalAreaName: 'Choctaw OTSA', tribalGeoid: '5590R', countyName: 'Pushmataha', countyFips: '40127' };

    const cleanFeas = scoreAcquisitionFeasibility(120, boundary, RICH_WETLANDS, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, corridor, clearRisk, impaired);
    const riskyFeas = scoreAcquisitionFeasibility(120, boundary, RICH_WETLANDS, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, corridor, highRisk, impaired);
    expect(cleanFeas.score).toBeGreaterThan(riskyFeas.score + 8);

    const holdPlaybook = buildAcquisitionPlaybook(boundary, 80, 70, highRisk, sfha, corridor, impaired);
    expect(holdPlaybook.primaryStrategy).toContain('Hold');
    expect(holdPlaybook.riskAlert).toBeTruthy();

    const wrePlaybook = buildAcquisitionPlaybook(boundary, 82, 60, clearRisk, sfha, corridor, impaired);
    expect(wrePlaybook.primaryStrategy).toContain('NRCS WRE');

    const grants = matchGrantPrograms(120, boundary, RICH_WETLANDS, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, 80, 60, impaired);
    expect(grants.find((g) => g.id === 'epa-wetlands')?.priority).toBe('Strong Match');
  });

  it('generates valid GPX 1.1 and KML 2.2 offline field walkover exports', async () => {
    const { exportParcelsToGpx, exportParcelsToKml } = await import('../src/lib/fieldExport.ts');
    const { SAMPLE_POC_PARCELS } = await import('../src/lib/storage.ts');
    const gpx = exportParcelsToGpx([SAMPLE_POC_PARCELS[0]]);
    const kml = exportParcelsToKml([SAMPLE_POC_PARCELS[0]]);
    expect(gpx).toContain('<gpx version="1.1"');
    expect(gpx).toContain('<wpt lat="34.230400" lon="-95.620200">');
    expect(gpx).toContain('<trkseg>');
    expect(kml).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');
    expect(kml).toContain('<Polygon>');
  });
});
