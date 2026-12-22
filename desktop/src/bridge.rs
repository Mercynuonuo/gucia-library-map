//! Private, per-game IPC. A request is an epoch and ONE allowed shortcut.
//! The reply echoes the request with a single "held" bit. No key history.
use std::{io, mem::size_of, ptr, sync::atomic::AtomicU32};
use windows_sys::Win32::{
    Foundation::{CloseHandle, ERROR_ALREADY_EXISTS, GetLastError, HANDLE, INVALID_HANDLE_VALUE},
    System::Memory::*,
    UI::Input::KeyboardAndMouse::*,
};

pub const HELD: u32 = 1 << 31;
pub const STOP: u32 = u32::MAX;
pub const GAME: &str = "SilverPalaceClient-Win64-Shipping.exe";

pub fn binding(vk: u16, modifiers: u32) -> Option<u16> {
    if modifiers & !(MOD_ALT | MOD_CONTROL | MOD_SHIFT) != 0 {
        return None;
    }
    match vk {
        VK_OEM_3 if modifiers == 0 => (),
        VK_F4 if modifiers & MOD_ALT != 0 => return None,
        VK_F1..=VK_F11 => (),
        VK_A..=VK_Z | VK_0..=VK_9 if modifiers & (MOD_ALT | MOD_CONTROL) != 0 => (),
        _ => return None,
    }
    Some(vk | (modifiers as u16) << 8)
}

#[repr(C)]
pub struct State {
    pub command: AtomicU32,
    pub reply: AtomicU32,
}

pub struct Channel {
    handle: HANDLE,
    view: MEMORY_MAPPED_VIEW_ADDRESS,
}

impl Channel {
    pub fn connect(map: u32, game: u32, nonce: &str, create: bool) -> io::Result<Self> {
        if map == 0
            || game == 0
            || map == game
            || nonce.len() != 32
            || !nonce.bytes().all(|b| b.is_ascii_hexdigit())
        {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        let name: Vec<u16> = format!(r"Local\GuciaPeek-v2-{nonce}-{map}-{game}")
            .encode_utf16()
            .chain([0])
            .collect();
        let size = size_of::<State>();
        unsafe {
            let handle = if create {
                let h = CreateFileMappingW(
                    INVALID_HANDLE_VALUE,
                    ptr::null(),
                    PAGE_READWRITE,
                    0,
                    size as u32,
                    name.as_ptr(),
                );
                if !h.is_null() && GetLastError() == ERROR_ALREADY_EXISTS {
                    CloseHandle(h);
                    return Err(io::ErrorKind::AlreadyExists.into());
                }
                h
            } else {
                OpenFileMappingW(FILE_MAP_WRITE, 0, name.as_ptr())
            };
            if handle.is_null() {
                return Err(io::Error::last_os_error());
            }
            let view = MapViewOfFile(handle, FILE_MAP_WRITE, 0, 0, size);
            if view.Value.is_null() {
                let error = io::Error::last_os_error();
                CloseHandle(handle);
                return Err(error);
            }
            // A mapped view alone keeps the memory but loses the name that
            // the helper must open *after* the Windows consent dialog.
            Ok(Self { handle, view })
        }
    }

    pub fn state(&self) -> &State {
        // Page-aligned, initially zeroed, valid for two atomics. Both processes
        // access only the atomic fields while holding their own mapped view.
        unsafe { &*self.view.Value.cast::<State>() }
    }
}

impl Drop for Channel {
    fn drop(&mut self) {
        unsafe {
            UnmapViewOfFile(self.view);
            CloseHandle(self.handle);
        }
    }
}
