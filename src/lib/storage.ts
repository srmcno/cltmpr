import { createDefaultFeeToTrustChecklist } from '@shared/choctawData.ts';
import type { CandidateParcel, ExportSovereigntyMode, GeoJsonPolygon } from '@shared/types.ts';
import { applyExportSovereignty, isSensitiveForExternalExport } from './fieldExport.ts';
import { isSupabaseConfigured, supabase } from './supabase.ts';

const LOCAL_STORAGE_KEY = 'cltmpr_candidate_parcels_v2';

/**
 * 4 curated real-coordinate Choctaw Nation Public PoC tracts.
 * Clearly flagged `isSamplePoc: true` — users can re-screen them live against
 * federal GIS APIs at any time or replace them with their own tracts.
 */
export const SAMPLE_POC_PARCELS: CandidateParcel[] = [
  {
    id: 'poc-kiamichi-canebrake',
    name: 'Kiamichi River Canebrake Candidate',
    county: 'Pushmataha',
    historicDistrict: 'Pushmataha',
    plssDescription: 'Sec. 2, T4S R16E, Indian Meridian, OK',
    acreage: 142.5,
    centroid: { lat: 34.2392, lon: -95.579 },
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [-95.584, 34.242],
          [-95.574, 34.242],
          [-95.574, 34.236],
          [-95.584, 34.236],
          [-95.584, 34.242],
        ],
      ],
    },
    status: 'Screening',
    sensitivityTier: 'public_poc',
    isSamplePoc: true,
    compositeScore: 84,
    rivercaneScore: 88,
    culturalScore: 76,
    feasibilityScore: 85,
    estimatedPricePerAcre: 3200,
    screening: null,
    checklist: createDefaultFeeToTrustChecklist(),
    localContextLabels: ['bc-p', 'bc-oc'],
    notes: 'Public PoC demonstration tract in forested Kiamichi River floodplain east of Antlers. Click "Re-Screen" to fetch live 15-API telemetry.',
    createdAt: '2026-12-01T15:00:00.000Z',
    updatedAt: '2026-12-01T15:00:00.000Z',
  },
  {
    id: 'poc-pushmataha-terrace',
    name: 'Pushmataha Creek Terrace Bench',
    county: 'Pushmataha',
    historicDistrict: 'Pushmataha',
    plssDescription: 'Sec. 14, T2N R19E, Indian Meridian, OK',
    acreage: 78.4,
    centroid: { lat: 34.619, lon: -95.284 },
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [-95.2875, 34.621],
          [-95.2805, 34.6212],
          [-95.2808, 34.6168],
          [-95.2872, 34.6166],
          [-95.2875, 34.621],
        ],
      ],
    },
    status: 'THPO Review',
    sensitivityTier: 'public_poc',
    isSamplePoc: true,
    compositeScore: 76,
    rivercaneScore: 68,
    culturalScore: 86,
    feasibilityScore: 75,
    estimatedPricePerAcre: 3800,
    screening: null,
    checklist: createDefaultFeeToTrustChecklist().map((item) =>
      item.id === 'survey-legal' ? { ...item, completed: true } : item,
    ),
    localContextLabels: ['tk-cs'],
    notes: 'Elevated terrace in the Tuskahoma / Upper Kiamichi valley. High predictive landform score — inspect 3DEP Multidirectional Hillshade.',
    createdAt: '2026-12-03T18:20:00.000Z',
    updatedAt: '2026-12-04T11:10:00.000Z',
  },
  {
    id: 'poc-fourche-maline',
    name: 'Fourche Maline Bottomland Tract',
    county: 'Latimer',
    historicDistrict: 'Moshulatubbee',
    plssDescription: 'Sec. 21, T6N R21E, Indian Meridian, OK',
    acreage: 215.0,
    centroid: { lat: 34.918, lon: -95.068 },
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [-95.0735, 34.9212],
          [-95.0625, 34.921],
          [-95.0628, 34.9145],
          [-95.0732, 34.9148],
          [-95.0735, 34.9212],
        ],
      ],
    },
    status: 'Grant Matching',
    sensitivityTier: 'public_poc',
    isSamplePoc: true,
    compositeScore: 79,
    rivercaneScore: 74,
    culturalScore: 82,
    feasibilityScore: 82,
    estimatedPricePerAcre: 2950,
    screening: null,
    checklist: createDefaultFeeToTrustChecklist().map((item) =>
      item.id === 'title-search' || item.id === 'survey-legal' ? { ...item, completed: true } : item,
    ),
    localContextLabels: ['bc-p'],
    notes: 'Broad bottomland corridor along Fourche Maline — strong candidate for NRCS WRE easement leverage paired with Tribal reclamation.',
    createdAt: '2026-12-06T09:15:00.000Z',
    updatedAt: '2026-12-08T14:40:00.000Z',
  },
  {
    id: 'poc-red-river-bench',
    name: 'Red River Alluvial Bench',
    county: 'Choctaw',
    historicDistrict: 'Apuckshunnubbee',
    plssDescription: 'Sec. 28, T7S R17E, Indian Meridian, OK',
    acreage: 96.2,
    centroid: { lat: 33.904, lon: -95.512 },
    boundary: {
      type: 'Polygon',
      coordinates: [
        [
          [-95.516, 33.9065],
          [-95.508, 33.9068],
          [-95.5082, 33.9012],
          [-95.5158, 33.9015],
          [-95.516, 33.9065],
        ],
      ],
    },
    status: 'Identified',
    sensitivityTier: 'public_poc',
    isSamplePoc: true,
    compositeScore: 74,
    rivercaneScore: 77,
    culturalScore: 71,
    feasibilityScore: 74,
    estimatedPricePerAcre: 3400,
    screening: null,
    checklist: createDefaultFeeToTrustChecklist(),
    localContextLabels: ['bc-oc'],
    notes: 'Fertile sandy-loam Red River terrace south of Hugo. Strong native pecan, bois d’arc, pawpaw, and rivercane restoration profile.',
    createdAt: '2026-12-10T12:00:00.000Z',
    updatedAt: '2026-12-10T12:00:00.000Z',
  },
];

