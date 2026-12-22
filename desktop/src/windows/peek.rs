//! Only the held map needs repeat notifications. Deliver WM_HOTKEY directly
//! to our map HWND, including while the window is hidden behind the game.
use global_hotkey::hotkey::Modifiers;
use std::{cell::Cell, ptr, time::Duration};
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows_sys::Win32::UI::{
    Input::KeyboardAndMouse::{
        MOD_ALT, MOD_CONTROL, MOD_SHIFT, RegisterHotKey, UnregisterHotKey, VK_OEM_3,
    },
    Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass},
    WindowsAndMessaging::{
        SPI_GETKEYBOARDDELAY, SPI_GETKEYBOARDSPEED, SystemParametersInfoW, WM_HOTKEY,
    },
};

const PEEK: i32 = 0x4710;
const SPRINT: i32 = PEEK + 1;
thread_local! {
    // Only our event loop's two reserved IDs reach this flag.
    static PULSE: Cell<bool> = const { Cell::new(false) };
}

unsafe extern "system" fn receive(
    hwnd: HWND,
    msg: u32,
    wp: WPARAM,
    lp: LPARAM,
    _: usize,
    _: usize,
) -> LRESULT {
    if msg == WM_HOTKEY && matches!(wp as i32, PEEK | SPRINT) {
        PULSE.set(true);
        return 0;
    }
    unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
}

pub struct Receiver(HWND);

impl Receiver {
    pub fn attach(hwnd: isize) -> Option<Self> {
        // Runs on the owning UI thread. No callbacks are installed on the game.
        let hwnd = hwnd as HWND;
        if unsafe { SetWindowSubclass(hwnd, Some(receive), PEEK as usize, 0) } == 0 {
            return None;
        }
        PULSE.set(false);
        Some(Self(hwnd))
    }
}

impl Drop for Receiver {
    fn drop(&mut self) {
        unsafe { RemoveWindowSubclass(self.0, Some(receive), PEEK as usize) };
        PULSE.set(false);
    }
}

pub fn take() -> bool {
    PULSE.replace(false)
}

pub struct Registration {
    receiver: Receiver,
    sprint: bool,
}

pub fn flags(mods: Modifiers) -> u32 {
    let mut flags = 0;
    for (flag, value) in [
        (Modifiers::ALT, MOD_ALT),
        (Modifiers::CONTROL, MOD_CONTROL),
        (Modifiers::SHIFT, MOD_SHIFT),
    ] {
        if mods.contains(flag) {
            flags |= value;
        }
    }
    flags
}

impl Registration {
    pub fn new(hwnd: isize, vk: u16, mods: Modifiers) -> Option<Self> {
        let receiver = Receiver::attach(hwnd)?;
        let flags = flags(mods);
        // Omit MOD_NOREPEAT only for this hold binding.
        let register =
            |id, mask| unsafe { RegisterHotKey(receiver.0, id, mask, u32::from(vk)) != 0 };
        if !register(PEEK, flags) {
            return None;
        }
        let sprint = vk == VK_OEM_3 && flags == 0 && register(SPRINT, MOD_SHIFT);
        Some(Self { receiver, sprint })
    }
}

impl Drop for Registration {
    fn drop(&mut self) {
        unsafe {
            UnregisterHotKey(self.receiver.0, PEEK);
            if self.sprint {
                UnregisterHotKey(self.receiver.0, SPRINT);
            }
        }
    }
}

/// Timeouts apply only when neither a device event nor a readable key state is
/// available. The first repeat takes much longer than subsequent repeats.
pub fn repeat_windows() -> (Duration, Duration) {
    let setting = |id, fallback: u32| {
        let mut value = fallback;
        unsafe { SystemParametersInfoW(id, 0, ptr::from_mut(&mut value).cast(), 0) };
        u64::from(value)
    };
    let delay = (1 + setting(SPI_GETKEYBOARDDELAY, 1).min(3)) * 250;
    let speed = setting(SPI_GETKEYBOARDSPEED, 31).min(31);
    let interval = 1000 / (2 + speed * 28 / 31);
    (
        Duration::from_millis(delay + 150),
        Duration::from_millis(interval + 90),
    )
}

#[cfg(test)]
pub fn post_test_pulse(hwnd: isize) {
    use windows_sys::Win32::UI::WindowsAndMessaging::PostMessageW;
    // Message to this test map only. No system keyboard input.
    assert_ne!(
        unsafe { PostMessageW(hwnd as HWND, WM_HOTKEY, PEEK as usize, 0) },
        0
    );
}
