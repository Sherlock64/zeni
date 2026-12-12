use std::collections::HashSet;

use serde_json::{Value, json};
use sqlx::SqlitePool;

use crate::categorize::{system_prompt, user_prompt};
use crate::ollama::{self, OllamaClient};
use crate::types::{
    AppError, AppState, BuildPlan, BuildPreview, BuildRequest, JobKind, JobOutcome, JobStatus,
    LedgerFilter, LedgerOrder, ModelBuild, Ollama, OllamaSettings, PromptCategory, PromptRow,
    SetBy,
};
use crate::{jobs, ledger, security};

fn gone() -> AppError {
    AppError::NotFound("That build no longer exists.".into())
}

pub async fn list(state: &AppState) -> Result<Vec<ModelBuild>, AppError> {
    let rows: Vec<(i64, String, String, String, u32, bool, bool)> = sqlx::query_as(
        "SELECT id, name, base_model, created_at, example_count, active, out_of_date \
         FROM model_builds ORDER BY id DESC",
    )
    .fetch_all(&security::pool(state)?)
    .await?;
    Ok(rows
        .into_iter()
        .map(
            |(id, name, base_model, created_at, example_count, active, out_of_date)| ModelBuild {
                id,
                name,
                base_model,
                created_at,
                example_count,
                active,
                out_of_date,
            },
        )
        .collect())
}

async fn examples(
    pool: &SqlitePool,
    per_category: u32,
) -> Result<Vec<(PromptRow, String)>, AppError> {
    let filter = LedgerFilter {
        reviewed: Some(true),
        ..LedgerFilter::default()
    };
    let rows = ledger::rows(
        &mut *pool.acquire().await?,
        &filter,
        LedgerOrder::CategoryNewestFirst,
        None,
    )
    .await?;
    let mut picked = Vec::new();
    let mut rows = rows
        .into_iter()
        .filter(|row| row.transaction.set_by != Some(SetBy::Transfer))
        .peekable();
    while let Some(first) = rows.next() {
        let category_id = first.transaction.category_id;
        let mut group = vec![first];
        while let Some(row) = rows.next_if(|row| row.transaction.category_id == category_id) {
            group.push(row);
        }
        let mut seen = HashSet::new();
        let (mut firsts, mut repeats) = (Vec::new(), Vec::new());
        for row in group {
            let category = row.transaction.category.clone().unwrap_or_default();
            let example = ledger::prompt_row(row);
            let key = example
                .nickname
                .as_deref()
                .unwrap_or(&example.description)
                .to_lowercase();
            if seen.insert(key) {
                firsts.push((example, category));
            } else {
                repeats.push((example, category));
            }
        }
        picked.extend(
            firsts
                .into_iter()
                .chain(repeats)
                .take(per_category as usize),
        );
    }
    Ok(picked)
}

fn message_cost(content: &str) -> u64 {
    content.chars().count().div_ceil(3) as u64 + 4
}

fn fit(candidates: &[(&str, u64)], window: u32, system: &str) -> Vec<usize> {
    if candidates.is_empty() {
        return Vec::new();
    }
    let costs: u64 = candidates.iter().map(|(_, cost)| cost).sum();
    let mean = costs.div_ceil(candidates.len() as u64);
    let budget = i64::from(window) - message_cost(system) as i64 - 5 * mean as i64;
    let mut groups: Vec<Vec<usize>> = Vec::new();
    for (index, (category, _)) in candidates.iter().enumerate() {
        match groups.last_mut() {
            Some(group) if candidates[group[0]].0 == *category => group.push(index),
            _ => groups.push(vec![index]),
        }
    }
    let mut chosen = Vec::new();
    let mut total = 0i64;
    'rounds: for rank in 0.. {
        let round: Vec<usize> = groups.iter().filter_map(|g| g.get(rank).copied()).collect();
        if round.is_empty() {
            break;
        }
        for index in round {
            let cost = candidates[index].1 as i64;
            if rank > 0 && total + cost > budget {
                break 'rounds;
            }
            total += cost;
            chosen.push(index);
        }
    }
    chosen.sort_unstable();
    chosen
}

