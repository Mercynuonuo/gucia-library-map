//! Optional, session-only Windows shortcut reader. No web content or filesystem
//! commands. It can report only whether the selected game shortcut is held.
#![windows_subsystem = "windows"]
#[path = "../src/bridge.rs"]
mod bridge;
#[path = "../src/identity.rs"]
mod identity;

use bridge::{Channel, GAME, HELD, STOP};
use std::{path::Path, sync::atomic::Ordering::SeqCst, time::Duration};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HANDLE, WAIT_TIMEOUT},
    System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        QueryFullProcessImageNameW, WaitForSingleObject,
    },
    UI::{
        Input::KeyboardAndMouse::*,
        WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId},
    },
};

struct Process(HANDLE);

impl Process {
    fn verify(pid: u32, matches: impl FnOnce(&Path) -> bool) -> Option<Self> {
        let handle = unsafe {
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
                0,
                pid,
            )
        };
        if handle.is_null() {
            return None;
        }
        let process = Self(handle);
        let mut name = vec![0u16; 32768];
        let mut len = name.len() as u32;
        if unsafe { QueryFullProcessImageNameW(handle, 0, name.as_mut_ptr(), &mut len) } == 0 {
            return None;
        }
        let path = String::from_utf16_lossy(&name[..len as usize]);
        matches(Path::new(&path)).then_some(process)
    }
    fn running(&self) -> bool {
        unsafe { WaitForSingleObject(self.0, 0) == WAIT_TIMEOUT }
    }
}

impl Drop for Process {
    fn drop(&mut self) {
        unsafe { CloseHandle(self.0) };
    }
}

fn foreground() -> u32 {
    let mut pid = 0;
    unsafe { GetWindowThreadProcessId(GetForegroundWindow(), &mut pid) };
    pid
}

fn sample(command: u32, down: impl Fn(u16) -> bool) -> Option<u32> {
    let vk = (command & 255) as u16;
    let flags = (command >> 8) & 255;
    if command & HELD != 0 || bridge::binding(vk, flags)? != command as u16 {
        return None;
    }
    let held = down(vk)
        && down(VK_MENU) == (flags & MOD_ALT != 0)
        && down(VK_CONTROL) == (flags & MOD_CONTROL != 0)
        && (vk == VK_OEM_3 || down(VK_SHIFT) == (flags & MOD_SHIFT != 0))
        && !down(VK_LWIN)
        && !down(VK_RWIN);
    Some(if held { command | HELD } else { command })
}

fn run() -> Option<()> {
    let mut args = std::env::args().skip(1);
    let map_id = args.next()?.parse().ok()?;
    let game_id = args.next()?.parse().ok()?;
    let session = args.next()?;
    if args.next().is_some() {
        return None;
    }
    let map = Process::verify(map_id, identity::companion)?;
    let game = Process::verify(game_id, |path| {
        path.file_name()
            .is_some_and(|name| name.eq_ignore_ascii_case(GAME))
    })?;
    let channel = Channel::connect(map_id, game_id, &session, false).ok()?;
    let state = channel.state();
    while map.running() && game.running() {
        let command = state.command.load(SeqCst);
        if command == STOP {
            break;
        }
        let active = command != 0 && foreground() == game_id;
        if active {
            let reply = sample(command, |vk| unsafe { GetAsyncKeyState(i32::from(vk)) < 0 })?;
            if state.command.load(SeqCst) == command && foreground() == game_id {
                state.reply.store(reply, SeqCst);
            }
        }
        std::thread::sleep(Duration::from_millis(if active { 16 } else { 75 }));
    }
    Some(())
}

fn main() {
    if run().is_none() {
        std::process::exit(2);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn two_process_shortcut_roundtrip() {
        use std::{process::Command, time::Instant};
        const TEST: &str = "GUCIA_TEST_PARENT";
        let pid = std::process::id();
        let parent = std::env::var(TEST).ok().map(|v| v.parse::<u32>().unwrap());
        let map = parent.unwrap_or(pid);
        let name = format!("{map:032x}");
        let channel = Channel::connect(map, 1, &name, parent.is_none()).unwrap();
        let state = channel.state();
        let deadline = Instant::now() + Duration::from_secs(5);
        if parent.is_some() {
            // Simulated input only. No game, desktop access or elevated process.
            while Instant::now() < deadline {
                let cmd = state.command.load(SeqCst);
                if cmd == STOP {
                    return;
                }
                if cmd != 0 {
                    let answer = sample(cmd, |vk| [VK_CONTROL, VK_Q].contains(&vk)).unwrap();
                    state.reply.store(answer, SeqCst);
                }
                std::thread::sleep(Duration::from_millis(2));
            }
            panic!("no shutdown request");
        }
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "tests::two_process_shortcut_roundtrip"])
            .env(TEST, map.to_string())
            .spawn()
            .unwrap();
        for (epoch, vk, mods, answer) in [
            (1, VK_OEM_3, 0, 0),
            (2, VK_Q, MOD_CONTROL, HELD),
            (3, VK_F6, 0, 0),
        ] {
            let cmd = (epoch << 16) | u32::from(bridge::binding(vk, mods).unwrap());
            state.command.store(cmd, SeqCst);
            while state.reply.load(SeqCst) != cmd | answer {
                assert!(Instant::now() < deadline, "missing helper reply");
                std::thread::sleep(Duration::from_millis(2));
            }
        }
        state.command.store(STOP, SeqCst);
        assert!(child.wait().unwrap().success());
    }

    #[test]
    fn supports_custom_keys_and_reports_release_with_the_same_epoch() {
        for (vk, flags, keys) in [
            (VK_OEM_3, 0, vec![VK_OEM_3, VK_SHIFT]),
            (VK_F6, 0, vec![VK_F6]),
            (VK_F3, MOD_ALT, vec![VK_MENU, VK_F3]),
            (
                VK_Q,
                MOD_CONTROL | MOD_SHIFT,
                vec![VK_CONTROL, VK_SHIFT, VK_Q],
            ),
            (VK_1, MOD_ALT | MOD_CONTROL, vec![VK_MENU, VK_CONTROL, VK_1]),
        ] {
            let cmd = (7 << 16) | u32::from(bridge::binding(vk, flags).unwrap());
            assert_eq!(sample(cmd, |v| keys.contains(&v)), Some(cmd | HELD));
            assert_eq!(sample(cmd, |v| v != vk && keys.contains(&v)), Some(cmd));
            assert_eq!(
                sample(cmd, |v| v == VK_LWIN || keys.contains(&v)),
                Some(cmd)
            );
        }
    }

    #[test]
    fn extra_or_missing_modifiers_do_not_match() {
        let cmd = u32::from(bridge::binding(VK_Q, MOD_CONTROL).unwrap());
        for keys in [vec![VK_Q], vec![VK_Q, VK_CONTROL, VK_SHIFT], vec![VK_OEM_3]] {
            assert_eq!(sample(cmd, |v| keys.contains(&v)), Some(cmd));
        }
    }

    #[test]
    fn invalid_requests_never_read_input() {
        for cmd in [
            0,
            STOP,
            VK_A.into(),
            VK_SPACE.into(),
            0x0173,
            0x08C0,
            0xFFFF,
            HELD | 0x70,
        ] {
            assert!(sample(cmd, |_| panic!("unexpected key query")).is_none());
        }
    }
}
