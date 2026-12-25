//! Win32 calls are kept at this boundary. HWND values are transient, never persisted.
pub mod compat;
pub mod peek;
pub mod startup;

use std::{mem::size_of, path::Path, ptr};
use windows_sys::Win32::{
    Foundation::{CloseHandle, HWND, LPARAM, POINT, RECT},
    Graphics::{Dwm::*, Gdi::*},
    System::Threading::{
        OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
    },
    UI::{
        HiDpi::GetDpiForWindow,
        Input::KeyboardAndMouse::{GetAsyncKeyState, VK_MENU},
        Input::{
            GetRegisteredRawInputDevices, RAWINPUTDEVICE, RIDEV_INPUTSINK, RegisterRawInputDevices,
        },
        WindowsAndMessaging::*,
    },
};

use crate::settings::{Bounds, Screen};

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
pub struct Game {
    pub hwnd: isize,
    pub pid: u32,
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain([0]).collect()
}

pub fn message(text: &str) {
    unsafe {
        MessageBoxW(
            ptr::null_mut(),
            wide(text).as_ptr(),
            wide("白银之城 · 随行地图").as_ptr(),
            MB_OK | MB_ICONINFORMATION,
        );
    }
}

pub fn confirm(owner: isize, title: &str, message: &str) -> bool {
    unsafe {
        MessageBoxW(
            owner as HWND,
            wide(message).as_ptr(),
            wide(title).as_ptr(),
            MB_YESNO | MB_DEFBUTTON2 | MB_ICONWARNING,
        ) == IDYES
    }
}

fn owner(hwnd: isize) -> u32 {
    let mut pid = 0;
    unsafe {
        GetWindowThreadProcessId(hwnd as HWND, &mut pid);
    }
    pid
}

pub fn foreground() -> isize {
    unsafe { GetForegroundWindow() as isize }
}

pub fn visible(hwnd: isize) -> bool {
    unsafe { IsWindowVisible(hwnd as HWND) != 0 && IsIconic(hwnd as HWND) == 0 }
}

pub fn client(hwnd: isize) -> Option<Bounds> {
    let mut rc = RECT::default();
    let mut origin = POINT::default();
    unsafe {
        if GetClientRect(hwnd as HWND, &mut rc) == 0
            || ClientToScreen(hwnd as HWND, &mut origin) == 0
        {
            return None;
        }
    }
    Some(Bounds {
        x: origin.x,
        y: origin.y,
        width: rc.right,
        height: rc.bottom,
    })
}

fn is_client(pid: u32) -> bool {
    let mut buf = vec![0u16; 32768];
    let mut count = buf.len() as u32;
    unsafe {
        // Query the executable's basename only. Do not request VM_READ or write permissions.
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return false;
        }
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut count);
        CloseHandle(handle);
        if ok == 0 {
            return false;
        }
    }
    let path = String::from_utf16_lossy(&buf[..count as usize]);
    Path::new(&path)
        .file_name()
        .is_some_and(|name| name.eq_ignore_ascii_case(crate::bridge::GAME))
}

fn candidate(hwnd: HWND) -> Option<Game> {
    let mut buf = [0u16; 256];
    unsafe {
        if IsWindowVisible(hwnd) == 0 || IsIconic(hwnd) != 0 {
            return None;
        }
        let count = GetClassNameW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        if String::from_utf16_lossy(&buf[..count as usize]) != "UnrealWindow" {
            return None;
        }
        let count = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
        let title =
            String::from_utf16_lossy(&buf[..count as usize]).replace(char::is_whitespace, "");
        if !title.eq_ignore_ascii_case("SilverPalace") && title != "白银之城" {
            return None;
        }
    }
    let game = Game::external(hwnd as isize)?;
    is_client(game.pid).then_some(game)
}

impl Game {
    pub fn external(hwnd: isize) -> Option<Self> {
        let pid = owner(hwnd);
        let area = client(hwnd)?;
        (pid != 0 && pid != std::process::id() && area.width >= 620 && area.height >= 360)
            .then_some(Self { hwnd, pid })
    }
    pub fn exists(self) -> bool {
        owner(self.hwnd) == self.pid
    }
    pub fn active(self) -> Option<Bounds> {
        if self.hwnd != foreground() || !self.exists() {
            return None;
        }
        unsafe {
            if IsIconic(self.hwnd as HWND) != 0 || IsWindowVisible(self.hwnd as HWND) == 0 {
                return None;
            }
        }
        client(self.hwnd).filter(|a| a.width >= 620 && a.height >= 360)
    }
    pub fn find() -> Option<Self> {
        unsafe extern "system" fn visit(hwnd: HWND, data: LPARAM) -> i32 {
            // EnumWindows is synchronous, and 'data' points at our live vector.
            if let Some(game) = candidate(hwnd) {
                unsafe {
                    (*(data as *mut Vec<Game>)).push(game);
                }
            }
            1
        }
        let mut games: Vec<Game> = Vec::new();
        unsafe {
            EnumWindows(Some(visit), ptr::from_mut(&mut games) as LPARAM);
        }
        if games.len() == 1 {
            return games.pop();
        }
        let active = foreground();
        games.into_iter().find(|g| g.hwnd == active)
    }
}

