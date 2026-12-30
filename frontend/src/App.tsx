import { useState, useCallback, useEffect, useMemo, lazy, Suspense } from 'react';
import { Header } from './components/Header';
import { KanbanBoard, SEARCH_INPUT_ID } from './components/KanbanBoard';
import { PlanningNotices } from './components/PlanningNotices';
import { SettingsModal } from './components/SettingsModal';
import { IdeaCapture } from './components/IdeaCapture';
import { ErrorBoundary } from './components/ErrorBoundary';
import { GitHubIcon } from './components/Brand';
import { useSSE, useChanges, useSpecs, useSources, useIdeas, useServerInfo } from './hooks/useApi';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useIsMobile } from './hooks/useMediaQuery';
import { useChime } from './hooks/useChime';
import { useNotifications } from './hooks/useNotifications';
import { attentionQueue, branchOf, repoColor, repoIdOf, repoSources } from './lib/board';
import { OPENSPEC_URL, REPO_URL } from './lib/links';
import type { Change, Idea } from './types';
import './App.css';

// Only the static live demo has a banner; the normal build never loads this module.
const DemoBanner = __DEMO__
  ? lazy(() => import('./demo/DemoBanner').then((m) => ({ default: m.DemoBanner })))
  : null;
// Markdown rendering is only needed once something is opened.
const DetailModal = lazy(() => import('./components/DetailModal').then((m) => ({ default: m.DetailModal })));
const IdeaDetailModal = lazy(() => import('./components/IdeaDetailModal').then((m) => ({ default: m.IdeaDetailModal })));
const SpecsView = lazy(() => import('./components/SpecsView').then((m) => ({ default: m.SpecsView })));

type View = 'kanban' | 'specs';

const SHOW_ARCHIVED_KEY = 'openspec-show-archived';
const SELECTED_SOURCE_KEY = 'openspec-selected-source';
const VIEW_KEY = 'openspec-view';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: preferences last for this visit only.
  }
}

