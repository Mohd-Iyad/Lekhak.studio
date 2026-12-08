//! Runs the unit tests inside `src/backup.rs` without linking Tauri. On Windows a
//! Tauri test binary lacks the application manifest and cannot start
//! (STATUS_ENTRYPOINT_NOT_FOUND), so the library's own test target is disabled.

#[allow(dead_code)]
#[path = "../src/backup.rs"]
mod backup;
