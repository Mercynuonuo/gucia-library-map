//! An inert, disposable Windows executable used only in the handoff test.
#![windows_subsystem = "windows"]
use std::{fs, io::Write, path::Path, process, thread, time::Duration};

fn main() {
    assert_eq!(std::env::args().nth(1).as_deref(), Some("--upgrade-started"));
    fs::write("attempt.flag", "started").unwrap();
    if Path::new("fail").exists() {
        process::exit(1);
    }
    println!("gucia-ready v42.10.2");
    std::io::stdout().flush().unwrap();
    thread::sleep(Duration::from_millis(350));
}