function readLocal(): CandidateParcel[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if(raw===null)return [];
    const parsed = JSON.parse(raw);
    if(!Array.isArray(parsed)) throw Error();
    return parsed;
  } catch {
    throw Error('Unable to read local tracts. Existing browser data has been left intact.');
  }
}

function writeLocal(items: CandidateParcel[]): void {
  localStorage.setItem(LOCAL_STORAGE_KEY,JSON.stringify(items));
}

function mapSupabaseRow(row: Record<string, unknown>): CandidateParcel {
  const centroidRaw = row.centroid as { coordinates?: [number, number] } | null;
  const boundaryRaw = row.boundary as GeoJsonPolygon | null;
  return {
    id: String(row.id),
    name: String(row.name ?? 'Unnamed Tract'),
    county: String(row.county ?? 'Unknown'),
    historicDistrict: (row.screening_payload as CandidateParcel['screening'])?.historicDistrict?.district,
    plssDescription: String(row.plss_description ?? ''),
    acreage: Number(row.acreage ?? 0),
    centroid: {
      lon: centroidRaw?.coordinates?.[0] ?? -95.35,
      lat: centroidRaw?.coordinates?.[1] ?? 34.48,
    },
    boundary: boundaryRaw ?? null,
    status: (row.status as CandidateParcel['status']) ?? 'Identified',
    sensitivityTier: (row.sensitivity_tier as CandidateParcel['sensitivityTier']) ?? 'public_poc',
    isSamplePoc: Boolean(row.is_sample_poc),
    compositeScore: Number(row.composite_score ?? 0),
    rivercaneScore: Number(row.rivercane_score ?? 0),
    culturalScore: Number(row.cultural_score ?? 0),
    feasibilityScore: Number(row.feasibility_score ?? 0),
    screening: (row.screening_payload as CandidateParcel['screening']) ?? null,
    checklist: Array.isArray(row.checklist) ? row.checklist : createDefaultFeeToTrustChecklist(),
    localContextLabels: Array.isArray(row.local_context_labels) ? row.local_context_labels : [],
    choctawPlaceContext: String(row.choctaw_place_context ?? ''),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

export async function loadParcels(): Promise<{ parcels: CandidateParcel[]; mode: 'supabase' | 'local' }> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('candidate_parcels')
        .select('*')
        .order('composite_score', { ascending: false });
      if (!error && Array.isArray(data)) {
        return {
          parcels: data.map((r) => mapSupabaseRow(r as Record<string, unknown>)),
          mode: 'supabase',
        };
      }
    } catch {
      // Fallback gracefully to local storage
    }
  }
  return { parcels: readLocal(), mode: 'local' };
}

