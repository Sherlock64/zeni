mod accounts;
mod attachments;
mod backup;
mod budget;
mod builds;
mod categories;
mod categorize;
mod clock;
mod commands;
mod crypto;
mod csv_import;
mod csv_layouts;
mod db;
#[cfg(test)]
mod import_acceptance_tests;
mod imports;
mod jobs;
mod keyring;
mod ledger;
mod lines;
mod money;
mod nicknames;
mod ofx;
mod ollama;
mod overlay;
mod receipts;
mod release_notes;
mod review;
mod security;
mod spending;
mod startup;
#[cfg(test)]
mod testkit;
mod transactions;
mod transfers;
mod types;
mod updates;
mod version;

use tauri::Manager;

use types::{AppState, Startup, StartupProblem, SystemClock};

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let prepared = match app.path().app_data_dir() {
                Ok(dir) => {
                    tauri::async_runtime::block_on(startup::prepare(&db::data_dir(dir), false))
                }
                Err(error) => Err(StartupProblem::Failed(format!(
                    "Couldn't find Zeni's data folder: {error}"
                ))),
            };
            let (db, blocked) = startup::outcome(prepared);
            if let Err(error) = &db {
                eprintln!("{error}");
            }
            let ready = db.is_ok();
            app.manage(AppState {
                db: std::sync::RwLock::new(db),
                session: Default::default(),
                backup: Default::default(),
                pending_import: Default::default(),
                jobs: Default::default(),
                clock: Box::new(SystemClock),
            });
            app.manage(Startup(std::sync::Mutex::new(blocked)));
            if ready {
                spawn_ready_tasks(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::security_status,
            commands::complete_setup,
            commands::unlock,
            commands::recover,
            commands::reset_security,
            commands::regenerate_recovery_codes,
            commands::list_accounts,
            commands::add_account,
            commands::update_account,
            commands::account_delete_counts,
            commands::delete_account,
            commands::reveal_account_numbers,
            commands::import_file,
            commands::choose_import_account,
            commands::preview_csv_mapping,
            commands::save_csv_layout,
            commands::commit_import,
            commands::cancel_import,
            commands::list_csv_layouts,
            commands::update_csv_layout,
            commands::delete_csv_layout,
            commands::list_imports,
            commands::revert_import,
            commands::list_transactions,
            commands::backup_settings,
            commands::choose_backup_folder,
            commands::set_backup_retention,
            commands::back_up_now,
            commands::list_backups,
            commands::pick_restore_file,
            commands::restore_backup,
            commands::undo_restore,
            commands::list_nicknames,
            commands::save_nickname_rule,
            commands::count_rule_matches,
            commands::update_nickname,
            commands::delete_nickname,
            commands::update_nickname_rule,
            commands::delete_nickname_rule,
            commands::nickname_settings,
            commands::set_nickname_stale_days,
            commands::transfer_settings,
            commands::set_transfer_settings,
            commands::start_transfer_scan,
            commands::list_transfer_links,
            commands::link_transfer,
            commands::link_transfer_rows,
            commands::unlink_transfer,
            commands::budget_month,
            commands::add_bill,
            commands::update_bill,
            commands::delete_bill,
            commands::set_planned_amount,
            commands::list_categories,
            commands::add_category,
            commands::update_category,
            commands::reorder_categories,
            commands::delete_category,
            commands::set_transaction_category,
            commands::list_attachments,
            commands::attach_files,
            commands::remove_attachment,
            commands::read_attachment,
            commands::open_attachment,
            commands::list_transaction_lines,
            commands::save_transaction_lines,
            commands::set_transactions_category,
            commands::ollama_settings,
            commands::set_ollama_port,
            commands::set_base_model,
            commands::set_receipt_model,
            commands::read_receipt_page,
            commands::set_auto_categorize,
            commands::set_examples_per_category,
            commands::set_allow_over_window,
            commands::ollama_status,
            commands::start_model_download,
            commands::start_categorize,
            commands::review_groups,
            commands::unreviewed_count,
            commands::mark_reviewed,
            commands::list_builds,
            commands::build_preview,
            commands::start_build,
            commands::activate_build,
            commands::delete_build,
            commands::spending_summary,
            commands::job_status,
            commands::cancel_job,
            commands::clear_job_outcome,
            commands::startup_status,
            commands::continue_startup,
            commands::update_status,
            commands::check_for_updates,
            commands::dismiss_update,
            commands::set_update_checks,
            commands::release_notes,
            commands::acknowledge_release_notes
        ])
        .build(tauri::generate_context!())
        .expect("error while running Zeni")
        .run(|handle, event| {
            if let (tauri::RunEvent::Exit, Some(state)) = (event, handle.try_state::<AppState>()) {
                jobs::cancel(&state.jobs);
            }
        });
}

fn spawn_ready_tasks(handle: &tauri::AppHandle) {
    let backup_handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        backup::daily_backup(&backup_handle.state::<AppState>()).await;
    });
    let update_handle = handle.clone();
    tauri::async_runtime::spawn(async move {
        updates::launch_check(&update_handle.state::<AppState>()).await;
    });
}
