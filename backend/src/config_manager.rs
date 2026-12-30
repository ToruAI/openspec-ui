use crate::config::{resolve_path, resolve_sources, Config, Source, SourceConfig};
use crate::discovery;
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicU16, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};
use tokio::sync::{broadcast, RwLock};

#[derive(Clone)]
pub struct AppState {
    inner: Arc<RwLock<AppStateInner>>,
    pub config_manager: Arc<ConfigManager>,
    pub update_tx: broadcast::Sender<()>,
}

struct AppStateInner {
    /// Sources from the config file or the folder scan.
    base: Vec<Source>,
    /// `base` plus the linked git worktrees of each, when they are shown.
    sources: Vec<Source>,
    worktrees: bool,
    config_update_tx: broadcast::Sender<()>,
}

impl AppStateInner {
    /// Take a new project list, look for its worktrees, then restart the file
    /// watcher and tell the clients.
    fn replace_sources(&mut self, base: Vec<Source>, update_tx: &broadcast::Sender<()>) {
        self.sources = if self.worktrees { crate::worktrees::expand(base.clone()) } else { base.clone() };
        self.base = base;
        let _ = self.config_update_tx.send(());
        let _ = update_tx.send(());
    }
}

impl AppState {
    pub fn new(
        sources: Vec<Source>,
        config_manager: Arc<ConfigManager>,
        update_tx: broadcast::Sender<()>,
        config_update_tx: broadcast::Sender<()>,
    ) -> Self {
        Self {
            inner: Arc::new(RwLock::new(AppStateInner {
                base: sources.clone(),
                sources,
                worktrees: false,
                config_update_tx,
            })),
            config_manager,
            update_tx,
        }
    }

    pub async fn get_sources(&self) -> Vec<Source> {
        self.inner.read().await.sources.clone()
    }

    pub async fn update_sources(&self, sources: Vec<Source>) {
        let mut inner = self.inner.write().await;
        inner.replace_sources(sources, &self.update_tx);
    }

    pub fn spawn_rescan(&self, depth: usize, interval: Duration) {
        if interval.is_zero() || !matches!(self.config_manager.mode, Mode::Discovered { .. }) {
            return;
        }
        let state = self.clone();
        tokio::spawn(async move {
            loop {
                // Startup already scanned. Wait after each pass so slow scans never overlap.
                tokio::time::sleep(interval).await;
                if state.config_manager.session.lock().unwrap().edited {
                    break;
                }
                let manager = state.config_manager.clone();
                match tokio::task::spawn_blocking(move || manager.rescan(depth)).await {
                    Ok(Some((configs, sources))) => state.apply_discovery(configs, sources).await,
                    Ok(None) => {}
                    Err(err) => tracing::warn!("Project search failed: {err}"),
                }
            }
        });
    }

    async fn apply_discovery(&self, configs: Vec<SourceConfig>, sources: Vec<Source>) {
        let mut inner = self.inner.write().await;
        let mut session = self.config_manager.session.lock().unwrap();
        // A Settings save can race with the filesystem walk. It always wins.
        if !session.edited {
            session.sources = configs;
            inner.replace_sources(sources, &self.update_tx);
        }
    }

    /// Show linked git worktrees of every source from now on.
    pub async fn show_worktrees(&self) {
        self.inner.write().await.worktrees = true;
        self.refresh_worktrees().await;
    }

    /// Look for worktrees again. True when the list of sources changed, so
    /// the caller can restart the file watcher and tell the clients.
    pub async fn refresh_worktrees(&self) -> bool {
        let (enabled, base) = {
            let inner = self.inner.read().await;
            (inner.worktrees, inner.base.clone())
        };
        if !enabled {
            return false;
        }
        let expanded = crate::worktrees::expand(base.clone());
        let mut inner = self.inner.write().await;
        // The project list was replaced while we looked: that update already
        // looked for worktrees itself, and ours is about the old list.
        if inner.base != base || !inner.worktrees || inner.sources == expanded {
            return false;
        }
        inner.sources = expanded;
        true
    }

