use crate::types::{AmountError, AmountStyle, Cents};

struct Rules {
    plus: bool,
    dollar: bool,
    marks: &'static [char],
    max_fraction: usize,
    empty_whole: bool,
    empty_fraction: bool,
}

const OFX: Rules = Rules {
    plus: true,
    dollar: false,
    marks: &['.', ','],
    max_fraction: 2,
    empty_whole: true,
    empty_fraction: true,
};

const CSV: Rules = Rules {
    plus: false,
    dollar: true,
    marks: &['.'],
    max_fraction: 5,
    empty_whole: false,
    empty_fraction: false,
};

pub fn parse_amount(text: &str, style: AmountStyle) -> Result<Cents, AmountError> {
    let rules = match style {
        AmountStyle::Ofx => OFX,
        AmountStyle::Csv => CSV,
    };
    let (negative, rest) = if let Some(rest) = text.strip_prefix('-') {
        (
            true,
            rules
                .dollar
                .then(|| rest.strip_prefix('$'))
                .flatten()
                .unwrap_or(rest),
        )
    } else if let Some(rest) = text.strip_prefix("$-").filter(|_| rules.dollar) {
        (true, rest)
    } else {
        let rest = text
            .strip_prefix('+')
            .filter(|_| rules.plus)
            .unwrap_or(text);
        (
            false,
            rules
                .dollar
                .then(|| rest.strip_prefix('$'))
                .flatten()
                .unwrap_or(rest),
        )
    };
    let (whole, fraction, has_mark) = match rest.split_once(rules.marks) {
        Some((whole, fraction)) => (whole, fraction, true),
        None => (rest, "", false),
    };
    let digits = |part: &str| part.bytes().all(|b| b.is_ascii_digit());
    if !digits(whole)
        || !digits(fraction)
        || (whole.is_empty() && !(rules.empty_whole && !fraction.is_empty()))
        || (has_mark && fraction.is_empty() && !rules.empty_fraction)
        || fraction.len() > rules.max_fraction
    {
        return Err(AmountError::NotAnAmount);
    }
    let (fraction, beyond_cents) = fraction.split_at(fraction.len().min(2));
    if beyond_cents.bytes().any(|b| b != b'0') {
        return Err(AmountError::NotWholeCents);
    }
    let whole: i64 = if whole.is_empty() {
        0
    } else {
        whole.parse().map_err(|_| AmountError::NotAnAmount)?
    };
    let fraction: i64 = format!("{fraction:0<2}")
        .parse()
        .map_err(|_| AmountError::NotAnAmount)?;
    let total = whole
        .checked_mul(100)
        .and_then(|c| c.checked_add(fraction))
        .map(Cents::new)
        .ok_or(AmountError::NotAnAmount)?;
    if negative {
        total.checked_neg().ok_or(AmountError::NotAnAmount)
    } else {
        Ok(total)
    }
}

pub fn parse_printed(text: &str) -> Result<Cents, AmountError> {
    let marks = ['.', ','];
    let Some(last) = text.rfind(marks) else {
        return parse_amount(text, AmountStyle::Csv);
    };
    let (head, tail) = (&text[..last], &text[last + 1..]);
    let head: String = head.chars().filter(|c| !marks.contains(c)).collect();
    let decimal = matches!(tail.len(), 1 | 2);
    let normalized = if decimal {
        format!("{head}.{tail}")
    } else {
        format!("{head}{tail}")
    };
    parse_amount(&normalized, AmountStyle::Csv)
}

fn without_separators(text: &str) -> Option<String> {
    if !text.contains(',') {
        return Some(text.to_owned());
    }
    let (whole, fraction) = text.split_at(text.find('.').unwrap_or(text.len()));
    let mut groups = whole.split(',');
    let first = groups.next()?.trim_start_matches(['-', '$']);
    let grouped = (1..=3).contains(&first.len()) && groups.all(|group| group.len() == 3);
    (grouped && !fraction.contains(',')).then(|| text.replace(',', ""))
}

