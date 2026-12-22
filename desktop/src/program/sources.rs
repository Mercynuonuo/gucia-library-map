//! User-selected application publishers, separate from map and release caches.
//! A distributor may suggest sources beside the EXE, never activate one.
use crate::profile;
use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};
use std::{fs, io::ErrorKind, path::Path};
use url::Url;

const CONFIG: &str = "program-sources.json";

fn repository(name: &str) -> Result<String> {
    let name = name.strip_suffix('/').unwrap_or(name);
    let name = name.strip_suffix(".git").unwrap_or(name);
    let (owner, repo) = name.split_once('/').unwrap_or_default();
    let valid = |b: u8| b.is_ascii_alphanumeric() || b == b'-';
    ensure!(
        (1..=39).contains(&owner.len())
            && !owner.starts_with('-')
            && !owner.ends_with('-')
            && owner.bytes().all(valid)
            && (1..=100).contains(&repo.len())
            && !matches!(repo, "." | "..")
            && repo.bytes().all(|b| valid(b) || b == b'_' || b == b'.'),
        "请填写 GitHub 的所有者/仓库名，或 HTTPS 更新清单地址"
    );
    Ok(name.into())
}

pub(super) fn normalize(input: &str) -> Result<String> {
    let raw = input.trim();
    if raw.is_empty() {
        return Ok(String::new());
    }
    if !raw.starts_with("https://") {
        return repository(raw);
    }
    // No secrets, fragments, HTML pages, query parameters or relative paths.
    ensure!(
        raw.len() <= 1024
            && raw
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._~:/".contains(&b))
            && !raw[8..].starts_with('/')
            && !raw[8..].contains("//")
            && !raw.split('/').any(|v| v == "." || v == ".."),
        "请使用不含凭据、参数或相对路径的 HTTPS 地址"
    );
    let mut url = Url::parse(raw).context("HTTPS 更新地址格式不正确")?;
    let host = url.host_str().context("缺少更新服务器名")?;
    if host == "github.com" || host == "www.github.com" {
        ensure!(url.port().is_none(), "GitHub 仓库地址不应指定端口");
        return repository(&url.path()[1..]);
    }
    ensure!(
        host.contains('.')
            && host.split('.').all(|part| !part.is_empty()
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')),
        "请填写完整的 HTTPS 域名"
    );
    if !url.path().ends_with(".json") {
        let path = url.path().trim_end_matches('/');
        ensure!(
            !path.rsplit('/').next().unwrap_or("").contains('.'),
            "请填写更新目录或以 .json 结尾的版本清单地址"
        );
        url.set_path(&format!("{path}/latest.json"));
    }
    ensure!(url.as_str().len() <= 1024, "更新地址过长");
    Ok(url.into())
}

pub(super) fn display(source: &str) -> String {
    if source.starts_with("https://") {
        source.to_owned()
    } else {
        format!("https://github.com/{source}")
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(default)]
pub(super) struct Sources {
    pub active: String,
    pub sources: Vec<String>,
    pub automatic: bool,
}

impl Default for Sources {
    fn default() -> Self {
        Self {
            active: String::new(),
            sources: vec![],
            automatic: true,
        }
    }
}

fn read(path: &Path) -> Result<Option<Sources>> {
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e).context("无法读取 program-sources.json"),
    };
    let bytes = bytes.strip_prefix(b"\xef\xbb\xbf").unwrap_or(&bytes);
    Ok(Some(
        serde_json::from_slice(bytes).context("请检查 program-sources.json 的格式")?,
    ))
}

impl Sources {
    pub fn load(home: &Path, bin: Option<&Path>) -> Result<Self> {
        let mut result = Self::default();
        let entries = if let Some(config) = read(&home.join(CONFIG))? {
            result.automatic = config.automatic;
            result.activate(normalize(&config.active)?);
            config.sources
        } else if let Some(dir) = bin {
            // The optional adjacent file is a first-run list only. Even a
            // nonempty "active" value there must not initiate a request.
            read(&dir.join(CONFIG))?.unwrap_or_default().sources
        } else {
            vec![]
        };
        for input in entries {
            let name = normalize(&input)?;
            result.remember(&name);
        }
        Ok(result)
    }

    fn remember(&mut self, name: &str) {
        if !name.is_empty() && !self.sources.iter().any(|s| s == name) {
            self.sources.push(name.into());
        }
    }

    pub fn activate(&mut self, name: String) {
        self.remember(&name);
        self.active = name;
    }

    pub fn forget(&mut self, name: &str) {
        self.sources.retain(|s| s != name);
        if self.active == name {
            self.active.clear();
        }
    }

    pub fn save(&self, home: &Path) -> Result<()> {
        profile::write_atomic(&home.join(CONFIG), &serde_json::to_vec_pretty(self)?)
            .context("无法保存程序更新源配置")
    }
}