    pub async fn config_manager(&self) -> Arc<ConfigManager> {
        self.config_manager.clone()
    }
}

/// Where the list of sources comes from.
#[derive(Debug, Clone, PartialEq)]
pub enum Mode {
    /// An explicit config file. Edits from the UI are written back to it.
    File { path: PathBuf },
    /// Found by scanning folders. Edits from the UI live in memory only, so a
    /// zero-config run never writes files the user did not ask for.
    Discovered { roots: Vec<PathBuf> },
}

#[derive(Default)]
struct Session {
    sources: Vec<SourceConfig>,
    edited: bool,
}

pub struct ConfigManager {
    mode: Mode,
    /// The current list in `Discovered` mode (unused in `File` mode).
    session: Mutex<Session>,
    /// The port actually bound, set once the server is listening.
    port: AtomicU16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfigResponse {
    pub sources: Vec<SourceConfig>,
    /// The port the server is listening on.
    pub port: u16,
    /// `"file"` or `"discovered"`.
    pub mode: &'static str,
    /// The config file edits are saved to (`file` mode only).
    pub config_path: Option<String>,
    /// Folders that were scanned (`discovered` mode only).
    pub roots: Vec<String>,
    /// Whether edits survive a restart.
    pub persistent: bool,
    /// Whether this client may change the sources: only a browser on the
    /// machine the server runs on may (set per request by the handler).
    pub sources_editable: bool,
}

impl ConfigManager {
    pub fn from_file(config_path: PathBuf) -> Self {
        Self {
            mode: Mode::File { path: config_path },
            session: Mutex::default(),
            port: AtomicU16::new(0),
        }
    }

    pub fn discovered(roots: Vec<PathBuf>, sources: Vec<SourceConfig>) -> Self {
        Self {
            mode: Mode::Discovered { roots },
            session: Mutex::new(Session { sources, edited: false }),
            port: AtomicU16::new(0),
        }
    }

    pub fn set_port(&self, port: u16) {
        self.port.store(port, Ordering::Relaxed);
    }

    /// Relative source paths resolve against this folder.
    fn base_path(&self) -> PathBuf {
        match &self.mode {
            Mode::File { path } => path
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .map(Path::to_path_buf)
                .unwrap_or_else(|| PathBuf::from(".")),
            Mode::Discovered { .. } => PathBuf::from("."),
        }
    }

    fn current_sources(&self) -> Result<Vec<SourceConfig>, anyhow::Error> {
        match &self.mode {
            Mode::File { path } => Ok(Config::load(path)?.sources),
            Mode::Discovered { .. } => Ok(self.session.lock().unwrap().sources.clone()),
        }
    }

    fn rescan(&self, depth: usize) -> Option<(Vec<SourceConfig>, Vec<Source>)> {
        let Mode::Discovered { roots } = &self.mode else {
            return None;
        };
        let previous = {
            let session = self.session.lock().unwrap();
            if session.edited {
                return None;
            }
            session.sources.clone()
        };
        let configs = discovery::rediscover(roots, depth, &previous)?;
        let sources = resolve_sources(&configs, &self.base_path());
        // A newly discovered project may already have disappeared.
        sources.iter().all(|s| s.valid).then_some((configs, sources))
    }

    pub fn load_sources(&self) -> Result<Vec<Source>, anyhow::Error> {
        Ok(resolve_sources(&self.current_sources()?, &self.base_path()))
    }

    pub fn get_config_response(&self) -> Result<ConfigResponse, anyhow::Error> {
        let sources = self.current_sources()?;
        let port = self.port.load(Ordering::Relaxed);
        Ok(match &self.mode {
            Mode::File { path } => ConfigResponse {
                sources,
                port,
                mode: "file",
                config_path: Some(path.display().to_string()),
                roots: Vec::new(),
                persistent: true,
                sources_editable: true,
            },
            Mode::Discovered { roots } => ConfigResponse {
                sources,
                port,
                mode: "discovered",
                config_path: None,
                roots: roots.iter().map(|r| r.display().to_string()).collect(),
                persistent: false,
                sources_editable: true,
            },
        })
    }

