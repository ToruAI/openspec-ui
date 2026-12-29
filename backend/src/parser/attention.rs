//! Why a change waits for a person, when its files last changed, and whether
//! two checkouts of a change hold the same files.
//!
//! All of it is derived from the change folder on every scan. Nothing is
//! stored, and nothing here knows whether an agent is running.

use super::contain::Root;
use super::{Artifact, ArtifactStatus, ChangeStatus, TaskStats};
use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::Hasher;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;
use walkdir::WalkDir;

/// Ordered: the earlier the kind, the sooner someone should look.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AttentionKind {
    /// OpenSpec cannot read the change.
    Unreadable,
    /// Tasks are checked while an artifact `apply` requires is not written.
    MissingArtifacts,
    /// Every task is checked; nobody has archived it.
    Review,
    /// Tasks are written and none is checked.
    Ready,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Attention {
    pub kind: AttentionKind,
    /// One line for a person or an agent, without the change name.
    pub reason: String,
}

fn join_words(words: &[String]) -> String {
    match words {
        [] => String::new(),
        [one] => one.clone(),
        [init @ .., last] => format!("{} and {}", init.join(", "), last),
    }
}

/// Artifacts `apply` needs that are neither written nor skipped.
pub fn missing_for_apply(artifacts: &[Artifact], apply_requires: &[String]) -> Vec<String> {
    apply_requires
        .iter()
        .filter(|id| {
            artifacts
                .iter()
                .find(|a| &a.id == *id)
                .is_some_and(|a| !matches!(a.status, ArtifactStatus::Done | ArtifactStatus::Skipped))
        })
        .cloned()
        .collect()
}

pub fn attention_for(
    status: ChangeStatus,
    task_stats: Option<&TaskStats>,
    artifacts: &[Artifact],
    apply_requires: &[String],
    error: Option<&str>,
) -> Option<Attention> {
    if status == ChangeStatus::Archived {
        return None;
    }
    if let Some(error) = error {
        return Some(Attention { kind: AttentionKind::Unreadable, reason: format!("OpenSpec cannot read it: {error}") });
    }
    let (done, total) = task_stats.map(|s| (s.done, s.total)).unwrap_or((0, 0));
    let missing = missing_for_apply(artifacts, apply_requires);
    match status {
        ChangeStatus::InProgress | ChangeStatus::Done if !missing.is_empty() => {
            let verb = if missing.len() == 1 { "is" } else { "are" };
            Some(Attention {
                kind: AttentionKind::MissingArtifacts,
                reason: format!("{done}/{total} tasks checked, but {} {verb} not written", join_words(&missing)),
            })
        }
        ChangeStatus::Done => Some(Attention {
            kind: AttentionKind::Review,
            reason: format!("{done}/{total} tasks checked, not verified. Review it, then archive"),
        }),
        // With something required still missing, the board keeps it in Planning.
        ChangeStatus::Todo if missing.is_empty() => Some(Attention {
            kind: AttentionKind::Ready,
            reason: format!("Planned, 0/{total} tasks checked. Waiting for a start"),
        }),
        _ => None,
    }
}

/// Regular files of a change, relative paths sorted. Symlinks are left out:
/// the board never reads through one that leaves the source.
fn change_files(change_path: &Path, root: &Root) -> Vec<(String, PathBuf)> {
    if root.contain(change_path).is_none() {
        return Vec::new();
    }
    let mut files: Vec<(String, PathBuf)> = WalkDir::new(change_path)
        .follow_links(false)
        .min_depth(1)
        .max_depth(8)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
        .filter_map(|e| {
            let rel = e.path().strip_prefix(change_path).ok()?.to_string_lossy().replace('\\', "/");
            Some((rel, e.path().to_path_buf()))
        })
        .collect();
    files.sort();
    files
}

fn newest(files: &[(String, PathBuf)]) -> Option<SystemTime> {
    files.iter().filter_map(|(_, p)| p.metadata().ok()?.modified().ok()).max()
}

/// Newest modification time among the change's files.
pub fn last_modified(change_path: &Path, root: &Root) -> Option<SystemTime> {
    newest(&change_files(change_path, root))
}

pub fn rfc3339(time: SystemTime) -> String {
    chrono::DateTime::<chrono::Utc>::from(time).to_rfc3339_opts(chrono::SecondsFormat::Secs, true)
}

/// Content hashes of files already read, by path, valid while size and time
/// stay the same. Comparing a worktree with its main checkout happens on every
/// read of the board; without this every file would be read again each time.
type Seen = HashMap<PathBuf, (u64, SystemTime, u64)>;
static HASHES: OnceLock<Mutex<Seen>> = OnceLock::new();
const MAX_HASHES: usize = 20_000;

