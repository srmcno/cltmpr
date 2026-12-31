import { DEFAULT_SCORE_WEIGHTS, createDefaultFeeToTrustChecklist } from '@shared/choctawData.ts';
import { computeCompositeScore } from '@shared/scoring.ts';
import type {
  CandidateParcel,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  LandmarkPreset,
  ParcelScreeningResult,
  ScoreWeights,
  ScreeningResult,
} from '@shared/types.ts';
import { AuthDialog } from './components/AuthDialog.tsx';
import { CompareParcelsDialog } from './components/CompareParcelsDialog.tsx';
import { ContactSheetDialog } from './components/ContactSheetDialog.tsx';
import { FloraGuideView } from './components/FloraGuideView.tsx';
import { Header, type ActiveTab } from './components/Header.tsx';
import { InspectorPanel } from './components/InspectorPanel.tsx';
import { MapWorkspace, type ScreeningPresetId } from './components/MapWorkspace.tsx';
import { MethodologyView } from './components/MethodologyView.tsx';
import { ParcelDossierDialog } from './components/ParcelDossierDialog.tsx';
import { PipelineView } from './components/PipelineView.tsx';
import { SovereigntyDialog } from './components/SovereigntyDialog.tsx';
import { apiFetchBoundary, apiFetchGbifSpecies, apiScreenParcel, apiScreenPoint } from './lib/api.ts';
import { deleteParcel, loadParcels, resetSampleParcels, saveParcel } from './lib/storage.ts';
import { isSupabaseConfigured, supabase } from './lib/supabase.ts';
import { useCallback, useEffect, useState } from 'react';

const THEME_KEY = 'cltmpr_theme_v2';

