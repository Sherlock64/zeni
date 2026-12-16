use std::future::Future;

use serde::Deserialize;
use serde_json::json;
use tokio::sync::oneshot;

use crate::ollama::{self, OllamaClient};
use crate::types::{
    AppError, AppState, Cents, JobKind, JobOutcome, Ollama, ReadReceiptPageRequest, ReceiptLine,
    ReceiptPage,
};
use crate::{jobs, money, security};

const MAX_IMAGE: usize = 16 << 20;
const LABEL: &str = "Reading a receipt";
const NO_MODEL: &str = "Pick a receipt model in Settings → Ollama first.";
const SYSTEM: &str = "You read receipts. List every purchased item with its name and the amount exactly as printed, then the printed subtotal, tax, tip and total. Use an empty string for anything not printed. Discounts and coupons are negative amounts. Never calculate; copy what is printed.";
const USER: &str = "Read this receipt.";

#[derive(Deserialize)]
struct Item {
    name: String,
    amount: String,
}

#[derive(Deserialize)]
struct Reading {
    items: Vec<Item>,
    subtotal: String,
    tax: String,
    tip: String,
    total: String,
}

fn schema() -> serde_json::Value {
    let text = json!({ "type": "string" });
    json!({
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": { "name": text, "amount": text },
                    "required": ["name", "amount"],
                },
            },
            "subtotal": text, "tax": text, "tip": text, "total": text,
        },
        "required": ["items", "subtotal", "tax", "tip", "total"],
    })
}

pub async fn read_receipt_page(
    state: &AppState,
    request: ReadReceiptPageRequest,
) -> Result<Option<ReceiptPage>, AppError> {
    read_receipt_page_with(state, request, Ollama::at).await
}

fn check_image(image: &str) -> Result<(), AppError> {
    let valid = !image.is_empty()
        && image.len() <= MAX_IMAGE
        && image
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='));
    if valid {
        Ok(())
    } else {
        Err(AppError::Validation("That picture can't be read.".into()))
    }
}

async fn category(pool: &sqlx::SqlitePool, name: &str) -> Result<Option<i64>, AppError> {
    Ok(
        sqlx::query_scalar("SELECT id FROM categories WHERE name = ?")
            .bind(name)
            .fetch_optional(pool)
            .await?,
    )
}

async fn page_from(pool: &sqlx::SqlitePool, answer: &str) -> Result<ReceiptPage, AppError> {
    let reading: Reading = serde_json::from_str(answer)
        .map_err(|_| AppError::Ollama("The model's answer couldn't be read.".into()))?;
    let mut readable = true;
    let mut cents = |text: &str| match money::parse_printed(text.trim()) {
        Ok(amount) => Some(amount),
        Err(_) => {
            readable &= text.trim().is_empty();
            None
        }
    };
    let amounts: Vec<Cents> = reading
        .items
        .iter()
        .map(|item| cents(&item.amount).unwrap_or(Cents::new(0)))
        .collect();
    let subtotal = cents(&reading.subtotal);
    let tax = cents(&reading.tax).unwrap_or(Cents::new(0));
    let tip = cents(&reading.tip).unwrap_or(Cents::new(0));
    let total = cents(&reading.total);
    let discount = category(pool, "Discount").await?;
    let mut lines: Vec<ReceiptLine> = reading
        .items
        .iter()
        .zip(&amounts)
        .map(|(item, amount)| ReceiptLine {
            name: item.name.trim().into(),
            amount_cents: amount.get(),
            category_id: None,
        })
        .collect();
    for line in &mut lines {
        if line.amount_cents < 0 {
            line.category_id = discount;
        }
    }
    for (name, amount) in [("Sales tax", tax), ("Tip", tip)] {
        if amount.get() != 0 {
            lines.push(ReceiptLine {
                name: name.into(),
                amount_cents: amount.get(),
                category_id: category(pool, name).await?,
            });
        }
    }
    Ok(ReceiptPage {
        lines,
        adds_up: readable && adds_up(&amounts, subtotal, tax, tip, total),
    })
}

pub(crate) fn read_receipt_page_with<C: OllamaClient>(
    state: &AppState,
    request: ReadReceiptPageRequest,
    connect: impl FnOnce(u16) -> C,
) -> impl Future<Output = Result<Option<ReceiptPage>, AppError>> {
    let started = start(state, request, connect);
    async move {
        started
            .await?
            .await
            .map_err(|_| AppError::Ollama("The read stopped unexpectedly.".into()))?
    }
}

type Answer = oneshot::Receiver<Result<Option<ReceiptPage>, AppError>>;

