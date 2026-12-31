import { ACQUISITION_GRANT_PROGRAMS, CHOCTAW_CULTURAL_SPECIES, DEFAULT_SCORE_WEIGHTS } from './choctawData.ts';
import type {
  BoundaryContext,
  GbifRecord,
  HydrologySummary,
  MatchedGrant,
  PlssLocation,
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
  factors.push({
    id: 'wetland-connectivity',
    label: 'NWI Wetland & Bottomland Hardwood',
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
 * Evaluates practical acquisition & grant-funding feasibility.
 */
export function scoreAcquisitionFeasibility(
  acreage: number,
  boundary: BoundaryContext,
  wetlands: WetlandSummary,
  soil: SoilSummary,
  hydrology: HydrologySummary,
): ScoreBreakdown {
  const factors: ScoreFactor[] = [];

  // 1. Reservation Boundary Status (max 30)
  const resPts = boundary.inChoctawReservation ? 30 : 12;
  factors.push({
    id: 'feas-reservation',
    label: 'Reservation Boundary Priority',
    points: resPts,
    maxPoints: 30,
    rationale: boundary.inChoctawReservation
      ? `Inside ${boundary.tribalAreaName ?? 'Choctaw Nation Reservation'} — streamlined on-reservation Fee-to-Trust criteria (25 CFR §151.10).`
      : 'Outside Choctaw Nation Reservation boundary — off-reservation Fee-to-Trust requires heightened nexus review (25 CFR §151.11).',
  });

  // 2. Grant-Match Leverage via Floodplain/Wetland (max 25)
  const isRiparian =
    wetlands.wetlandsWithin1km > 0 ||
    soil.hydricRating === 'Yes' ||
    (soil.floodFrequency ?? '').toLowerCase().includes('frequent') ||
    (hydrology.nearestPerennialDistanceM ?? Infinity) <= 500;
  const grantPts = isRiparian ? 25 : 13;
  factors.push({
    id: 'feas-grants',
    label: 'Conservation Easement & Grant Leverage',
    points: grantPts,
    maxPoints: 25,
    rationale: isRiparian
      ? 'Strong eligibility for NRCS WRE, EQIP riparian buffers, EPA 319, and USACE Rivercane Alliance funding.'
      : 'Eligible for USFWS Tribal Wildlife Grants & BIA acquisition pathways; lower wetland easement payout.',
  });

  // 3. Tract Size Utility (max 25)
  let sizePts = 18;
  let sizeRationale = 'Point screening mode (draw a tract boundary for exact acreage optimization).';
  if (acreage > 0) {
    if (acreage >= 40 && acreage <= 1200) {
      sizePts = 25;
      sizeRationale = `${acreage.toFixed(1)} acres — ideal scale for landscape restoration, riparian buffers, and stewardship access.`;
    } else if (acreage >= 10) {
      sizePts = 20;
      sizeRationale = `${acreage.toFixed(1)} acres — viable conservation/cultural tract and WRE candidate.`;
    } else if (acreage >= 2) {
      sizePts = 14;
      sizeRationale = `${acreage.toFixed(1)} acres — suitable for targeted cultural pocket protection or cane germplasm plot.`;
    } else {
      sizePts = 9;
      sizeRationale = `${acreage.toFixed(2)} acres — very small parcel; verify access and boundary survey costs.`;
    }
  }
  factors.push({
    id: 'feas-size',
    label: 'Tract Scale & Stewardship Efficiency',
    points: sizePts,
    maxPoints: 25,
    rationale: sizeRationale,
  });

  // 4. Flood/Development Conflict Risk (max 20)
  const flood = (soil.floodFrequency ?? '').toLowerCase();
  let riskPts = 14;
  let riskRationale = 'Standard Phase I ESA & NEPA checklist applies.';
  if (flood.includes('frequent')) {
    riskPts = 18;
    riskRationale = 'Frequent flooding lowers competing residential development pressure (often lower $/ac and better conservation pricing).';
  } else if (wetlands.hasForestedWetland) {
    riskPts = 16;
    riskRationale = 'Forested wetlands reduce commercial development competition and favor conservation acquisition.';
  }
  factors.push({
    id: 'feas-competition',
    label: 'Conservation Pricing / Floodplain Advantage',
    points: riskPts,
    maxPoints: 20,
    rationale: riskRationale,
  });

  const score = clamp(factors.reduce((sum, f) => sum + f.points, 0));
  return { score, tier: scoreToTier(score), factors };
}

/**
 * Evaluates habitat suitability for all 10 Choctaw culturally significant species.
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

    // Drainage match (+20)
    if (drainage && sp.preferredDrainage.some((d) => drainage.includes(d.toLowerCase()))) {
      score += 20;
      reasons.push(`Drainage match (${soil.drainageClass})`);
    } else if (drainage) {
      score -= 8;
    }

    // Flood affinity (+15)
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

    // Wetland affinity (+15)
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

    // Slope match (+10)
    if (slope !== null) {
      if (slope >= sp.slopeRangeDeg[0] && slope <= sp.slopeRangeDeg[1]) {
        score += 10;
        reasons.push(`Slope ${slope.toFixed(1)}° in ideal range`);
      } else if (Math.abs(slope - sp.slopeRangeDeg[1]) > 6 || slope > sp.slopeRangeDeg[1] + 5) {
        score -= 10;
      }
    }

    // Elevation match (+5)
    if (elev !== null && elev >= sp.elevationRangeM[0] && elev <= sp.elevationRangeM[1]) {
      score += 5;
    }

    // Soil order match (+5)
    if (taxOrder && sp.soilOrders.some((o) => taxOrder.includes(o.toLowerCase()))) {
      score += 5;
    }

    // GBIF occurrence boost (+10)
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
 * Matches acquisition & restoration grant programs based on live parcel screening metrics.
 */
export function matchGrantPrograms(
  acreage: number,
  boundary: BoundaryContext,
  wetlands: WetlandSummary,
  soil: SoilSummary,
  hydrology: HydrologySummary,
  rivercaneScore: number,
  culturalScore: number,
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

    if (c.requiresInReservation && boundary.inChoctawReservation) {
      priority = 'Strong Match';
      matchReason = 'Located inside Choctaw Nation Reservation (on-reservation priority criteria).';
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
): string[] {
  const flags: string[] = [];
  if (!boundary.inChoctawReservation) {
    flags.push('Outside Choctaw Nation 10.5-county boundary — off-reservation 25 CFR §151.11 rules apply.');
  }
  if (culturalScore >= 65) {
    flags.push('High predictive terrace sensitivity — request confidential Choctaw Nation THPO & OAS site file check before ground disturbance.');
  }
  if (rivercaneScore >= 65) {
    flags.push('Prime rivercane restoration potential — conduct leaf-off field verification along streambanks before clearing.');
  }
  if ((soil.floodFrequency ?? '').toLowerCase().includes('frequent')) {
    flags.push('SSURGO flags Frequent Flooding — evaluate FEMA FIRM floodway restrictions and NRCS WRE easement upside.');
  }
  if (soil.hydricRating === 'Yes' || wetlands.wetlandsWithin1km > 0) {
    flags.push('Wetland/hydric soils detected — verify Clean Water Act §404 permitting implications during NEPA review.');
  }
  if (terrain.slopeDeg !== null && terrain.slopeDeg > 12) {
    flags.push('Steep terrain (>12°) — inspect access roads, erosion risk, and logging/ATV suitability.');
  }
  flags.push('Check Oklahoma Corporation Commission (OCC) RBDMS records for historic oil/gas wells during Phase I ESA.');
  return flags;
}
