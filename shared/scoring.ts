import { ACQUISITION_GRANT_PROGRAMS, CHOCTAW_CULTURAL_SPECIES, DEFAULT_SCORE_WEIGHTS } from './choctawData.ts';
import type {
  AcquisitionPlaybook,
  BoundaryContext,
  CriticalHabitatSummary,
  EpaFacilitySummary,
  FemaFloodSummary,
  GbifRecord,
  GrantStackEstimate,
  HydrologySummary,
  ImpairedWatersSummary,
  LandCoverSummary,
  MatchedGrant,
  OilGasLiabilitySummary,
  PlssLocation,
  ProtectedCorridorSummary,
  RoadAccessSummary,
  ScoreBreakdown,
  ScoreFactor,
  ScoreWeights,
  SoilSummary,
  SpeciesSuitability,
  TerrainSummary,
  WetlandSummary,
} from './types.ts';

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

export function scoreToTier(score: number): 'Very High' | 'High' | 'Moderate' | 'Low' {
  if (score >= 80) return 'Very High';
  if (score >= 60) return 'High';
  if (score >= 40) return 'Moderate';
  return 'Low';
}

export function computeCompositeScore(
  rivercaneScore: number,
  culturalScore: number,
  feasibilityScore: number,
  weights: ScoreWeights = DEFAULT_SCORE_WEIGHTS,
): number {
  const sum = weights.rivercane + weights.cultural + weights.feasibility;
  if (sum <= 0) return clamp((rivercaneScore + culturalScore + feasibilityScore) / 3);
  const raw =
    (rivercaneScore * weights.rivercane +
      culturalScore * weights.cultural +
      feasibilityScore * weights.feasibility) /
    sum;
  return clamp(raw);
}

/**
 * Classifies landform context from bare-earth 3DEP terrain + soil flood regime.
 */
export function classifyLandform(terrain: { elevationM: number | null; slopeDeg: number | null }, soil: SoilSummary): string {
  const slope = terrain.slopeDeg;
  const flood = (soil.floodFrequency ?? '').toLowerCase();
  const isFloodplain = flood.includes('frequent') || flood.includes('occasional') || soil.isAlluvialOrFloodplain;

  if (slope === null) return isFloodplain ? 'Alluvial Floodplain (Slope Pending)' : 'Unknown Relief';
  if (slope <= 2 && isFloodplain) return 'Active Alluvial Floodplain / Bottomland';
  if (slope <= 4 && !flood.includes('frequent')) return 'Low-Relief Terrace / Stream Bench';
  if (slope <= 2 && !isFloodplain) return 'Upland Flat / Broad Divide';
  if (slope <= 8) return 'Gentle Footslope / Rolling Terrace';
  if (slope <= 16) return 'Moderate Ridge Side-Slope';
  return 'Steep Upland / Escarpment';
}

/**
 * Scores habitat suitability for Giant Rivercane (Arundinaria gigantea) & riparian flora.
 */
