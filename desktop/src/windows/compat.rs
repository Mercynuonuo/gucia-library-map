//! Privilege boundary for the optional hold shortcut. Never elevate the map,
//! the web view or Python. Nothing from a web message selects the executable.
use super::{Game, is_client, wide};
use crate::bridge::{Channel, HELD, STOP};
use anyhow::{Context, Result, ensure};
use std::{
    fs::{self, OpenOptions},
    io::{self, Read, Write},
    mem::size_of,
    os::windows::{ffi::OsStrExt, fs::OpenOptionsExt},
    path::{Path, PathBuf},
    ptr,
    sync::atomic::Ordering::SeqCst,
    time::{Duration, Instant},
};
use windows_sys::{
    Win32::{
        Foundation::{CloseHandle, ERROR_CANCELLED, HANDLE, WAIT_TIMEOUT},
        Security::{GetTokenInformation, TOKEN_ELEVATION, TOKEN_QUERY, TokenElevation},
        System::{Com::CoCreateGuid, Threading::*},
        UI::{Shell::*, WindowsAndMessaging::*},
    },
    core::GUID,
};

#[cfg(feature = "portable")]
const HELPER: &[u8] = include_bytes!(env!("GUCIA_COMPAT_BIN"));
#[cfg(not(feature = "portable"))]
const HELPER: &[u8] = &[];

struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.0) };
    }
}

pub(crate) fn elevated(pid: u32) -> Option<bool> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let process = Handle(handle);
        let mut token = ptr::null_mut();
        if OpenProcessToken(process.0, TOKEN_QUERY, &mut token) == 0 {
            return None;
        }
        let token = Handle(token);
        let mut info = TOKEN_ELEVATION::default();
        let mut len = 0;
        let ok = GetTokenInformation(
            token.0,
            TokenElevation,
            ptr::from_mut(&mut info).cast(),
            size_of::<TOKEN_ELEVATION>() as u32,
            &mut len,
        );
        (ok != 0).then_some(info.TokenIsElevated != 0)
    }
}

fn higher(client: bool, game: Option<bool>, map: Option<bool>) -> bool {
    client && game == Some(true) && map == Some(false)
}

fn needed(game: Game) -> bool {
    game.exists()
        && higher(
            is_client(game.pid),
            elevated(game.pid),
            elevated(std::process::id()),
        )
}

fn nonce() -> Result<String> {
    let mut id = GUID::default();
    ensure!(
        unsafe { CoCreateGuid(&mut id) } == 0,
        "无法创建本次兼容会话"
    );
    Ok(format!(
        "{:08x}{:04x}{:04x}{:016x}",
        id.data1,
        id.data2,
        id.data3,
        u64::from_be_bytes(id.data4)
    ))
}

fn confirm(key: &str) -> bool {
    let key = if key == "\x60" {
        "反引号（数字 1 左侧）"
    } else {
        key
    };
    let question = wide(&format!(
        "白银之城正以管理员权限运行，按住「{key}」可能无法展开地图。\n\n\
        本次是否开启按键兼容模式？\n\n\
        Windows 将单独为按键助手请求授权。它只在游戏前台判断当前展开键是否按住，\
        不记录按键，随地图或游戏退出。更改快捷键后自动生效。\n\n\
        选「否」可继续使用地图，稍后可在「随行设置」开启。"
    ));
    // A native dialog remains reachable even when the single-screen map is hidden.
    unsafe {
        MessageBoxW(
            ptr::null_mut(),
            question.as_ptr(),
            wide("随行地图 · 按键兼容模式").as_ptr(),
            MB_YESNO | MB_DEFBUTTON2 | MB_ICONQUESTION | MB_SETFOREGROUND | MB_TOPMOST,
        ) == IDYES
    }
}

struct AssistantFile(PathBuf);

impl Drop for AssistantFile {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
        if let Some(dir) = self.0.parent() {
            let _ = fs::remove_dir(dir);
        }
    }
}

fn stage(dir: &Path, id: &str, bytes: &[u8]) -> Result<AssistantFile> {
    let dir = dir.join("compat");
    // Fresh, private subdirectory, never a sibling executable from the map folder.
    fs::create_dir_all(&dir)?;
    let folder = dir.join(id);
    fs::create_dir(&folder)?;
    let path = folder.join("gucia-compat.exe");
    let mut out = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)?;
    let file = AssistantFile(path);
    out.write_all(bytes)?;
    Ok(file)
}

fn verified(file: &AssistantFile, expected: &[u8]) -> Result<fs::File> {
    let mut locked = OpenOptions::new().read(true).share_mode(1).open(&file.0)?;
    let mut content = Vec::new();
    locked.read_to_end(&mut content)?;
    ensure!(
        !expected.is_empty()
            && content == expected
            && fs::read_dir(file.0.parent().unwrap())?.count() == 1,
        "按键助手校验失败"
    );
    Ok(locked)
}

