//! Linked git worktrees of the repos on the board.
//!
//! Agents that work in parallel on one repo usually get a worktree each, often
//! in a hidden folder inside the repo or somewhere else on disk, where folder
//! scanning never looks. Git keeps the list in the main checkout:
//!
//! ```text
//! <repo>/.git/worktrees/<name>/gitdir   path of the worktree's `.git` file
//! <repo>/.git/worktrees/<name>/HEAD     `ref: refs/heads/<branch>` or a commit id
//! ```
//!
//! Those two files are all that is read outside `openspec/`. No git command is
//! run and nothing is written.

use crate::config::{Source, Worktree};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// More than this in one repo is not a board any more; the rest is ignored.
const MAX_PER_REPO: usize = 64;

#[derive(Debug, Clone, PartialEq)]
pub struct Linked {
    /// The worktree's OpenSpec directory.
    pub openspec: PathBuf,
    /// Branch name, or the short commit id of a detached HEAD.
    pub branch: String,
}

fn branch_of(head: &str) -> Option<String> {
    let head = head.trim();
    if let Some(reference) = head.strip_prefix("ref:") {
        let reference = reference.trim();
        let name = reference.strip_prefix("refs/heads/").unwrap_or(reference);
        return (!name.is_empty()).then(|| name.to_string());
    }
    let is_commit = head.len() >= 7 && head.chars().all(|c| c.is_ascii_hexdigit());
    is_commit.then(|| head[..7].to_string())
}

/// The repo folder and the OpenSpec directory's path inside it.
fn repo_of(openspec_dir: &Path) -> Option<(&Path, &Path)> {
    let repo = openspec_dir.parent()?;
    Some((repo, openspec_dir.strip_prefix(repo).ok()?))
}

/// Linked worktrees of the repo that holds `openspec_dir`, when that repo is a
/// main checkout and the worktree has the same OpenSpec directory.
pub fn linked_worktrees(openspec_dir: &Path) -> Vec<Linked> {
    let Some((repo, relative)) = repo_of(openspec_dir) else {
        return Vec::new();
    };
    // In a linked worktree `.git` is a file; only a main checkout lists others.
    let admin = repo.join(".git").join("worktrees");
    let Ok(entries) = std::fs::read_dir(&admin) else {
        return Vec::new();
    };
    let mut names: Vec<PathBuf> = entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
    names.sort();

    let mut seen = HashSet::new();
    names
        .into_iter()
        .take(MAX_PER_REPO)
        .filter_map(|entry| {
            let gitdir = std::fs::read_to_string(entry.join("gitdir")).ok()?;
            let branch = branch_of(&std::fs::read_to_string(entry.join("HEAD")).ok()?)?;
            let checkout = Path::new(gitdir.trim()).parent()?.to_path_buf();
            let openspec = checkout.join(relative).canonicalize().ok()?;
            let real = openspec.join("changes").is_dir() || openspec.join("specs").is_dir();
            (real && openspec != openspec_dir && seen.insert(openspec.clone())).then_some(Linked { openspec, branch })
        })
        .collect()
}