function Footer({ version }: { version?: string }) {
  return (
    <footer className="hidden md:flex shrink-0 items-center gap-2 border-t border-border/60 px-6 py-2 text-[11px] text-muted-foreground">
      <span>
        OpenSpec UI{version ? ` v${version}` : ''}: an independent, read-only board for software factories built on{' '}
        <a href={OPENSPEC_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-foreground">
          OpenSpec
        </a>
        . It runs no agents. Not affiliated with the OpenSpec project.
      </span>
      <a
        href={REPO_URL}
        target="_blank"
        rel="noreferrer"
        className="ml-auto inline-flex items-center gap-1 hover:text-foreground"
      >
        <GitHubIcon className="h-3 w-3" />
        Source, issues and stars on GitHub
      </a>
    </footer>
  );
}

function App() {
  const [currentView, setCurrentView] = useState<View>(() => (read(VIEW_KEY) === 'specs' ? 'specs' : 'kanban'));
  const [selectedChangeId, setSelectedChangeId] = useState<string | null>(null);
  const [selectedIdea, setSelectedIdea] = useState<Idea | null>(null);
  const [selectedSourceId, setSelectedSourceId] = useState<string | null>(() => read(SELECTED_SOURCE_KEY));
  const [showArchived, setShowArchived] = useState<boolean>(() => read(SHOW_ARCHIVED_KEY) === 'true');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [ideaCaptureOpen, setIdeaCaptureOpen] = useState(false);
  const [editingIdea, setEditingIdea] = useState<Idea | null>(null);
  const isMobile = useIsMobile();

  useEffect(() => write(VIEW_KEY, currentView), [currentView]);
  useEffect(() => write(SHOW_ARCHIVED_KEY, String(showArchived)), [showArchived]);
  useEffect(() => write(SELECTED_SOURCE_KEY, selectedSourceId), [selectedSourceId]);

  const { sources, loading: sourcesLoading, error: sourcesError, refetch: refetchSources } = useSources();
  const serverInfo = useServerInfo();

  // The stored selection is shared by every board served on this origin
  // (e.g. another folder on the same port). Ignore it when it does not match
  // a current source instead of showing an empty board.
  const effectiveSourceId =
    selectedSourceId && sources.some((s) => s.id === selectedSourceId && !s.worktree) ? selectedSourceId : null;
  const { changes, loading: changesLoading, error: changesError, refetch: refetchChanges } = useChanges();
  const { specs, loading: specsLoading, error: specsError, refetch: refetchSpecs } = useSpecs();
  const { ideas, loading: ideasLoading, error: ideasError, refetch: refetchIdeas } = useIdeas();

  // Live updates refetch everything; only the very first load shows skeletons,
  // so the board does not blink every time a file is saved.
  const [loadedOnce, setLoadedOnce] = useState(false);
  const initialLoading = !loadedOnce && (changesLoading || ideasLoading);
  if (!loadedOnce && !changesLoading && !ideasLoading) setLoadedOnce(true);

  const handleUpdate = useCallback(() => {
    refetchChanges();
    refetchSpecs();
    refetchSources();
    refetchIdeas();
  }, [refetchChanges, refetchSpecs, refetchSources, refetchIdeas]);

  useSSE(handleUpdate);

  useKeyboardShortcuts({
    '/': () => {
      if (currentView !== 'kanban') setCurrentView('kanban');
      requestAnimationFrame(() => document.getElementById(SEARCH_INPUT_ID)?.focus());
    },
  });

  // Look the open change up by id, so live updates reach the open modal.
  const selectedChange = selectedChangeId ? (changes.find((c) => c.id === selectedChangeId) ?? null) : null;
  // A linked git worktree is a checkout of a repo, not one more repo.
  const repos = useMemo(() => repoSources(sources), [sources]);
  const multiRepo = repos.length > 1;
  const repoNameOf = useCallback(
    (sourceId: string) => sources.find((s) => s.id === repoIdOf(sources, sourceId))?.name ?? sourceId,
    [sources]
  );
  const repoLabel =
    selectedChange && multiRepo
      ? { name: repoNameOf(selectedChange.sourceId), color: repoColor(sources, selectedChange.sourceId) }
      : null;

  // How many changes wait for a person, in every repo: shown in the tab title
  // so it is visible while the board sits behind other windows.
  const waiting = useMemo(() => attentionQueue(changes).length, [changes]);
  useEffect(() => {
    document.title = waiting > 0 ? `(${waiting}) OpenSpec UI` : 'OpenSpec UI';
  }, [waiting]);

  const chime = useChime();
  const notifications = useNotifications({
    changes,
    sources,
    ready: loadedOnce && !changesLoading && !changesError && !sourcesLoading && !sourcesError,
    whereOf: (change: Change) => {
      const branch = branchOf(sources, change.sourceId);
      return branch ? `${repoNameOf(change.sourceId)} (${branch})` : repoNameOf(change.sourceId);
    },
    onOpen: (change: Change) => {
      setCurrentView('kanban');
      setSelectedChangeId(change.id);
    },
    onNews: chime.ring,
  });

  const fullHeight = !isMobile;

  return (
    <ErrorBoundary>
      <div className={fullHeight ? 'flex h-dvh flex-col overflow-hidden bg-background' : 'min-h-dvh bg-background'}>
        {DemoBanner && (
          <Suspense fallback={null}>
            <DemoBanner />
          </Suspense>
        )}
        <Header
          currentView={currentView}
          onViewChange={setCurrentView}
          sources={repos}
          selectedSourceId={effectiveSourceId}
          onSourceChange={setSelectedSourceId}
          alerts={{
            notification: notifications.available ? { state: notifications.state, onToggle: notifications.toggle } : undefined,
            sound: chime.available ? { state: chime.state, onToggle: chime.toggle, onPlay: chime.play } : undefined,
          }}
          showArchived={showArchived}
          onShowArchivedChange={setShowArchived}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenNewIdea={() => setIdeaCaptureOpen(true)}
          version={serverInfo?.version}
          changelogUrl={serverInfo?.changelog}
          network={serverInfo ? { lanUrl: serverInfo.lanUrl, host: serverInfo.host ?? '', port: serverInfo.port } : undefined}
        />
        <main className={fullHeight ? 'flex min-h-0 flex-1 flex-col px-6 pt-4' : 'px-4 pt-3'}>
          {currentView === 'kanban' ? (
            <>
              <PlanningNotices sources={repos} selectedSourceId={effectiveSourceId} />
              <div className={fullHeight ? 'min-h-0 flex-1' : undefined}>
                <KanbanBoard
                  changes={changes}
                  ideas={ideas}
                  sources={sources}
                  loading={initialLoading}
                  error={changesError || ideasError}
                  onCardClick={(change) => setSelectedChangeId(change.id)}
                  onIdeaClick={setSelectedIdea}
                  selectedSourceId={effectiveSourceId}
                  onSourceChange={setSelectedSourceId}
                  showArchived={showArchived}
                  onOpenSettings={() => setSettingsOpen(true)}
                  onNewIdea={() => setIdeaCaptureOpen(true)}
                  searchedRoots={serverInfo?.mode === 'discovered' ? serverInfo.roots : undefined}
                />
              </div>
            </>
          ) : (
            <div className={fullHeight ? 'min-h-0 flex-1 pb-4' : undefined}>
              <Suspense fallback={null}>
                <SpecsView selectedSourceId={effectiveSourceId} specs={specs} loading={specsLoading && specs.length === 0} error={specsError} />
              </Suspense>
            </div>
          )}
        </main>
        <Footer version={serverInfo?.version} />
        <Suspense fallback={null}>
          {selectedChange && (
            <DetailModal
              // A new change is a new visit: it opens on its own first tab.
              key={selectedChange.id}
              change={selectedChange}
              repo={repoLabel}
              branch={branchOf(sources, selectedChange.sourceId)}
              onClose={() => setSelectedChangeId(null)}
            />
          )}
          {selectedIdea && (
            <IdeaDetailModal
              idea={selectedIdea}
              onClose={() => setSelectedIdea(null)}
              onDeleted={refetchIdeas}
              onEdit={(idea) => {
                setEditingIdea(idea);
                setIdeaCaptureOpen(true);
              }}
            />
          )}
        </Suspense>
        <SettingsModal
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          sourceListKey={settingsOpen ? JSON.stringify(sources.map(({ id, path }) => [id, path])) : undefined}
        />
        <IdeaCapture
          open={ideaCaptureOpen}
          onOpenChange={(open) => {
            setIdeaCaptureOpen(open);
            if (!open) {
              setEditingIdea(null);
            }
          }}
          idea={editingIdea}
          onSuccess={() => {
            refetchIdeas();
            setEditingIdea(null);
          }}
        />
      </div>
    </ErrorBoundary>
  );
}

export default App;
