//! Identify our build even after a download is renamed. Version resources
//! distinguish program roles, not publishers. The session still checks the
//! live process handles, game, foreground, random channel and allowed chord.
use std::{os::windows::ffi::OsStrExt, path::Path, ptr};
use windows_sys::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};

pub fn companion(path: &Path) -> bool {
    companion_version(path, env!("CARGO_PKG_VERSION"))
}

pub fn companion_version(path: &Path, version: &str) -> bool {
    let path: Vec<_> = path.as_os_str().encode_wide().chain([0]).collect();
    let size = unsafe { GetFileVersionInfoSizeW(path.as_ptr(), ptr::null_mut()) };
    if size == 0 || size > 1_048_576 {
        return false;
    }
    let mut info = vec![0u32; size.div_ceil(4) as usize];
    if unsafe { GetFileVersionInfoW(path.as_ptr(), 0, size, info.as_mut_ptr().cast()) } == 0 {
        return false;
    }
    let matches = |key: &str, expected: &str| {
        let field: Vec<_> = format!(r"\StringFileInfo\080404B0\{key}")
            .encode_utf16()
            .chain([0])
            .collect();
        let mut value = ptr::null_mut();
        let mut len = 0;
        let ok =
            unsafe { VerQueryValueW(info.as_ptr().cast(), field.as_ptr(), &mut value, &mut len) };
        if ok == 0 || value.is_null() || len as usize != expected.encode_utf16().count() + 1 {
            return false;
        }
        // The string is a UTF-16 view into info, including its terminating NUL.
        let units = unsafe { std::slice::from_raw_parts(value.cast::<u16>(), len as usize) };
        units.iter().copied().eq(expected.encode_utf16().chain([0]))
    };
    matches("InternalName", "gucia-companion")
        && matches("OriginalFilename", "gucia-companion.exe")
        && matches("ProductVersion", version)
}

#[cfg(test)]
mod tests {
    #[test]
    fn distinguishes_packaged_main_from_missing_files_and_the_assistant() {
        assert!(!super::companion(std::path::Path::new("missing.exe")));
        // The main binary's test harness inherits its VERSIONINFO when
        // packaged. The assistant has its own distinct identity.
        let packaged_main =
            env!("CARGO_BIN_NAME") == "gucia-companion" && option_env!("GUCIA_PACKAGE").is_some();
        assert_eq!(
            super::companion(&std::env::current_exe().unwrap()),
            packaged_main
        );
    }
}