export function scoreRivercaneAndFlora(
  terrain: TerrainSummary,
  soil: SoilSummary,
  hydrology: HydrologySummary,
  wetlands: WetlandSummary,
  gbifNearby: GbifRecord[],
  landCover?: LandCoverSummary,
): ScoreBreakdown {
  const factors: ScoreFactor[] = [];

  // 1. Proximity to perennial/named water (max 25)
  let waterPts = 4;
  let waterRationale = 'No NHD flowlines mapped within 2 km search radius.';
  const dPer = hydrology.nearestPerennialDistanceM;
  const dAny = hydrology.nearestStreamDistanceM;
  if (dPer !== null && dPer <= 150) {
    waterPts = 25;
    waterRationale = `Immediate riparian frontage (${Math.round(dPer)} m to perennial channel).`;
  } else if (dPer !== null && dPer <= 450) {
    waterPts = 21;
    waterRationale = `Strong riparian zone (${Math.round(dPer)} m to perennial stream).`;
  } else if (dPer !== null && dPer <= 1000) {
    waterPts = 15;
    waterRationale = `Moderate proximity (${Math.round(dPer)} m to perennial channel).`;
  } else if (dAny !== null && dAny <= 400) {
    waterPts = 14;
    waterRationale = `Near intermittent/unnamed channel (${Math.round(dAny)} m).`;
  } else if (dAny !== null && dAny <= 1200) {
    waterPts = 9;
    waterRationale = `Within 1.2 km of mapped drainage (${Math.round(dAny)} m).`;
  }
  factors.push({
    id: 'hydrology-proximity',
    label: 'Riparian Water Proximity',
    points: waterPts,
    maxPoints: 25,
    rationale: waterRationale,
  });

  // 2. Floodplain / Alluvial Soil Regime (max 25)
  const flood = (soil.floodFrequency ?? '').toLowerCase();
  const drainage = (soil.drainageClass ?? '').toLowerCase();
  let soilPts = 5;
  let soilRationale = 'SSURGO soil record unavailable; neutral baseline applied.';
  if (soil.muname) {
    if (flood.includes('frequent') || flood.includes('occasional')) {
      soilPts = 25;
      soilRationale = `${soil.muname} (${soil.floodFrequency} flooding — classic historic canebrake soil).`;
    } else if (soil.isAlluvialOrFloodplain || flood.includes('rare')) {
      soilPts = 20;
      soilRationale = `${soil.muname} (Alluvial/low-terrace soil compatible with rivercane).`;
    } else if (drainage.includes('moderately well') || drainage.includes('somewhat poorly')) {
      soilPts = 14;
      soilRationale = `${soil.muname} (${soil.drainageClass} — suitable moisture retention).`;
    } else if (drainage.includes('well drained')) {
      soilPts = 9;
      soilRationale = `${soil.muname} (Upland well-drained; better suited to sassafras/persimmon than cane).`;
    } else {
      soilPts = 8;
      soilRationale = `${soil.muname} (${soil.drainageClass ?? 'Drainage unspecified'}).`;
    }
  }
  factors.push({
    id: 'soil-floodplain',
    label: 'SSURGO Floodplain & Drainage Fit',
    points: soilPts,
    maxPoints: 25,
    rationale: soilRationale,
  });

  // 3. Wetland Connectivity — NWI (max 20)
  let wetPts = 2;
  let wetRationale = 'No USFWS NWI wetlands mapped within 1 km.';
  if (wetlands.hasForestedWetland && wetlands.hasRiverine) {
    wetPts = 20;
    wetRationale = `${wetlands.wetlandsWithin1km} NWI wetlands (${wetlands.totalAcresWithin1km.toFixed(1)} ac) including forested bottomlands & riverine.`;
  } else if (wetlands.hasForestedWetland || wetlands.hasShrubWetland) {
    wetPts = 16;
    wetRationale = `Forested/shrub wetlands present within 1 km (${wetlands.totalAcresWithin1km.toFixed(1)} ac total).`;
  } else if (wetlands.hasRiverine || wetlands.hasEmergentWetland) {
    wetPts = 12;
    wetRationale = `Riverine or emergent wetlands mapped nearby (${wetlands.wetlandsWithin1km} polygons).`;
  } else if (wetlands.wetlandsWithin1km > 0) {
    wetPts = 7;
    wetRationale = `${wetlands.wetlandsWithin1km} small pond/wetland feature(s) within 1 km.`;
  }
  if (landCover?.nlcdClass && landCover.nlcdCode !== null) {
    const canopyNote = landCover.treeCanopyPct !== null ? ` (${landCover.treeCanopyPct}% canopy)` : '';
    wetRationale += ` NLCD: ${landCover.nlcdClass}${canopyNote} — ${landCover.restorationPosture}.`;
    if (landCover.restorationPosture === 'Developed / Non-Habitat') {
      wetPts = Math.max(0, wetPts - 12);
    }
  }
  factors.push({
    id: 'wetland-connectivity',
    label: 'NWI Wetland & Canopy Context',
    points: wetPts,
    maxPoints: 20,
    rationale: wetRationale,
  });

  // 4. Bare-earth Slope & Elevation (max 15)
  let topoPts = 6;
  let topoRationale = 'Slope unavailable from 3DEP.';
  const slope = terrain.slopeDeg;
  const elev = terrain.elevationM;
  if (slope !== null) {
    if (slope <= 3) {
      topoPts = 13;
      topoRationale = `Low gradient (${slope.toFixed(1)}°) ideal for dense canebrake & riparian buffers.`;
    } else if (slope <= 6) {
      topoPts = 10;
      topoRationale = `Gentle slope (${slope.toFixed(1)}°) compatible with lower terrace planting.`;
    } else if (slope <= 11) {
      topoPts = 5;
      topoRationale = `Moderate slope (${slope.toFixed(1)}°) limits floodplain cane extent.`;
    } else {
      topoPts = 2;
      topoRationale = `Steep terrain (${slope.toFixed(1)}°) favors upland species over rivercane.`;
    }
    if (elev !== null && elev >= 90 && elev <= 280) {
      topoPts = Math.min(15, topoPts + 2);
      topoRationale += ` Elevation (${Math.round(elev)} m) matches SE Oklahoma valley floors.`;
    }
  }
  factors.push({
    id: 'terrain-gradient',
    label: '3DEP Slope & Valley Elevation',
    points: topoPts,
    maxPoints: 15,
    rationale: topoRationale,
  });

  // 5. Verified GBIF Regional Occurrences (max 15)
  const caneRecords = gbifNearby.filter((r) => r.scientificName.toLowerCase().includes('arundinaria')).length;
  const totalCultural = gbifNearby.length;
  let gbifPts = 0;
  let gbifRationale = 'No public GBIF cultural flora records within ~15 km (common on private rural land).';
  if (caneRecords >= 2) {
    gbifPts = 15;
    gbifRationale = `${caneRecords} verified Arundinaria gigantea (Giant Rivercane) records nearby.`;
  } else if (caneRecords === 1) {
    gbifPts = 12;
    gbifRationale = '1 verified Giant Rivercane occurrence recorded within ~15 km.';
  } else if (totalCultural >= 5) {
    gbifPts = 9;
    gbifRationale = `${totalCultural} verified Choctaw cultural plant occurrences recorded nearby.`;
  } else if (totalCultural >= 1) {
    gbifPts = 5;
    gbifRationale = `${totalCultural} public GBIF cultural flora record(s) within ~15 km.`;
  }
  factors.push({
    id: 'gbif-occurrences',
    label: 'GBIF Regional Occurrence Signal',
    points: gbifPts,
    maxPoints: 15,
    rationale: gbifRationale,
  });

  const score = clamp(factors.reduce((sum, f) => sum + f.points, 0));
  return { score, tier: scoreToTier(score), factors };
}

/**
 * Predictive Cultural & Archaeological Sensitivity Model (public-data only).
 * Models flood-free elevated terraces/benches near perennial water with well-drained
 * alluvial soils and historic Indian Territory survey context.
 * NOT a substitute for restricted Oklahoma Archaeological Survey or Choctaw THPO review.
 */