async fn start<C: OllamaClient>(
    state: &AppState,
    request: ReadReceiptPageRequest,
    connect: impl FnOnce(u16) -> C,
) -> Result<Answer, AppError> {
    check_image(&request.image)?;
    let pool = security::pool(state)?;
    let model = ollama::settings(state)
        .await?
        .receipt_model
        .ok_or_else(|| AppError::Validation(NO_MODEL.into()))?;
    let ollama = ollama::client(&pool, connect).await?;
    let (sender, receiver) = oneshot::channel();
    jobs::start(
        &state.jobs,
        JobKind::ReceiptRead,
        LABEL.into(),
        |ctx| async move {
            let read = ollama.read_image(&model, SYSTEM, USER, &request.image, schema());
            let result = tokio::select! {
                () = ctx.until_cancelled() => Ok(None),
                answer = read => match answer {
                    Ok(answer) => page_from(&pool, &answer).await.map(Some),
                    Err(error) => Err(error),
                },
            };
            let _ = sender.send(result);
            JobOutcome {
                kind: JobKind::ReceiptRead,
                label: LABEL.into(),
                cancelled: ctx.cancelled(),
                error: None,
                summary: None,
            }
        },
    )?;
    Ok(receiver)
}

pub(crate) fn adds_up(
    items: &[Cents],
    subtotal: Option<Cents>,
    tax: Cents,
    tip: Cents,
    total: Option<Cents>,
) -> bool {
    let (Some(total), Some(sum)) = (total, Cents::checked_sum(items.iter().copied())) else {
        return false;
    };
    !items.is_empty()
        && subtotal.is_none_or(|s| s == sum)
        && Cents::checked_sum([sum, tax, tip]) == Some(total)
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::db::set_meta;
    use crate::jobs;
    use crate::ollama::RECEIPT_MODEL_KEY;
    use crate::testkit::{FakeOllama, TestDb, run};
    use crate::types::{JobKind, JobOutcome, ReceiptLine};

    const IMAGE: &str = "iVBORw0KGgo=";

    const REPLY: &str = r#"{"items":[{"name":"Milk","amount":"3,50"},{"name":"Coupon","amount":"-1,00"}],"subtotal":"2,50","tax":"0,25","tip":"0,50","total":"3,25"}"#;

    fn fixture(name: &str) -> TestDb {
        let f = TestDb::empty(name);
        run(set_meta(&f.pool(), RECEIPT_MODEL_KEY, "qwen3.5:4b")).unwrap();
        f
    }

    fn fake(read: &'static str) -> FakeOllama {
        FakeOllama {
            read: Some(read),
            ..FakeOllama::default()
        }
    }

    fn request() -> ReadReceiptPageRequest {
        ReadReceiptPageRequest {
            image: IMAGE.into(),
        }
    }

    fn page(f: &TestDb, ollama: &FakeOllama) -> ReceiptPage {
        run(read_receipt_page_with(
            &f.state,
            request(),
            ollama.connect(),
        ))
        .unwrap()
        .unwrap()
    }

    fn line(name: &str, amount_cents: i64, category_id: Option<i64>) -> ReceiptLine {
        ReceiptLine {
            name: name.into(),
            amount_cents,
            category_id,
        }
    }

    #[test]
    fn item_tax_tip_and_negative_lines_get_their_categories() {
        let f = fixture("receipt-lines");
        let read = page(&f, &fake(REPLY));
        assert_eq!(
            read.lines,
            [
                line("Milk", 350, None),
                line("Coupon", -100, Some(f.category_id("Discount"))),
                line("Sales tax", 25, Some(f.category_id("Sales tax"))),
                line("Tip", 50, Some(f.category_id("Tip"))),
            ]
        );
        assert!(read.adds_up);
    }

    #[test]
    fn the_picked_receipt_model_reads_the_picture() {
        let f = fixture("receipt-request");
        let ollama = fake(REPLY);
        page(&f, &ollama);
        let requests = ollama.requests.lock().unwrap();
        assert_eq!(requests.len(), 1);
        assert_eq!(requests[0].1["model"], "qwen3.5:4b");
        assert_eq!(requests[0].1["images"], json!([IMAGE]));
    }

    #[test]
    fn a_european_amount_in_the_reply_becomes_whole_cents() {
        let f = fixture("receipt-european");
        let read = page(
            &f,
            &fake(
                r#"{"items":[{"name":"Fridge","amount":"1.234,56"}],"subtotal":"1.234,56","tax":"","tip":"","total":"1.234,56"}"#,
            ),
        );
        assert_eq!(read.lines, [line("Fridge", 123_456, None)]);
        assert!(read.adds_up);
    }

    #[test]
    fn an_unreadable_amount_keeps_the_line_at_zero_and_does_not_add_up() {
        let f = fixture("receipt-unreadable");
        let read = page(
            &f,
            &fake(
                r#"{"items":[{"name":"Smudge","amount":"?.?0"}],"subtotal":"","tax":"","tip":"","total":"5,00"}"#,
            ),
        );
        assert_eq!(read.lines, [line("Smudge", 0, None)]);
        assert!(!read.adds_up);
    }

    #[test]
    fn reading_a_page_stores_no_lines() {
        let f = fixture("receipt-stores-nothing");
        page(&f, &fake(REPLY));
        let stored: i64 =
            run(sqlx::query_scalar("SELECT COUNT(*) FROM transaction_lines").fetch_one(&f.pool()))
                .unwrap();
        assert_eq!(stored, 0);
    }

    #[test]
    fn the_sums_check_table() {
        let c = Cents::new;
        let zero = c(0);
        for (items, subtotal, tax, tip, total, expected) in [
            (
                vec![c(350), c(-100)],
                Some(c(250)),
                c(25),
                c(50),
                Some(c(325)),
                true,
            ),
            (vec![c(1000)], None, c(80), zero, Some(c(1080)), true),
            (
                vec![c(1000)],
                Some(c(1000)),
                zero,
                zero,
                Some(c(1000)),
                true,
            ),
            (vec![c(350)], Some(c(250)), zero, zero, Some(c(250)), false),
            (vec![c(250)], Some(c(250)), c(25), zero, Some(c(300)), false),
            (vec![c(250)], Some(c(250)), zero, zero, None, false),
            (vec![], None, zero, zero, None, false),
        ] {
            assert_eq!(
                adds_up(&items, subtotal, tax, tip, total),
                expected,
                "{items:?} {subtotal:?} {tax:?} {tip:?} {total:?}"
            );
        }
    }

    #[test]
    fn stop_cancels_the_in_flight_read_and_returns_none() {
        let f = fixture("receipt-stop");
        let ollama = FakeOllama {
            hold_read: true,
            ..fake(REPLY)
        };
        let read = read_receipt_page_with(&f.state, request(), ollama.connect());
        let stop = async {
            while jobs::status(&f.state.jobs)
                .running
                .is_none_or(|running| running.kind != JobKind::ReceiptRead)
            {
                tokio::task::yield_now().await;
            }
            jobs::cancel(&f.state.jobs);
        };
        let (result, ()) = run(async { tokio::join!(read, stop) });
        assert_eq!(result.unwrap(), None);
    }

    #[test]
    fn a_read_is_busy_while_another_job_runs() {
        let f = fixture("receipt-busy");
        jobs::start(
            &f.state.jobs,
            JobKind::Build,
            "Build".into(),
            |ctx| async move {
                ctx.until_cancelled().await;
                JobOutcome {
                    kind: JobKind::Build,
                    label: "Build".into(),
                    cancelled: true,
                    error: None,
                    summary: None,
                }
            },
        )
        .unwrap();
        let result = run(read_receipt_page_with(
            &f.state,
            request(),
            fake(REPLY).connect(),
        ));
        assert!(matches!(result, Err(AppError::Busy(_))));
        jobs::cancel(&f.state.jobs);
        run(jobs::wait(&f.state.jobs));
    }

    #[test]
    fn a_stopped_ollama_reports_not_running() {
        let f = fixture("receipt-down");
        let ollama = FakeOllama {
            down: true,
            ..fake(REPLY)
        };
        match run(read_receipt_page_with(
            &f.state,
            request(),
            ollama.connect(),
        )) {
            Err(AppError::Ollama(message)) => assert!(message.contains("isn't running")),
            other => panic!("expected not running, got {other:?}"),
        }
    }

    #[test]
    fn a_read_with_no_receipt_model_is_refused_with_the_settings_hint() {
        let f = TestDb::empty("receipt-no-model");
        let ollama = fake(REPLY);
        match run(read_receipt_page_with(
            &f.state,
            request(),
            ollama.connect(),
        )) {
            Err(AppError::Validation(message)) => assert!(message.contains("Settings → Ollama")),
            other => panic!("expected a validation error, got {other:?}"),
        }
        assert!(ollama.requests.lock().unwrap().is_empty());
    }

    #[test]
    fn a_bad_image_is_refused_before_reading() {
        let f = fixture("receipt-bad-image");
        let ollama = fake(REPLY);
        for image in ["", "not base64!", "data:image/png;base64,iVBORw0KGgo="] {
            let result = run(read_receipt_page_with(
                &f.state,
                ReadReceiptPageRequest {
                    image: image.into(),
                },
                ollama.connect(),
            ));
            assert!(matches!(result, Err(AppError::Validation(_))), "{image:?}");
        }
        assert!(ollama.requests.lock().unwrap().is_empty());
    }
}