pub fn parse_typed(text: &str) -> Result<Cents, AmountError> {
    let plain = without_separators(text.trim()).ok_or(AmountError::NotAnAmount)?;
    parse_amount(&plain, AmountStyle::Csv)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::testkit::proptest_config;
    use AmountError::{NotAnAmount, NotWholeCents};
    use proptest::prelude::*;

    proptest! {
        #![proptest_config(proptest_config(2000))]

        #[test]
        fn any_text_parses_without_panicking(text in any::<String>()) {
            let _ = parse_amount(&text, AmountStyle::Ofx);
            let _ = parse_amount(&text, AmountStyle::Csv);
        }

        #[test]
        fn displayed_cents_parse_back(cents in -i64::MAX..=i64::MAX) {
            let text = Cents::new(cents).to_string();
            prop_assert_eq!(parse_amount(&text, AmountStyle::Ofx), Ok(Cents::new(cents)));
            prop_assert_eq!(parse_amount(&text, AmountStyle::Csv), Ok(Cents::new(cents)));
        }

        #[test]
        fn ofx_and_csv_agree_on_plain_amounts(text in r"-?[0-9]{1,15}(\.[0-9]{1,2})?") {
            let ofx = parse_amount(&text, AmountStyle::Ofx);
            prop_assert!(ofx.is_ok(), "{text}");
            prop_assert_eq!(ofx, parse_amount(&text, AmountStyle::Csv));
        }
    }

    #[test]
    fn ofx_amounts_parse_to_cents_without_floats() {
        for (text, expected) in [
            ("-12.34", -1234),
            ("-12.3", -1230),
            ("12", 1200),
            ("+5.00", 500),
            (".5", 50),
            ("-.05", -5),
            ("7.", 700),
            ("1,25", 125),
            ("0.10", 10),
            ("92233720368547758.07", i64::MAX),
            ("-92233720368547758.07", -i64::MAX),
        ] {
            assert_eq!(
                parse_amount(text, AmountStyle::Ofx),
                Ok(Cents::new(expected)),
                "{text}"
            );
        }
        for text in [
            "",
            "-",
            ".",
            "1.234",
            "1e5",
            "--1",
            "+-1",
            "1.2.3",
            "1,000.00",
            " 1",
            "abc",
            "92233720368547758.08",
            "-92233720368547758.08",
            "$5",
        ] {
            assert_eq!(
                parse_amount(text, AmountStyle::Ofx),
                Err(NotAnAmount),
                "{text:?}"
            );
        }
    }

    #[test]
    fn csv_amounts_parse_to_cents_without_floats() {
        let ok = [
            ("-18.40000", -1840),
            ("2100.00000", 210_000),
            ("$12.5", 1250),
            ("-$4.25", -425),
            ("$-4.25", -425),
            ("7", 700),
            ("0.10", 10),
            ("-0.00", 0),
            ("92233720368547758.07", i64::MAX),
            ("-92233720368547758.07", -i64::MAX),
        ];
        for (text, expected) in ok {
            assert_eq!(
                parse_amount(text, AmountStyle::Csv),
                Ok(Cents::new(expected)),
                "{text}"
            );
        }
        for text in ["0.00500", "12.345", "0.001"] {
            assert_eq!(
                parse_amount(text, AmountStyle::Csv),
                Err(NotWholeCents),
                "{text}"
            );
        }
        for text in [
            "1,200.00",
            "",
            "$",
            "-",
            ".50",
            "12.",
            "1.000000",
            "+5",
            "--5",
            "5-",
            "1e3",
            "99999999999999999999",
            "92233720368547758.08",
            "-92233720368547758.08",
        ] {
            assert_eq!(
                parse_amount(text, AmountStyle::Csv),
                Err(NotAnAmount),
                "{text}"
            );
        }
    }

    proptest! {
        #![proptest_config(proptest_config(2000))]

        #[test]
        fn any_text_parses_printed_without_panicking(text in any::<String>()) {
            let _ = parse_printed(&text);
        }

        #[test]
        fn formatted_cents_parse_back_as_printed(cents in -i64::MAX..=i64::MAX) {
            let text = Cents::new(cents).to_string();
            prop_assert_eq!(parse_printed(&text), Ok(Cents::new(cents)));
        }
    }

    #[test]
    fn printed_amounts_parse_as_printed() {
        for (text, expected) in [
            ("1.234,56", 123_456),
            ("1,234.56", 123_456),
            ("3,50", 350),
            ("3.50", 350),
            ("12", 1200),
            ("-1,00", -100),
            ("$3.50", 350),
            ("-$1.25", -125),
            ("0,05", 5),
        ] {
            assert_eq!(parse_printed(text), Ok(Cents::new(expected)), "{text}");
        }
        for text in ["", "abc", "-", "$", "1,2,3x"] {
            assert!(parse_printed(text).is_err(), "{text:?}");
        }
    }

    fn grouped(cents: i64) -> String {
        let text = Cents::new(cents).to_string();
        let (whole, fraction) = text.split_once('.').unwrap();
        let (sign, digits) = whole
            .strip_prefix('-')
            .map_or(("", whole), |digits| ("-", digits));
        let groups: Vec<&str> = digits
            .as_bytes()
            .rchunks(3)
            .rev()
            .map(|group| std::str::from_utf8(group).unwrap())
            .collect();
        format!("{sign}${}.{fraction}", groups.join(","))
    }

    proptest! {
        #![proptest_config(proptest_config(2000))]

        #[test]
        fn any_text_parses_as_typed_without_panicking(text in any::<String>()) {
            let _ = parse_typed(&text);
        }

        #[test]
        fn typed_cents_parse_back_with_and_without_separators(cents in -i64::MAX..=i64::MAX) {
            prop_assert_eq!(parse_typed(&Cents::new(cents).to_string()), Ok(Cents::new(cents)));
            prop_assert_eq!(parse_typed(&grouped(cents)), Ok(Cents::new(cents)));
        }

        #[test]
        fn a_misplaced_separator_is_never_read(whole in "[1-9][0-9]{0,8}", tail in "[0-9]{1,2}|[0-9]{4,6}") {
            prop_assert_eq!(parse_typed(&format!("{whole},{tail}")), Err(NotAnAmount));
        }
    }
}
