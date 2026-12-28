use std::{
    ptr::{null, null_mut},
    thread::sleep,
    time::{Duration, Instant},
};

use windows_sys::{
    core::PWSTR,
    Win32::{
        Foundation::{
            GetLastError, ERROR_ACCESS_DENIED, ERROR_INSUFFICIENT_BUFFER, ERROR_INVALID_PARAMETER,
            ERROR_INVALID_PRINTER_NAME,
        },
        Graphics::Printing::*,
    },
};

use super::{job_result, printer_problem, PrintOutcome, PrinterInfo};

const RPC_S_SERVER_UNAVAILABLE: u32 = 1722;
const JOB_WATCH: Duration = Duration::from_secs(8);

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().filter(|c| *c != 0).chain([0]).collect()
}

/// # Safety
/// `p` must be null or point to a NUL-terminated UTF-16 string.
unsafe fn text(p: PWSTR) -> String {
    if p.is_null() {
        return String::new();
    }
    let mut len = 0;
    while *p.add(len) != 0 {
        len += 1;
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(p, len))
}

fn last_error(step: &str) -> String {
    let code = unsafe { GetLastError() };
    match code {
        ERROR_INVALID_PRINTER_NAME => {
            "Yazıcı Windows'ta bulunamadı. Yazıcı ayarlarını yenileyin.".into()
        }
        ERROR_ACCESS_DENIED => "Bu Windows kullanıcısının yazıcıya erişim izni yok.".into(),
        RPC_S_SERVER_UNAVAILABLE => "Windows yazdırma hizmeti (Print Spooler) çalışmıyor.".into(),
        _ => format!("{step} başarısız (Windows hatası {code})."),
    }
}

struct Printer(PRINTER_HANDLE);

impl Printer {
    fn open(name: &str) -> Result<Self, String> {
        let name = wide(name);
        let mut handle = PRINTER_HANDLE::default();
        if unsafe { OpenPrinterW(name.as_ptr(), &mut handle, null()) } == 0 {
            return Err(last_error("Yazıcıyı açma"));
        }
        Ok(Self(handle))
    }
}

impl Drop for Printer {
    fn drop(&mut self) {
        unsafe { ClosePrinter(self.0) };
    }
}

/// Runs a "call once for the size, again for the data" spooler function.
/// The buffer is u64 so the structs read from it are aligned.
fn read_buffer(call: impl Fn(*mut u8, u32, *mut u32) -> i32) -> Result<Vec<u64>, u32> {
    let mut needed = 0u32;
    let mut buffer: Vec<u64> = Vec::new();
    // The needed size can grow between two calls, so try a few times.
    for _ in 0..4 {
        let size = (buffer.len() * 8) as u32;
        let ptr = if buffer.is_empty() {
            null_mut()
        } else {
            buffer.as_mut_ptr().cast()
        };
        if call(ptr, size, &mut needed) != 0 {
            return Ok(buffer);
        }
        let code = unsafe { GetLastError() };
        if code != ERROR_INSUFFICIENT_BUFFER {
            return Err(code);
        }
        buffer = vec![0; (needed as usize).div_ceil(8)];
    }
    Err(ERROR_INSUFFICIENT_BUFFER)
}

fn default_printer() -> Option<String> {
    let mut len = 0u32;
    unsafe { GetDefaultPrinterW(null_mut(), &mut len) };
    if len == 0 {
        return None;
    }
    let mut buffer = vec![0u16; len as usize];
    if unsafe { GetDefaultPrinterW(buffer.as_mut_ptr(), &mut len) } == 0 {
        return None;
    }
    Some(unsafe { text(buffer.as_mut_ptr()) })
}

