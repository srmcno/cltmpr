import { DEFAULT_SCORE_WEIGHTS, createDefaultFeeToTrustChecklist } from '@shared/choctawData.ts';
import { isValidFiniteCoord, isWithinOklahomaBounds } from '@shared/geometry.ts';
import { computeCompositeScore } from '@shared/scoring.ts';
import type {
  AcquisitionStatus,
  CandidateParcel,
  ElevationTransectResult,
  GbifRecord,
  GeoJsonFeatureCollection,
  GeoJsonPolygon,
  LandmarkPreset,
  ParcelScreeningResult,
  ScoreWeights,
  ScreeningResult,
} from '@shared/types.ts';
import { useRegion, type LayerId } from './lib/region.ts';
import { Atlas } from './components/Regional.tsx';
import { Header, type ActiveTab } from './components/Header.tsx';
import { InspectorPanel } from './components/InspectorPanel.tsx';
import { MapWorkspace, type ScreeningPresetId } from './components/MapWorkspace.tsx';
import {
  apiElevationProfile,
  apiFetchBoundary,
  apiFetchGbifSpecies,
  apiScreenParcel,
  apiScreenPoint,
  apiSnapPlss,
} from './lib/api.ts';
import { deleteParcel, loadParcels, resetSampleParcels, saveParcel } from './lib/storage.ts';
import { isSupabaseConfigured, supabase } from './lib/supabase.ts';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';

const PipelineView = lazy(() => import('./components/PipelineView.tsx').then((m) => ({ default: m.PipelineView })));
const FloraGuideView = lazy(() => import('./components/FloraGuideView.tsx').then((m) => ({ default: m.FloraGuideView })));
const MethodologyView = lazy(() => import('./components/MethodologyView.tsx').then((m) => ({ default: m.MethodologyView })));
const ParcelDossierDialog = lazy(() => import('./components/ParcelDossierDialog.tsx').then((m) => ({ default: m.ParcelDossierDialog })));
const ContactSheetDialog = lazy(() => import('./components/ContactSheetDialog.tsx').then((m) => ({ default: m.ContactSheetDialog })));
const CompareParcelsDialog = lazy(() => import('./components/CompareParcelsDialog.tsx').then((m) => ({ default: m.CompareParcelsDialog })));
const AuthDialog = lazy(() => import('./components/AuthDialog.tsx').then((m) => ({ default: m.AuthDialog })));
const SovereigntyDialog = lazy(() => import('./components/SovereigntyDialog.tsx').then((m) => ({ default: m.SovereigntyDialog })));

const THEME_KEY = 'cltmpr_theme_v2';

const TAB_TITLES: Record<ActiveTab, string> = {
  map: 'Map Explorer | CLTMPR — Choctaw Nation Tribal Land Reclamation',
  atlas: 'County explorer | CLTMPR',
  pipeline: 'Reclamation Pipeline | CLTMPR — Choctaw Nation Tribal Land Reclamation',
  flora: 'Cultural Flora Guide | CLTMPR — Choctaw Nation Tribal Land Reclamation',
  methodology: 'Methodology & Sovereignty | CLTMPR — Choctaw Nation Tribal Land Reclamation',
};

