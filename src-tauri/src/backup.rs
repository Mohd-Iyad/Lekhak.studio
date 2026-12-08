//! Local backup files: where they live, how they are listed and pruned, and how
//! one safely replaces the live database. The copy itself is made by SQLite
//! (`VACUUM INTO`) and validated from the frontend before it is trusted.

use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Serialize;

/// SQLite's fixed file header.
const SQLITE_MAGIC: &[u8; 16] = b"SQLite format 3\0";
const KINDS: [&str; 3] = ["auto", "manual", "safety"];

#[derive(Debug, thiserror::Error)]
pub enum BackupError {
    #[error("Unknown backup type: {0}")]
    UnknownKind(String),
    #[error("Invalid backup file name: {0}")]
    InvalidName(String),
    #[error("Backup file not found: {0}")]
    NotFound(String),
    #[error("{0} is not a valid database file")]
    NotADatabase(String),
    #[error("File operation failed: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Serialize, Clone, PartialEq)]
pub struct BackupInfo {
    pub kind: String,
    pub name: String,
    pub size: u64,
    pub created_ms: u64,
    /// Path relative to the app directory, usable in a `sqlite:` connection URL.
    pub relative: String,
}

#[derive(Debug, Serialize)]
pub struct PreparedBackup {
    pub kind: String,
    pub name: String,
    pub path: String,
    pub relative: String,
}

fn check_kind(kind: &str) -> Result<(), BackupError> {
    if KINDS.contains(&kind) {
        Ok(())
    } else {
        Err(BackupError::UnknownKind(kind.to_string()))
    }
}

/// Accepts only plain generated names, so a caller can never reach outside the backup folder.
fn check_name(name: &str) -> Result<(), BackupError> {
    let valid = name.ends_with(".db")
        && name.len() > 3
        && name.len() <= 64
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
        && !name.contains("..");
    if valid {
        Ok(())
    } else {
        Err(BackupError::InvalidName(name.to_string()))
    }
}

fn kind_dir(base: &Path, kind: &str) -> PathBuf {
    base.join("backups").join(kind)
}

fn relative(kind: &str, name: &str) -> String {
    format!("backups/{kind}/{name}")
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Creates the destination folder and picks an unused file name.
pub fn prepare(base: &Path, kind: &str) -> Result<PreparedBackup, BackupError> {
    check_kind(kind)?;
    let dir = kind_dir(base, kind);
    fs::create_dir_all(&dir)?;
    let mut stamp = now_ms();
    while dir.join(format!("backup-{stamp}.db")).exists() {
        stamp += 1;
    }
    let name = format!("backup-{stamp}.db");
    Ok(PreparedBackup {
        kind: kind.to_string(),
        path: dir.join(&name).to_string_lossy().into_owned(),
        relative: relative(kind, &name),
        name,
    })
}

/// Lists every backup, newest first.
pub fn list(base: &Path) -> Result<Vec<BackupInfo>, BackupError> {
    let mut out = Vec::new();
    for kind in KINDS {
        let dir = kind_dir(base, kind);
        if !dir.exists() {
            continue;
        }
        for entry in fs::read_dir(dir)? {
            let entry = entry?;
            let name = entry.file_name().to_string_lossy().into_owned();
            if check_name(&name).is_err() {
                continue;
            }
            let meta = entry.metadata()?;
            let created_ms = name
                .trim_start_matches("backup-")
                .trim_end_matches(".db")
                .parse()
                .unwrap_or(0);
            out.push(BackupInfo {
                kind: kind.to_string(),
                relative: relative(kind, &name),
                name,
                size: meta.len(),
                created_ms,
            });
        }
    }
    out.sort_by(|a, b| b.created_ms.cmp(&a.created_ms));
    Ok(out)
}

/// Removes the oldest backups of a kind beyond `keep`.
pub fn prune(base: &Path, kind: &str, keep: usize) -> Result<u32, BackupError> {
    check_kind(kind)?;
    let mut removed = 0;
    let of_kind = list(base)?.into_iter().filter(|b| b.kind == kind);
    for old in of_kind.skip(keep) {
        fs::remove_file(kind_dir(base, kind).join(&old.name))?;
        removed += 1;
    }
    Ok(removed)
}

pub fn delete(base: &Path, kind: &str, name: &str) -> Result<(), BackupError> {
    check_kind(kind)?;
    check_name(name)?;
    let path = kind_dir(base, kind).join(name);
    if path.exists() {
        fs::remove_file(path)?;
    }
    Ok(())
}

fn require_sqlite(path: &Path, label: &str) -> Result<(), BackupError> {
    let mut header = [0u8; 16];
    File::open(path)?
        .read_exact(&mut header)
        .map_err(|_| BackupError::NotADatabase(label.to_string()))?;
    if &header == SQLITE_MAGIC {
        Ok(())
    } else {
        Err(BackupError::NotADatabase(label.to_string()))
    }
}

/// Windows can hold a file briefly after the last connection closes.
fn with_retry<T>(mut op: impl FnMut() -> std::io::Result<T>) -> std::io::Result<T> {
    let mut attempts = 0;
    loop {
        match op() {
            Ok(v) => return Ok(v),
            Err(e) if e.kind() == std::io::ErrorKind::PermissionDenied && attempts < 30 => {
                attempts += 1;
                sleep(Duration::from_millis(100));
            }
            Err(e) => return Err(e),
        }
    }
}

/// Replaces the live database with a backup. The database must already be
/// closed. The backup is fully copied and flushed beside the target before the
/// final rename, so a failure part way through leaves the live database intact.
pub fn restore(base: &Path, db_file: &str, kind: &str, name: &str) -> Result<(), BackupError> {
    check_kind(kind)?;
    check_name(name)?;
    let source = kind_dir(base, kind).join(name);
    if !source.exists() {
        return Err(BackupError::NotFound(name.to_string()));
    }
    require_sqlite(&source, name)?;

    let target = base.join(db_file);
    let staged = base.join(format!("{db_file}.restoring"));
    {
        let bytes = fs::read(&source)?;
        let mut out = File::create(&staged)?;
        out.write_all(&bytes)?;
        out.sync_all()?;
    }
    require_sqlite(&staged, "staged restore")?;

    with_retry(|| fs::rename(&staged, &target))?;
    for suffix in ["-wal", "-shm"] {
        let side = base.join(format!("{db_file}{suffix}"));
        if side.exists() {
            with_retry(|| fs::remove_file(&side))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("lekhak-backup-{tag}-{}", now_ms()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fake_db(body: &str) -> Vec<u8> {
        let mut v = SQLITE_MAGIC.to_vec();
        v.extend_from_slice(body.as_bytes());
        v
    }

    #[test]
    fn rejects_names_that_could_leave_the_folder() {
        for bad in ["../x.db", "..\\x.db", "a/b.db", "x.txt", "..db", "C:evil.db", ".db"] {
            assert!(check_name(bad).is_err(), "{bad} should be rejected");
        }
        assert!(check_name("backup-1234.db").is_ok());
    }

    #[test]
    fn restore_replaces_database_and_clears_wal_files() {
        let base = temp("restore");
        let p = prepare(&base, "manual").unwrap();
        fs::write(&p.path, fake_db("restored")).unwrap();
        fs::write(base.join("app.db"), fake_db("live")).unwrap();
        fs::write(base.join("app.db-wal"), b"stale").unwrap();

        restore(&base, "app.db", "manual", &p.name).unwrap();

        assert_eq!(fs::read(base.join("app.db")).unwrap(), fake_db("restored"));
        assert!(!base.join("app.db-wal").exists());
        assert!(!base.join("app.db.restoring").exists());
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn restore_refuses_a_non_database_and_keeps_the_live_file() {
        let base = temp("corrupt");
        let p = prepare(&base, "manual").unwrap();
        fs::write(&p.path, b"this is not a database file").unwrap();
        fs::write(base.join("app.db"), fake_db("live")).unwrap();

        assert!(restore(&base, "app.db", "manual", &p.name).is_err());
        assert_eq!(fs::read(base.join("app.db")).unwrap(), fake_db("live"));
        fs::remove_dir_all(base).unwrap();
    }

    #[test]
    fn prune_keeps_only_the_newest() {
        let base = temp("prune");
        let dir = kind_dir(&base, "auto");
        fs::create_dir_all(&dir).unwrap();
        for stamp in [100, 200, 300] {
            fs::write(dir.join(format!("backup-{stamp}.db")), fake_db("x")).unwrap();
        }
        assert_eq!(prune(&base, "auto", 2).unwrap(), 1);
        assert!(!dir.join("backup-100.db").exists());
        assert!(dir.join("backup-300.db").exists());
        fs::remove_dir_all(base).unwrap();
    }
}
