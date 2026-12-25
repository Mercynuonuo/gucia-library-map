//! The author's map, the executable and the player's profile may live in
//! different directories. The map folder is always treated as read-only.
use anyhow::{Context, Result, ensure};
use std::{
    env, fs,
    mem::size_of,
    os::windows::ffi::OsStringExt,
    path::{Path, PathBuf},
};
use windows_sys::Win32::UI::Controls::Dialogs::*;

pub struct Paths {
    pub desktop: PathBuf,
    pub map: PathBuf,
    pub home: PathBuf,
    pub demo: bool,
}

pub(crate) fn complete(root: &Path) -> bool {
    [
        "index.html",
        "main.js",
        "data.js",
        "app-utils.js",
        "progress.js",
        "assets/map.webp",
        "assets/icons/icon_character_head_1016.png",
    ]
    .iter()
    .all(|file| root.join(file).is_file())
}

fn select_map() -> Result<Option<PathBuf>> {
    let wide = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<_>>();
    let title = wide("请选择原版 Gucia Library 玩家包里的 index.html");
    let filter = wide("Gucia Library 地图 (index.html)\0index.html\0");
    let mut buffer = vec![0u16; 32768];
    let mut dialog = OPENFILENAMEW {
        lStructSize: size_of::<OPENFILENAMEW>() as u32,
        lpstrTitle: title.as_ptr(),
        lpstrFilter: filter.as_ptr(),
        lpstrFile: buffer.as_mut_ptr(),
        nMaxFile: buffer.len() as u32,
        Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER,
        ..Default::default()
    };
    if unsafe { GetOpenFileNameW(&mut dialog) } == 0 {
        let error = unsafe { CommDlgExtendedError() };
        ensure!(error == 0, "无法打开地图选择窗口，系统错误 {error}");
        return Ok(None);
    }
    let len = buffer
        .iter()
        .position(|&b| b == 0)
        .context("地图路径过长")?;
    let index = PathBuf::from(std::ffi::OsString::from_wide(&buffer[..len]));
    let root = index.parent().context("缺少地图目录")?;
    ensure!(
        index
            .file_name()
            .is_some_and(|n| n.eq_ignore_ascii_case("index.html"))
            && complete(root),
        "请选择完整解压的原版玩家包。请确认 index.html、脚本、数据和 assets 均在同一目录。"
    );
    Ok(Some(root.to_owned()))
}

fn find_map(
    dir: &Path,
    home: &Path,
    select: impl FnOnce() -> Result<Option<PathBuf>>,
) -> Result<Option<PathBuf>> {
    if let Some(saved) = remembered(home) {
        return Ok(Some(saved));
    }
    for root in [
        dir.to_owned(),
        dir.join("Gucia-Library-Web"),
        dir.join("gucia-library-map"),
        dir.join("gucia-library-map-main"),
    ] {
        if complete(&root) {
            return Ok(Some(root));
        }
    }
    select()
}

fn remembered(home: &Path) -> Option<PathBuf> {
    let text = fs::read_to_string(home.join("map-folder.txt")).ok()?;
    let root = PathBuf::from(text.trim());
    (root.is_absolute() && complete(&root)).then_some(root)
}

pub fn remember(home: &Path, root: &Path) -> Result<()> {
    ensure!(
        root.is_absolute() && complete(root),
        "请选择完整的原版地图目录，其中应包含 index.html、脚本、数据及 assets 文件夹。"
    );
    if remembered(home).as_deref() != Some(root) {
        crate::profile::write_atomic(
            &home.join("map-folder.txt"),
            root.to_string_lossy().as_bytes(),
        )
        .context("无法保存地图路径")?;
    }
    Ok(())
}

/// Called on the WebView2 UI thread, which is already initialized for COM.
pub fn choose_folder(owner: isize, current: &Path) -> Result<Option<PathBuf>> {
    use ::windows::{
        Win32::{
            Foundation::HWND,
            System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance, CoTaskMemFree},
            UI::Shell::{
                FOS_DONTADDTORECENT, FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST, FOS_PICKFOLDERS,
                FileOpenDialog, IFileOpenDialog, IShellItem, SHCreateItemFromParsingName,
                SIGDN_FILESYSPATH,
            },
        },
        core::HSTRING,
    };
    unsafe {
        let picker: IFileOpenDialog =
            CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER)?;
        picker.SetOptions(
            picker.GetOptions()?
                | FOS_PICKFOLDERS
                | FOS_FORCEFILESYSTEM
                | FOS_PATHMUSTEXIST
                | FOS_DONTADDTORECENT,
        )?;
        picker.SetTitle(&HSTRING::from("选择原版地图目录（包含 index.html）"))?;
        if let Ok(folder) = SHCreateItemFromParsingName::<_, _, IShellItem>(
            &HSTRING::from(current.as_os_str()),
            None,
        ) {
            let _ = picker.SetFolder(&folder);
        }
        if let Err(error) = picker.Show(Some(HWND(owner as _))) {
            if error.code() == ::windows::core::HRESULT::from_win32(1223) {
                return Ok(None);
            }
            return Err(error.into());
        }
        let raw = picker.GetResult()?.GetDisplayName(SIGDN_FILESYSPATH)?;
        let path = PathBuf::from(std::ffi::OsString::from_wide(raw.as_wide()));
        CoTaskMemFree(Some(raw.0.cast()));
        ensure!(
            complete(&path),
            "该目录缺少地图文件。请选择包含 index.html、data.js 和 assets 的完整原版玩家包。当前地图未更换。"
        );
        Ok(Some(path))
    }
}