fn content_hash(path: &Path, meta: &std::fs::Metadata) -> Option<u64> {
    let modified = meta.modified().ok()?;
    let cache = HASHES.get_or_init(Default::default);
    if let Some((len, time, hash)) = cache.lock().ok()?.get(path) {
        if *len == meta.len() && *time == modified {
            return Some(*hash);
        }
    }
    let mut file = std::fs::File::open(path).ok()?;
    let mut hasher = DefaultHasher::new();
    let mut chunk = [0u8; 64 * 1024];
    loop {
        let n = file.read(&mut chunk).ok()?;
        if n == 0 {
            break;
        }
        hasher.write(&chunk[..n]);
    }
    let hash = hasher.finish();
    let mut seen = cache.lock().ok()?;
    if seen.len() >= MAX_HASHES {
        seen.clear();
    }
    seen.insert(path.to_path_buf(), (meta.len(), modified, hash));
    Some(hash)
}

/// Whether the copy of a change in a worktree (`ours`) has moved on from the
/// main checkout's copy (`theirs`): it has a file the other lacks, or a file
/// that differs and was written later than its counterpart. Compared file by
/// file, so an edit to the proposal in the main checkout does not hide tasks
/// an agent checked in the worktree.
pub fn moved_on(ours: &Path, ours_root: &Root, theirs: &Path, theirs_root: &Root) -> bool {
    let main: HashMap<String, PathBuf> = change_files(theirs, theirs_root).into_iter().collect();
    change_files(ours, ours_root).into_iter().any(|(rel, path)| {
        let Some(other) = main.get(&rel) else {
            return true;
        };
        let (Ok(a), Ok(b)) = (path.metadata(), other.metadata()) else {
            return false;
        };
        let later = matches!((a.modified(), b.modified()), (Ok(x), Ok(y)) if x > y);
        later && (a.len() != b.len() || content_hash(&path, &a) != content_hash(other, &b))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn artifact(id: &str, status: ArtifactStatus) -> Artifact {
        Artifact { id: id.into(), output_path: format!("{id}.md"), status, requires: vec![], missing_deps: vec![] }
    }

    fn attention(status: ChangeStatus, done: usize, design: ArtifactStatus) -> Option<Attention> {
        let artifacts = [artifact("design", design), artifact("tasks", ArtifactStatus::Done)];
        let requires = ["design".to_string(), "tasks".to_string()];
        attention_for(status, Some(&TaskStats { total: 4, done }), &artifacts, &requires, None)
    }

    #[test]
    fn work_started_without_a_required_artifact_is_called_out() {
        let a = attention(ChangeStatus::InProgress, 1, ArtifactStatus::Ready).unwrap();
        assert_eq!(a.kind, AttentionKind::MissingArtifacts);
        assert_eq!(a.reason, "1/4 tasks checked, but design is not written");
        // all checked does not make it reviewable while the design is missing
        let a = attention(ChangeStatus::Done, 4, ArtifactStatus::Blocked).unwrap();
        assert_eq!(a.kind, AttentionKind::MissingArtifacts);
    }

    #[test]
    fn skipped_and_written_artifacts_hold_nothing_back() {
        assert_eq!(attention(ChangeStatus::InProgress, 1, ArtifactStatus::Skipped), None);
        assert_eq!(attention(ChangeStatus::Done, 4, ArtifactStatus::Done).unwrap().kind, AttentionKind::Review);
        assert_eq!(attention(ChangeStatus::Todo, 0, ArtifactStatus::Done).unwrap().kind, AttentionKind::Ready);
        // nothing checked and the design missing: the board keeps it in Planning
        assert_eq!(attention(ChangeStatus::Todo, 0, ArtifactStatus::Ready), None);
        assert_eq!(attention(ChangeStatus::Draft, 0, ArtifactStatus::Ready), None);
    }

    #[test]
    fn an_unreadable_change_comes_before_everything_and_archived_never_waits() {
        let a = attention_for(ChangeStatus::Draft, None, &[], &[], Some("unknown schema")).unwrap();
        assert_eq!((a.kind, a.reason.as_str()), (AttentionKind::Unreadable, "OpenSpec cannot read it: unknown schema"));
        assert_eq!(attention_for(ChangeStatus::Archived, None, &[], &[], Some("unknown schema")), None);
        assert!(AttentionKind::Unreadable < AttentionKind::MissingArtifacts);
        assert!(AttentionKind::MissingArtifacts < AttentionKind::Review && AttentionKind::Review < AttentionKind::Ready);
    }

    #[test]
    fn missing_names_read_as_a_sentence() {
        let artifacts = [artifact("design", ArtifactStatus::Ready), artifact("specs", ArtifactStatus::Ready)];
        let requires = ["design".to_string(), "specs".to_string(), "not-in-chain".to_string()];
        let a = attention_for(ChangeStatus::InProgress, Some(&TaskStats { total: 2, done: 1 }), &artifacts, &requires, None);
        assert_eq!(a.unwrap().reason, "1/2 tasks checked, but design and specs are not written");
    }
}