/// `sources` followed, after each main checkout, by its linked worktrees.
/// Worktree ids are `<repo>@<branch>`; `/` would split an id, so it becomes `-`.
pub fn expand(sources: Vec<Source>) -> Vec<Source> {
    let mut taken: HashSet<String> = sources.iter().map(|s| s.id.clone()).collect();
    let shown: HashSet<PathBuf> = sources.iter().filter_map(|s| s.path.canonicalize().ok()).collect();
    let mut out = Vec::with_capacity(sources.len());

    for source in sources {
        let linked = if source.valid && source.worktree.is_none() {
            source.path.canonicalize().map(|p| linked_worktrees(&p)).unwrap_or_default()
        } else {
            Vec::new()
        };
        let (of, main_path) = (source.id.clone(), source.path.clone());
        out.push(source);
        for wt in linked {
            // Already on the board as a source of its own (passed as a PATH).
            if shown.contains(&wt.openspec) {
                continue;
            }
            let base = format!("{of}@{}", wt.branch.replace('/', "-"));
            let mut id = base.clone();
            let mut n = 2;
            while !taken.insert(id.clone()) {
                id = format!("{base} {n}");
                n += 1;
            }
            out.push(Source {
                id: id.clone(),
                name: id,
                path: wt.openspec,
                valid: true,
                worktree: Some(Worktree { of: of.clone(), branch: wt.branch, main_path: main_path.clone() }),
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    /// A main checkout with `openspec/` and git's bookkeeping for worktrees,
    /// written by hand in the layout `git worktree add` produces.
    fn main_repo(base: &Path, name: &str) -> PathBuf {
        let repo = base.join(name);
        fs::create_dir_all(repo.join("openspec/changes")).unwrap();
        fs::create_dir_all(repo.join(".git/worktrees")).unwrap();
        repo
    }

    fn link(repo: &Path, name: &str, checkout: &Path, head: &str, with_openspec: bool) {
        if with_openspec {
            fs::create_dir_all(checkout.join("openspec/changes")).unwrap();
        } else {
            fs::create_dir_all(checkout).unwrap();
        }
        let admin = repo.join(".git/worktrees").join(name);
        fs::create_dir_all(&admin).unwrap();
        fs::write(checkout.join(".git"), format!("gitdir: {}\n", admin.display())).unwrap();
        fs::write(admin.join("gitdir"), format!("{}\n", checkout.join(".git").display())).unwrap();
        fs::write(admin.join("HEAD"), format!("{head}\n")).unwrap();
    }

    fn source(repo: &Path, id: &str) -> Source {
        Source { id: id.into(), name: id.into(), path: repo.join("openspec"), valid: true, worktree: None }
    }

    #[test]
    fn finds_worktrees_anywhere_including_hidden_folders() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().canonicalize().unwrap();
        let repo = main_repo(&base, "shop");
        link(&repo, "a", &repo.join(".claude/worktrees/a"), "ref: refs/heads/agent/wishlist", true);
        link(&repo, "b", &base.join("elsewhere/b"), "0123456789abcdef0123456789abcdef01234567", true);
        link(&repo, "c", &base.join("no-openspec"), "ref: refs/heads/docs", false);
        // git leaves the entry behind when the folder is deleted by hand
        link(&repo, "gone", &base.join("gone"), "ref: refs/heads/gone", true);
        fs::remove_dir_all(base.join("gone")).unwrap();

        let found = linked_worktrees(&repo.join("openspec"));
        assert_eq!(
            found,
            vec![
                Linked { openspec: repo.join(".claude/worktrees/a/openspec"), branch: "agent/wishlist".into() },
                Linked { openspec: base.join("elsewhere/b/openspec"), branch: "0123456".into() },
            ]
        );
    }

    #[test]
    fn expand_puts_worktrees_after_their_repo_with_unique_ids() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().canonicalize().unwrap();
        let shop = main_repo(&base, "shop");
        let api = main_repo(&base, "api");
        link(&shop, "a", &base.join("wt/a"), "ref: refs/heads/agent/x", true);
        link(&shop, "b", &base.join("wt/b"), "ref: refs/heads/agent-x", true);

        let out = expand(vec![source(&shop, "shop"), source(&api, "api")]);
        let ids: Vec<&str> = out.iter().map(|s| s.id.as_str()).collect();
        assert_eq!(ids, vec!["shop", "shop@agent-x", "shop@agent-x 2", "api"]);
        let wt = out[1].worktree.as_ref().unwrap();
        assert_eq!((wt.of.as_str(), wt.branch.as_str()), ("shop", "agent/x"));
        assert_eq!(wt.main_path, shop.join("openspec"));
        assert!(out.iter().all(|s| !s.id.contains('/')));
    }

    #[test]
    fn a_worktree_already_on_the_board_is_not_added_twice() {
        let tmp = tempfile::tempdir().unwrap();
        let base = tmp.path().canonicalize().unwrap();
        let shop = main_repo(&base, "shop");
        link(&shop, "a", &base.join("wt/a"), "ref: refs/heads/x", true);

        let out = expand(vec![source(&shop, "shop"), source(&base.join("wt/a"), "a")]);
        assert_eq!(out.len(), 2);
        // and a worktree given on its own lists nothing: its `.git` is a file
        assert!(linked_worktrees(&base.join("wt/a/openspec")).is_empty());
    }
}