async fn build_plan<C: OllamaClient>(
    pool: &SqlitePool,
    settings: &OllamaSettings,
    connect: impl FnOnce(u16) -> C,
) -> Result<BuildPlan, AppError> {
    let base = settings
        .base_model
        .clone()
        .ok_or_else(|| AppError::Ollama("Pick a model in Settings first.".into()))?;
    let examples = examples(pool, settings.examples_per_category).await?;
    if examples.is_empty() {
        return Err(AppError::Validation(
            "Review some rows first: a build needs at least one example.".into(),
        ));
    }
    let categories: Vec<PromptCategory> = sqlx::query_as(
        "SELECT id, name, kind, description FROM categories WHERE NOT (built_in = 1 AND kind = 'transfer') ORDER BY sort_order, id",
    )
    .fetch_all(pool)
    .await?;
    let system = system_prompt(&categories);
    let window = ollama::client(pool, connect)
        .await?
        .context_window(&base)
        .await?;
    let (candidates, costs): (Vec<_>, Vec<_>) = examples
        .iter()
        .map(|(row, category)| {
            let user = user_prompt(row);
            let assistant = json!({ "category": category }).to_string();
            let cost = message_cost(&user) + message_cost(&assistant);
            ((user, assistant), (category.as_str(), cost))
        })
        .unzip();
    let fitting = fit(&costs, window, &system);
    Ok(BuildPlan {
        base,
        system,
        candidates,
        fit: fitting,
        window,
    })
}

pub async fn preview(state: &AppState) -> Result<BuildPreview, AppError> {
    preview_with(state, Ollama::at).await
}

async fn preview_with<C: OllamaClient>(
    state: &AppState,
    connect: impl FnOnce(u16) -> C,
) -> Result<BuildPreview, AppError> {
    let pool = security::pool(state)?;
    let plan = build_plan(&pool, &ollama::settings(state).await?, connect).await?;
    Ok(BuildPreview {
        window_tokens: plan.window,
        fit: plan.fit.len() as u32,
        total: plan.candidates.len() as u32,
    })
}

async fn prepare<C: OllamaClient>(
    pool: &SqlitePool,
    settings: &OllamaSettings,
    connect: impl FnOnce(u16) -> C,
) -> Result<(i64, String, u32, Value), AppError> {
    let plan = build_plan(pool, settings, connect).await?;
    let used: Vec<&(String, String)> = if settings.allow_over_window {
        plan.candidates.iter().collect()
    } else {
        plan.fit
            .iter()
            .map(|&index| &plan.candidates[index])
            .collect()
    };
    let id: i64 = sqlx::query_scalar("SELECT COALESCE(MAX(id), 0) + 1 FROM model_builds")
        .fetch_one(pool)
        .await?;
    let messages: Vec<Value> = used
        .iter()
        .flat_map(|(user, assistant)| {
            [
                json!({ "role": "user", "content": user }),
                json!({ "role": "assistant", "content": assistant }),
            ]
        })
        .collect();
    let body = json!({
        "model": format!("zeni-{id}"),
        "from": plan.base,
        "system": plan.system,
        "messages": messages,
        "stream": true,
    });
    Ok((id, format!("Build zeni-{id}"), used.len() as u32, body))
}

async fn insert(pool: &SqlitePool, id: i64, count: u32, body: &Value) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO model_builds (id, name, base_model, example_count, sent) \
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(id)
    .bind(format!("zeni-{id}"))
    .bind(body["from"].as_str())
    .bind(count)
    .bind(body.to_string())
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn start(state: &AppState) -> Result<JobStatus, AppError> {
    start_with(state, Ollama::at).await
}

