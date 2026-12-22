//! Replace only a disposable copy of this test runner. Use the packaged Python,
//! PE identity check, process handles and startup acknowledgement on Windows.
use super::*;
use crate::windows::startup::Startup;
use std::{
    env,
    process::Command,
    thread,
    time::{Duration, Instant},
};

const PREFIX: &str = "gucia-test-update-";
const COPY: &str = "随行地图 (1).exe";
const CHILD: &str = "GUCIA_QA_HANDOFF";

fn fixture(dir: &Path) {
    let rc = include_str!("../../../tools/windows.rc")
        .replace("1 ICON \"compass.ico\"", "")
        .replace("@LABEL@", "Test")
        .replace("@VERSION@", "42.10.2")
        .replace("@NUM@", "42,10,2")
        .replace("@BIN@", "gucia-companion");
    fs::write(dir.join("fixture.rc"), rc).unwrap();
    fs::write(
        dir.join("fixture.rs"),
        include_str!("../../../tests/fixtures/candidate.rs"),
    )
    .unwrap();
    assert!(
        Command::new("rc.exe")
            .current_dir(dir)
            .args(["/nologo", "/c65001", "/fo", "fixture.res", "fixture.rc"])
            .status()
            .unwrap()
            .success()
    );
    assert!(
        Command::new("rustc")
            .current_dir(dir)
            .args([
                "fixture.rs",
                "-O",
                "-C",
                "link-arg=fixture.res",
                "-o",
                "fixture.exe"
            ])
            .status()
            .unwrap()
            .success()
    );
    assert!(identity::companion_version(
        &dir.join("fixture.exe"),
        "42.10.2"
    ));
}

// Only the script in the temporary test profile changes. No test transport,
// executable or environment switch is included in the player build.
fn run_child(dir: &Path, target: &Path) {
    assert!(
        dir.file_name()
            .unwrap()
            .to_str()
            .unwrap()
            .starts_with(PREFIX)
    );
    assert_eq!(
        dir.canonicalize().unwrap().parent(),
        Some(target.canonicalize().unwrap().as_path())
    );
    assert_eq!(env::current_exe().unwrap(), dir.join(COPY));
    assert!(dir.join("fixture.exe").is_file());
    let mut paths = paths(dir);
    paths.desktop = crate::runtime::install(dir, &Startup::show(false), false).unwrap();
    let worker = paths.desktop.join("worker");
    fs::rename(worker.join("release.py"), worker.join("real_release.py")).unwrap();
    fs::write(
        worker.join("release.py"),
        include_bytes!("../../../tests/publisher.py"),
    )
    .unwrap();
    let mut sources = Sources::default();
    let source = if dir.join("fail").exists() {
        GITHUB
    } else {
        MIRROR
    };
    sources.activate(source.into());
    sources.save(dir).unwrap();
    let mut program = Program::new(&paths);
    assert!(program.enabled && program.initial);
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        assert!(Instant::now() < deadline);
        program.poll(&paths).unwrap();
        if program.job.is_none() {
            break;
        }
        thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(program.cache.latest.as_ref().unwrap().notes, "测试");
    program.start(&paths, true).unwrap();
    while !program.ready() {
        assert!(Instant::now() < deadline);
        program.poll(&paths).unwrap();
        thread::sleep(Duration::from_millis(10));
    }
    assert_eq!(program.progress, 100);
    program.commit().unwrap();
}

fn hash(file: &Path) -> String {
    format!("{:x}", Sha256::digest(fs::read(file).unwrap()))
}

#[test]
#[ignore = "requires packaged Windows binaries, rc.exe and rustc"]
fn replaces_a_copy_and_rolls_back_on_failed_start() {
    let target = Path::new(env!("CARGO_MANIFEST_DIR")).join("target");
    if let Some(dir) = env::var_os(CHILD) {
        return run_child(Path::new(&dir), &target);
    }
    let build = tempfile::tempdir_in(&target).unwrap();
    fixture(build.path());
    let current = env::current_exe().unwrap();
    for fail in [false, true] {
        let case = tempfile::Builder::new()
            .prefix(PREFIX)
            .tempdir_in(&target)
            .unwrap();
        let dir = case.path();
        let copy = dir.join(COPY);
        let next = dir.join("fixture.exe");
        fs::copy(&current, &copy).unwrap();
        fs::copy(build.path().join("fixture.exe"), &next).unwrap();
        fs::write(dir.join("settings.json"), "unchanged").unwrap();
        if fail {
            fs::write(dir.join("fail"), []).unwrap();
        }
        assert!(
            Command::new(&copy)
                .current_dir(dir)
                .env(CHILD, dir)
                .args([
                    "--ignored",
                    "--exact",
                    "program::tests::handoff::replaces_a_copy_and_rolls_back_on_failed_start",
                    "--nocapture"
                ])
                .status()
                .unwrap()
                .success()
        );
        let end = Instant::now() + Duration::from_secs(25);
        while !dir.join("attempt.flag").is_file()
            || fs::read_dir(dir).unwrap().flatten().any(|e| {
                e.file_name()
                    .to_string_lossy()
                    .starts_with(".gucia-upgrade-")
            })
        {
            assert!(Instant::now() < end, "swap did not finish, fail={fail}");
            thread::sleep(Duration::from_millis(40));
        }
        assert_eq!(hash(&copy), hash(if fail { &current } else { &next }));
        assert_eq!(
            fs::read_to_string(dir.join("settings.json")).unwrap(),
            "unchanged"
        );
        println!("Validated Windows version switch, rollback={fail}");
        thread::sleep(Duration::from_millis(500));
        case.close().unwrap();
    }
}
