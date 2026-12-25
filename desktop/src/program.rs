//! Opt-in executable releases. A map update can never set the program source,
//! select a binary, or approve a process restart.
mod sources;
use crate::{
    Paths, identity, profile,
    updates::{
        version,
        worker::{self, Worker},
    },
    windows,
};
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sources::Sources;
use std::{
    fs::{self, File, OpenOptions},
    io,
    os::windows::fs::OpenOptionsExt,
    path::Path,
    time::{SystemTime, UNIX_EPOCH},
};
use tempfile::TempDir;

const CURRENT: &str = concat!("v", env!("CARGO_PKG_VERSION"));
const STATE: &str = "program-updates.json";
const DAY: u64 = 86_400;

#[cfg(test)]
mod tests;

#[derive(Debug, Deserialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum Request {
    Save { source: String },
    Forget { source: String },
    Automatic { enabled: bool },
    Check,
    Download,
    Cancel,
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[derive(Clone, Deserialize, Serialize)]
struct Release {
    tag: String,
    asset: String,
    notes: String,
    sha: String,
    size: u64,
}

impl Release {
    fn valid(&self) -> bool {
        let Some([a, b, c]) = version(&self.tag) else {
            return false;
        };
        let base = format!("Gucia-Companion-{}-windows-x64", self.tag);
        self.tag == format!("v{a}.{b}.{c}")
            && a.max(b).max(c) <= 65535
            && (self.asset == format!("{base}.zip")
                || self.asset == format!("{base}.exe")
                || matches!(self.asset.as_str(), "随行地图.exe" | "gucia-companion.exe"))
            && self.sha.len() == 64
            && self.sha.bytes().all(|c| c.is_ascii_hexdigit())
            && (1..=256 * 1024 * 1024).contains(&self.size)
            && self.notes.len() <= 24576
    }

    fn newer(&self) -> bool {
        version(&self.tag) > version(CURRENT)
    }
}

#[derive(Clone, Default, Deserialize, Serialize)]
#[serde(default)]
struct Cache {
    source: String,
    attempted: u64,
    checked: u64,
    latest: Option<Release>,
}

impl Cache {
    fn load(home: &Path, source: &str) -> Self {
        let mut cache: Self = fs::read(home.join(STATE))
            .ok()
            .and_then(|s| serde_json::from_slice(&s).ok())
            .unwrap_or_default();
        if source.is_empty() || cache.source != source {
            return Self {
                source: source.into(),
                ..Default::default()
            };
        }
        cache.latest = cache.latest.filter(Release::valid);
        cache
    }

    fn save(&self, home: &Path) -> Result<()> {
        profile::write_atomic(&home.join(STATE), &serde_json::to_vec_pretty(self)?)
            .context("无法保存程序更新设置")
    }