export function scoreCulturalSensitivity(
  terrain: TerrainSummary,
  soil: SoilSummary,
  hydrology: HydrologySummary,
  wetlands: WetlandSummary,
  plss: PlssLocation,
): ScoreBreakdown {
  const factors: ScoreFactor[] = [];

  // 1. Distance to perennial water / confluence zone (max 30)
  const dPer = hydrology.nearestPerennialDistanceM;
  const dAny = hydrology.nearestStreamDistanceM;
  let waterPts = 5;
  let waterRationale = 'Over 2 km from mapped NHD channels.';
  if (dPer !== null && dPer <= 300) {
    waterPts = 30;
    waterRationale = `Within ${Math.round(dPer)} m of perennial water (${hydrology.nearestNamedStream ?? 'unnamed'}) — primary habitation zone.`;
  } else if (dPer !== null && dPer <= 750) {
    waterPts = 24;
    waterRationale = `${Math.round(dPer)} m from perennial channel — strong terrace access to water.`;
  } else if (dPer !== null && dPer <= 1500) {
    waterPts = 16;
    waterRationale = `${Math.round(dPer)} m from perennial stream corridor.`;
  } else if (dAny !== null && dAny <= 500) {
    waterPts = 17;
    waterRationale = `${Math.round(dAny)} m from mapped seasonal/intermittent drainage.`;
  }
  if (hydrology.streamsWithin2km >= 4 && waterPts < 30) {
    waterPts = Math.min(30, waterPts + 3);
    waterRationale += ` Confluence proximity (${hydrology.streamsWithin2km} channels within 2 km).`;
  }
  factors.push({
    id: 'cultural-water',
    label: 'Water & Confluence Proximity',
    points: waterPts,
    maxPoints: 30,
    rationale: waterRationale,
  });

  // 2. Flood-Free Terrace / Bench Micro-Slope (max 25)
  const slope = terrain.slopeDeg;
  const flood = (soil.floodFrequency ?? '').toLowerCase();
  let terracePts = 10;
  let terraceRationale = 'Terrain slope pending from 3DEP.';
  if (slope !== null) {
    if (slope <= 4 && !flood.includes('frequent')) {
      terracePts = 25;
      terraceRationale = `Flat-to-gentle (${slope.toFixed(1)}°), non-frequently-flooded bench — highest settlement probability.`;
    } else if (slope <= 4 && flood.includes('frequent')) {
      terracePts = 14;
      terraceRationale = `Gentle relief (${slope.toFixed(1)}°) but frequent flooding reduces permanent village probability (seasonal resource zone).`;
    } else if (slope <= 8) {
      terracePts = 18;
      terraceRationale = `Gentle lower slope (${slope.toFixed(1)}°) suitable for camps, trails, or historic farmsteads.`;
    } else if (slope <= 14) {
      terracePts = 10;
      terraceRationale = `Moderate slope (${slope.toFixed(1)}°) — rock shelters/upland trails possible; lower habitation density.`;
    } else {
      terracePts = 4;
      terraceRationale = `Steep slope (${slope.toFixed(1)}°) — low probability for open-air habitation.`;
    }
  }
  factors.push({
    id: 'cultural-terrace',
    label: 'Flood-Free Terrace Signature',
    points: terracePts,
    maxPoints: 25,
    rationale: terraceRationale,
  });

  // 3. Well-Drained Sandy / Alluvial Soil Affinity (max 20)
  const drainage = (soil.drainageClass ?? '').toLowerCase();
  const muLower = (soil.muname ?? '').toLowerCase();
  let soilPts = 8;
  let soilRationale = 'SSURGO soil data unavailable.';
  if (soil.muname) {
    const loamyOrSandy = muLower.includes('loam') || muLower.includes('sand') || muLower.includes('silt');
    if ((drainage.includes('well drained') || drainage.includes('moderately well')) && loamyOrSandy && !flood.includes('frequent')) {
      soilPts = 20;
      soilRationale = `Well-drained loam/sandy terrace (${soil.muname}) favored for agriculture & habitation.`;
    } else if (soil.isAlluvialOrFloodplain && !flood.includes('frequent')) {
      soilPts = 16;
      soilRationale = `Alluvial soil unit (${soil.muname}) with moderate preservation potential.`;
    } else if (soil.hydricRating === 'Yes') {
      soilPts = 8;
      soilRationale = 'Hydric soil — lower habitation density, higher potential for historic resource/gathering margins.';
    } else {
      soilPts = 12;
      soilRationale = `${soil.muname} (${soil.drainageClass ?? 'drainage unknown'}).`;
    }
  }
  factors.push({
    id: 'cultural-soil',
    label: 'Habitation & Agricultural Soil Quality',
    points: soilPts,
    maxPoints: 20,
    rationale: soilRationale,
  });

  // 4. Historic Ecological Resource Richness (max 15)
  let ecoPts = 4;
  let ecoRationale = 'Limited mapped wetland edge diversity within 1 km.';
  if (wetlands.wetlandsWithin1km >= 3 && (wetlands.hasForestedWetland || wetlands.hasEmergentWetland)) {
    ecoPts = 15;
    ecoRationale = `High resource ecotone (${wetlands.wetlandsWithin1km} NWI wetlands within 1 km) supporting historic foraging & hunting.`;
  } else if (wetlands.wetlandsWithin1km >= 1) {
    ecoPts = 10;
    ecoRationale = `Nearby wetland edge (${wetlands.totalAcresWithin1km.toFixed(1)} ac within 1 km).`;
  }
  factors.push({
    id: 'cultural-ecotone',
    label: 'Resource Ecotone & Wetland Margin',
    points: ecoPts,
    maxPoints: 15,
    rationale: ecoRationale,
  });

  // 5. Indian Territory PLSS / Archival Research Readiness (max 10)
  const hasPlss = Boolean(plss.townshipLabel && plss.section);
  const archPts = hasPlss ? 10 : 4;
  const archRationale = hasPlss
    ? `Mapped to ${plss.legalDescription} — ready for 1895–1899 BLM GLO Dawes-era plat & cabin/cemetery note lookup.`
    : 'PLSS section lookup incomplete; manual quadrangle alignment recommended for GLO plat review.';
  factors.push({
    id: 'cultural-plss',
    label: 'GLO / Dawes Survey Indexing',
    points: archPts,
    maxPoints: 10,
    rationale: archRationale,
  });

  const score = clamp(factors.reduce((sum, f) => sum + f.points, 0));
  return { score, tier: scoreToTier(score), factors };
}