    /// Validates sources and returns (valid_sources, warnings).
    /// Invalid sources are filtered out with warnings instead of failing the entire request.
    /// A repo folder that contains `openspec/` is accepted and pointed at that folder.
    pub fn validate_sources(&self, sources: &[SourceConfig]) -> (Vec<SourceConfig>, Vec<String>) {
        let base_path = self.base_path();

        let mut valid = Vec::new();
        let mut warnings = Vec::new();

        for source in sources {
            let path = resolve_path(&source.path, &base_path);

            if !path.exists() {
                warnings.push(format!("Skipping '{}': path does not exist: {}", source.name, source.path));
                continue;
            }
            if !path.is_dir() {
                warnings.push(format!("Skipping '{}': path is not a directory: {}", source.name, source.path));
                continue;
            }
            let looks_like_openspec = path.join("changes").is_dir() || path.join("specs").is_dir();
            let mut source = source.clone();
            if !looks_like_openspec && path.join("openspec").is_dir() {
                source.path = format!("{}/openspec", source.path.trim_end_matches(['/', '\\']));
            }
            valid.push(source);
        }

        (valid, warnings)
    }

    pub fn save_sources(&self, sources: &[SourceConfig]) -> Result<(), anyhow::Error> {
        match &self.mode {
            Mode::File { path } => {
                // Load existing config to preserve other fields (like port)
                let mut config = Config::load(path)?;
                config.sources = sources.to_vec();
                let content = serde_json::to_string_pretty(&config)?;
                std::fs::write(path, content)?;
            }
            Mode::Discovered { .. } => {
                *self.session.lock().unwrap() = Session { sources: sources.to_vec(), edited: true };
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn src(name: &str, path: &Path) -> SourceConfig {
        SourceConfig {
            name: name.into(),
            path: path.display().to_string(),
        }
    }

    fn board(manager: ConfigManager) -> (AppState, broadcast::Receiver<()>, broadcast::Receiver<()>) {
        let (updates, browser) = broadcast::channel(4);
        let (restart, watcher) = broadcast::channel(4);
        let state = AppState::new(manager.load_sources().unwrap(), Arc::new(manager), updates, restart);
        (state, browser, watcher)
    }

    #[tokio::test]
    async fn rescan_updates_the_board_and_watcher_only_on_changes() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let (state, mut browser, mut watcher) = board(ConfigManager::discovered(vec![root.clone()], vec![]));
        fs::create_dir_all(root.join("group/deep/openspec/specs")).unwrap();
        fs::create_dir_all(root.join("api/openspec/changes")).unwrap();
        state.spawn_rescan(1, Duration::from_millis(10));

        for expected in [vec!["api"], vec![]] {
            tokio::time::timeout(Duration::from_secs(5), browser.recv()).await.unwrap().unwrap();
            watcher.try_recv().unwrap();
            let sources = state.get_sources().await;
            assert_eq!(sources.iter().map(|s| s.id.as_str()).collect::<Vec<_>>(), expected);
            let config = state.config_manager.get_config_response().unwrap();
            assert_eq!(config.sources.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), expected);
            assert!(state.config_manager.rescan(1).is_none());
            assert!(browser.is_empty() && watcher.is_empty());
            if !expected.is_empty() {
                fs::remove_dir_all(root.join("api")).unwrap();
            }
        }
    }

    #[tokio::test]
    async fn a_new_project_keeps_the_worktrees_on_the_board() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        // Outside the searched folder: only the repo's own list leads to it.
        let (shop, checkout) = (root.join("code/shop"), root.join("elsewhere"));
        let admin = shop.join(".git/worktrees/fix");
        for dir in [&admin, &shop.join("openspec/specs"), &checkout.join("openspec/specs")] {
            fs::create_dir_all(dir).unwrap();
        }
        fs::write(admin.join("gitdir"), checkout.join(".git").display().to_string()).unwrap();
        fs::write(admin.join("HEAD"), "ref: refs/heads/fix").unwrap();
        fs::write(checkout.join(".git"), format!("gitdir: {}", admin.display())).unwrap();

        let roots = vec![root.join("code")];
        let found = discovery::discover(&roots, 3).sources;
        let (state, _browser, _watcher) = board(ConfigManager::discovered(roots, found));
        state.show_worktrees().await;
        fs::create_dir_all(root.join("code/api/openspec/specs")).unwrap();
        let (configs, sources) = state.config_manager.rescan(3).unwrap();
        state.apply_discovery(configs, sources).await;

        let ids: Vec<String> = state.get_sources().await.into_iter().map(|s| s.id).collect();
        assert_eq!(ids, ["api", "shop", "shop@fix"]);
        assert!(!state.refresh_worktrees().await, "the next worktree pass has nothing to undo");
        assert!(state.config_manager.rescan(3).is_none(), "worktrees are not a changed project list");
    }

