export interface Coordinates {
  lat: number;
  lon: number;
}

export interface GeoJsonPolygon {
  type: 'Polygon';
  /** Outer ring and optional holes, coordinates in [lon, lat] WGS84 order */
  coordinates: number[][][];
}

export interface GeoJsonMultiPolygon {
  type: 'MultiPolygon';
  coordinates: number[][][][];
}

export interface GeoJsonFeature<G = GeoJsonPolygon | GeoJsonMultiPolygon, P = Record<string, unknown>> {
  type: 'Feature';
  geometry: G;
  properties: P;
}

export interface GeoJsonFeatureCollection<G = GeoJsonPolygon | GeoJsonMultiPolygon, P = Record<string, unknown>> {
  type: 'FeatureCollection';
  features: GeoJsonFeature<G, P>[];
}

export interface BoundingBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

export interface CountyMetadata {
  name: string;
  fips: string;
  seat: string;
  note: string;
  center: Coordinates;
  bbox: BoundingBox;
  assessorUrl: string;
  assessorLabel: string;
}

export interface LandmarkPreset {
  id: string;
  name: string;
  county: string;
  region: string;
  center: Coordinates;
  zoom: number;
  recommendedPreset: 'rivercane' | 'lidar' | 'terrain';
  summary: string;
}

export type SeasonalWindow = 'Winter (Leaf-Off)' | 'Spring' | 'Summer' | 'Autumn (Mast)';

export interface CulturalPlantSpecies {
  id: string;
  scientificName: string;
  commonName: string;
  choctawName?: string;
  gbifTaxonKey: number;
  seasonalWindow: SeasonalWindow;
  choctawContext: string;
  category: 'Cultural Keystone & Craft' | 'Food & Forage' | 'Medicinal & Traditional' | 'Riparian & Timber';
  roleSummary: string;
  detectionMethod: 'Direct (LiDAR + Leaf-Off NIR)' | 'Habitat Suitability Model';
  remoteSensingNotes: string;
  preferredDrainage: string[];
  floodAffinity: 'high' | 'moderate' | 'low';
  wetlandAffinity: 'obligate' | 'facultative' | 'upland';
  slopeRangeDeg: [number, number];
  elevationRangeM: [number, number];
  soilOrders: string[];
  markerColor: string;
}

export interface TerrainSummary {
  elevationM: number | null;
  elevationFt: number | null;
  slopeDeg: number | null;
  aspectDeg: number | null;
  aspectCardinal: string | null;
  landformClass: string;
  source: string;
}

export interface SoilSummary {
  mukey: string | null;
  musym: string | null;
  muname: string | null;
  componentName: string | null;
  componentPct: number | null;
  drainageClass: string | null;
  hydricRating: string | null;
  taxOrder: string | null;
  floodFrequency: string | null;
  waterTableDepthCm: number | null;
  farmland?:string|null;
  hydrologicGroup?:string|null;
  componentSlopePct?:string|null;
  capability?:string|null;
  soilLossTolerance?:string|null;
  isAlluvialOrFloodplain:boolean;
}

export interface NearbyStream {
  name: string | null;
  fcode: number | null;
  ftype: number | null;
  classification: 'perennial' | 'intermittent' | 'artificial' | 'other';
  distanceM: number;
  permanentId: string | null;
}

export interface HydrologySummary {
  nearestStreamDistanceM: number | null;
  nearestPerennialDistanceM: number | null;
  nearestNamedStream: string | null;
  streamsWithin2km: number;
  perennialWithin2km: number;
  streams: NearbyStream[];
}

export interface NearbyWetland {
  attribute: string;
  wetlandType: string;
  acres: number;
  isForestedOrShrub: boolean;
  isRiverine: boolean;
}

export interface WetlandSummary {
  wetlandsWithin1km: number;
  totalAcresWithin1km: number;
  hasForestedWetland: boolean;
  hasShrubWetland: boolean;
  hasEmergentWetland: boolean;
  hasRiverine: boolean;
  dominantType: string | null;
  wetlands: NearbyWetland[];
}

export interface PlssLocation {
  plssId: string | null;
  stateAbbr: string | null;
  principalMeridianCode: string | null;
  principalMeridianName: string | null;
  townshipNo: string | null;
  townshipDir: string | null;
  rangeNo: string | null;
  rangeDir: string | null;
  townshipLabel: string | null;
  section: string | null;
  legalDescription: string | null;
}

export interface BoundaryContext {
  inChoctawReservation: boolean;
  tribalAreaName: string | null;
  tribalGeoid: string | null;
  countyName: string | null;
  countyFips: string | null;
}

export interface GbifRecord {
  key: number;
  scientificName: string;
  commonName: string | null;
  lat: number;
  lon: number;
  eventDate: string | null;
  basisOfRecord: string | null;
  locality: string | null;
  datasetName: string | null;
  county: string | null;
  coordinateUncertaintyM: number | null;
}