fn launch(file: &AssistantFile, game: Game, id: &str) -> Result<Option<Handle>> {
    // Deny writes and deletion until ShellExecuteEx has returned.
    let _locked = verified(file, HELPER)?;
    ensure!(needed(game), "游戏已退出或权限已改变");
    let verb = wide("runas");
    let path: Vec<u16> = file.0.as_os_str().encode_wide().chain([0]).collect();
    let args = wide(&format!("{} {} {id}", std::process::id(), game.pid));
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
        lpVerb: verb.as_ptr(),
        lpFile: path.as_ptr(),
        lpParameters: args.as_ptr(),
        nShow: SW_HIDE,
        ..Default::default()
    };
    if unsafe { ShellExecuteExW(&mut info) } == 0 {
        let error = io::Error::last_os_error();
        if error.raw_os_error() == Some(ERROR_CANCELLED as i32) {
            return Ok(None);
        }
        return Err(error.into());
    }
    ensure!(!info.hProcess.is_null(), "未收到按键助手的启动结果");
    Ok(Some(Handle(info.hProcess)))
}

struct Signal {
    channel: Channel,
    epoch: u16,
    last: Option<(Instant, bool)>,
}

impl Signal {
    fn new(channel: Channel) -> Self {
        Self {
            channel,
            epoch: 0,
            last: None,
        }
    }

    fn poll(&mut self, key: Option<u16>, now: Instant) -> bool {
        let state = self.channel.state();
        let mut cmd = state.command.load(SeqCst);
        let key = key.unwrap_or_default();
        if key != cmd as u16 {
            // Stale replies, including a previous hold of the same key, cannot
            // reopen the map after focus returns or the user changes shortcuts.
            self.epoch = self.epoch % 0x7fff + 1;
            cmd = if key == 0 {
                0
            } else {
                (u32::from(self.epoch) << 16) | u32::from(key)
            };
            state.reply.store(0, SeqCst);
            state.command.store(cmd, SeqCst);
            self.last = None;
        }
        if cmd == 0 {
            return false;
        }
        let reply = state.reply.swap(0, SeqCst);
        if reply & !HELD == cmd {
            self.last = Some((now, reply & HELD != 0));
        }
        self.last
            .is_some_and(|(at, held)| held && now.duration_since(at) < Duration::from_millis(80))
    }
}

impl Drop for Signal {
    fn drop(&mut self) {
        self.channel.state().command.store(STOP, SeqCst);
    }
}

struct Session {
    process: Handle,
    signal: Signal,
    _file: AssistantFile,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.signal.channel.state().command.store(STOP, SeqCst);
        // A sleeping assistant checks STOP at least every 75 ms. Never kill it.
        unsafe { WaitForSingleObject(self.process.0, 350) };
    }
}

#[derive(Default)]
pub struct Compatibility {
    checked: Option<u32>,
    available: bool,
    asked: bool,
    session: Option<Session>,
}

impl Compatibility {
    pub fn status(&self) -> Option<bool> {
        self.available.then_some(self.session.is_some())
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }

    fn should_offer(&mut self, manual: bool) -> bool {
        let offer = self.available && self.session.is_none() && (manual || !self.asked);
        self.asked |= offer;
        offer
    }

    pub fn update(
        &mut self,
        game: Option<Game>,
        enabled: bool,
        key: &str,
        dir: &Path,
        manual: bool,
    ) -> bool {
        let before = self.status();
        let Some(game) = game else {
            self.reset();
            return before.is_some();
        };
        if self.checked != Some(game.pid) {
            self.reset();
            self.checked = Some(game.pid);
            self.available = !HELPER.is_empty() && needed(game);
        }
        if !self.available || !enabled || key.is_empty() {
            self.session = None;
            return before != self.status();
        }
        if self
            .session
            .as_ref()
            .is_some_and(|s| unsafe { WaitForSingleObject(s.process.0, 0) != WAIT_TIMEOUT })
        {
            self.session = None;
            super::message("按键助手已退出。可在「随行设置」重新开启按键兼容模式。");
        } else if manual && self.session.is_some() {
            self.session = None;
        } else if self.should_offer(manual) && needed(game) && confirm(key) {
            match Self::start(game, dir) {
                Ok(session) => self.session = session,
                Err(error) => {
                    super::message(&format!("兼容模式未开启，地图可继续使用。\n{error:#}"))
                }
            }
        }
        before != self.status()
    }

