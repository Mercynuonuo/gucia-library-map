//! Bounded background IPC shared by the independent app and map release jobs.
use crate::Paths;
use anyhow::{Context, Result, bail, ensure};
use serde::de::DeserializeOwned;
use std::{
    io::{BufRead, BufReader, Write},
    os::windows::process::CommandExt,
    process::{Child, Command, Stdio},
    sync::mpsc::{self, Receiver, TryRecvError},
    thread,
    time::{Duration, Instant},
};

pub struct Worker<T> {
    child: Option<Child>,
    messages: Receiver<T>,
    deadline: Instant,
}

pub fn command(paths: &Paths, script: &str) -> Command {
    let mut command = Command::new(paths.python());
    command
        .current_dir(&paths.desktop)
        .args(["-I", "-B", "-X", "utf8", "-u", script])
        .creation_flags(0x0800_0000)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    command
}

impl<T: DeserializeOwned + Send + 'static> Worker<T> {
    pub fn spawn(mut command: Command, download: bool) -> Result<Self> {
        let mut child = command.spawn().context("更新模块未能启动")?;
        let stdout = child.stdout.take().unwrap();
        let (tx, messages) = mpsc::channel();
        thread::spawn(move || {
            for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                let Ok(msg) = serde_json::from_str(&line) else {
                    break;
                };
                if tx.send(msg).is_err() {
                    break;
                }
            }
        });
        let seconds = if download { 900 } else { 35 };
        Ok(Self {
            child: Some(child),
            messages,
            deadline: Instant::now() + Duration::from_secs(seconds),
        })
    }

    pub fn poll(&self) -> Result<Option<T>> {
        ensure!(Instant::now() < self.deadline, "访问更新源超时，请稍后再试");
        match self.messages.try_recv() {
            Ok(msg) => Ok(Some(msg)),
            Err(TryRecvError::Empty) => Ok(None),
            _ => bail!("更新服务未返回有效结果，请稍后重试"),
        }
    }

    // Only the EXE installer uses this. After commit it must outlive the map.
    pub fn commit(&mut self) -> Result<()> {
        let child = self.child.as_mut().context("更新程序已退出")?;
        ensure!(child.try_wait()?.is_none(), "更新程序已退出");
        child
            .stdin
            .take()
            .context("更新程序不可用")?
            .write_all(b"commit\n")?;
        drop(self.child.take());
        Ok(())
    }
}

impl<T> Drop for Worker<T> {
    fn drop(&mut self) {
        if let Some(child) = &mut self.child
            && child.try_wait().ok().flatten().is_none()
        {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}