export interface DataSourceStatus {
  id: string;
  label: string;
  agency: string;
  status: 'ok' | 'fallback' | 'empty' | 'error';
  message: string;
  latencyMs: number;
}

export interface ScoreFactor {
  id: string;
  label: string;
  points: number;
  maxPoints: number;
  rationale: string;
}

export interface ScoreBreakdown {
  score: number;
  tier: 'Very High' | 'High' | 'Moderate' | 'Low';
  factors: ScoreFactor[];
}

export interface SpeciesSuitability {
  speciesId: string;
  scientificName: string;
  commonName: string;
  choctawContext: string;
  category: CulturalPlantSpecies['category'];
  detectionMethod: CulturalPlantSpecies['detectionMethod'];
  score: number;
  tier: 'Very High' | 'High' | 'Moderate' | 'Low';
  gbifNearbyCount: number;
  reasons: string[];
}

export interface ScoreWeights {
  rivercane: number;
  cultural: number;
  feasibility: number;
}

export interface GrantProgram {
  id: string;
  name: string;
  agency: string;
  focus: string;
  typicalMatchNote: string;
  url: string;
  matchCriteria: {
    requiresWetlandOrRiparian?: boolean;
    requiresRivercaneScore?: number;
    requiresCulturalScore?: number;
    requiresInReservation?: boolean;
    minAcres?: number;
    alwaysEligible?: boolean;
  };
}

export interface MatchedGrant {
  id: string;
  name: string;
  agency: string;
  focus: string;
  typicalMatchNote: string;
  url: string;
  matchReason: string;
  priority: 'Strong Match' | 'Eligible' | 'Potential';
}

export interface ResearchLinks {
  blmGloPlats: string;
  usgsTopoView: string;
  okMaps: string;
  usdaWebSoilSurvey: string;
  countyAssessor: string | null;
  countyAssessorLabel: string | null;
}

export interface WellRecord {
  api: string | null;
  wellName: string | null;
  operator: string | null;
  status: string;
  wellType: string | null;
}

export interface OilGasLiabilitySummary {
  wellsWithin1km: number;
  activeWells: number;
  inactiveWells: number;
  orphanWells: number;
  pluggedWells: number;
  riskLevel: 'Unknown' | 'Clear' | 'Low' | 'Moderate' | 'High';
  nearestWells: WellRecord[];
}

export interface FemaFloodSummary {
  zone: string;
  subtype: string | null;
  isSpecialFloodHazardArea: boolean;
  summary: string;
}

export interface ProtectedUnit {
  name: string;
  manager: string | null;
  managerType: string | null;
  designation: string | null;
  acres: number;
}

export interface ProtectedCorridorSummary {
  adjacentUnitsCount: number;
  nearestUnitName: string | null;
  nearestManager: string | null;
  totalProtectedAcres: number;
  units: ProtectedUnit[];
}

export interface ImpairedWaterUnit {
  sourceId?:string;
  name: string;
  status: string;
  isImpaired: boolean;
}

export interface ImpairedWatersSummary {
  hasImpairedWaterWithin5km: boolean;
  impairedUnits: ImpairedWaterUnit[];
  estimatedNitrogenBenefitNote: string;
}

export interface AcquisitionPlaybook {
  primaryStrategy: string;
  summary: string;
  recommendedSteps: string[];
  riskAlert: string | null;
}

export type LocalContextLabelId = 'tk-cs' | 'tk-a' | 'tk-s' | 'bc-p' | 'bc-oc';

export interface LocalContextLabelMeta {
  id: LocalContextLabelId;
  code: string;
  name: string;
  description: string;
}

export interface HistoricDistrictContext {
  district: 'Apuckshunnubbee' | 'Pushmataha' | 'Moshulatubbee' | 'Outside Choctaw Districts';
  capitalNote: string;
  allotmentEraNote: string;
}

export interface LandCoverSummary {
  nlcdCode: number | null;
  nlcdClass: string;
  treeCanopyPct: number | null;
  isForestedOrWetland: boolean;
  restorationPosture:
    | 'Check land cover'
    | 'Open water'
    | 'Protect Intact Canopy'
    | 'Interplant / Understory Release'
    | 'Open-Land Reforestation & Cane Planting'
    | 'Developed / Non-Habitat';
}

export interface RoadAccessSummary {
  nearestRoadDistanceM: number | null;
  nearestRoadName: string | null;
  roadsWithin1500m: number;
  accessClass: 'Direct Frontage' | 'Near Road' | 'Interior / Easement Check Needed';
}

export interface EpaFacilityRecord {
  name: string;
  program: string;
  interestType: string;
}

export interface EpaFacilitySummary {
  facilitiesWithin1500m: number;
  brownfieldOrSuperfundCount: number;
  enforcementCount: number;
  facilities: EpaFacilityRecord[];
}

