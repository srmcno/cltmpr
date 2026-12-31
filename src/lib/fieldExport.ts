import type { CandidateParcel, ExportSovereigntyMode } from '@shared/types.ts';

function escXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function isSensitiveForExternalExport(p: CandidateParcel): boolean {
  return (
    p.sensitivityTier === 'thpo_restricted' ||
    p.sensitivityTier === 'internal_acquisition' ||
    (p.localContextLabels ?? []).includes('tk-cs') ||
    p.culturalScore >= 75
  );
}

/**
 * Applies Choctaw Nation Indigenous Data Sovereignty (ARPA / NHPA §304 / CARE) rules
 * when exporting data for external grant partners or public briefings.
 */
export function applyExportSovereignty(
  parcels: CandidateParcel[],
  mode: ExportSovereigntyMode = 'internal_exact',
): CandidateParcel[] {
  if (mode === 'internal_exact') return parcels;
  return parcels
    .filter((p) => p.sensitivityTier !== 'thpo_restricted')
    .map((p) => {
      if (!isSensitiveForExternalExport(p)) return {...p,notes:'',choctawPlaceContext:'',screening:null,checklist:[]};
      return {
        ...p,
        name: 'Generalized tract',
        plssDescription: '',
        screening:null,
        checklist:[],
        centroid: {
          lat: Number(p.centroid.lat.toFixed(2)),
          lon: Number(p.centroid.lon.toFixed(2)),
        },
        boundary: null,
        choctawPlaceContext: '',
        notes: `[Coordinates generalized per Choctaw Nation Data Sovereignty / ARPA / NHPA §304]`,
      };
    });
}

/**
 * Generates an offline-ready GPX 1.1 file containing waypoint(s) and optional
 * parcel perimeter track(s) for Garmin, Gaia GPS, OsmAnd, and rural field crews.
 */
export function exportParcelsToGpx(
  parcels: CandidateParcel[],
  mode: ExportSovereigntyMode = 'internal_exact',
): string {
  const safe = applyExportSovereignty(parcels, mode);
  const waypoints = safe
    .map((p) => {
      const desc = `${p.county} County | ${p.plssDescription || 'No PLSS'} | Score ${p.compositeScore}/100 (RC ${p.rivercaneScore}, CS ${p.culturalScore}) | ${p.acreage.toFixed(1)} ac | ${p.notes}`;
      return `  <wpt lat="${p.centroid.lat.toFixed(mode === 'external_redacted' && isSensitiveForExternalExport(p) ? 2 : 6)}" lon="${p.centroid.lon.toFixed(mode === 'external_redacted' && isSensitiveForExternalExport(p) ? 2 : 6)}">
    <name>${escXml(p.name)}</name>
    <desc>${escXml(desc)}</desc>
    <type>${escXml(p.status)}</type>
  </wpt>`;
    })
    .join('\n');

  const tracks = safe
    .filter((p) => p.boundary && p.boundary.coordinates[0]?.length >= 3)
    .map((p) => {
      const pts = p.boundary!.coordinates[0]
        .map(([lon, lat]) => `      <trkpt lat="${lat.toFixed(6)}" lon="${lon.toFixed(6)}"></trkpt>`)
        .join('\n');
      return `  <trk>
    <name>${escXml(p.name)} Perimeter</name>
    <trkseg>
${pts}
    </trkseg>
  </trk>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="CLTMPR Choctaw Nation Land Reclamation (${mode})" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>CLTMPR Field Walkover Kit</name>
    <time>${new Date().toISOString()}</time>
  </metadata>
${waypoints}
${tracks}
</gpx>`;
}

/**
 * Generates a KML 2.2 file compatible with Google Earth, QField, OnX, and Avenza Maps.
 */
export function exportParcelsToKml(
  parcels: CandidateParcel[],
  mode: ExportSovereigntyMode = 'internal_exact',
): string {
  const safe = applyExportSovereignty(parcels, mode);
  const placemarks = safe
    .map((p) => {
      const labels = p.localContextLabels?.length ? ` | Labels: ${p.localContextLabels.join(', ').toUpperCase()}` : '';
      const desc = `County: ${p.county}\nDistrict: ${p.historicDistrict ?? 'N/A'}\nPLSS: ${p.plssDescription}\nAcreage: ${p.acreage.toFixed(1)} ac\nStatus: ${p.status}\nComposite: ${p.compositeScore}/100 (Rivercane: ${p.rivercaneScore}, Cultural: ${p.culturalScore}, Feasibility: ${p.feasibilityScore})${labels}\nNotes: ${p.notes}`;
      const geom = p.boundary?.coordinates[0]?.length
        ? `<Polygon><outerBoundaryIs><LinearRing><coordinates>${p.boundary.coordinates[0]
            .map(([lon, lat]) => `${lon.toFixed(6)},${lat.toFixed(6)},0`)
            .join(' ')}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
        : `<Point><coordinates>${p.centroid.lon.toFixed(mode === 'external_redacted' && isSensitiveForExternalExport(p) ? 2 : 6)},${p.centroid.lat.toFixed(mode === 'external_redacted' && isSensitiveForExternalExport(p) ? 2 : 6)},0</coordinates></Point>`;
      return `    <Placemark>
      <name>${escXml(p.name)}</name>
      <description>${escXml(desc)}</description>
      ${geom}
    </Placemark>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>CLTMPR Choctaw Nation Reclamation Candidates (${mode})</name>
${placemarks}
  </Document>
</kml>`;
}
