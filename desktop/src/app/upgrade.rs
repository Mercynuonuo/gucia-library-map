use super::App;
use crate::{
    program::{Request, acknowledge_startup},
    windows,
};
use std::time::{Duration, Instant};

impl App {
    pub(super) fn program_action(&mut self, request: Request) {
        if self.closing || self.verifying_since.is_some() {
            return;
        }
        if matches!(request, Request::Download)
            && (self.pending_map.is_some()
                || self.downloaded.is_some()
                || self.updates.downloading())
        {
            self.program.fail("请先等地图更新完成");
            return;
        }
        if !matches!(request, Request::Cancel) && windows::foreground() != self.map.hwnd() {
            return;
        }
        if let Err(error) = self.program.request(&self.paths, self.map.hwnd(), request) {
            self.program.fail(error);
        }
        self.dirty = true;
    }

    pub(super) fn update_program(&mut self, now: Instant) {
        if let Some(since) = self.verifying_since {
            // Do not show the optional UAC dialog while the installer waits for
            // the map bridge and reader. A failed boot returns to the old EXE.
            if self.revision != 0 && self.reader.ready && self.error.is_none() {
                if !acknowledge_startup() {
                    self.closing = true;
                }
                self.verifying_since = None;
            } else if now.saturating_duration_since(since) > Duration::from_secs(65) {
                self.closing = true;
            }
            return;
        }
        if self.revision == 0 {
            return;
        }
        if let Err(error) = self.program.poll(&self.paths) {
            self.program.fail(error);
        }
        if self.program.ready()
            && !self.writing
            && !self.editing
            && !self.configuring
            && !self.suspended
            && self.guide.is_none()
            && !self.peeking
            && !self.viewing_photo()
            && self.pending_map.is_none()
            && self.downloaded.is_none()
            && !self.updates.downloading()
        {
            if !self.save_settings() {
                self.program.fail("未能保存当前设置，已取消程序更新");
            } else if let Err(error) = self.program.commit() {
                self.program.fail(error);
            } else {
                self.closing = true;
            }
        }
        self.dirty |= self.program.dirty;
    }
}