    fn due(&self, time: u64) -> bool {
        !self.source.is_empty()
            && (self.attempted == 0 || time < self.attempted || time - self.attempted >= DAY)
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Line {
    Release(Release),
    Error(String),
    Progress(u8),
    Prepared(String),
}

struct Job {
    worker: Worker<Line>,
    // Release file handles before cleaning a cancelled temporary directory.
    verified: Option<File>,
    stage: Option<TempDir>,
}

fn verify(path: &Path, release: &Release, digest: &str) -> Result<File> {
    ensure!(release.valid() && release.newer(), "程序版本不可更新");
    let mut file = OpenOptions::new().read(true).share_mode(1).open(path)?;
    let mut hash = Sha256::new();
    io::copy(&mut file, &mut hash)?;
    ensure!(
        format!("{:x}", hash.finalize()) == digest
            && (!release.asset.ends_with(".exe") || release.sha == digest),
        "程序内容校验失败，已保留当前版本"
    );
    ensure!(
        identity::companion_version(path, &release.tag[1..]),
        "程序身份或版本与发布标签不一致，已保留当前版本"
    );
    Ok(file)
}

pub struct Program {
    sources: Sources,
    cache: Cache,
    enabled: bool,
    initial: bool,
    job: Option<Job>,
    progress: u8,
    error: Option<String>,
    result: Option<&'static str>,
    pub dirty: bool,
}

impl Program {
    pub fn new(paths: &Paths) -> Self {
        let enabled = cfg!(feature = "portable") && !paths.demo;
        let mut error = None;
        let (sources, cache) = if enabled {
            let exe = std::env::current_exe().ok();
            let sources = Sources::load(&paths.home, exe.as_deref().and_then(Path::parent))
                .unwrap_or_else(|e| {
                    error = Some(e.to_string());
                    Sources::default()
                });
            let cache = Cache::load(&paths.home, &sources.active);
            (sources, cache)
        } else {
            (Sources::default(), Cache::default())
        };
        let initial = enabled && sources.automatic && cache.due(now());
        let result = if std::env::args_os().any(|s| s == "--upgrade-rollback") {
            Some("新版未能正常启动，已恢复到之前的版本")
        } else if verifying_startup() {
            Some("已完成程序更新")
        } else {
            None
        };
        Self {
            sources,
            cache,
            enabled,
            initial,
            job: None,
            progress: 0,
            error,
            result,
            dirty: true,
        }
    }

    pub fn installing(&self) -> bool {
        self.job.as_ref().is_some_and(|job| job.stage.is_some())
    }

    pub fn ready(&self) -> bool {
        self.job.as_ref().is_some_and(|job| job.verified.is_some())
    }

    pub fn cancel(&mut self) {
        self.job = None;
        self.initial = false;
        self.dirty = true;
    }

    pub fn fail(&mut self, error: impl ToString) {
        self.cancel();
        self.error = Some(error.to_string());
    }

    // Release notes may be several KiB. Send them on change only.
    pub fn take_state(&mut self) -> Value {
        if !std::mem::take(&mut self.dirty) {
            return Value::Null;
        }
        let c = &self.cache;
        let busy = if self.ready() {
            Some("ready")
        } else if self.installing() {
            Some("download")
        } else if self.job.is_some() {
            Some("check")
        } else {
            None
        };
        json!({"enabled":self.enabled,"current":CURRENT,"source":self.sources.active,"sources":self.sources.sources,
            "automatic":self.sources.automatic,"latest":c.latest,"available":c.latest.as_ref().is_some_and(Release::newer),
            "checked":c.checked,"busy":busy,"progress":self.progress,"error":self.error,"result":self.result})
    }

    fn start(&mut self, paths: &Paths, download: bool) -> Result<()> {
        ensure!(
            self.enabled && !self.sources.active.is_empty(),
            "请先设置程序更新源"
        );
        let mut cmd = worker::command(paths, "worker/release.py");
        cmd.arg(&self.sources.active);
        let stage = if download {
            let info = self
                .cache
                .latest
                .as_ref()
                .filter(|r| r.newer())
                .context("暂无可安装的新版")?;
            let exe = std::env::current_exe()?;
            ensure!(
                identity::companion(&exe),
                "当前程序身份无法确认，请手动更新"
            );
            ensure!(
                windows::compat::elevated(std::process::id()) == Some(false),
                "请用普通权限启动随行地图后再更新程序"
            );
            let dir = tempfile::Builder::new()
                .prefix(".gucia-upgrade-")
                .tempdir_in(exe.parent().context("程序目录无效")?)
                .context("程序目录不可写，请移到自己的可写目录后重试")?;
            cmd.args([CURRENT, &info.tag, &info.sha, &info.asset])
                .arg(dir.path());
            Some(dir)
        } else {
            self.cache.attempted = now();
            self.cache.save(&paths.home)?;
            None
        };
        self.job = Some(Job {
            worker: Worker::spawn(cmd, download)?,
            verified: None,
            stage,
        });
        self.initial = false;
        self.progress = 0;
        self.dirty = true;
        Ok(())
    }

    fn configure(&mut self, paths: &Paths, changed: Sources) -> Result<()> {
        changed.save(&paths.home)?;
        let switching = changed.active != self.sources.active;
        if switching {
            // Never display, confirm or install the previous publisher's release.
            self.cache = Cache {
                source: changed.active.clone(),
                ..Default::default()
            };
            self.progress = 0;
        }
        self.sources = changed;
        self.dirty = true;
        self.initial = false;
        if switching {
            self.cache.save(&paths.home)?;
        }
        Ok(())
    }

    pub fn request(&mut self, paths: &Paths, owner: isize, request: Request) -> Result<()> {
        ensure!(self.enabled, "请在正式版 EXE 中设置程序更新");
        self.dirty = true;
        if matches!(request, Request::Cancel) {
            self.cancel();
            return Ok(());
        }
        if self.job.is_some() {
            return Ok(());
        }
        self.error = None;
        self.result = None;
        match request {
            Request::Save { source } => {
                let name = sources::normalize(&source)?;
                if name != self.sources.active {
                    if !name.is_empty()
                        && !windows::confirm(
                            owner,
                            "随行地图 · 确认程序更新源",
                            &format!(
                                "信任以下程序更新源吗？\n\n{}\n\n此地址将提供可执行程序。文件校验无法证明发布者身份，请核对完整地址。保存后会立即检查一次正式版。",
                                sources::display(&name)
                            ),
                        )
                    {
                        self.error = Some("已取消，更新源未更改".into());
                        return Ok(());
                    }
                    let mut changed = self.sources.clone();
                    changed.activate(name);
                    self.configure(paths, changed)?;
                }
                if !self.sources.active.is_empty() {
                    self.start(paths, false)?;
                }
            }
            Request::Forget { source } => {
                ensure!(
                    self.sources.sources.contains(&source),
                    "未找到已保存的更新源"
                );
                if windows::confirm(
                    owner,
                    "随行地图 · 移除更新源",
                    &format!(
                        "从列表移除以下更新源吗？\n\n{}\n\n若当前正在使用它，程序更新检查将停用。",
                        sources::display(&source)
                    ),
                ) {
                    let mut changed = self.sources.clone();
                    changed.forget(&source);
                    self.configure(paths, changed)?;
                }
            }
            Request::Automatic { enabled } => {
                ensure!(!self.sources.active.is_empty(), "请先设置程序更新源");
                self.configure(
                    paths,
                    Sources {
                        automatic: enabled,
                        ..self.sources.clone()
                    },
                )?;
            }
            Request::Check => self.start(paths, false)?,
            Request::Download => {
                let info = self
                    .cache
                    .latest
                    .as_ref()
                    .filter(|r| r.newer())
                    .context("请先检查程序更新")?;
                if windows::confirm(
                    owner,
                    "随行地图 · 下载并重启",
                    &format!(
                        "从以下更新源下载 {} 并替换当前程序吗？\n\n{}\n{}\n\n校验通过后随行地图将自动重启，保留存档和设置。游戏保持运行。请仅安装你信任的发布者提供的程序。",
                        info.tag,
                        sources::display(&self.sources.active),
                        info.asset
                    ),
                ) {
                    self.start(paths, true)?;
                }
            }
            Request::Cancel => unreachable!(),
        }
        Ok(())
    }

    pub fn poll(&mut self, paths: &Paths) -> Result<()> {
        if self.initial {
            self.start(paths, false)?;
        }
        if self.ready() {
            return Ok(());
        }
        let Some(job) = self.job.as_ref() else {
            return Ok(());
        };
        let Some(event) = job.worker.poll()? else {
            return Ok(());
        };
        self.dirty = true;
        match event {
            Line::Error(message) => bail!("{message}"),
            Line::Release(info) if job.stage.is_none() && info.valid() => {
                self.job = None;
                self.cache.latest = Some(info);
                self.cache.checked = now();
                self.cache.save(&paths.home)?;
            }
            Line::Progress(n) if job.stage.is_some() && n <= 100 => self.progress = n,
            Line::Prepared(digest) if job.stage.is_some() => {
                let path = job.stage.as_ref().unwrap().path().join("next.exe");
                let file = verify(&path, self.cache.latest.as_ref().unwrap(), &digest)?;
                self.job.as_mut().unwrap().verified = Some(file);
                self.progress = 100;
            }
            _ => bail!("无法识别程序更新信息"),
        }
        Ok(())
    }

    pub fn commit(&mut self) -> Result<()> {
        ensure!(self.ready(), "更新尚未完成校验");
        let mut job = self.job.take().unwrap();
        job.worker.commit()?;
        // The one-shot installer now owns this directory until launch or rollback.
        let _ = job.stage.take().unwrap().keep();
        Ok(())
    }
}

pub fn verifying_startup() -> bool {
    std::env::args_os().any(|s| s == "--upgrade-started")
}

pub fn acknowledge_startup() -> bool {
    use std::io::Write;
    let mut out = io::stdout().lock();
    writeln!(out, "gucia-ready {CURRENT}")
        .and_then(|_| out.flush())
        .is_ok()
}
