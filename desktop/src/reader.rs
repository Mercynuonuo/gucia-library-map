//! At most one outstanding frame. A slow minimap match cannot queue obsolete positions.
use crate::{Event, Paths, tracking::Fix, windows::Game};
use anyhow::{Context, Result, ensure};
use serde::Deserialize;
use std::{
    fs::OpenOptions,
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    process::{Child, ChildStdin, Command, Stdio},
    thread,
    time::{Duration, Instant},
};
use tao::event_loop::EventLoopProxy;

#[derive(Debug, Deserialize, Default)]
#[serde(default)]
pub struct Reply {
    pub ready: bool,
    pub fix: Option<Fix>,
    pub error: Option<String>,
}

const BOOT_TIMEOUT: Duration = Duration::from_secs(40);
const FRAME_TIMEOUT: Duration = Duration::from_secs(5);

#[derive(Default)]
pub struct Reader {
    child: Option<Child>,
    pipe: Option<ChildStdin>,
    epoch: u64,
    boot: Option<Instant>,
    retry: Option<Instant>,
    failures: u8,
    healthy: Option<Instant>,
    pub pending: Option<(u64, Instant)>,
    pub ready: bool,
}

impl Reader {
    fn launch(paths: &Paths) -> Result<Child> {
        let mut command = Command::new(paths.python());
        command
            .current_dir(&paths.desktop)
            .args(["-B", "-X", "utf8", "-u", "worker/reader.py"])
            .env_remove("PYTHONPATH")
            .env_remove("PYTHONHOME")
            .env("GUCIA_MAP_ROOT", &paths.map)
            .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::from(
                OpenOptions::new()
                    .create(true)
                    .append(true)
                    .open(paths.home.join("vision.log"))?,
            ));
        if paths.demo {
            command.arg("--demo");
        }
        command
            .spawn()
            .context("无法启动定位进程，请检查定位运行环境是否完整")
    }

    /// Exercise the exact packaged worker and one reference screenshot, without
    /// starting the UI, connecting to a game or registering any shortcuts.
    pub fn check(paths: &Paths) -> Result<()> {
        ensure!(paths.demo, "自检仅允许演示模式");
        let mut child = Self::launch(paths)?;
        writeln!(
            child.stdin.take().unwrap(),
            "{}",
            serde_json::json!({"generation":1})
        )?;
        let output = child.wait_with_output()?;
        ensure!(
            output.status.success(),
            "定位进程异常，请检查演示目录下的 vision.log"
        );
        let text = String::from_utf8(output.stdout)?;
        let mut lines = text.lines();
        let ready: Reply = serde_json::from_str(lines.next().context("缺少就绪状态")?)?;
        let response: Reply = serde_json::from_str(lines.next().context("缺少定位结果")?)?;
        ensure!(ready.ready && response.fix.is_some(), "实机图未定位成功");
        print!("{text}");
        Ok(())
    }

    pub fn start(paths: &Paths, proxy: &EventLoopProxy<Event>) -> Self {
        let mut reader = Self::default();
        reader.spawn(paths, proxy, Instant::now());
        reader
    }

    fn spawn(&mut self, paths: &Paths, proxy: &EventLoopProxy<Event>, now: Instant) {
        self.retry = None;
        let Ok(mut child) = Self::launch(paths) else {
            self.failed(now);
            return;
        };
        let proxy = proxy.clone();
        let epoch = self.epoch;
        self.boot = Some(now);
        let pipe = child.stdin.take();
        let stdout = child.stdout.take().unwrap();
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let response = serde_json::from_str(&line).unwrap_or_else(|_| Reply {
                    error: Some("定位进程返回格式异常".into()),
                    ..Default::default()
                });
                if proxy.send_event(Event::Frame(epoch, response)).is_err() {
                    return;
                }
            }
            let _ = proxy.send_event(Event::Stopped(epoch));
        });
        self.child = Some(child);
        self.pipe = pipe;
    }

    pub fn current(&self, epoch: u64) -> bool {
        self.epoch == epoch && self.child.is_some()
    }

    pub fn connected(&mut self) {
        self.boot = None;
        self.ready = true;
        self.healthy = Some(Instant::now());
    }

    pub fn status(&self) -> Option<&'static str> {
        if self.retry.is_some() {
            Some("定位中断，稍后自动重试 · 可在随行设置中重启定位")
        } else if self.boot.is_some() && self.failures > 0 {
            Some("正在恢复定位")
        } else {
            None
        }
    }

    fn timed_out(&self, now: Instant) -> bool {
        self.boot
            .is_some_and(|start| now.saturating_duration_since(start) > BOOT_TIMEOUT)
            || self
                .pending
                .is_some_and(|(_, start)| now.saturating_duration_since(start) > FRAME_TIMEOUT)
    }

    pub fn failed(&mut self, now: Instant) {
        self.stop();
        let delay = (1u64 << self.failures.min(5)).min(30);
        self.failures = self.failures.saturating_add(1);
        self.retry = Some(now + Duration::from_secs(delay));
    }

    pub fn restart(&mut self, paths: &Paths, proxy: &EventLoopProxy<Event>) {
        self.stop();
        self.failures = 0;
        self.spawn(paths, proxy, Instant::now());
    }

    pub fn tick(&mut self, paths: &Paths, proxy: &EventLoopProxy<Event>, now: Instant) -> bool {
        if self.timed_out(now) {
            self.failed(now);
            return true;
        }
        if self.retry.is_some_and(|at| now >= at) {
            self.spawn(paths, proxy, now);
            return true;
        }
        if self.failures > 0
            && self
                .healthy
                .is_some_and(|at| now.saturating_duration_since(at) >= Duration::from_secs(15))
        {
            self.failures = 0;
        }
        false
    }

    // Invalidate queued frames and EOF from this worker before starting another.
    // Only a child we spawned can be retired. Normal exit is by closing stdin.
    pub fn stop(&mut self) {
        self.epoch = self.epoch.wrapping_add(1);
        self.ready = false;
        self.boot = None;
        self.healthy = None;
        self.pending = None;
        self.retry = None;
        drop(self.pipe.take());
        if let Some(mut child) = self.child.take() {
            let deadline = Instant::now() + Duration::from_millis(350);
            loop {
                match child.try_wait() {
                    Ok(Some(_)) => break,
                    Ok(None) if Instant::now() < deadline => {
                        thread::sleep(Duration::from_millis(10))
                    }
                    _ => {
                        if child.kill().is_ok() {
                            let _ = child.wait();
                        }
                        break;
                    }
                }
            }
        }
    }

    pub fn request(
        &mut self,
        game: Option<Game>,
        calibration: Option<[f64; 3]>,
        generation: u64,
    ) -> Result<()> {
        if self.ready && self.pending.is_none() {
            let request = serde_json::json!({
                "generation":generation,"calibration":calibration,
                "hwnd":game.map(|g|g.hwnd),"pid":game.map(|g|g.pid),
            });
            let start = Instant::now();
            writeln!(self.pipe.as_mut().context("定位进程已关闭")?, "{request}")?;
            self.pending = Some((generation, start));
        }
        Ok(())
    }
}

impl Drop for Reader {
    fn drop(&mut self) {
        self.stop();
    }
}

#[test]
fn timeouts_and_bounded_retries_do_not_reuse_old_epochs() {
    let start = Instant::now();
    let mut reader = Reader::default();
    reader.boot.replace(start);
    assert!(!reader.timed_out(start + BOOT_TIMEOUT));
    assert!(reader.timed_out(start + BOOT_TIMEOUT + Duration::from_millis(1)));
    reader.connected();
    reader.pending = Some((0, start));
    assert!(!reader.timed_out(start + FRAME_TIMEOUT));
    assert!(reader.timed_out(start + FRAME_TIMEOUT + Duration::from_millis(1)));
    for seconds in [1, 2, 4, 8, 16, 30, 30, 30] {
        let epoch = reader.epoch;
        reader.failed(start);
        assert!(!reader.current(epoch));
        assert!(reader.pending.is_none() && !reader.ready);
        assert_eq!(reader.retry, Some(start + Duration::from_secs(seconds)));
    }
}