export async function saveParcel(parcel: CandidateParcel): Promise<CandidateParcel> {
  if (isSupabaseConfigured && supabase) {
    try {
      const { data: userRes } = await supabase.auth.getUser();
      const userId = userRes.user?.id ?? null;
      if (userId) {
        const wktPoint = `SRID=4326;POINT(${parcel.centroid.lon} ${parcel.centroid.lat})`;
        const row = {
          owner_id: userId,
          name: parcel.name,
          county: parcel.county,
          plss_description: parcel.plssDescription,
          acreage: parcel.acreage,
          centroid: wktPoint,
          boundary: parcel.boundary,
          status: parcel.status,
          sensitivity_tier: parcel.sensitivityTier,
          is_sample_poc: parcel.isSamplePoc,
          composite_score: parcel.compositeScore,
          rivercane_score: parcel.rivercaneScore,
          cultural_score: parcel.culturalScore,
          feasibility_score: parcel.feasibilityScore,
          screening_payload: parcel.screening,
          checklist: parcel.checklist,
          local_context_labels: parcel.localContextLabels ?? [],
          choctaw_place_context: parcel.choctawPlaceContext ?? '',
          esa_risk_level: parcel.screening?.environmentalRisk?.riskLevel ?? 'Clear',
          notes: parcel.notes,
        };
        const isNumericId = /^\d+$/.test(parcel.id);
        const res = isNumericId
          ? await supabase.from('candidate_parcels').update(row).eq('id', Number(parcel.id)).select().single()
          : await supabase.from('candidate_parcels').insert(row).select().single();
        if (!res.error && res.data) {
          return mapSupabaseRow(res.data as Record<string, unknown>);
        }
      }
    } catch {
      // Fall through to local persistence
    }
  }

  const list = readLocal();
  const idx = list.findIndex((p) => p.id === parcel.id);
  const updated = { ...parcel, updatedAt: new Date().toISOString() };
  if (idx >= 0) {
    list[idx] = updated;
  } else {
    list.unshift(updated);
  }
  writeLocal(list);
  return updated;
}

export async function deleteParcel(id: string): Promise<void> {
  if (isSupabaseConfigured && supabase && /^\d+$/.test(id)) {
    try {
      await supabase.from('candidate_parcels').delete().eq('id', Number(id));
    } catch {
      // Fall through
    }
  }
  const list = readLocal().filter((p) => p.id !== id);
  writeLocal(list);
}

export function resetSampleParcels(): CandidateParcel[] {
  const saved=readLocal();
  const next=[...saved,...SAMPLE_POC_PARCELS.filter(s=>!saved.some(p=>p.id===s.id))];
  writeLocal(next);
  return next;
}

export function exportParcelsToGeoJson(
  parcels: CandidateParcel[],
  mode: ExportSovereigntyMode = 'internal_exact',
): string {
  const safe = applyExportSovereignty(parcels, mode);
  const fc = {
    type: 'FeatureCollection',
    name: `CLTMPR Choctaw Nation Reclamation Parcels (${mode})`,
    features: safe.map((p) => ({
      type: 'Feature',
      geometry: p.boundary ?? { type: 'Point', coordinates: [p.centroid.lon, p.centroid.lat] },
      properties: {
        id: mode==='external_redacted'&&isSensitiveForExternalExport(p)?'withheld':p.id,
        name: p.name,
        county: p.county,
        historicDistrict: p.historicDistrict ?? '',
        plssDescription: p.plssDescription,
        acreage: p.acreage,
        status: p.status,
        sensitivityTier: p.sensitivityTier,
        compositeScore: p.compositeScore,
        rivercaneScore: p.rivercaneScore,
        culturalScore: p.culturalScore,
        feasibilityScore: p.feasibilityScore,
        isSamplePoc: p.isSamplePoc,
        localContextLabels: p.localContextLabels ?? [],
        notes: p.notes,
        updatedAt: p.updatedAt,
      },
    })),
  };
  return JSON.stringify(fc, null, 2);
}

export function exportParcelsToCsv(
  parcels: CandidateParcel[],
  mode: ExportSovereigntyMode = 'internal_exact',
): string {
  const safe = applyExportSovereignty(parcels, mode);
  const headers = [
    'ID',
    'Name',
    'County',
    'Historic District',
    'PLSS Legal Description',
    'Acreage',
    'Status',
    'Sensitivity Tier',
    'Composite Score',
    'Rivercane Score',
    'Cultural Score',
    'Feasibility Score',
    'Lat',
    'Lon',
    'Checklist Completed',
    'Notes',
  ];
  const esc = (v:unknown) => {
    const text=String(v??'').replace(/"/g,'""');
    return '"'+(typeof v==='string' && /^\s*[=+@-]/.test(text) && !/^-\d+(\.\d+)?$/.test(text)?"'":"")+text+'"';
  };
  const rows = safe.map((p) => {
    const done = p.checklist.filter((c) => c.completed).length;
    return [
      mode==='external_redacted'&&isSensitiveForExternalExport(p)?'withheld':p.id,
      p.name,
      p.county,
      p.historicDistrict ?? '',
      p.plssDescription,
      p.acreage,
      p.status,
      p.sensitivityTier,
      p.compositeScore,
      p.rivercaneScore,
      p.culturalScore,
      p.feasibilityScore,
      p.centroid.lat.toFixed(mode === 'external_redacted' && isSensitiveForExternalExport(p) ? 2 : 5),
      p.centroid.lon.toFixed(mode === 'external_redacted' && isSensitiveForExternalExport(p) ? 2 : 5),
      `${done}/${p.checklist.length}`,
      p.notes,
    ]
      .map(esc)
      .join(',');
  });
  return [headers.map(esc).join(','), ...rows].join('\n');
}