pub fn list_printers() -> Result<Vec<PrinterInfo>, String> {
    let count = std::cell::Cell::new(0u32);
    let buffer = read_buffer(|ptr, size, needed| {
        let mut returned = 0;
        let ok = unsafe {
            EnumPrintersW(
                PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS,
                null(),
                2,
                ptr,
                size,
                needed,
                &mut returned,
            )
        };
        count.set(returned);
        ok
    })
    .map_err(|_| last_error("Yazıcıları listeleme"))?;
    if count.get() == 0 {
        return Ok(Vec::new());
    }
    let default = default_printer();
    let printers = unsafe {
        std::slice::from_raw_parts(
            buffer.as_ptr().cast::<PRINTER_INFO_2W>(),
            count.get() as usize,
        )
    };
    Ok(printers
        .iter()
        .map(|p| {
            let name = unsafe { text(p.pPrinterName) };
            PrinterInfo {
                is_default: default.as_deref() == Some(name.as_str()),
                driver: unsafe { text(p.pDriverName) },
                port: unsafe { text(p.pPortName) },
                problem: printer_problem(p.Status, p.Attributes).map(Into::into),
                name,
            }
        })
        .collect())
}

pub fn print_raw(name: &str, title: &str, data: &[u8]) -> Result<PrintOutcome, String> {
    let printer = Printer::open(name)?;

    // Refuse instead of queueing: labels must not come out by surprise later.
    let info =
        read_buffer(|ptr, size, needed| unsafe { GetPrinterW(printer.0, 2, ptr, size, needed) })
            .map_err(|_| last_error("Yazıcı durumunu okuma"))?;
    let info = unsafe { &*info.as_ptr().cast::<PRINTER_INFO_2W>() };
    if let Some(problem) = printer_problem(info.Status, info.Attributes) {
        return Err(problem.into());
    }

    let (mut title, mut raw) = (wide(title), wide("RAW"));
    let doc = DOC_INFO_1W {
        pDocName: title.as_mut_ptr(),
        pOutputFile: null_mut(),
        pDatatype: raw.as_mut_ptr(),
    };
    let job = unsafe { StartDocPrinterW(printer.0, 1, &doc) };
    if job == 0 {
        return Err(last_error("Baskı işini başlatma"));
    }
    if let Err(e) = write_page(&printer, data) {
        unsafe { AbortPrinter(printer.0) };
        return Err(e);
    }
    if unsafe { EndDocPrinter(printer.0) } == 0 {
        return Err(last_error("Baskı işini bitirme"));
    }
    watch_job(&printer, job)
}

fn write_page(printer: &Printer, mut data: &[u8]) -> Result<(), String> {
    if unsafe { StartPagePrinter(printer.0) } == 0 {
        return Err(last_error("Baskı sayfasını başlatma"));
    }
    while !data.is_empty() {
        let mut written = 0u32;
        let ok = unsafe {
            WritePrinter(
                printer.0,
                data.as_ptr().cast(),
                data.len() as u32,
                &mut written,
            )
        };
        if ok == 0 || written == 0 {
            return Err(last_error("Yazıcıya veri gönderme"));
        }
        data = &data[written as usize..];
    }
    if unsafe { EndPagePrinter(printer.0) } == 0 {
        return Err(last_error("Baskı sayfasını bitirme"));
    }
    Ok(())
}

fn watch_job(printer: &Printer, job: u32) -> Result<PrintOutcome, String> {
    let start = Instant::now();
    while start.elapsed() < JOB_WATCH {
        let info = read_buffer(|ptr, size, needed| unsafe {
            GetJobW(printer.0, job, 1, ptr, size, needed)
        });
        match info {
            // Windows removes a job from the queue once the port has taken it.
            Err(ERROR_INVALID_PARAMETER) => return Ok(PrintOutcome::Sent),
            Err(_) => return Ok(PrintOutcome::Queued),
            Ok(buffer) => {
                let status = unsafe { (*buffer.as_ptr().cast::<JOB_INFO_1W>()).Status };
                match job_result(status) {
                    Some(Ok(())) => return Ok(PrintOutcome::Sent),
                    Some(Err(reason)) => {
                        // Cancel, so a retry does not print the label twice.
                        let cancelled =
                            unsafe { SetJobW(printer.0, job, 0, null(), JOB_CONTROL_DELETE) } != 0;
                        return Err(if cancelled {
                            format!("{reason} İş iptal edildi.")
                        } else {
                            format!("{reason} İş Windows kuyruğunda kaldı; tekrar denemeden önce silin.")
                        });
                    }
                    None => sleep(Duration::from_millis(200)),
                }
            }
        }
    }
    Ok(PrintOutcome::Queued)
}
