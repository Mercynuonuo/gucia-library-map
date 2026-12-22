//! Map releases are independent of the companion executable. Only the first
//! launch without a usable map bootstraps a cache. Later checks are read-only.
mod job;
pub mod media;
pub(crate) mod worker;

use crate::{Paths, controls::Action, paths, profile::write_atomic, windows::startup::Startup};
use anyhow::{Result, bail, ensure};
use job::{Job, Output};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const DAY: u64 = 24 * 60 * 60;
const STATE: &str = "map-updates.json";

fn timestamp() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

pub(crate) fn version(tag: &str) -> Option<[u32; 3]> {
    let mut parts = tag.strip_prefix('v')?.split('.');
    let mut result = [0; 3];
    for number in &mut result {
        let part = parts.next()?;
        if part.len() > 6 || !part.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        *number = part.parse().ok()?;
    }
    parts.next().is_none().then_some(result)
}

fn local_version(root: &Path) -> Option<String> {
    let index = fs::read_to_string(root.join("index.html")).ok()?;
    let rest = index.split_once("window.APP_VERSION")?.1;
    let tag = rest
        .trim_start()
        .strip_prefix('=')?
        .trim_start()
        .strip_prefix(['\'', '"'])?
        .split(['\'', '"', ' ', '·'])
        .next()?;
    version(tag).map(|_| tag.to_owned())
}

fn previous_label(home: &Path, map: &Path) -> Option<String> {
    let source = if media::managed(home, map) {
        "在线"
    } else {
        "本地"
    };
    local_version(map).map(|version| format!("{source} {version}"))
}

#[derive(Serialize, Deserialize, Clone)]
struct Release {
    tag: String,
    size: u64,
    sha: String,
}

impl Release {
    fn valid(&self) -> bool {
        version(&self.tag).is_some()
            && (1..=512 * 1024 * 1024).contains(&self.size)
            && self.sha.len() == 64
            && self.sha.bytes().all(|x| x.is_ascii_hexdigit())
    }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Cache {
    disabled: bool,
    attempted: u64,
    checked: u64,
    latest: Option<Release>,
    previous: Option<PathBuf>,
}

impl Cache {
    fn load(home: &Path) -> Self {
        let mut state: Self = fs::read(home.join(STATE))
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or_default();
        state.latest = state.latest.filter(Release::valid);
        state.previous = state
            .previous
            .filter(|p| p.is_absolute() && paths::complete(p));
        state
    }

    fn save(&self, home: &Path) -> Result<()> {
        write_atomic(&home.join(STATE), &serde_json::to_vec_pretty(self)?)
    }

    fn due(&self, now: u64) -> bool {
        !self.disabled
            && (self.attempted == 0 || self.attempted > now || now - self.attempted >= DAY)
    }

    fn checked(&mut self, release: Release) {
        self.checked = timestamp();
        self.attempted = self.checked;
        self.latest = Some(release);
    }
}

/// Called only when there is no remembered or adjacent map. No EXE is
/// downloaded. The same scoped fetcher is used by the in-app update dialog.
pub fn bootstrap(paths: &Paths, splash: &Startup) -> Result<PathBuf> {
    let mut cache = Cache::load(&paths.home);
    ensure!(!cache.disabled, "自动检查已关闭，请选择本地地图");
    splash.update("正在连接原作者的 GitHub 发布页", 30);
    let mut job = Job::start(paths, None)?;
    loop {
        match job.poll()? {
            Some(Output::Release(info)) => {
                job = Job::start(paths, Some((&info, true)))?;
                cache.checked(info);
                splash.update("首次载入原版网页与定位底图", 32);
            }
            Some(Output::Progress(n)) => {
                splash.update("首次载入原版网页与定位底图", 32 + n * 2 / 3)
            }
            Some(Output::Installed(path)) => {
                cache.save(&paths.home)?;
                return Ok(path);
            }
            None => std::thread::sleep(Duration::from_millis(25)),
        }
    }
}

pub struct Updates {
    cache: Cache,
    enabled: bool,
    auto_pending: bool,
    current: Option<String>,
    previous: Option<String>,
    online: bool,
    job: Option<Job>,
    progress: u8,
    error: Option<String>,
}

impl Updates {
    pub fn new(paths: &Paths) -> Self {
        let cache = Cache::load(&paths.home);
        let enabled = !paths.demo && std::env::var_os("GUCIA_MAP_ROOT").is_none();
        let previous = cache
            .previous
            .as_deref()
            .and_then(|map| previous_label(&paths.home, map));
        Self {
            enabled,
            auto_pending: enabled && !cfg!(test) && cache.due(timestamp()),
            current: local_version(&paths.map),
            online: media::managed(&paths.home, &paths.map),
            previous,
            cache,
            job: None,
            progress: 0,
            error: None,
        }
    }

    pub fn view(&self) -> Value {
        let latest = self.cache.latest.as_ref();
        let busy = self.job.as_ref().map(|job| {
            if job.downloading() {
                "download"
            } else {
                "check"
            }
        });
        json!({
            "enabled": self.enabled, "auto": !self.cache.disabled, "online": self.online,
            "current": self.current, "latest": latest.map(|l| &l.tag), "available": self.newer(),
            "size": latest.map(|l| l.size), "previous": self.cache.previous.as_ref().map(|f|
                self.previous.as_deref().or_else(||f.file_name()?.to_str()).unwrap_or("本地目录")),
            "checked": self.cache.checked, "busy": busy, "progress": self.progress,
            "error": self.error,
        })
    }