async fn start_with<C: OllamaClient>(
    state: &AppState,
    connect: impl Fn(u16) -> C,
) -> Result<JobStatus, AppError> {
    let pool = security::pool(state)?;
    let settings = ollama::settings(state).await?;
    let ollama = ollama::client(&pool, &connect).await?;
    let (id, label, count, body) = prepare(&pool, &settings, &connect).await?;
    jobs::start(
        &state.jobs,
        JobKind::Build,
        label.clone(),
        |ctx| async move {
            let mut result = ollama.create(&body, &ctx).await;
            if result.is_ok() && !ctx.cancelled() {
                result = insert(&pool, id, count, &body).await;
            }
            JobOutcome {
                kind: JobKind::Build,
                label,
                cancelled: ctx.cancelled(),
                error: result.err().map(|error| error.to_string()),
                summary: None,
            }
        },
    )
}

pub async fn activate(state: &AppState, request: BuildRequest) -> Result<(), AppError> {
    let mut tx = security::pool(state)?.begin().await?;
    sqlx::query("UPDATE model_builds SET active = 0 WHERE active = 1 AND id <> ?")
        .bind(request.id)
        .execute(&mut *tx)
        .await?;
    let updated = sqlx::query("UPDATE model_builds SET active = 1 WHERE id = ?")
        .bind(request.id)
        .execute(&mut *tx)
        .await?;
    if updated.rows_affected() == 0 {
        return Err(gone());
    }
    tx.commit().await?;
    Ok(())
}

pub async fn delete(state: &AppState, request: BuildRequest) -> Result<(), AppError> {
    delete_with(state, request, Ollama::at).await
}

