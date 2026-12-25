use super::*;
use sources::{display, normalize};

const MIRROR: &str = "https://downloads.example.com/companion/latest.json";
const GITHUB: &str = "example/companion";

fn paths(root: &Path) -> Paths {
    Paths {
        desktop: root.into(),
        home: root.into(),
        map: root.join("map"),
        demo: false,
    }
}

fn release() -> Release {
    Release {
        tag: "v42.10.2".into(),
        asset: "Gucia-Companion-v42.10.2-windows-x64.zip".into(),
        size: 42,
        sha: "0".repeat(64),
        notes: "plain text".into(),
    }
}

#[test]
fn accepts_only_known_source_formats() {
    for input in [
        " example/companion ",
        "https://github.com/example/companion.git/",
        GITHUB,
    ] {
        assert_eq!(normalize(input).unwrap(), GITHUB);
    }
    assert_eq!(display(GITHUB), "https://github.com/example/companion");
    assert_eq!(display(MIRROR), MIRROR);
    for input in [
        MIRROR,
        "https://DOWNLOADS.example.com/companion/",
        "https://downloads.example.com/companion",
    ] {
        assert_eq!(normalize(input).unwrap(), MIRROR);
    }
    assert_eq!(normalize("   ").unwrap(), "");
    for invalid in [
        "not a repo",
        "https://github.com/owner/name/releases",
        "../something",
        "test/..",
        "test/name?q",
        "x/y/z",
        "http://host.test/feed",
        "file:///local.exe",
        "https://x:secret@example.org/latest.json",
        "https://host.test/a/../test.json",
        "https://host.test/feed.json#x",
        "https://host.test/a.json?key=example",
        "https://example.org/bad.exe",
        r"https://host.test\b.json",
        "https://host.test/a%20b",
    ] {
        assert!(normalize(invalid).is_err(), "{invalid}");
    }
}

#[test]
fn per_user_configuration_overrides_inert_publisher_suggestions() {
    let user = tempfile::tempdir().unwrap();
    let distribution = tempfile::tempdir().unwrap();
    let bin = distribution.path();
    let home = user.path();
    let mut preset = Sources::default();
    preset.activate(MIRROR.into());
    preset.activate(GITHUB.into());
    preset.automatic = false;
    preset.save(bin).unwrap();
    let mut sources = Sources::load(home, Some(bin)).unwrap();
    assert!(sources.active.is_empty());
    assert!(sources.automatic);
    assert_eq!(sources.sources, [MIRROR, GITHUB]);
    sources.activate(MIRROR.into());
    sources.automatic = false;
    sources.save(home).unwrap();
    let mut sources = Sources::load(home, Some(bin)).unwrap();
    assert_eq!(sources.active, MIRROR);
    assert_eq!(sources.sources.len(), 2);
    assert!(!sources.automatic);
    sources.forget(GITHUB);
    assert_eq!(sources.active, MIRROR);
    sources.forget(MIRROR);
    sources.save(home).unwrap();
    let empty = Sources::load(home, Some(bin)).unwrap();
    assert!(empty.sources.is_empty() && empty.active.is_empty());
}

#[test]
fn source_switch_discards_even_a_valid_previous_release() {
    let root = tempfile::tempdir().unwrap();
    let paths = paths(root.path());
    fs::write(root.path().join("settings.json"), "unchanged").unwrap();
    let mut program = Program::new(&paths);
    let mut config = Sources::default();
    config.activate(GITHUB.into());
    program.configure(&paths, config.clone()).unwrap();
    program.cache.latest = Some(release());
    program.cache.checked = 42;
    program.cache.save(&paths.home).unwrap();
    assert_eq!(program.take_state()["available"], true);
    assert!(program.take_state().is_null());
    config.activate(MIRROR.into());
    program.configure(&paths, config).unwrap();
    let state = program.take_state();
    assert_eq!(state["source"], MIRROR);
    assert_eq!(state["available"], false);
    assert_eq!(state["checked"], 0);
    assert!(state["latest"].is_null());
    assert!(Cache::load(&paths.home, MIRROR).latest.is_none());
    assert!(program.start(&paths, true).is_err());
    assert_eq!(
        fs::read_to_string(root.path().join("settings.json")).unwrap(),
        "unchanged"
    );
}

#[test]
fn checks_are_opt_in_and_attempts_are_throttled() {
    let root = tempfile::tempdir().unwrap();
    let mut paths = paths(root.path());
    let mut cache = Cache::default();
    assert!(!cache.due(DAY));
    cache.source = MIRROR.into();
    assert!(cache.due(10));
    cache.attempted = 123;
    assert!(!cache.due(123 + DAY - 1));
    assert!(cache.due(123 + DAY));
    assert!(cache.due(122));
    let mut config = Sources::default();
    config.activate(MIRROR.into());
    config.automatic = false;
    config.save(&paths.home).unwrap();
    assert!(!Program::new(&paths).initial);
    config.automatic = true;
    config.save(&paths.home).unwrap();
    assert_eq!(Program::new(&paths).initial, cfg!(feature = "portable"));
    paths.demo = true;
    let demo = Program::new(&paths);
    assert!(!demo.enabled && !demo.initial && demo.sources.active.is_empty());
}

#[test]
fn only_canonical_newer_binary_releases_are_offered() {
    let mut info = release();
    assert!(info.valid() && info.newer());
    info.asset = "gucia-companion.exe".into();
    info.tag = CURRENT.into();
    assert!(info.valid() && !info.newer());
    info.tag = "v0.0.0".into();
    assert!(info.valid() && !info.newer());
    for bad in ["v00.3.1", "v1.2", "v1.2.3-rc", "v65536.0.0", "v1.0.0.0"] {
        info.tag = bad.into();
        assert!(!info.valid());
    }
    assert!(version("v1.10.0") > version("v1.2.0"));
    assert!(
        !Release {
            asset: "../another.exe".into(),
            ..release()
        }
        .valid()
    );
    assert!(
        !Release {
            sha: "x".repeat(64),
            ..release()
        }
        .valid()
    );
}

#[test]
fn bad_config_and_corrupt_cache_do_not_trigger_an_untrusted_update() {
    let root = tempfile::tempdir().unwrap();
    let paths = paths(root.path());
    fs::write(
        root.path().join("program-sources.json"),
        r#"{"active":"http://bad.test/"}"#,
    )
    .unwrap();
    assert!(Sources::load(&paths.home, None).is_err());
    assert!(!Program::new(&paths).initial);
    fs::write(root.path().join(STATE), b"broken").unwrap();
    assert!(Cache::load(&paths.home, GITHUB).latest.is_none());
    let cache = Cache {
        source: MIRROR.into(),
        latest: Some(Release {
            asset: "other.exe".into(),
            ..release()
        }),
        ..Default::default()
    };
    cache.save(&paths.home).unwrap();
    assert!(Cache::load(&paths.home, MIRROR).latest.is_none());
}

#[cfg(feature = "portable")]
mod handoff;
