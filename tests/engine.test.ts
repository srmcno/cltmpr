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

  it('evaluates all 15 Choctaw culturally significant species with valid GBIF keys & seasons', () => {
    expect(CHOCTAW_CULTURAL_SPECIES).toHaveLength(15);
    const keys = new Set(CHOCTAW_CULTURAL_SPECIES.map((s) => s.gbifTaxonKey));
    expect(keys.size).toBe(15);
    for (const sp of CHOCTAW_CULTURAL_SPECIES) {
      expect(sp.gbifTaxonKey).toBeGreaterThan(0);
      expect(['Winter (Leaf-Off)', 'Spring', 'Summer', 'Autumn (Mast)']).toContain(sp.seasonalWindow);
    }
    const results = evaluateSpeciesSuitability(FLAT_TERRAIN, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, RICH_WETLANDS, []);
    expect(results).toHaveLength(15);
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
    expect(gpx).toContain('<wpt lat="34.239200" lon="-95.579000">');
    expect(gpx).toContain('<trkseg>');
    expect(kml).toContain('<kml xmlns="http://www.opengis.net/kml/2.2">');
    expect(kml).toContain('<Polygon>');
  });
});

describe('CLTMPR v3 Tribal Land Reclamation features', () => {
  it('classifies the three Historic Choctaw Districts and outside areas', async () => {
    const { classifyHistoricChoctawDistrict } = await import('../shared/choctawData.ts');
    expect(classifyHistoricChoctawDistrict(34.24, -95.58, 'Pushmataha').district).toBe('Pushmataha');
    expect(classifyHistoricChoctawDistrict(33.90, -95.51, 'Choctaw').district).toBe('Apuckshunnubbee');
    expect(classifyHistoricChoctawDistrict(34.92, -95.07, 'Latimer').district).toBe('Moshulatubbee');
    expect(classifyHistoricChoctawDistrict(34.4, -94.6, 'Le Flore').district).toBe('Apuckshunnubbee');
    expect(classifyHistoricChoctawDistrict(35.0, -94.6, 'Le Flore').district).toBe('Moshulatubbee');
    expect(classifyHistoricChoctawDistrict(35.46, -97.51, 'Oklahoma').district).toBe('Outside Choctaw Districts');
  });

  it('computes Grant-Stack Financial Estimate with WRE offset for wetlands', async () => {
    const { computeGrantStackEstimate } = await import('../shared/scoring.ts');
    const est = computeGrantStackEstimate({
      acreage: 100,
      pricePerAcre: 3000,
      rivercaneScore: 80,
      culturalScore: 70,
      inReservation: true,
      isSfhaOrWetland: true,
      hasImpairedWater: true,
      hasCriticalHabitat: true,
    });
    expect(est.grossCost).toBe(300000);
    expect(est.wreEasementOffset).toBe(195000);
    expect(est.netTribalCapital).toBeLessThan(est.grossCost);
    expect(est.leverageMultiplier).toBeGreaterThan(2);
  });

  it('computes Grant-Stack Financial Estimate for upland tracts, asking override, and zero cost', async () => {
    const { computeGrantStackEstimate } = await import('../shared/scoring.ts');
    const upland = computeGrantStackEstimate({
      acreage: 5,
      pricePerAcre: 4000,
      rivercaneScore: 30,
      culturalScore: 40,
      inReservation: false,
      isSfhaOrWetland: false,
      hasImpairedWater: false,
      hasCriticalHabitat: false,
    });
    expect(upland.wreEasementOffset).toBe(0);
    expect(upland.netTribalCapital).toBe(20000);
    expect(upland.notes.some((n) => n.includes('§151.11'))).toBe(true);

    const override = computeGrantStackEstimate({
      acreage: 50,
      pricePerAcre: 3000,
      askingPriceTotal: 250000,
      rivercaneScore: 75,
      culturalScore: 50,
      inReservation: true,
      isSfhaOrWetland: false,
      hasImpairedWater: false,
      hasCriticalHabitat: false,
    });
    expect(override.grossCost).toBe(250000);
    expect(override.wreEasementOffset).toBe(112500);

    const zero = computeGrantStackEstimate({
      acreage: 0,
      pricePerAcre: 3400,
      rivercaneScore: 50,
      culturalScore: 50,
      inReservation: true,
      isSfhaOrWetland: false,
      hasImpairedWater: false,
      hasCriticalHabitat: false,
    });
    expect(zero.grossCost).toBe(0);
    expect(zero.leverageMultiplier).toBe(1);
  });

  it('applies Indigenous Data Sovereignty redaction on external exports (GPX/KML/GeoJSON/CSV)', async () => {
    const { applyExportSovereignty, exportParcelsToGpx, exportParcelsToKml } = await import('../src/lib/fieldExport.ts');
    const { SAMPLE_POC_PARCELS, exportParcelsToCsv, exportParcelsToGeoJson } = await import('../src/lib/storage.ts');
    const restricted = { ...SAMPLE_POC_PARCELS[0], id: 'secret-1', name: 'Restricted THPO', sensitivityTier: 'thpo_restricted' as const };
    const sensitive = { ...SAMPLE_POC_PARCELS[1], choctawPlaceContext: 'Confidential elder note' };
    const open = { ...SAMPLE_POC_PARCELS[3], culturalScore: 50, localContextLabels: [] };

    const redacted = applyExportSovereignty([restricted, sensitive, open], 'external_redacted');
    expect(redacted).toHaveLength(2);
    expect(redacted.some((p) => p.id === 'secret-1')).toBe(false);
    const sensOut = redacted.find((p) => p.id === sensitive.id)!;
    expect(sensOut.boundary).toBeNull();
    expect(sensOut.choctawPlaceContext).toBe('');
    expect(sensOut.centroid.lat).toBe(34.62);
    expect(sensOut.centroid.lon).toBe(-95.28);

    const openOut = redacted.find((p) => p.id === open.id)!;
    expect(openOut.boundary).not.toBeNull();

    const gpx = exportParcelsToGpx([restricted, sensitive, open], 'external_redacted');
    expect(gpx).not.toContain('Restricted THPO');
    expect(gpx).toContain('lat="34.62"');

    const kml = exportParcelsToKml([restricted, sensitive, open], 'external_redacted');
    expect(kml).not.toContain('Restricted THPO');
    expect(kml).not.toContain('Confidential elder note');

    const geojson = exportParcelsToGeoJson([restricted, sensitive, open], 'external_redacted');
    expect(geojson).not.toContain('Restricted THPO');

    const csv = exportParcelsToCsv([restricted, sensitive, open], 'external_redacted');
    expect(csv).not.toContain('Restricted THPO');
    expect(csv).toContain('"34.62","-95.28"');
  });

  it('parses GeoJSON, KML, GPX, and CSV batch imports and rejects out-of-Oklahoma coordinates', async () => {
    const { parseBatchParcelFile } = await import('../src/lib/batchImport.ts');

    const geoJson = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'Kiamichi Test' }, geometry: { type: 'Point', coordinates: [-95.58, 34.24] } },
        { type: 'Feature', properties: { name: 'NYC Reject' }, geometry: { type: 'Point', coordinates: [-74.0, 40.71] } },
      ],
    });
    const gjRes = parseBatchParcelFile('tracts.geojson', geoJson);
    expect(gjRes).toHaveLength(1);
    expect(gjRes[0].name).toBe('Kiamichi Test');

    const kml = `<kml><Document><Placemark><name>KML Tract</name><Polygon><outerBoundaryIs><LinearRing><coordinates>-95.58,34.24,0 -95.57,34.24,0 -95.57,34.23,0 -95.58,34.23,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
    const kmlRes = parseBatchParcelFile('batch.kml', kml);
    expect(kmlRes).toHaveLength(1);
    expect(kmlRes[0].boundary).not.toBeNull();
    expect(kmlRes[0].acreage).toBeGreaterThan(100);

    const gpx = `<gpx><wpt lat="34.239" lon="-95.579"><name>GPX Cane Site</name><desc>Floodplain check</desc></wpt></gpx>`;
    const gpxRes = parseBatchParcelFile('walk.gpx', gpx);
    expect(gpxRes).toHaveLength(1);
    expect(gpxRes[0].name).toBe('GPX Cane Site');

    const csv = `name,lat,lon,notes\nOK Tract,34.62,-95.28,Terrace\nCA Reject,37.77,-122.41,Skip`;
    const csvRes = parseBatchParcelFile('list.csv', csv);
    expect(csvRes).toHaveLength(1);
    expect(csvRes[0].name).toBe('OK Tract');
  });

  it('integrates NLCD landCover, roadAccess, epaFacilities, and criticalHabitat into scoring & flags', async () => {
    const { buildAcquisitionPlaybook, buildDueDiligenceFlags } = await import('../shared/scoring.ts');
    const boundary = { inChoctawReservation: true, tribalAreaName: 'Choctaw OTSA', tribalGeoid: '5590R', countyName: 'McCurtain', countyFips: '40089' };
    const clearRisk = { wellsWithin1km: 0, activeWells: 0, inactiveWells: 0, orphanWells: 0, pluggedWells: 0, riskLevel: 'Clear' as const, nearestWells: [] };
    const sfha = { zone: 'X', subtype: null, isSpecialFloodHazardArea: false, summary: '' };
    const corridor = { adjacentUnitsCount: 0, nearestUnitName: null, nearestManager: null, totalProtectedAcres: 0, units: [] };
    const impaired = { hasImpairedWaterWithin5km: false, impairedUnits: [], estimatedNitrogenBenefitNote: '' };

    const intactForest = { nlcdCode: 42, nlcdClass: 'Evergreen Forest', treeCanopyPct: 85, isForestedOrWetland: true, restorationPosture: 'Protect Intact Canopy' as const };
    const developed = { nlcdCode: 24, nlcdClass: 'Developed, High Intensity', treeCanopyPct: 5, isForestedOrWetland: false, restorationPosture: 'Developed / Non-Habitat' as const };
    const interiorRoad = { nearestRoadDistanceM: 920, nearestRoadName: null, roadsWithin1500m: 1, accessClass: 'Interior / Easement Check Needed' as const };
    const epaBrownfield = { facilitiesWithin1500m: 1, brownfieldOrSuperfundCount: 1, enforcementCount: 0, facilities: [{ name: 'Old Yard', program: 'ACRES', interestType: 'Brownfield' }] };
    const esaHabitat = { hasCriticalHabitatWithin5km: true, habitats: [{ commonName: 'Leopard darter', scientificName: 'Percina pantherina', listingStatus: 'Threatened' }] };

    const forestRc = scoreRivercaneAndFlora(FLAT_TERRAIN, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, RICH_WETLANDS, [], intactForest);
    const devRc = scoreRivercaneAndFlora(FLAT_TERRAIN, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, RICH_WETLANDS, [], developed);
    expect(forestRc.score).toBeGreaterThan(devRc.score);

    const flags = buildDueDiligenceFlags(boundary, FLAT_TERRAIN, FLOODPLAIN_SOIL, RICH_WETLANDS, 70, 75, clearRisk, sfha, corridor, impaired, interiorRoad, epaBrownfield, esaHabitat);
    expect(flags.some((f) => f.includes('EPA FRS Alert'))).toBe(true);
    expect(flags.some((f) => f.includes('Access/Easement Check'))).toBe(true);
    expect(flags.some((f) => f.includes('Leopard darter'))).toBe(true);

    const grants = matchGrantPrograms(80, boundary, RICH_WETLANDS, FLOODPLAIN_SOIL, RIPARIAN_HYDRO, 75, 70, impaired, clearRisk, epaBrownfield, esaHabitat);
    expect(grants.find((g) => g.id === 'epa-brownfields')?.priority).toBe('Strong Match');
    expect(grants.find((g) => g.id === 'usfws-twg')?.priority).toBe('Strong Match');

    const playbook = buildAcquisitionPlaybook(boundary, 75, 70, clearRisk, sfha, corridor, impaired, epaBrownfield, esaHabitat);
    expect(playbook.primaryStrategy).toContain('Brownfields');
  });

  it('flags sensitivity correctly for external export across tiers, TK labels, and cultural score thresholds', async () => {
    const { isSensitiveForExternalExport } = await import('../src/lib/fieldExport.ts');
    const { SAMPLE_POC_PARCELS } = await import('../src/lib/storage.ts');
    const base = { ...SAMPLE_POC_PARCELS[3], sensitivityTier: 'public_poc' as const, localContextLabels: [], culturalScore: 40 };
    expect(isSensitiveForExternalExport(base)).toBe(false);
    expect(isSensitiveForExternalExport({ ...base, sensitivityTier: 'internal_acquisition' })).toBe(true);
    expect(isSensitiveForExternalExport({ ...base, sensitivityTier: 'thpo_restricted' })).toBe(true);
    expect(isSensitiveForExternalExport({ ...base, localContextLabels: ['tk-cs'] })).toBe(true);
    expect(isSensitiveForExternalExport({ ...base, culturalScore: 75 })).toBe(true);
  });

  it('matches NPS Tribal Heritage grant when cultural sensitivity meets threshold', () => {
    const boundary = { inChoctawReservation: true, tribalAreaName: 'Choctaw OTSA', tribalGeoid: '5590R', countyName: 'Pushmataha', countyFips: '40127' };
    const highCultural = matchGrantPrograms(40, boundary, EMPTY_WETLANDS, TERRACE_SOIL, DRY_HYDRO, 20, 72);
    const lowCultural = matchGrantPrograms(40, boundary, EMPTY_WETLANDS, TERRACE_SOIL, DRY_HYDRO, 20, 30);
    expect(highCultural.find((g) => g.id === 'nps-thpo-hpf')?.priority).toBe('Strong Match');
    expect(lowCultural.find((g) => g.id === 'nps-thpo-hpf')?.priority).toBe('Potential');
  });

  it('scores acquisition feasibility higher with direct road frontage than interior parcels', () => {
    const boundary = { inChoctawReservation: true, tribalAreaName: 'Choctaw OTSA', tribalGeoid: '5590R', countyName: 'Pushmataha', countyFips: '40127' };
    const clearRisk = { wellsWithin1km: 0, activeWells: 0, inactiveWells: 0, orphanWells: 0, pluggedWells: 0, riskLevel: 'Clear' as const, nearestWells: [] };
    const corridor = { adjacentUnitsCount: 0, nearestUnitName: null, nearestManager: null, totalProtectedAcres: 0, units: [] };
    const impaired = { hasImpairedWaterWithin5km: false, impairedUnits: [], estimatedNitrogenBenefitNote: '' };
    const direct = { nearestRoadDistanceM: 45, nearestRoadName: 'County Rd 1', roadsWithin1500m: 4, accessClass: 'Direct Frontage' as const };
    const interior = { nearestRoadDistanceM: 1200, nearestRoadName: null, roadsWithin1500m: 0, accessClass: 'Interior / Easement Check Needed' as const };
    const directScore = scoreAcquisitionFeasibility(40, boundary, EMPTY_WETLANDS, TERRACE_SOIL, RIPARIAN_HYDRO, corridor, clearRisk, impaired, direct);
    const interiorScore = scoreAcquisitionFeasibility(40, boundary, EMPTY_WETLANDS, TERRACE_SOIL, RIPARIAN_HYDRO, corridor, clearRisk, impaired, interior);
    expect(directScore.score).toBeGreaterThanOrEqual(interiorScore.score);
  });
});
