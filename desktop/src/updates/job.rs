//! Bounded, isolated network worker. The map process never waits for HTTP.
use super::{
    Release,
    worker::{self, Worker},
};
use crate::Paths;
use anyhow::{Result, bail, ensure};
use serde::Deserialize;
use std::{fs, path::PathBuf};
use tempfile::TempDir;

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum Line {
    Release(Release),
    Progress(u8),
    Installed(bool),
    Error(String),
}

pub enum Output {
    Release(Release),
    Progress(u8),
    Installed(PathBuf),
}

pub struct Job {
    process: Worker<Line>,
    destination: Option<TempDir>,
}

impl Job {
    pub fn start(paths: &Paths, release: Option<(&Release, bool)>) -> Result<Self> {
        let mut command = worker::command(paths, "worker/updates.py");
        let destination = if let Some((info, online)) = release {
            ensure!(info.valid(), "发布信息无效，请重新检查");
            let root = paths.home.join("maps");
            fs::create_dir_all(&root)?;
            let dir = tempfile::Builder::new()
                .prefix(&format!("Gucia-{}-", info.tag))
                .tempdir_in(&root)?;
            command
                .args([
                    if online { "online" } else { "install" },
                    &info.tag,
                    &info.sha,
                ])
                .arg(dir.path());
            Some(dir)
        } else {
            command.arg("check");
            None
        };
        let process = Worker::spawn(command, destination.is_some())?;
        Ok(Self {
            process,
            destination,
        })
    }

    pub fn downloading(&self) -> bool {
        self.destination.is_some()
    }

    pub fn poll(&mut self) -> Result<Option<Output>> {
        match self.process.poll()? {
            Some(Line::Error(message)) => bail!("{message}"),
            Some(Line::Release(info)) if !self.downloading() && info.valid() => {
                Ok(Some(Output::Release(info)))
            }
            Some(Line::Progress(value)) if self.downloading() && value <= 100 => {
                Ok(Some(Output::Progress(value)))
            }
            Some(Line::Installed(true)) if self.downloading() => {
                let dir = self.destination.take().unwrap();
                ensure!(
                    crate::paths::complete(dir.path()),
                    "网页包不完整，当前地图未更换"
                );
                Ok(Some(Output::Installed(dir.keep())))
            }
            None => Ok(None),
            _ => bail!("更新服务未返回有效结果，请稍后重试"),
        }
    }
}