/**
 * Evaluates practical acquisition, corridor consolidation, Phase I ESA risk & grant-funding feasibility.
 */
export function scoreAcquisitionFeasibility(
  acreage: number,
  boundary: BoundaryContext,
  wetlands: WetlandSummary,
  soil: SoilSummary,
  hydrology: HydrologySummary,
  protectedCorridor?: ProtectedCorridorSummary,
  environmentalRisk?: OilGasLiabilitySummary,
  impairedWaters?: ImpairedWatersSummary,
  roadAccess?: RoadAccessSummary,
  epaFacilities?: EpaFacilitySummary,
  criticalHabitat?: CriticalHabitatSummary,
): ScoreBreakdown {
  const factors: ScoreFactor[] = [];

  // 1. Reservation Boundary Status (max 25)
  const resPts = boundary.inChoctawReservation ? 25 : 10;
  factors.push({
    id: 'feas-reservation',
    label: 'Reservation Boundary Priority',
    points: resPts,
    maxPoints: 25,
    rationale: boundary.inChoctawReservation
      ? `Inside ${boundary.tribalAreaName ?? 'Choctaw Nation Reservation'} — streamlined 2024 on-reservation Fee-to-Trust criteria (25 CFR §151.10).`
      : 'Outside Choctaw Nation Reservation boundary — off-reservation Fee-to-Trust requires heightened nexus review (25 CFR §151.11).',
  });

  // 2. Grant-Match Leverage via Floodplain/Wetland/303(d)/Critical Habitat (max 25)
  const isRiparian =
    wetlands.wetlandsWithin1km > 0 ||
    soil.hydricRating === 'Yes' ||
    (soil.floodFrequency ?? '').toLowerCase().includes('frequent') ||
    (hydrology.nearestPerennialDistanceM ?? Infinity) <= 500;
  let grantPts = isRiparian ? 21 : 12;
  let grantNote = isRiparian
    ? 'Strong eligibility for NRCS WRE, EQIP riparian buffers, EPA 319, and USACE Rivercane Alliance funding.'
    : 'Eligible for USFWS Tribal Wildlife Grants & BIA acquisition pathways; lower wetland easement payout.';
  if (impairedWaters?.hasImpairedWaterWithin5km) {
    grantPts = Math.min(25, grantPts + 3);
    grantNote += ' Adjacent EPA 303(d) impaired waterway unlocks higher water-quality grant priority.';
  }
  if (criticalHabitat?.hasCriticalHabitatWithin5km) {
    grantPts = Math.min(25, grantPts + 3);
    grantNote += ` Overlaps/borders USFWS Critical Habitat (${criticalHabitat.habitats.map((h) => h.commonName).slice(0, 2).join(', ')}) — boosts USFWS TWG competitiveness.`;
  }
  factors.push({
    id: 'feas-grants',
    label: 'Conservation Easement & Grant Leverage',
    points: grantPts,
    maxPoints: 25,
    rationale: grantNote,
  });

  // 3. Tract Size Utility & Road Access Check (max 20)
  let sizePts = 14;
  let sizeRationale = 'Point screening mode (snap a 40-ac Dawes aliquot or draw a tract boundary for exact acreage).';
  if (acreage > 0) {
    if (acreage >= 40 && acreage <= 1200) {
      sizePts = 20;
      sizeRationale = `${acreage.toFixed(1)} acres — ideal scale for landscape restoration, riparian buffers, and stewardship access.`;
    } else if (acreage >= 10) {
      sizePts = 16;
      sizeRationale = `${acreage.toFixed(1)} acres — viable conservation/cultural tract and WRE candidate.`;
    } else if (acreage >= 2) {
      sizePts = 11;
      sizeRationale = `${acreage.toFixed(1)} acres — suitable for targeted cultural pocket protection or cane germplasm plot.`;
    } else {
      sizePts = 7;
      sizeRationale = `${acreage.toFixed(2)} acres — very small parcel; verify access and boundary survey costs.`;
    }
  }
  if (roadAccess) {
    if (roadAccess.accessClass === 'Interior / Easement Check Needed') {
      sizePts = Math.max(0, sizePts - 4);
      sizeRationale += ` Access caution: nearest mapped public road is ${roadAccess.nearestRoadDistanceM !== null ? `${roadAccess.nearestRoadDistanceM} m` : '>1.5 km'} away — confirm legal ingress/egress easement.`;
    } else if (roadAccess.accessClass === 'Direct Frontage') {
      sizeRationale += ` Direct public road access (${roadAccess.nearestRoadDistanceM ?? 0} m).`;
    }
  }
  factors.push({
    id: 'feas-size',
    label: 'Tract Scale & Access Readiness',
    points: sizePts,
    maxPoints: 20,
    rationale: sizeRationale,
  });

  // 4. Protected Corridor Adjacency — USGS PAD-US (max 15)
  const adjCount = protectedCorridor?.adjacentUnitsCount ?? 0;
  const corrPts = adjCount >= 2 ? 15 : adjCount === 1 ? 12 : 6;
  factors.push({
    id: 'feas-corridor',
    label: 'PAD-US Protected Corridor Adjacency',
    points: corrPts,
    maxPoints: 15,
    rationale:
      adjCount > 0
        ? `Within 3 km of ${adjCount} protected land unit(s), led by ${protectedCorridor?.nearestUnitName ?? 'public land'} (${protectedCorridor?.nearestManager ?? 'Agency'}) — Joint Secretarial Order 3403 co-stewardship & corridor consolidation upside.`
        : 'No adjacent federal/state protected units mapped within 3 km (standalone stewardship tract).',
  });

  // 5. Phase I ESA / OCC Oil & Gas + EPA FRS Liability (max 15)
  let esaPts = 15;
  let esaRationale = 'No OCC oil/gas wells detected within ~1 km — clean Phase I ESA surface screen.';
  if (environmentalRisk) {
    if (environmentalRisk.riskLevel === 'High') {
      esaPts = 3;
      esaRationale = `HIGH RISK: ${environmentalRisk.orphanWells} orphan and ${environmentalRisk.inactiveWells} inactive well(s) within ~1 km — potential cleanup liability.`;
    } else if (environmentalRisk.riskLevel === 'Moderate') {
      esaPts = 8;
      esaRationale = `${environmentalRisk.activeWells} active oil/gas well(s) within ~1 km — verify split-estate mineral rights & surface easements.`;
    } else if (environmentalRisk.riskLevel === 'Low') {
      esaPts = 12;
      esaRationale = `${environmentalRisk.pluggedWells} plugged historical well(s) within ~1 km — confirm OCC plugging records.`;
    }
  }
  if (epaFacilities && (epaFacilities.brownfieldOrSuperfundCount > 0 || epaFacilities.enforcementCount > 0)) {
    esaPts = Math.max(0, esaPts - 4);
    esaRationale += ` EPA FRS flagged ${epaFacilities.brownfieldOrSuperfundCount} brownfield/Superfund and ${epaFacilities.enforcementCount} enforcement site(s) within ~1.5 km.`;
  } else if (epaFacilities && epaFacilities.facilitiesWithin1500m > 0) {
    esaRationale += ` ${epaFacilities.facilitiesWithin1500m} EPA-regulated facility record(s) nearby — confirm Phase I ESA buffer.`;
  }
  factors.push({
    id: 'feas-esa',
    label: 'OCC, EPA FRS & Phase I ESA Clearness',
    points: esaPts,
    maxPoints: 15,
    rationale: esaRationale,
  });

  const score = clamp(factors.reduce((sum, f) => sum + f.points, 0));
  return { score, tier: scoreToTier(score), factors };
}