pub fn monitor(hwnd: isize) -> isize {
    unsafe { MonitorFromWindow(hwnd as HWND, MONITOR_DEFAULTTONEAREST) as isize }
}

pub fn screens() -> Vec<Screen> {
    unsafe extern "system" fn visit(handle: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> i32 {
        let mut info = MONITORINFOEXW::default();
        info.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
        if unsafe { GetMonitorInfoW(handle, &mut info.monitorInfo) } != 0 {
            let r = info.monitorInfo.rcWork;
            let screen = Screen {
                handle: handle as isize,
                name: String::from_utf16_lossy(&info.szDevice)
                    .trim_end_matches('\0')
                    .to_string(),
                primary: info.monitorInfo.dwFlags & 1 != 0,
                work: Bounds {
                    x: r.left,
                    y: r.top,
                    width: r.right - r.left,
                    height: r.bottom - r.top,
                },
            };
            // The vector lives for the whole EnumDisplayMonitors call.
            unsafe {
                (*(data as *mut Vec<Screen>)).push(screen);
            }
        }
        1
    }
    let mut result = Vec::new();
    unsafe {
        EnumDisplayMonitors(
            ptr::null_mut(),
            ptr::null(),
            Some(visit),
            ptr::from_mut(&mut result) as LPARAM,
        );
    }
    result
}

pub fn place(hwnd: isize, area: Bounds) {
    // Convert the requested client rectangle to a frame, then re-evaluate once
    // after a possible WM_DPICHANGED on the destination monitor.
    for _ in 0..2 {
        let Some(previous) = client(hwnd) else { return };
        if area == previous {
            return;
        }
        let mut outer = RECT::default();
        unsafe {
            if GetWindowRect(hwnd as HWND, &mut outer) == 0 {
                return;
            }
            SetWindowPos(
                hwnd as HWND,
                ptr::null_mut(),
                area.x + outer.left - previous.x,
                area.y + outer.top - previous.y,
                area.width + outer.right - outer.left - previous.width,
                area.height + outer.bottom - outer.top - previous.height,
                SWP_NOACTIVATE | SWP_NOZORDER,
            );
        }
    }
}

pub fn show(hwnd: isize, visible: bool) {
    unsafe {
        ShowWindow(
            hwnd as HWND,
            if visible { SW_SHOWNOACTIVATE } else { SW_HIDE },
        );
    }
}

pub fn focus(hwnd: isize) {
    unsafe {
        SetForegroundWindow(hwnd as HWND);
    }
}

pub fn theme(hwnd: isize, day: bool) {
    let colors = if day {
        [0, 0x00c7dde9, 0x00354758]
    } else {
        [1, 0x001e130e, 0x00afbcc4]
    };
    for (key, value) in [
        DWMWA_USE_IMMERSIVE_DARK_MODE,
        DWMWA_CAPTION_COLOR,
        DWMWA_TEXT_COLOR,
    ]
    .into_iter()
    .zip(colors)
    {
        unsafe {
            DwmSetWindowAttribute(hwnd as HWND, key as u32, ptr::from_ref(&value).cast(), 4);
        }
    }
}

pub fn alt_down() -> bool {
    key_down(VK_MENU)
}

pub fn key_down(key: u16) -> bool {
    unsafe { GetAsyncKeyState(i32::from(key)) < 0 }
}

/// The photo and held map share Tao's input window. Hiding a photo while the
/// map expands must not unsubscribe the keyboard before the release arrives.
#[derive(Default, Clone, Copy, PartialEq, Eq)]
pub enum BackgroundInput {
    #[default]
    Off,
    Keyboard,
    Photo,
}

impl BackgroundInput {
    pub fn update(
        &mut self,
        target: &tao::event_loop::EventLoopWindowTarget<crate::Event>,
        photo: bool,
        hold: bool,
    ) {
        use tao::event_loop::DeviceEventFilter;
        let next = if photo {
            Self::Photo
        } else if hold {
            Self::Keyboard
        } else {
            Self::Off
        };
        if next == *self {
            return;
        }
        *self = next;
        if next == Self::Photo {
            target.set_device_event_filter(DeviceEventFilter::Never);
        } else {
            target.set_device_event_filter(DeviceEventFilter::Unfocused);
            if next == Self::Keyboard && !keyboard_only() {
                // Fall back to Tao's paired registration on unsupported setups.
                target.set_device_event_filter(DeviceEventFilter::Never);
            }
        }
    }
}

// Keep high-rate mouse motion out of the background event loop during navigation.
// Reuse the keyboard target that Tao just registered in this process.
fn keyboard_only() -> bool {
    let mut devices = [RAWINPUTDEVICE::default(); 16];
    let mut capacity = devices.len() as u32;
    let size = size_of::<RAWINPUTDEVICE>() as u32;
    let count = unsafe { GetRegisteredRawInputDevices(devices.as_mut_ptr(), &mut capacity, size) };
    let Some(keyboard) = devices.get_mut(..count as usize).and_then(|entries| {
        entries
            .iter_mut()
            .find(|d| d.usUsagePage == 1 && d.usUsage == 6 && !d.hwndTarget.is_null())
    }) else {
        return false;
    };
    keyboard.dwFlags |= RIDEV_INPUTSINK;
    unsafe { RegisterRawInputDevices(keyboard, 1, size) != 0 }
}

pub fn opacity(hwnd: isize, percent: u8) {
    let alpha = (u16::from(percent.clamp(50, 100)) * 255 / 100) as u8;
    unsafe {
        SetLayeredWindowAttributes(hwnd as HWND, 0, alpha, LWA_ALPHA);
    }
}

/// The game may release its mouse without forwarding Alt to the companion.
/// A hidden, captured cursor belongs to camera control, not the photo.
pub fn free_pointer() -> Option<(i32, i32)> {
    let mut cursor = CURSORINFO {
        cbSize: size_of::<CURSORINFO>() as u32,
        ..Default::default()
    };
    unsafe {
        if GetCursorInfo(&mut cursor) == 0 && GetCursorPos(&mut cursor.ptScreenPos) == 0 {
            return None;
        }
        if cursor.flags & CURSOR_SHOWING == 0 {
            // Some games draw their own cursor. Accept it only after capture
            // has been released. Never interpret a suppressed touch cursor.
            let mut gui = GUITHREADINFO {
                cbSize: size_of::<GUITHREADINFO>() as u32,
                ..Default::default()
            };
            if cursor.flags & CURSOR_SUPPRESSED != 0
                || GetGUIThreadInfo(0, &mut gui) == 0
                || !gui.hwndCapture.is_null()
            {
                return None;
            }
        }
    }
    Some((cursor.ptScreenPos.x, cursor.ptScreenPos.y))
}

// Tao's invisible frame still takes up client pixels on Windows. Both the picture
// and its mouse target need borderless windows with the exact same pixel origin.
pub fn overlay_style(hwnd: isize, mouse_target: bool) {
    let hwnd = hwnd as HWND;
    unsafe {
        let style = GetWindowLongPtrW(hwnd, GWL_STYLE) as u32;
        let frame = WS_CAPTION | WS_THICKFRAME | WS_SYSMENU | WS_MINIMIZEBOX | WS_MAXIMIZEBOX;
        SetWindowLongPtrW(hwnd, GWL_STYLE, ((style & !frame) | WS_POPUP) as isize);
        let mut extended = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        extended &= !(WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_TRANSPARENT);
        extended |= WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_NOACTIVATE;
        if !mouse_target {
            extended |= WS_EX_TRANSPARENT;
        }
        SetWindowLongPtrW(hwnd, GWL_EXSTYLE, extended as isize);
        // Zero alpha would let clicks through even when the button is enabled.
        SetLayeredWindowAttributes(hwnd, 0, if mouse_target { 1 } else { 255 }, LWA_ALPHA);
        SetWindowPos(
            hwnd,
            ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOZORDER,
        );
    }
}

pub fn scale(hwnd: isize) -> f64 {
    unsafe { GetDpiForWindow(hwnd as HWND).max(96) as f64 / 96. }
}

pub fn show_topmost(hwnd: isize, area: Bounds) {
    place(hwnd, area);
    unsafe {
        SetWindowPos(
            hwnd as HWND,
            HWND_TOPMOST,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW,
        );
    }
}