    #[tokio::test]
    async fn settings_save_wins_even_during_a_scan() {
        let tmp = tempfile::tempdir().unwrap();
        let (state, browser, watcher) = board(ConfigManager::discovered(vec![tmp.path().canonicalize().unwrap()], vec![]));
        fs::create_dir_all(tmp.path().join("api/openspec/specs")).unwrap();
        let (configs, sources) = state.config_manager.rescan(3).unwrap();
        state.config_manager.save_sources(&[]).unwrap();
        state.apply_discovery(configs, sources).await;
        assert!(state.get_sources().await.is_empty());
        assert!(state.config_manager.load_sources().unwrap().is_empty());
        assert!(state.config_manager.rescan(3).is_none());
        assert!(browser.is_empty() && watcher.is_empty());
    }

    #[test]
    fn unavailable_root_keeps_the_last_list_until_recovery() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap().join("workspace");
        fs::create_dir_all(root.join("api/openspec/specs")).unwrap();
        let roots = vec![root.clone()];
        let initial = discovery::discover(&roots, 3).sources;
        let manager = ConfigManager::discovered(roots, initial);
        fs::remove_dir_all(&root).unwrap();
        assert!(manager.rescan(3).is_none());
        assert_eq!(manager.get_config_response().unwrap().sources.len(), 1);
        fs::create_dir(&root).unwrap();
        assert!(manager.rescan(3).unwrap().0.is_empty());
    }

    #[test]
    fn discovered_mode_keeps_edits_in_memory() {
        let tmp = tempfile::tempdir().unwrap();
        let a = tmp.path().join("a/openspec");
        fs::create_dir_all(a.join("changes")).unwrap();
        let cm = ConfigManager::discovered(vec![tmp.path().into()], vec![src("a", &a)]);
        cm.save_sources(&[]).unwrap();
        assert!(cm.load_sources().unwrap().is_empty());
        let resp = cm.get_config_response().unwrap();
        assert_eq!(resp.mode, "discovered");
        assert!(!resp.persistent);
        // nothing was written into the scanned folder
        let entries: Vec<_> = fs::read_dir(tmp.path()).unwrap().collect();
        assert_eq!(entries.len(), 1);
    }

    #[test]
    fn file_mode_writes_back_and_keeps_port() {
        let tmp = tempfile::tempdir().unwrap();
        let file = tmp.path().join("openspec-ui.json");
        fs::write(&file, r#"{"sources":[],"port":4100}"#).unwrap();
        let repo = tmp.path().join("api");
        fs::create_dir_all(repo.join("openspec/specs")).unwrap();

        let cm = ConfigManager::from_file(file.clone());
        assert!(cm.rescan(3).is_none());
        let (valid, warnings) = cm.validate_sources(&[src("api", &repo), src("gone", &tmp.path().join("nope"))]);
        assert_eq!(warnings.len(), 1);
        // a repo folder is pointed at its openspec/ dir
        assert!(valid[0].path.ends_with("api/openspec"));
        cm.save_sources(&valid).unwrap();

        let written: Config = serde_json::from_str(&fs::read_to_string(&file).unwrap()).unwrap();
        assert_eq!(written.port, Some(4100));
        assert_eq!(written.sources.len(), 1);
        assert_eq!(cm.get_config_response().unwrap().mode, "file");
    }
}