const TAB_TITLES: Record<ActiveTab, string> = {
  map: 'Map Explorer | CLTMPR — Choctaw Nation Land Screening',
  pipeline: 'Acquisition Pipeline | CLTMPR — Choctaw Nation Land Screening',
  flora: 'Cultural Flora Guide | CLTMPR — Choctaw Nation Land Screening',
  methodology: 'Methodology & Sovereignty | CLTMPR — Choctaw Nation Land Screening',
};

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [activeTab, setActiveTab] = useState<ActiveTab>('map');
  const [boundaryGeoJson, setBoundaryGeoJson] = useState<GeoJsonFeatureCollection | null>(null);
  const [parcels, setParcels] = useState<CandidateParcel[]>([]);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('local');
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [weights, setWeights] = useState<ScoreWeights>(DEFAULT_SCORE_WEIGHTS);
  const [screeningResult, setScreeningResult] = useState<ScreeningResult | ParcelScreeningResult | null>(null);
  const [screeningLoading, setScreeningLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');
  const [screeningError, setScreeningError] = useState<string | null>(null);

  const [gbifSpecies, setGbifSpecies] = useState('Arundinaria gigantea');
  const [gbifRecords, setGbifRecords] = useState<GbifRecord[]>([]);

  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lon: number;
    zoom: number;
    preset?: ScreeningPresetId;
    nonce: number;
  } | null>(null);
  const [requestedPreset, setRequestedPreset] = useState<{ id: ScreeningPresetId; nonce: number } | null>(null);

  const [activeDossier, setActiveDossier] = useState<CandidateParcel | null>(null);
  const [compareList, setCompareList] = useState<CandidateParcel[]>([]);
  const [contactSheetOpen, setContactSheetOpen] = useState(false);
  const [reScreeningId, setReScreeningId] = useState<string | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [sovereigntyOpen, setSovereigntyOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const announce = useCallback((msg: string) => setAnnouncement(msg), []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  useEffect(() => {
    document.title = TAB_TITLES[activeTab];
  }, [activeTab]);

  const refreshParcels = useCallback(async () => {
    const res = await loadParcels();
    setParcels(res.parcels);
    setStorageMode(res.mode);
  }, []);

  const refreshAuth = useCallback(async () => {
    if (!isSupabaseConfigured || !supabase) {
      setUserEmail(null);
      return;
    }
    const { data } = await supabase.auth.getUser();
    setUserEmail(data.user?.email ?? null);
    await refreshParcels();
  }, [refreshParcels]);

  useEffect(() => {
    void refreshParcels();
    void refreshAuth();
    apiFetchBoundary()
      .then((res) => setBoundaryGeoJson(res.geojson))
      .catch(() => setBoundaryGeoJson(null));
  }, [refreshParcels, refreshAuth]);

  useEffect(() => {
    apiFetchGbifSpecies(gbifSpecies)
      .then((res) => setGbifRecords(res.records))
      .catch(() => setGbifRecords([]));
  }, [gbifSpecies]);

  const handleScreenPoint = useCallback(
    async (lat: number, lon: number) => {
      setScreeningLoading(true);
      setScreeningError(null);
      setLoadingLabel(`Screening ${lat.toFixed(4)}°N, ${Math.abs(lon).toFixed(4)}°W…`);
      try {
        const res = await apiScreenPoint(lat, lon, weights);
        setScreeningResult(res);
        announce(`Screened ${res.boundary.countyName ?? 'Oklahoma'} site. Composite score ${res.compositeScore} out of 100.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to screen selected point.';
        setScreeningError(msg);
        announce(`Screening error: ${msg}`);
      } finally {
        setScreeningLoading(false);
      }
    },
    [weights, announce],
  );

  const handlePolygonCompleted = useCallback(
    async (polygon: GeoJsonPolygon) => {
      setScreeningLoading(true);
      setScreeningError(null);
      setLoadingLabel('Running geodesic area & multi-point interior screening across 11 public APIs…');
      try {
        const res = await apiScreenParcel(polygon, weights);
        setScreeningResult(res);
        announce(`Tract screened (${res.acreage.toFixed(1)} acres). Composite score ${res.compositeScore}/100.`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to screen drawn tract.';
        setScreeningError(msg);
        announce(`Tract screening error: ${msg}`);
      } finally {
        setScreeningLoading(false);
      }
    },
    [weights, announce],
  );

  const handleSaveFromScreening = useCallback(
    async (res: ScreeningResult | ParcelScreeningResult) => {
      const isTract = 'polygon' in res && res.acreage > 0;
      const county = res.boundary.countyName ?? 'Unknown';
      const riverLabel = res.hydrology.nearestNamedStream ? `near ${res.hydrology.nearestNamedStream}` : 'Tract';
      const liveComposite = computeCompositeScore(res.rivercaneBreakdown.score, res.culturalBreakdown.score, res.feasibilityBreakdown.score, weights);
      const now = new Date().toISOString();
      const parcel: CandidateParcel = {
        id: `parcel-${Date.now()}`,
        name: `${county} ${isTract ? `${res.acreage.toFixed(1)} ac` : 'Site'} ${riverLabel}`,
        county,
        plssDescription: res.plss.legalDescription ?? '',
        acreage: isTract ? res.acreage : 0,
        centroid: res.coordinates,
        boundary: isTract ? res.polygon : null,
        status: 'Screening',
        sensitivityTier: 'public_poc',
        isSamplePoc: false,
        compositeScore: liveComposite,
        rivercaneScore: res.rivercaneBreakdown.score,
        culturalScore: res.culturalBreakdown.score,
        feasibilityScore: res.feasibilityBreakdown.score,
        screening: res,
        checklist: createDefaultFeeToTrustChecklist(),
        localContextLabels: res.culturalBreakdown.score >= 70 ? ['tk-cs'] : [],
        notes: res.soil.muname ? `Dominant soil: ${res.soil.muname} (${res.soil.floodFrequency ?? 'N/A'} flood).` : '',
        createdAt: now,
        updatedAt: now,
      };
      const saved = await saveParcel(parcel);
      await refreshParcels();
      setActiveDossier(saved);
      announce(`Saved "${saved.name}" to acquisition pipeline.`);
    },
    [weights, refreshParcels, announce],
  );

  const handleReScreenParcel = useCallback(
    async (parcel: CandidateParcel) => {
      setReScreeningId(parcel.id);
      try {
        const fresh = parcel.boundary
          ? await apiScreenParcel(parcel.boundary, weights)
          : await apiScreenPoint(parcel.centroid.lat, parcel.centroid.lon, weights, parcel.acreage);
        const updated: CandidateParcel = {
          ...parcel,
          county: fresh.boundary.countyName ?? parcel.county,
          plssDescription: fresh.plss.legalDescription ?? parcel.plssDescription,
          compositeScore: computeCompositeScore(fresh.rivercaneBreakdown.score, fresh.culturalBreakdown.score, fresh.feasibilityBreakdown.score, weights),
          rivercaneScore: fresh.rivercaneBreakdown.score,
          culturalScore: fresh.culturalBreakdown.score,
          feasibilityScore: fresh.feasibilityBreakdown.score,
          screening: fresh,
          updatedAt: new Date().toISOString(),
        };
        const saved = await saveParcel(updated);
        await refreshParcels();
        if (activeDossier?.id === parcel.id) setActiveDossier(saved);
        setScreeningResult(fresh);
        announce(`Re-screened "${saved.name}" live. Updated composite score: ${saved.compositeScore}/100.`);
      } catch (err) {
        announce(`Re-screen failed: ${err instanceof Error ? err.message : 'network error'}`);
      } finally {
        setReScreeningId(null);
      }
    },
    [weights, refreshParcels, activeDossier?.id, announce],
  );

  const handleQuickJump = useCallback(
    (lat: number, lon: number, zoom: number, preset?: ScreeningPresetId, label?: string) => {
      setFocusTarget({ lat, lon, zoom, preset, nonce: Date.now() });
      if (label) announce(`Moved map to ${label}.`);
    },
    [announce],
  );

  const handleSelectLandmark = useCallback(
    (lm: LandmarkPreset) => {
      setFocusTarget({ lat: lm.center.lat, lon: lm.center.lon, zoom: lm.zoom, preset: lm.recommendedPreset, nonce: Date.now() });
      void handleScreenPoint(lm.center.lat, lm.center.lon);
    },
    [handleScreenPoint],
  );

  const handleHighlightSpecies = useCallback(
    (sciName: string) => {
      setGbifSpecies(sciName);
      setRequestedPreset({ id: 'rivercane', nonce: Date.now() });
      setActiveTab('map');
      announce(`Displaying GBIF occurrences for ${sciName}.`);
    },
    [announce],
  );

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link visually-hidden">Skip to main content</a>
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>

      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onQuickJump={handleQuickJump}
        storageMode={storageMode}
        isSupabaseConfigured={isSupabaseConfigured}
        userEmail={userEmail}
        parcelCount={parcels.length}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenSovereignty={() => setSovereigntyOpen(true)}
      />

      <main id="main-content" className="main-content" tabIndex={-1}>
        {activeTab === 'map' && (
          <div className="map-workspace">
            <MapWorkspace
              boundaryGeoJson={boundaryGeoJson}
              parcels={parcels}
              screeningResult={screeningResult}
              gbifSpecies={gbifSpecies}
              gbifRecords={gbifRecords}
              onGbifSpeciesChange={setGbifSpecies}
              focusTarget={focusTarget}
              requestedPreset={requestedPreset}
              onPointSelected={(lat, lon) => void handleScreenPoint(lat, lon)}
              onPolygonCompleted={(poly) => void handlePolygonCompleted(poly)}
              onOpenParcelDossier={(p) => setActiveDossier(p)}
              onAnnounce={announce}
            />
            <InspectorPanel
              result={screeningResult}
              loading={screeningLoading}
              loadingLabel={loadingLabel}
              error={screeningError}
              weights={weights}
              onWeightsChange={setWeights}
              onSaveParcel={(r) => void handleSaveFromScreening(r)}
              onSelectLandmark={handleSelectLandmark}
              onSwitchToLidar={() => setRequestedPreset({ id: 'lidar', nonce: Date.now() })}
              onOpenContactSheet={() => setContactSheetOpen(true)}
              onHighlightSpecies={handleHighlightSpecies}
            />
          </div>
        )}

        {activeTab === 'pipeline' && (
          <PipelineView
            parcels={parcels}
            onOpenDossier={(p) => setActiveDossier(p)}
            onFocusOnMap={(p) => {
              setActiveTab('map');
              handleQuickJump(p.centroid.lat, p.centroid.lon, 13, undefined, p.name);
              if (p.screening) setScreeningResult(p.screening);
            }}
            onResetSamples={() => {
              setParcels(resetSampleParcels());
              announce('Restored 4 Choctaw Nation sample PoC tracts.');
            }}
            onReScreenParcel={(p) => void handleReScreenParcel(p)}
            onCompareSelected={(selected) => setCompareList(selected)}
            reScreeningId={reScreeningId}
          />
        )}

        {activeTab === 'flora' && <FloraGuideView onHighlightOnMap={handleHighlightSpecies} />}
        {activeTab === 'methodology' && <MethodologyView />}
      </main>

      <ParcelDossierDialog
        parcel={activeDossier}
        onClose={() => setActiveDossier(null)}
        onSave={async (updated) => {
          await saveParcel(updated);
          await refreshParcels();
          announce(`Saved changes to "${updated.name}".`);
        }}
        onDelete={async (id) => {
          await deleteParcel(id);
          await refreshParcels();
          announce('Removed candidate tract from pipeline.');
        }}
        onFocusOnMap={(p) => {
          setActiveTab('map');
          handleQuickJump(p.centroid.lat, p.centroid.lon, 13, undefined, p.name);
        }}
        onReScreen={(p) => void handleReScreenParcel(p)}
        reScreening={reScreeningId === activeDossier?.id}
      />

      <ContactSheetDialog
        result={screeningResult}
        open={contactSheetOpen}
        onClose={() => setContactSheetOpen(false)}
      />

      <CompareParcelsDialog
        parcels={compareList}
        open={compareList.length >= 2}
        onClose={() => setCompareList([])}
      />

      <AuthDialog open={authOpen} userEmail={userEmail} onClose={() => setAuthOpen(false)} onAuthChanged={() => void refreshAuth()} />
      <SovereigntyDialog open={sovereigntyOpen} onClose={() => setSovereigntyOpen(false)} />
    </div>
  );
}