    fn start(game: Game, dir: &Path) -> Result<Option<Session>> {
        let id = nonce()?;
        let channel = Channel::connect(std::process::id(), game.pid, &id, true)?;
        let signal = Signal::new(channel);
        let file = stage(dir, &id, HELPER)?;
        let process = launch(&file, game, &id).context("无法启动按键助手")?;
        Ok(process.map(|process| Session {
            process,
            signal,
            _file: file,
        }))
    }

    pub fn poll(&mut self, key: Option<u16>) -> Option<bool> {
        self.session
            .as_mut()
            .map(|s| s.signal.poll(key, Instant::now()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bridge::binding;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{MOD_CONTROL, VK_OEM_3, VK_Q};

    #[test]
    fn requires_known_client_and_verified_elevation_difference() {
        for game in [None, Some(false), Some(true)] {
            for map in [None, Some(false), Some(true)] {
                assert!(!higher(false, game, map));
                assert_eq!(
                    higher(true, game, map),
                    game == Some(true) && map == Some(false)
                );
            }
        }
    }

    #[test]
    fn decline_sticks_until_explicit_retry_or_new_game() {
        let mut compat = Compatibility::default();
        assert!(!compat.should_offer(true));
        compat.available = true;
        compat.checked = Some(42);
        let game = Some(Game { pid: 42, hwnd: 0 });
        compat.update(game, false, "F6", Path::new("."), false);
        compat.update(game, true, "", Path::new("."), false);
        assert!(!compat.asked);
        assert!(compat.should_offer(false));
        assert!(!compat.should_offer(false));
        assert!(compat.should_offer(true));
        compat.update(None, true, "F6", Path::new("."), false);
        assert_eq!(compat.status(), None);
        assert!(!compat.asked);
    }

    #[test]
    fn channel_rebind_blur_expiry_and_exit_are_fail_closed() {
        let id = nonce().unwrap();
        assert!(Channel::connect(10, 11, "bad", true).is_err());
        let channel = Channel::connect(10, 11, &id, true).unwrap();
        assert!(Channel::connect(10, 11, &id, true).is_err());
        assert!(Channel::connect(10, 12, &id, false).is_err());
        let peer = Channel::connect(10, 11, &id, false).unwrap();
        let state = peer.state();
        let mut signal = Signal::new(channel);
        let backquote = binding(VK_OEM_3, 0);
        let custom = binding(VK_Q, MOD_CONTROL);
        let start = Instant::now();
        assert!(!signal.poll(backquote, start));
        let old = state.command.load(SeqCst);
        state.reply.store(old | HELD, SeqCst);
        assert!(signal.poll(backquote, start));
        assert!(!signal.poll(custom, start));
        let next = state.command.load(SeqCst);
        assert_eq!(Some(next as u16), custom);
        state.reply.store(old | HELD, SeqCst);
        assert!(!signal.poll(custom, start));
        state.reply.store(next | HELD, SeqCst);
        assert!(signal.poll(custom, start));
        state.reply.store(next, SeqCst);
        assert!(!signal.poll(custom, start));
        assert!(!signal.poll(None, start));
        assert_eq!(state.command.load(SeqCst), 0);
        assert!(!signal.poll(custom, start));
        state.reply.store(next | HELD, SeqCst);
        assert!(!signal.poll(custom, start));
        state.reply.store(state.command.load(SeqCst) | HELD, SeqCst);
        assert!(signal.poll(custom, start));
        assert!(!signal.poll(custom, start + Duration::from_millis(90)));
        drop(signal);
        assert_eq!(state.command.load(SeqCst), STOP);
    }

    #[test]
    fn staged_assistant_is_verified_locked_and_removed_on_cancel() {
        let root = std::env::temp_dir().join(nonce().unwrap());
        let file = stage(&root, &nonce().unwrap(), b"fixture").unwrap();
        let path = file.0.clone();
        assert!(verified(&file, b"other").is_err());
        let lock = verified(&file, b"fixture").unwrap();
        assert!(fs::write(&path, b"changed").is_err());
        drop(lock);
        fs::write(&path, b"changed").unwrap();
        assert!(verified(&file, b"fixture").is_err());
        drop(file);
        assert!(!path.exists());
        fs::remove_dir(root.join("compat")).unwrap();
        fs::remove_dir(root).unwrap();
    }

    #[test]
    #[ignore = "read-only check for a locally running Silver Palace client"]
    fn report_game_permissions_without_prompting() {
        let game = Game::find().expect("启动白银之城后重试");
        let map = elevated(std::process::id()).unwrap();
        let client = elevated(game.pid).unwrap();
        println!(
            "map_elevated={map} game_elevated={client} prompt_if_enabled={}",
            needed(game)
        );
        assert_eq!(needed(game), client && !map);
    }
}