/**
 * Evaluates habitat suitability for all 15 Choctaw culturally significant species.
 */
export function evaluateSpeciesSuitability(
  terrain: TerrainSummary,
  soil: SoilSummary,
  hydrology: HydrologySummary,
  wetlands: WetlandSummary,
  gbifNearby: GbifRecord[],
): SpeciesSuitability[] {
  const drainage = (soil.drainageClass ?? '').toLowerCase();
  const flood = (soil.floodFrequency ?? '').toLowerCase();
  const taxOrder = (soil.taxOrder ?? '').toLowerCase();
  const slope = terrain.slopeDeg;
  const elev = terrain.elevationM;

  return CHOCTAW_CULTURAL_SPECIES.map((sp) => {
    let score = 35;
    const reasons: string[] = [];

    if (drainage && sp.preferredDrainage.some((d) => drainage.includes(d.toLowerCase()))) {
      score += 20;
      reasons.push(`Drainage match (${soil.drainageClass})`);
    } else if (drainage) {
      score -= 8;
    }

    const highFlood = flood.includes('frequent') || flood.includes('occasional') || soil.isAlluvialOrFloodplain;
    const lowFlood = flood === 'none' || (!highFlood && flood !== '');
    if (sp.floodAffinity === 'high' && highFlood) {
      score += 18;
      reasons.push('Alluvial / floodplain soil');
    } else if (sp.floodAffinity === 'high' && lowFlood) {
      score -= 12;
    } else if (sp.floodAffinity === 'low' && lowFlood) {
      score += 15;
      reasons.push('Non-flooded upland site');
    } else if (sp.floodAffinity === 'moderate') {
      score += 10;
    }

    if (sp.wetlandAffinity === 'obligate') {
      if (wetlands.hasEmergentWetland || wetlands.hasRiverine) {
        score += 20;
        reasons.push('Oxbow / emergent wetland present');
      } else {
        score -= 22;
      }
    } else if (sp.wetlandAffinity === 'facultative') {
      if (wetlands.wetlandsWithin1km > 0 || (hydrology.nearestPerennialDistanceM ?? Infinity) <= 800) {
        score += 12;
        reasons.push('Near riparian / wetland margin');
      }
    } else if (sp.wetlandAffinity === 'upland' && !wetlands.hasForestedWetland && soil.hydricRating !== 'Yes') {
      score += 10;
      reasons.push('Dry-mesic upland condition');
    }

    if (slope !== null) {
      if (slope >= sp.slopeRangeDeg[0] && slope <= sp.slopeRangeDeg[1]) {
        score += 10;
        reasons.push(`Slope ${slope.toFixed(1)}° in ideal range`);
      } else if (Math.abs(slope - sp.slopeRangeDeg[1]) > 6 || slope > sp.slopeRangeDeg[1] + 5) {
        score -= 10;
      }
    }

    if (elev !== null && elev >= sp.elevationRangeM[0] && elev <= sp.elevationRangeM[1]) {
      score += 5;
    }

    if (taxOrder && sp.soilOrders.some((o) => taxOrder.includes(o.toLowerCase()))) {
      score += 5;
    }

    const gbifHits = gbifNearby.filter((r) =>
      r.scientificName.toLowerCase().includes(sp.scientificName.toLowerCase()),
    ).length;
    if (gbifHits > 0) {
      score += 10;
      reasons.push(`${gbifHits} public GBIF record(s) within ~15 km`);
    }

    const finalScore = clamp(score);
    return {
      speciesId: sp.id,
      scientificName: sp.scientificName,
      commonName: sp.commonName,
      choctawContext: sp.choctawContext,
      category: sp.category,
      detectionMethod: sp.detectionMethod,
      score: finalScore,
      tier: scoreToTier(finalScore),
      gbifNearbyCount: gbifHits,
      reasons: reasons.length > 0 ? reasons : ['Baseline regional climate range'],
    };
  }).sort((a, b) => b.score - a.score);
}