    fn newer(&self) -> bool {
        let current = self.current.as_deref().and_then(version);
        let latest = self
            .cache
            .latest
            .as_ref()
            .and_then(|info| version(&info.tag));
        matches!((current, latest), (Some(old), Some(new)) if new > old)
    }

    pub fn downloading(&self) -> bool {
        self.job.as_ref().is_some_and(Job::downloading)
    }

    pub fn cancel(&mut self) {
        self.job = None;
        self.auto_pending = false;
    }

    pub fn fail(&mut self, message: impl ToString) {
        self.job = None;
        self.error = Some(message.to_string());
    }

    pub fn changed(&mut self, paths: &Paths, previous: PathBuf) {
        self.previous = previous_label(&paths.home, &previous);
        self.cache.previous = Some(previous);
        self.current = local_version(&paths.map);
        self.online = media::managed(&paths.home, &paths.map);
        self.error = self
            .cache
            .save(&paths.home)
            .err()
            .map(|_| "未能保存上一份地图的位置".into());
    }

    pub fn act(&mut self, paths: &Paths, action: Action) -> Result<Option<PathBuf>> {
        use Action::*;
        ensure!(self.enabled, "演示或指定地图目录时不支持在线更新");
        self.auto_pending = false;
        self.error = None;
        if action == CancelUpdate {
            self.cancel();
            return Ok(None);
        }
        if action == AutoUpdate {
            self.cache.disabled = !self.cache.disabled;
            if let Err(error) = self.cache.save(&paths.home) {
                self.cache.disabled = !self.cache.disabled;
                return Err(error);
            }
            return Ok(None);
        }
        ensure!(self.job.is_none(), "请等待当前任务结束");
        self.progress = 0;
        match action {
            PreviousMap => {
                if let Some(path) = self.cache.previous.as_ref().filter(|p| paths::complete(p)) {
                    return Ok(Some(path.clone()));
                }
                bail!("上一份地图已移动，请重新选择地图目录")
            }
            CheckMap => {
                self.cache.attempted = timestamp();
                self.cache.save(&paths.home)?;
                self.job = Some(Job::start(paths, None)?);
            }
            OnlineMap | OfflineMap => {
                let Some(info) = &self.cache.latest else {
                    bail!("请先检查地图更新")
                };
                ensure!(
                    self.current.as_deref().and_then(version) <= version(&info.tag),
                    "本地地图版本较新，已保留当前地图"
                );
                self.job = Some(Job::start(paths, Some((info, action == OnlineMap)))?);
            }
            _ => {}
        }
        Ok(None)
    }

    /// Returns a newly verified directory. The caller commits it after the
    /// page and the positioning worker have both acknowledged the new map.
    pub fn poll(&mut self, paths: &Paths, dirty: &mut bool) -> Result<Option<PathBuf>> {
        if self.auto_pending {
            *dirty = true;
            self.act(paths, Action::CheckMap)?;
        }
        let Some(job) = self.job.as_mut() else {
            return Ok(None);
        };
        let Some(out) = job.poll()? else {
            return Ok(None);
        };
        *dirty = true;
        match out {
            Output::Release(info) => {
                self.job = None;
                self.cache.checked(info);
                self.cache.save(&paths.home)?;
            }
            Output::Progress(value) => self.progress = value,
            Output::Installed(path) => {
                self.job = None;
                return Ok(Some(path));
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compare_releases_numerically_and_never_offer_a_downgrade() {
        assert!(version("v1.10.0") > version("v1.9.9"));
        for tag in [
            "v1.1.0-rc",
            "v1.2",
            "v+1.2.3",
            "../../map",
            "v2..2",
            "v1.1.0.exe",
        ] {
            assert_eq!(version(tag), None);
        }
        let home = tempfile::tempdir().unwrap();
        let paths = Paths {
            home: home.path().into(),
            map: home.path().into(),
            demo: false,
            desktop: PathBuf::new(),
        };
        fs::write(
            paths.map.join("index.html"),
            "window.APP_VERSION = 'v1.10.0 · 2026-01-01'",
        )
        .unwrap();
        let mut state = Updates::new(&paths);
        state.cache.checked(Release {
            tag: "v1.9.9".into(),
            size: 100,
            sha: "a".repeat(64),
        });
        assert!(!state.newer());
        assert!(state.act(&paths, Action::OnlineMap).is_err());
        assert!(state.job.is_none());
        state.cache.latest.as_mut().unwrap().tag = "v2.0.0".into();
        assert!(state.newer());
    }

    #[test]
    fn automatic_check_is_bounded_and_can_be_disabled() {
        let dir = tempfile::tempdir().unwrap();
        let mut cache = Cache::load(dir.path());
        assert!(cache.due(100));
        cache.attempted = 100;
        assert!(!cache.due(100 + DAY - 1));
        assert!(cache.due(100 + DAY));
        cache.disabled = true;
        cache.save(dir.path()).unwrap();
        assert!(!Cache::load(dir.path()).due(100 + DAY));
        assert!(Cache::load(dir.path()).latest.is_none());
    }

    #[test]
    fn demo_never_updates_or_creates_a_network_worker() {
        let dir = tempfile::tempdir().unwrap();
        let paths = Paths {
            desktop: dir.path().into(),
            map: dir.path().into(),
            home: dir.path().into(),
            demo: true,
        };
        let mut state = Updates::new(&paths);
        for action in [
            Action::CheckMap,
            Action::OnlineMap,
            Action::OfflineMap,
            Action::PreviousMap,
        ] {
            assert!(state.act(&paths, action).is_err());
        }
        assert!(!state.auto_pending && state.job.is_none());
        assert!(!dir.path().join(STATE).exists());
    }
}