impl Paths {
    pub fn load(check: bool) -> Result<Option<Self>> {
        let demo = check || env::args_os().any(|arg| arg == "--demo");
        let exe = env::current_exe()?;
        let dir = exe.parent().context("无法定位随行地图目录")?;
        let home = crate::profile::home()?;
        let home = std::path::absolute(if demo { home.join("demo") } else { home })?;
        fs::create_dir_all(&home)?;
        let previous = (!demo
            && env::var_os("GUCIA_HOME").is_none()
            && !home.join("migration-v021.txt").exists())
        .then(|| crate::profile::legacy(dir))
        .flatten();
        let root = if let Some(path) = env::var_os("GUCIA_MAP_ROOT") {
            let path = std::path::absolute(path)?;
            ensure!(complete(&path), "GUCIA_MAP_ROOT 未指向完整的地图文件夹");
            path
        } else {
            #[cfg(not(feature = "portable"))]
            let dir = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
            let Some(root) = find_map(dir, &home, || {
                if let Some(root) = previous.as_deref().and_then(remembered) {
                    return Ok(Some(root));
                }
                if demo || home.join("map-folder.txt").exists() {
                    return select_map();
                }
                // Delay first-run network access until the profile is locked
                // and the packaged worker is available.
                Ok(Some(PathBuf::new()))
            })?
            else {
                return Ok(None);
            };
            root
        };
        let desktop = if cfg!(feature = "portable") {
            PathBuf::new()
        } else {
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        };
        Ok(Some(Self {
            desktop,
            map: root,
            home,
            demo,
        }))
    }

    pub fn prepare(mut self, startup: &crate::windows::startup::Startup) -> Result<Option<Self>> {
        #[cfg(feature = "portable")]
        {
            self.desktop =
                crate::runtime::install(&self.home, startup, self.map.as_os_str().is_empty())?;
        }
        if self.map.as_os_str().is_empty() {
            self.map = match crate::updates::bootstrap(&self, startup) {
                Ok(map) => map,
                Err(error) => {
                    startup.update("等待选择本地地图", 86);
                    crate::windows::message(&format!(
                        "首次加载在线地图失败\n{error:#}\n\n可以选取已解压的原版 index.html，或取消后重新启动再试。"
                    ));
                    let Some(root) = select_map()? else {
                        return Ok(None);
                    };
                    root
                }
            };
        }
        if env::var_os("GUCIA_MAP_ROOT").is_none() {
            remember(&self.home, &self.map)?;
        }
        Ok(Some(self))
    }

    pub fn python(&self) -> PathBuf {
        #[cfg(feature = "portable")]
        if !cfg!(test) || self.desktop.join("python.exe").is_file() {
            return self.desktop.join("python.exe");
        }
        env::var_os("GUCIA_PYTHON")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                // Fault-injection tests deliberately replace the worker
                // directory while still using the development interpreter.
                #[cfg(test)]
                let local = Path::new(env!("CARGO_MANIFEST_DIR")).join(".venv/Scripts/python.exe");
                #[cfg(not(test))]
                let local = self.desktop.join(".venv/Scripts/python.exe");
                if local.is_file() {
                    local
                } else {
                    "python.exe".into()
                }
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers_selection_and_does_not_write_to_the_map() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
        let home = env::temp_dir().join(format!("随行地图-paths-{}", std::process::id()));
        fs::create_dir_all(&home).unwrap();
        assert!(find_map(&home, &home, || Ok(None)).unwrap().is_none());
        assert_eq!(
            find_map(&home, &home, || Ok(Some(root.to_owned())))
                .unwrap()
                .unwrap(),
            root
        );
        remember(&home, root).unwrap();
        assert_eq!(find_map(&home, &home, || panic!()).unwrap().unwrap(), root);
        fs::remove_file(home.join("map-folder.txt")).unwrap();
        assert_eq!(find_map(root, &home, || panic!()).unwrap().unwrap(), root);
        assert!(!home.join("map-folder.txt").exists());
        fs::remove_dir(home).unwrap();
    }
}