/**
 * Matches acquisition, reclamation & remediation grant programs based on live parcel screening metrics.
 */
export function matchGrantPrograms(
  acreage: number,
  boundary: BoundaryContext,
  wetlands: WetlandSummary,
  soil: SoilSummary,
  hydrology: HydrologySummary,
  rivercaneScore: number,
  culturalScore: number,
  impairedWaters?: ImpairedWatersSummary,
  environmentalRisk?: OilGasLiabilitySummary,
  epaFacilities?: EpaFacilitySummary,
  criticalHabitat?: CriticalHabitatSummary,
): MatchedGrant[] {
  const isWetlandOrRiparian =
    wetlands.wetlandsWithin1km > 0 ||
    soil.hydricRating === 'Yes' ||
    (soil.floodFrequency ?? '').toLowerCase().includes('frequent') ||
    (hydrology.nearestPerennialDistanceM ?? Infinity) <= 600;

  return ACQUISITION_GRANT_PROGRAMS.map((prog) => {
    const c = prog.matchCriteria;
    let priority: MatchedGrant['priority'] = 'Potential';
    let matchReason = 'General program eligibility — confirm with agency field office.';

    if (prog.id === 'epa-brownfields') {
      if (
        environmentalRisk?.riskLevel === 'High' ||
        (epaFacilities?.brownfieldOrSuperfundCount ?? 0) > 0 ||
        (epaFacilities?.enforcementCount ?? 0) > 0
      ) {
        priority = 'Strong Match';
        matchReason = 'Legacy well, brownfield, or EPA enforcement signal within search envelope — CERCLA §128(a) / assessment grant applicable.';
      } else {
        priority = 'Potential';
        matchReason = 'Available if Phase I ESA uncovers legacy tanks, dumps, or oilfield brine impacts.';
      }
    } else if (prog.id === 'usfws-twg' && criticalHabitat?.hasCriticalHabitatWithin5km) {
      priority = 'Strong Match';
      matchReason = `USFWS Critical Habitat nearby (${criticalHabitat.habitats.map((h) => h.commonName).slice(0, 2).join(', ')}) — prime TWG priority.`;
    } else if (prog.id === 'epa-wetlands' && impairedWaters?.hasImpairedWaterWithin5km) {
      priority = 'Strong Match';
      matchReason = 'Drains near an EPA 303(d) impaired waterway — strong EPA 319 / riparian buffer water-quality priority.';
    } else if (c.requiresInReservation && boundary.inChoctawReservation) {
      priority = 'Strong Match';
      matchReason = 'Located inside Choctaw Nation Reservation (streamlined 2024 on-reservation 25 CFR §151.10 rules).';
    } else if (c.requiresWetlandOrRiparian && isWetlandOrRiparian) {
      priority = acreage === 0 || !c.minAcres || acreage >= c.minAcres ? 'Strong Match' : 'Eligible';
      matchReason = 'Mapped NWI wetlands, riparian frontage, or floodplain/hydric soil present.';
    } else if (c.requiresRivercaneScore !== undefined && rivercaneScore >= c.requiresRivercaneScore) {
      priority = 'Strong Match';
      matchReason = `Rivercane & riparian suitability score (${rivercaneScore}/100) meets program priority.`;
    } else if (c.requiresCulturalScore !== undefined && culturalScore >= c.requiresCulturalScore) {
      priority = 'Strong Match';
      matchReason = `Predictive cultural sensitivity (${culturalScore}/100) warrants formal THPO/HPF survey funding.`;
    } else if (c.alwaysEligible) {
      priority = 'Eligible';
      matchReason = 'Core Tribal conservation/acquisition program available for qualified parcels.';
    }

    return {
      id: prog.id,
      name: prog.name,
      agency: prog.agency,
      focus: prog.focus,
      typicalMatchNote: prog.typicalMatchNote,
      url: prog.url,
      matchReason,
      priority,
    };
  }).sort((a, b) => {
    const order = { 'Strong Match': 0, Eligible: 1, Potential: 2 };
    return order[a.priority] - order[b.priority];
  });
}

