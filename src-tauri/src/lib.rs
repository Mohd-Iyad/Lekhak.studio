mod backup;

use backup::{BackupInfo, PreparedBackup};
use std::path::PathBuf;
use tauri::{AppHandle, Manager};
use tauri_plugin_sql::{Migration, MigrationKind};

const DB_FILE: &str = "lekhakstudio.db";
const DB_URL: &str = "sqlite:lekhakstudio.db";

fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "initial_schema",
            sql: include_str!("../migrations/001_initial.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "matter_kind",
            sql: include_str!("../migrations/002_matter_kind.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "journal_entries",
            sql: include_str!("../migrations/003_journal_entries.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "section_recovery_drafts",
            sql: include_str!("../migrations/004_section_recovery_drafts.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

/// The directory tauri-plugin-sql resolves `sqlite:` URLs against.
fn base_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_config_dir().map_err(|e| e.to_string())
}

/// Reserves a destination for a new backup.
#[tauri::command]
fn backup_prepare(app: AppHandle, kind: String) -> Result<PreparedBackup, String> {
    backup::prepare(&base_dir(&app)?, &kind).map_err(|e| e.to_string())
}

/// Lists existing backups, newest first.
#[tauri::command]
fn backup_list(app: AppHandle) -> Result<Vec<BackupInfo>, String> {
    backup::list(&base_dir(&app)?).map_err(|e| e.to_string())
}

/// Deletes the oldest backups of a kind beyond `keep`.
#[tauri::command]
fn backup_prune(app: AppHandle, kind: String, keep: usize) -> Result<u32, String> {
    backup::prune(&base_dir(&app)?, &kind, keep).map_err(|e| e.to_string())
}

/// Deletes one backup file.
#[tauri::command]
fn backup_delete(app: AppHandle, kind: String, name: String) -> Result<(), String> {
    backup::delete(&base_dir(&app)?, &kind, &name).map_err(|e| e.to_string())
}

/// Replaces the live database with a backup. The frontend closes the database first.
#[tauri::command]
fn backup_restore(app: AppHandle, kind: String, name: String) -> Result<(), String> {
    backup::restore(&base_dir(&app)?, DB_FILE, &kind, &name).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(DB_URL, migrations())
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            backup_prepare,
            backup_list,
            backup_prune,
            backup_delete,
            backup_restore
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while building tauri application");
}
