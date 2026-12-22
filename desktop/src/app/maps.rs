//! Keep the previous folder until both the page and the reader are ready.
//! Early exits, incompatible pages and bad folders cannot poison the next boot.
use super::App;
use crate::{controls::Action, paths, windows};
use anyhow::{Result, ensure};
use std::{
    path::PathBuf,
    time::{Duration, Instant},
};

impl App {
    pub(super) fn map_action(&mut self, action: Action) {
        if self.program.installing()
            && matches!(
                action,
                Action::ChooseMap | Action::OnlineMap | Action::OfflineMap | Action::PreviousMap
            )
        {
            self.notify("请先取消程序更新或等待程序重启");
            return;
        }
        if self.pending_map.is_some() || self.downloaded.is_some() {
            self.notify("地图正在切换，请稍候");
            return;
        }
        if action == Action::ChooseMap {
            if let Err(error) = self.choose_map() {
                windows::message(&format!("无法切换地图目录\n{error:#}"));
            }
            return;
        }
        match self.updates.act(&self.paths, action) {
            Ok(path) => self.downloaded = path,
            Err(error) => self.updates.fail(error),
        }
    }

    fn choose_map(&mut self) -> Result<()> {
        ensure!(
            !self.writing && !self.updates.downloading(),
            "请等收录或下载完成后再选择地图"
        );
        ensure!(
            std::env::var_os("GUCIA_MAP_ROOT").is_none(),
            "当前使用 GUCIA_MAP_ROOT 指定的地图，请先取消此环境变量。"
        );
        self.map.focus();
        if let Some(path) = paths::choose_folder(self.map.hwnd(), &self.paths.map)? {
            self.switch_map(path)?;
        }
        Ok(())
    }

    pub(super) fn update_map(&mut self, now: Instant) {
        if let Some((_, since)) = &self.pending_map {
            let elapsed = now.saturating_duration_since(*since);
            let ready = self.revision != 0 && self.reader.ready && !self.switching;
            if ready
                || (self.revision == 0
                    && (self.error.is_some() || elapsed > Duration::from_secs(15)))
                || elapsed > Duration::from_secs(45)
            {
                let (old, _) = self.pending_map.take().unwrap();
                if ready && paths::remember(&self.paths.home, &self.paths.map).is_ok() {
                    self.updates.changed(&self.paths, old);
                    self.notify("已切换地图，收录进度继续沿用");
                } else {
                    let message = if self.activate_map(old).is_ok() {
                        "新版地图未能正常载入，已切回原目录"
                    } else {
                        self.switching = false;
                        "切换失败，请从托盘重新选择地图目录"
                    };
                    self.updates.fail(message);
                    self.notify(message);
                }
                self.dirty = true;
            }
            return;
        }
        if self.revision == 0 {
            return;
        }
        match self.updates.poll(&self.paths, &mut self.dirty) {
            Ok(Some(path)) => self.downloaded = Some(path),
            Ok(None) => (),
            Err(error) => {
                self.updates.fail(error);
                self.dirty = true;
            }
        }
        if !self.writing
            && !self.editing
            && !self.configuring
            && self.guide.is_none()
            && !self.peeking
            && !self.viewing_photo()
            && !self.suspended
            && let Some(path) = self.downloaded.take()
            && let Err(error) = self.switch_map(path)
        {
            self.updates.fail(error);
            self.dirty = true;
        }
    }

    pub(crate) fn switch_map(&mut self, path: PathBuf) -> Result<()> {
        ensure!(paths::complete(&path), "目录缺少地图文件，当前地图未更换");
        if self
            .paths
            .map
            .canonicalize()
            .ok()
            .is_some_and(|current| path.canonicalize().ok() == Some(current))
        {
            self.notify("已在使用这个地图目录");
            return Ok(());
        }
        let old = self.paths.map.clone();
        self.activate_map(path)?;
        self.pending_map = Some((old, Instant::now()));
        Ok(())
    }

    fn activate_map(&mut self, path: PathBuf) -> Result<()> {
        self.host.change_root(&self.paths, &path)?;
        if let Err(error) = self.map.web.reload() {
            let _ = self.host.change_root(&self.paths, &self.paths.map);
            return Err(error.into());
        }
        self.paths.map = path;
        self.switching = true;
        self.revision = 0;
        self.track = Default::default();
        self.suspended = true;
        self.configuring = false;
        self.editing = false;
        self.peeking = false;
        self.undo = false;
        self.error = None;
        self.hud = None;
        self.hud_failed = false;
        self.mini = None;
        self.mini_failed = false;
        self.reset();
        self.center = true;
        if let Some(overlay) = &mut self.overlay {
            overlay.reload();
        }
        self.reader.restart(&self.paths, &self.host.proxy);
        Ok(())
    }
}