const VALID_TABS: ActiveTab[] = ['map', 'atlas', 'pipeline', 'flora', 'methodology'];

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException ? err.name === 'AbortError' : err instanceof Error && err.name === 'AbortError';
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [activeTab, showTab] = useState<ActiveTab>('map');
  const region=useRegion();
  const [county,setCounty]=useState('40079');
  const [regionLayers,setRegionLayers]=useState<LayerId[]>(['mines','stations']);
  const [notice,setNotice]=useState('');
  const [mobilePanel,setMobilePanel]=useState(false);
  const [selectedTract,setSelectedTract]=useState<string>();
  const setActiveTab=useCallback((tab:ActiveTab)=>{
    showTab(tab);
    const url=new URL(location.href);
    if(url.searchParams.get('tab')!==tab){
      url.searchParams.set('tab',tab);
      history.pushState(null,'',url);
    }
    window.scrollTo(0,0);
  },[]);
  useEffect(()=>{
    const back=()=>{const t=new URLSearchParams(location.search).get('tab') as ActiveTab;showTab(VALID_TABS.includes(t)?t:'map')};
    window.addEventListener('popstate',back);
    return ()=>window.removeEventListener('popstate',back);
  },[]);
  const openAtlas=(id?:string)=>{if(id)setCounty(id);setActiveTab('atlas')};
  const [boundaryGeoJson, setBoundaryGeoJson] = useState<GeoJsonFeatureCollection | null>(null);
  const [parcels, setParcels] = useState<CandidateParcel[]>([]);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('local');
  const [userEmail, setUserEmail] = useState<string | null>(null);

  const [weights, setWeights] = useState<ScoreWeights>(DEFAULT_SCORE_WEIGHTS);
  const [screeningResult, setScreeningResult] = useState<ScreeningResult | ParcelScreeningResult | null>(null);
  const [screeningLoading, setScreeningLoading] = useState(false);
  const [loadingLabel, setLoadingLabel] = useState('');
  const [screeningError, setScreeningError] = useState<string | null>(null);

  const [transectProfile, setTransectProfile] = useState<ElevationTransectResult | null>(null);
  const [transectLoading, setTransectLoading] = useState(false);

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
  const [batchScreening, setBatchScreening] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [sovereigntyOpen, setSovereigntyOpen] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const screenAbortRef = useRef<AbortController | null>(null);
  const deepLinkHandledRef = useRef(false);

  const announce = useCallback((msg: string) => {setAnnouncement(msg);setNotice(msg)}, []);
  useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),4300);return ()=>clearTimeout(t)},[notice]);
  useEffect(()=>{if(screeningLoading||screeningResult||screeningError||transectProfile)setMobilePanel(true)},[screeningLoading,screeningResult,screeningError,transectProfile]);
  const clearResult=()=>{screenAbortRef.current?.abort();screenAbortRef.current=null;setScreeningLoading(false);setScreeningError(null);setScreeningResult(null);setSelectedTract(undefined);setTransectProfile(null);setMobilePanel(false)};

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

  useEffect(() => () => screenAbortRef.current?.abort(), []);

  const refreshParcels = useCallback(async () => {
    const res = await loadParcels().catch((err:Error)=>{announce(err.message);return null});
    if(!res)return;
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
    const ctrl = new AbortController();
    apiFetchGbifSpecies(gbifSpecies, ctrl.signal)
      .then((res) => setGbifRecords(res.records))
      .catch((err) => {
        if (!isAbortError(err)) setGbifRecords([]);
      });
    return () => ctrl.abort();
  }, [gbifSpecies]);

  const startNewScreenAbort = () => {
    screenAbortRef.current?.abort();
    const ctrl = new AbortController();
    screenAbortRef.current = ctrl;
    setSelectedTract(undefined);
    return ctrl;
  };

  const handleScreenPoint = useCallback(
    async (lat: number, lon: number) => {
      const ctrl = startNewScreenAbort();
      setScreeningLoading(true);
      setScreeningError(null);
      setLoadingLabel(`Screening ${lat.toFixed(4)}°N, ${Math.abs(lon).toFixed(4)}°W across public sources…`);
      try {
        const res = await apiScreenPoint(lat, lon, weights, 0, ctrl.signal);
        if(ctrl.signal.aborted)return;
        setScreeningResult(res);
        setTransectProfile(null);
        announce(`Screened ${res.boundary.countyName ?? 'Oklahoma'} site. Composite score ${res.compositeScore} out of 100.`);
      } catch (err) {
        if (isAbortError(err)) return;
        const msg = err instanceof Error ? err.message : 'Unable to screen selected point.';
        setScreeningError(msg);
        announce(`Screening error: ${msg}`);
      } finally {
        if (screenAbortRef.current === ctrl) setScreeningLoading(false);
      }
    },
    [weights, announce],
  );

  const handlePolygonCompleted = useCallback(
    async (polygon: GeoJsonPolygon) => {
      const ctrl = startNewScreenAbort();
      setScreeningLoading(true);
      setScreeningError(null);
      setLoadingLabel('Running geodesic area & multi-point interior screening across public sources…');
      try {
        const res = await apiScreenParcel(polygon, weights, ctrl.signal);
        if(ctrl.signal.aborted)return;
        setScreeningResult(res);
        setTransectProfile(null);
        announce(`Tract screened (${res.acreage.toFixed(1)} acres). Composite score ${res.compositeScore}/100.`);
      } catch (err) {
        if (isAbortError(err)) return;
        const msg = err instanceof Error ? err.message : 'Unable to screen drawn tract.';
        setScreeningError(msg);
        announce(`Tract screening error: ${msg}`);
      } finally {
        if (screenAbortRef.current === ctrl) setScreeningLoading(false);
      }
    },
    [weights, announce],
  );

  const handleSnapPlss = useCallback(
    async (lat: number, lon: number, level: 'aliquot' | 'section' = 'aliquot') => {
      const ctrl = startNewScreenAbort();
      setScreeningLoading(true);
      setScreeningError(null);
      setLoadingLabel(
        `Snapping Dawes-era ${level === 'aliquot' ? '40-ac PLSS aliquot' : '640-ac PLSS section'} boundary & screening public sources…`,
      );
      try {
        const snapped = await apiSnapPlss(lat, lon, level, ctrl.signal);
        const res = await apiScreenParcel(snapped.polygon, weights, ctrl.signal);
        const merged: ParcelScreeningResult = {
          ...res,
          plss: {
            ...res.plss,
            legalDescription: snapped.legalLabel || res.plss.legalDescription,
          },
        };
        if(ctrl.signal.aborted)return;
        setScreeningResult(merged);
        setTransectProfile(null);
        announce(`Snapped ${snapped.legalLabel} (${merged.acreage.toFixed(1)} ac). Composite score ${merged.compositeScore}/100.`);
      } catch (err) {
        if (isAbortError(err)) return;
        const msg = err instanceof Error ? err.message : 'Unable to snap PLSS boundary.';
        setScreeningError(msg);
        announce(`PLSS snap error: ${msg}`);
      } finally {
        if (screenAbortRef.current === ctrl) setScreeningLoading(false);
      }
    },
    [weights, announce],
  );

  const handleRunTransect = useCallback(
    async (coords: [number, number][]) => {
      if (coords.length < 2) return;
      setTransectLoading(true);
      announce('Sampling bare-earth USGS 3DEP LiDAR elevation profile…');
      try {
        const profile = await apiElevationProfile(coords);
        setTransectProfile(profile);
        announce(`Elevation transect ready: ${profile.totalDistanceFt} ft, ${profile.reliefFt} ft relief.`);
      } catch (err) {
        announce(`Transect failed: ${err instanceof Error ? err.message : 'network error'}`);
      } finally {
        setTransectLoading(false);
      }
    },
    [announce],
  );

  const handleRunQuickTransect = useCallback(() => {
    if (!screeningResult) return;
    const { lat, lon } = screeningResult.coordinates;
    // ~600 m W-E transect centered on the active screening site
    const dLon = 0.0033;
    void handleRunTransect([
      [lon - dLon, lat],
      [lon + dLon, lat],
    ]);
  }, [screeningResult, handleRunTransect]);

  const handleCopyShareLink = useCallback(async () => {
    if (!screeningResult) return;
    const { lat, lon } = screeningResult.coordinates;
    const url = new URL(window.location.href);
    url.searchParams.set('lat', lat.toFixed(5));
    url.searchParams.set('lon', lon.toFixed(5));
    url.searchParams.set('z', '14');
    url.searchParams.set('tab', 'map');
    try {
      await navigator.clipboard.writeText(url.toString());
      announce('Copied shareable map deep link to clipboard.');
    } catch {
      announce('Could not access clipboard — copy URL from browser bar.');
    }
  }, [screeningResult, announce]);

  // One-time deep-link initialization (?lat=&lon=&z=&tab=)
  useEffect(() => {
    if (deepLinkHandledRef.current) return;
    deepLinkHandledRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab') as ActiveTab | null;
    if (tabParam && VALID_TABS.includes(tabParam)) {
      showTab(tabParam);
    }
    const lat = Number(params.get('lat'));
    const lon = Number(params.get('lon'));
    const zRaw = Number(params.get('z'));
    const zoom = Number.isFinite(zRaw) && zRaw >= 6 && zRaw <= 20 ? zRaw : 14;
    if (params.has('lat') && params.has('lon') && isValidFiniteCoord(lat, lon) && isWithinOklahomaBounds(lat, lon)) {
      setFocusTarget({ lat, lon, zoom, nonce: Date.now() });
      void handleScreenPoint(lat, lon);
    }
  }, [handleScreenPoint]);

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
        historicDistrict: res.historicDistrict?.district,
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
        estimatedPricePerAcre: undefined,
        screening: res,
        checklist: createDefaultFeeToTrustChecklist(),
        localContextLabels: res.culturalBreakdown.score >= 70 ? ['tk-cs'] : [],
        notes: res.soil.muname ? `Dominant soil: ${res.soil.muname} (${res.soil.floodFrequency ?? 'N/A'} flood).` : '',
        createdAt: now,
        updatedAt: now,
      };
      const saved = await saveParcel(parcel);
      await refreshParcels();
      setSelectedTract(saved.id);
      setActiveDossier(saved);
      announce(`Saved "${saved.name}" to Tribal Land Reclamation pipeline.`);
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
          historicDistrict: fresh.historicDistrict?.district ?? parcel.historicDistrict,
          plssDescription: fresh.plss.legalDescription ?? parcel.plssDescription,
          compositeScore: computeCompositeScore(fresh.rivercaneBreakdown.score, fresh.culturalBreakdown.score, fresh.feasibilityBreakdown.score, weights),
          rivercaneScore: fresh.rivercaneBreakdown.score,
          culturalScore: fresh.culturalBreakdown.score,
          feasibilityScore: fresh.feasibilityBreakdown.score,
          screening: fresh,
          updatedAt: new Date().toISOString(),
        };
        const previous=parcel.screening;
        const failed=fresh.dataSources.filter(s=>s.status==='error');
        if(previous&&failed.some(s=>previous.dataSources.some(o=>o.id===s.id&&o.status==='ok'))){
          announce('Some prior sources are unavailable. Retained the previous screening.');
          return;
        }
        const saved = await saveParcel(updated);
        await refreshParcels();
        if (activeDossier?.id === parcel.id) setActiveDossier(saved);
        setSelectedTract(saved.id);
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

  const handleBatchImported = useCallback(
    async (imported: CandidateParcel[]) => {
      if (imported.length === 0) return;
      for (const p of imported) {
        try{await saveParcel(p)}catch{await refreshParcels();throw Error('Import stopped because local storage is unavailable or full. Check Tracts for completed saves.')}
      }
      await refreshParcels();
      announce(`Imported ${imported.length} candidate tract(s) into the pipeline.`);
    },
    [refreshParcels, announce],
  );

  const handleBatchScreenUnscreened = useCallback(async () => {
    const targets = parcels.filter((p) => !p.isSamplePoc && !p.screening);
    if (targets.length === 0) return;
    setBatchScreening(true);
    let done = 0;
    try {
      for (const p of targets) {
        try {
          const fresh = p.boundary
            ? await apiScreenParcel(p.boundary, weights)
            : await apiScreenPoint(p.centroid.lat, p.centroid.lon, weights, p.acreage);
          await saveParcel({
            ...p,
            county: fresh.boundary.countyName ?? p.county,
            historicDistrict: fresh.historicDistrict?.district ?? p.historicDistrict,
            plssDescription: fresh.plss.legalDescription ?? p.plssDescription,
            compositeScore: computeCompositeScore(fresh.rivercaneBreakdown.score, fresh.culturalBreakdown.score, fresh.feasibilityBreakdown.score, weights),
            rivercaneScore: fresh.rivercaneBreakdown.score,
            culturalScore: fresh.culturalBreakdown.score,
            feasibilityScore: fresh.feasibilityBreakdown.score,
            screening: fresh,
            updatedAt: new Date().toISOString(),
          });
          done++;
        } catch {
          // Continue screening remaining tracts
        }
      }
      await refreshParcels();
      announce(`Batch screened ${done} of ${targets.length} previously unscreened tract(s).`);
    } finally {
      setBatchScreening(false);
    }
  }, [parcels, weights, refreshParcels, announce]);

  const handleQuickStatusChange = useCallback(
    async (parcelId: string, status: AcquisitionStatus) => {
      const target = parcels.find((p) => p.id === parcelId);
      if (!target) return;
      await saveParcel({ ...target, status, updatedAt: new Date().toISOString() });
      await refreshParcels();
      announce(`Moved "${target.name}" to ${status}.`);
    },
    [parcels, refreshParcels, announce],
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
    <div className={activeTab === 'map' ? 'app-shell app-shell-map' : 'app-shell'}>
      <a href="#main-content" className="skip-link visually-hidden">Skip to main content</a>
      <div className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announcement}</div>

      {notice&&<button className="notice" onClick={()=>setNotice('')}>{notice}</button>}
      <Header
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onQuickJump={(...args)=>{clearResult();handleQuickJump(...args)}}
        storageMode={storageMode}
        isSupabaseConfigured={isSupabaseConfigured}
        userEmail={userEmail}
        parcelCount={parcels.filter(p=>!p.isSamplePoc).length}
        theme={theme}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenSovereignty={() => setSovereigntyOpen(true)}
      />

      <main id="main-content" className="main-content" tabIndex={-1}>
        {activeTab === 'map' && (
          <div className={'map-workspace'+(mobilePanel?' panel-open':'')}>
            <div className="mobile-switch"><button aria-pressed={!mobilePanel} onClick={()=>setMobilePanel(false)}>Map tools</button><button aria-pressed={mobilePanel} onClick={()=>setMobilePanel(true)}>{screeningLoading?'Checking…':screeningResult?'Site results':'Start here'}</button></div>
            <MapWorkspace
              region={region.data} activeLayers={regionLayers} setActiveLayers={setRegionLayers}
              boundaryGeoJson={boundaryGeoJson}
              parcels={parcels.filter(p=>!p.isSamplePoc)}
              screeningResult={screeningResult}
              gbifSpecies={gbifSpecies}
              gbifRecords={gbifRecords}
              onGbifSpeciesChange={setGbifSpecies}
              focusTarget={focusTarget}
              requestedPreset={requestedPreset}
              onPointSelected={handleScreenPoint}
              onSnapPlssRequested={(lat, lon, level) => void handleSnapPlss(lat, lon, level)}
              onPolygonCompleted={(poly) => void handlePolygonCompleted(poly)}
              onBatchImported={handleBatchImported}
              onRunTransect={(coords) => void handleRunTransect(coords)}
              onOpenParcelDossier={(p) => setActiveDossier(p)}
              onAnnounce={announce}
            />
            <InspectorPanel
              key={screeningResult?.timestamp??'empty'}
              region={region} onAtlas={openAtlas} onClear={clearResult} onShowMap={()=>setMobilePanel(false)}
              saved={parcels.find(p=>p.id===selectedTract)}
              result={screeningResult}
              loading={screeningLoading}
              loadingLabel={loadingLabel}
              error={screeningError}
              weights={weights}
              onWeightsChange={setWeights}
              onSaveParcel={(r) => {const existing=parcels.find(p=>p.id===selectedTract);if(existing)setActiveDossier(existing);else void handleSaveFromScreening(r).catch(()=>announce('Unable to save. Check available browser storage.'))}}
              onSelectLandmark={handleSelectLandmark}
              onSwitchToLidar={() => setRequestedPreset({ id: 'lidar', nonce: Date.now() })}
              onOpenContactSheet={() => setContactSheetOpen(true)}
              onHighlightSpecies={handleHighlightSpecies}
              transectProfile={transectProfile}
              transectLoading={transectLoading}
              onClearTransect={() => setTransectProfile(null)}
              onRunQuickTransect={handleRunQuickTransect}
              onSnapAliquotAtCurrent={() => {
                if (screeningResult) {
                  void handleSnapPlss(screeningResult.coordinates.lat, screeningResult.coordinates.lon, 'aliquot');
                }
              }}
              onCopyShareLink={() => void handleCopyShareLink()}
            />
          </div>
        )}

        {activeTab==='atlas'&&<Atlas state={region} id={county} setId={setCounty} onCounty={(lat,lon)=>{clearResult();handleQuickJump(lat,lon,10);setActiveTab('map')}} jump={(lat,lon,layer)=>{setRegionLayers(l=>l.includes(layer)?l:[...l,layer]);setActiveTab('map');handleQuickJump(lat,lon,14);void handleScreenPoint(lat,lon)}}/>}
        <Suspense fallback={<div className="page-container">Opening…</div>}>
          {activeTab === 'pipeline' && (
            <PipelineView
              parcels={parcels}
              onOpenDossier={(p) => setActiveDossier(p)}
              onFocusOnMap={(p) => {
                setActiveTab('map');
                handleQuickJump(p.centroid.lat, p.centroid.lon, 13, undefined, p.name);
                clearResult();setSelectedTract(p.id);setScreeningResult(p.screening);
              }}
              onStart={()=>{clearResult();setActiveTab('map')}}
              onResetSamples={() => {
                try{setParcels(resetSampleParcels())}catch{announce('Cannot add demo tracts. Check browser storage.');return}
                announce('Added missing demo tracts. Saved tracts were kept.');
              }}
              onReScreenParcel={(p) => void handleReScreenParcel(p)}
              onCompareSelected={(selected) => setCompareList(selected)}
              reScreeningId={reScreeningId}
              onImportParcels={handleBatchImported}
              onBatchScreenUnscreened={() => void handleBatchScreenUnscreened()}
              onQuickStatusChange={(id, status) => void handleQuickStatusChange(id, status)}
              batchScreening={batchScreening}
            />
          )}

          {activeTab === 'flora' && <FloraGuideView onHighlightOnMap={handleHighlightSpecies} />}
          {activeTab === 'methodology' && <MethodologyView />}
        </Suspense>
      </main>

      <Suspense fallback={null}>
        <ParcelDossierDialog
          parcel={activeDossier}
          onClose={() => setActiveDossier(null)}
          onSave={async (updated) => {
            await saveParcel(updated);
            await refreshParcels();
            announce(`Saved changes to "${updated.name}".`);
          }}
          onDelete={async (id) => {
            await deleteParcel(id);if(id===selectedTract)clearResult();
            await refreshParcels();
            announce('Removed candidate tract from pipeline.');
          }}
          onFocusOnMap={(p) => {
            setActiveTab('map');
            clearResult();setSelectedTract(p.id);setScreeningResult(p.screening);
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
      </Suspense>
    </div>
  );
}