export function buildDueDiligenceFlags(
  boundary: BoundaryContext,
  terrain: TerrainSummary,
  soil: SoilSummary,
  wetlands: WetlandSummary,
  culturalScore: number,
  rivercaneScore: number,
  environmentalRisk?: OilGasLiabilitySummary,
  femaFlood?: FemaFloodSummary,
  protectedCorridor?: ProtectedCorridorSummary,
  impairedWaters?: ImpairedWatersSummary,
  roadAccess?: RoadAccessSummary,
  epaFacilities?: EpaFacilitySummary,
  criticalHabitat?: CriticalHabitatSummary,
): string[] {
  const flags: string[] = [];
  if (environmentalRisk && (environmentalRisk.orphanWells > 0 || environmentalRisk.inactiveWells > 0)) {
    flags.push(
      `OCC Phase I ESA ALERT: ${environmentalRisk.orphanWells} orphan and ${environmentalRisk.inactiveWells} inactive oil/gas well(s) within ~1 km — audit plugging status before purchase.`,
    );
  } else if (environmentalRisk && environmentalRisk.activeWells > 0) {
    flags.push(`OCC RBDMS: ${environmentalRisk.activeWells} active well(s) within ~1 km — verify split-estate mineral rights and surface access agreements.`);
  }
  if (epaFacilities && (epaFacilities.brownfieldOrSuperfundCount > 0 || epaFacilities.enforcementCount > 0)) {
    flags.push(
      `EPA FRS Alert: ${epaFacilities.brownfieldOrSuperfundCount} brownfield/Superfund and ${epaFacilities.enforcementCount} enforcement site(s) within 1.5 km — evaluate EPA Tribal Brownfields assessment funds.`,
    );
  }
  if (roadAccess?.accessClass === 'Interior / Easement Check Needed') {
    flags.push(
      `Access/Easement Check: No mapped public road within 500 m (nearest ${roadAccess.nearestRoadDistanceM !== null ? `${roadAccess.nearestRoadDistanceM} m` : '>1.5 km'}) — confirm deeded ingress/egress before closing.`,
    );
  }
  if (criticalHabitat?.hasCriticalHabitatWithin5km) {
    flags.push(
      `USFWS Critical Habitat ≤5 km: ${criticalHabitat.habitats.map((h) => h.commonName).slice(0, 3).join(', ')} — factor ESA §7 consultation into NEPA and highlight for Tribal Wildlife Grants.`,
    );
  }
  if (femaFlood?.isSpecialFloodHazardArea) {
    flags.push(`FEMA NFHL Special Flood Hazard Area (${femaFlood.zone}) — structural development restricted; strong conservation easement pricing leverage.`);
  }
  if (impairedWaters?.hasImpairedWaterWithin5km) {
    flags.push(`EPA 303(d) impaired waterbody within 5 km — rivercane riparian buffer restoration strengthens EPA 319 grant competitiveness.`);
  }
  if (protectedCorridor && protectedCorridor.adjacentUnitsCount > 0) {
    flags.push(`Corridor consolidation opportunity: borders ${protectedCorridor.nearestUnitName} (${protectedCorridor.nearestManager ?? 'public/protected land'}).`);
  }
  if (!boundary.inChoctawReservation) {
    flags.push('Outside Choctaw Nation 10.5-county boundary — off-reservation 25 CFR §151.11 rules apply.');
  }
  if (culturalScore >= 65) {
    flags.push('High predictive terrace sensitivity — request confidential Choctaw Nation THPO & OAS site file check before ground disturbance.');
  }
  if (rivercaneScore >= 65) {
    flags.push('Prime rivercane restoration potential — conduct leaf-off winter walkover along streambanks before clearing.');
  }
  if (soil.hydricRating === 'Yes' || wetlands.wetlandsWithin1km > 0) {
    flags.push('Wetland/hydric soils detected — verify Clean Water Act §404 permitting implications during NEPA review.');
  }
  if (terrain.slopeDeg !== null && terrain.slopeDeg > 12) {
    flags.push('Steep terrain (>12°) — inspect access roads, erosion risk, and logging/ATV suitability.');
  }
  return flags;
}

/**
 * Spatial Action Mapping Playbook — translates multi-agency signals into a Tribal Land Reclamation strategy.
 */
export function buildAcquisitionPlaybook(
  boundary: BoundaryContext,
  rivercaneScore: number,
  culturalScore: number,
  environmentalRisk: OilGasLiabilitySummary,
  femaFlood: FemaFloodSummary,
  protectedCorridor: ProtectedCorridorSummary,
  impairedWaters: ImpairedWatersSummary,
  epaFacilities?: EpaFacilitySummary,
  criticalHabitat?: CriticalHabitatSummary,
): AcquisitionPlaybook {
  if (environmentalRisk.riskLevel === 'High' || (epaFacilities?.brownfieldOrSuperfundCount ?? 0) > 0) {
    return {
      primaryStrategy: 'Hold — Phase I ESA, OCC Plugging & EPA Brownfields Check First',
      summary: `Environmental screen flagged ${environmentalRisk.orphanWells} orphan / ${environmentalRisk.inactiveWells} inactive well(s)${epaFacilities?.brownfieldOrSuperfundCount ? ` and ${epaFacilities.brownfieldOrSuperfundCount} EPA brownfield/Superfund site(s)` : ''}. Pause acquisition pricing until remediation scope and seller liability are bounded.`,
      recommendedSteps: [
        'Pull official OCC well/plugging records and EPA FRS facility history before earnest money.',
        'Scope EPA Tribal Brownfields (CERCLA §128(a)) funding to cover ASTM E1527 Phase I/II ESA testing.',
        'Verify severed mineral estates and surface-restoration indemnities with Tribal Legal.',
      ],
      riskAlert: 'Elevated Environmental Liability Detected',
    };
  }

  if (rivercaneScore >= 68 && (femaFlood.isSpecialFloodHazardArea || impairedWaters.hasImpairedWaterWithin5km || criticalHabitat?.hasCriticalHabitatWithin5km)) {
    return {
      primaryStrategy: 'NRCS WRE Easement + Fee-to-Trust Reclamation Stack',
      summary: 'Strong riparian/rivercane habitat paired with floodplain, impaired-watershed, or critical-habitat status unlocks maximum USDA/EPA/USFWS cost-share leverage to reclaim more Chahta Yakni acres per Tribal dollar.',
      recommendedSteps: [
        'Snap the surveyed Dawes-era 40-ac aliquot or section boundary and inspect the 4-Panel Contact Sheet.',
        'Model NRCS Wetland Reserve Easement (up to 75–100% FMV offset) + EPA 319 / USFWS TWG co-funding.',
        'Run internal Choctaw Nation THPO review and file streamlined on-reservation 25 CFR §151.10 trust application.',
      ],
      riskAlert: null,
    };
  }

  if (protectedCorridor.adjacentUnitsCount > 0 && boundary.inChoctawReservation) {
    return {
      primaryStrategy: 'Corridor Consolidation & JSO 3403 Co-Stewardship',
      summary: `Adjacent to ${protectedCorridor.nearestUnitName} (${protectedCorridor.nearestManager ?? 'Agency'}). Reclaiming this tract heals allotment checkerboard gaps and unlocks Joint Secretarial Order 3403 co-stewardship leverage.`,
      recommendedSteps: [
        'Verify physical ingress/egress & neighboring federal/state boundary lines on Google Hybrid + PLSS.',
        'Open co-stewardship & Rivercane Restoration Alliance dialogue with neighboring land managers.',
        'Complete 25 CFR §151.10 title/appraisal package for Tribal Council resolution.',
      ],
      riskAlert: null,
    };
  }

  if (culturalScore >= 72) {
    return {
      primaryStrategy: 'THPO Heritage Protection Survey + Direct Fee-to-Trust',
      summary: 'Flood-free alluvial terrace/bench landform shows high predictive ancestral/historic settlement potential. Prioritize confidential Choctaw THPO review before timbering or subdivision.',
      recommendedSteps: [
        'Check 1895–1899 BLM GLO Dawes-era survey plats & cabin/cemetery notes via the pre-filled Indian Meridian link.',
        'Request internal Choctaw Nation THPO & OAS restricted database screening (strictly confidential).',
        'Pair with NPS Historic Preservation Fund (Tribal Heritage) support for formal cultural survey work.',
      ],
      riskAlert: null,
    };
  }

  return {
    primaryStrategy: 'Direct Fee-to-Trust Reclamation (Checkerboard Consolidation)',
    summary: boundary.inChoctawReservation
      ? 'Clean preliminary environmental screen inside the Choctaw Nation Reservation. Proceed with willing-seller outreach, title/mineral review, and streamlined 2024 on-reservation Fee-to-Trust steps.'
      : 'Located outside the 10.5-county Reservation boundary. Confirm strategic Tribal nexus (25 CFR §151.11) or evaluate fee-simple cultural stewardship.',
    recommendedSteps: [
      'Confirm ownership, tax status, and mineral severance via the linked county assessor portal.',
      'Download the offline GPX/KML Field Walkover Kit for rural ground-truthing.',
      'Check USFWS Tribal Wildlife Grant fit if native flora/canebrake restoration is planned.',
    ],
    riskAlert: null,
  };
}

