//! Label printing through the Windows spooler. The webview never talks to USB.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterInfo {
    pub name: String,
    pub driver: String,
    pub port: String,
    pub is_default: bool,
    /// Why the printer cannot print right now, when Windows reports a reason.
    pub problem: Option<String>,
}

/// What the spooler told us. Neither value proves that a label came out.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum PrintOutcome {
    /// Windows finished handing the job to the printer port.
    Sent,
    /// Still in the Windows queue when we stopped watching.
    Queued,
}

const MAX_JOB_BYTES: usize = 4 * 1024 * 1024;

#[tauri::command(async)]
pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    platform::list_printers()
}

#[tauri::command(async)]
pub fn print_raw(printer: String, title: String, data: Vec<u8>) -> Result<PrintOutcome, String> {
    if data.is_empty() || data.len() > MAX_JOB_BYTES {
        return Err("Baskı verisi boş veya çok büyük.".into());
    }
    platform::print_raw(&printer, &title, &data)
}

#[tauri::command(async)]
pub fn print_test_label(
    printer: String,
    width_mm: f64,
    height_mm: f64,
    gap_mm: f64,
    density: u8,
    direction: u8,
) -> Result<PrintOutcome, String> {
    let data = test_label(width_mm, height_mm, gap_mm, density, direction)?;
    platform::print_raw(&printer, "Test etiketi", &data)
}

/// Uses the printer's own fonts and barcode so it checks that the device really
/// understands TSPL, independently of the bitmap path the designer uses.
fn test_label(w: f64, h: f64, gap: f64, density: u8, direction: u8) -> Result<Vec<u8>, String> {
    let valid = (20.0..=108.0).contains(&w)
        && (15.0..=300.0).contains(&h)
        && (0.0..=20.0).contains(&gap)
        && density <= 15
        && direction <= 1;
    if !valid {
        return Err("Test etiketi ölçüleri geçersiz.".into());
    }
    let dots = |mm: f64| (mm * 203.0 / 25.4).round() as u32;
    let (right, bottom) = (dots(w) - 8, dots(h) - 8);
    let mut t = format!(
        "SIZE {w} mm,{h} mm\r\nGAP {gap} mm,0 mm\r\nDENSITY {density}\r\nDIRECTION {direction}\r\nCLS\r\n\
         BOX 8,8,{right},{bottom},2\r\n\
         TEXT 20,20,\"1\",0,1,1,\"ANAMUR MEDIKAL\"\r\n\
         TEXT 20,38,\"1\",0,1,1,\"{w}x{h} mm TSPL\"\r\n"
    );
    // "TEST" in Code 128 at 2 dots per module is about 160 dots wide.
    if dots(w) >= 200 {
        t.push_str("BARCODE 20,56,\"128\",32,1,0,2,2,\"TEST\"\r\n");
    }
    t.push_str("PRINT 1,1\r\n");
    Ok(t.into_bytes())
}

/// PRINTER_INFO_2 Status and Attributes bits, checked from most to least specific.
#[cfg_attr(not(windows), allow(dead_code))]
fn printer_problem(status: u32, attributes: u32) -> Option<&'static str> {
    const WORK_OFFLINE: u32 = 0x400;
    if status & 0x10 != 0 {
        Some("Etiket bitmiş.")
    } else if status & 0x40_0000 != 0 {
        Some("Yazıcı kapağı açık.")
    } else if status & (0x8 | 0x40) != 0 {
        Some("Etiket sıkışmış veya hatalı takılmış.")
    } else if status & (0x80 | 0x1000) != 0 || attributes & WORK_OFFLINE != 0 {
        Some("Yazıcı çevrimdışı. USB kablosunu ve gücü kontrol edin.")
    } else if status & 0x1 != 0 {
        Some("Yazıcı Windows'ta duraklatılmış.")
    } else if status & (0x2 | 0x10_0000) != 0 {
        Some("Yazıcı hata bildiriyor.")
    } else {
        None
    }
}

/// JOB_INFO_1 Status bits: Some(Ok) = delivered, Some(Err) = failed, None = keep waiting.
#[cfg_attr(not(windows), allow(dead_code))]
fn job_result(status: u32) -> Option<Result<(), &'static str>> {
    if status & 0x40 != 0 {
        Some(Err("Etiket bitmiş."))
    } else if status & 0x20 != 0 {
        Some(Err("Yazıcı çevrimdışı oldu."))
    } else if status & (0x2 | 0x200 | 0x400) != 0 {
        Some(Err("Yazıcı baskı sırasında hata verdi."))
    } else if status & (0x80 | 0x1000) != 0 {
        Some(Ok(()))
    } else {
        None
    }
}

#[cfg(not(windows))]
mod platform {
    use super::{PrintOutcome, PrinterInfo};

    const ONLY_WINDOWS: &str = "Etiket yazdırma yalnızca Windows'ta çalışır.";

    pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
        Err(ONLY_WINDOWS.into())
    }

    pub fn print_raw(_: &str, _: &str, _: &[u8]) -> Result<PrintOutcome, String> {
        Err(ONLY_WINDOWS.into())
    }
}

#[cfg(windows)]
#[path = "printing_windows.rs"]
mod platform;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_label_is_plain_tspl_with_dots_at_203_dpi() {
        let text = String::from_utf8(test_label(40.0, 30.0, 2.0, 8, 0).unwrap()).unwrap();
        assert!(text.starts_with("SIZE 40 mm,30 mm\r\nGAP 2 mm,0 mm\r\n"));
        // 40 mm = 320 dots, 30 mm = 240 dots, minus an 8 dot inset.
        assert!(text.contains("BOX 8,8,312,232,2\r\n"));
        assert!(text.contains("BARCODE"));
        assert!(text.ends_with("PRINT 1,1\r\n"));
        assert!(text.is_ascii());
    }

    #[test]
    fn test_label_rejects_sizes_the_printer_cannot_take() {
        assert!(test_label(120.0, 30.0, 2.0, 8, 0).is_err());
        assert!(test_label(f64::NAN, 30.0, 2.0, 8, 0).is_err());
        assert!(test_label(40.0, 30.0, 2.0, 16, 0).is_err());
        assert!(test_label(40.0, 30.0, 2.0, 8, 2).is_err());
    }

    #[test]
    fn narrow_test_label_leaves_the_barcode_out() {
        let text = String::from_utf8(test_label(20.0, 15.0, 2.0, 8, 0).unwrap()).unwrap();
        assert!(!text.contains("BARCODE"));
    }

    #[test]
    fn printer_problems_are_explained() {
        assert_eq!(printer_problem(0, 0), None);
        // Printing / processing are not problems.
        assert_eq!(printer_problem(0x400 | 0x4000, 0), None);
        assert_eq!(printer_problem(0x10 | 0x2, 0), Some("Etiket bitmiş."));
        assert!(printer_problem(0, 0x400).unwrap().contains("çevrimdışı"));
    }

    #[test]
    fn job_status_maps_to_a_result() {
        assert_eq!(job_result(0x8 | 0x10), None);
        assert_eq!(job_result(0x80), Some(Ok(())));
        assert!(matches!(job_result(0x40), Some(Err(_))));
        assert!(matches!(job_result(0x80 | 0x20), Some(Err(_))));
    }

    #[test]
    fn empty_job_is_refused_before_the_spooler() {
        assert!(print_raw("x".into(), "t".into(), vec![]).is_err());
    }
}