async fn delete_with<C: OllamaClient>(
    state: &AppState,
    request: BuildRequest,
    connect: impl FnOnce(u16) -> C,
) -> Result<(), AppError> {
    let pool = security::pool(state)?;
    let name: String = sqlx::query_scalar("SELECT name FROM model_builds WHERE id = ?")
        .bind(request.id)
        .fetch_optional(&pool)
        .await?
        .ok_or_else(gone)?;
    ollama::client(&pool, connect)
        .await?
        .delete_model(&name)
        .await?;
    sqlx::query("DELETE FROM model_builds WHERE id = ?")
        .bind(request.id)
        .execute(&pool)
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use tokio::sync::Notify;

    use super::*;
    use crate::testkit::{FakeOllama, TestDb, missing_db, run};
    use crate::types::Cents;

    struct Fixture(TestDb);

    impl std::ops::Deref for Fixture {
        type Target = TestDb;
        fn deref(&self) -> &TestDb {
            &self.0
        }
    }

    impl Fixture {
        fn reviewed(&self, id: i64, date: &str, description: &str, category: &str) {
            self.row()
                .id(id)
                .date(date)
                .amount(Cents::new(-1234))
                .desc(description)
                .original("o")
                .insert();
            run(sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) \
                 SELECT ?, id FROM categories WHERE name = ?",
            )
            .bind(id)
            .bind(category)
            .execute(&self.pool()))
            .unwrap();
        }

        fn picked(&self, per_category: u32) -> Vec<(String, String)> {
            run(examples(&self.pool(), per_category))
                .unwrap()
                .into_iter()
                .map(|(row, category)| (row.description, category))
                .collect()
        }

        fn wait_until_idle(&self) -> JobStatus {
            run(jobs::wait(&self.state.jobs));
            jobs::status(&self.state.jobs)
        }

        fn builds(&self) -> Vec<ModelBuild> {
            run(list(&self.state)).unwrap()
        }
    }

    fn fixture(name: &str) -> Fixture {
        let f = Fixture(TestDb::new(name));
        f.exec(
            "INSERT INTO imports (account_id, file_name, format, balance_check) \
             VALUES (1, 'a.ofx', 'ofx', 'notChecked')",
        );
        f
    }

    fn ollama(window: u32) -> FakeOllama {
        FakeOllama {
            window,
            ..FakeOllama::default()
        }
    }

    fn down() -> FakeOllama {
        FakeOllama {
            down: true,
            ..FakeOllama::default()
        }
    }

    fn error_json(error: AppError) -> Value {
        serde_json::to_value(error).unwrap()
    }

    #[test]
    fn examples_match_the_prd_example() {
        let f = fixture("prd");
        f.reviewed(1, "2026-10-01", "Corner Shop", "Groceries");
        f.reviewed(2, "2026-10-02", "Fresh Mart", "Groceries");
        f.reviewed(3, "2026-10-03", "Fresh Mart", "Groceries");
        let pick = |description: &str| (description.to_string(), "Groceries".to_string());
        assert_eq!(f.picked(2), [pick("Fresh Mart"), pick("Corner Shop")]);
    }

    #[test]
    fn examples_take_distinct_names_first_newest_first_capped_per_category() {
        let f = fixture("pick");
        assert!(f.picked(5).is_empty());
        f.reviewed(1, "2026-10-01", "Corner Shop", "Groceries");
        f.reviewed(2, "2026-10-02", "FRESH MART", "Groceries");
        f.reviewed(3, "2026-10-03", "Fresh Mart", "Groceries");
        f.reviewed(4, "2026-10-03", "Fresh Mart", "Groceries");
        f.reviewed(5, "2026-10-01", "Paycheck", "Paycheck");
        let groceries = |n| {
            f.picked(n)
                .into_iter()
                .filter(|(_, category)| category == "Groceries")
                .map(|(description, _)| description)
                .collect::<Vec<_>>()
        };
        assert_eq!(groceries(2), ["Fresh Mart", "Corner Shop"]);
        assert_eq!(
            groceries(20),
            ["Fresh Mart", "Corner Shop", "Fresh Mart", "FRESH MART"]
        );
        assert_eq!(groceries(1), ["Fresh Mart"]);
        let categories: HashSet<String> = f.picked(5).into_iter().map(|(_, c)| c).collect();
        assert_eq!(
            categories,
            HashSet::from(["Groceries".to_string(), "Paycheck".to_string()])
        );
    }

    #[test]
    fn examples_include_nickname_set_and_reviewed_model_rows_only() {
        let f = fixture("sources");
        f.reviewed(1, "2026-10-01", "Mart #1", "Groceries");
        for (id, reviewed) in [(2, 0), (3, 1)] {
            f.row()
                .id(id)
                .date("2026-10-05")
                .amount(Cents::new(-1))
                .desc(&format!("Model {id}"))
                .original("o")
                .insert();
            run(sqlx::query(
                "INSERT INTO transaction_categories (raw_transaction_id, model_category_id, model_reviewed) \
                 SELECT ?, id, ? FROM categories WHERE name = 'Groceries'",
            )
            .bind(id)
            .bind(reviewed)
            .execute(&f.pool()))
            .unwrap();
        }
        f.row()
            .id(4)
            .date("2026-10-06")
            .amount(Cents::new(-1))
            .desc("MART 2")
            .original("o")
            .insert();
        f.exec(
            "INSERT INTO nicknames (id, name, default_category_id) \
             SELECT 1, 'mart #1', id FROM categories WHERE name = 'Groceries'",
        );
        f.exec(
            "INSERT INTO nickname_rules (id, nickname_id, mode, field, pattern) \
             VALUES (1, 1, 'contains', 'description', 'MART')",
        );
        f.exec("INSERT INTO nickname_matches (raw_transaction_id, rule_id) VALUES (4, 1)");
        assert_eq!(
            f.picked(2),
            [
                ("MART 2".to_string(), "Groceries".to_string()),
                ("Model 3".to_string(), "Groceries".to_string()),
            ]
        );
    }

    #[test]
    fn unreviewed_and_uncategorized_rows_are_never_examples() {
        let f = fixture("unreviewed");
        for id in [1, 2] {
            f.row()
                .id(id)
                .date("2026-10-01")
                .desc("Shop")
                .original("o")
                .insert();
        }
        f.exec(
            "INSERT INTO transaction_categories (raw_transaction_id, model_category_id, model_reviewed) \
             SELECT 1, id, 0 FROM categories WHERE name = 'Groceries'",
        );
        assert!(f.picked(5).is_empty());
    }

    #[test]
    fn examples_come_from_every_account() {
        let f = fixture("accounts");
        f.account("Savings");
        f.reviewed(1, "2026-10-01", "Corner Shop", "Groceries");
        f.row()
            .id(2)
            .account(2)
            .date("2026-10-02")
            .amount(Cents::new(-1))
            .desc("Elsewhere")
            .insert();
        f.exec(
            "INSERT INTO transaction_categories (raw_transaction_id, user_category_id) \
             SELECT 2, id FROM categories WHERE name = 'Groceries'",
        );
        let mut picked = f.picked(5);
        picked.sort();
        assert_eq!(
            picked,
            [
                ("Corner Shop".to_string(), "Groceries".to_string()),
                ("Elsewhere".to_string(), "Groceries".to_string())
            ]
        );
    }

    #[test]
    fn build_is_refused_without_a_base_model_or_examples() {
        let f = fixture("refused");
        assert_eq!(
            error_json(run(start(&f.state)).unwrap_err()),
            json!({ "kind": "Ollama", "message": "Pick a model in Settings first." })
        );
        f.exec("INSERT INTO app_meta (key, value) VALUES ('ollama_base_model', 'phi4-mini')");
        assert_eq!(
            error_json(run(start(&f.state)).unwrap_err()),
            json!({
                "kind": "Validation",
                "message": "Review some rows first: a build needs at least one example.",
            })
        );
        assert!(f.builds().is_empty());
    }

    #[test]
    fn build_sends_create_and_stores_what_it_sent_after_success() {
        let f = fixture("build");
        let release = Arc::new(Notify::new());
        let fake = FakeOllama {
            hold_create: Some(release.clone()),
            ..ollama(4096)
        };
        f.exec("INSERT INTO app_meta (key, value) VALUES ('ollama_base_model', 'phi4-mini')");
        f.exec("UPDATE categories SET description = '' WHERE name <> 'Groceries'");
        f.reviewed(1, "2026-10-01", "Fresh Mart", "Groceries");
        f.exec("INSERT INTO app_meta (key, value) VALUES ('build_examples', '1')");
        f.reviewed(2, "2026-10-02", "Corner Shop", "Groceries");

        let started = run(start_with(&f.state, fake.connect())).unwrap();
        assert_eq!(started.running.unwrap().label, "Build zeni-1");
        assert!(matches!(
            run(start_with(&f.state, fake.connect())),
            Err(AppError::Busy(_))
        ));
        release.notify_one();
        let last = f.wait_until_idle().last.unwrap();
        assert_eq!(last.error, None);

        let requests = fake.requests.lock().unwrap().clone();
        assert_eq!(requests[0].0, "POST /api/show");
        let creates: Vec<_> = requests
            .into_iter()
            .filter(|(target, _)| target == "POST /api/create")
            .collect();
        assert_eq!(creates.len(), 1);
        let sent = creates[0].clone();
        let body = sent.1;
        assert_eq!(body["model"], "zeni-1");
        assert_eq!(body["from"], "phi4-mini");
        assert_eq!(body["stream"], true);
        let system = body["system"].as_str().unwrap();
        assert!(system.contains("\n- Groceries (spending): "));
        assert!(system.contains("\n- Housing (spending): \n"));
        assert_eq!(
            body["messages"],
            json!([
                {
                    "role": "user",
                    "content": "Description: Corner Shop\nAmount: -12.34 dollars (negative is money out)\n",
                },
                { "role": "assistant", "content": "{\"category\":\"Groceries\"}" },
            ])
        );

        let builds = f.builds();
        assert_eq!(builds.len(), 1);
        let build = &builds[0];
        assert_eq!(
            (build.id, build.name.as_str(), build.base_model.as_str()),
            (1, "zeni-1", "phi4-mini")
        );
        assert_eq!(build.example_count, 1);
        assert!(!build.active && !build.out_of_date);
        let stored: String =
            run(sqlx::query_scalar("SELECT sent FROM model_builds").fetch_one(&f.pool())).unwrap();
        assert_eq!(serde_json::from_str::<Value>(&stored).unwrap(), body);
    }

    fn candidates(names: &[String], per: usize, cost: u64) -> Vec<(&str, u64)> {
        names
            .iter()
            .flat_map(|name| std::iter::repeat_n((name.as_str(), cost), per))
            .collect()
    }

    fn names() -> Vec<String> {
        (0..22).map(|i| format!("c{i}")).collect()
    }

    #[test]
    fn fit_matches_the_prd_example() {
        let system = "x".repeat(1800);
        let names = names();
        let chosen = fit(&candidates(&names, 20, 100), 4096, &system);
        assert_eq!(chosen.len(), 29);
        let ranks: Vec<(usize, usize)> = chosen.iter().map(|i| (i / 20, i % 20)).collect();
        assert!((0..22).all(|c| ranks.contains(&(c, 0))));
        assert_eq!(ranks.iter().filter(|(_, rank)| *rank == 1).count(), 7);
        assert!((0..7).all(|c| ranks.contains(&(c, 1))));
        assert!(chosen.windows(2).all(|pair| pair[0] < pair[1]));
    }

    #[test]
    fn fit_always_takes_the_first_round_whole() {
        let system = "x".repeat(1800);
        let names = names();
        let chosen = fit(&candidates(&names, 20, 200), 4096, &system);
        assert_eq!(chosen, (0..22).map(|c| c * 20).collect::<Vec<_>>());
        assert!(fit(&[], 4096, &system).is_empty());
        assert_eq!(
            fit(&candidates(&names, 20, 100), 100_000, &system).len(),
            440
        );
    }

    #[test]
    fn message_cost_rounds_characters_up() {
        assert_eq!(message_cost(""), 4);
        assert_eq!(message_cost("abc"), 5);
        assert_eq!(message_cost("abcd"), 6);
        assert_eq!(message_cost("ééé"), 5);
    }

    #[test]
    fn fit_rounds_the_mean_example_cost_up() {
        let chosen = fit(&[("a", 10), ("a", 10), ("b", 11)], 87, "");
        assert_eq!(chosen, [0, 2]);
    }

    #[test]
    fn fit_stops_at_the_first_overflow_instead_of_skipping_it() {
        let chosen = fit(&[("a", 1), ("a", 50), ("b", 1), ("b", 1)], 100, "");
        assert_eq!(chosen, [0, 2]);
    }

    #[test]
    fn fit_takes_an_example_that_lands_exactly_on_the_budget() {
        let chosen = fit(&[("a", 10), ("a", 10), ("b", 10)], 84, "");
        assert_eq!(chosen, [0, 1, 2]);
    }

    #[test]
    fn preview_reports_errors_from_ollama_and_missing_examples() {
        let f = fixture("preview-errors");
        assert_eq!(
            error_json(run(preview(&f.state)).unwrap_err()),
            json!({ "kind": "Ollama", "message": "Pick a model in Settings first." })
        );
        f.exec("INSERT INTO app_meta (key, value) VALUES ('ollama_base_model', 'phi4-mini')");
        assert_eq!(
            error_json(run(preview(&f.state)).unwrap_err()),
            json!({
                "kind": "Validation",
                "message": "Review some rows first: a build needs at least one example.",
            })
        );
        f.reviewed(1, "2026-10-01", "Fresh Mart", "Groceries");
        assert!(matches!(
            run(preview_with(&f.state, down().connect())),
            Err(AppError::Ollama(_))
        ));
    }

    fn trimmed(name: &str) -> Fixture {
        let f = fixture(name);
        f.exec("INSERT INTO app_meta (key, value) VALUES ('ollama_base_model', 'phi4-mini')");
        f.reviewed(1, "2026-10-01", "Fresh Mart", "Groceries");
        f.reviewed(2, "2026-10-02", "Corner Shop", "Groceries");
        f.reviewed(3, "2026-10-01", "Paycheck", "Paycheck");
        f.reviewed(4, "2026-10-02", "Bonus", "Paycheck");
        f
    }

    #[test]
    fn a_build_uses_the_examples_that_fit_and_stores_that_count() {
        let f = trimmed("trimmed");
        let fake = ollama(300);
        let preview = run(preview_with(&f.state, fake.connect())).unwrap();
        assert_eq!(
            (preview.window_tokens, preview.fit, preview.total),
            (300, 2, 4)
        );
        run(start_with(&f.state, fake.connect())).unwrap();
        assert_eq!(f.wait_until_idle().last.unwrap().error, None);
        let build = &f.builds()[0];
        assert_eq!(build.example_count, 2);
        let sent: String =
            run(sqlx::query_scalar("SELECT sent FROM model_builds").fetch_one(&f.pool())).unwrap();
        let sent: Value = serde_json::from_str(&sent).unwrap();
        let users: Vec<&str> = sent["messages"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|m| m["role"] == "user")
            .map(|m| m["content"].as_str().unwrap())
            .collect();
        assert_eq!(users.len(), 2);
        assert!(users[0].contains("Corner Shop") && users[1].contains("Bonus"));
    }

    #[test]
    fn the_override_uses_every_example_and_keeps_the_preview_fit() {
        let f = trimmed("override");
        f.exec("INSERT INTO app_meta (key, value) VALUES ('build_over_window', '1')");
        let fake = ollama(300);
        let preview = run(preview_with(&f.state, fake.connect())).unwrap();
        assert_eq!((preview.fit, preview.total), (2, 4));
        run(start_with(&f.state, fake.connect())).unwrap();
        assert_eq!(f.wait_until_idle().last.unwrap().error, None);
        assert_eq!(f.builds()[0].example_count, 4);
    }

    #[test]
    fn a_failed_build_leaves_no_row() {
        let f = fixture("failed");
        let fake = FakeOllama {
            create_error: Some("boom"),
            ..ollama(4096)
        };
        f.exec("INSERT INTO app_meta (key, value) VALUES ('ollama_base_model', 'phi4-mini')");
        f.reviewed(1, "2026-10-01", "Fresh Mart", "Groceries");
        run(start_with(&f.state, fake.connect())).unwrap();
        let last = f.wait_until_idle().last.unwrap();
        assert_eq!(last.error.as_deref(), Some("Ollama said: boom"));
        assert!(f.builds().is_empty());
    }

    #[test]
    fn one_build_is_active_and_a_category_change_marks_it_out_of_date() {
        let f = fixture("activate");
        f.exec(
            "INSERT INTO model_builds (id, name, base_model, example_count, sent) \
             VALUES (1, 'zeni-1', 'phi4-mini', 1, '{}'), (2, 'zeni-2', 'phi4-mini', 1, '{}')",
        );
        run(activate(&f.state, BuildRequest { id: 1 })).unwrap();
        run(activate(&f.state, BuildRequest { id: 2 })).unwrap();
        run(activate(&f.state, BuildRequest { id: 2 })).unwrap();
        let active = |f: &Fixture| {
            f.builds()
                .into_iter()
                .filter(|b| b.active)
                .map(|b| b.id)
                .collect::<Vec<_>>()
        };
        assert_eq!(active(&f), [2]);
        assert_eq!(
            error_json(run(activate(&f.state, BuildRequest { id: 9 })).unwrap_err()),
            json!({ "kind": "NotFound", "message": "That build no longer exists." })
        );
        assert_eq!(active(&f), [2]);

        f.exec("UPDATE categories SET sort_order = sort_order WHERE name = 'Groceries'");
        let builds = f.builds();
        assert!(builds.iter().all(|b| b.out_of_date));
        assert_eq!(active(&f), [2]);
        assert_eq!(builds.iter().map(|b| b.id).collect::<Vec<_>>(), [2, 1]);
    }

    #[test]
    fn delete_removes_the_build_from_ollama_and_the_list() {
        let f = fixture("delete");
        let fake = ollama(4096);
        f.exec(
            "INSERT INTO model_builds (id, name, base_model, example_count, active, sent) \
             VALUES (3, 'zeni-3', 'phi4-mini', 1, 1, '{}')",
        );
        assert_eq!(
            error_json(
                run(delete_with(
                    &f.state,
                    BuildRequest { id: 9 },
                    fake.connect()
                ))
                .unwrap_err()
            ),
            json!({ "kind": "NotFound", "message": "That build no longer exists." })
        );
        assert!(fake.requests.lock().unwrap().is_empty());
        run(delete_with(
            &f.state,
            BuildRequest { id: 3 },
            fake.connect(),
        ))
        .unwrap();
        assert!(f.builds().is_empty());
        assert_eq!(
            fake.requests.lock().unwrap()[0],
            (
                "DELETE /api/delete".to_string(),
                json!({ "model": "zeni-3" })
            )
        );
    }

    #[test]
    fn delete_keeps_the_build_when_ollama_is_unreachable() {
        let f = fixture("delete-down");
        f.exec(
            "INSERT INTO model_builds (id, name, base_model, example_count, sent) \
             VALUES (1, 'zeni-1', 'phi4-mini', 1, '{}')",
        );
        assert!(matches!(
            run(delete_with(
                &f.state,
                BuildRequest { id: 1 },
                down().connect()
            )),
            Err(AppError::Ollama(_))
        ));
        assert_eq!(f.builds().len(), 1);
    }

    #[test]
    fn reports_a_missing_database() {
        let state = missing_db();
        assert!(matches!(run(list(&state)), Err(AppError::Database(_))));
        assert!(matches!(run(start(&state)), Err(AppError::Database(_))));
        assert!(matches!(run(preview(&state)), Err(AppError::Database(_))));
        let request = || BuildRequest { id: 1 };
        assert!(matches!(
            run(activate(&state, request())),
            Err(AppError::Database(_))
        ));
        assert!(matches!(
            run(delete(&state, request())),
            Err(AppError::Database(_))
        ));
    }

    #[test]
    fn the_category_list_sent_to_the_model_includes_tip_and_sales_tax_and_omits_account_transfer() {
        let f = fixture("transfer-examples");
        f.account("Savings");
        f.reviewed(1, "2026-10-01", "Corner Shop", "Groceries");
        f.reviewed(2, "2026-10-02", "Move out", "Groceries");
        f.row()
            .id(3)
            .account(2)
            .date("2026-10-02")
            .amount(Cents::new(1234))
            .desc("Move in")
            .original("o")
            .insert();
        f.link(2, 3);
        f.built_in_id();
        assert_eq!(
            f.picked(5),
            [("Corner Shop".to_string(), "Groceries".to_string())]
        );
        f.exec("INSERT INTO app_meta (key, value) VALUES ('ollama_base_model', 'phi4-mini')");
        run(start_with(&f.state, ollama(8192).connect())).unwrap();
        assert_eq!(f.wait_until_idle().last.unwrap().error, None);
        let sent: String =
            run(sqlx::query_scalar("SELECT sent FROM model_builds").fetch_one(&f.pool())).unwrap();
        assert!(!sent.contains("Account transfer"), "{sent}");
        assert!(sent.contains("Corner Shop") && sent.contains("Savings transfer"));
        assert!(
            sent.contains("- Tip (spending)")
                && sent.contains("- Sales tax (spending)")
                && sent.contains("- Discount (spending)"),
            "{sent}"
        );
    }
}