export interface CriticalHabitatRecord {
  commonName: string;
  scientificName: string;
  listingStatus: string;
}

export interface CriticalHabitatSummary {
  hasCriticalHabitatWithin5km: boolean;
  habitats: CriticalHabitatRecord[];
}

export interface SnappedPlssParcel {
  level: 'aliquot' | 'section';
  legalLabel: string;
  sectionLabel: string;
  aliquotLabel: string | null;
  gisAcres: number;
  polygon: GeoJsonPolygon;
}

export interface ElevationTransectSample {
  index: number;
  lat: number;
  lon: number;
  distanceM: number;
  distanceFt: number;
  elevationM: number;
  elevationFt: number;
  slopeDeg: number;
  zone:
    | 'Channel / Riparian Edge'
    | 'Active Floodplain (Cane Zone)'
    | 'Flood-Free Terrace Bench'
    | 'Upland Slope';
}

export interface ElevationTransectResult {
  samples: ElevationTransectSample[];
  totalDistanceM: number;
  totalDistanceFt: number;
  minElevationFt: number;
  maxElevationFt: number;
  reliefFt: number;
  rivercaneBufferAcres50ft: number;
  terraceBenchDetected: boolean;
  summary: string;
}

export interface GrantStackEstimate {
  grossCost: number;
  wreEasementOffset: number;
  eqipAnd319CostShare: number;
  wildlifeAndHeritageGrants: number;
  totalExternalLeverage: number;
  netTribalCapital: number;
  leverageMultiplier: number;
  notes: string[];
}

export type ExportSovereigntyMode = 'internal_exact' | 'external_redacted';

export interface ScreeningResult {
  coordinates: Coordinates;
  timestamp: string;
  terrain: TerrainSummary;
  soil: SoilSummary;
  hydrology: HydrologySummary;
  wetlands: WetlandSummary;
  plss: PlssLocation;
  boundary: BoundaryContext;
  historicDistrict?: HistoricDistrictContext;
  gbifNearby: GbifRecord[];
  environmentalRisk: OilGasLiabilitySummary;
  femaFlood: FemaFloodSummary;
  protectedCorridor: ProtectedCorridorSummary;
  impairedWaters: ImpairedWatersSummary;
  landCover?: LandCoverSummary;
  roadAccess?: RoadAccessSummary;
  epaFacilities?: EpaFacilitySummary;
  criticalHabitat?: CriticalHabitatSummary;
  watershed?: {name: string; huc12: string; downstream: string | null};
  dataSources: DataSourceStatus[];
  rivercaneBreakdown: ScoreBreakdown;
  culturalBreakdown: ScoreBreakdown;
  feasibilityBreakdown: ScoreBreakdown;
  speciesSuitability: SpeciesSuitability[];
  compositeScore: number;
  weights: ScoreWeights;
  matchedGrants: MatchedGrant[];
  dueDiligenceFlags: string[];
  playbook: AcquisitionPlaybook;
  researchLinks: ResearchLinks;
  disclaimers: string[];
}

export interface SamplePointSummary {
  label: string;
  coordinates: Coordinates;
  elevationM: number | null;
  slopeDeg: number | null;
  muname: string | null;
  drainageClass: string | null;
  floodFrequency: string | null;
  rivercaneScore: number;
  culturalScore: number;
}

export interface ParcelScreeningResult extends ScreeningResult {
  polygon: GeoJsonPolygon;
  acreage: number;
  sampleCount: number;
  samples: SamplePointSummary[];
  variabilityNote: string;
}

export type AcquisitionStatus =
  | 'Identified'
  | 'Screening'
  | 'THPO Review'
  | 'Grant Matching'
  | 'Due Diligence'
  | 'Negotiation'
  | 'Acquired'
  | 'Deferred';

export type SensitivityTier = 'public_poc' | 'internal_acquisition' | 'thpo_restricted';

export interface FeeToTrustChecklistItem {
  id: string;
  label: string;
  category: 'Title & Legal' | 'Cultural & Environmental' | 'Funding' | 'BIA Filing';
  cfrRef: string;
  completed: boolean;
  notes: string;
}

export interface CandidateParcel {
  id: string;
  name: string;
  county: string;
  historicDistrict?: string;
  plssDescription: string;
  acreage: number;
  centroid: Coordinates;
  boundary: GeoJsonPolygon | null;
  status: AcquisitionStatus;
  sensitivityTier: SensitivityTier;
  isSamplePoc: boolean;
  compositeScore: number;
  rivercaneScore: number;
  culturalScore: number;
  feasibilityScore: number;
  nextAction?: string;
  followUpDate?: string;
  fieldChecks?: string[];
  estimatedPricePerAcre?: number;
  askingPriceTotal?: number;
  screening: ScreeningResult | ParcelScreeningResult | null;
  checklist: FeeToTrustChecklistItem[];
  localContextLabels?: LocalContextLabelId[];
  choctawPlaceContext?: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}