/**
 * Deterministic Tribal Land Reclamation financial & federal grant-stack estimator.
 * Helps Land Office analysts model gross acquisition cost vs. potential external cost-share offsets.
 */
export function computeGrantStackEstimate(params: {
  acreage: number;
  pricePerAcre: number;
  askingPriceTotal?: number;
  rivercaneScore: number;
  culturalScore: number;
  inReservation: boolean;
  isSfhaOrWetland: boolean;
  hasImpairedWater: boolean;
  hasCriticalHabitat: boolean;
}): GrantStackEstimate {
  const acres = Math.max(0, params.acreage);
  const grossCost =
    params.askingPriceTotal && params.askingPriceTotal > 0
      ? Math.round(params.askingPriceTotal)
      : Math.round(acres * Math.max(0, params.pricePerAcre));
  const notes: string[] = [];

  if (grossCost <= 0) {
    return {
      grossCost: 0,
      wreEasementOffset: 0,
      eqipAnd319CostShare: 0,
      wildlifeAndHeritageGrants: 0,
      totalExternalLeverage: 0,
      netTribalCapital: 0,
      leverageMultiplier: 1,
      notes: ['Enter parcel acreage and estimated $/acre (or total asking price) to model grant-stack leverage.'],
    };
  }

  let wreEasementOffset = 0;
  if (acres >= 10 && (params.isSfhaOrWetland || params.rivercaneScore >= 72)) {
    const wreShare = params.isSfhaOrWetland ? 0.65 : 0.45;
    wreEasementOffset = Math.round(grossCost * wreShare);
    notes.push(`NRCS WRE estimate (${Math.round(wreShare * 100)}% easement offset) reflects wetland/floodplain eligibility on ≥10 ac.`);
  } else {
    notes.push('NRCS WRE offset set to $0 (requires ≥10 ac wetland/floodplain enrollment willingness).');
  }

  let eqipAnd319CostShare = 0;
  if (params.rivercaneScore >= 55 || params.hasImpairedWater) {
    eqipAnd319CostShare = Math.min(Math.round(grossCost * 0.12), 120000);
    notes.push('Includes indicative NRCS EQIP (90% Tribal rate) / EPA 319 riparian buffer restoration cost-share.');
  }

  let wildlifeAndHeritageGrants = 0;
  if (params.hasCriticalHabitat || params.rivercaneScore >= 65) {
    wildlifeAndHeritageGrants += Math.min(Math.round(grossCost * 0.1), 100000);
    notes.push('Includes competitive USFWS Tribal Wildlife Grant (TWG) allocation potential.');
  }
  if (params.culturalScore >= 65) {
    wildlifeAndHeritageGrants += Math.min(Math.round(grossCost * 0.05), 40000);
    notes.push('Includes NPS Historic Preservation Fund (Tribal Heritage) survey support.');
  }

  // Cap total offsets conservatively at 88% of gross cost (some closing/legal/due-diligence always remains)
  const rawTotal = wreEasementOffset + eqipAnd319CostShare + wildlifeAndHeritageGrants;
  const maxOffset = Math.round(grossCost * 0.88);
  const totalExternalLeverage = Math.min(rawTotal, maxOffset);
  const netTribalCapital = Math.max(0, grossCost - totalExternalLeverage);
  const leverageMultiplier = netTribalCapital > 0 ? Number((grossCost / netTribalCapital).toFixed(2)) : 8.33;

  if (!params.inReservation) {
    notes.push('Note: Off-reservation tracts face additional 25 CFR §151.11 legal/title review costs.');
  }

  return {
    grossCost,
    wreEasementOffset,
    eqipAnd319CostShare,
    wildlifeAndHeritageGrants,
    totalExternalLeverage,
    netTribalCapital,
    leverageMultiplier,
    notes,
  };
}
