use std::future::Future;

use crate::ollama::OllamaClient;
use crate::types::{AppError, AppState, Cents, Ollama, ReadReceiptPageRequest, ReceiptPage};

pub async fn read_receipt_page(
    state: &AppState,
    request: ReadReceiptPageRequest,
) -> Result<Option<ReceiptPage>, AppError> {
    read_receipt_page_with(state, request, Ollama::at).await
}

pub(crate) fn read_receipt_page_with<C: OllamaClient>(
    _state: &AppState,
    _request: ReadReceiptPageRequest,
    _connect: impl FnOnce(u16) -> C,
) -> impl Future<Output = Result<Option<ReceiptPage>, AppError>> {
    async { todo!() }
}

pub(crate) fn adds_up(
    _items: &[Cents],
    _subtotal: Option<Cents>,
    _tax: Cents,
    _tip: Cents,
    _total: Option<Cents>,
) -> bool {
    todo!()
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
